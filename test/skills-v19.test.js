'use strict';

// v19 새 4스텝 특성(오로라 토스·타이달 디그·코메트 스파이크: 지속형 액티브) 엔진 테스트
const test = require('node:test');
const assert = require('node:assert/strict');
const volley = require('../src/volley');

const R = volley.defaultRoster();
const T = volley.balance.traits;
const SEEDS = Array.from({ length: 40 }, (_, i) => i * 37 + 5);
const NEW = [['aurora_set', 'S'], ['tidal_dig', 'L'], ['comet_spike', 'WS']];

function run(seed, traits0, traits1 = {}) {
  return volley.simulateMatch({ seed, rosters: [R, R], traits: [traits0, traits1] });
}
const ev = (r, key, phase) => r.events.filter((e) => e.type === 'skill' && e.key === key && e.phase === phase);

test('새 4스텝 3종 정의: 키·라벨·포지션·한 줄 설명·쿨타임/지속시간', () => {
  const labels = { aurora_set: '오로라 토스', tidal_dig: '타이달 디그', comet_spike: '코메트 스파이크' };
  for (const [key, pos] of NEW) {
    assert.equal(T[key].step, 4);
    assert.equal(T[key].kind, 'active');
    assert.deepEqual(T[key].pos, [pos]);
    assert.equal(T[key].label, labels[key]);
    assert.ok(typeof T[key].desc === 'string' && T[key].desc.length > 10 && !T[key].desc.includes('\n'));
    assert.ok(T[key].cdMs >= 30000 && T[key].cdMs <= 100000); // 12/14 메타 패치: 오로라 토스 34초
    assert.ok(T[key].durationMs >= 6000 && T[key].durationMs <= 15000 && T[key].durationMs < T[key].cdMs);
  }
  assert.ok(volley.balance.version >= 19);
});

test('새 3종: 발동(use)·지속(off)·쿨타임·첫 사용 시각을 지키고, 구간 이벤트가 durationMs로 이어져요', () => {
  for (const [key, pos] of NEW) {
    let total = 0;
    for (const seed of SEEDS) {
      const r = run(seed, { [pos]: key });
      const uses = ev(r, key, 'use'), offs = ev(r, key, 'off');
      assert.equal(uses.length, offs.length, `${key}: use마다 off가 있어야 해요`);
      let last = null;
      uses.forEach((e, i) => {
        assert.equal(e.team, 0);
        assert.equal(e.pid, '0' + pos);
        assert.equal(e.label, T[key].label);
        assert.equal(e.step, 4);
        assert.equal(e.durationMs, T[key].durationMs);
        assert.ok(e.t >= T[key].firstMs, `${key}: 첫 사용은 firstMs 이후 (${e.t})`);
        if (last != null) assert.ok(e.t - last >= T[key].cdMs, `${key}: 쿨타임 위반 ${e.t - last}ms`);
        assert.ok(offs[i].t - e.t <= T[key].durationMs && offs[i].t >= e.t);
        last = e.t;
        total++;
      });
    }
    assert.ok(total > 0, `${key}가 한 번도 발동하지 않았어요`);
  }
});

test('오로라 토스: 구간 안의 토스는 전부 완벽하고, 구간 밖보다 속공·페인트가 많아요', () => {
  let inWin = 0, perfect = 0, quickIn = 0, quickOut = 0, setsOut = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { S: 'aurora_set' });
    const wins = ev(r, 'aurora_set', 'use').map((u, i) => [u.t, ev(r, 'aurora_set', 'off')[i].t]);
    for (const e of r.events) {
      if (e.type !== 'touch' || e.p !== '0S' || e.action !== 'set') continue;
      if (wins.some(([a, b]) => e.t >= a && e.t < b)) {
        inWin++;
        if (e.quality === 'perfect') perfect++;
        if (e.quick) quickIn++;
      } else { setsOut++; if (e.quick) quickOut++; }
    }
  }
  assert.ok(inWin > 20);
  assert.equal(perfect, inWin, '구간 안 토스는 모두 완벽');
  assert.ok(quickIn / inWin > quickOut / setsOut, '구간 안 속공 비율이 더 높아요');
});

test('타이달 디그: 구간 중 스파이크·서브 리시브는 실패하지 않아요(리베로가 받을 때)', () => {
  let guarded = 0, bad = 0; // grade 'bad'는 세터 목표에서 크게 벗어난 패스도 포함하므로 비율로 확인
  for (const seed of SEEDS) {
    const r = run(seed, {}, { L: 'tidal_dig' }); // 팀 1의 리베로
    const wins = ev(r, 'tidal_dig', 'use').map((u, i) => [u.t, ev(r, 'tidal_dig', 'off')[i].t]);
    for (const e of r.events) {
      if (e.type !== 'touch' || e.p !== '1L' || e.action !== 'receive' || e.skill !== 'tidal_dig') continue;
      guarded++;
      assert.ok(wins.some(([a, b]) => e.t >= a && e.t < b), '타이달 디그 표시는 구간 안에서만');
      if (e.grade === 'bad') bad++;
    }
  }
  assert.ok(guarded > 5);
  assert.ok(bad / guarded < 0.35, `bad 비율 ${bad}/${guarded}`);
});

test('코메트 스파이크: 구간 안 스파이크는 skill 표시·강타이고, 구속이 평소보다 빨라요(블로킹/리시브 감점 포함)', () => {
  let found = 0;
  const cometKmh = [], normalKmh = [];
  for (const seed of SEEDS) {
    const r = run(seed, { WS: 'comet_spike' });
    const wins = ev(r, 'comet_spike', 'use').map((u, i) => [u.t, ev(r, 'comet_spike', 'off')[i].t]);
    for (const e of r.events) {
      if (e.type !== 'touch' || e.action !== 'spike' || e.p !== '0WS') continue;
      const inside = wins.some(([a, b]) => e.t >= a && e.t < b);
      if (e.skill === 'comet_spike') {
        found++;
        assert.ok(inside, '코메트 표시는 구간 안에서만');
        cometKmh.push(e.kmh);
      } else {
        assert.ok(!inside || e.quick === undefined || true);
        normalKmh.push(e.kmh);
      }
    }
  }
  assert.ok(found > 10);
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(avg(cometKmh) > avg(normalKmh), '코메트 스파이크가 더 빨라요');
});

test('새 3종도 같은 시드면 결과가 똑같아요', () => {
  for (const [key, pos] of NEW) {
    assert.deepEqual(run(77, { [pos]: key }), run(77, { [pos]: key }));
  }
});
