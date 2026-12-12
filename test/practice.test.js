'use strict';
// 연습 경기(혼자 하기): 고정 임시 팀과 바로 경기. ELO·재화 없음, 경험치 + 절반 노력만.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const practice = require('../src/practice');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-practice-'));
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
    return { id: r.player.id, token };
  };
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, admin, addUser, close };
}

test('연습 팀 5개는 고정이고 등급·레벨·특성 단계가 설계대로다', () => {
  assert.deepEqual(practice.TEAMS.map((t) => t.id), ['rookie', 'amateur', 'semipro', 'pro', 'legend']);
  assert.deepEqual(practice.TEAMS.map((t) => t.grade), ['C', 'C', 'B', 'A', 'S']);
  assert.equal(practice.getTeam('rookie').level, 5);
  const ovr = practice.TEAMS.map((t) => t.ovr.team);
  for (let i = 1; i < ovr.length; i++) assert.ok(ovr[i] > ovr[i - 1], `종합 능력치는 점점 높아야 해요: ${ovr}`);
  const steps = (id) => Object.values(practice.getTeam(id).info).map((x) => (x.trait ? x.trait.step : 0));
  assert.ok(steps('pro').every((s) => s >= 2));
  assert.ok(steps('legend').every((s) => s === 4));
});

test('연습 경기: 만들면 바로 시작되고, 끝나면 ELO·재화 변화 없이 경험치와 절반 노력만 받는다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    const B = await t.addUser('비');
    const list = (await t.call('GET', '/api/practice', { token: A.token })).json;
    assert.equal(list.teams.length, 5);
    assert.equal(list.effort.win, cfg.EFFORT.practiceWin);

    const before = (await t.call('GET', '/api/me', { token: A.token })).json;
    const lvBefore = before.athletes.map((a) => [a.level, a.exp]);
    const res = await t.call('POST', '/api/practice', { token: A.token, body: { teamId: 'rookie' } });
    assert.equal(res.status, 200);
    const m = res.json.match;
    assert.equal(m.status, 'playing');
    assert.equal(m.practice, 'rookie');
    assert.equal(m.otherName, practice.getTeam('rookie').name);
    assert.ok(m.sim && m.sim.endsAt > m.sim.startAt);

    // 중계(리플레이)와 진행 중 상태
    const rp = (await t.call('GET', `/api/matches/${m.id}/replay`)).json;
    assert.equal(rp.match.bName, practice.getTeam('rookie').name);
    assert.equal(rp.athletes[1].S.name, '연습생 새싹');
    assert.equal((await t.call('GET', `/api/matches/${m.id}/summary`, { token: A.token })).json.finished, false);

    // 시간이 지나 끝난다
    t.clock.t = m.sim.endsAt + 1000;
    await t.call('GET', '/api/state');
    const sum = (await t.call('GET', `/api/matches/${m.id}/summary`, { token: A.token })).json;
    assert.equal(sum.finished, true);
    assert.equal(sum.practice, 'rookie');
    assert.equal(sum.elo, null);
    assert.equal(sum.reward, 0);
    assert.equal(sum.effort, sum.won ? cfg.EFFORT.practiceWin : cfg.EFFORT.practiceLoss);
    assert.equal(sum.opponentName, practice.getTeam('rookie').name);
    assert.equal(sum.players.length, 3);
    assert.ok(sum.players.every((p) => p.exp >= cfg.GROWTH.matchBaseExp));

    const after = (await t.call('GET', '/api/me', { token: A.token })).json;
    assert.equal(after.me.currency, before.me.currency, '재화 변화 없음');
    assert.equal(after.me.effort, before.me.effort + sum.effort);
    assert.equal(after.me.rating, cfg.START_RATING);
    assert.equal(after.me.w + after.me.l, 0);
    assert.equal(after.lastResult, null);
    assert.notDeepEqual(after.athletes.map((a) => [a.level, a.exp]), lvBefore, '경험치를 받았다');

    // 순위·최근 경기·프로필·관리자 기록에는 없다
    const st = (await t.call('GET', '/api/state')).json;
    assert.equal(st.recent.length, 0);
    assert.ok(st.ranking.every((r) => r.games === 0 && r.rating === cfg.START_RATING));
    assert.equal(st.players.length, 2);
    assert.equal(st.champion, null);
    const prof = (await t.call('GET', `/api/players/${A.id}`)).json;
    assert.equal(prof.games, 0);
    assert.equal(prof.h2h.length, 0);
    const ov = (await t.call('GET', '/api/admin/overview', { admin: t.admin })).json;
    assert.equal(ov.done.length, 0);
    assert.equal(ov.practice.length, 1);
    assert.ok(B.id);

    // 관리자 무효 처리: 노력과 경험치를 되돌린다
    const v = await t.call('POST', `/api/admin/matches/${m.id}/void`, { admin: t.admin });
    assert.equal(v.status, 200);
    const reset = (await t.call('GET', '/api/me', { token: A.token })).json;
    assert.equal(reset.me.effort, before.me.effort);
    assert.deepEqual(reset.athletes.map((a) => [a.level, a.exp]), lvBefore);
  } finally { await t.close(); }
});

test('연습 경기: 잘못된 팀은 404, 동시 경기 수 제한을 같이 쓰고, 일반 경기 신청 대상이 될 수 없다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이');
    assert.equal((await t.call('POST', '/api/practice', { token: A.token, body: { teamId: 'nope' } })).status, 404);
    assert.equal((await t.call('POST', '/api/practice', { body: { teamId: 'rookie' } })).status, 401);
    assert.equal((await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: 'bot:rookie' } })).status, 404);
    for (let i = 0; i < cfg.MAX_OPEN_MATCHES; i++) {
      assert.equal((await t.call('POST', '/api/practice', { token: A.token, body: { teamId: practice.TEAMS[i % 5].id } })).status, 200);
    }
    const over = await t.call('POST', '/api/practice', { token: A.token, body: { teamId: 'legend' } });
    assert.equal(over.status, 409);
    assert.equal(over.json.code, 'too_many');
  } finally { await t.close(); }
});
