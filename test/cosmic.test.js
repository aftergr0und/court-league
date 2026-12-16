'use strict';
// v27 코스믹 리그(12/14): 5스텝 코스믹 코트(S+ 세터 코스모스)·빅뱅, 코메트 스파이크EX, 우주 4스텝 3종, 우주 기믹, 10단계 스페셜 스테이지와 S+ 보상.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const volley = require('../src/volley');
const stages = require('../src/stages');
const { createApp } = require('../src/server');

const T = volley.balance.traits;
const team = () => ({ S: { defense: 130, speed: 180, attack: 130, penetration: 0 }, L: { defense: 180, speed: 130, attack: 60, penetration: 0, agility: 180 }, WS: { defense: 130, speed: 130, attack: 180, penetration: 3 } });
const sim = (seed, traits, cfg) => volley.simulateMatch({ seed, rosters: [team(), team()], traits, cfg });

test('코스믹 코트: 상대 체력을 깎으면 게이지가 차고 1→2→3단계로 오르며, 3단계로 이기면 빅뱅으로 경기가 늘어난다', () => {
  let lv3 = 0, bangs = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const r = sim(seed, [{ S: 'cosmos' }, {}]);
    const lv = r.events.filter((e) => e.type === 'cosmic' && e.phase === 'level');
    assert.ok(lv.every((e) => e.team === 0));
    assert.deepEqual(lv.map((e) => e.level), [1, 2, 3].slice(0, lv.length));
    const g = r.events.filter((e) => e.type === 'cosmic' && e.phase === 'gauge').map((e) => e.gauge);
    for (let i = 1; i < g.length; i++) assert.ok(g[i] >= g[i - 1]);
    if (lv.length === 3) lv3++;
    const bb = r.events.find((e) => e.type === 'cosmic' && e.phase === 'bigbang');
    if (bb) {
      bangs++;
      assert.equal(r.winner, 0);
      assert.equal(lv.length, 3);
      const end = r.events.find((e) => e.type === 'match_end');
      assert.ok(end.t >= bb.t + volley.balance.cosmic.bigBangMs - 1, '빅뱅 연출 시간만큼 경기 끝이 늦어져요');
    }
  }
  assert.ok(lv3 >= 10, `3단계 ${lv3}/20`);
  assert.ok(bangs >= 5, `빅뱅 ${bangs}`);
  assert.equal(T.cosmos.step, 5);
  assert.equal(T.cosmos.exclusive, 'cosmic');
  assert.deepEqual(T.cosmos.pos, ['S']);
});

test('(12/17) 코스믹 코트: 우리 팀 스파이크가 상대 바닥에 닿으면 그 득점 시각에 게이지가 spikeFloorGauge만큼 찬다', () => {
  const amt = volley.balance.cosmic.spikeFloorGauge;
  assert.ok(amt > 0);
  let n = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const r = sim(seed, [{ S: 'cosmos' }, {}]);
    let prev = 0;
    for (const e of r.events) {
      if (e.type !== 'cosmic' || e.phase !== 'gauge') continue;
      if (e.cause === 'spike_floor') {
        n++;
        assert.equal(e.team, 0);
        assert.ok(Math.abs(e.gauge - prev - amt) < 0.2, `+${amt}`);
        assert.ok(r.events.some((x) => x.type === 'point' && x.team === 0 && x.t === e.t && ['kill', 'penetration', 'reception_fail'].includes(x.reason)));
      }
      prev = e.gauge;
    }
  }
  assert.ok(n >= 10, `스파이크 바닥 충전 ${n}번`);
});

test('코스믹 코트·기믹이 없는 경기는 cosmic 이벤트가 하나도 없다', () => {
  const r = sim(7, [{ S: 'wall' }, {}]);
  assert.equal(r.events.filter((e) => e.type === 'cosmic' || e.type === 'cosmic_env').length, 0);
});

test('우주 기믹: 코스믹 리그 규칙에서만 일어나고, 같은 시드면 같은 결과', () => {
  const kinds = new Set();
  let n = 0;
  for (let seed = 1; seed <= 15; seed++) {
    const a = sim(seed, [{}, {}], { rules: { gimmicks: 'cosmic' } });
    const b = sim(seed, [{}, {}], { rules: { gimmicks: 'cosmic' } });
    assert.equal(JSON.stringify(a.events), JSON.stringify(b.events));
    for (const e of a.events) if (e.type === 'cosmic_env' && e.phase === 'on') { kinds.add(e.kind); n++; }
    if (a.events.some((e) => e.type === 'cosmic_env' && e.kind === 'gamma_burst' && e.phase === 'on')) {
      assert.ok(a.events.some((e) => e.type === 'cosmic_env' && e.phase === 'hit'), '감마선 폭발은 체력을 깎아요');
    }
  }
  assert.ok(n >= 15, `기믹 ${n}번`);
  assert.deepEqual([...kinds].sort(), ['black_hole', 'gamma_burst', 'meteor_shower', 'solar_wind']);
});

test('코메트 스파이크EX: 4번째 스파이크마다 은빛 혜성(블로킹 무시, 관통 3)', () => {
  let ex = 0, blockedEx = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const r = sim(seed, [{ WS: 'comet_ex' }, { S: 'wall' }]);
    const comets = r.events.filter((e) => e.type === 'touch' && e.action === 'spike' && e.skill === 'comet_ex');
    for (const e of comets) {
      assert.equal(!!e.cometEx, e.cometN % 4 === 0, `cometN ${e.cometN}`);
      if (e.cometEx) ex++;
    }
    for (let i = 0; i < r.events.length; i++) {
      const e = r.events[i];
      if (e.type === 'touch' && e.cometEx) {
        const next = r.events.slice(i + 1).find((x) => x.type === 'touch' || x.type === 'point');
        if (next && next.type === 'touch' && next.action === 'block' && next.team !== e.team) blockedEx++;
      }
    }
  }
  assert.ok(ex >= 4, `은빛 혜성 ${ex}번`);
  assert.equal(blockedEx, 0);
  assert.equal(T.comet_ex.step, 4);
  assert.ok(!T.comet_ex.exclusive);
});

test('우주 4스텝: 포지션마다 하나씩(상점 판매), 우주 리그 전용 특성은 상점에 없다', () => {
  const cos4 = Object.keys(T).filter((k) => T[k].theme === 'cosmic' && T[k].step === 4);
  assert.deepEqual(cos4.map((k) => T[k].pos[0]).sort(), ['L', 'S', 'WS']);
  for (const k of cos4) assert.ok(!T[k].exclusive, k);
  for (const k of Object.keys(T).filter((x) => ['cosmic', 'cosmic_boss'].includes(T[x].exclusive))) assert.ok([...T[k].label].length <= 8, k);
});

test('코스믹 리그: 도깨비 리그가 끝나고 2시간 뒤에 열리는 10단계, 9단계 혜성EX, 10단계 S+ 코스모스', () => {
  const ch = stages.CHAPTERS.find((c) => c.id === 'cosmic');
  assert.ok(ch && ch.special && ch.mode === 'linear');
  assert.equal(ch.from, stages.DOKKAEBI_UNTIL + 2 * 3600 * 1000);
  const list = stages.STAGES.filter((s) => s.chapter === 'cosmic');
  assert.equal(list.length, 10);
  for (let i = 1; i < 10; i++) assert.deepEqual(list[i].from, [list[i - 1].id]);
  for (const s of list) assert.deepEqual(stages.rulesOf(s), Object.assign({ gimmicks: 'cosmic' }, stages.rulesOf(s)));
  assert.equal(stages.rulesOf(list[0]).gimmicks, 'cosmic');
  assert.equal(list[8].team.info.WS.trait.key, 'comet_ex');
  const boss = list[9];
  assert.ok(boss.boss);
  assert.equal(boss.team.info.S.grade, 'S+');
  assert.equal(boss.team.info.S.trait.key, 'cosmos');
  assert.equal(boss.rewardAthlete.traitKey, 'cosmos');
  assert.equal(boss.rewardAthlete.grade, 'S+');
});

test('코스모스 보스를 처음 이기면 S+ 코스모스(Lv30)를 한 번만 받는다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-cs-'));
  const clock = { t: stages.DOKKAEBI_UNTIL + 3 * 3600 * 1000 };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', now: () => clock.t });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, url, { body, token, admin } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  try {
    const admin = (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
    const r = (await call('POST', '/api/admin/players', { admin, body: { name: '우주비행사' } })).json;
    const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
    const me = r.player.id;
    const db = app.store.data;
    const list = stages.STAGES.filter((s) => s.chapter === 'cosmic');
    for (const s of list[0].from.concat(list.slice(0, 9).map((x) => x.id))) db.matches.push({ id: 'pre_' + s, kind: 'volley', stage: s, a: me, b: 'stg:' + s, status: 'done', winnerId: me, econApplied: true, createdAt: 0 });
    const play = async (win) => {
      const st = await call('POST', '/api/stages/cs_boss/start', { token });
      assert.equal(st.status, 200, JSON.stringify(st.json));
      const m = db.matches.find((x) => x.id === st.json.match.id);
      assert.equal(m.sim.rules.gimmicks, 'cosmic');
      m.winnerId = win ? m.a : m.b;
      clock.t = m.sim.endsAt + 1000;
      await call('GET', '/api/state');
      return (await call('GET', `/api/matches/${m.id}/summary`, { token })).json;
    };
    const owned = () => (db.players.find((p) => p.id === me).ownedAthleteIds || []).map((id) => db.athletes.find((a) => a.id === id)).filter((a) => a && a.legendId === 'cosmos');
    await play(false);
    assert.equal(owned().length, 0);
    const win = await play(true);
    assert.equal(win.stage.rewardAthlete.name, '코스모스');
    assert.equal(owned().length, 1);
    assert.equal(owned()[0].traitKey, 'cosmos');
    await play(true);
    assert.equal(owned().length, 1);
  } finally { await new Promise((r) => app.server.close(r)); }
});
