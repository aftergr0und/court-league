'use strict';
// 리베로 민첩성(반응속도·빠른 공 리시브)과 슬라이딩 리시브.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../src/volley');
const reception = require('../src/volley/reception');
const { createCtx } = require('../src/volley/ctx');

const bal = V.balance;
const rosterWith = (agility) => { const r = V.defaultRoster(); r.L.agility = agility; return r; };

test('민첩성: 리베로에게만 붙고, 없으면 기본값 100, 범위는 0~200', () => {
  const n = V.normalizeRoster({ S: { defense: 1, speed: 1, attack: 1, agility: 50 }, L: { defense: 1, speed: 1, attack: 1 }, WS: { defense: 1, speed: 1, attack: 1 } });
  assert.equal(n.roster.L.agility, bal.stats.agilityDefault);
  assert.equal(n.roster.S.agility, undefined);
  assert.equal(n.roster.WS.agility, undefined);
  const hi = V.normalizeRoster(Object.assign(V.defaultRoster(), { L: { defense: 1, speed: 1, attack: 1, agility: 999 } }));
  assert.equal(hi.roster.L.agility, bal.stats.overMax, "경기 로스터는 강화로 넘긴 값을 overMax(300)까지 받아요");
  assert.equal(V.defaultRoster().L.agility, 100);
});

test('민첩성이 높을수록 반응이 빠르고 빠른 공 감점이 작다(100이면 예전과 같음)', () => {
  const ctxOf = (ag) => createCtx({ seed: 1, rosters: [rosterWith(ag), rosterWith(ag)], cfg: bal });
  const L = (ctx) => ctx.teams[0].byPos.L;
  const base = bal.roles.L.reactionMs;
  const c100 = ctxOf(100), c200 = ctxOf(200), c0 = ctxOf(0);
  assert.ok(Math.abs(reception.reactionOf(c100, L(c100)) - base) < 1e-9);
  assert.ok(reception.reactionOf(c200, L(c200)) < base);
  assert.ok(reception.reactionOf(c0, L(c0)) > base);
  assert.ok(Math.abs(reception.speedPenaltyMul(c100, L(c100)) - 1) < 1e-9);
  // 아주 빠른 공(speedNorm 1)에서 민첩 200 리베로의 성공 확률이 더 높다
  const p200 = reception.probabilities(c200, L(c200), 0.2, 1, 0).success;
  const p100 = reception.probabilities(c100, L(c100), 0.2, 1, 0).success;
  assert.ok(p200 > p100 + 0.05, `민첩 200(${p200}) > 민첩 100(${p100})`);
  // 리베로가 아니면 민첩성 영향 없음
  const ws = c200.teams[0].byPos.WS;
  assert.equal(reception.reactionOf(c200, ws), bal.roles.WS.reactionMs);
  assert.equal(reception.speedPenaltyMul(c200, ws), 1);
});

test('민첩성 높은 리베로 팀이 더 자주 이긴다', () => {
  let w = 0;
  for (let s = 1; s <= 40; s++) if (V.simulateMatch({ seed: s, rosters: [rosterWith(200), rosterWith(0)] }).winner === 0) w++;
  assert.ok(w >= 24, `민첩 200 vs 0 승수 ${w}/40`);
});

test('슬라이딩: 가끔 나오고, 리베로만 하며, 스파이크를 받거나 팀원 실패를 살린다', () => {
  let slides = 0, saves = 0, receives = 0;
  for (let s = 1; s <= 30; s++) {
    const r = V.simulateMatch({ seed: s, rosters: [V.defaultRoster(), V.defaultRoster()] });
    const events = r.events;
    for (let i = 0; i < events.length; i++) {
      const e = events[i];
      if (e.type !== 'touch' || e.action !== 'receive') continue;
      receives++;
      if (!e.slide) continue;
      assert.equal(e.p.slice(1), 'L', '슬라이딩은 리베로만');
      assert.ok(['bad', 'ok', 'good', 'perfect'].includes(e.grade));
      if (e.save) saves++; else slides++;
    }
  }
  assert.ok(slides > 0, '먼 스파이크를 슬라이딩으로 받은 적이 있어야 함');
  assert.ok(saves > 0, '팀원의 리시브 실패를 슬라이딩으로 살리려 한 적이 있어야 함');
  assert.ok((slides + saves) / receives < 0.15, `슬라이딩은 가끔이어야 함(${slides + saves}/${receives})`);
});

test('슬라이딩으로 받은 스파이크는 데미지를 1.5배 받는다', () => {
  assert.equal(bal.slide.damageMul, 1.5);
  let n = 0;
  for (let s = 1; s <= 30; s++) {
    const r = V.simulateMatch({ seed: s, rosters: [V.defaultRoster(), V.defaultRoster()] });
    for (const e of r.events) if (e.type === 'touch' && e.action === 'receive' && e.slide && !e.save) n++;
  }
  assert.ok(n > 0);
  // 엔진 단위 확인: 같은 공격을 슬라이딩으로 받으면 체력 감소가 1.5배
  const stamina = require('../src/volley/stamina');
  const c1 = createCtx({ seed: 1, rosters: [V.defaultRoster(), V.defaultRoster()], cfg: bal });
  const L = c1.teams[0].byPos.L;
  const h = stamina.applyDamage(c1, L, 20 * bal.slide.damageMul, 0);
  assert.ok(Math.abs(h.dmg - 30) < 1e-9);
});

test('슬라이딩 설정이 없으면 슬라이딩이 일어나지 않는다', () => {
  const cfg = Object.assign({}, bal, { slide: null });
  for (let s = 1; s <= 5; s++) {
    const r = V.simulateMatch({ seed: s, rosters: [V.defaultRoster(), V.defaultRoster()], cfg });
    assert.ok(!r.events.some((e) => e.slide));
  }
});
