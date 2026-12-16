'use strict';

// v20 3스텝 특성 개편: 패시브 5종이 액티브로(cannon·wall·server·iron·sniper), 새 액티브 6종·새 패시브 6종
const test = require('node:test');
const assert = require('node:assert/strict');
const volley = require('../src/volley');

const R = volley.defaultRoster();
const T = volley.balance.traits;
const SEEDS = Array.from({ length: 30 }, (_, i) => i * 41 + 7);
const CONVERTED = [['cannon', 'WS'], ['wall', 'S'], ['server', 'WS'], ['iron', 'L'], ['sniper', 'WS']];
const NEW_ACTIVE = [['quick_combo', 'S'], ['hunt_set', 'S'], ['iron_wall_dig', 'L'], ['poacher', 'L'], ['jump_serve_ace', 'WS'], ['hunt_exec', 'WS']];
const NEW_PASSIVE = [['calm_hand', 'S'], ['mind_game', 'S'], ['shadow_step', 'L'], ['tide_guard', 'L'], ['flame_core', 'WS'], ['storm_runner', 'WS']];
const PROMOTED = ['cannon', 'wall', 'hunt_set', 'iron_wall_dig', 'hunt_exec']; // v22: 3스텝 → 4스텝
const stepOf = (key) => (PROMOTED.includes(key) ? 4 : 3);
const ACTIVES = CONVERTED.concat(NEW_ACTIVE);

const run = (seed, t0, t1 = {}) => volley.simulateMatch({ seed, rosters: [R, R], traits: [t0, t1] });
const skillEv = (r, key, phase) => r.events.filter((e) => e.type === 'skill' && e.key === key && e.phase === phase);

test('v20: 버전 20, 3스텝 24종(v22: 5종 4스텝 승격), 새 12종은 addedIn 20·포지션당 액티브 2·패시브 2', () => {
  assert.equal(volley.balance.version, 27);
  assert.equal(Object.values(T).filter((t) => t.step === 3 && !t.exclusive && !(t.addedIn > 20)).length, 24); // v26 새 특성은 skills-v26.test.js
  assert.equal(Object.values(T).filter((t) => !t.exclusive && !(t.addedIn > 20)).length, 45);
  for (const [key, pos] of NEW_ACTIVE.concat(NEW_PASSIVE)) {
    assert.equal(T[key].addedIn, 20, key);
    assert.equal(T[key].step, PROMOTED.includes(key) ? 4 : 3, key); // v22: hunt_set·iron_wall_dig·hunt_exec는 4스텝으로 승격
    assert.deepEqual(T[key].pos, [pos], key);
    assert.ok(T[key].label && T[key].desc.length > 10 && !T[key].desc.includes('\n'), key);
  }
  for (const pos of ['S', 'L', 'WS']) {
    assert.equal(NEW_ACTIVE.filter((x) => x[1] === pos).length, 2);
    assert.equal(NEW_PASSIVE.filter((x) => x[1] === pos).length, 2);
  }
  assert.equal(T.quick_combo.label, '퀵 콤비 EX');
  assert.equal(T.iron_wall_dig.label, '철벽 디그');
  assert.equal(T.jump_serve_act, undefined);
  assert.equal(T.jump_serve_ace.label, '점프 서브 EX');
  for (const [key] of NEW_ACTIVE.concat(NEW_PASSIVE, CONVERTED)) {
    const t = T[key];
    assert.ok(t.kind === 'active' || t.kind === 'passive', key);
  }
});

test('v20: 전환·새 액티브는 kind active, 쿨타임·첫 사용 시각이 있고 match_start 특성 정보에 실려요', () => {
  for (const [key, pos] of ACTIVES) {
    const t = T[key];
    assert.equal(t.kind, 'active', key);
    assert.equal(t.step, stepOf(key), key);
    assert.ok(t.cdMs >= 15000 && t.cdMs <= 50000, `${key} cd ${t.cdMs}`); // 12/14 메타 패치: 캐논 EX 16초
    assert.ok(t.firstMs >= 5000 && t.firstMs <= 15000, `${key} first ${t.firstMs}`);
    if (t.durationMs != null) assert.ok(t.durationMs >= 6000 && t.durationMs < t.cdMs, key);
    const r = run(SEEDS[0], { [pos]: key });
    const ms = r.events.find((e) => e.type === 'match_start');
    const p = ms.teams[0].players.find((q) => q.pos === pos);
    assert.equal(p.trait.key, key);
    assert.equal(p.trait.kind, 'active');
    assert.equal(p.trait.cdMs, t.cdMs);
    assert.equal(p.trait.firstMs, t.firstMs);
    if (t.durationMs != null) assert.equal(p.trait.durationMs, t.durationMs);
  }
});

test('v20: 액티브 발동 이벤트는 특성의 step이고, 첫 사용은 firstMs 이후, 다음 사용은 쿨타임 뒤이며, 지속형은 durationMs·off 이벤트를 가져요', () => {
  for (const [key, pos] of ACTIVES) {
    let uses = 0, spaced = 0;
    for (const seed of SEEDS) {
      const r = run(seed, { [pos]: key });
      const us = skillEv(r, key, 'use');
      assert.ok(us.every((e) => e.team === 0 && e.step === stepOf(key)), key);
      uses += us.length;
      if (us.length) assert.ok(us[0].t >= T[key].firstMs - 1, `${key} 첫 사용 ${us[0].t}`);
      for (let i = 1; i < us.length; i++) { if (key !== 'hunt_exec') assert.ok(us[i].t - us[i - 1].t >= T[key].cdMs - 1, `${key} 쿨타임`); spaced++; }
      if (T[key].durationMs != null) {
        for (const u of us) assert.equal(u.durationMs, T[key].durationMs, key);
        assert.equal(skillEv(r, key, 'off').length, us.length, `${key} off`);
      }
    }
    assert.ok(uses >= 10, `${key} 발동 ${uses}`);
    assert.ok(spaced > 0, `${key} 연속 사용 없음`);
  }
});

test('v20: 캐논 EX — 발동하면 다음 스파이크 3번이 캐논 샷(구속 빠름)', () => {
  let shots = 0, fast = 0, plain = 0, uses = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { WS: 'cannon' });
    uses += skillEv(r, 'cannon', 'use').length;
    const ws = r.events.find((e) => e.type === 'match_start').teams[0].players.find((q) => q.pos === 'WS').id;
    const sp = r.events.filter((e) => e.type === 'touch' && e.p === ws && e.action === 'spike' && e.kmh);
    const cs = sp.filter((e) => e.skill === 'cannon');
    shots += cs.length;
    fast += cs.reduce((a, e) => a + e.kmh, 0);
    plain += sp.filter((e) => !e.skill).reduce((a, e) => a + e.kmh, 0) / Math.max(1, sp.filter((e) => !e.skill).length) * cs.length;
    assert.ok(cs.length <= skillEv(r, 'cannon', 'use').length * T.cannon.charges + 0, '충전 수보다 많이 캐논 샷이 나오지 않음');
  }
  assert.ok(uses > 0 && shots >= uses, `발동 ${uses} 캐논 샷 ${shots}`);
  assert.ok(fast > plain * 1.1, `캐논 샷 평균이 더 빨라야 함(${fast.toFixed(0)} vs ${plain.toFixed(0)})`);
});

test('v20: 서브 마스터·점프 서브 에이스 — 발동한 서브는 스파이크 서브이고 평소 스파이크 서브보다 빠르다', () => {
  for (const [key, mul] of [['server', 1.02], ['jump_serve_ace', 1.05]]) {
    let n = 0, skillSum = 0, plainSum = 0, plainN = 0;
    for (const seed of SEEDS) {
      const r = run(seed, { WS: key });
      const ws = r.events.find((e) => e.type === 'match_start').teams[0].players.find((q) => q.pos === 'WS').id;
      const serves = r.events.filter((e) => e.type === 'touch' && e.p === ws && e.action === 'serve');
      for (const s of serves) {
        if (s.skill === key) { n++; skillSum += s.kmh; assert.equal(s.serveType, 'spike'); } else if (s.serveType === 'spike') { plainN++; plainSum += s.kmh; }
      }
      assert.equal(serves.filter((s) => s.skill === key).length, skillEv(r, key, 'use').length, `${key} 사용 수 = 스킬 서브 수`);
    }
    assert.ok(n >= 10, `${key} ${n}`);
    assert.ok(skillSum / n > (plainSum / Math.max(1, plainN)) * mul, `${key} 구속 ${(skillSum / n).toFixed(1)} vs ${(plainSum / Math.max(1, plainN)).toFixed(1)}`);
  }
});

test('v20: 철벽 블록(액티브) — 블로킹 시도가 가능할 때 7초 구간이 열리고, 구간 중 블로킹이 더 자주 나온다', () => {
  let on = 0, off = 0, blocksOn = 0, blocksOff = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { S: 'wall' });
    const ms = r.events.find((e) => e.type === 'match_start');
    const sid = ms.teams[0].players.find((q) => q.pos === 'S').id;
    const us = skillEv(r, 'wall', 'use');
    for (const u of us) assert.equal(u.durationMs, 7000);
    const blocks = r.events.filter((e) => e.type === 'touch' && e.p === sid && e.action === 'block');
    for (const b of blocks) { if (us.some((u) => b.t >= u.t && b.t < u.t + 7000)) blocksOn++; else blocksOff++; }
    on += us.length * 7000; off += Math.max(0, r.durationMs - us.length * 7000);
  }
  assert.ok(blocksOn > 0);
  assert.ok(blocksOn / on > blocksOff / Math.max(1, off), '구간 중 블로킹 비율이 더 높아야 함');
});

test('v20: 강철 체력·철벽 디그·밀렵꾼(리베로 액티브) — 공을 받는 순간 구간이 열린다', () => {
  for (const key of ['iron', 'iron_wall_dig', 'poacher']) {
    let hit = 0, total = 0;
    for (const seed of SEEDS) {
      const r = run(seed, { L: key });
      const lid = r.events.find((e) => e.type === 'match_start').teams[0].players.find((q) => q.pos === 'L').id;
      for (const u of skillEv(r, key, 'use')) {
        total++;
        if (r.events.some((e) => e.type === 'touch' && e.action === 'receive' && e.p === lid && Math.abs(e.t - u.t) <= 2500)) hit++;
        if (T[key].trigHp != null) assert.ok(u.t > 0);
      }
    }
    assert.ok(total >= 10, key);
    assert.equal(hit, total, `${key} 발동은 리시브와 함께`);
  }
});

test('v20: 스나이퍼(액티브)·사냥꾼·사냥 본능 — 스파이크가 체력이 낮은 선수를 노린다(touch.target), 스나이퍼는 구간 10초', () => {
  let target = 0;
  for (const [key, pos] of [['sniper', 'WS'], ['hunt_set', 'S'], ['hunt_exec', 'WS']]) {
    let n = 0;
    for (const seed of SEEDS) {
      const r = run(seed, { [pos]: key });
      for (const e of r.events) if (e.type === 'touch' && e.skill === key && e.action === 'spike' && e.target) n++;
    }
    assert.ok(n > 0, `${key} 조준 스파이크 ${n}`);
    target += n;
  }
  assert.equal(T.sniper.durationMs, 10000);
  assert.ok(target > 0);
  // 스나이퍼: 리시브 무시(effect sniper)가 실제로 일어난다
  let snipes = 0;
  for (const seed of SEEDS) snipes += run(seed, { WS: 'sniper' }).events.filter((e) => e.type === 'effect' && e.kind === 'sniper').length;
  assert.ok(snipes > 0, '스나이퍼 리시브 무시');
});

test('v20: 사냥 본능 — 상대 체력 25% 이하면 쿨타임과 상관없이(8초 간격) 발동할 수 있다', () => {
  const t = T.hunt_exec;
  assert.ok(t.execHp < t.trigLowHp && t.execGapMs < t.cdMs);
  let early = 0;
  for (const seed of SEEDS) {
    const us = skillEv(run(seed, { WS: 'hunt_exec' }), 'hunt_exec', 'use');
    for (let i = 1; i < us.length; i++) if (us[i].t - us[i - 1].t < t.cdMs) early++;
  }
  assert.ok(early > 0, '쿨타임 안에 처형 발동');
});

test('v20: 퀵 콤비 — 구간 중 속공이 평소보다 훨씬 자주 나온다', () => {
  let on = 0, onMs = 0, off = 0, offMs = 0;
  for (const seed of SEEDS) {
    const r = run(seed, { S: 'quick_combo' });
    const us = skillEv(r, 'quick_combo', 'use');
    const sets = r.events.filter((e) => e.type === 'touch' && e.action === 'set' && e.t > 0);
    const ms = r.events.find((e) => e.type === 'match_start');
    const sid = ms.teams[0].players.find((q) => q.pos === 'S').id;
    for (const s of sets.filter((e) => e.p === sid)) { const inW = us.some((u) => s.t >= u.t && s.t < u.t + 8000); if (inW) { onMs++; if (s.quick) on++; } else { offMs++; if (s.quick) off++; } }
  }
  assert.ok(onMs > 0 && on / onMs > (off / offMs) * 1.5, `구간 ${on}/${onMs}, 평소 ${off}/${offMs}`);
});

test('v20: 새 패시브 6종 — 경기 전개가 달라지고 쿨타임 표시가 없다(kind passive)', () => {
  for (const [key, pos] of NEW_PASSIVE) {
    assert.equal(T[key].kind, 'passive');
    assert.equal(T[key].cdMs, undefined, key);
    const a = run(SEEDS[1], {});
    const b = run(SEEDS[1], { [pos]: key });
    assert.notEqual(JSON.stringify(a.events.slice(0, 400)), JSON.stringify(b.events.slice(0, 400)), key);
    const ms = b.events.find((e) => e.type === 'match_start');
    assert.equal(ms.teams[0].players.find((q) => q.pos === pos).trait.kind, 'passive');
    assert.equal(skillEv(b, key, 'use').length, 0);
  }
});

test('v20: 승격하지 않은 3스텝 액티브 발동은 4스텝 컷신 대상이 아니다(step 3), 승격한 5종은 step 4', () => {
  for (const [key, pos] of ACTIVES) {
    const r = run(SEEDS[2], { [pos]: key });
    assert.ok(r.events.filter((e) => e.type === 'skill' && e.key === key).every((e) => e.step === stepOf(key)), key);
  }
});

test('v20: 같은 시드와 특성이면 경기가 똑같다(결정적)', () => {
  const tr = { S: 'hunt_set', L: 'poacher', WS: 'hunt_exec' };
  assert.deepEqual(run(99, tr).events, run(99, tr).events);
});
