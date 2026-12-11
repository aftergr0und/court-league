'use strict';

// v21: 세터의 세 번째 터치 넘기기(free_return)는 공격력과 무관하게 안전해야 하고, 페인트는 곤두박질치는 궤도가 없어야 해요.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../src/volley');
const setting = require('../src/volley/setting');

function measure(modS, n = 150) {
  const orig = setting.resolve;
  const R = { third: 0, thirdFault: 0, dump: 0, minVy: 0 };
  setting.resolve = function (ctx, team, pass, opts) {
    const r = orig.apply(this, arguments);
    if (opts && opts.third && r.shot) { R.third++; if (r.shot.fault) R.thirdFault++; }
    if (r.status === 'dump') { R.dump++; R.minVy = Math.min(R.minVy, r.shot.seg.vy); }
    return r;
  };
  try {
    for (let i = 0; i < n; i++) {
      const a = V.defaultRoster(), b = V.defaultRoster();
      modS(a); modS(b);
      V.simulateMatch({ seed: 5000 + i * 77, rosters: [a, b], traits: [{ S: 'trickster' }, {}] });
    }
  } finally { setting.resolve = orig; }
  return R;
}

test('세터 세 번째 터치 넘기기 범실률이 낮고(구버전 약 50%), 세터 공격력에 좌우되지 않는다', () => {
  assert.ok(V.balance.version >= 21);
  for (const atk of [30, 80, 150]) {
    const r = measure((x) => { x.S.attack = atk; });
    assert.ok(r.third >= 30, `표본 부족 ${r.third}`);
    assert.ok(r.thirdFault / r.third <= 0.08, `공격력 ${atk}: 범실 ${r.thirdFault}/${r.third}`);
  }
});

test('세터 페인트가 네트 앞에서 곤두박질치는 궤도(vy < -12 m/s)로 나가지 않는다', () => {
  const r = measure(() => {});
  assert.ok(r.dump > 20);
  assert.ok(r.minVy > -12, `minVy ${r.minVy}`);
});
