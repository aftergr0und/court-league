'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { eloDelta, tierOf, nextTierOf, computeLeague, playerProfile } = require('../src/league');
const cfg = require('../src/config');

const DAY = cfg.DAY;
const T0 = Date.UTC(2026, 11, 1, 3, 0, 0);

const P = (id, name, extra = {}) => ({ id, name, active: true, createdAt: T0 - DAY, ...extra });
const M = (id, a, b, winnerId, at) => ({ id, a, b, winnerId, status: 'done', finishedAt: at });
const rowOf = (lg, id) => lg.ranking.find((r) => r.playerId === id);

test('ELO: 같은 점수끼리는 K의 절반을 주고받는다', () => {
  assert.equal(eloDelta(1000, 1000), cfg.K_FACTOR / 2);
});

test('ELO: 약자가 이기면 많이, 강자가 이기면 적게, 그래도 최소 1점', () => {
  assert.equal(eloDelta(1000, 1400), 87); // K=96
  assert.equal(eloDelta(2000, 1000), 1);
  assert.ok(eloDelta(1000, 1400) > eloDelta(1400, 1000));
});

test('티어 경계값', () => {
  assert.equal(tierOf(0).id, 'bronze');
  assert.equal(tierOf(cfg.START_RATING).name, '브론즈 3', '시작 점수(500)는 브론즈 3');
  assert.equal(tierOf(549).name, '브론즈 3');
  assert.equal(tierOf(550).name, '브론즈 2');
  assert.equal(tierOf(600).name, '브론즈 1');
  assert.equal(tierOf(649).id, 'bronze');
  assert.equal(tierOf(650).id, 'silver');
  assert.equal(tierOf(650).name, '실버 3');
  assert.equal(tierOf(750).name, '실버 1');
  assert.equal(tierOf(1099).name, '플래티넘 1');
  assert.equal(tierOf(1100).name, '다이아 3');
  assert.equal(tierOf(1200).name, '다이아 1');
  assert.equal(tierOf(1249).name, '다이아 1');
  assert.equal(tierOf(2500).id, 'conqueror'); // (12/12 다이아 위에 마스터·정복자)
  assert.deepEqual(nextTierOf(520), { id: 'bronze', name: '브론즈 2', min: 550, remaining: 30 });
  assert.deepEqual(nextTierOf(630), { id: 'silver', name: '실버 3', min: 650, remaining: 20 });
  assert.equal(nextTierOf(1500), null);
});

test('한 경기: 승자 +K/2, 패자 -K/2, 순위와 승패가 반영된다', () => {
  const lg = computeLeague({ players: [P('a', '가'), P('b', '나'), P('c', '다')], matches: [M('m1', 'a', 'b', 'a', T0)], now: T0 });
  assert.equal(rowOf(lg, 'a').rating, cfg.START_RATING + cfg.K_FACTOR / 2);
  assert.equal(rowOf(lg, 'b').rating, cfg.START_RATING - cfg.K_FACTOR / 2);
  assert.deepEqual(lg.ranking.map((r) => r.playerId), ['a', 'b', 'c'], '경기를 치른 선수가 먼저, 미참가자는 맨 아래');
  assert.equal(rowOf(lg, 'a').rank, 1);
  assert.equal(rowOf(lg, 'b').rank, 2);
  assert.equal(rowOf(lg, 'c').rank, null, '경기 없는 선수는 순위 없음');
  assert.equal(lg.perMatch.get('m1').delta, cfg.K_FACTOR / 2);
});

test('점수는 늘 합이 보존된다(제로섬)', () => {
  const players = [P('a', '가'), P('b', '나'), P('c', '다'), P('d', '라')];
  const ids = players.map((p) => p.id);
  const matches = [];
  for (let i = 0; i < 40; i++) {
    const a = ids[i % 4];
    const b = ids[(i % 4 + 1 + (i % 3)) % 4]; // 오프셋이 1~3이라 a와 절대 같지 않다
    matches.push(M('m' + i, a, b, i % 3 === 0 ? b : a, T0 + i * 1000));
  }
  const lg = computeLeague({ players, matches, now: T0 + DAY });
  const sum = lg.ranking.reduce((s, r) => s + r.rating, 0);
  assert.equal(sum, 4 * cfg.START_RATING);
});

test('완료되지 않았거나 무효인 경기는 점수에 영향이 없다', () => {
  const players = [P('a', '가'), P('b', '나')];
  const matches = [
    { id: 'm1', a: 'a', b: 'b', status: 'waiting' },
    { id: 'm2', a: 'a', b: 'b', status: 'playing' },
    { id: 'm3', a: 'a', b: 'b', status: 'cancelled' },
    { id: 'm4', a: 'a', b: 'b', status: 'void', winnerId: 'a', finishedAt: T0 },
    { id: 'm5', a: 'a', b: 'b', status: 'expired' },
  ];
  const lg = computeLeague({ players, matches, now: T0 });
  assert.equal(rowOf(lg, 'a').rating, cfg.START_RATING);
  assert.equal(lg.leader, null);
});

test('관리자가 승자를 바꾸면 이후 점수가 모두 다시 계산된다', () => {
  const players = [P('a', '가'), P('b', '나')];
  const base = [M('m1', 'a', 'b', 'a', T0), M('m2', 'a', 'b', 'a', T0 + 1000)];
  const before = computeLeague({ players, matches: base, now: T0 + 2000 });
  assert.equal(rowOf(before, 'a').rating, cfg.START_RATING + 48 + 35);
  const flipped = [{ ...base[0], winnerId: 'b' }, base[1]];
  const after = computeLeague({ players, matches: flipped, now: T0 + 2000 });
  // 첫 경기를 B 승으로 정정(K=96): B 548, A 452. 둘째 경기는 약자 A가 이겨 +61: A 513, B 487
  assert.equal(rowOf(after, 'a').rating, cfg.START_RATING + 13);
  assert.equal(rowOf(after, 'b').rating, cfg.START_RATING - 13);
  assert.equal(after.leader.id, 'a');
});

test('챔피언: 1위를 4일 유지해야 얻는다', () => {
  const players = [P('a', '가'), P('b', '나')];
  const matches = [M('m1', 'a', 'b', 'a', T0)];
  const d3 = computeLeague({ players, matches, now: T0 + 3 * DAY });
  assert.equal(d3.champion, null);
  assert.equal(d3.leaderProgress.playerId, 'a');
  assert.equal(d3.leaderProgress.remainingMs, DAY);
  assert.equal(rowOf(d3, 'a').tier.id, 'bronze');

  const d4 = computeLeague({ players, matches, now: T0 + 4 * DAY });
  assert.equal(d4.champion.playerId, 'a');
  assert.equal(d4.leaderProgress, null);
  assert.equal(rowOf(d4, 'a').tier.id, 'champion');
  assert.equal(rowOf(d4, 'a').isChampion, true);
  assert.equal(rowOf(d4, 'a').ratingTier.id, 'bronze', '점수 기준 티어는 따로 남는다');
});

test('챔피언: 1위를 빼앗기면 사라지고, 새 1위는 처음부터 4일을 채워야 한다', () => {
  const players = [P('a', '가'), P('b', '나')];
  const matches = [
    M('m1', 'a', 'b', 'a', T0),
    M('m2', 'b', 'a', 'b', T0 + 5 * DAY), // 5일째에 B가 이겨 A(1016→999)를 추월, B 1001
    M('m3', 'b', 'a', 'b', T0 + 5 * DAY + 1000),
  ];
  const at5 = computeLeague({ players, matches: matches.slice(0, 2), now: T0 + 5 * DAY });
  assert.equal(at5.leader.id, 'b');
  assert.equal(at5.leader.since, T0 + 5 * DAY);
  assert.equal(at5.champion, null, '전 챔피언 A는 칭호를 잃고, B는 아직 0일째');

  const later = computeLeague({ players, matches: matches.slice(0, 2), now: T0 + 9 * DAY });
  assert.equal(later.champion.playerId, 'b');
  assert.equal(later.champion.since, T0 + 5 * DAY);

  // 3번째 경기로 B가 계속 1위를 지켜도 since는 그대로(연속 유지)
  const kept = computeLeague({ players, matches, now: T0 + 9 * DAY });
  assert.equal(kept.leader.since, T0 + 5 * DAY);
});

test('점수가 앞서야 1위가 바뀌고, 바뀐 시점부터 유지 시간을 센다', () => {
  const players = [P('a', '가'), P('b', '나')];
  const lg = computeLeague({ players, matches: [M('m1', 'a', 'b', 'a', T0), M('m2', 'b', 'a', 'b', T0 + 1)], now: T0 + 2 });
  assert.equal(lg.leader.id, 'b', 'B(1001)가 A(999)보다 높으므로 1위가 바뀐다');
  assert.equal(lg.leader.since, T0 + 1);
});

test('동점이면 현재 1위가 자리를 지킨다', () => {
  // 1000점에서 시작한 두 선수가 각각 한 번씩 이겨 정확히 같은 점수가 되는 경우는 없지만,
  // 세 명이 돌려 이기면 같은 점수가 생길 수 있다. 어떤 경우에도 1위는 한 명이며 이전 1위가 우선한다.
  const players = [P('a', '가'), P('b', '나'), P('c', '다')];
  const matches = [M('m1', 'a', 'b', 'a', T0), M('m2', 'b', 'c', 'b', T0 + 1), M('m3', 'c', 'a', 'c', T0 + 2)];
  const lg = computeLeague({ players, matches, now: T0 + 3 });
  const top = lg.ranking[0];
  assert.equal(lg.leader.id, top.playerId, '순위 1위와 챔피언 후보는 항상 일치한다');
});

test('비활성 선수는 순위와 1위에서 빠진다', () => {
  const players = [P('a', '가', { active: false }), P('b', '나'), P('c', '다')];
  const matches = [M('m1', 'a', 'b', 'a', T0), M('m2', 'c', 'b', 'c', T0 + 1000)];
  const lg = computeLeague({ players, matches, now: T0 + 2000 });
  assert.ok(!lg.ranking.some((r) => r.playerId === 'a'));
  assert.equal(lg.leader.id, 'c');
});

test('선수 프로필: 전적, 상대 전적, 연승, 점수 추이', () => {
  const players = [P('a', '가'), P('b', '나'), P('c', '다')];
  const matches = [
    M('m1', 'a', 'b', 'a', T0),
    M('m2', 'a', 'c', 'c', T0 + 1000),
    M('m3', 'b', 'a', 'a', T0 + 2000),
  ];
  const lg = computeLeague({ players, matches, now: T0 + 3000 });
  const pr = playerProfile(lg, players, matches, 'a');
  assert.equal(pr.w, 2);
  assert.equal(pr.l, 1);
  assert.equal(pr.games, 3);
  assert.equal(Math.round(pr.rate * 100), 67);
  assert.deepEqual(pr.streak, { won: true, n: 1 });
  assert.equal(pr.matches[0].matchId, 'm3', '최신 경기가 맨 위');
  assert.equal(pr.history.length, 4);
  assert.equal(pr.history[0].rating, cfg.START_RATING);
  assert.equal(pr.history[pr.history.length - 1].rating, pr.rating);
  const vsB = pr.h2h.find((h) => h.opponentId === 'b');
  assert.deepEqual([vsB.w, vsB.l], [2, 0]);
  assert.equal(playerProfile(lg, players, matches, 'zzz'), null);
});

test('점수 일괄 조정: 조정 시각에 기준 점수 이상인 선수만 delta, 이후 경기는 조정된 점수에서 계속', () => {
  const c = Object.assign({}, cfg, { RATING_ADJUSTMENTS: [{ id: 'x', at: T0 + 10, minRating: 540, delta: -200 }] });
  const players = [P('a', '가'), P('b', '나'), P('c', '다')];
  // a가 b를 이겨 548 / 452. 그다음 조정(a만 540 이상) → a 348. 그 뒤 a가 c를 이김.
  const matches = [M('m1', 'a', 'b', 'a', T0), M('m2', 'a', 'c', 'a', T0 + 20)];
  const lg = computeLeague({ players, matches, now: T0 + 30 }, c);
  const d1 = cfg.K_FACTOR / 2;
  assert.equal(lg.perMatch.get('m2').winnerBefore, cfg.START_RATING + d1 - 200);
  assert.equal(rowOf(lg, 'b').rating, cfg.START_RATING - d1, '기준 미만은 그대로');
  assert.equal(rowOf(lg, 'a').rating, cfg.START_RATING + d1 - 200 + lg.perMatch.get('m2').delta);
  assert.deepEqual(lg.adjustLog.map((x) => [x.playerId, x.delta]), [['a', -200]]);
  // 조정 시각 전이면 아직 적용 안 됨
  const early = computeLeague({ players, matches: [matches[0]], now: T0 + 5 }, c);
  assert.equal(rowOf(early, 'a').rating, cfg.START_RATING + d1);
  // 프로필 점수 추이에 조정이 한 점으로 들어감
  const prof = playerProfile(lg, players, matches, 'a');
  assert.deepEqual(prof.history.map((h) => h.rating), [cfg.START_RATING, cfg.START_RATING + d1, cfg.START_RATING + d1 - 200, rowOf(lg, 'a').rating]);
});

test('낮은 티어 상승 보정: 플래티넘 미만은 이길 때 더 많이 오르고, 보정 시작 전 경기는 그대로', () => {
  const B = cfg.LOW_TIER_BOOST;
  assert.ok(B && B.gainMul > B.lossMul, '상승 배율이 하락 배율보다 크다');
  const c = Object.assign({}, cfg, { RATING_ADJUSTMENTS: [], LOW_TIER_BOOST: Object.assign({}, B, { since: T0 + 10 }) });
  const players = [P('a', '가'), P('b', '나'), P('x', '플래'), P('y', '상대')];
  const base = cfg.K_FACTOR / 2;
  const before = computeLeague({ players, matches: [M('m0', 'a', 'b', 'a', T0)], now: T0 + 1 }, c);
  assert.equal(before.perMatch.get('m0').delta, base, '보정 전 경기는 같은 점수');
  assert.equal(before.perMatch.get('m0').loss, base);
  const lg = computeLeague({ players, matches: [M('m1', 'a', 'b', 'a', T0 + 20)], now: T0 + 30 }, c);
  const pm = lg.perMatch.get('m1');
  assert.equal(pm.delta, Math.round(base * B.gainMul));
  assert.equal(pm.loss, Math.round(base * B.lossMul));
  assert.equal(rowOf(lg, 'a').rating, cfg.START_RATING + pm.delta);
  assert.equal(rowOf(lg, 'b').rating, cfg.START_RATING - pm.loss);
  const prof = playerProfile(lg, players, [M('m1', 'a', 'b', 'a', T0 + 20)], 'b');
  assert.equal(prof.matches[0].delta, -pm.loss);
  assert.equal(prof.matches[0].ratingAfter, cfg.START_RATING - pm.loss);
  // 플래티넘 이상은 보정 없음
  const hi = Object.assign({}, c, { START_RATING: B.below });
  const lg2 = computeLeague({ players, matches: [M('m2', 'x', 'y', 'x', T0 + 20)], now: T0 + 30 }, hi);
  assert.equal(lg2.perMatch.get('m2').delta, lg2.perMatch.get('m2').loss);
});
