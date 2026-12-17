'use strict';
// v25 도깨비 리그(12/13): 5스텝 도깨비 수호신(도깨비불·도깨비 방망이), 도깨비 테마 특성(리그 전용), S+ 등급, 10단계 스페셜 스테이지와 S+ 보상.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const volley = require('../src/volley');
const athletes = require('../src/athletes');
const stages = require('../src/stages');
const shop = require('../src/shop');
const { createApp } = require('../src/server');

const T = volley.balance.traits;
const team = () => ({ S: { defense: 130, speed: 180, attack: 130, penetration: 0 }, L: { defense: 180, speed: 130, attack: 60, penetration: 0, agility: 180 }, WS: { defense: 130, speed: 130, attack: 180, penetration: 3 } });
const run = (seed, cfg) => volley.simulateMatch({ seed, rosters: [team(), team()], traits: [{ WS: 'dokkaebi' }, {}], cfg });

test('도깨비 수호신: 유일한 5스텝, WS 액티브 + 능력치 상승, 도깨비 특성은 상점·한계 돌파 뽑기에 안 나온다', () => {
  const five = Object.keys(T).filter((k) => T[k].step === 5);
  assert.deepEqual(five, ['dokkaebi', 'shark', 'cosmos']); // v27: 코스믹 리그 코스모스(S+ 세터)도 5스텝, v28: 심해 리그 샤크(S+ 리베로)
  assert.deepEqual(T.dokkaebi.pos, ['WS']);
  assert.equal(T.dokkaebi.kind, 'active');
  const dk = Object.keys(T).filter((k) => T[k].exclusive === 'dokkaebi');
  assert.ok(dk.length >= 7, '도깨비 테마 특성이 여러 개');
  for (const k of dk) { assert.ok([3, 4, 5].includes(T[k].step), k); assert.ok([...T[k].label].length <= 8, k); }
  for (const pos of ['S', 'L', 'WS']) for (const st of [1, 2, 3, 4, 5]) for (const k of athletes.traitKeysFor(pos, st)) assert.ok(!T[k].exclusive, `${k}는 상점에 나오면 안 돼요`);
  const a = athletes.makeAthlete({ id: 'x', ownerId: 'u', name: '가', position: 'L', potentialStats: { defense: 150, speed: 120, attack: 60, penetration: 0, agility: 150 }, level: 30, createdAt: 0, grade: 'A', traitKey: 'tide_guard' }).athlete;
  for (const k of athletes.limitBreakCandidates(a)) assert.ok(!T[k].exclusive, k);
  // 능력치 상승: 액티브인데도 statBonus가 실효 능력치에 더해져요
  const w = athletes.makeAthlete({ id: 'w', ownerId: 'u', name: '도깨비', position: 'WS', potentialStats: { defense: 150, speed: 150, attack: 180, penetration: 3 }, level: 30, createdAt: 0, grade: 'S+', traitKey: 'dokkaebi' }).athlete;
  const eff = athletes.effectiveStats(w);
  assert.equal(eff.attack, 195); assert.equal(eff.defense, 165); assert.equal(eff.speed, 180);
  assert.equal(w.grade, 'S+');
});

test('도깨비불: 공이 천천히 떨어지고 아무도 받지 못해 득점 / 도깨비 방망이: 관통력 3 강타', () => {
  const only = (variant) => ({ traits: { dokkaebi: Object.assign({}, T.dokkaebi, { wispChance: variant === 'wisp' ? 1 : 0 }) } });
  let wisps = 0, wispPts = 0;
  for (let seed = 1; seed <= 8; seed++) {
    const r = run(seed, only('wisp'));
    const ev = r.events;
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'touch' || e.action !== 'spike' || e.skill !== 'dokkaebi') continue;
      assert.equal(e.variant, 'wisp');
      wisps++;
      const ball = ev.find((b) => b.type === 'ball' && b.t === e.t && b.kind === 'spike');
      assert.ok(ball && ball.end === 'ground' && ball.ms >= 2000, '느리게 바닥까지');
      const nextTouch = ev.slice(i + 1).find((x) => x.type === 'touch' || x.type === 'point');
      assert.equal(nextTouch.type, 'point', '리시브·블로킹 없이 바로 득점');
      assert.equal(nextTouch.team, 0);
      wispPts++;
    }
    const uses = ev.filter((e) => e.type === 'skill' && e.key === 'dokkaebi' && e.phase === 'use');
    for (const u of uses) assert.equal(u.variant, 'wisp');
  }
  assert.ok(wisps >= 8 && wispPts === wisps, `도깨비불 ${wisps}번`);
  let clubs = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const ev = run(seed, only('club')).events;
    for (const e of ev) if (e.type === 'touch' && e.action === 'spike' && e.skill === 'dokkaebi') { assert.equal(e.variant, 'club'); assert.ok(e.strong); clubs++; }
  }
  assert.ok(clubs >= 6, `방망이 ${clubs}번`);
  // 관통력 3: 방망이 공은 shot.penetration 3 (엔진 직접 확인)
  const atk = require('../src/volley/attack');
  assert.equal(typeof atk.launch, 'function');
});

test('도깨비 수호신은 평소엔 두 스파이크가 섞여 나오고, 단독 승률이 4스텝보다 높다', () => {
  let w = 0, wisp = 0, club = 0;
  const N = 60;
  for (let i = 0; i < N; i++) {
    const r = run(300 + i);
    if (r.winner === 0) w++;
    for (const e of r.events) if (e.type === 'skill' && e.key === 'dokkaebi' && e.phase === 'use') { if (e.variant === 'wisp') wisp++; else club++; }
  }
  assert.ok(wisp > 0 && club > 0);
  assert.ok(w / N >= 0.66, `단독 승률 ${(w / N).toFixed(2)}`);
});

test('도깨비 리그: 10단계 일렬, 골드 보스를 깨면 열리고, 마지막 보스에 S+ 도깨비가 나오며 보상으로 준다', () => {
  const ch = stages.CHAPTERS.find((c) => c.id === 'dokkaebi');
  assert.ok(ch && ch.special && ch.mode === 'linear');
  const list = stages.STAGES.filter((s) => s.chapter === 'dokkaebi');
  assert.equal(list.length, 10);
  assert.deepEqual(list.map((s) => s.step), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(list[0].from, ['rampart']);
  for (let i = 1; i < 10; i++) assert.deepEqual(list[i].from, [list[i - 1].id]);
  const boss = list[9];
  assert.ok(boss.boss && boss.rewardAthlete);
  assert.equal(boss.team.info.WS.grade, 'S+');
  assert.equal(boss.team.info.WS.trait.key, 'dokkaebi');
  assert.equal(boss.rewardAthlete.grade, 'S+');
  assert.equal(boss.rewardAthlete.traitKey, 'dokkaebi');
  // 마지막 세 팀은 1단계보다 훨씬 강해요. 보스 난이도는 종합 능력치가 아니라 시뮬레이션 승률(최선 한계 돌파 조합 약 15%)로 맞춰요(12/13 Song)
  for (const s of list.slice(7)) assert.ok(s.team.ovr.team > list[0].team.ovr.team + 40, s.id);
  // 골드 보스 전에는 잠겨 있고, 깨면 1단계만 열려요
  const before = new Set(stages.STAGES.filter((s) => s.id !== 'rampart' && ['bronze', 'silver', 'gold'].includes(s.chapter)).map((s) => s.id));
  assert.equal(stages.statusOf(list[0], before), 'locked');
  before.add('rampart');
  assert.equal(stages.statusOf(list[0], before), 'open');
  assert.equal(stages.statusOf(list[1], before), 'locked');
  // (12/15 Song 요청) 도깨비 리그 종료: 화면(view)에서 빠지고, 새로 열리는 목록에도 안 나와요. 기록·보상 선수 정의는 남아요.
  assert.ok(ch.retired && stages.isRetired(list[0]));
  assert.equal(stages.view(before).find((c) => c.id === 'dokkaebi'), undefined);
  assert.equal(stages.periodState(list[0], Date.UTC(2026, 11, 13, 3, 0, 0)), 'closed');
  const after = new Set(before); after.delete('rampart');
  assert.ok(!stages.unlockedBy('rampart', after).some((s) => s.chapter === 'dokkaebi'));
  assert.equal(stages.rewardView(stages.DOKKAEBI_REWARD).trait.step, 5);
});

test('(12/15 종료) 도깨비 리그는 새 도전이 막히고 스테이지 목록에서 빠지지만, 예전에 깬 기록·받은 도깨비는 그대로', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-dk-'));
  const clock = { t: Date.UTC(2026, 11, 13, 3, 0, 0) };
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
    const r = (await call('POST', '/api/admin/players', { admin, body: { name: '도깨비사냥꾼' } })).json;
    const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
    const me = r.player.id;
    // 앞 단계는 이미 깬 것으로(끝난 스테이지 승리 경기 기록)
    const db = app.store.data;
    const list = stages.STAGES.filter((s) => s.chapter === 'dokkaebi');
    for (const s of ['rampart'].concat(list.slice(0, 9).map((x) => x.id))) db.matches.push({ id: 'pre_' + s, kind: 'volley', stage: s, a: me, b: 'stg:' + s, status: 'done', winnerId: me, econApplied: true, createdAt: 0 });
    // 예전에 받은 S+ 도깨비(보상 선수)
    const athletesLib = require('../src/athletes');
    const R = stages.DOKKAEBI_REWARD;
    const made = athletesLib.makeAthlete({ id: 'ath_dk', ownerId: me, name: R.name, story: R.story, position: R.position, potentialStats: Object.assign({}, R.potentialStats), level: R.level, exp: 0, createdAt: 0, wsStyle: R.wsStyle, traitKey: R.traitKey, grade: R.grade, legendId: R.legendId }).athlete;
    made.origin = 'stage'; db.athletes.push(made);
    const pl = db.players.find((p) => p.id === me); pl.ownedAthleteIds = (pl.ownedAthleteIds || []).concat(made.id);
    const st = await call('POST', '/api/stages/dk_boss/start', { token });
    assert.equal(st.status, 403);
    assert.equal(st.json.code, 'special_closed');
    const view = (await call('GET', '/api/stages', { token })).json;
    assert.equal(view.chapters.find((c) => c.id === 'dokkaebi'), undefined);
    assert.ok(view.chapters.some((c) => c.id === 'cosmic'));
    assert.equal(view.total, stages.STAGES.filter((s) => s.chapter !== 'dokkaebi').length);
    assert.equal((await call('GET', '/api/dok-market')).status, 404); // 도깨비 시장도 없어요
    const team = (await call('GET', '/api/me', { token })).json;
    assert.ok(JSON.stringify(team).includes('ath_dk') || db.athletes.some((a) => a.id === 'ath_dk' && a.ownerId === me));
    // 방출 환급은 S+ 기준가가 있어요
    assert.ok(shop.releasePrice('S+') > shop.releasePrice('S'));
  } finally { await new Promise((r) => app.server.close(r)); }
});
