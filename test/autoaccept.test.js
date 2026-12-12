'use strict';
// 자동 수락(테스트 상대) 계정: 경기 신청 시 PIN 입장 없이 바로 시작 가능.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');

async function boot(extra = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-summary-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp(Object.assign({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', now: () => clock.t, pvpOneAtATime: false }, extra));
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
    return { id: r.player.id, token, lineup: r.player.lineup };
  };
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, admin, addUser, close };
}

test('자동 수락 상대: 신청하면 PIN 입력 없이 바로 입장되고, 신청자가 곧바로 경기를 시작할 수 있다', async () => {
  const t = await boot();
  try {
    const A = await t.addUser('에이'), Bot = await t.addUser('테스트봇'), C = await t.addUser('씨');
    const on = await t.call('PATCH', `/api/admin/players/${Bot.id}`, { admin: t.admin, body: { autoAccept: true } });
    assert.equal(on.status, 200);
    const st = (await t.call('GET', '/api/state')).json;
    assert.equal(st.players.find((p) => p.id === Bot.id).autoAccept, true);
    assert.equal(st.players.find((p) => p.id === C.id).autoAccept, undefined);

    const m = (await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: Bot.id } })).json.match;
    assert.equal(m.status, 'playing');
    const started = await t.call('POST', `/api/matches/${m.id}/start`, { token: A.token });
    assert.equal(started.status, 200);

    // 일반 상대는 예전처럼 PIN 입장을 기다린다
    const m2 = (await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: C.id } })).json.match;
    assert.equal(m2.status, 'waiting');
    assert.equal((await t.call('POST', `/api/matches/${m2.id}/start`, { token: A.token })).status, 409);

    // 끄면 다시 PIN 입장이 필요하다
    await t.call('PATCH', `/api/admin/players/${Bot.id}`, { admin: t.admin, body: { autoAccept: false } });
    const D = await t.addUser('디');
    const m3 = (await t.call('POST', '/api/matches', { token: D.token, body: { opponentId: Bot.id } })).json.match;
    assert.equal(m3.status, 'waiting');
  } finally { await t.close(); }
});

test('PIN 없는 경기 모드(noMatchPin): 누구에게 신청하든 바로 입장되고 곧바로 시작할 수 있다', async () => {
  const t = await boot({ noMatchPin: true });
  try {
    const A = await t.addUser('에이'), B = await t.addUser('비');
    assert.equal((await t.call('GET', '/api/state')).json.rules.matchPin, false);
    const m = (await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: B.id } })).json.match;
    assert.equal(m.status, 'playing');
    assert.equal((await t.call('POST', `/api/matches/${m.id}/start`, { token: A.token })).status, 200);
  } finally { await t.close(); }
});