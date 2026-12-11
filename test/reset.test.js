'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { resetLeague } = require('../src/reset');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const progression = require('../src/progression');
const athletesLib = require('../src/athletes');

const mk = (id, ownerId, pos, createdAt, extra) => Object.assign({
  id, ownerId, name: id, position: pos, level: 30, exp: 99, grade: 'A', traitKey: 'x', createdAt,
  potentialStats: { defense: 100, speed: 100, attack: 100, penetration: 0 },
}, extra);

function fixture() {
  return {
    version: 99,
    players: [
      { id: 'p1', name: '에이', active: true, pinHash: 'h1', autoAccept: true, currency: 5, tactic: 'attack', shop: { n: 3 },
        lineup: { S: 'bS', L: 'L1', WS: 'W1' }, ownedAthleteIds: ['bS', 'L1', 'W1', 'g1'] },
      { id: 'p2', name: '비', active: false, pinHash: 'h2', currency: 9000, lineup: {}, ownedAthleteIds: [] },
    ],
    athletes: [
      mk('S1', 'p1', 'S', 10), mk('L1', 'p1', 'L', 11), mk('W1', 'p1', 'WS', 12),
      mk('bS', 'p1', 'S', 50, { traitSeed: 7 }),            // 산 선수
      mk('g1', 'p1', 'L', 60, { origin: 'admin' }),         // 관리자 지급
      mk('r1', null, 'WS', 5, { releasedFrom: 'p1', releasedAt: 1, origin: 'weird' }), // 방출(기본 W1보다 먼저 만들어짐 → 이게 기본 선수)
      mk('S2', 'p2', 'S', 10), mk('L2', 'p2', 'L', 11), mk('W2', 'p2', 'WS', 12),
      mk('legendBuy', 'p2', 'S', 70, { origin: 'shop' }),
    ],
    matches: [{ id: 'm1' }, { id: 'm2' }],
    transactions: [{ id: 't1' }],
    sessions: { tok: { playerId: 'p1' } },
    legends: [{ id: 'lg1', name: '전설' }],
    market: [
      { id: 'k1', status: 'sold', soldTo: 'p1', soldAt: 5, athleteId: 'bS' },
      { id: 'k2', status: 'on_sale' },
    ],
  };
}

test('resetLeague: 기본 선수만 남기고 되돌린다', () => {
  const db = fixture();
  const { summary } = resetLeague(db, { now: () => 123 });
  assert.equal(summary.removedMatches, 2);
  assert.equal(summary.removedTx, 1);
  assert.deepEqual(db.matches, []);
  assert.deepEqual(db.transactions, []);
  // p1: 방출된 r1(WS)이 가장 먼저 만들어진 기본 WS, 산 선수·관리자 지급 선수는 삭제
  const ids = db.athletes.map((a) => a.id).sort();
  assert.deepEqual(ids, ['L1', 'L2', 'S1', 'S2', 'W2', 'r1'].sort());
  assert.ok(summary.removedAthletes.includes('bS') && summary.removedAthletes.includes('g1') && summary.removedAthletes.includes('legendBuy') && summary.removedAthletes.includes('W1'));
  const p1 = db.players[0];
  assert.deepEqual(p1.lineup, { S: 'S1', L: 'L1', WS: 'r1' });
  assert.deepEqual(p1.ownedAthleteIds, ['S1', 'L1', 'r1']);
  assert.equal(p1.currency, cfg.ECONOMY.startCurrency);
  assert.equal(db.players[1].currency, cfg.ECONOMY.startCurrency);
  assert.equal(p1.tactic, undefined);
  assert.equal(p1.shop, undefined);
  assert.equal(p1.pinHash, 'h1'); assert.equal(p1.autoAccept, true); assert.equal(db.players[1].active, false);
  for (const a of db.athletes) {
    assert.equal(a.level, progression.START_LEVEL); assert.equal(a.exp, 0); assert.equal(a.grade, 'C');
    assert.equal(a.traitKey, athletesLib.starterTraitKey(a.id, a.position));
  }
  const r1 = db.athletes.find((a) => a.id === 'r1');
  assert.equal(r1.ownerId, 'p1'); assert.equal(r1.releasedFrom, undefined); assert.equal(r1.releasedAt, undefined);
  // 유지: 세션, 전설 풀, 시장(팔림 → 판매 중)
  assert.deepEqual(db.sessions, { tok: { playerId: 'p1' } });
  assert.equal(db.legends.length, 1);
  const k1 = db.market.find((l) => l.id === 'k1');
  assert.equal(k1.status, 'on_sale'); assert.equal(k1.soldTo, undefined); assert.equal(k1.athleteId, undefined); assert.equal(k1.updatedAt, 123);
  assert.deepEqual(summary.players.map((p) => p.name), ['에이', '비']);
});

test('resetLeague: 기본 선수가 모자라면 아무것도 바꾸지 않고 예외', () => {
  const db = fixture();
  db.athletes = db.athletes.filter((a) => a.id !== 'W2'); // p2의 WS가 없음
  const before = JSON.stringify(db);
  assert.throws(() => resetLeague(db), /비: 기본 WS/);
  assert.equal(JSON.stringify(db), before);
});

const PW = 'pw-x';
async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-reset-'));
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: PW });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const raw = (method, url, { body, token, admin } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    return fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  };
  const call = async (...a) => { const res = await raw(...a); return { status: res.status, json: await res.json().catch(() => ({})) }; };
  return { app, dir, raw, call, close: () => new Promise((r) => app.server.close(r)) };
}

test('API: 백업 내보내기와 리그 초기화', async () => {
  const t = await boot();
  try {
    const admin = (await t.call('POST', '/api/admin/login', { body: { password: PW } })).json.adminToken;
    const made = (await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } })).json;
    const login = await t.call('POST', '/api/login', { body: { playerId: made.player.id, pin: made.tempPin } });
    const token = login.json.token;
    assert.ok(token);
    await t.call('POST', `/api/admin/players/${made.player.id}/currency`, { admin, body: { amount: 777 } });
    // 관리자 지급 선수를 하나 얹는다(레전드 지급 경로와 같은 모양)
    const data = t.app.store.data;
    const pl = data.players[0];
    data.athletes.push(Object.assign({}, data.athletes[0], { id: 'granted', origin: 'admin', createdAt: Date.now() + 1000 }));
    pl.ownedAthleteIds.push('granted');
    fs.mkdirSync(path.join(t.dir, 'replays'));
    fs.writeFileSync(path.join(t.dir, 'replays', 'm.json'), '{}');

    // 권한
    assert.equal((await t.call('GET', '/api/admin/export')).status, 401);
    assert.equal((await t.call('POST', '/api/admin/reset-league', { body: { confirm: '초기화' } })).status, 401);
    assert.equal((await t.call('POST', '/api/admin/reset-league', { admin: 'nope', body: { confirm: '초기화' } })).status, 401);

    // 내보내기
    const ex = await t.raw('GET', '/api/admin/export', { admin });
    assert.equal(ex.status, 200);
    assert.match(ex.headers.get('content-disposition'), /^attachment; filename="court-league-backup-.+\.json"$/);
    const dump = JSON.parse(await ex.text());
    assert.equal(dump.players.length, 1);
    assert.equal(dump.players[0].name, '민수');
    assert.equal(dump.athletes.length, 4);

    // 확인 문구
    assert.equal((await t.call('POST', '/api/admin/reset-league', { admin, body: {} })).json.code, 'bad_confirm');
    const bad = await t.call('POST', '/api/admin/reset-league', { admin, body: { confirm: 'reset' } });
    assert.equal(bad.status, 400); assert.equal(bad.json.code, 'bad_confirm');
    assert.equal(data.athletes.length, 4);

    // 초기화
    const r = await t.call('POST', '/api/admin/reset-league', { admin, body: { confirm: '초기화' } });
    assert.equal(r.status, 200);
    assert.equal(r.json.ok, true);
    assert.equal(r.json.summary.removedAthletes.length, 1);
    assert.equal(r.json.summary.players[0].currency, cfg.ECONOMY.startCurrency);
    assert.equal(fs.existsSync(path.join(t.dir, 'replays', 'm.json')), false);
    const saved = JSON.parse(fs.readFileSync(path.join(t.dir, 'league.json'), 'utf8'));
    assert.equal(saved.athletes.length, 3);

    // 로그인 세션 유지, 선수 3명(C급)·시작 재화
    const me = await t.call('GET', '/api/me', { token });
    assert.equal(me.status, 200);
    assert.equal(me.json.me ? me.json.me.currency : me.json.currency, cfg.ECONOMY.startCurrency);
    const list = (await t.call('GET', '/api/me/athletes', { token })).json.athletes;
    assert.equal(list.length, 3);
    assert.ok(list.every((a) => a.grade === 'C' && a.level === progression.START_LEVEL));
    assert.deepEqual(list.map((a) => a.position).sort(), ['L', 'S', 'WS']);
  } finally { await t.close(); }
});
