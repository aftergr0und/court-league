'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const progression = require('../src/progression');

/* ---------------- 순수 함수(src/progression.js) 단위 테스트 ---------------- */

test('expToNext: 레벨이 오를수록 다음 레벨까지 필요한 경험치가 늘어난다(80 + 15×(L-1))', () => {
  assert.equal(progression.expToNext(1), 80);
  assert.equal(progression.expToNext(2), 95);
  assert.equal(progression.expToNext(10), 215);
});

test('grantExp: 경험치가 모자라면 레벨은 그대로고 경험치만 쌓인다', () => {
  const r = progression.grantExp({ level: 1, exp: 0 }, 60);
  assert.deepEqual(r, { level: 1, exp: 60, leveledUp: false, levelsGained: 0 });
});

test('grantExp: 딱 필요한 만큼 모이면 레벨이 오르고 남는 경험치는 0이다', () => {
  const r = progression.grantExp({ level: 1, exp: 0 }, 80); // expToNext(1) = 80
  assert.deepEqual(r, { level: 2, exp: 0, leveledUp: true, levelsGained: 1 });
});

test('grantExp: 한 번에 여러 레벨이 오를 수 있고(이월 처리), 남은 경험치가 정확히 계산된다', () => {
  // L1→2 필요 80, L2→3 필요 95 → 총 175 필요. 180을 주면 레벨3, 남은 경험치 5, 2레벨 상승.
  const r = progression.grantExp({ level: 1, exp: 0 }, 180);
  assert.deepEqual(r, { level: 3, exp: 5, leveledUp: true, levelsGained: 2 });
});

test('grantExp: 이미 가지고 있던 경험치와 새로 받는 경험치를 합산해서 레벨업을 계산한다', () => {
  const r = progression.grantExp({ level: 1, exp: 70 }, 20); // 70+20=90 ≥ 80(expToNext(1)) → 레벨업, 남은 10
  assert.deepEqual(r, { level: 2, exp: 10, leveledUp: true, levelsGained: 1 });
});

test('grantExp: 최고 레벨(30)에서는 더 레벨업하지 않고, 경험치도 쌓지 않는다(버림)', () => {
  const r = progression.grantExp({ level: progression.MAX_LEVEL, exp: 0 }, 99999);
  assert.deepEqual(r, { level: progression.MAX_LEVEL, exp: 0, leveledUp: false, levelsGained: 0 });
});

test('grantExp: 레벨 49에서 아주 큰 경험치를 받아도 레벨 50을 넘지 않고, 초과분은 버려진다', () => {
  const r = progression.grantExp({ level: progression.MAX_LEVEL - 1, exp: 0 }, 999999);
  assert.equal(r.level, progression.MAX_LEVEL);
  assert.equal(r.exp, 0);
  assert.ok(r.leveledUp);
  assert.equal(r.levelsGained, 1);
});

/* ---------------- 서버 통합 테스트 ---------------- */

const strong = { S: { defense: 100, speed: 100, attack: 100, penetration: 4 }, L: { defense: 100, speed: 100, attack: 100, penetration: 4 }, WS: { defense: 100, speed: 100, attack: 100, penetration: 4 } };
const weak = { S: { defense: 1, speed: 1, attack: 1, penetration: 0 }, L: { defense: 1, speed: 1, attack: 1, penetration: 0 }, WS: { defense: 1, speed: 1, attack: 1, penetration: 0 } };

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-growth-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', now: () => clock.t });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, url, { body, token, admin } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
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

// 관리자가 새로 등록한 선수단은 항상 레벨 50(=잠재능력치 전부 반영)으로 시작합니다(1단계부터의 결정 — 기존
// 플레이어에게 불이익을 주지 않기 위한 임시 placeholder). 성장 시스템이 실제로 레벨을 끌어올리는 모습을
// 보려면, 테스트에서 직접 레벨을 낮춰 둡니다. 5단계(마켓)부터는 구매한 선수가 레벨 1부터 시작하므로
// 이 전처리가 필요 없어집니다.
function lowerLevel(app, player, level, exp = 0) {
  for (const id of player.ownedAthleteIds) {
    const a = app.store.data.athletes.find((x) => x.id === id);
    a.level = level;
    a.exp = exp;
  }
}

async function volleyMatch(t, rosterA, rosterB, { startLevel } = {}) {
  const admin = await t.adminLogin();
  const A = await t.addPlayer(admin, '에이', rosterA);
  const B = await t.addPlayer(admin, '비', rosterB);
  if (startLevel != null) { lowerLevel(t.app, A, startLevel); lowerLevel(t.app, B, startLevel); }
  const ta = await t.login(A), tb = await t.login(B);
  const created = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
  await t.call('POST', `/api/matches/${created.id}/join`, { token: tb, body: { pin: created.pin } });
  const st = await t.call('POST', `/api/matches/${created.id}/start`, { token: ta });
  return { admin, A, B, ta, tb, m: st.json.match };
}

function athleteSnapshot(app) {
  return app.store.data.athletes.map((a) => ({ id: a.id, level: a.level, exp: a.exp }));
}

test('선수 성장: 경기가 끝나면 출전 선수 6명 모두에게 기여도 비율대로 경험치가 지급된다(공식과 정확히 대조)', async () => {
  const t = await boot();
  try {
    const { m } = await volleyMatch(t, strong, weak, { startLevel: 1 });
    const before = {};
    for (const a of t.app.store.data.athletes) before[a.id] = { level: a.level, exp: a.exp };

    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state'); // sweep() 유도

    const rawMatch = t.app.store.data.matches.find((x) => x.id === m.id);
    assert.ok(rawMatch.growthApplied, '경기가 끝나면 성장 지급도 함께 처리된다');
    const contrib = rawMatch.sim.contrib;
    assert.ok(contrib, 'contrib가 시뮬레이션 결과에 저장되어 있어야 한다');

    const G = cfg.GROWTH;
    const lineup = rawMatch.sim.lineup;
    const sideTeam = { a: 0, b: 1 };
    let anyBonus = false;
    for (const side of ['a', 'b']) {
      const ids = lineup[side];
      const entries = ['S', 'L', 'WS'].map((pos) => ({ id: ids[pos], c: Math.max(0, contrib[`${sideTeam[side]}${pos}`] || 0) }));
      const total = entries.reduce((s, e) => s + e.c, 0);
      for (const e of entries) {
        const share = total > 0 ? e.c / total : 0;
        if (share > 0) anyBonus = true;
        const exp = Math.round(G.matchBaseExp + G.matchBonusExp * share);
        const expected = progression.grantExp(before[e.id], exp);
        const actual = t.app.store.data.athletes.find((x) => x.id === e.id);
        assert.equal(actual.level, expected.level, `${e.id} 레벨이 기대값과 일치해야 한다`);
        assert.equal(actual.exp, expected.exp, `${e.id} 경험치가 기대값과 일치해야 한다`);
      }
    }
    assert.ok(anyBonus, '적어도 한 선수는 기여도 보너스를 받아야 한다(테스트가 공식을 제대로 검증했는지 확인)');

    // 멱등성: sweep을 여러 번 더 돌려도 같은 경기로 경험치가 두 번 지급되지 않는다
    const snap1 = athleteSnapshot(t.app);
    await t.call('GET', '/api/state');
    await t.call('GET', '/api/state');
    const snap2 = athleteSnapshot(t.app);
    assert.deepEqual(snap1, snap2, '같은 경기로 경험치가 두 번 지급되지 않음');
  } finally { await t.close(); }
});

test('관리자 정정: 경기를 무효 처리하면 지급됐던 경험치/레벨이 지급 직전 상태로 정확히 되돌아간다', async () => {
  const t = await boot();
  try {
    const { admin, m } = await volleyMatch(t, strong, weak, { startLevel: 1 });
    const before = {};
    for (const a of t.app.store.data.athletes) before[a.id] = { level: a.level, exp: a.exp };

    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state');

    const changed = t.app.store.data.athletes.some((a) => a.level !== before[a.id].level || a.exp !== before[a.id].exp);
    assert.ok(changed, '성장 지급이 실제로 일어나야 한다');

    const voidRes = await t.call('POST', `/api/admin/matches/${m.id}/void`, { admin });
    assert.equal(voidRes.status, 200);

    for (const a of t.app.store.data.athletes) {
      assert.equal(a.level, before[a.id].level, `${a.id} 레벨이 무효 처리 후 원래대로 돌아와야 한다`);
      assert.equal(a.exp, before[a.id].exp, `${a.id} 경험치가 무효 처리 후 원래대로 돌아와야 한다`);
    }
    const rawMatch = t.app.store.data.matches.find((x) => x.id === m.id);
    assert.equal(rawMatch.growthApplied, false);
  } finally { await t.close(); }
});

test('관리자 정정: 승자를 바꿔도 경험치 지급액은 바뀌지 않는다(기여도 기반이라 승패와 무관함)', async () => {
  const t = await boot();
  try {
    const { admin, B, m } = await volleyMatch(t, strong, weak, { startLevel: 1 });
    t.clock.t = m.sim.endsAt + 1;
    await t.call('GET', '/api/state');
    const snap1 = athleteSnapshot(t.app);

    await t.call('POST', `/api/admin/matches/${m.id}/winner`, { admin, body: { winnerId: B.id } });
    const snap2 = athleteSnapshot(t.app);
    assert.deepEqual(snap1, snap2);
  } finally { await t.close(); }
});

test('훈련: 노력을 내고 보유 선수에게 즉시 경험치를 지급받을 수 있다(레벨업 포함)', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const athleteId = A.ownedAthleteIds[0];
    const a0 = t.app.store.data.athletes.find((x) => x.id === athleteId);
    a0.level = 1; a0.exp = 90;
    const beforeState = { level: a0.level, exp: a0.exp };
    t.app.store.data.players.find((x) => x.id === A.id).effort = 100;

    const ta = await t.login(A);
    const tier = cfg.TRAINING.basic;
    const res = await t.call('POST', `/api/me/athletes/${athleteId}/train`, { token: ta, body: { tier: 'basic' } });
    assert.equal(res.status, 200);

    const expected = progression.grantExp(beforeState, tier.exp);
    assert.equal(res.json.athlete.level, expected.level);
    assert.equal(res.json.athlete.exp, expected.exp);
    assert.equal(res.json.leveledUp, expected.leveledUp);
    assert.equal(res.json.effort, 100 - tier.effort);
    assert.equal(res.json.currency, undefined);

    const txs = (await t.call('GET', `/api/admin/players/${A.id}/transactions`, { admin })).json.transactions;
    assert.equal(txs.length, 1);
    assert.equal(txs[0].kind, 'effort_training');
    assert.equal(txs[0].unit, 'effort');
    assert.equal(txs[0].amount, -tier.effort);
    assert.equal(txs[0].athleteId, athleteId);
  } finally { await t.close(); }
});

test('훈련: 노력이 부족하면 거부되고 잔액·경험치 모두 바뀌지 않는다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const athleteId = A.ownedAthleteIds[0];
    const a0 = t.app.store.data.athletes.find((x) => x.id === athleteId);
    a0.level = 1; a0.exp = 0;
    const ta = await t.login(A);
    t.app.store.data.players.find((x) => x.id === A.id).effort = 10; // 어떤 상위 등급 비용보다 작게

    const res = await t.call('POST', `/api/me/athletes/${athleteId}/train`, { token: ta, body: { tier: 'special' } });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, 'insufficient_effort');

    const me = await t.call('GET', '/api/me', { token: ta });
    assert.equal(me.json.me.effort, 10, '실패하면 잔액이 바뀌지 않음');
    const a1 = t.app.store.data.athletes.find((x) => x.id === athleteId);
    assert.equal(a1.level, 1);
    assert.equal(a1.exp, 0, '실패하면 경험치도 바뀌지 않음');
  } finally { await t.close(); }
});

test('훈련: 이미 만렙인 선수는 훈련할 수 없다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이'); // 기본 선수단은 레벨 10으로 시작하므로 최고 레벨로 올려 둡니다
    const ta = await t.login(A);
    t.app.store.data.athletes.find((x) => x.id === A.ownedAthleteIds[0]).level = progression.MAX_LEVEL;
    const res = await t.call('POST', `/api/me/athletes/${A.ownedAthleteIds[0]}/train`, { token: ta, body: { tier: 'basic' } });
    assert.equal(res.status, 409);
    assert.equal(res.json.code, 'max_level');
  } finally { await t.close(); }
});

test('훈련: 소유하지 않은 선수나 잘못된 등급은 거부된다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const ta = await t.login(A);
    const notMine = await t.call('POST', `/api/me/athletes/${B.ownedAthleteIds[0]}/train`, { token: ta, body: { tier: 'basic' } });
    assert.equal(notMine.status, 404);
    assert.equal(notMine.json.code, 'no_athlete');

    const badTier = await t.call('POST', `/api/me/athletes/${A.ownedAthleteIds[0]}/train`, { token: ta, body: { tier: 'legendary' } });
    assert.equal(badTier.status, 400);
    assert.equal(badTier.json.code, 'bad_tier');
  } finally { await t.close(); }
});

test('GET /api/me와 /api/me/athletes 모두 선수 성장 상태(레벨·경험치·다음 레벨까지 필요량)를 보여준다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const ta = await t.login(A);

    const list = await t.call('GET', '/api/me/athletes', { token: ta });
    assert.equal(list.json.athletes.length, 3);
    const one = list.json.athletes[0];
    assert.ok(['S', 'L', 'WS'].includes(one.position));
    assert.equal(one.level, progression.START_LEVEL, '기본 선수는 레벨 10으로 시작');
    assert.equal(one.maxLevel, false);
    assert.ok(one.currentStats);
    assert.equal(one.expToNext, progression.expToNext(progression.START_LEVEL));

    const me = await t.call('GET', '/api/me', { token: ta });
    assert.equal(me.json.athletes.length, 3);
  } finally { await t.close(); }
});
