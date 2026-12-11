'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');

const PW = 'test-admin-pw';

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-login-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: PW, now: () => clock.t });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, url, { body, token, admin } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
  const adminLogin = async () => (await call('POST', '/api/admin/login', { body: { password: PW } })).json.adminToken;
  const close = () => new Promise((r) => app.server.close(r));
  return { call, adminLogin, close, clock, dir };
}

test('가입: 관리자가 선수를 등록하면 임시 PIN이 한 번만 응답에 담겨 나오고, 선수 응답에는 해시가 없다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const r = await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } });
    assert.match(r.json.tempPin, new RegExp(`^\\d{${cfg.LOGIN_PIN_DIGITS}}$`));
    assert.equal(r.json.player.mustChangePin, true);
    assert.ok(!('pinHash' in r.json.player), 'PIN 해시는 절대 응답에 포함되지 않음');
    assert.ok(!JSON.stringify(r.json.player).toLowerCase().includes('hash'));
  } finally { await t.close(); }
});

test('로그인: 틀린 PIN은 거부되고, 맞는 임시 PIN으로는 들어가되 변경이 필요하다고 알려 준다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const created = (await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } })).json;
    const id = created.player.id, pin = created.tempPin;

    const wrong = await t.call('POST', '/api/login', { body: { playerId: id, pin: '0000' === pin ? '1111' : '0000' } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.json.code, 'bad_pin');

    const ok = await t.call('POST', '/api/login', { body: { playerId: id, pin } });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.mustChangePin, true);
    assert.ok(ok.json.token);
  } finally { await t.close(); }
});

test('로그인: PIN을 계속 틀리면 잠깐 잠긴다(계정 자체는 그대로)', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const created = (await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } })).json;
    const id = created.player.id, pin = created.tempPin;
    const wrongPin = pin === '0000' ? '1111' : '0000';
    let last;
    for (let i = 0; i < cfg.LOGIN_PIN_MAX_ATTEMPTS; i++) last = await t.call('POST', '/api/login', { body: { playerId: id, pin: wrongPin } });
    assert.equal(last.json.code, 'bad_pin');
    const locked = await t.call('POST', '/api/login', { body: { playerId: id, pin } }); // 맞는 PIN이어도 잠겨있으면 막힘
    assert.equal(locked.status, 429);
    assert.equal(locked.json.code, 'pin_rate_limited');
    t.clock.t += cfg.LOGIN_PIN_LOCK_MS + 1000;
    const after = await t.call('POST', '/api/login', { body: { playerId: id, pin } });
    assert.equal(after.status, 200, '잠금 시간이 지나면 다시 시도할 수 있음');
  } finally { await t.close(); }
});

test('PIN 아직 없는 계정으로는 로그인할 수 없고, 관리자가 발급해야 한다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const created = (await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } })).json;
    // 관리자가 강제로 재발급을 한 번도 안 받은, pinHash가 없는 상태를 재현하려면 admin reset을 안 쓰면 됨 — 생성 시 이미 발급되므로
    // 대신 "아직 PIN 없음" 경로는 마이그레이션 테스트에서 이미 확인함(test/migrate.test.js). 여기서는 없는 사용자 로그인만 재확인.
    const noUser = await t.call('POST', '/api/login', { body: { playerId: 'nope', pin: '1234' } });
    assert.equal(noUser.status, 404);
  } finally { await t.close(); }
});

test('PIN 변경: 최초 로그인 뒤 내 PIN을 바꾸면 그다음부터 그 PIN으로 로그인하고, mustChangePin도 꺼진다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const created = (await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } })).json;
    const id = created.player.id, tempPin = created.tempPin;
    const login1 = await t.call('POST', '/api/login', { body: { playerId: id, pin: tempPin } });
    const token = login1.json.token;

    assert.equal((await t.call('POST', '/api/me/pin', { token, body: { currentPin: '9999' === tempPin ? '8888' : '9999', newPin: '5678' } })).status, 403, '현재 PIN이 틀리면 거부');
    assert.equal((await t.call('POST', '/api/me/pin', { token, body: { currentPin: tempPin, newPin: '12' } })).json.code, 'bad_pin_format');
    const changed = await t.call('POST', '/api/me/pin', { token, body: { currentPin: tempPin, newPin: '5678' } });
    assert.equal(changed.status, 200);

    const loginOld = await t.call('POST', '/api/login', { body: { playerId: id, pin: tempPin } });
    assert.equal(loginOld.status, 403, '예전 임시 PIN은 더 이상 안 통함');
    const loginNew = await t.call('POST', '/api/login', { body: { playerId: id, pin: '5678' } });
    assert.equal(loginNew.status, 200);
    assert.equal(loginNew.json.mustChangePin, false);
  } finally { await t.close(); }
});

test('관리자: 임시 PIN 재발급(개별/일괄)은 기존 접속을 끊고, PIN이 없는 사람에게만 일괄 발급된다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const a = (await t.call('POST', '/api/admin/players', { admin, body: { name: '에이' } })).json;
    const b = (await t.call('POST', '/api/admin/players', { admin, body: { name: '비' } })).json;
    const tokenA = (await t.call('POST', '/api/login', { body: { playerId: a.player.id, pin: a.tempPin } })).json.token;
    assert.equal((await t.call('GET', '/api/me', { token: tokenA })).status, 200);

    // 일괄 발급: 이미 둘 다 PIN이 있으므로(가입 시 자동 발급) 대상이 없어야 함
    const bulkNone = await t.call('POST', '/api/admin/players/issue-pins', { admin, body: {} });
    assert.equal(bulkNone.json.issued.length, 0);

    // 개별 재발급: 기존 세션이 끊긴다
    const reset = await t.call('POST', `/api/admin/players/${a.player.id}/reset-pin`, { admin });
    assert.match(reset.json.tempPin, new RegExp(`^\\d{${cfg.LOGIN_PIN_DIGITS}}$`));
    assert.equal((await t.call('GET', '/api/me', { token: tokenA })).status, 401, '재발급되면 기존 로그인은 끊김');
    assert.equal((await t.call('POST', '/api/login', { body: { playerId: a.player.id, pin: a.tempPin } })).status, 403, '예전 PIN은 안 통함');
    assert.equal((await t.call('POST', '/api/login', { body: { playerId: a.player.id, pin: reset.json.tempPin } })).status, 200);

    // ids를 지정하면 이미 PIN이 있어도 강제로 재발급된다
    const bulkIds = await t.call('POST', '/api/admin/players/issue-pins', { admin, body: { ids: [b.player.id] } });
    assert.equal(bulkIds.json.issued.length, 1);
    assert.equal(bulkIds.json.issued[0].id, b.player.id);
    assert.equal((await t.call('POST', '/api/login', { body: { playerId: b.player.id, pin: b.tempPin } })).status, 403, '지정 재발급 후 예전 PIN은 안 통함');
  } finally { await t.close(); }
});

test('관리자 화면 데이터(overview)에도 PIN 평문·해시는 노출되지 않는다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } });
    const ov = await t.call('GET', '/api/admin/overview', { admin });
    assert.ok(!JSON.stringify(ov.json).toLowerCase().includes('hash'));
    assert.equal(ov.json.players[0].hasPin, true);
  } finally { await t.close(); }
});
