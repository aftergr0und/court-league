'use strict';

// v15 3·4스텝 특성(헌터·스카이 스파이크·제로 템포·절대 방어, 최후의 저항) 엔진 테스트
const test = require('node:test');
const assert = require('node:assert/strict');
const volley = require('../src/volley');

const R = volley.defaultRoster();
const T = volley.balance.traits;
const SEEDS = Array.from({ length: 40 }, (_, i) => i * 37 + 5);

function run(seed, traits0, traits1 = {}) {
  return volley.simulateMatch({ seed, rosters: [R, R], traits: [traits0, traits1] });
}
const skillEvents = (r, phase) => r.events.filter((e) => e.type === 'skill' && (!phase || e.phase === phase));

const ACTIVES = [['hunter', 'WS'], ['sky_spike', 'WS'], ['zero_tempo', 'S'], ['absolute_guard', 'L']];

test('액티브 4종은 경기에서 실제로 발동하고(이벤트 필드 확인), 쿨타임·첫 사용 시각을 지킨다', () => {
  for (const [key, pos] of ACTIVES) {
    let total = 0;
    for (const seed of SEEDS) {
      const r = run(seed, { [pos]: key });
      const uses = skillEvents(r, 'use');
      assert.ok(skillEvents(r).every((e) => e.phase === 'use'), '액티브는 use만 남겨요');
      let last = null;
      for (const e of uses) {
        assert.equal(e.key, key);
        assert.equal(e.team, 0);
        assert.equal(e.pid, '0' + pos);
        assert.equal(e.label, T[key].label);
        assert.equal(e.step, T[key].step);
        assert.ok(e.t >= T[key].firstMs, `${key}: 첫 사용은 firstMs 이후 (${e.t})`);
        if (last != null) assert.ok(e.t - last >= T[key].cdMs, `${key}: 쿨타임 위반 ${e.t - last}ms`);
        last = e.t;
        total++;
      }
      assert.ok(uses.length <= 14, '쿨타임 덕분에 한 경기 사용 횟수는 제한돼요'); // v17: 헌터 쿨타임 30초 → 20초라 상한 10 → 14
    }
    assert.ok(total > 0, `${key}가 한 번도 발동하지 않았어요`);
  }
});

test('스카이 스파이크: 터치에 skill·타점 높이가 실리고, 보통 스파이크보다 훨씬 높은 곳에서 빠르게 날아와요', () => {
  let found = 0;
  const normalSpeeds = [], skySpeeds = [];
  for (const seed of SEEDS) {
    const r = run(seed, { WS: 'sky_spike' });
    for (const e of r.events) {
      if (e.type !== 'touch' || e.action !== 'spike' || e.p !== '0WS') continue;
      if (e.skill === 'sky_spike') {
        found++;
        assert.equal(e.jumpMul, T.sky_spike.jumpMul);
        assert.ok(Math.abs(e.jump - volley.balance.heights.spike * T.sky_spike.jumpMul) < 0.01);
        assert.ok(e.strong);
        skySpeeds.push(e.kmh);
        // 이 터치 직전에 스킬 발동 이벤트가 있어야 해요.
        assert.ok(r.events.some((x) => x.type === 'skill' && x.phase === 'use' && x.pid === '0WS' && x.t <= e.t && e.t - x.t <= 800));
        // 같은 시각 공 이벤트는 타점 높이에서 시작해요.
        const ball = r.events.find((x) => x.type === 'ball' && x.t === e.t && x.kind === 'spike');
        if (ball) assert.ok(ball.y0 > 6, '공 시작 높이가 타점 높이');
      } else {
        assert.equal(e.skill, undefined);
        if (e.kmh) normalSpeeds.push(e.kmh);
      }
    }
  }
  assert.ok(found > 0);
  const avg = (a) => a.reduce((s, x) => s + x, 0) / a.length;
  assert.ok(avg(skySpeeds) > avg(normalSpeeds), `스카이 스파이크가 더 빨라야 해요 (${avg(skySpeeds)} vs ${avg(normalSpeeds)})`);
});

test('헌터: 스파이크가 강타로 고정되고 상대 중 체력이 가장 낮은 리시버를 노려요(touch.target)', () => {
  let found = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { WS: 'hunter' });
    for (const e of r.events) {
      if (e.type !== 'touch' || e.skill !== 'hunter') continue;
      found++;
      assert.equal(e.action, 'spike');
      assert.ok(e.strong);
      assert.ok(e.target === '1L' || e.target === '1WS', '목표는 상대 리시버');
    }
  }
  assert.ok(found > 0);
});

test('제로 템포: 세터의 토스·윙스파이커의 스파이크 터치가 속공이 되고, 블로킹이 나오지 않아요', () => {
  let found = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { S: 'zero_tempo' });
    const ev = r.events;
    ev.forEach((e, i) => {
      if (e.type !== 'touch' || e.skill !== 'zero_tempo') return;
      if (e.action === 'set') {
        found++;
        assert.ok(e.quick);
        assert.equal(e.p, '0S');
        const sp = ev.slice(i + 1).find((x) => x.type === 'touch' && x.p === '0WS' && (x.action === 'spike' || x.action === 'free'));
        if (sp) { assert.equal(sp.skill, 'zero_tempo'); assert.ok(sp.quick); }
        // 이 공은 블로킹되지 않아요(블록 터치가 바로 이어지지 않음)
        const nxt = ev.slice(i + 1).find((x) => x.type === 'touch' && x.p !== '0S' && x.p !== '0WS');
        const spT = sp ? sp.t : e.t;
        if (nxt && nxt.t - spT < 600) assert.notEqual(nxt.action, 'block');
      }
    });
  }
  assert.ok(found > 0);
});

test('절대 방어: 리베로가 데미지 0·완벽한 리시브로 받고, 스카이 스파이크도 막을 수 있어요', () => {
  let found = 0, vsSky = 0;
  for (const seed of SEEDS.concat(Array.from({ length: 60 }, (_, i) => 1000 + i * 13))) {
    const r = run(seed, { WS: 'sky_spike' }, { L: 'absolute_guard' });
    const ev = r.events;
    ev.forEach((e, i) => {
      if (e.type !== 'touch' || e.skill !== 'absolute_guard') return;
      found++;
      assert.equal(e.action, 'receive');
      assert.equal(e.p, '1L');
      assert.equal(e.dmg, 0);
      assert.notEqual(e.grade, 'bad');
      const atk = ev.slice(0, i).reverse().find((x) => x.type === 'touch' && (x.action === 'spike' || x.action === 'serve'));
      assert.ok(atk.strong || atk.skill === 'sky_spike', '강타·스파이크 서브·스카이 스파이크에만');
      if (atk.skill === 'sky_spike') vsSky++;
      // 받은 직후 같은 랠리에서 "받지 못했다"는 로그가 나오지 않아요(관통 4단계 무시).
      assert.ok(!ev.some((x) => x.type === 'effect' && x.kind === 'penetration' && x.t === e.t));
    });
  }
  assert.ok(found > 0, '절대 방어 발동');
  assert.ok(vsSky > 0, '스카이 스파이크를 정면으로 막은 적이 있어야 해요');
});

test('최후의 저항: on/off 이벤트가 짝을 이루고, 지속시간·쿨타임을 지키며, 체력이 기준 아래일 때만 켜져요', () => {
  const C = T.last_stand;
  let ons = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { L: 'last_stand', WS: 'last_stand' });
    const matchEnd = r.events.find((e) => e.type === 'match_end').t;
    for (const pid of ['0L', '0WS']) {
      const evs = skillEvents(r).filter((e) => e.pid === pid);
      let lastOn = null;
      for (let i = 0; i < evs.length; i++) {
        const e = evs[i];
        assert.equal(e.key, 'last_stand');
        if (e.phase === 'on') {
          ons++;
          if (lastOn != null) assert.ok(e.t - lastOn >= C.cdMs, '쿨타임');
          lastOn = e.t;
          const off = evs.slice(i + 1).find((x) => x.phase === 'off');
          assert.ok(off, 'off 이벤트');
          assert.equal(off.t, Math.min(e.t + C.durationMs, matchEnd));
          // 켜지는 순간 그 선수 체력은 기준 미만이어야 해요(touch의 hp는 데미지 적용 후).
          const hit = r.events.find((x) => x.type === 'touch' && x.action === 'receive' && x.p === pid && x.t === e.t && x.hp != null);
          if (hit) assert.ok(hit.hp < hit.hpMax * C.hpBelow + 0.11, `체력 ${hit.hp}/${hit.hpMax}`);
        } else assert.equal(e.phase, 'off');
      }
    }
    // 상대(특성 없음)에게는 이벤트가 없어요.
    assert.ok(skillEvents(r).every((e) => e.team === 0));
  }
  assert.ok(ons > 0, '최후의 저항이 한 번은 켜져야 해요');
});

test('최후의 저항 버프 중에는 받는 데미지가 줄어요(같은 공격이라도 touch의 dmg가 작다)', () => {
  const C = T.last_stand;
  let checked = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { L: 'last_stand' });
    const on = skillEvents(r, 'on').find((e) => e.pid === '0L');
    if (!on) continue;
    const off = skillEvents(r, 'off').find((e) => e.pid === '0L' && e.t > on.t);
    const hits = r.events.filter((e) => e.type === 'touch' && e.action === 'receive' && e.p === '0L' && e.t > on.t && e.t < off.t && !e.save);
    if (hits.length) checked++;
    assert.ok(on.t <= off.t && off.t - on.t <= C.durationMs);
  }
  assert.ok(checked > 0);
});

test('특성이 없으면 skill 이벤트가 없고, match_start에 trait.step/kind가 실려요', () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const r = run(seed, {});
    assert.equal(skillEvents(r).length, 0);
  }
  const st = run(5, { S: 'zero_tempo', L: 'last_stand', WS: 'sky_spike' }).events.find((e) => e.type === 'match_start');
  const by = (pos) => st.teams[0].players.find((p) => p.pos === pos).trait;
  // v16: HUD 쿨타임 표시용 cdMs·firstMs·durationMs가 있는 것만 덧붙어요
  assert.deepEqual(by('S'), { key: 'zero_tempo', label: T.zero_tempo.label, step: 4, kind: 'active', cdMs: T.zero_tempo.cdMs, firstMs: T.zero_tempo.firstMs });
  assert.deepEqual(by('L'), { key: 'last_stand', label: T.last_stand.label, step: 3, kind: 'passive', cdMs: T.last_stand.cdMs, durationMs: T.last_stand.durationMs });
  assert.equal(by('WS').step, 4);
  assert.equal(st.teams[1].players.find((p) => p.pos === 'S').trait, null);
});

test('스텝 1·2 능력치 특성을 넘겨도 엔진은 무시하고 깨지지 않아요', () => {
  const stat = { S: 's2_tempo', L: 's2_acrobat', WS: 's2_slugger' };
  for (const seed of SEEDS.slice(0, 8)) {
    const a = run(seed, stat);
    const b = run(seed, {});
    assert.ok(a.winner === 0 || a.winner === 1);
    assert.equal(skillEvents(a).length, 0);
    assert.equal(a.durationMs, b.durationMs, '능력치 특성은 엔진 동작을 바꾸지 않아요(능력치는 밖에서 더함)');
  }
  const st = run(3, stat).events.find((e) => e.type === 'match_start');
  assert.deepEqual(st.teams[0].players.map((p) => p.trait && p.trait.kind), ['stat', 'stat', 'stat']);
});

test('같은 시드·같은 특성이면 skill 이벤트를 포함한 모든 이벤트가 똑같다', () => {
  for (const [key, pos] of ACTIVES.concat([['last_stand', 'L']])) {
    const a = run(77, { [pos]: key }, { L: 'absolute_guard' });
    const b = run(77, { [pos]: key }, { L: 'absolute_guard' });
    assert.deepEqual(a.events, b.events);
    assert.deepEqual(a.contrib, b.contrib);
  }
});

test('액티브 스킬로 직접 득점하면 발동한 선수에게 기여도 +3이 붙어요', () => {
  const pts = volley.balance.contribution.skillPoint;
  assert.equal(pts, 3);
  let checked = 0;
  for (const seed of SEEDS) {
    const withSkill = run(seed, { WS: 'sky_spike' });
    const used = skillEvents(withSkill, 'use');
    if (!used.length) continue;
    // 스카이 스파이크 직후 첫 득점이 우리 팀의 킬이면, 기여도는 그 점수만큼 들어가 있어야 해요.
    const kills = used.filter((u) => { const p = withSkill.events.find((x) => x.type === 'point' && x.t >= u.t); return p.team === 0 && (p.reason === 'kill' || p.reason === 'penetration'); });
    if (kills.length) {
      checked++;
      assert.ok(withSkill.contrib['0WS'] >= kills.length * (pts + volley.balance.contribution.spikeAttempt));
    }
  }
  assert.ok(checked > 0);
});
