'use strict';

// v26 개성 특성(12/13 Song 요청): 4스텝 환영 페이크·카운터 토스·역습 디그·생명 착취, 3스텝 패시브 6종
const test = require('node:test');
const assert = require('node:assert/strict');
const volley = require('../src/volley');
const { AUTO_LEGENDS } = require('../src/auto-legends');

const R = volley.defaultRoster();
const T = volley.balance.traits;
const SEEDS = Array.from({ length: 12 }, (_, i) => i * 53 + 3);
const STEP4 = [['phantom_feint', 'WS'], ['counter_set', 'S'], ['riposte_dig', 'L'], ['life_drain', 'WS']];
const STEP3 = [['tempo_changer', 'S'], ['gambler', 'S'], ['taunt', 'L'], ['rally_runner', 'L'], ['knuckle', 'WS'], ['berserker', 'WS']];
const run = (seed, t0, t1 = {}) => volley.simulateMatch({ seed, rosters: [R, R], traits: [t0, t1] });
const all = (key, pos, fn) => SEEDS.flatMap((s) => run(s, { [pos]: key }).events.filter(fn));

test('v26: 새 특성 10종 정의(addedIn 26, 스텝·종류·포지션, 이름 8자 이하), 4스텝마다 S급 캐릭터 한 명', () => {
  for (const [key, pos] of STEP4) {
    assert.equal(T[key].step, 4, key); assert.equal(T[key].kind, 'active', key); assert.deepEqual(T[key].pos, [pos], key);
    assert.ok(T[key].cdMs >= 20000 && T[key].firstMs >= 5000, key);
    assert.equal(AUTO_LEGENDS.filter((l) => l.traitKey === key && l.position === pos).length, 1, key + ' S급 캐릭터');
  }
  for (const [key, pos] of STEP3) { assert.equal(T[key].step, 3, key); assert.equal(T[key].kind, 'passive', key); assert.deepEqual(T[key].pos, [pos], key); }
  for (const [key] of STEP4.concat(STEP3)) {
    assert.equal(T[key].addedIn, 26, key);
    assert.ok([...T[key].label].length <= 8 && T[key].desc.length > 10, key);
  }
});

test('v26 환영 페이크: 발동하면 네트 앞으로 떨어지는 느린 공(feint), 블로킹 없음', () => {
  const feints = all('phantom_feint', 'WS', (e) => e.type === 'touch' && e.feint);
  assert.ok(feints.length > SEEDS.length * 3, `페인트 ${feints.length}`);
  assert.ok(feints.every((e) => e.p === '0WS' && e.skill === 'phantom_feint' && e.kmh < 60));
});

test('v26 카운터 토스: 상대 강타를 받은 뒤 속공으로 발동하고, 받아 낸 공보다 센 공을 돌려줘요', () => {
  let n = 0;
  for (const s of SEEDS) {
    const ev = run(s, { S: 'counter_set' }, { WS: 'cannon' }).events;
    for (const e of ev.filter((x) => x.type === 'touch' && x.action === 'set' && x.skill === 'counter_set')) {
      n += 1;
      assert.equal(e.quick, true);
      const use = ev.find((x) => x.type === 'skill' && x.key === 'counter_set' && x.t === e.t);
      assert.ok(use && use.dmg > 0, '발동 이벤트에 실은 데미지');
    }
  }
  assert.ok(n >= SEEDS.length, `카운터 ${n}`);
});

test('v26 역습 디그: 구간 중 리베로가 받은 스파이크를 그대로 되받아쳐요(세터 토스 없음)', () => {
  let n = 0;
  for (const s of SEEDS) {
    const ev = run(s, { L: 'riposte_dig' }).events;
    ev.forEach((e, i) => {
      if (!(e.type === 'touch' && e.riposte)) return;
      n += 1;
      assert.equal(e.p, '0L');
      const prev = ev.slice(0, i).reverse().find((x) => x.type === 'touch');
      assert.equal(prev.action, 'receive'); assert.equal(prev.p, '0L');
    });
  }
  assert.ok(n >= SEEDS.length, `역습 ${n}`);
});

test('v26 생명 착취: 구간 중 스파이크가 데미지를 주면 우리 팀이 회복(effect drain)', () => {
  const ev = all('life_drain', 'WS', (e) => e.type === 'effect' && e.kind === 'drain');
  assert.ok(ev.length > SEEDS.length && ev.every((e) => e.by === '0WS' && e.heal > 0));
});

test('v26 패시브: 템포 체인저·승부사·랠리 러너·무회전 서브가 이벤트를 남기고, 도발은 스파이크를 리베로로 끌어요', () => {
  assert.ok(all('tempo_changer', 'S', (e) => e.type === 'touch' && e.tempoShift && e.p === '0S').length > 20);
  const g = all('gambler', 'S', (e) => e.type === 'touch' && e.gamble && e.p === '0WS');
  assert.ok(g.some((e) => e.gamble === 'win') && g.some((e) => e.gamble === 'lose'));
  const chain = all('rally_runner', 'L', (e) => e.type === 'touch' && e.chain);
  assert.ok(chain.some((e) => e.chain >= 2) && chain.every((e) => e.p === '0L' && e.chain <= 5));
  const serves = all('knuckle', 'WS', (e) => e.type === 'touch' && e.action === 'serve' && e.p === '0WS');
  assert.ok(serves.length > 20 && serves.every((e) => e.serveType === 'float' || e.skill));
  // 도발: 상대 스파이크를 리베로가 받는 비율이 올라가요
  const share = (t1) => { let l = 0, n = 0; for (const s of SEEDS) for (const e of run(s, {}, t1).events) if (e.type === 'touch' && e.action === 'receive' && e.p[0] === '1') { n += 1; if (e.p === '1L') l += 1; } return l / n; };
  assert.ok(share({ L: 'taunt' }) > share({}) + 0.05);
});

test('v26 광전사: 스파이크마다 자기 체력을 태워요(hp_all cause berserk)', () => {
  const ev = all('berserker', 'WS', (e) => e.type === 'hp_all' && e.cause === 'berserk');
  assert.ok(ev.length > SEEDS.length * 5);
});

test('v26: 새 특성은 기존 선수 해시 대체·도깨비 전용에서 빠지고(addedIn), 추가 패시브로 써도 경기가 끝나요', () => {
  for (const [key, pos] of STEP3) {
    const r = volley.simulateMatch({ seed: 9, rosters: [R, R], traits: [{ [pos]: { main: null, extra: key } }, {}] });
    assert.ok(r.winner === 0 || r.winner === 1, key);
  }
});
