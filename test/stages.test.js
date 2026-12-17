'use strict';
// 스테이지(12/12): 갈래 길 해금, 한 번에 하나, 첫 클리어 큰 보상, ELO와 무관, 마스터·정복자 티어.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const league = require('../src/league');
const stages = require('../src/stages');
const bots = require('../src/bots');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-stage-'));
  const clock = { t: Date.UTC(2026, 11, 12, 3, 0, 0) };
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
  const admin = (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
  const addUser = async (name) => {
    const r = (await call('POST', '/api/admin/players', { admin, body: { name } })).json;
    const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
    return { id: r.player.id, token };
  };
  // 스테이지 경기를 시작하고, 결과를 원하는 쪽으로 정한 뒤 끝까지 시간을 보냅니다.
  const play = async (user, stageId, win) => {
    const r = await call('POST', `/api/stages/${stageId}/start`, { token: user.token });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const m = app.store.data.matches.find((x) => x.id === r.json.match.id);
    m.winnerId = win ? m.a : m.b;
    clock.t = m.sim.endsAt + 1000;
    await call('GET', '/api/state');
    return (await call('GET', `/api/matches/${m.id}/summary`, { token: user.token })).json;
  };
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, admin, addUser, play, close };
}

test('티어: 다이아 위에 마스터(1250)·정복자(1400)가 있다', () => {
  assert.deepEqual(cfg.TIERS.map((t) => t.id), ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'conqueror']);
  assert.equal(league.tierOf(1249).name, '다이아 1');
  assert.equal(league.tierOf(1250).name, '마스터 3');
  assert.equal(league.tierOf(1350).name, '마스터 1');
  assert.equal(league.tierOf(1400).name, '정복자 3');
  assert.equal(league.tierOf(1500).name, '정복자 1');
  assert.equal(league.tierOf(3000).id, 'conqueror');
  assert.equal(league.tierIndex(3000), 20);
});

test('스테이지 구성: 장 7개(+ 스페셜 도깨비 리그), 기존 랭크 팀 + 새 팀, 길이 이어져 있고 보상은 뒤로 갈수록 커진다', () => {
  assert.deepEqual(stages.CHAPTERS.map((c) => c.id), ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'master', 'conqueror', 'dokkaebi', 'cosmic', 'deepsea']);
  const ids = stages.STAGES.map((s) => s.id);
  for (const b of bots.DEFS) assert.ok(ids.includes(b.id), `랭크 팀 ${b.id}도 스테이지에 있어야 해요`);
  assert.ok(stages.NEW_DEFS.length >= 15);
  // 정복자 로테이션 전용 팀(칸 없이 날마다 정복자 칸에 들어가요)은 스테이지 수에 안 들어가요
  const rotOnly = [...stages.CONQ_POOL, ...stages.CONQ_BOSSES].filter((id) => !ids.includes(id));
  assert.equal(stages.STAGES.length, bots.DEFS.length + stages.NEW_DEFS.length - rotOnly.length);
  // 처음에 열린 건 첫 스테이지 하나뿐이고, 모든 스테이지는 차례로 깨면 결국 열린다
  const cleared = new Set();
  assert.deepEqual(stages.STAGES.filter((s) => stages.statusOf(s, cleared) === 'open').map((s) => s.id), ['pebble']);
  for (const s of stages.STAGES) { assert.ok(stages.isUnlocked(s, cleared), `${s.id}가 열려야 해요`); cleared.add(s.id); }
  // 장별 첫 클리어 보상(평균)은 장마다 커지고, 보스는 그 장에서 가장 크다
  let prevAvg = 0;
  for (const ch of stages.CHAPTERS.filter((c) => !c.special)) {
    const list = stages.STAGES.filter((s) => s.chapter === ch.id);
    const avg = list.reduce((a, s) => a + s.reward.currency, 0) / list.length;
    assert.ok(avg > prevAvg, `${ch.id} 보상이 앞 장보다 커야 해요`);
    prevAvg = avg;
    const boss = list.find((s) => s.boss);
    assert.ok(boss, `${ch.id}에 보스가 있어야 해요`);
    assert.equal(Math.max(...list.map((s) => s.reward.currency)), boss.reward.currency);
  }
  // 첫 클리어 보상은 일반 경기 승리 보상(약 150~300)보다 훨씬 크다
  assert.ok(stages.getStage('pebble').reward.currency >= 500);
  assert.ok(stages.getStage('eternal').reward.currency >= 20000);
});

test('브론즈~골드는 한 팀을 깨면 여러 팀이 열리고, 플래티넘·다이아는 한 팀씩 열린다', () => {
  const branchy = stages.STAGES.filter((s) => ['bronze', 'silver', 'gold'].includes(s.chapter) && !s.boss);
  const opens = (id) => stages.STAGES.filter((s) => s.from.includes(id)).length;
  assert.equal(opens('pebble'), 3);
  assert.ok(branchy.filter((s) => opens(s.id) >= 2).length >= 10);
  for (const s of stages.STAGES.filter((x) => ['platinum', 'diamond'].includes(x.chapter))) assert.equal(s.from.length, 1);
  // 마스터·정복자: 관문을 깨면 도전 팀이 한꺼번에 열린다
  assert.equal(opens('maelstrom'), 5);
  assert.equal(opens('dragonlord'), 4);
  // 마스터 이상 새 팀은 기존 팀보다 능력치가 높다
  const olympus = stages.getStage('olympus').team.ovr.team;
  for (const id of ['valkyrie', 'colossus', 'dragonlord', 'eternal']) assert.ok(stages.getStage(id).team.ovr.team > olympus, id);
});

test('스테이지 경기: 잠긴 곳은 못 하고, 한 번에 하나만, 첫 클리어 보상은 한 번, ELO는 그대로', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const list = (await t.call('GET', '/api/stages', { token: A.token })).json;
    assert.equal(list.total, stages.STAGES.filter((s) => !stages.isRetired(s)).length); // (12/15) 끝난 도깨비 리그는 빼요
    assert.equal(list.cleared, 0);
    assert.deepEqual(list.open, ['pebble']);
    assert.equal(list.active, null);

    // 잠긴 스테이지
    const locked = await t.call('POST', '/api/stages/squirrel/start', { token: A.token });
    assert.equal(locked.status, 403);
    assert.equal(locked.json.code, 'stage_locked');

    // 한 번에 하나: 진행 중이면 다른 스테이지(같은 스테이지도) 시작 불가
    const r1 = await t.call('POST', '/api/stages/pebble/start', { token: A.token });
    assert.equal(r1.status, 200);
    assert.equal(r1.json.match.stage, 'pebble');
    assert.equal(r1.json.firstClear, true);
    const busy = await t.call('POST', '/api/stages/pebble/start', { token: A.token });
    assert.equal(busy.status, 409);
    assert.equal(busy.json.code, 'stage_in_progress');
    assert.equal(busy.json.matchId, r1.json.match.id);
    const mid = (await t.call('GET', '/api/stages', { token: A.token })).json;
    assert.equal(mid.active.id, r1.json.match.id);
    assert.equal(mid.active.stageName, stages.getStage('pebble').team.name);

    // 이기게 정하고 끝냄
    const m1 = t.app.store.data.matches.find((x) => x.id === r1.json.match.id);
    m1.winnerId = m1.a;
    t.clock.t = m1.sim.endsAt + 1000;
    await t.call('GET', '/api/state');
    const sum = (await t.call('GET', `/api/matches/${m1.id}/summary`, { token: A.token })).json;
    const pebble = stages.getStage('pebble');
    assert.equal(sum.won, true);
    assert.equal(sum.elo, null);
    assert.equal(sum.reward, pebble.reward.currency);
    assert.equal(sum.effort, pebble.reward.effort);
    assert.equal(sum.stage.firstClear, true);
    assert.deepEqual(sum.stage.unlocked.map((s) => s.id).sort(), ['puddle', 'sledge', 'squirrel']);

    const me = (await t.call('GET', '/api/me', { token: A.token })).json.me;
    assert.equal(me.rating, cfg.START_RATING, 'ELO는 그대로');
    assert.equal(me.currency, cfg.ECONOMY.startCurrency + pebble.reward.currency);
    const st = (await t.call('GET', '/api/state')).json;
    assert.equal(st.ranking.find((r) => r.playerId === A.id).games, 0, '순위 경기 수에 들어가지 않음');

    const after = (await t.call('GET', '/api/stages', { token: A.token })).json;
    assert.equal(after.cleared, 1);
    assert.equal(after.active, null);
    assert.deepEqual(after.open.sort(), ['puddle', 'sledge', 'squirrel']);
    assert.equal(after.chapters[0].stages.find((s) => s.id === 'pebble').status, 'cleared');

    // 다시 깨면 작은 보상만
    const again = await t.play(A, 'pebble', true);
    assert.equal(again.stage.firstClear, false);
    assert.equal(again.reward, pebble.replayReward.currency);
    assert.equal(again.effort, pebble.replayReward.effort);

    // 지면 노력만 조금, 클리어 아님
    const lost = await t.play(A, 'squirrel', false);
    assert.equal(lost.won, false);
    assert.equal(lost.reward, 0);
    assert.equal(lost.effort, stages.REPLAY.effortLoss);
    const s2 = (await t.call('GET', '/api/stages', { token: A.token })).json;
    assert.equal(s2.chapters[0].stages.find((s) => s.id === 'squirrel').status, 'open');
    // 그다음에 이기면 첫 클리어 보상
    const win = await t.play(A, 'squirrel', true);
    assert.equal(win.stage.firstClear, true);
    assert.equal(win.reward, stages.getStage('squirrel').reward.currency);

    // 관리자 무효 처리하면 보상이 되돌려진다
    const wid = win.matchId;
    const cur = (await t.call('GET', '/api/me', { token: A.token })).json.me.currency;
    const v = await t.call('POST', `/api/admin/matches/${wid}/void`, { admin: t.admin });
    assert.equal(v.status, 200, JSON.stringify(v.json));
    {
      const cur2 = (await t.call('GET', '/api/me', { token: A.token })).json.me.currency;
      assert.equal(cur2, cur - stages.getStage('squirrel').reward.currency);
    }

    // 끝난 경기는 다시 볼 수 없어요(12/13)
    assert.equal((await t.call('GET', `/api/matches/${m1.id}/replay`)).json.code, 'replay_removed');
    // 중계 정보에 스테이지 표시(중계 중인 경기)
    const live = await t.call('POST', '/api/stages/pebble/start', { token: A.token });
    const rp = (await t.call('GET', `/api/matches/${live.json.match.id}/replay`)).json;
    assert.equal(rp.match.stage, 'pebble');
    assert.equal(rp.match.bName, pebble.team.name);
  } finally { await t.close(); }
});

test('보스는 정해진 팀 수만큼 깨야 열린다', () => {
  const breeze = stages.getStage('breeze');
  assert.equal(breeze.need, 2);
  assert.equal(stages.statusOf(breeze, new Set(['chalk'])), 'locked');
  assert.equal(stages.statusOf(breeze, new Set(['chalk', 'tidepool'])), 'open');
  const colossus = stages.getStage('colossus');
  assert.equal(stages.statusOf(colossus, new Set(['ironclad', 'valkyrie', 'leviathan', 'thunderforge'])), 'locked');
  assert.equal(stages.statusOf(colossus, new Set(['ironclad', 'valkyrie', 'leviathan', 'thunderforge', 'labyrinth'])), 'open');
});

test('낮은 티어(브론즈~골드) 일반 스테이지는 5점 내기, 보스와 플래티넘 이상은 기본 규칙', async () => {
  for (const s of stages.STAGES) {
    const low = ['bronze', 'silver', 'gold'].includes(s.chapter);
    assert.equal(s.points, low && !s.boss ? 5 : null, s.id);
  }
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const r = await t.call('POST', '/api/stages/pebble/start', { token: A.token });
    const m = t.app.store.data.matches.find((x) => x.id === r.json.match.id);
    assert.deepEqual(m.sim.rules, { setPoints: 5 });
    const top = Math.max(...m.sim.sets[0]);
    assert.ok(top >= 5 && top <= 12, `5점 내기 최종 점수 ${m.sim.sets[0]}`);
    const rp = (await t.call('GET', `/api/matches/${m.id}/replay`)).json;
    assert.equal(rp.events[0].rules.setPoints, 5);
    // 서버가 다시 켜져 메모리 이벤트가 없어도 같은 규칙으로 다시 계산된다(12/13: 영상 파일 없음)
    const again = require('../src/volley').simulateMatch({ seed: m.sim.seed, rosters: m.sim.rosters, tactics: m.sim.tactics, traits: m.sim.traits, styles: m.sim.styles, cfg: { rules: m.sim.rules } });
    assert.deepEqual(again.events.at(-1).setScores, rp.events.at(-1).setScores);
    const rp2 = (await t.call('GET', `/api/matches/${m.id}/replay`)).json;
    assert.deepEqual(rp2.events.at(-1).setScores, rp.events.at(-1).setScores);
  } finally { await t.close(); }
});

test('가상 팀 PvP 경기(연습·랭크 상대)는 기본으로 막혀 있다(혼자 하기는 스테이지)', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const p = await t.call('POST', '/api/practice', { token: A.token, body: { teamId: 'rookie' } });
    assert.equal(p.status, 410);
    assert.equal(p.json.code, 'virtual_removed');
    const r = await t.call('POST', '/api/ranked-bot', { token: A.token, body: { botId: 'pebble' } });
    assert.equal(r.status, 410);
    // 깬 스테이지 다시 하기 재화는 첫 클리어의 30%~50%, 어려운(보상이 큰) 팀일수록 높아요
    const rates = stages.STAGES.map((s) => s.replayRate);
    assert.equal(Math.min(...rates), 0.3); assert.equal(Math.max(...rates), 0.5);
    const byR = stages.STAGES.slice().sort((a, b) => a.reward.currency - b.reward.currency);
    for (let i = 1; i < byR.length; i++) assert.ok(byR[i].replayRate >= byR[i - 1].replayRate);
  } finally { await t.close(); }
});

test('깬 스테이지는 동시에 3경기까지, 새 스테이지 도전은 그와 별개로 1경기', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    await t.play(A, 'pebble', true); // pebble 클리어 → squirrel·sledge·puddle 열림
    const ids = [];
    for (let i = 0; i < 3; i++) {
      const r = await t.call('POST', '/api/stages/pebble/start', { token: A.token });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.equal(r.json.firstClear, false);
      ids.push(r.json.match.id);
    }
    const full = await t.call('POST', '/api/stages/pebble/start', { token: A.token });
    assert.equal(full.status, 409);
    assert.equal(full.json.code, 'stage_replay_full');
    // 다시 하기 3경기가 돌아가도 새 스테이지 도전은 1개 할 수 있다
    const first = await t.call('POST', '/api/stages/squirrel/start', { token: A.token });
    assert.equal(first.status, 200);
    assert.equal(first.json.firstClear, true);
    const second = await t.call('POST', '/api/stages/sledge/start', { token: A.token });
    assert.equal(second.status, 409);
    assert.equal(second.json.code, 'stage_in_progress');
    const v = (await t.call('GET', '/api/stages', { token: A.token })).json;
    assert.equal(v.replays.length, 3);
    assert.equal(v.replayMax, 3);
    assert.equal(v.active.stage, 'squirrel');
    // 다시 하기 경기들이 끝나면 각각 다시 하기 보상
    const endAt = Math.max(...t.app.store.data.matches.filter((m) => ids.includes(m.id)).map((m) => m.sim.endsAt));
    t.app.store.data.matches.filter((m) => ids.includes(m.id)).forEach((m) => { m.winnerId = m.a; });
    t.clock.t = endAt + 1000;
    await t.call('GET', '/api/state');
    for (const id of ids) {
      const sm = (await t.call('GET', `/api/matches/${id}/summary`, { token: A.token })).json;
      assert.equal(sm.reward, stages.getStage('pebble').replayReward.currency);
      assert.equal(sm.stage.firstClear, false);
    }
  } finally { await t.close(); }
});

test('PvP는 한 번에 한 상대만: 나나 상대가 진행 중인 PvP가 있으면 새로 못 건다(스테이지는 상관없음)', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이'), B = await t.addUser('비'), C = await t.addUser('씨');
    const m1 = await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: B.id } });
    assert.equal(m1.status, 200);
    const again = await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: C.id } });
    assert.equal(again.status, 409);
    assert.equal(again.json.code, 'pvp_busy');
    const busy = await t.call('POST', '/api/matches', { token: C.token, body: { opponentId: B.id } });
    assert.equal(busy.status, 409);
    assert.equal(busy.json.code, 'opponent_busy');
    const bAlso = await t.call('POST', '/api/matches', { token: B.token, body: { opponentId: C.id } });
    assert.equal(bAlso.json.code, 'pvp_busy', '신청받은 쪽도 한 경기만');
    // 스테이지는 PvP 중에도 할 수 있다
    assert.equal((await t.call('POST', '/api/stages/pebble/start', { token: A.token })).status, 200);
    // 취소하면 다시 걸 수 있다
    assert.equal((await t.call('POST', `/api/matches/${m1.json.match.id}/cancel`, { token: A.token })).status, 200);
    assert.equal((await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: C.id } })).status, 200);
  } finally { await t.close(); }
});

// (v26 12/13 Song 요청) 정복자: 매일 오전 5시(한국 시간) 초기화, 초기화마다 팀 라인업이 바뀐다
test('정복자 로테이션: 이틀 연속 같은 팀이 없고, 모든 로테이션 팀이 돌아가며 나오고, 왕좌도 번갈아 나온다', () => {
  const slots = ['dragonlord', 'ragnarok', 'celestial', 'nemesis', 'abyss'];
  const d0 = stages.dayOf(Date.UTC(2026, 11, 13, 3, 0, 0));
  const seen = new Set(), bosses = new Set();
  for (let d = d0; d < d0 + 14; d++) {
    const today = slots.map((s) => stages.conqDefIdOf(s, d)), tomorrow = slots.map((s) => stages.conqDefIdOf(s, d + 1));
    assert.equal(new Set(today).size, 5, '하루에 같은 팀이 두 번 나오지 않아요');
    for (const id of today) { assert.ok(!tomorrow.includes(id), `${id}이(가) 이틀 연속`); seen.add(id); }
    assert.notEqual(stages.conqDefIdOf('eternal', d), stages.conqDefIdOf('eternal', d + 1));
    bosses.add(stages.conqDefIdOf('eternal', d));
  }
  assert.deepEqual([...seen].sort(), [...stages.CONQ_POOL].sort());
  assert.deepEqual([...bosses].sort(), [...stages.CONQ_BOSSES].sort());
  // 새 특성이 섞인 팀이 있어요
  const keys = new Set();
  for (const id of [...stages.CONQ_POOL, ...stages.CONQ_BOSSES]) {
    const def = stages.NEW_DEFS.find((x) => x.id === id);
    for (const pos of ['S', 'L', 'WS']) { keys.add(def.members[pos][1]); if (def.extras) keys.add(def.extras[pos]); }
  }
  for (const k of ['counter_set', 'riposte_dig', 'phantom_feint', 'life_drain', 'tempo_changer', 'gambler', 'taunt', 'rally_runner', 'knuckle', 'berserker']) assert.ok(keys.has(k), k);
  // 칸의 강화·보상은 그대로, 팀만 바뀌어요. 하루는 오전 5시(UTC 20시)에 바뀌어요.
  const a = stages.stageFor('celestial', d0), b = stages.stageFor('celestial', d0 + 1);
  assert.notEqual(a.team.name, b.team.name);
  assert.deepEqual(a.reward, stages.getStage('celestial').reward);
  assert.equal(a.team.boost, 40);
  assert.equal(stages.teamOfStageBot(a.team.botId).name, a.team.name);
  assert.equal(stages.dayOf(Date.UTC(2026, 11, 13, 19, 59)), stages.dayOf(Date.UTC(2026, 11, 13, 3, 0)));
  assert.equal(stages.dayOf(Date.UTC(2026, 11, 13, 20, 0)), stages.dayOf(Date.UTC(2026, 11, 13, 3, 0)) + 1);
  assert.equal(stages.nextResetAt(Date.UTC(2026, 11, 13, 3, 0)), Date.UTC(2026, 11, 13, 20, 0));
});

test('정복자는 매일 초기화: 오늘 깬 칸만 깬 것, 다음 날은 새 팀으로 첫 클리어 보상을 다시 받는다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('정복자');
    // 마스터 보스까지 깬 것으로(정복자 관문이 열리게)
    t.app.store.data.matches.push({ id: 'm_fake_colossus', kind: 'volley', stage: 'colossus', a: A.id, b: 'stg:colossus', status: 'done', winnerId: A.id, createdAt: t.clock.t, econApplied: true });
    const day = stages.dayOf(t.clock.t);
    const s1 = await t.play(A, 'dragonlord', true);
    assert.equal(s1.stage.firstClear, true);
    assert.equal(s1.stage.name, stages.stageFor('dragonlord', day).team.name);
    const m1 = t.app.store.data.matches.find((x) => x.id === s1.matchId);
    assert.equal(m1.stageDay, day);
    assert.equal(m1.b, stages.stageFor('dragonlord', day).team.botId);
    assert.equal(s1.stage.unlocked.length, 4, '관문을 넘으면 도전 4칸이 열려요');
    let v = (await t.call('GET', '/api/stages', { token: A.token })).json;
    let conq = v.chapters.find((c) => c.id === 'conqueror');
    assert.equal(conq.daily, true);
    assert.equal(conq.resetAt, stages.nextResetAt(v.now));
    assert.equal(conq.stages.find((s) => s.id === 'dragonlord').status, 'cleared');
    assert.equal(conq.stages.find((s) => s.id === 'dragonlord').team.name, stages.stageFor('dragonlord', day).team.name);
    // 같은 날 다시 하면 '다시 하기'
    const again = await t.play(A, 'dragonlord', true);
    assert.equal(again.stage.firstClear, false);
    // 다음 날 오전 5시가 지나면 초기화: 관문이 다시 열려 있고 팀이 바뀌었어요
    t.clock.t = stages.nextResetAt(t.clock.t) + 60000;
    v = (await t.call('GET', '/api/stages', { token: A.token })).json;
    conq = v.chapters.find((c) => c.id === 'conqueror');
    const gate = conq.stages.find((s) => s.id === 'dragonlord');
    assert.equal(gate.status, 'open');
    assert.notEqual(gate.team.name, s1.stage.name);
    assert.equal(conq.stages.find((s) => s.id === 'celestial').status, 'locked');
    assert.equal(v.chapters.find((c) => c.id === 'master').stages.find((s) => s.id === 'colossus').status, 'cleared', '다른 장은 그대로');
    const s2 = await t.play(A, 'dragonlord', true);
    assert.equal(s2.stage.firstClear, true);
    assert.equal(s2.reward, stages.getStage('dragonlord').reward.currency);
    // 예전 경기(어제 팀)의 이름·요약은 그대로
    const old = (await t.call('GET', `/api/matches/${s1.matchId}/summary`, { token: A.token })).json;
    assert.equal(old.stage.name, s1.stage.name);
  } finally { await t.close(); }
});

test('도깨비 보스 전용 특성은 도감(특성 목록)에 없고 한계 돌파로도 안 나온다', async () => {
  const athletes = require('../src/athletes');
  const V = require('../src/volley');
  const boss = Object.keys(V.balance.traits).filter((k) => V.balance.traits[k].exclusive === 'dokkaebi_boss');
  assert.equal(boss.length, 3);
  for (const pos of ['S', 'L', 'WS']) {
    const cand = athletes.limitBreakCandidates({ position: pos, traitKey: null });
    for (const k of boss) assert.ok(!cand.includes(k), k);
  }
  const t = await boot();
  try {
    const keys = (await t.call('GET', '/api/traits')).json.traits.map((x) => x.key);
    for (const k of boss) assert.ok(!keys.includes(k), k);
    assert.ok(keys.includes('dok_muk'));
  } finally { await t.close(); }
});
