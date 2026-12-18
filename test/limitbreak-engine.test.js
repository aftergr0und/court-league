'use strict';

// v23 한계 돌파: 엔진이 { main, extra } 특성을 받아 주/추가 패시브를 똑같이 적용하는지.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const V = require('../src/volley');

const rA = () => ({ S: { defense: 90, speed: 100, attack: 110, penetration: 2 }, L: { defense: 140, speed: 120, attack: 60, penetration: 2 }, WS: { defense: 100, speed: 110, attack: 150, penetration: 2 } });
const rB = () => ({ S: { defense: 100, speed: 90, attack: 100, penetration: 2 }, L: { defense: 120, speed: 100, attack: 70, penetration: 2 }, WS: { defense: 90, speed: 100, attack: 130, penetration: 2 } });
const hash = (r) => crypto.createHash('sha256').update(JSON.stringify(r)).digest('hex').slice(0, 16);
const run = (seed, traits, rosters) => V.simulateMatch({ seed, rosters: rosters || [rA(), rB()], traits });
const body = (r) => JSON.stringify(r.events.filter((e) => e.type !== 'match_start'));

test('export: supportsExtraTrait', () => {
  assert.equal(V.supportsExtraTrait, true);
});

test('(a) 주 특성만 있는 로스터의 결과는 변경 전과 바이트 단위로 같다(변경 전 해시)', () => {
  // v24: 밸런스 조정으로 수치가 바뀐 특성(mind_game·digger·stamina 등)은 빼고, 수치가 그대로인 특성으로 해시를 다시 고정
  const T0 = { S: 'playmaker', L: 'safehands', WS: 'flame_core' }, T1 = { S: 'playmaker', L: 'tide_guard', WS: 's1_power' };
  const A0 = { S: 'wall', L: 'poacher', WS: 'cannon' }, A1 = { S: 'hunt_set', L: 'iron_wall_dig', WS: 'hunt_exec' };
  // v27: 버전 번호(26→27)만 바뀌어 해시를 다시 고정(version을 26으로 돌리면 예전 해시와 같아요: be14d32a…·f3d675fc…)
  // 12/14 능력치·블로킹 개편(세터 토스·고정 능력치, 킬 블록 하향·블록 아웃 리베로 세이브)으로 엔진 결과가 바뀌어 해시를 다시 고정
  // 12/17 v28(심해 리그): 버전 번호(27→28)만 바뀌어 해시를 다시 고정(cfg.version 27이면 예전 해시와 같아요: a8d08ef4…·7b35d0fc…)
  const passive = { 11: '05511bbac4187c8b', 222: '5316f7e5837aca5e', 3333: '98865665261801c6' };
  // 12/14 메타 패치: 철벽 블록·캐논 EX·헌터 토스·철벽 디그·헌터 EX 수치가 바뀌어 액티브 해시만 다시 고정(패시브 해시는 그대로)
  // 12/16 캐논 EX 구속 ×1.9 → ×1.5, 쿨타임 16초 → 38초로 액티브 해시만 다시 고정
  // 12/16 철벽 블록 지속 9초 → 7초, 쿨타임 38초 → 48초로 액티브 해시만 다시 고정
  // 12/18 캐논 EX 캐논 샷 3번 → 2번으로 액티브 해시만 다시 고정
  const active = { 11: '62c0bf82e057dc93', 222: '7999f75eab656276', 3333: '8ab75335ffd12ea5' };
  for (const seed of [11, 222, 3333]) {
    assert.equal(hash(run(seed, [T0, T1])), passive[seed], `passive seed ${seed}`);
    assert.equal(hash(run(seed, [A0, A1])), active[seed], `active seed ${seed}`);
  }
  // { main, extra: null } 도 문자열과 같다
  const wrapped = [{ S: { main: 'playmaker', extra: null }, L: { main: 'safehands' }, WS: { main: 'flame_core', extra: null } }, T1];
  assert.equal(hash(run(11, wrapped)), passive[11]);
});

test('(b) 추가 패시브는 주 특성일 때와 똑같이 적용된다(주/추가 맞바꿈)', () => {
  for (const seed of [5, 66, 777]) {
    const asMain = run(seed, [{ S: 'mind_game', L: 'digger', WS: 'flame_core' }, {}]);
    const asExtra = run(seed, [{ S: { main: null, extra: 'mind_game' }, L: { main: null, extra: 'digger' }, WS: { main: null, extra: 'flame_core' } }, {}]);
    assert.equal(body(asExtra), body(asMain), `seed ${seed}`);
    const none = run(seed, [{}, {}]);
    assert.notEqual(body(none), body(asMain)); // 특성이 실제로 영향을 준다
  }
  // 능력치 특성이 주 특성이고 패시브가 추가: 능력치 특성은 엔진에 효과가 없으니 패시브 단독과 같다
  const solo = run(9, [{ S: 'mind_game', L: 'digger', WS: 'flame_core' }, {}]);
  const both = run(9, [{ S: { main: 's1_power', extra: 'mind_game' }, L: { main: 's1_guard', extra: 'digger' }, WS: { main: 's1_power', extra: 'flame_core' } }, {}]);
  assert.equal(body(both), body(solo));
});

test('(b2) 주+추가 패시브가 함께 있으면 곱/합으로 겹친다', () => {
  const r = run(3, [{ L: { main: 'digger', extra: 'shadow_step' }, WS: { main: 'flame_core', extra: 'storm_runner' } }, {}]);
  assert.ok(r.events.length > 10);
  const { createCtx } = require('../src/volley/ctx');
  const ctx = createCtx({ seed: 1, rosters: [V.defaultRoster(), V.defaultRoster()], cfg: V.balance, traits: [{ WS: { main: 'flame_core', extra: 'storm_runner' }, L: { main: 'digger', extra: 'shadow_step' } }, {}] });
  const ws = ctx.teams[0].byPos.WS, l = ctx.teams[0].byPos.L;
  const { traitOf, hasTrait } = require('../src/volley/ctx');
  const B = V.balance.traits;
  assert.ok(Math.abs(traitOf(ctx, ws, 'spikeSpeedMul') - B.flame_core.spikeSpeedMul * B.storm_runner.spikeSpeedMul) < 1e-12);
  assert.ok(Math.abs(traitOf(ctx, l, 'slideBonus') - (B.digger.slideBonus + B.shadow_step.slideBonus)) < 1e-12);
  assert.equal(traitOf(ctx, ws, 'quickAtkMul'), B.storm_runner.quickAtkMul);
  assert.ok(hasTrait(ws, 'storm_runner') && hasTrait(ws, 'flame_core') && !hasTrait(ws, 'blaster'));
  assert.equal(ws.trait, 'flame_core');
  assert.equal(ws.extra, 'storm_runner');
});

test('(b3) 추가 특성 체력 보정(지구력)·회복 보정도 적용된다', () => {
  const a = run(4, [{ L: 'stamina' }, {}]), b = run(4, [{ L: { main: null, extra: 'stamina' } }, {}]);
  assert.equal(body(a), body(b));
  const c = run(4, [{ L: 'tide_guard' }, {}]), d = run(4, [{ L: { main: 's1_guard', extra: 'tide_guard' } }, {}]);
  assert.equal(body(c), body(d));
});

test('(c) 추가 능력치 특성은 엔진에서 능력치를 다시 더하지 않는다(서버가 준 능력치가 그대로)', () => {
  const r = run(7, [{ WS: { main: 's1_dash', extra: 's1_power' } }, {}]);
  const ws = r.events.find((e) => e.type === 'match_start').teams[0].players.find((p) => p.pos === 'WS');
  assert.deepEqual(ws.stats, rA().WS);
  assert.equal(ws.trait.key, 's1_dash');
  assert.equal(ws.extraTrait.key, 's1_power');
  assert.equal(body(r), body(run(7, [{ WS: 's1_dash' }, {}])));
});

test('(d) match_start 에 extraTrait 이 실린다(없으면 키 자체가 없다)', () => {
  const r = run(2, [{ S: { main: 'precision', extra: 'mind_game' }, L: 'digger', WS: { main: null, extra: 'blaster' } }, {}]);
  const ms = r.events.find((e) => e.type === 'match_start');
  const [S, L, WS] = ['S', 'L', 'WS'].map((pos) => ms.teams[0].players.find((p) => p.pos === pos));
  assert.deepEqual(S.extraTrait, { key: 'mind_game', label: V.balance.traits.mind_game.label, step: 3, kind: 'passive' });
  assert.equal(S.trait.key, 'precision');
  assert.ok(!('extraTrait' in L));
  assert.equal(L.trait.key, 'digger');
  assert.equal(WS.trait, null);
  assert.equal(WS.extraTrait.key, 'blaster');
  assert.ok(ms.teams[1].players.every((p) => !('extraTrait' in p)));
});

test('(e) 액티브·쿨타임·불가 포지션·주와 같은 키·모르는 키가 추가로 와도 무시되고 죽지 않는다', () => {
  const base = run(8, [{ S: 'mind_game', L: 'digger', WS: 'flame_core' }, {}]);
  const junk = run(8, [{
    S: { main: 'mind_game', extra: 'quick_combo' }, // 액티브
    L: { main: 'digger', extra: 'last_stand' }, // 쿨타임이 있는 패시브
    WS: { main: 'flame_core', extra: 'flame_core' }, // 같은 키
  }, { S: { main: null, extra: 'no_such' }, L: { main: 'iron', extra: 'blaster' } }]); // 모르는 키 / 포지션 불가
  const ms = junk.events.find((e) => e.type === 'match_start');
  assert.ok(ms.teams[0].players.every((p) => !('extraTrait' in p)));
  assert.ok(ms.teams[1].players.every((p) => !('extraTrait' in p)));
  assert.equal(body(run(8, [{ S: { main: 'mind_game', extra: 'quick_combo' }, L: { main: 'digger', extra: 'last_stand' }, WS: { main: 'flame_core', extra: 'flame_core' } }, {}])), body(base));
  assert.ok(junk.events.length > 10);
  assert.equal(run(8, [{ S: { main: null, extra: 'sky_spike' } }, {}]).events.some((e) => e.type === 'skill'), false);
});
