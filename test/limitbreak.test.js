'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const volley = require('../src/volley');
const athletesLib = require('../src/athletes');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-lb-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', allowVirtualPvp: true, now: () => clock.t });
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
    return { id: r.player.id, token, lineup: r.player.lineup, player: r.player };
  };
  const close = () => new Promise((r) => app.server.close(r));
  const raw = (id) => app.store.data.athletes.find((a) => a.id === id);
  const user = (id) => app.store.data.players.find((p) => p.id === id);
  return { app, clock, call, admin, addUser, close, raw, user };
}

async function playMatch(t, A, B, opts = {}) {
  const created = (await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: B.id } })).json.match;
  await t.call('POST', `/api/matches/${created.id}/join`, { token: B.token, body: { pin: created.pin } });
  const m = (await t.call('POST', `/api/matches/${created.id}/start`, { token: A.token })).json.match;
  t.clock.t = m.sim.endsAt + 1;
  await t.call('GET', '/api/state'); // sweep
  return t.app.store.data.matches.find((x) => x.id === m.id);
}

/* ---- 순수 함수 ---- */
test('usageFromEvents: 이벤트에서 성공 동작만 센다(스파이크 득점, 토스, 리시브 성공/실패, 슬라이딩 디그)', () => {
  const ev = [
    { type: 'rally_start' },
    { type: 'touch', p: '1L', action: 'receive' },          // 성공(다음이 토스)
    { type: 'touch', p: '1S', action: 'set' },
    { type: 'touch', p: '1WS', action: 'spike' },
    { type: 'point', team: 1, reason: 'kill' },              // 스파이크 성공
    { type: 'rally_start' },
    { type: 'touch', p: '0WS', action: 'spike' },
    { type: 'touch', p: '1L', action: 'receive', slide: true },
    { type: 'point', team: 0, reason: 'reception_fail' },    // 리시브 실패, 스파이크 성공
    { type: 'rally_start' },
    { type: 'touch', p: '0WS', action: 'spike' },
    { type: 'touch', p: '1S', action: 'block' },
    { type: 'point', team: 1, reason: 'block' },             // 블록 당함 = 실패
    { type: 'rally_start' },
    { type: 'touch', p: '0L', action: 'receive' },
    { type: 'touch', p: '0L', action: 'receive', slide: true, save: true }, // 앞 리시브는 실패, 구제 디그는 성공
    { type: 'touch', p: '0S', action: 'set' },
  ];
  const u = athletesLib.usageFromEvents(ev);
  assert.deepEqual(u['1WS'], { spikes: 1, sets: 0, digs: 0, receives: 0 });
  assert.equal(u['0WS'].spikes, 1);
  assert.deepEqual(u['1S'], { spikes: 0, sets: 1, digs: 0, receives: 0 });
  assert.equal(u['1L'].receives, 1);
  assert.equal(u['1L'].digs, 0);
  assert.equal(u['0L'].receives, 0);
  assert.equal(u['0L'].digs, 1);
});

test('limitBreakCandidates: 액티브·4스텝·주 특성 계열·이미 가진 특성은 제외, 포지션에 맞는 패시브/능력치만', () => {
  const T = volley.balance.traits;
  for (const pos of athletesLib.POSITIONS) {
    for (const main of [null, ...athletesLib.traitKeysFor(pos)]) {
      const a = { id: 'x', position: pos, traitKey: main, extraTraitKey: null };
      const list = athletesLib.limitBreakCandidates(a);
      assert.ok(list.length > 0);
      for (const k of list) {
        assert.ok(T[k].pos.includes(pos));
        assert.ok(T[k].kind === 'stat' || T[k].kind === 'passive', `${k} 액티브 제외`);
        assert.ok(T[k].step >= 1 && T[k].step <= 3);
        assert.notEqual(k, main);
        if (main) assert.notEqual(T[k].family, T[main].family, `${k}는 주 특성 ${main}과 같은 계열`);
      }
      if (list.length) {
        const withExtra = athletesLib.limitBreakCandidates(Object.assign({}, a, { extraTraitKey: list[0] }));
        assert.ok(!withExtra.includes(list[0]), '이미 가진 추가 특성은 제외');
      }
    }
  }
});

test('effectiveStats: 추가 능력치 특성 보너스가 주 특성과 합산되고 200을 넘지 않는다', () => {
  const base = { id: 'e', position: 'WS', level: 30, potentialStats: { defense: 100, speed: 100, attack: 195, penetration: 2 }, traitKey: 's1_power' };
  const eff0 = athletesLib.effectiveStats(base);
  assert.equal(eff0.attack, 200); // 195+10 → 상한
  const b2 = Object.assign({}, base, { traitKey: 's1_dash', potentialStats: { defense: 100, speed: 100, attack: 100, penetration: 2 }, extraTraitKey: 's1_power' });
  const e = athletesLib.effectiveStats(b2);
  assert.equal(e.speed, 140);
  assert.equal(e.attack, 110);
  assert.deepEqual(athletesLib.statBonusOf(b2), { speed: 40, attack: 10 });
  assert.equal(athletesLib.extraTraitOf(b2).key, 's1_power');
  assert.equal(athletesLib.extraTraitOf(base), null);
});

test('traitsFromLineup: 추가 특성이 없으면 예전처럼 문자열(엔진이 지원할 때만 {main, extra})', () => {
  const a = { id: 'w', position: 'WS', traitKey: 's1_power' };
  const L = { id: 'l', position: 'L', traitKey: 's1_guard' };
  const S = { id: 's', position: 'S', traitKey: 's1_dash' };
  assert.deepEqual(athletesLib.traitsFromLineup({ S, L, WS: a }), { S: 's1_dash', L: 's1_guard', WS: 's1_power' });
});

test('traitsFromLineup: 추가 특성이 있으면 { main, extra } 로 넘긴다', { skip: volley.supportsExtraTrait ? false : 'engine extra trait pending' }, () => {
  const a = { id: 'w', position: 'WS', traitKey: 's1_power', extraTraitKey: 'blaster' };
  const t = athletesLib.traitsFromLineup({ WS: a });
  assert.deepEqual(t.WS, { main: 's1_power', extra: 'blaster' });
});

/* ---- 서버 통합 ---- */
test('사용 기록: 경기가 끝나면 출전 3명의 성공 동작이 쌓이고, 기록 외 선수는 그대로, 관리자 무효 처리하면 정확히 되돌아간다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이'), B = await t.addUser('비');
    const m = await playMatch(t, A, B);
    assert.ok(m.usageLog);
    for (const [side, U] of [['a', A], ['b', B]]) {
      for (const pos of athletesLib.POSITIONS) {
        const a = t.raw(U.lineup[pos]);
        assert.deepEqual(a.usage, m.sim.usage[side][pos]);
      }
      assert.ok(t.raw(U.lineup.S).usage.sets > 0, '세터는 토스를 올렸다');
      assert.ok(t.raw(U.lineup.L).usage.receives + t.raw(U.lineup.L).usage.digs > 0, '리베로는 받았다');
    }
    const view = (await t.call('GET', '/api/me', { token: A.token })).json.athletes;
    const s = view.find((x) => x.position === 'S');
    assert.equal(s.limitBreak.metric, 'sets');
    assert.equal(s.limitBreak.count, t.raw(s.id).usage.sets);
    assert.equal(s.limitBreak.need, cfg.LIMIT_BREAK.need.S);
    assert.equal(s.limitBreak.ready, false);
    const l = view.find((x) => x.position === 'L');
    assert.equal(l.limitBreak.count, t.raw(l.id).usage.digs + t.raw(l.id).usage.receives);
    // 요약에 usageGain
    const sum = (await t.call('GET', `/api/matches/${m.id}/summary`, { token: A.token })).json;
    for (const p of sum.players) assert.deepEqual(p.usageGain, m.sim.usage.a[p.pos]);
    // 무효 처리 → 기록이 0으로
    const v = await t.call('POST', `/api/admin/matches/${m.id}/void`, { admin: t.admin });
    assert.equal(v.status, 200);
    for (const U of [A, B]) for (const pos of athletesLib.POSITIONS) assert.deepEqual(t.raw(U.lineup[pos]).usage, { spikes: 0, sets: 0, digs: 0, receives: 0 });
    assert.equal(t.app.store.data.matches.find((x) => x.id === m.id).usageLog, null);
  } finally { await t.close(); }
});

test('연습 경기도 사용 기록이 쌓인다(가상 상대 쪽은 선수가 없어 건너뜀)', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const teams = (await t.call('GET', '/api/practice', { token: A.token })).json.teams;
    const r = await t.call('POST', '/api/practice', { token: A.token, body: { teamId: teams[0].id } });
    assert.equal(r.status, 200);
    t.clock.t = r.json.match.sim.endsAt + 1;
    await t.call('GET', '/api/state');
    assert.ok(t.raw(A.lineup.S).usage.sets > 0);
  } finally { await t.close(); }
});

function setUsage(t, athleteId, n, grade = 'A') {
  const a = t.raw(athleteId);
  if (grade) a.grade = grade; // 한계 돌파는 A급 이상만

  a.usage = { spikes: 0, sets: 0, digs: 0, receives: 0 };
  const f = { WS: 'spikes', S: 'sets', L: 'receives' }[a.position];
  a.usage[f] = n;
}

test('ready/need와 한계 돌파: 기준 미달 not_ready, 도달 시 ready, 한 번만 가능(already_done), 남의 선수는 404', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이'), B = await t.addUser('비');
    const ws = A.lineup.WS;
    const url = `/api/me/athletes/${ws}/limit-break`;
    t.raw(ws).grade = 'A';
    let r = await t.call('POST', url, { token: A.token });
    assert.equal(r.status, 409); assert.equal(r.json.code, 'not_ready');
    setUsage(t, ws, cfg.LIMIT_BREAK.need.WS - 1);
    assert.equal((await t.call('POST', url, { token: A.token })).json.code, 'not_ready');
    setUsage(t, ws, cfg.LIMIT_BREAK.need.WS);
    const view = (await t.call('GET', '/api/me/athletes', { token: A.token })).json.athletes.find((x) => x.id === ws);
    assert.equal(view.limitBreak.ready, true);
    assert.equal((await t.call('POST', url, { token: B.token })).status, 404);
    r = await t.call('POST', url, { token: A.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.athlete.limitBreak.done, true);
    assert.equal(r.json.athlete.limitBreak.ready, false);
    assert.equal(r.json.athlete.limitBreak.extra, null);
    assert.equal(r.json.athlete.limitBreak.drawCost, cfg.LIMIT_BREAK.draw.first);
    r = await t.call('POST', url, { token: A.token });
    assert.equal(r.status, 409); assert.equal(r.json.code, 'already_done');
  } finally { await t.close(); }
});

test('등급 제한: A·S는 가능, B 이하는 eligible=false·ready=false·409 grade_too_low, 기록은 계속 쌓이고, 이미 돌파한 낮은 등급은 유지', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const ws = A.lineup.WS;
    const url = `/api/me/athletes/${ws}/limit-break`;
    const view = async () => (await t.call('GET', '/api/me/athletes', { token: A.token })).json.athletes.find((x) => x.id === ws).limitBreak;
    for (const g of ['D', 'C', 'B']) {
      setUsage(t, ws, 9999, g);
      const v = await view();
      assert.equal(v.eligible, false); assert.equal(v.ready, false); assert.equal(v.count, 9999);
      assert.ok(v.reason);
      const r = await t.call('POST', url, { token: A.token });
      assert.equal(r.status, 409); assert.equal(r.json.code, 'grade_too_low');
      assert.equal(t.raw(ws).limitBreak, undefined);
    }
    setUsage(t, ws, cfg.LIMIT_BREAK.need.WS - 1, 'S');
    assert.equal((await view()).eligible, true);
    assert.equal((await t.call('POST', url, { token: A.token })).json.code, 'not_ready');
    for (const g of ['A', 'S']) {
      setUsage(t, ws, 9999, g);
      t.raw(ws).limitBreak = undefined;
      assert.equal((await view()).ready, true);
      assert.equal((await t.call('POST', url, { token: A.token })).status, 200);
    }
    // 이미 돌파한 선수는 등급이 낮아도 상태 유지, 뽑기 가능
    t.raw(ws).grade = 'C'; t.user(A.id).effort = 1000;
    const v = await view();
    assert.equal(v.done, true); assert.equal(v.ready, false);
    assert.equal((await t.call('POST', `${url}/draw`, { token: A.token })).status, 200);
  } finally { await t.close(); }
});

test('뽑기: 돌파 전 not_broken, 노력 부족, 첫 뽑기는 즉시 적용·노력 차감·거래 기록, 후보 조건 충족', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const ws = A.lineup.WS;
    const d = `/api/me/athletes/${ws}/limit-break/draw`;
    t.raw(ws).grade = 'A';
    assert.equal((await t.call('POST', d, { token: A.token })).json.code, 'not_broken');
    setUsage(t, ws, 9999);
    await t.call('POST', `/api/me/athletes/${ws}/limit-break`, { token: A.token });
    assert.equal((await t.call('POST', d, { token: A.token })).json.code, 'insufficient_effort');
    t.user(A.id).effort = 1000;
    const r = await t.call('POST', d, { token: A.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.applied, true);
    assert.equal(r.json.effort, 1000 - cfg.LIMIT_BREAK.draw.first);
    assert.equal(r.json.transaction.kind, 'limit_break_draw');
    assert.equal(r.json.transaction.unit, 'effort');
    assert.equal(r.json.transaction.amount, -cfg.LIMIT_BREAK.draw.first);
    assert.equal(r.json.transaction.redraw, undefined);
    const raw = t.raw(ws);
    assert.equal(raw.extraTraitKey, r.json.drew.key);
    assert.equal(raw.extraDraws, 1);
    assert.equal(r.json.athlete.limitBreak.extra.key, r.json.drew.key);
    const tr = volley.balance.traits[r.json.drew.key];
    assert.ok(tr.kind === 'stat' || tr.kind === 'passive');
    assert.ok(tr.step <= 3);
    assert.notEqual(tr.family, volley.balance.traits[raw.traitKey].family);
    assert.equal(r.json.athlete.limitBreak.drawCost, cfg.LIMIT_BREAK.draw.redraw);
    assert.ok(t.app.store.data.transactions.some((x) => x.id === r.json.transaction.id));
  } finally { await t.close(); }
});

test('다시 뽑기: 결과가 pending에 저장되고 고르기 전엔 더 못 뽑음(pending_choice), pick new/old, 잘못된 pick 오류', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const ws = A.lineup.WS;
    setUsage(t, ws, 9999);
    t.user(A.id).effort = 1000;
    await t.call('POST', `/api/me/athletes/${ws}/limit-break`, { token: A.token });
    const d = `/api/me/athletes/${ws}/limit-break/draw`;
    const p = `/api/me/athletes/${ws}/limit-break/pick`;
    assert.equal((await t.call('POST', p, { token: A.token, body: { choice: 'new' } })).status, 409, '뽑기 전에는 고를 게 없음');
    const first = (await t.call('POST', d, { token: A.token })).json;
    const r = await t.call('POST', d, { token: A.token });
    assert.equal(r.status, 200);
    assert.equal(r.json.applied, false);
    assert.equal(r.json.transaction.redraw, true);
    assert.equal(r.json.transaction.amount, -cfg.LIMIT_BREAK.draw.redraw);
    assert.equal(r.json.effort, 1000 - cfg.LIMIT_BREAK.draw.first - cfg.LIMIT_BREAK.draw.redraw);
    assert.notEqual(r.json.drew.key, first.drew.key, '이미 가진 추가 특성은 다시 안 나옴');
    assert.equal(t.raw(ws).extraTraitKey, first.drew.key, '고르기 전에는 적용 안 됨');
    assert.equal(r.json.athlete.limitBreak.pending.key, r.json.drew.key);
    const again = await t.call('POST', d, { token: A.token });
    assert.equal(again.status, 409); assert.equal(again.json.code, 'pending_choice');
    assert.equal((await t.call('POST', p, { token: A.token, body: { choice: 'zzz' } })).status, 400);
    // old 선택 → 그대로
    let k = await t.call('POST', p, { token: A.token, body: { choice: 'old' } });
    assert.equal(k.json.athlete.limitBreak.extra.key, first.drew.key);
    assert.equal(k.json.athlete.limitBreak.pending, null);
    // 또 뽑아서 new 선택
    const r2 = (await t.call('POST', d, { token: A.token })).json;
    k = await t.call('POST', p, { token: A.token, body: { choice: 'new' } });
    assert.equal(k.json.athlete.limitBreak.extra.key, r2.drew.key);
    assert.equal(k.json.athlete.limitBreak.draws, 3);
    // 남의 선수 404
    const B = await t.addUser('비');
    assert.equal((await t.call('POST', d, { token: B.token })).status, 404);
  } finally { await t.close(); }
});

test('뽑기: 후보가 없으면 409 no_candidates(노력은 차감되지 않음)', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const ws = A.lineup.WS;
    setUsage(t, ws, 9999);
    t.user(A.id).effort = 1000;
    await t.call('POST', `/api/me/athletes/${ws}/limit-break`, { token: A.token });
    const T = volley.balance.traits;
    const orig = {};
    // 모든 후보를 막기 위해 WS용 stat/passive 특성의 포지션을 임시로 비웁니다.
    for (const k of Object.keys(T)) if ((T[k].kind === 'stat' || T[k].kind === 'passive') && T[k].pos.includes('WS')) { orig[k] = T[k].pos; T[k].pos = T[k].pos.filter((x) => x !== 'WS'); }
    try {
      const r = await t.call('POST', `/api/me/athletes/${ws}/limit-break/draw`, { token: A.token });
      assert.equal(r.status, 409); assert.equal(r.json.code, 'no_candidates');
      assert.equal(t.user(A.id).effort, 1000);
    } finally { for (const k of Object.keys(orig)) T[k].pos = orig[k]; }
  } finally { await t.close(); }
});

test('추가 능력치 특성은 현재 능력치에 합산되어 athleteView에 나타난다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const ws = A.lineup.WS;
    const a = t.raw(ws);
    a.traitKey = 's1_dash'; a.extraTraitKey = 's1_power';
    const v = (await t.call('GET', '/api/me/athletes', { token: A.token })).json.athletes.find((x) => x.id === ws);
    assert.equal(v.statBonus.speed, 40);
    assert.equal(v.statBonus.attack, 10);
    assert.equal(v.extraTrait.key, 's1_power');
  } finally { await t.close(); }
});

test('관리자 지급 선수는 돌파 안 된 상태, 방출해도 문제없고, 리그 초기화는 기록을 지운다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const a = t.raw(A.lineup.WS);
    a.usage = { spikes: 50, sets: 0, digs: 0, receives: 0 }; a.limitBreak = { at: 1 }; a.extraTraitKey = 's1_power'; a.extraDraws = 2;
    const lg = (await t.call('POST', '/api/admin/legends', { admin: t.admin, body: { name: '전설', position: 'S', potentialStats: { defense: 180, speed: 190, attack: 170, penetration: 3 }, traitKey: 's1_dash' } })).json;
    if (lg.legend) {
      const g = await t.call('POST', `/api/admin/players/${A.id}/athletes`, { admin: t.admin, body: { legendId: lg.legend.id } });
      assert.equal(g.status, 200);
      assert.equal(g.json.athlete.limitBreak.done, false);
      assert.equal(g.json.athlete.limitBreak.extra, null);
    }
    const rs = await t.call('POST', '/api/admin/reset-league', { admin: t.admin, body: { confirm: '초기화' } });
    assert.equal(rs.status, 200);
    const b = t.raw(A.lineup.WS);
    assert.equal(b.usage, undefined); assert.equal(b.limitBreak, undefined); assert.equal(b.extraTraitKey, undefined);
  } finally { await t.close(); }
});
