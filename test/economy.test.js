'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const economy = require('../src/economy');
const V = require('../src/volley');

/* ---------------- 순수 함수(src/economy.js) 단위 테스트 ---------------- */

test('보상 공식: 같은 조건이면 승리 보상이 패배 보상보다 크다', () => {
  const win = economy.computeReward({ scoreDiff: 3, avgElo: 1000, won: true });
  const lose = economy.computeReward({ scoreDiff: 3, avgElo: 1000, won: false });
  assert.ok(win > lose);
});

test('보상 공식: 점수 차이가 클수록 보상이 커지고, 상한(scoreDiffMax) 이후로는 더 커지지 않는다', () => {
  const r1 = economy.computeReward({ scoreDiff: 1, avgElo: 1000, won: true });
  const r5 = economy.computeReward({ scoreDiff: 5, avgElo: 1000, won: true });
  const r10 = economy.computeReward({ scoreDiff: 10, avgElo: 1000, won: true });
  const r20 = economy.computeReward({ scoreDiff: 20, avgElo: 1000, won: true });
  assert.ok(r1 < r5 && r5 < r10);
  assert.equal(r10, r20, '점수차 상한을 넘으면 더 늘지 않음');
});

test('보상 공식: 평균 ELO가 높을수록 보상이 커지고, clamp 범위를 벗어나지 않는다', () => {
  const low = economy.computeReward({ scoreDiff: 3, avgElo: 0, won: true });
  const mid = economy.computeReward({ scoreDiff: 3, avgElo: 500, won: true });
  const high = economy.computeReward({ scoreDiff: 3, avgElo: 1300, won: true });
  const atMax = economy.computeReward({ scoreDiff: 3, avgElo: 1500, won: true }); // eloMax(1.5)에 도달하는 지점
  const extreme = economy.computeReward({ scoreDiff: 3, avgElo: 9999, won: true });
  assert.ok(low < mid && mid < high && high < atMax);
  assert.equal(atMax, extreme, 'ELO가 너무 높아도 eloMax로 묶인다(더 커지지 않음)');
});

test('거래 적용: 잔액과 거래 내역이 정확히 계산되고, 잔액 부족이면 거부된다(allowNegative가 아니면)', () => {
  const player = { id: 'p1', currency: 100 };
  const tx = economy.applyLedger(player, { amount: 50, kind: 'admin_grant', now: 123 });
  assert.equal(player.currency, 150);
  assert.deepEqual(tx, { userId: 'p1', amount: 50, kind: 'admin_grant', at: 123, matchId: null, athleteId: null, balanceBefore: 100, balanceAfter: 150, note: null });

  assert.throws(() => economy.applyLedger(player, { amount: -200, kind: 'admin_deduct', now: 124 }), /재화가 부족/);
  assert.equal(player.currency, 150, '실패하면 잔액이 바뀌지 않음');

  const tx2 = economy.applyLedger(player, { amount: -200, kind: 'admin_deduct', now: 125, allowNegative: true });
  assert.equal(player.currency, -50);
  assert.equal(tx2.balanceAfter, -50);
});

/* ---------------- 서버 통합 테스트 ---------------- */

const strong = { S: { defense: 100, speed: 100, attack: 100, penetration: 4 }, L: { defense: 100, speed: 100, attack: 100, penetration: 4 }, WS: { defense: 100, speed: 100, attack: 100, penetration: 4 } };
const weak = { S: { defense: 1, speed: 1, attack: 1, penetration: 0 }, L: { defense: 1, speed: 1, attack: 1, penetration: 0 }, WS: { defense: 1, speed: 1, attack: 1, penetration: 0 } };

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-econ-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', now: () => clock.t, allowManual: true });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, url, { body, token, admin, rawBody } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    const res = await fetch(base + url, { method, headers, body: rawBody !== undefined ? rawBody : (body ? JSON.stringify(body) : undefined) });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
  const adminLogin = async () => (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
  const addPlayer = async (admin, name, roster) => {
    const r = (await call('POST', '/api/admin/players', { admin, body: roster ? { name, roster } : { name } })).json;
    return Object.assign({}, r.player, { _tempPin: r.tempPin });
  };
  const login = async (p) => (await call('POST', '/api/login', { body: { playerId: p.id, pin: p._tempPin } })).json.token;
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, adminLogin, addPlayer, login, close, dir };
}

// 신청 → 입장 → 시작까지 마친 배구 경기를 하나 만듭니다. 아직 끝나지는 않았습니다.
async function volleyMatch(t, rosterA, rosterB) {
  const admin = await t.adminLogin();
  const A = await t.addPlayer(admin, '에이', rosterA);
  const B = await t.addPlayer(admin, '비', rosterB);
  const ta = await t.login(A), tb = await t.login(B);
  const created = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
  await t.call('POST', `/api/matches/${created.id}/join`, { token: tb, body: { pin: created.pin } });
  const st = await t.call('POST', `/api/matches/${created.id}/start`, { token: ta });
  return { admin, A, B, ta, tb, m: st.json.match };
}

function finalScoreDiffOf(replayEvents) {
  const last = replayEvents.filter((e) => e.type === 'point').pop().score;
  return Math.abs(last[0] - last[1]);
}

test('경기 보상: 경기가 끝나면 승자·패자 모두 재화를 받고, 승리 보상이 더 크며, 경기 시작 전 ELO로 계산된다', async () => {
  const t = await boot();
  try {
    const { admin, A, B, ta, m } = await volleyMatch(t, strong, weak);
    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state'); // sweep() 유도

    const rp = await t.call('GET', `/api/matches/${m.id}/replay`);
    const scoreDiff = finalScoreDiffOf(rp.json.events);
    const expectedWin = economy.computeReward({ scoreDiff, avgElo: cfg.START_RATING, won: true });
    const expectedLose = economy.computeReward({ scoreDiff, avgElo: cfg.START_RATING, won: false });
    // (v15) 기본 선수 1스텝 특성이 계정 ID로 정해져서 약한 팀이 가끔 이겨요. 실제 승자(BLUE=신청자 에이)를 보고 기대값을 정해요.
    const last = rp.json.events.filter((e) => e.type === 'point').pop().score;
    const aWon = last[0] > last[1];

    const ov = await t.call('GET', '/api/admin/overview', { admin });
    const pa = ov.json.players.find((p) => p.id === A.id), pb = ov.json.players.find((p) => p.id === B.id);
    assert.equal(pa.currency, cfg.ECONOMY.startCurrency + (aWon ? expectedWin : expectedLose), '에이 보상이 ELO 스냅샷·점수차 기준 공식과 일치');
    assert.equal(pb.currency, cfg.ECONOMY.startCurrency + (aWon ? expectedLose : expectedWin), '비 보상도 공식과 일치(패자도 기본 보상은 받되 더 적다)');
    assert.ok(expectedWin > expectedLose);

    const me = await t.call('GET', '/api/me', { token: ta });
    assert.equal(me.json.me.currency, pa.currency, '/api/me에도 재화가 보임');
  } finally { await t.close(); }
});

test('경기 보상: 중복 지급되지 않는다(멱등성) — 여러 번 조회해도 같은 경기로 두 번 받지 않는다', async () => {
  const t = await boot();
  try {
    const { admin, A, m } = await volleyMatch(t, strong, weak);
    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state');
    const after1 = (await t.call('GET', '/api/admin/overview', { admin })).json.players.find((p) => p.id === A.id).currency;
    await t.call('GET', '/api/state');
    await t.call('GET', '/api/me', { token: await t.login(A) });
    const after2 = (await t.call('GET', '/api/admin/overview', { admin })).json.players.find((p) => p.id === A.id).currency;
    assert.equal(after1, after2, '같은 경기로 재화가 두 번 지급되지 않음');
  } finally { await t.close(); }
});

test('거래 내역: 보상 지급이 거래 내역에 정확히 남는다', async () => {
  const t = await boot();
  try {
    const { admin, A, m } = await volleyMatch(t, strong, weak);
    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state');
    let txs = (await t.call('GET', `/api/admin/players/${A.id}/transactions`, { admin })).json.transactions;
    const effortTxs = txs.filter((x) => x.unit === 'effort');
    assert.equal(effortTxs.length, 1);
    assert.equal(effortTxs[0].kind, 'match_effort');
    assert.equal(effortTxs[0].amount, cfg.EFFORT.matchWin);
    assert.equal(effortTxs[0].balanceAfter, cfg.EFFORT.matchWin);
    assert.equal((await t.call('GET', '/api/me', { token: await t.login(A) })).json.me.effort, cfg.EFFORT.matchWin);
    txs = txs.filter((x) => x.unit !== 'effort');
    assert.equal(txs.length, 1);
    assert.equal(txs[0].kind, 'match_win_reward');
    assert.equal(txs[0].matchId, m.id);
    assert.equal(txs[0].balanceBefore, cfg.ECONOMY.startCurrency);
    assert.equal(txs[0].balanceAfter, cfg.ECONOMY.startCurrency + txs[0].amount);
  } finally { await t.close(); }
});

test('관리자 정정: 경기를 무효 처리하면 지급됐던 보상이 정확히 되돌아간다(기록은 남고, 삭제되지 않는다)', async () => {
  const t = await boot();
  try {
    const { admin, A, B, m } = await volleyMatch(t, strong, weak);
    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state');
    const before = (await t.call('GET', '/api/admin/overview', { admin })).json.players;
    assert.notEqual(before.find((p) => p.id === A.id).currency, cfg.ECONOMY.startCurrency);

    const voidRes = await t.call('POST', `/api/admin/matches/${m.id}/void`, { admin });
    assert.equal(voidRes.status, 200);
    const after = (await t.call('GET', '/api/admin/overview', { admin })).json.players;
    assert.equal(after.find((p) => p.id === A.id).currency, cfg.ECONOMY.startCurrency, '보상이 되돌아가 처음 재화로 복원됨');
    assert.equal(after.find((p) => p.id === B.id).currency, cfg.ECONOMY.startCurrency);

    const allTxs = (await t.call('GET', `/api/admin/players/${A.id}/transactions`, { admin })).json.transactions;
    const effTxs = allTxs.filter((x) => x.unit === 'effort');
    assert.equal(effTxs.length, 2, '노력 지급도 되돌림 기록이 추가됨');
    assert.equal(effTxs.find((x) => x.kind === 'match_effort').reversedByTxId, effTxs.find((x) => x.kind === 'match_effort_reversal').id);
    assert.equal(after.find((p) => p.id === A.id).effort, 0);
    assert.equal(after.find((p) => p.id === B.id).effort, 0);
    const txs = allTxs.filter((x) => x.unit !== 'effort');
    assert.equal(txs.length, 2, '원본 지급 기록은 지우지 않고, 되돌림 기록을 추가함');
    // (승패는 시뮬레이션 결과에 따르므로 이긴 쪽이든 진 쪽이든 되돌림 기록만 확인해요.)
    const original = txs.find((x) => /^match_(win|loss)_reward$/.test(x.kind));
    const reversal = txs.find((x) => /^match_(win|loss)_reward_reversal$/.test(x.kind));
    assert.ok(original && reversal);
    assert.equal(original.reversedByTxId, reversal.id);
    assert.equal(reversal.amount, -original.amount);
  } finally { await t.close(); }
});

test('관리자 정정: 승자를 바꾸면 기존 보상을 되돌리고 새 승자 기준으로 다시 지급한다(같은 승자로 다시 정정하면 아무 일도 없다)', async () => {
  const t = await boot();
  try {
    const { admin, A, B, m } = await volleyMatch(t, strong, weak);
    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state');
    const before = (await t.call('GET', '/api/admin/overview', { admin })).json.players;
    const aBefore = before.find((p) => p.id === A.id).currency, bBefore = before.find((p) => p.id === B.id).currency;
    assert.ok(aBefore > bBefore, '원래는 에이(강팀)가 승자라 보상이 더 큼');

    // 같은 승자로 "정정"해도 보상은 바뀌지 않는다
    await t.call('POST', `/api/admin/matches/${m.id}/winner`, { admin, body: { winnerId: A.id } });
    const same = (await t.call('GET', '/api/admin/overview', { admin })).json.players;
    assert.equal(same.find((p) => p.id === A.id).currency, aBefore);

    // 승자를 비로 바꾸면 보상 관계가 뒤집힌다
    await t.call('POST', `/api/admin/matches/${m.id}/winner`, { admin, body: { winnerId: B.id } });
    const flipped = (await t.call('GET', '/api/admin/overview', { admin })).json.players;
    const aAfter = flipped.find((p) => p.id === A.id).currency, bAfter = flipped.find((p) => p.id === B.id).currency;
    assert.ok(bAfter > aAfter, '정정 후에는 비(이제 승자)가 더 많이 받음');

    // 에이: 원래 받은 승리 보상 + 그걸 되돌리는 기록(새로 받은 패배 보상은 별도 거래로 추가됨)
    const txsA = (await t.call('GET', `/api/admin/players/${A.id}/transactions`, { admin })).json.transactions.filter((x) => x.unit !== 'effort');
    assert.equal(txsA.length, 3);
    assert.deepEqual(txsA.map((x) => x.kind).sort(), ['match_loss_reward', 'match_win_reward', 'match_win_reward_reversal']);
  } finally { await t.close(); }
});

test('관리자: 재화를 지급·차감할 수 있고, 차감으로 잔액이 음수가 되면 거부된다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const grant = await t.call('POST', `/api/admin/players/${A.id}/currency`, { admin, body: { amount: 500, note: '이벤트 지급' } });
    assert.equal(grant.status, 200);
    assert.equal(grant.json.player.currency, cfg.ECONOMY.startCurrency + 500);
    assert.equal(grant.json.transaction.kind, 'admin_grant');

    const over = await t.call('POST', `/api/admin/players/${A.id}/currency`, { admin, body: { amount: -99999 } });
    assert.equal(over.status, 409);
    assert.equal(over.json.code, 'insufficient_funds');

    const deduct = await t.call('POST', `/api/admin/players/${A.id}/currency`, { admin, body: { amount: -200 } });
    assert.equal(deduct.status, 200);
    assert.equal(deduct.json.player.currency, cfg.ECONOMY.startCurrency + 500 - 200);
    assert.equal(deduct.json.transaction.kind, 'admin_deduct');

    assert.equal((await t.call('POST', `/api/admin/players/${A.id}/currency`, { admin, body: { amount: 0 } })).status, 400);
  } finally { await t.close(); }
});

test('예전 방식(사람이 직접 승패 입력)으로 끝난 경기는 경제 보상 대상이 아니다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const ta = await t.login(A), tb = await t.login(B);
    const m = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id, kind: 'manual' } })).json.match;
    await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin: m.pin } });
    await t.call('POST', `/api/matches/${m.id}/result`, { token: ta, body: { winnerId: A.id } });
    const ov = (await t.call('GET', '/api/admin/overview', { admin })).json.players;
    assert.equal(ov.find((p) => p.id === A.id).currency, cfg.ECONOMY.startCurrency);
    assert.equal(ov.find((p) => p.id === B.id).currency, cfg.ECONOMY.startCurrency);
  } finally { await t.close(); }
});
