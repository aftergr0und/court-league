'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const V = require('../src/volley');
const bal = V.balance;
const phys = require('../src/volley/physics');
const penetration = require('../src/volley/penetration');
const stamina = require('../src/volley/stamina');
const attack = require('../src/volley/attack');
const { createCtx } = require('../src/volley/ctx');

const mk = (d, s, a, p = 0) => ({
  S: { defense: d, speed: s, attack: a, penetration: 0 },
  L: { defense: d, speed: s, attack: a, penetration: 0 },
  WS: { defense: d, speed: s, attack: a, penetration: p },
});
const newCtx = (r = V.defaultRoster(), seed = 1) => createCtx({ seed, rosters: [r, r], cfg: bal });

// ---- 능력치 ----
test('최대 체력은 방어력에 비례하고, 능력치는 범위로 정리된다', () => {
  assert.ok(V.hpMax({ defense: 90 }) > V.hpMax({ defense: 30 }));
  assert.equal(V.hpMax({ defense: 100 }), bal.hp.base + bal.hp.perDefense * 100);
  const n = V.normalizeStats({ defense: 500, speed: -3, attack: 50.4, penetration: 9 });
  assert.deepEqual(n.stats, { defense: 200, speed: 0, attack: 50, penetration: 4 });
  assert.ok(V.normalizeStats({ defense: 'x', speed: 1, attack: 1 }).error);
  assert.ok(V.normalizeRoster({ S: {}, L: {}, WS: {} }).error);
});

test('능력치 범위는 0~200이며 경계값(0, 200)도 그대로 들어간다', () => {
  const a = V.normalizeStats({ defense: 0, speed: 200, attack: 0, penetration: 0 });
  assert.deepEqual(a.stats, { defense: 0, speed: 200, attack: 0, penetration: 0 });
  const b = V.normalizeStats({ defense: 200, speed: 0, attack: 200, penetration: 4 });
  assert.deepEqual(b.stats, { defense: 200, speed: 0, attack: 200, penetration: 4 });
});

test('스피드가 높을수록 이동속도가 빠르다(v16: 증폭 후 50%~150% 범위, 스피드 100에서 100%)', () => {
  const lo = V.speedMps({ speed: 0 });
  const hi = V.speedMps({ speed: 200 });
  assert.ok(Math.abs(lo - bal.speed.baseMps * bal.speed.minMul) < 1e-9);
  const fHi = V.ampStat('speed', 200) / bal.stats.max; // 증폭한 스피드(상한 300)가 200을 넘으면 범위를 넘어 달려요
  assert.ok(Math.abs(hi - bal.speed.baseMps * (bal.speed.minMul + (bal.speed.maxMul - bal.speed.minMul) * fHi)) < 1e-9);
  assert.ok(Math.abs(V.speedMps({ speed: 100 }) - bal.speed.baseMps) < 1e-9, '기준 능력치 100에서는 기본 속도 그대로');
  assert.ok(V.speedMps({ speed: 1 }) < V.speedMps({ speed: 199 }));
});

test('공격력이 높을수록 데미지가 크고, 공격 종류별 보정이 적용된다', () => {
  const d = (a, t) => stamina.damageOf(bal, a, t);
  assert.ok(d(90, 'spike_normal') > d(30, 'spike_normal'));
  assert.ok(d(60, 'spike_strong') > d(60, 'spike_normal'));
  assert.ok(d(60, 'serve_normal') < d(60, 'serve_strong'));
  assert.ok(d(60, 'free') < d(60, 'spike_normal'));
});

test('공격력이 높을수록 공이 빠르고 상대에게 더 빨리 도착한다(데미지와 별개로 계산)', () => {
  const avg = (atk) => {
    let sp = 0, fl = 0, st = 0, n = 0;
    for (let s = 1; s <= 300; s++) {
      const ctx = newCtx(mk(50, 50, atk), s);
      const by = ctx.teams[0].byPos.WS;
      const shot = attack.launch(ctx, { by, from: { x: 6.6, y: bal.heights.spike }, tMs: 0, typeKey: 'spike_normal', kind: 'spike' });
      if (shot.fault) continue;
      sp += shot.launchSpeed; fl += shot.flightMs; st += shot.speedStat; n++;
    }
    return { sp: sp / n, fl: fl / n, st: st / n };
  };
  const lo = avg(10), hi = avg(100);
  assert.ok(hi.st > lo.st, '설정된 구속은 공격력에 비례');
  assert.ok(hi.sp > lo.sp, '실제 공 속도도 빠름');
  assert.ok(hi.fl < lo.fl, '더 빨리 도착');
});

// ---- 관통력 ----
const penArgs = (stage, hp) => {
  const from = { x: 3, y: 0.8 };
  const setTarget = { x: 8, y: 2.3 };
  const normal = phys.aim(from, setTarget, 1.15, bal.gravity);
  return { stage, receiverHp: hp, incoming: { vx: -20, vy: -6 }, from, setTarget, normal, passFlightS: 1.15 };
};

test('체력이 남아 있으면 관통력 단계와 상관없이 효과가 없다', () => {
  for (const st of [1, 2, 3, 4]) {
    const a = penArgs(st, 12);
    const r = penetration.apply(bal, a);
    assert.equal(r.applied, false);
    assert.deepEqual(r.vec, a.normal);
  }
});

test('관통력 0단계는 체력이 0이어도 일반 리시브와 똑같다', () => {
  const a = penArgs(0, 0);
  const r = penetration.apply(bal, a);
  assert.equal(r.applied, false);
  assert.deepEqual(r.vec, a.normal);
});

test('관통력 1단계: 공이 높고 빠르게 튀어 올라 세터 쪽으로 향하고 품질이 불안정해진다', () => {
  const a = penArgs(1, 0);
  const r = penetration.apply(bal, a);
  assert.equal(r.applied, true);
  assert.equal(r.forceQuality, 'unstable');
  assert.ok(r.vec.vy > a.normal.vy, '더 높이 뜸');
  assert.ok(r.vec.vx > 0, '세터 방향');
  assert.ok(r.flightS > a.passFlightS, '체공이 길다');
  // 세터 위치에 도달한다
  const x = a.from.x + r.vec.vx * r.flightS;
  assert.ok(Math.abs(x - a.setTarget.x) < 1e-6);
});

test('관통력 2·3단계: 공격 벡터의 일부를 유지하고, 3단계가 더 많이 유지한다', () => {
  const a = penArgs(2, 0);
  const r2 = penetration.apply(bal, a);
  const r3 = penetration.apply(bal, penArgs(3, 0));
  assert.ok(r2.applied && r3.applied);
  assert.ok(r3.retain > r2.retain);
  // 일반 리시브(vx>0)보다 공격 방향(vx<0) 쪽으로 밀린다
  assert.ok(r2.vec.vx < a.normal.vx);
  assert.ok(r3.vec.vx < r2.vec.vx);
});

test('관통력 2·3단계: 공이 매우 빠르면 더 많이 유지된다', () => {
  const slow = penArgs(2, 0);
  slow.incoming = { vx: -10, vy: -3 };
  const fast = penArgs(2, 0);
  fast.incoming = { vx: -28, vy: -3 };
  assert.ok(penetration.apply(bal, fast).retain > penetration.apply(bal, slow).retain);
});

test('관통력 4단계: 리시브가 무시되고 공이 들어온 벡터 그대로 지나간다', () => {
  const a = penArgs(4, 0);
  const r = penetration.apply(bal, a);
  assert.equal(r.mode, 'passThrough');
  assert.deepEqual(r.vec, a.incoming);
});

// ---- 체력 회복 ----
test('득점한 팀은 20~50%, 실점한 팀은 50~80% 회복하고 랠리가 길수록 더 회복한다', () => {
  const ctx = newCtx();
  for (const f of [0, 0.5, 1]) {
    const s = stamina.recoveryRate(ctx, true, f);
    const c = stamina.recoveryRate(ctx, false, f);
    assert.ok(s >= 0.2 - 1e-9 && s <= 0.5 + 1e-9);
    assert.ok(c >= 0.5 - 1e-9 && c <= 0.8 + 1e-9);
  }
  assert.ok(stamina.recoveryRate(ctx, true, 1) > stamina.recoveryRate(ctx, true, 0));
  assert.ok(stamina.recoveryRate(ctx, false, 1) > stamina.recoveryRate(ctx, false, 0));
  assert.equal(stamina.rallyFactor(ctx, 40000), 1);
  assert.equal(stamina.rallyFactor(ctx, 0), 0);
});

test('득점 회복은 최대 체력을 넘지 않고, 짧은 랠리보다 긴 랠리에서 더 많이 회복한다', () => {
  const run = (rallyMs) => {
    const ctx = newCtx();
    for (const p of ctx.players) p.hp = 0;
    stamina.recoverOnPoint(ctx, 0, rallyMs, 0);
    return ctx.teams[1].byPos.WS.hp;
  };
  assert.ok(run(20000) > run(1000));
  const ctx = newCtx();
  stamina.recoverOnPoint(ctx, 0, 20000, 0);
  for (const p of ctx.players) assert.equal(p.hp, p.hpMax);
});

test('리베로만 상시 회복하며 방어력이 높을수록 초당 회복이 빠르다(6단계: 0.5~1%의 3배인 1.5~3%)', () => {
  const ctx = newCtx(mk(0, 50, 50));
  const lo = stamina.regenRate(ctx, ctx.teams[0].byPos.L);
  const ctx2 = newCtx(mk(200, 50, 50));
  const hi = stamina.regenRate(ctx2, ctx2.teams[0].byPos.L);
  assert.ok(Math.abs(lo - 0.015) < 1e-9);
  assert.ok(Math.abs(hi - (0.015 + 0.015 * V.ampStat('defense', 200) / 200)) < 1e-9); // v16: 증폭한 방어력 기준

  const c = newCtx();
  const L = c.teams[0].byPos.L, WS = c.teams[0].byPos.WS;
  L.hp = 10; WS.hp = 10;
  stamina.sync(c, L, 10000); stamina.sync(c, WS, 10000);
  assert.ok(L.hp > 10);
  assert.equal(WS.hp, 10);
});

test('리베로 체력이 0이 되면 3초 동안 상시 회복이 멈췄다가 재개된다', () => {
  const c = newCtx();
  const L = c.teams[0].byPos.L;
  const hit = stamina.applyDamage(c, L, 9999, 1000);
  assert.ok(hit.justDepleted);
  assert.equal(L.hp, 0);
  stamina.sync(c, L, 3900); // 2.9초 경과
  assert.equal(L.hp, 0);
  stamina.sync(c, L, 6000); // 락 해제(4초) 후 2초
  assert.ok(L.hp > 0);
  const expected = L.hpMax * stamina.regenRate(c, L) * 2;
  assert.ok(Math.abs(L.hp - expected) < 1e-6);
});

// ---- 세트 규칙 ----
test('10점 선취, 9:9 이후에는 2점 차가 나야 세트가 끝난다', () => {
  const w = (a, b) => V.setWinner([a, b], bal.rules);
  assert.equal(w(10, 0), 0);
  assert.equal(w(10, 8), 0);
  assert.equal(w(8, 10), 1);
  assert.equal(w(10, 9), null);
  assert.equal(w(9, 10), null);
  assert.equal(w(11, 10), null);
  assert.equal(w(11, 9), 0);
  assert.equal(w(12, 10), 0);
  assert.equal(w(13, 15), 1);
  assert.equal(w(9, 9), null);
});

// ---- 경기 전체 ----
function checkMatch(res) {
  const pts = res.events.filter((e) => e.type === 'point');
  assert.ok(pts.length >= 10);
  let last = -1;
  for (const e of res.events) { assert.ok(e.t >= last, '이벤트는 시간 순서'); last = e.t; }
  const fin = pts[pts.length - 1].score;
  assert.equal(V.setWinner(fin, bal.rules), res.winner);
  assert.ok(Math.max(...fin) >= 10 && Math.abs(fin[0] - fin[1]) >= 2);
  // 점수는 한 번에 1점씩만 오른다
  let prev = [0, 0];
  for (const p of pts) {
    assert.equal(p.score[0] + p.score[1], prev[0] + prev[1] + 1);
    prev = p.score;
  }
  assert.ok(res.events.some((e) => e.type === 'match_end'));
  assert.ok(res.durationMs > 0);
}

test('같은 시드와 로스터는 항상 같은 경기가 된다(서버가 한 번 계산해 모두에게 보여 줄 수 있다)', () => {
  const r = V.defaultRoster();
  const a = V.simulateMatch({ seed: 777, rosters: [r, r] });
  const b = V.simulateMatch({ seed: 777, rosters: [r, r] });
  const c = V.simulateMatch({ seed: 778, rosters: [r, r] });
  assert.equal(JSON.stringify(a.events), JSON.stringify(b.events));
  assert.notEqual(JSON.stringify(a.events), JSON.stringify(c.events));
  checkMatch(a); checkMatch(c);
});

test('경기가 끝나면 승자가 정해지고 10점+2점 차 규칙을 지킨다', () => {
  for (let s = 1; s <= 30; s++) checkMatch(V.simulateMatch({ seed: s, rosters: [V.defaultRoster(), V.defaultRoster()] }));
});

test('극단적인 능력치 조합에서도 경기가 끝나고 NaN이 생기지 않는다', () => {
  const cases = [mk(0, 0, 0, 0), mk(200, 200, 200, 4), mk(0, 200, 200, 4), mk(200, 0, 0, 0), mk(0, 0, 200, 4), mk(200, 200, 0, 0)];
  for (const a of cases) for (const b of cases) {
    for (let s = 1; s <= 3; s++) {
      const res = V.simulateMatch({ seed: s, rosters: [a, b] });
      checkMatch(res);
      assert.ok(res.durationMs < 3600000);
      for (const e of res.events) {
        if (e.type === 'ball') for (const k of ['x0', 'y0', 'vx', 'vy', 'ms']) assert.ok(Number.isFinite(e[k]), `${k} 유한`);
        if (e.type === 'hp_all') for (const v of Object.values(e.hp)) assert.ok(Number.isFinite(v) && v >= 0);
      }
    }
  }
});

test('능력치가 경기 결과에 반영된다(공격·방어 모두 강한 팀이 이긴다)', () => {
  const wins = (a, b, n = 40) => {
    let w = 0;
    for (let s = 1; s <= n; s++) if (V.simulateMatch({ seed: s * 31, rosters: [a, b] }).winner === 0) w++;
    return w;
  };
  assert.ok(wins(mk(90, 90, 90, 2), mk(20, 20, 20, 0)) >= 36);
  assert.ok(wins(mk(20, 20, 20, 0), mk(90, 90, 90, 2)) <= 4);
  // 공격력만 높아도 유리
  assert.ok(wins(mk(50, 50, 95, 0), mk(50, 50, 10, 0)) > 28);
});

test('같은 능력치끼리는 승률이 한쪽으로 치우치지 않는다', () => {
  const r = V.defaultRoster();
  let w = 0; const n = 300;
  for (let s = 1; s <= n; s++) if (V.simulateMatch({ seed: s * 7919, rosters: [r, r] }).winner === 0) w++;
  assert.ok(w > n * 0.4 && w < n * 0.6, `팀0 승 ${w}/${n}`);
});

test('관통력 효과는 체력이 0일 때만 이벤트로 나타난다', () => {
  let effects = 0;
  for (let s = 1; s <= 25; s++) {
    const res = V.simulateMatch({ seed: s, rosters: [mk(30, 50, 100, 3), mk(10, 50, 50, 0)] });
    const hpAt = new Map();
    for (const e of res.events) {
      if (e.type === 'touch' && e.action === 'receive') hpAt.set(e.t + ':' + e.p, e.hp);
      if (e.type === 'effect' && e.kind === 'penetration') {
        effects++;
        assert.equal(hpAt.get(e.t + ':' + e.p), 0, '관통력은 체력 0인 수비에게만');
      }
    }
  }
  assert.ok(effects > 0, '관통력 효과가 실제로 일어나야 함');
});

test('팀 인원은 3명(S, L, WS)이다', () => {
  const res = V.simulateMatch({ seed: 5, rosters: [V.defaultRoster(), V.defaultRoster()] });
  const ms = res.events[0];
  assert.equal(ms.type, 'match_start');
  assert.deepEqual(ms.teams.map((t) => t.players.map((p) => p.pos)), [['S', 'L', 'WS'], ['S', 'L', 'WS']]);
});

test('(12/13 수정) 강화로 200을 넘긴 능력치는 경기에서도 그대로 쓰이고 화면에도 그대로 보인다(최대 overMax)', () => {
  const R = V.defaultRoster(), B = JSON.parse(JSON.stringify(R));
  B.WS.attack = 236; B.WS.speed = 999;
  const st = V.simulateMatch({ seed: 3, rosters: [R, B] }).events[0].teams[1].players.find((p) => p.pos === 'WS').stats;
  assert.equal(st.attack, 236);
  assert.equal(st.speed, V.balance.stats.overMax);
});
