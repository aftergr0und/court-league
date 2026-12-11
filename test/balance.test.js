'use strict';

// 6단계 경기 밸런스 패치: 스파이크 구속 데미지, 리베로 회복 3배, 관통 후 체력 50% 회복.
const test = require('node:test');
const assert = require('node:assert/strict');

const V = require('../src/volley');
const bal = V.balance;
const stamina = require('../src/volley/stamina');
const attack = require('../src/volley/attack');
const { createCtx } = require('../src/volley/ctx');

const mk = (d, s, a, p = 0) => ({
  S: { defense: d, speed: s, attack: a, penetration: 0 },
  L: { defense: d, speed: s, attack: a, penetration: 0 },
  WS: { defense: d, speed: s, attack: a, penetration: p },
});
const newCtx = (r = V.defaultRoster(), seed = 1) => createCtx({ seed, rosters: [r, r], cfg: bal });

test('스파이크 구속 데미지(배율 방식): 기준 구속에서 1배, 느리면 줄고 빠르면 커지며 배율·최종 상한을 넘지 않는다', () => {
  const S = bal.damage.spikeSpeed;
  const base = 20;
  assert.ok(Math.abs(stamina.spikeDamageOf(bal, base, S.vRef).dmg - base) < 1e-9, '기준 구속에서는 기본 데미지 그대로');
  assert.ok(stamina.spikeDamageOf(bal, base, S.vRef * 0.7).dmg < base, '기준보다 느리면 기본 데미지보다 작다');
  assert.ok(stamina.spikeDamageOf(bal, base, S.vRef * 0.7).bonus < 0);
  let prev = 0;
  for (let v = 0; v <= 45; v += 1) {
    const d = stamina.spikeDamageOf(bal, base, v).dmg;
    assert.ok(d >= prev, `구속 ${v}에서 데미지가 줄면 안 됨`);
    prev = d;
  }
  // 배율 하한·상한
  assert.ok(Math.abs(stamina.spikeDamageOf(bal, base, 0).dmg - base * S.minMul) < 1e-9);
  assert.ok(Math.abs(stamina.spikeDamageOf(bal, base, 999).dmg - base * S.maxMul) < 1e-9);
  // 최종 데미지 상한
  assert.equal(stamina.spikeDamageOf(bal, S.maxDamage - 1, 999).dmg, S.maxDamage);
  // 구속 편차가 크게 드러난다: 100km/h 스파이크는 40km/h 스파이크의 3배 이상
  assert.ok(stamina.spikeDamageOf(bal, base, 100 / 3.6).dmg >= 3 * stamina.spikeDamageOf(bal, base, 40 / 3.6).dmg);
});

test('스파이크는 실제 발사 구속이 빠를수록 데미지가 크고, 서브·자유공격 데미지는 예전 공식 그대로다', () => {
  const pairs = [];
  for (let s = 1; s <= 200; s++) {
    const ctx = newCtx(mk(100, 100, 200), s);
    const by = ctx.teams[0].byPos.WS;
    const spike = attack.launch(ctx, { by, from: { x: 6.6, y: bal.heights.spike }, tMs: 0, typeKey: 'spike_strong', kind: 'spike' });
    const A200 = V.ampStat('attack', 200); // v16: 엔진은 증폭한 공격력으로 계산해요
    assert.equal(spike.baseDmg, stamina.damageOf(bal, A200, 'spike_strong'));
    assert.ok(spike.dmg >= spike.baseDmg * bal.damage.spikeSpeed.minMul - 1e-9 && spike.dmg <= bal.damage.spikeSpeed.maxDamage);
    pairs.push(spike);
    const serve = attack.launch(ctx, { by, from: { x: -0.8, y: bal.heights.serve }, tMs: 0, typeKey: 'serve_strong', kind: 'serve' });
    assert.equal(serve.dmg, stamina.damageOf(bal, A200, 'serve_strong'), '서브는 구속 보너스 없음');
    const free = attack.launch(ctx, { by, from: { x: 6.6, y: bal.heights.spike }, tMs: 0, typeKey: 'free', kind: 'free' });
    assert.equal(free.dmg, stamina.damageOf(bal, A200, 'free'), '자유공격은 구속 보너스 없음');
  }
  pairs.sort((a, b) => a.launchSpeed - b.launchSpeed);
  const slow = pairs.slice(0, 40), fast = pairs.slice(-40);
  const avg = (xs) => xs.reduce((s, x) => s + x.dmg, 0) / xs.length;
  assert.ok(avg(fast) > avg(slow) * 1.8, `빠른 스파이크 평균 데미지(${avg(fast).toFixed(1)})가 느린 스파이크(${avg(slow).toFixed(1)})보다 확실히 커야 함`);
  // 가장 강한 스파이크도 최고 방어력 선수를 한 번에 쓰러뜨리지는 못한다(모든 수비 무력화 방지).
  // (공격력 상향 패치로 기준을 "최대 체력의 절반 미만"에서 "한 방에 다 깎지 못함"으로 바꿈)
  assert.ok(bal.damage.spikeSpeed.maxDamage < V.hpMax({ defense: 200 }));
  // 상한은 어떤 공격력의 기본 데미지보다도 낮지 않아서, 기준 구속 스파이크가 상한에 잘리는 일은 없다
  assert.ok(bal.damage.spikeSpeed.maxDamage >= stamina.damageOf(bal, bal.stats.max, 'spike_strong'));
});

test('경기 이벤트: 스파이크와 서브에 km/h 구속이 들어 있다(v10: 서브 구속 표시)', () => {
  const res = V.simulateMatch({ seed: 7, rosters: [mk(100, 100, 150), mk(100, 100, 150)] });
  const spikes = res.events.filter((e) => e.type === 'touch' && e.action === 'spike');
  assert.ok(spikes.length > 0);
  for (const e of spikes) {
    assert.ok(Number.isInteger(e.kmh) && e.kmh > 0 && e.kmh < 200, `kmh=${e.kmh}`);
    assert.ok(Math.abs(Math.hypot(e.vx, e.vy) * 3.6 - e.kmh) < 1.5, 'km/h = 3.6 × m/s');
  }
  const serves = res.events.filter((e) => e.type === 'touch' && e.action === 'serve');
  assert.ok(serves.length > 0);
  for (const e of serves) {
    assert.ok(Number.isInteger(e.kmh) && e.kmh > 0 && e.kmh < 200, `serve kmh=${e.kmh}`);
    assert.ok(Math.abs(Math.hypot(e.vx, e.vy) * 3.6 - e.kmh) < 1.5);
    assert.ok(['spike', 'float', 'standing'].includes(e.serveType));
  }
});

test('리베로 상시 회복은 예전(0.5~1%)의 정확히 3배이고, 체력 0 후 회복 중단은 3초다(밸런스 패치: 10초 → 3초)', () => {
  assert.deepEqual(bal.regen.ratePerSec, [0.005 * 3, 0.01 * 3]);
  assert.equal(bal.regen.lockMs, 3000);
});

test('관통 후 회복: 체력 0인 수비 선수를 최대 체력의 50%로 회복하고, 리베로 회복 중단 시간은 건드리지 않는다', () => {
  const c = newCtx();
  const L = c.teams[0].byPos.L;
  stamina.applyDamage(c, L, 9999, 1000);
  const lockBefore = L.regen.lockUntilMs;
  const r = stamina.recoverOnPenetration(c, L, 1000);
  assert.equal(r.before, 0);
  assert.ok(Math.abs(L.hp - L.hpMax * 0.5) < 1e-9);
  assert.equal(L.regen.lockUntilMs, lockBefore);
  stamina.sync(c, L, 3500); // 아직 3초 중단 중: 상시 회복 없음
  assert.ok(Math.abs(L.hp - L.hpMax * 0.5) < 1e-9);
});

// 실제 경기에서 관통 효과가 나올 때마다 같은 시각에 "관통 회복" 체력 이벤트가 정확히 하나씩 있어야 합니다.
function penetrationStats(stage, seeds) {
  let effects = 0, recovers = 0, stage4 = 0;
  for (const seed of seeds) {
    const res = V.simulateMatch({ seed, rosters: [mk(200, 200, 200, stage), mk(0, 100, 0, 0)] });
    const startP = res.events[0].teams;
    const hpMax = {};
    startP.forEach((t) => t.players.forEach((p) => { hpMax[p.id] = p.hpMax; }));
    const recs = res.events.filter((e) => e.type === 'hp_all' && e.cause === 'penetration');
    // v10: 3단계 이상을 '극적인 세이브'로 받아 내도(effect kind 'save') 같은 회복이 일어나요.
    for (const ef of res.events.filter((e) => e.type === 'effect' && (e.kind === 'penetration' || e.kind === 'save'))) {
      effects += 1;
      if (ef.stage === 4) stage4 += 1;
      const rec = recs.find((h) => h.t === ef.t);
      assert.ok(rec, '관통 효과와 같은 시각에 회복 이벤트가 있어야 함');
      assert.ok(Math.abs(rec.hp[ef.p] - Math.round(hpMax[ef.p] * 0.5 * 10) / 10) <= 0.1, '최대 체력의 50%');
    }
    recovers += recs.length;
  }
  return { effects, recovers, stage4 };
}

test('관통력 1~4단계: 실제 관통이 일어날 때만 수비 선수 체력이 50%로 회복된다(경기 시뮬레이션)', () => {
  const seeds = [1, 2, 3, 4, 5, 6];
  for (const stage of [1, 2, 3, 4]) {
    const r = penetrationStats(stage, seeds);
    assert.ok(r.effects > 0, `${stage}단계 관통이 한 번은 나와야 테스트가 의미 있음`);
    assert.equal(r.recovers, r.effects, `${stage}단계: 회복 횟수 = 관통 횟수`);
    if (stage === 4) assert.equal(r.stage4, r.effects, '4단계는 리시브 무시 특수 판정 그대로');
  }
});

test('관통력이 없으면 체력이 0이 되어도 관통 회복은 일어나지 않는다', () => {
  const r = penetrationStats(0, [1, 2, 3, 4, 5, 6]);
  assert.equal(r.effects, 0);
  assert.equal(r.recovers, 0);
});

test('리시브 정확도 등급: 모든 리시브 접촉에 bad/ok/good/perfect 중 하나가 붙고, 판정 결과와 맞는다', () => {
  const reception = require('../src/volley/reception');
  const seen = {};
  for (let s = 1; s <= 15; s++) {
    const r = V.simulateMatch({ seed: s, rosters: [V.defaultRoster(), V.defaultRoster()] });
    for (const e of r.events) {
      if (e.type !== 'touch' || e.action !== 'receive') continue;
      assert.ok(['bad', 'ok', 'good', 'perfect'].includes(e.grade), `알 수 없는 등급: ${e.grade}`);
      seen[e.grade] = true;
    }
  }
  for (const g of ['bad', 'ok', 'good', 'perfect']) assert.ok(seen[g], `${g} 등급이 한 번도 안 나옴`);
  const G = bal.reception.grade;
  assert.equal(reception.receiveGrade(bal, 'perfect', false, 0.1), 'perfect');
  assert.equal(reception.receiveGrade(bal, 'perfect', true, 0.1), 'good', '관통 영향을 받으면 perfect가 아님');
  assert.equal(reception.receiveGrade(bal, 'unstable', false, -G.goodMaxErr), 'good');
  assert.equal(reception.receiveGrade(bal, 'unstable', false, G.okMaxErr), 'ok');
  assert.equal(reception.receiveGrade(bal, 'perfect', false, G.okMaxErr + 0.01), 'bad');
});
test('오버패스: 리시브가 네트를 넘어가면 세터가 네트를 넘어가 토스하지 않고, 어떤 선수도 상대 코트로 넘어가지 않는다', () => {
  const netX = bal.court.netX;
  let overpasses = 0;
  for (let s = 1; s <= 20; s++) {
    const r = V.simulateMatch({ seed: s, rosters: [V.defaultRoster(), V.defaultRoster()] });
    for (const e of r.events) {
      if (e.type === 'move') {
        const team = e.p[0] === '0' ? 0 : 1;
        assert.ok(team === 0 ? e.x1 <= netX : e.x1 >= netX, `선수 ${e.p}가 네트를 넘어감(x=${e.x1})`);
      }
      if (e.type === 'ball' && e.kind === 'pass' && e.end === 'contact') {
        const x = e.x0 + (e.vx * e.ms) / 1000;
        assert.ok((e.x0 < netX) === (x < netX), `리시브 공을 네트 반대편에서 토스함(x0=${e.x0}, x=${x})`);
      }
      if (e.type === 'log' && /리시브가 네트를 넘어갔습니다/.test(e.text || e.msg || '')) overpasses++;
    }
  }
  assert.ok(overpasses > 0, '오버패스가 실제로 처리되어야 함');
});
// v17: 스파이크 데미지는 공격력보다 구속의 영향을 더 크게 받고, 공격력이 높을수록 구속 편차가 커진다. 네트·타점 높이는 match_start에 실린다.
test('v17: 스파이크 데미지 변동은 구속 배율이 대부분을 만들고(공격력 항은 작음), 공격력이 높을수록 평균 구속이 빠르다', () => {
  assert.equal(bal.version, 20);
  const D = bal.damage;
  // 같은 구속이면 공격력 30 → 300 데미지 차이는 2배 미만, 같은 공격력에서 구속 50 → 110km/h 차이는 3배 이상
  const lo = stamina.damageOf(bal, 30, 'spike_strong'), hi = stamina.damageOf(bal, 300, 'spike_strong');
  assert.ok(hi / lo < 2, `공격력 항 배율 ${(hi / lo).toFixed(2)}`);
  const slow = stamina.spikeDamageOf(bal, hi, 50 / 3.6).dmg, fast = stamina.spikeDamageOf(bal, hi, 110 / 3.6).dmg;
  assert.ok(fast / slow > 3, `구속 배율 ${(fast / slow).toFixed(2)}`);
  assert.ok(D.spikeSpeed.power >= 2);
  const mean = (a) => {
    let s = 0;
    for (let seed = 1; seed <= 150; seed++) {
      const ctx = newCtx(mk(100, 100, a), seed);
      s += attack.launch(ctx, { by: ctx.teams[0].byPos.WS, from: { x: 9.6, y: bal.heights.spike }, tMs: 0, typeKey: 'spike_strong', kind: 'spike' }).launchSpeed;
    }
    return s / 150;
  };
  const m50 = mean(50), m100 = mean(100), m200 = mean(200);
  assert.ok(m50 < m100 && m100 < m200, `${m50} ${m100} ${m200}`);
  assert.ok((m200 - m50) * 3.6 >= 40, `공격력 50→200 평균 구속 차이 ${((m200 - m50) * 3.6).toFixed(0)}km/h`); // v16은 약 32km/h
});

test('v17: match_start에 네트 높이(2.9m)와 공이 닿는 높이·블로킹 손 높이가 실린다', () => {
  const st = V.simulateMatch({ seed: 3, rosters: [V.defaultRoster(), V.defaultRoster()] }).events[0];
  assert.equal(st.court.netHeight, 2.9);
  assert.equal(st.heights.spike, 4.2);
  assert.ok(st.heights.spike > st.court.netHeight + 1);
  assert.ok(st.heights.set > 0 && st.heights.serveSpike > st.court.netHeight);
  assert.deepEqual(st.block.reach, bal.block.reach);
  assert.equal(st.skyJumpMul, 2);
});
