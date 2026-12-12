'use strict';
// 랭크 가상 상대(고정 점수 사다리)와 티어 차이 규칙(점수·재화 대폭 감소).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const league = require('../src/league');
const economy = require('../src/economy');
const bots = require('../src/bots');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-rbot-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', allowVirtualPvp: true, now: () => clock.t });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, url, { body, token, admin } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  const admin = (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
  const addUser = async (name) => {
    const r = (await call('POST', '/api/admin/players', { admin, body: { name } })).json;
    const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
    return { id: r.player.id, token };
  };
  const close = () => new Promise((r) => app.server.close(r));
  // 경기를 만들고 끝날 때까지 시간을 보낸 뒤 결과 요약을 돌려줘요.
  const playRanked = async (user, botId) => {
    const res = await call('POST', '/api/ranked-bot', { token: user.token, body: { botId } });
    assert.equal(res.status, 200);
    const m = res.json.match;
    clock.t = m.sim.endsAt + 1000;
    await call('GET', '/api/state');
    const sum = (await call('GET', `/api/matches/${m.id}/summary`, { token: user.token })).json;
    return { m, sum };
  };
  return { app, clock, call, admin, addUser, close, playRanked };
}

test('랭크 가상 상대 사다리: 점수가 고정이고 점점 강해진다', () => {
  assert.ok(bots.TEAMS.length >= 40);
  const ratings = bots.TEAMS.map((t) => t.rating);
  assert.equal(new Set(ratings).size, ratings.length);
  assert.deepEqual(ratings, ratings.slice().sort((x, y) => x - y));
  assert.equal(new Set(bots.TEAMS.map((t) => t.name)).size, bots.TEAMS.length);
  // 처음 9팀의 점수는 그대로(새 팀을 끼워 넣어도 안 바뀜)
  const orig = { sprout: 450, harbor: 550, meadow: 650, ironwood: 750, redwave: 850, granite: 950, aurora: 1050, phantom: 1150, olympus: 1225 };
  for (const [id, r] of Object.entries(orig)) assert.equal(bots.getBot(id).rating, r);
  assert.ok(bots.isRankedBotId('rbot:sprout') && !bots.isRankedBotId('bot:rookie'));
  assert.equal(bots.ratingOf('rbot:olympus'), 1225);
  assert.equal(bots.ratingOf('p_1'), null);
  assert.equal(bots.TEAMS[0].id, 'pebble');
  assert.equal(bots.TEAMS[bots.TEAMS.length - 1].id, 'ironclad');
  assert.equal(bots.getBot('olympus').grade, 'S');
});

test('티어 차이 판정: 세부 티어(브론즈 3 = 0 … 다이아 1 = 14)가 4단계 이상 벌어질 때만', () => {
  assert.equal(cfg.TIER_GAP.minGap, 4);
  assert.equal(league.tierIndex(0), 0);
  assert.equal(league.tierIndex(549), 0);
  assert.equal(league.tierIndex(550), 1); // 브론즈 2
  assert.equal(league.tierIndex(650), 3); // 실버 3
  assert.equal(league.tierIndex(1100), 12); // 다이아 3
  assert.equal(league.tierIndex(1200), 14); // 다이아 1
  assert.equal(league.tierIndex(2000), 20); // 정복자 1 (12/12 추가)
  assert.equal(league.isTierGap(500, 800), true); // 브론즈 3 vs 골드 3(6단계)
  assert.equal(league.isTierGap(500, 700), true); // 브론즈 3 vs 실버 2(4단계)
  assert.equal(league.isTierGap(500, 650), false); // 브론즈 3 vs 실버 3(3단계)
  assert.equal(league.isTierGap(1250, 500), true);
});

test('티어 차이 판정: 정확히 4단계부터', () => {
  assert.equal(league.isTierGap(549, 700), true); // 브론즈 3 vs 실버 2 = 4단계
  assert.equal(league.isTierGap(549, 650), false); // 브론즈 3 vs 실버 3 = 3단계
  assert.equal(league.isTierGap(550, 750), true); // 브론즈 2 vs 실버 1 = 4단계
  assert.equal(league.isTierGap(550, 700), false); // 브론즈 2 vs 실버 2 = 3단계
  assert.equal(league.isTierGap(650, 850), true); // 실버 3 vs 골드 2 = 4단계
  assert.equal(league.isTierGap(650, 800), false); // 실버 3 vs 골드 3 = 3단계
  assert.equal(league.isTierGap(1100, 900), true); // 다이아 3 vs 골드 1 = 4단계
  assert.equal(league.isTierGap(1100, 950), false); // 다이아 3 vs 플래티넘 3 = 3단계
});

test('ELO 계산: 티어 차이가 크면 플레이어끼리도 상승·하락이 1/4로 준다', () => {
  // 브론즈 0 / 실버 520 / 골드 540 으로 좁혀서, 한 판 이긴 사람(548)과 진 사람(452)이 2단계 벌어지게 만든다.
  const c = Object.assign({}, cfg, { TIERS: [{ id: 'bronze', name: '브론즈', min: 0 }, { id: 'silver', name: '실버', min: 520 }, { id: 'gold', name: '골드', min: 540 }], TIER_DIVISIONS: 1, TIER_GAP: Object.assign({}, cfg.TIER_GAP, { minGap: 2 }) }); // 큰 티어 3개만 쓰는 설정이라 2단계로 둔다
  const players = [{ id: 'A', name: 'A', active: true }, { id: 'B', name: 'B', active: true }];
  const mk = (id, t) => ({ id, status: 'done', a: 'A', b: 'B', winnerId: 'A', finishedAt: t });
  const lg = league.computeLeague({ players, matches: [mk('m1', 1), mk('m2', 2)], now: 10 }, c);
  const p1 = lg.perMatch.get('m1'), p2 = lg.perMatch.get('m2');
  assert.equal(p1.gap, false);
  assert.equal(p1.delta, 48);
  assert.equal(p2.gap, true);
  assert.equal(p2.delta, league.eloDelta(548, 452, cfg.K_FACTOR * cfg.TIER_GAP.eloMul));
  assert.equal(p2.delta, 9);
  assert.equal(lg.stats.get('A').rating, 500 + 48 + 9);
  assert.equal(lg.stats.get('B').rating, 500 - 48 - 9);
  // 최소 1점
  assert.equal(league.eloDelta(1250, 450, cfg.K_FACTOR * cfg.TIER_GAP.eloMul), 1);
});

test('가상 상대 경기는 ELO 계산에서 내 점수만 바꾸고, 가상 상대는 순위에 없다', () => {
  const players = [{ id: 'A', name: 'A', active: true }];
  const m = { id: 'm1', status: 'done', a: 'A', b: 'rbot:harbor', winnerId: 'A', finishedAt: 1 };
  const lg = league.computeLeague({ players, matches: [m], now: 10 });
  const pm = lg.perMatch.get('m1');
  assert.equal(pm.loserBefore, 550);
  assert.equal(pm.delta, league.eloDelta(500, 550, cfg.K_FACTOR));
  assert.equal(lg.stats.get('A').rating, 500 + pm.delta);
  assert.equal(lg.stats.size, 1);
  assert.equal(lg.ranking.length, 1);
  const prof = league.playerProfile(lg, players, [m], 'A');
  assert.equal(prof.h2h.length, 0);
  assert.equal(prof.matches[0].opponentName, bots.getBot('harbor').name);
  // 지면 가상 상대의 점수는 그대로, 내 점수만 깎인다
  const lost = league.computeLeague({ players, matches: [Object.assign({}, m, { winnerId: 'rbot:harbor' })], now: 10 });
  assert.equal(lost.stats.get('A').rating, 500 - lost.perMatch.get('m1').delta);
  assert.equal(bots.ratingOf('rbot:harbor'), 550);
});

test('API: 랭크 가상 상대 목록과 경기 — 내 ELO·재화·노력이 보통 경기처럼 바뀌고 가상 상대는 순위에 없다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const list = (await t.call('GET', '/api/ranked-bot', { token: A.token })).json;
    assert.equal(list.bots.length, bots.TEAMS.length);
    assert.ok(list.bots.every((b) => b.theme && b.themeName && b.tagline));
    assert.equal(list.myTier.id, 'bronze');
    assert.equal(list.myRating, cfg.START_RATING);
    const sprout = list.bots.find((b) => b.id === 'sprout');
    assert.equal(sprout.rating, 450);
    assert.equal(sprout.tier.base, '브론즈');
    assert.equal(sprout.gap, false);
    assert.equal(list.bots.find((b) => b.id === 'olympus').gap, true);
    assert.equal((await t.call('GET', '/api/ranked-bot')).status, 401);
    assert.equal((await t.call('POST', '/api/ranked-bot', { token: A.token, body: { botId: 'nope' } })).status, 404);
    assert.equal((await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: 'rbot:sprout' } })).status, 404);

    const before = (await t.call('GET', '/api/me', { token: A.token })).json.me;
    const { m, sum } = await t.playRanked(A, 'sprout');
    assert.equal(m.rbot, 'sprout');
    assert.equal(m.otherName, bots.getBot('sprout').name);
    assert.equal(sum.finished, true);
    assert.equal(sum.rbot, 'sprout');
    assert.equal(sum.tierGap, false);
    const expected = sum.won ? league.eloDelta(500, 450) : -league.eloDelta(450, 500);
    assert.equal(sum.elo.delta, expected);
    assert.equal(sum.elo.ratingAfter, 500 + expected);
    assert.equal(sum.reward, economy.computeReward({ scoreDiff: Math.abs(sum.score[0] - sum.score[1]), avgElo: (500 + 450) / 2, won: sum.won }));
    assert.ok(sum.reward > 0);
    assert.equal(sum.effort, sum.won ? cfg.EFFORT.matchWin : cfg.EFFORT.matchLoss);

    const after = (await t.call('GET', '/api/me', { token: A.token })).json;
    assert.equal(after.me.rating, 500 + expected);
    assert.equal(after.me.w + after.me.l, 1);
    assert.equal(after.me.currency, before.currency + sum.reward);
    assert.equal(after.lastResult.delta, expected);

    // 순위·최근 경기·프로필 상대 전적에는 가상 상대가 없다
    const st = (await t.call('GET', '/api/state')).json;
    assert.equal(st.ranking.length, 1);
    assert.equal(st.recent.length, 0);
    assert.equal(st.players.length, 1);
    assert.equal((await t.call('GET', `/api/players/${A.id}`)).json.h2h.length, 0);

    // 가상 상대의 점수는 두 번째 경기에서도 그대로 450
    const second = await t.playRanked(A, 'sprout');
    const r2 = after.me.rating;
    const e2 = second.sum.won ? league.eloDelta(r2, 450) : -league.eloDelta(450, r2);
    assert.equal(second.sum.elo.delta, e2);

    // 관리자 무효 처리: 점수와 재화가 되돌아온다
    const cur = (await t.call('GET', '/api/me', { token: A.token })).json.me;
    const ov = (await t.call('GET', '/api/admin/overview', { admin: t.admin })).json;
    assert.ok(ov.done.some((d) => d.id === m.id));
    assert.equal((await t.call('POST', `/api/admin/matches/${second.m.id}/void`, { admin: t.admin })).status, 200);
    const fixed = (await t.call('GET', '/api/me', { token: A.token })).json.me;
    assert.equal(fixed.rating, after.me.rating);
    assert.equal(fixed.currency, cur.currency - second.sum.reward);
  } finally { await t.close(); }
});

test('API: 세부 티어가 4단계 이상 차이나면 ELO와 재화가 1/4로 줄고, 동시 경기 수 제한을 같이 쓴다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const before = (await t.call('GET', '/api/me', { token: A.token })).json.me;
    const { sum } = await t.playRanked(A, 'olympus'); // 브론즈(500) vs 다이아(1225)
    assert.equal(sum.tierGap, true);
    const k = cfg.K_FACTOR * cfg.TIER_GAP.eloMul;
    const expected = sum.won ? league.eloDelta(500, 1225, k) : -league.eloDelta(1225, 500, k);
    assert.equal(sum.elo.delta, expected);
    assert.ok(Math.abs(sum.elo.delta) <= 24);
    const full = economy.computeReward({ scoreDiff: Math.abs(sum.score[0] - sum.score[1]), avgElo: (500 + 1225) / 2, won: sum.won });
    assert.equal(sum.reward, Math.round(full * cfg.TIER_GAP.rewardMul));
    assert.ok(sum.reward < full);
    assert.equal(sum.effort, sum.won ? cfg.EFFORT.matchWin : cfg.EFFORT.matchLoss); // 노력은 그대로
    const after = (await t.call('GET', '/api/me', { token: A.token })).json.me;
    assert.equal(after.currency, before.currency + sum.reward);

    // 3단계 차이(브론즈 3 vs 실버 3 = 650)는 줄지 않는다
    const near = await t.playRanked(A, 'meadow');
    assert.equal(near.sum.tierGap, false);
    assert.equal(near.sum.tierGap, league.isTierGap(after.rating, 650));

    // 동시 경기 수 제한
    for (let i = 0; i < cfg.MAX_OPEN_MATCHES; i++) assert.equal((await t.call('POST', '/api/ranked-bot', { token: A.token, body: { botId: 'harbor' } })).status, 200);
    const over = await t.call('POST', '/api/ranked-bot', { token: A.token, body: { botId: 'harbor' } });
    assert.equal(over.status, 409);
    assert.equal(over.json.code, 'too_many');
  } finally { await t.close(); }
});
