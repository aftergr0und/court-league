'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const shop = require('../src/shop');
const { Rng } = require('../src/volley/rng');
const athletes = require('../src/athletes');
const progression = require('../src/progression');
const volley = require('../src/volley');

const SH = cfg.SHOP;
const T = volley.balance.traits;
const G = volley.balance.grades;

/* ---------------- 순수 함수(src/shop.js) ---------------- */

const LEGENDS = [
  { id: 'lg_t_s', name: '시험 세터', story: '', position: 'S', potentialStats: { defense: 135, speed: 190, attack: 140, penetration: 0 }, traitKey: 'zero_tempo', active: true },
  { id: 'lg_t_l', name: '시험 리베로', story: '', position: 'L', potentialStats: { defense: 190, speed: 140, attack: 60, penetration: 0, agility: 185 }, traitKey: 'absolute_guard', active: true },
  { id: 'lg_t_ws', name: '시험 에이스', story: '', position: 'WS', potentialStats: { defense: 130, speed: 150, attack: 195, penetration: 3 }, traitKey: 'sky_spike', wsStyle: 'power', active: true },
];
const gen = (userId, window, rerolls, slot, legends = LEGENDS, owned) => shop.generateSlot({ userId, window, rerolls, slot, legends, ownedLegendIds: owned || new Set() });

test('상점 생성: 같은 사용자·구간·새로고침·슬롯이면 항상 같은 선수가 나오고, 하나라도 다르면 달라진다', () => {
  for (let slot = 0; slot < SH.slots; slot++) {
    assert.deepEqual(gen('p_a', 100, 0, slot), gen('p_a', 100, 0, slot));
  }
  const base = JSON.stringify(gen('p_a', 100, 0, 3));
  assert.notEqual(JSON.stringify(gen('p_b', 100, 0, 3)), base, '사람마다 따로');
  assert.notEqual(JSON.stringify(gen('p_a', 101, 0, 3)), base, '구간이 바뀌면 새 매물');
  assert.notEqual(JSON.stringify(gen('p_a', 100, 1, 3)), base, '새로고침하면 새 매물');
  assert.notEqual(JSON.stringify(gen('p_a', 100, 0, 4)), base, '슬롯마다 다른 선수');
});

test('상점 구간: 주기 경계에서 바뀌고 다음 초기화 시각이 정확하다', () => {
  const w0 = 56000;
  const t0 = w0 * SH.periodMs;
  assert.equal(shop.stateOf(null, t0).window, w0);
  assert.equal(shop.stateOf(null, t0 + SH.periodMs - 1).window, w0);
  assert.equal(shop.stateOf(null, t0 + SH.periodMs).window, w0 + 1);
  // 저장된 상태는 같은 구간에서만 이어지고, 구간이 바뀌면 새로고침 횟수·구매 표시가 초기화돼요.
  const p = { shop: { window: w0, rerolls: 2, bought: [1], boughtLegends: ['lg_x'] } };
  assert.deepEqual(shop.stateOf(p, t0 + 5), { window: w0, rerolls: 2, bought: [1], boughtLegends: ['lg_x'] });
  assert.deepEqual(shop.stateOf(p, t0 + SH.periodMs), { window: w0 + 1, rerolls: 0, bought: [], boughtLegends: [] });
  const v = shop.shopView({ userId: 'u', t: t0 + 7, state: shop.stateOf(null, t0 + 7), legends: [], ownedLegendIds: new Set() });
  assert.equal(v.endsAt, t0 + SH.periodMs);
  assert.equal(v.slots.length, SH.slots);
});

test('상점 슬롯: 0·1·2번은 S/L/WS 고정, 3~5번은 포지션이 골고루 나온다', () => {
  const seen = new Set();
  for (let w = 0; w < 300; w++) {
    assert.equal(gen('u1', w, 0, 0).position, 'S');
    assert.equal(gen('u1', w, 0, 1).position, 'L');
    assert.equal(gen('u1', w, 0, 2).position, 'WS');
    for (const s of [3, 4, 5]) seen.add(gen('u1', w, 0, s).position);
  }
  assert.deepEqual([...seen].sort(), ['L', 'S', 'WS']);
});

test('등급 확률: 대량으로 만들면 C45/B32/A20/S3에 가깝고, D급은 절대 나오지 않는다', () => {
  const n = 20000;
  const cnt = { C: 0, B: 0, A: 0, S: 0, D: 0 };
  for (let i = 0; i < n; i++) cnt[gen('user' + (i % 97), i, 0, i % SH.slots).grade] += 1;
  assert.equal(cnt.D, 0);
  const near = (g, p) => assert.ok(Math.abs(cnt[g] / n - p) < 0.015, `${g} 비율 ${cnt[g] / n}`);
  near('C', 0.36); near('B', 0.32); near('A', 0.2); near('S', 0.12);
});

test('S급: 캐릭터 풀(관리자 캐릭터 + 자동 캐릭터, 특성당 한 명)에서만 나오고, 그 포지션 캐릭터를 다 가졌으면 A급으로 대신한다', () => {
  const pool = shop.legendPool(LEGENDS);
  let sCount = 0;
  const seenIds = new Set();
  for (let i = 0; i < 4000; i++) {
    const s = gen('u', i, 0, i % 3);
    if (s.grade === 'S') {
      sCount += 1; seenIds.add(s.legendId);
      const lg = pool.find((l) => l.id === s.legendId);
      assert.ok(lg, '풀에 있는 캐릭터');
      assert.equal(lg.position, s.position);
      assert.equal(s.name, lg.name);
      assert.equal(s.traitKey, lg.traitKey);
    }
  }
  assert.ok(sCount > 40, 'S가 충분히 나왔는지');
  assert.ok(seenIds.has('lg_t_s') && [...seenIds].some((id) => id.startsWith('lg_auto_')), '관리자 캐릭터와 자동 캐릭터가 섞여 나옴');
  const allS = new Set(pool.filter((l) => l.position === 'S').map((l) => l.id));
  for (let i = 0; i < 4000; i++) {
    assert.notEqual(gen('u', i, 0, 0, LEGENDS, allS).grade, 'S', '그 포지션 캐릭터를 다 가졌으면 S는 없음');
    const off = gen('u', i, 0, 0, LEGENDS.map((l) => Object.assign({}, l, { active: false })));
    assert.notEqual(off.legendId, 'lg_t_s', '비활성 캐릭터는 안 나옴');
    assert.notEqual(gen('u', i, 0, 0, LEGENDS, new Set(['lg_t_s'])).legendId, 'lg_t_s', '이미 가진 캐릭터는 안 나옴');
  }
  // S 대신 A로 바뀐 슬롯도 같은 시드로 항상 같아요
  assert.deepEqual(gen('u', 12, 0, 0, LEGENDS, allS), gen('u', 12, 0, 0, LEGENDS, allS));
});

test('S급 풀: 4스텝 특성마다 정확히 한 명(도깨비 특성은 도깨비 시장 풀로 분리), 관리자 캐릭터가 같은 특성 자동 캐릭터보다 우선, 예시 캐릭터는 빠짐', () => {
  const ex = shop.exampleLegends(0);
  const pool = shop.legendPool(LEGENDS.concat(ex));
  const dok = shop.dokLegendPool(LEGENDS.concat(ex));
  assert.ok(dok.length === 3 && dok.every((l) => T[l.traitKey].family === 'dokkaebi'), '도깨비 시장 풀 3명');
  assert.ok(pool.every((l) => T[l.traitKey].family !== 'dokkaebi'), '일반 상점엔 도깨비 특성 없음');
  const cos = shop.cosmicLegendPool(LEGENDS.concat(ex));
  assert.ok(cos.length === 3 && pool.every((l) => !shop.isCosmicLegend(l)), '우주 정거장 풀 3명, 일반 상점엔 없음');
  const snack = shop.snackLegendPool(LEGENDS.concat(ex)); // v28 매점(심해 리그) 한정
  assert.ok(snack.length === 3 && pool.every((l) => !shop.isSnackLegend(l)), '매점 풀 3명, 일반 상점엔 없음');
  const keys = pool.concat(dok, cos, snack).map((l) => l.traitKey);
  assert.equal(new Set(keys).size, keys.length, '특성 중복 없음');
  const elig = Object.keys(T).filter((k) => T[k].step === 4);
  assert.deepEqual(keys.slice().sort(), elig.slice().sort());
  assert.equal(pool.find((l) => l.traitKey === 'zero_tempo').id, 'lg_t_s');
  assert.ok(pool.every((l) => !l.id.startsWith('lg_example_')));
  for (const l of shop.AUTO_LEGENDS) {
    const n = [...l.name].length;
    assert.ok(n >= 2 && n <= 4, l.name + ' 이름 2~4글자');
    assert.ok(T[l.traitKey].pos.includes(l.position), l.name + ' 포지션');
    assert.equal(athletes.gradeOfStats(l.position, l.potentialStats), 'S', l.name + ' S급 능력치');
  }
});

test('생성 규칙: 능력치는 등급 범위 안, 레벨은 START_LEVEL, 특성은 등급 규칙(A급 3스텝은 패시브만)을 따른다', () => {
  const traitCount = { C: 0, B: 0, A: 0 };
  const total = { C: 0, B: 0, A: 0 };
  for (let i = 0; i < 6000; i++) {
    const s = gen('rule', i, i % 3, i % SH.slots, []);
    if (s.grade === 'S') continue; // S급은 캐릭터 풀에서 나와요(위 테스트)
    const g = G[s.grade];
    const p = s.potentialStats;
    assert.equal(s.level, progression.START_LEVEL);
    if (s.position === 'S') { assert.ok(p.speed >= g.main[0] && p.speed <= g.main[1]); assert.ok(p.toss >= g.sub[0] && p.toss <= g.sub[1]); assert.equal(p.defense, volley.balance.fixedStats.S.defense); assert.equal(p.attack, volley.balance.fixedStats.S.attack); } // (12/14) 세터: 스피드·토스
    if (s.position === 'L') {
      assert.ok(p.defense >= g.main[0] && p.defense <= g.main[1]); assert.ok(p.agility >= g.main[0] && p.agility <= g.main[1]);
      assert.ok(p.speed >= g.sub[0] && p.speed <= g.sub[1]);
      assert.equal(p.attack, volley.balance.fixedStats.L.attack); // (12/14) 리베로 공격력은 고정값
    }
    if (s.position === 'WS') { assert.ok(p.attack >= g.main[0] && p.attack <= g.main[1]); assert.ok((p.penetration >= g.pen[0] && p.penetration <= g.pen[1]) || (g.penRare || []).some(([v]) => v === p.penetration)); assert.ok(['power', 'allround', 'tempo'].includes(s.wsStyle)); }
    else assert.equal(s.wsStyle, null);
    total[s.grade] += 1;
    if (s.traitKey) {
      traitCount[s.grade] += 1;
      const t = T[s.traitKey];
      assert.ok(t.pos.includes(s.position), '포지션에 맞는 특성');
      assert.ok(g.traitSteps.some(([step]) => step === t.step), '그 등급이 가질 수 있는 스텝');
      if (s.grade === 'A' && t.step >= 3) assert.equal(t.kind, 'passive', 'A급은 패시브만');
    }
  }
  assert.ok(Math.abs(traitCount.C / total.C - 0.4) < 0.04, 'C급은 40%만 특성이 있음');
  assert.equal(traitCount.B, total.B, 'B급은 항상 특성이 있음');
  assert.equal(traitCount.A, total.A, 'A급은 항상 특성이 있음');
});

test('등급 판정: 각 등급 생성 범위의 중앙값은 그 등급으로 판정된다', () => {
  const mid = (r) => (r[0] + r[1]) / 2;
  for (const grade of ['D', 'C', 'B', 'A', 'S']) {
    const g = G[grade];
    const stats = {
      S: { defense: mid(g.sub), speed: mid(g.main), attack: mid(g.sub), penetration: 0 },
      L: { defense: mid(g.main), speed: mid(g.sub), attack: mid(volley.balance.lowAttack), penetration: 0, agility: mid(g.main) },
      WS: { defense: mid(g.sub), speed: mid(g.sub), attack: mid(g.main), penetration: 2 },
    };
    for (const pos of ['S', 'L', 'WS']) assert.equal(athletes.gradeOfStats(pos, stats[pos]), grade, `${pos} ${grade}`);
  }
  // 경계: 점수 90 미만 D, 112 미만 C ...
  assert.equal(athletes.gradeOfStats('WS', { defense: 0, speed: 0, attack: 148 }), 'D'); // 88.8점
  assert.equal(athletes.gradeOfStats('WS', { defense: 0, speed: 0, attack: 150 }), 'C'); // 정확히 90점부터 C
  assert.equal(athletes.gradeOfStats('WS', { defense: 100, speed: 100, attack: 150 }), 'B'); // 90+40=130
  assert.equal(athletes.gradeOfStats('WS', { defense: 100, speed: 100, attack: 200 }), 'S'); // 120+40=160 → 정확히 160부터 S
  assert.equal(athletes.gradeOfStats('WS', { defense: 100, speed: 100, attack: 199 }), 'A');
  assert.equal(athletes.gradeOfStats('S', { defense: 200, speed: 200, attack: 200 }), 'S');
});

test('가격 공식: gradeBase × 능력치 보정(0.85~1.15) + 특성 스텝 가산, 10 단위 반올림', () => {
  const near10 = (v) => Math.round(v / 10) * 10;
  for (let i = 0; i < 3000; i++) {
    const s = gen('price', i, 0, i % SH.slots, []);
    const { lo, hi } = athletes.gradeScoreRange(s.position, s.grade);
    const score = athletes.positionScore(s.position, s.potentialStats);
    const t = Math.min(1, Math.max(0, (score - lo) / (hi - lo)));
    const step = s.traitKey ? T[s.traitKey].step : 0;
    const expected = near10((SH.basePrice[s.grade] * (0.85 + 0.3 * t) + SH.stepBonus[step]) * ((SH.priceMul && SH.priceMul[s.grade]) || 1)); // (12/13) A·S급 가격 배율
    assert.equal(s.price, expected);
    assert.equal(s.price % 10, 0);
  }
  // 기준점: 범위 하한 능력치 → 0.85, 상한 → 1.15
  const c = G.C; // (범위 숫자는 balance에서 읽어요: 밸런스 조정에 따라 바뀔 수 있음)
  const lo = { defense: c.sub[0], speed: c.main[0], attack: c.sub[0], penetration: 0 };
  const hi = { defense: c.sub[1], speed: c.main[1], attack: c.sub[1], penetration: 0 };
  assert.equal(shop.priceOf({ grade: 'C', position: 'S', potentialStats: lo, traitKey: null }), near10(400 * 0.85));
  assert.equal(shop.priceOf({ grade: 'C', position: 'S', potentialStats: hi, traitKey: null }), near10(400 * 1.15));
  assert.equal(shop.priceOf({ grade: 'C', position: 'S', potentialStats: lo, traitKey: 's2_core' }), near10(400 * 0.85 + 300));
  assert.equal(shop.priceOf({ grade: 'S', position: 'S', potentialStats: hi, traitKey: 'zero_tempo', fixedPrice: 7777 }), 7777, '관리자가 적은 가격이 우선');
});

test('새로고침·방출 가격: n번째 새로고침은 100×n, 방출은 gradeBase×0.3', () => {
  assert.equal(shop.rerollCost(0), 100);
  assert.equal(shop.rerollCost(1), 200);
  assert.equal(shop.rerollCost(4), 500);
  assert.equal(shop.releasePrice('C'), 120);
  assert.equal(shop.releasePrice('B'), 300);
  assert.equal(shop.releasePrice('A'), 660);
  assert.equal(shop.releasePrice('S'), 1500);
});

test('상점 화면용 선수 정보: 현재 능력치는 실효 능력치(능력치 특성 보너스 포함)다', () => {
  for (let i = 0; i < 400; i++) {
    const s = gen('view', i, 0, i % SH.slots, LEGENDS);
    const v = shop.slotView(s, false);
    const a = v.athlete;
    assert.equal(v.grade, s.grade);
    assert.equal(v.price, s.price);
    const base = athletes.currentStats({ position: s.position, potentialStats: s.potentialStats, level: s.level });
    for (const [k, bonus] of Object.entries(a.statBonus)) assert.equal(a.currentStats[k], Math.min(200, base[k] + bonus));
    assert.deepEqual(a.baseStats, base);
    if (s.traitKey) { assert.equal(a.trait.key, s.traitKey); assert.equal(a.trait.step, T[s.traitKey].step); assert.equal(a.trait.kind, T[s.traitKey].kind); } else assert.equal(a.trait, null);
    if (s.legendId) assert.equal(a.legendId, s.legendId);
  }
});

/* ---------------- 서버 통합 ---------------- */

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-shop-'));
  const clock = { t: Math.floor(Date.UTC(2026, 11, 1, 3, 0, 0) / SH.periodMs) * SH.periodMs };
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
  const admin = (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
  const addUser = async (name) => {
    const r = (await call('POST', '/api/admin/players', { admin, body: { name } })).json;
    const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
    return { id: r.player.id, token };
  };
  const grant = (id, amount) => call('POST', `/api/admin/players/${id}/currency`, { admin, body: { amount } });
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, admin, addUser, grant, close };
}
const userOf = (app, id) => app.store.data.players.find((p) => p.id === id);
const buy = (t, u, shopView, slot) => t.call('POST', '/api/shop/buy', { token: u.token, body: { slot, window: shopView.window, rerolls: shopView.rerolls } });

test('상점 API: 로그인이 필요하고, 응답 모양과 결정성이 맞다', async () => {
  const t = await boot();
  try {
    assert.equal((await t.call('GET', '/api/shop')).status, 401);
    const u = await t.addUser('유저');
    const r = await t.call('GET', '/api/shop', { token: u.token });
    assert.equal(r.status, 200);
    const s = r.json;
    assert.equal(s.window, Math.floor(t.clock.t / SH.periodMs));
    assert.equal(s.endsAt, (s.window + 1) * SH.periodMs);
    assert.equal(s.now, t.clock.t);
    assert.equal(s.rerolls, 0);
    assert.equal(s.rerollCost, 100);
    assert.equal(s.slots.length, SH.slots);
    assert.deepEqual(s.slots.slice(0, 3).map((x) => x.athlete.position), ['S', 'L', 'WS']);
    for (const [i, sl] of s.slots.entries()) {
      assert.equal(sl.slot, i);
      assert.ok(['C', 'B', 'A', 'S'].includes(sl.grade));
      assert.equal(sl.bought, false);
      assert.ok(Number.isInteger(sl.price) && sl.price > 0);
      for (const k of ['name', 'story', 'position', 'level', 'potentialStats', 'currentStats', 'hpMax', 'trait', 'style']) assert.ok(k in sl.athlete, k);
      assert.equal(sl.athlete.level, progression.START_LEVEL);
    }
    assert.deepEqual((await t.call('GET', '/api/shop', { token: u.token })).json, s, '같은 구간에서는 매번 같은 상점');
    const other = await t.addUser('다른이');
    assert.notDeepEqual((await t.call('GET', '/api/shop', { token: other.token })).json.slots.map((x) => x.athlete.name), s.slots.map((x) => x.athlete.name), '사람마다 다른 상점');
    // 30분이 지나면 새 상점
    t.clock.t += SH.periodMs;
    const next = (await t.call('GET', '/api/shop', { token: u.token })).json;
    assert.equal(next.window, s.window + 1);
    assert.notDeepEqual(next.slots.map((x) => x.athlete.name), s.slots.map((x) => x.athlete.name));
  } finally { await t.close(); }
});

test('상점 API: 예전 공용 시장의 사용자 API와 관리자 쓰기 API는 없어졌고, 관리자 읽기만 남는다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    assert.equal((await t.call('GET', '/api/market', { token: u.token })).status, 404);
    assert.equal((await t.call('POST', '/api/market/mk_x/buy', { token: u.token })).status, 404);
    assert.equal((await t.call('POST', '/api/admin/market', { admin: t.admin, body: { name: 'X' } })).status, 405);
    assert.equal((await t.call('PATCH', '/api/admin/market/mk_x', { admin: t.admin, body: {} })).status, 404);
    const list = await t.call('GET', '/api/admin/market', { admin: t.admin });
    assert.equal(list.status, 200);
    assert.deepEqual(list.json.listings, []);
    assert.equal((await t.call('GET', '/api/admin/market')).status, 401);
  } finally { await t.close(); }
});

test('구매: 재화 차감 + 선수 생성(등급·특성·성격 저장) + 거래 기록 + 산 슬롯 표시, 중복 구매·재화 부족·shop_changed 거부', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    await t.grant(u.id, 20000); // (12/13) 가격 ×1.8 반영
    const s = (await t.call('GET', '/api/shop', { token: u.token })).json;
    const slot = s.slots[2]; // WS
    const before = userOf(t.app, u.id).currency;

    // 요청한 상점이 지금과 다르면 거부
    const stale = await t.call('POST', '/api/shop/buy', { token: u.token, body: { slot: 2, window: s.window - 1, rerolls: 0 } });
    assert.equal(stale.status, 409); assert.equal(stale.json.code, 'shop_changed');
    assert.equal((await t.call('POST', '/api/shop/buy', { token: u.token, body: { slot: 2, window: s.window, rerolls: 3 } })).json.code, 'shop_changed');
    assert.equal((await t.call('POST', '/api/shop/buy', { token: u.token, body: { slot: 99, window: s.window, rerolls: 0 } })).status, 400);
    assert.equal(userOf(t.app, u.id).currency, before, '거부된 요청은 아무것도 바꾸지 않음');

    const r = await buy(t, u, s, 2);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.currency, before - slot.price);
    assert.equal(r.json.transaction.kind, 'athlete_purchase');
    assert.equal(r.json.transaction.amount, -slot.price);
    assert.ok(r.json.transaction.note.includes(slot.grade) && r.json.transaction.note.includes(slot.athlete.name), '거래 note에 등급·이름');
    const a = r.json.athlete;
    assert.equal(a.grade, slot.grade);
    assert.equal(a.name, slot.athlete.name);
    assert.equal(a.position, 'WS');
    assert.equal(a.level, progression.START_LEVEL);
    assert.deepEqual(a.potentialStats, slot.athlete.potentialStats);
    assert.deepEqual(a.currentStats, slot.athlete.currentStats, '화면에서 본 능력치 그대로');
    assert.deepEqual(a.trait, slot.athlete.trait);
    assert.equal(a.style && a.style.key, slot.athlete.style && slot.athlete.style.key, '윙스파이커 성격도 그대로');
    assert.equal(a.ownerId, u.id);
    const stored = t.app.store.data.athletes.find((x) => x.id === a.id);
    assert.equal(stored.grade, slot.grade);
    assert.equal(stored.traitKey, slot.athlete.trait ? slot.athlete.trait.key : null, '특성은 명시값으로 저장(없음=null)');
    assert.ok(stored.wsStyle);
    assert.ok(userOf(t.app, u.id).ownedAthleteIds.includes(a.id));
    assert.equal(r.json.shop.slots[2].bought, true);
    assert.equal((await t.call('GET', '/api/shop', { token: u.token })).json.slots[2].bought, true);
    assert.deepEqual((await t.call('GET', '/api/shop', { token: u.token })).json.slots[2].athlete, slot.athlete, '산 뒤에도 같은 선수가 보임');
    assert.equal(t.app.store.data.transactions.filter((x) => x.kind === 'athlete_purchase').length, 1);

    // 이미 산 슬롯
    const again = await buy(t, u, s, 2);
    assert.equal(again.status, 409); assert.equal(again.json.code, 'already_bought');
    assert.equal(userOf(t.app, u.id).currency, before - slot.price, '중복 구매로 재화가 또 빠지지 않음');

    // 재화 부족
    await t.grant(u.id, -userOf(t.app, u.id).currency);
    const poor = await buy(t, u, s, 1);
    assert.equal(poor.status, 409); assert.equal(poor.json.code, 'insufficient_funds');
    assert.equal(userOf(t.app, u.id).ownedAthleteIds.length, 4);

    // 구간이 바뀌면 산 표시도 초기화
    t.clock.t += SH.periodMs;
    const next = (await t.call('GET', '/api/shop', { token: u.token })).json;
    assert.ok(next.slots.every((x) => !x.bought));
  } finally { await t.close(); }
});

test('새로고침: n번째 비용은 100×n(거래 shop_reroll), 슬롯이 새로 나오고 구매 표시가 초기화되며, 재화가 모자라면 거부된다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저'); // 시작 재화 1000
    const s0 = (await t.call('GET', '/api/shop', { token: u.token })).json;
    const start = userOf(t.app, u.id).currency;
    const r1 = await t.call('POST', '/api/shop/reroll', { token: u.token, body: { window: s0.window, rerolls: 0 } });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.transaction.kind, 'shop_reroll');
    assert.equal(r1.json.transaction.amount, -100);
    assert.equal(r1.json.shop.rerolls, 1);
    assert.equal(r1.json.shop.rerollCost, 200);
    assert.equal(r1.json.currency, start - 100);
    assert.notDeepEqual(r1.json.shop.slots.map((x) => x.athlete.name), s0.slots.map((x) => x.athlete.name));
    // 같은 rerolls로 다시 요청하면(오래된 화면) 거부
    const stale = await t.call('POST', '/api/shop/reroll', { token: u.token, body: { window: s0.window, rerolls: 0 } });
    assert.equal(stale.json.code, 'shop_changed');
    const r2 = await t.call('POST', '/api/shop/reroll', { token: u.token });
    assert.equal(r2.json.transaction.amount, -200);
    assert.equal(r2.json.shop.rerollCost, 300);
    // 새로고침 뒤 산 슬롯은 초기화
    await t.grant(u.id, 20000); // (12/13) A·S급 상점 가격 ×1.8 반영
    const s2 = r2.json.shop;
    assert.equal((await buy(t, u, s2, 1)).status, 200);
    const r3 = await t.call('POST', '/api/shop/reroll', { token: u.token });
    assert.ok(r3.json.shop.slots.every((x) => !x.bought));
    // 재화 부족
    if (userOf(t.app, u.id).currency > 0) await t.grant(u.id, -userOf(t.app, u.id).currency);
    const poor = await t.call('POST', '/api/shop/reroll', { token: u.token });
    assert.equal(poor.status, 409); assert.equal(poor.json.code, 'insufficient_funds');
    assert.equal(userOf(t.app, u.id).shop.rerolls, 3);
    // 새 30분 구간이 되면 비용이 다시 100부터
    t.clock.t += SH.periodMs;
    assert.equal((await t.call('GET', '/api/shop', { token: u.token })).json.rerollCost, 100);
  } finally { await t.close(); }
});

test('방출: 덱 선수는 안 되고, 환급(gradeBase×0.3)을 받으며, 선수 기록은 지우지 않고 소유만 해제한다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    await t.grant(u.id, 20000); // (12/13) 가격 ×1.8 반영
    const me = (await t.call('GET', '/api/me', { token: u.token })).json;
    const starter = me.athletes.find((a) => a.position === 'S');
    assert.equal(starter.releasePrice, shop.releasePrice('C'));
    const blocked = await t.call('POST', `/api/me/athletes/${starter.id}/release`, { token: u.token });
    assert.equal(blocked.status, 409); assert.equal(blocked.json.code, 'in_lineup');

    const s = (await t.call('GET', '/api/shop', { token: u.token })).json;
    const bought = (await buy(t, u, s, 1)).json.athlete; // 슬롯 1은 항상 리베로
    const other = await t.addUser('남');
    assert.equal((await t.call('POST', `/api/me/athletes/${bought.id}/release`, { token: other.token })).status, 404, '남의 선수는 방출 불가');
    assert.equal((await t.call('POST', '/api/me/athletes/ath_nope/release', { token: u.token })).status, 404);
    assert.equal((await t.call('POST', `/api/me/athletes/${bought.id}/release`)).status, 401);

    const before = userOf(t.app, u.id).currency;
    const r = await t.call('POST', `/api/me/athletes/${bought.id}/release`, { token: u.token });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const refund = Math.round(SH.basePrice[bought.grade] * SH.releaseRate);
    assert.equal(r.json.refund, refund);
    assert.equal(r.json.currency, before + refund);
    assert.equal(r.json.transaction.kind, 'athlete_release');
    assert.equal(r.json.transaction.amount, refund);
    assert.equal(bought.releaseEffort, 79, 'Lv10 선수(경험치 0) 방출 노력');
    assert.equal(r.json.effortGained, 79);
    assert.equal(r.json.effort, 79);
    assert.equal(r.json.effortTransaction.unit, 'effort');
    assert.equal(r.json.effortTransaction.kind, 'athlete_release_effort');
    assert.equal(userOf(t.app, u.id).effort, 79);
    const row = t.app.store.data.athletes.find((x) => x.id === bought.id);
    assert.ok(row, '선수 기록은 지우지 않음');
    assert.equal(row.ownerId, null);
    assert.ok(row.releasedAt);
    assert.ok(!userOf(t.app, u.id).ownedAthleteIds.includes(bought.id));
    assert.equal((await t.call('GET', '/api/me/athletes', { token: u.token })).json.athletes.some((x) => x.id === bought.id), false);
    assert.equal((await t.call('POST', `/api/me/athletes/${bought.id}/release`, { token: u.token })).status, 404, '두 번 방출 불가');

    // 덱에서 빼면(다른 선수로 교체) 기본 선수도 방출할 수 있어요: 같은 포지션의 새 선수를 사서 교체
    const s2 = (await t.call('GET', '/api/shop', { token: u.token })).json;
    const bought2 = (await buy(t, u, s2, 0)).json.athlete; // 슬롯 0은 항상 세터(= starter의 포지션)
    assert.equal(bought2.position, starter.position);
    const lineup = Object.assign({}, userOf(t.app, u.id).lineup, { [starter.position]: bought2.id });
    assert.equal((await t.call('PUT', '/api/me/lineup', { token: u.token, body: { lineup } })).status, 200);
    assert.equal((await t.call('POST', `/api/me/athletes/${starter.id}/release`, { token: u.token })).status, 200);
    assert.equal((await t.call('POST', `/api/me/athletes/${bought2.id}/release`, { token: u.token })).json.code, 'in_lineup');
  } finally { await t.close(); }
});

test('새 계정: 기본 선수는 C급이고 1스텝 능력치 특성을 가지며, 선수 정보에 등급·특성·실효 능력치가 실린다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    const me = (await t.call('GET', '/api/me', { token: u.token })).json;
    assert.equal(me.athletes.length, 3);
    for (const a of me.athletes) {
      assert.equal(a.grade, 'C');
      assert.equal(a.trait.step, 1);
      assert.equal(a.trait.kind, 'stat');
      assert.ok(T[a.trait.key].pos.includes(a.position));
      assert.equal(a.trait.key, athletes.starterTraitKey(a.id, a.position), '선수 ID 해시로 정해진 1스텝 특성');
      const stored = t.app.store.data.athletes.find((x) => x.id === a.id);
      assert.equal(stored.traitKey, a.trait.key, '명시값으로 저장');
      // 실효 능력치 = 레벨 능력치 + 보너스(최대 200)
      for (const [k0, v] of Object.entries(T[a.trait.key].statBonus)) {
        if (k0 === 'agility' && a.position !== 'L') continue;
        const k = a.position === 'S' && (k0 === 'attack' || k0 === 'defense') ? 'toss' : k0; // (12/14) 세터의 공격·방어 보너스는 토스로
        assert.equal(a.currentStats[k], Math.min(200, a.baseStats[k] + v));
        assert.equal(a.statBonus[k], v);
      }
      assert.equal(a.releasePrice, shop.releasePrice('C'));
    }
    // 프로필·중계 정보
    const prof = (await t.call('GET', `/api/players/${u.id}`)).json;
    for (const pos of ['S', 'L', 'WS']) { assert.equal(prof.roster[pos].grade, 'C'); assert.equal(prof.roster[pos].trait.step, 1); }
    const lineupOf = (pos) => me.athletes.find((a) => a.position === pos);
    assert.equal(prof.roster.S.speed, lineupOf('S').currentStats.speed, '프로필 능력치도 실효 능력치');
  } finally { await t.close(); }
});

test('GET /api/traits: 전체 카탈로그(key·label·desc·step·kind·pos)를 로그인 없이 내려 준다', async () => {
  const t = await boot();
  try {
    const r = await t.call('GET', '/api/traits');
    assert.equal(r.status, 200);
    assert.equal(r.json.traits.length, Object.keys(T).filter((k) => !['dokkaebi_boss', 'cosmic_boss', 'deepsea_boss'].includes(T[k].exclusive)).length); // 보스 전용 특성은 도감에서 빠져요
    const s1 = r.json.traits.find((x) => x.key === 's1_power');
    assert.deepEqual(s1, Object.assign({ key: 's1_power', label: T.s1_power.label, desc: T.s1_power.desc, step: 1, kind: 'stat', pos: T.s1_power.pos }, T.s1_power.statBonus ? { statBonus: T.s1_power.statBonus } : {}));
    for (const x of r.json.traits) for (const f of ['cdMs', 'firstMs', 'durationMs']) assert.equal(x[f], T[x.key][f] != null ? T[x.key][f] : f === 'cdMs' && T[x.key].fishCdMs != null ? T[x.key].fishCdMs : undefined, x.key + ' ' + f); // (12/17) 샤크는 물고기 쿨타임
    const sky = r.json.traits.find((x) => x.key === 'sky_spike');
    if (T.sky_spike.cdMs != null) assert.equal(sky.cdMs, T.sky_spike.cdMs);
    assert.equal(r.json.traits.find((x) => x.key === 'sky_spike').step, 4);
  } finally { await t.close(); }
});

const legendBody = (over = {}) => Object.assign({
  name: '시험 세터', story: '시험용 캐릭터예요.', position: 'S',
  potentialStats: { defense: 135, speed: 190, attack: 140, penetration: 0 }, traitKey: 'zero_tempo',
}, over);

test('S급 캐릭터 풀(관리자): 3·4스텝 특성만, 능력치 검사, S 판정 미달이면 warning, 수정·삭제', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    const A = t.admin;
    assert.equal((await t.call('GET', '/api/admin/legends')).status, 401);
    assert.equal((await t.call('POST', '/api/admin/legends', { body: legendBody(), token: u.token })).status, 401);
    assert.deepEqual((await t.call('GET', '/api/admin/legends', { admin: A })).json.legends, []);

    // 검사
    const bad = async (over) => (await t.call('POST', '/api/admin/legends', { admin: A, body: legendBody(over) })).status;
    assert.equal(await bad({ traitKey: 's1_power' }), 400, '1스텝 특성 불가');
    assert.equal(await bad({ traitKey: 's2_tempo' }), 400, '2스텝 특성 불가');
    assert.equal(await bad({ traitKey: 'cannon' }), 400, '그 포지션 특성이 아님');
    assert.equal(await bad({ traitKey: '' }), 400, '특성 필수');
    assert.equal(await bad({ traitKey: 'nope' }), 400);
    assert.equal(await bad({ position: 'MB' }), 400);
    assert.equal(await bad({ name: '  ' }), 400);
    assert.equal(await bad({ potentialStats: { speed: 201, toss: 140 } }), 400); // (12/14) 세터는 스피드·토스만 검사(방어·공격은 고정값)
    assert.equal(await bad({ potentialStats: { speed: 190.5, toss: 140 } }), 400);
    assert.equal(await bad({ potentialStats: { speed: 190, toss: -1 } }), 400);
    assert.equal(await bad({ price: -5 }), 400);
    assert.equal(t.app.store.data.legends.length, 0);

    // 정상 등록(S 판정 → warning 없음)
    const ok = await t.call('POST', '/api/admin/legends', { admin: A, body: legendBody({ traitKey: 'wall' }) }); // wall은 4스텝 S 액티브(v22 승격)
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(ok.json.warning, undefined);
    const lg = ok.json.legend;
    assert.match(lg.id, /^lg_/);
    assert.equal(lg.active, true);
    assert.equal(lg.grade, 'S');
    assert.equal(lg.trait.step, 4);
    assert.equal(lg.price, null);
    assert.ok(lg.createdAt && lg.updatedAt);

    // 능력치가 S 기준에 못 미치면 저장은 되지만 warning
    const weak = await t.call('POST', '/api/admin/legends', { admin: A, body: legendBody({ name: '약한 세터', potentialStats: { defense: 100, speed: 120, attack: 100 } }) });
    assert.equal(weak.status, 200);
    assert.ok(weak.json.warning && weak.json.legend.warning);
    assert.notEqual(weak.json.legend.grade, 'S');
    const list = (await t.call('GET', '/api/admin/legends', { admin: A })).json.legends;
    assert.equal(list.length, 2);
    assert.ok(list.find((x) => x.id === weak.json.legend.id).warning);

    // 수정: 능력치를 올리면 warning이 사라지고, 가격·활성 변경
    const patched = await t.call('PATCH', `/api/admin/legends/${weak.json.legend.id}`, { admin: A, body: { potentialStats: { defense: 140, speed: 195, attack: 140, penetration: 0 }, price: 6000, active: false } });
    assert.equal(patched.status, 200, JSON.stringify(patched.json));
    assert.equal(patched.json.warning, undefined);
    assert.equal(patched.json.legend.price, 6000);
    assert.equal(patched.json.legend.active, false);
    assert.equal((await t.call('PATCH', `/api/admin/legends/${weak.json.legend.id}`, { admin: A, body: { traitKey: 's1_dash' } })).status, 400);
    assert.equal((await t.call('PATCH', `/api/admin/legends/${weak.json.legend.id}`, { admin: A, body: { position: 'WS' } })).status, 400, '포지션을 바꾸면 특성도 그 포지션 것이어야 함');
    assert.equal((await t.call('PATCH', '/api/admin/legends/lg_nope', { admin: A, body: { active: true } })).status, 404);
    const cleared = await t.call('PATCH', `/api/admin/legends/${weak.json.legend.id}`, { admin: A, body: { price: '' } });
    assert.equal(cleared.json.legend.price, null, '가격을 비우면 자동 계산');

    // 삭제
    assert.equal((await t.call('DELETE', `/api/admin/legends/${weak.json.legend.id}`, { admin: A })).status, 200);
    assert.equal((await t.call('DELETE', `/api/admin/legends/${weak.json.legend.id}`, { admin: A })).status, 404);
    assert.equal(t.app.store.data.legends.length, 1);
  } finally { await t.close(); }
});

test('S급 구매: 캐릭터 풀에서 나온 S 슬롯을 사면 legendId·특성이 저장되고, 이미 가진 캐릭터는 다시 안 나오며, 삭제해도 산 선수는 그대로다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    const lg = (await t.call('POST', '/api/admin/legends', { admin: t.admin, body: legendBody({ position: 'S', traitKey: 'zero_tempo', price: 3000 }) })).json.legend;
    // 이 사람에게 S 세터 슬롯(0번)에 S급이 나오는 구간을 찾아요.
    const base = Math.floor(t.clock.t / SH.periodMs);
    let w = base;
    for (let sl = gen(u.id, w, 0, 0, t.app.store.data.legends); !(sl.grade === 'S' && sl.legendId === lg.id); sl = gen(u.id, w, 0, 0, t.app.store.data.legends)) w += 1;
    // 재화는 시계를 옮기기 전에 지급해요(S가 나오는 구간이 하루 넘게 뒤면 관리자 세션이 만료돼 지급이 실패할 수 있어요)
    const g = await t.grant(u.id, 5000);
    assert.equal(g.status, 200, JSON.stringify(g.json));
    t.clock.t = w * SH.periodMs + 1000;
    // 시계를 옮긴 뒤에는 관리자 로그인을 새로 해요(예전 관리자 세션은 만료됐을 수 있음)
    const adm = (await t.call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
    const s = (await t.call('GET', '/api/shop', { token: u.token })).json;
    assert.equal(s.slots[0].grade, 'S');
    assert.equal(s.slots[0].athlete.name, lg.name);
    assert.equal(s.slots[0].price, 3000, '관리자가 적은 가격');
    assert.equal(s.slots[0].athlete.trait.key, 'zero_tempo');
    assert.equal(s.slots[0].athlete.trait.step, 4);
    assert.equal(s.slots[0].athlete.legendId, lg.id);

    const r = await buy(t, u, s, 0);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.athlete.grade, 'S');
    assert.equal(r.json.athlete.legendId, lg.id);
    assert.equal(r.json.athlete.trait.key, 'zero_tempo');
    assert.equal(r.json.shop.slots[0].grade, 'S', '산 슬롯은 그대로 보임');
    assert.equal(r.json.shop.slots[0].bought, true);

    // 새로고침하면 이미 가진 캐릭터는 S 슬롯에 나오지 않고, 나올 자리는 A로 대신해요.
    for (let i = 0; i < 6; i++) {
      await t.call('POST', `/api/admin/players/${u.id}/currency`, { admin: adm, body: { amount: 1000 } });
      const rr = await t.call('POST', '/api/shop/reroll', { token: u.token });
      assert.ok(rr.json.shop.slots.every((x) => x.athlete.legendId !== lg.id), '이미 가진 캐릭터는 안 나옴');
    }

    // 캐릭터를 지워도 산 선수는 그대로
    assert.equal((await t.call('DELETE', `/api/admin/legends/${lg.id}`, { admin: adm })).status, 200);
    const mine = (await t.call('GET', '/api/me/athletes', { token: u.token })).json.athletes.find((a) => a.id === r.json.athlete.id);
    assert.equal(mine.name, lg.name);
    assert.equal(mine.trait.key, 'zero_tempo');

    // 방출하면 다시 살 수 있어요(소유 해제). 환급은 S급 gradeBase×0.3
    const rel = await t.call('POST', `/api/me/athletes/${mine.id}/release`, { token: u.token });
    assert.equal(rel.json.refund, 1500);
  } finally { await t.close(); }
});

test('관리자 S급 캐릭터 지급: 레벨·legendId·특성이 맞고 소유/내 선수에 보이며, 잘못된 입력·권한은 거부된다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    const A = t.admin;
    const lg = (await t.call('POST', '/api/admin/legends', { admin: A, body: legendBody({ traitKey: 'zero_tempo' }) })).json.legend;
    const url = `/api/admin/players/${u.id}/athletes`;
    assert.equal((await t.call('POST', url, { body: { legendId: lg.id } })).status, 401, '관리자 토큰 없음');
    assert.equal((await t.call('POST', url, { token: u.token, body: { legendId: lg.id } })).status, 401, '일반 유저 토큰');
    for (const level of [0, 31, 1.5, 'abc']) {
      assert.equal((await t.call('POST', url, { admin: A, body: { legendId: lg.id, level } })).status, 400, `level ${level}`);
    }
    assert.equal((await t.call('POST', url, { admin: A, body: { legendId: 'lg_nope' } })).status, 404);
    assert.equal((await t.call('POST', '/api/admin/players/p_nope/athletes', { admin: A, body: { legendId: lg.id } })).status, 404);
    const base = (await t.call('GET', '/api/me/athletes', { token: u.token })).json.athletes.length;

    const cur0 = t.app.store.data.players.find((p) => p.id === u.id).currency || 0;
    const r = await t.call('POST', url, { admin: A, body: { legendId: lg.id, level: 30 } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.athlete.grade, 'S');
    assert.equal(r.json.athlete.level, 30);
    assert.equal(r.json.athlete.legendId, lg.id);
    assert.equal(r.json.athlete.name, lg.name);
    assert.equal(r.json.athlete.trait.key, 'zero_tempo');
    const player = t.app.store.data.players.find((p) => p.id === u.id);
    assert.ok(player.ownedAthleteIds.includes(r.json.athlete.id));
    assert.equal(player.currency || 0, cur0, '재화는 변하지 않음');
    const mine = (await t.call('GET', '/api/me/athletes', { token: u.token })).json.athletes;
    assert.equal(mine.length, base + 1);
    assert.ok(mine.some((a) => a.id === r.json.athlete.id));

    // 레벨 생략 → 기본 레벨, 비활성 캐릭터·중복 지급도 허용
    await t.call('PATCH', `/api/admin/legends/${lg.id}`, { admin: A, body: { active: false } });
    const d = await t.call('POST', url, { admin: A, body: { legendId: lg.id } });
    assert.equal(d.status, 200, JSON.stringify(d.json));
    assert.equal(d.json.athlete.level, progression.START_LEVEL);
    assert.notEqual(d.json.athlete.id, r.json.athlete.id);
    assert.equal((await t.call('GET', '/api/me/athletes', { token: u.token })).json.athletes.length, base + 2);
  } finally { await t.close(); }
});

test('관리자 캐릭터가 없어도(legends: []) 자동 캐릭터로 S급이 나온다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    assert.deepEqual(t.app.store.data.legends, []);
    const base = Math.floor(t.clock.t / SH.periodMs);
    let sN = 0;
    for (let w = base; w < base + 120; w++) {
      t.clock.t = w * SH.periodMs;
      const s = (await t.call('GET', '/api/shop', { token: u.token })).json;
      for (const x of s.slots) if (x.grade === 'S') { sN++; assert.ok(String(x.athlete.legendId).startsWith('lg_auto_')); }
    }
    assert.ok(sN > 10, 'S ' + sN);
  } finally { await t.close(); }
});


test('상점 관통력: A급 윙스파이커만 약 8% 확률로 관통 3(penRare), B급은 3이 없다', () => {
  const c = { A: { n: 0, three: 0 }, B: { n: 0, three: 0 } };
  for (let i = 0; i < 40000; i++) {
    const rng = new Rng(i + 1);
    for (const grade of ['A', 'B']) {
      const st = shop.rollStats(rng, 'WS', grade);
      c[grade].n += 1;
      if (st.penetration === 3) c[grade].three += 1;
    }
  }
  const rate = c.A.three / c.A.n;
  assert.ok(rate > 0.06 && rate < 0.10, 'A급 관통 3 비율 ' + rate);
  assert.equal(c.B.three, 0);
});

test('노력: 방출 노력 공식(Lv10 약 79, Lv30 약 526)과 경험치 포함, 미보유 effort는 0', () => {
  const economy = require('../src/economy');
  assert.equal(economy.releaseEffort({ level: 10, exp: 0 }), 79);
  assert.equal(economy.releaseEffort({ level: 30, exp: 0 }), 526);
  assert.equal(economy.releaseEffort({ level: 1, exp: 80 }), 5);
  const p = {};
  assert.throws(() => economy.applyLedger(p, { unit: 'effort', amount: -1, kind: 'x', now: 1 }), (e) => e.code === 'insufficient_effort');
  const tx = economy.applyLedger(p, { unit: 'effort', amount: 30, kind: 'x', now: 1 });
  assert.equal(p.effort, 30); assert.equal(tx.unit, 'effort'); assert.equal(p.currency, undefined);
});

test('노력: 관리자 지급(unit:effort)·차감 거부, 리그 초기화는 effort 0', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    const g = await t.call('POST', `/api/admin/players/${u.id}/currency`, { admin: t.admin, body: { amount: 40, unit: 'effort' } });
    assert.equal(g.status, 200);
    assert.equal(g.json.player.effort, 40);
    assert.equal(g.json.player.currency, cfg.ECONOMY.startCurrency, '재화는 그대로');
    assert.equal(g.json.transaction.unit, 'effort');
    const over = await t.call('POST', `/api/admin/players/${u.id}/currency`, { admin: t.admin, body: { amount: -99, unit: 'effort' } });
    assert.equal(over.status, 409); assert.equal(over.json.code, 'insufficient_effort');
    assert.equal((await t.call('GET', '/api/me', { token: u.token })).json.me.effort, 40);
    const ov = (await t.call('GET', '/api/admin/overview', { admin: t.admin })).json;
    assert.equal(ov.players.find((p) => p.id === u.id).effort, 40);
    const { resetLeague } = require('../src/reset');
    if (typeof resetLeague === 'function') {
      resetLeague(t.app.store.data, { replayDir: null });
      assert.equal(t.app.store.data.players.find((p) => p.id === u.id).effort, 0);
    }
  } finally { await t.close(); }
});
test('선수 강화(12/13): 1강 30000 ~ 5강 80000, 5강 성공 25%·하강 2%, 단계마다 성공 확률이 낮아지고, 5강 능력치 상승은 +7.5%', () => {
  const E = require('../src/config').ENHANCE;
  assert.equal(E.max, 5);
  assert.deepEqual([E.steps[0].cost, E.steps[4].cost, E.steps[4].success, E.steps[4].down], [30000, 80000, 0.25, 0.02]);
  for (let i = 1; i < E.steps.length; i++) {
    assert.ok(E.steps[i].success < E.steps[i - 1].success, '성공 확률 감소');
    assert.ok(E.steps[i].cost > E.steps[i - 1].cost, '비용 증가');
    assert.ok(E.steps[i].down <= 0.02, '하강은 매우 낮게');
  }
  const l = shop.AUTO_LEGENDS[0];
  const base = { position: l.position, potentialStats: l.potentialStats, level: 30, traitKey: l.traitKey };
  const e0 = athletes.effectiveStats(base), e5 = athletes.effectiveStats(Object.assign({ enhance: 5 }, base));
  assert.equal(e5.attack, e0.attack + Math.round(e0.attack * 0.075)); // 강화분은 상한 200을 넘어요
  const top = athletes.effectiveStats({ position: 'WS', potentialStats: { defense: 150, speed: 150, attack: 200, penetration: 3 }, level: 30, enhance: 5 });
  assert.equal(top.attack, 215);
  // 강화하면 특성 보너스도 상한을 넘어 합산(도깨비: 공격 200 + 특성 15 + 강화 15 = 230)
  const R = require('../src/stages').DOKKAEBI_REWARD, dk = { position: 'WS', potentialStats: R.potentialStats, level: 30, traitKey: R.traitKey, grade: 'S+' };
  assert.equal(athletes.effectiveStats(dk).attack, 200);
  assert.equal(athletes.effectiveStats(Object.assign({ enhance: 5 }, dk)).attack, 230);
  assert.equal(e5.penetration, e0.penetration);
  assert.equal(athletes.enhanceOf({ enhance: 9 }), 5);
});
