'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { migrateV1toV2, migrateV3toV4, migrateToCurrent, CURRENT_VERSION } = require('../src/migrate');
const cfg = require('../src/config');
const { Store } = require('../src/store');
const { createApp } = require('../src/server');
const volley = require('../src/volley');

function v1Fixture() {
  return {
    version: 1,
    players: [
      { id: 'p_a', name: '에이', active: true, createdAt: 1000, roster: { S: { defense: 80, speed: 90, attack: 40, penetration: 0 }, L: { defense: 60, speed: 70, attack: 20, penetration: 0 }, WS: { defense: 50, speed: 60, attack: 95, penetration: 3 } } },
      { id: 'p_b', name: '비', active: true, createdAt: 1000 }, // roster 없음 → 예전엔 기본 능력치
    ],
    matches: [
      { id: 'm_1', kind: 'volley', a: 'p_a', b: 'p_b', status: 'done', winnerId: 'p_a', finishedAt: 2000, createdAt: 1500, joinedAt: 1500, pin: '1234', attempts: 0 },
    ],
    sessions: { tok_a: { playerId: 'p_a', createdAt: 1000 } },
  };
}

test('마이그레이션: roster가 있던 선수는 능력치를 두 배로 한 선수 3명으로, 없던 선수는 기본 로스터로 분리된다', () => {
  const out = migrateV1toV2(v1Fixture());
  assert.equal(out.version, 2);

  const a = out.players.find((p) => p.id === 'p_a');
  assert.equal(a.roster, undefined, 'roster 필드는 제거됨');
  assert.equal(a.ownedAthleteIds.length, 3);
  assert.deepEqual(a.lineup && Object.keys(a.lineup).sort(), ['L', 'S', 'WS']);
  const athletesById = new Map(out.athletes.map((x) => [x.id, x]));
  const aS = athletesById.get(a.lineup.S);
  assert.equal(aS.position, 'S');
  assert.equal(aS.ownerId, 'p_a');
  assert.equal(aS.level, require('../src/progression').MAX_LEVEL, '최고 레벨로 변환됨');
  assert.deepEqual(aS.potentialStats, { defense: 160, speed: 180, attack: 80, penetration: 0 }, '능력치가 두 배로 변환됨');
  const aWS = athletesById.get(a.lineup.WS);
  assert.equal(aWS.potentialStats.penetration, 3, '관통력은 두 배로 바뀌지 않음');

  const b = out.players.find((p) => p.id === 'p_b');
  const bS = athletesById.get(b.lineup.S);
  assert.deepEqual(bS.potentialStats, volley.defaultRoster().S, 'roster가 없던 선수는 기본 로스터로 채워짐');

  // 레벨 50이라 현재 능력치 = 잠재능력치
  const athletesLib = require('../src/athletes');
  assert.deepEqual(athletesLib.currentStats(aS), aS.potentialStats);
});

test('마이그레이션: 기존 경기 기록과 ELO 계산에 쓰이는 필드는 그대로 남는다', () => {
  const out = migrateV1toV2(v1Fixture());
  assert.equal(out.matches.length, 1);
  assert.deepEqual(out.matches[0], v1Fixture().matches[0]);
  assert.deepEqual(out.sessions, v1Fixture().sessions);
});

test('마이그레이션(버전 3→4): 기존 계정에도 시작 재화를 채우고, 거래 내역 배열을 마련한다', () => {
  const v3 = Object.assign({}, v1Fixture(), { version: 3, players: v1Fixture().players.map((p) => Object.assign({}, p, { pinHash: null, mustChangePin: true })) });
  const out = migrateV3toV4(v3);
  assert.equal(out.version, 4);
  for (const p of out.players) assert.equal(p.currency, cfg.ECONOMY.startCurrency);
  assert.deepEqual(out.transactions, []);

  // 이미 currency가 있는 계정은 손대지 않는다(방어적)
  const already = migrateV3toV4(Object.assign({}, v3, { players: v3.players.map((p) => Object.assign({}, p, { currency: 42 })) }));
  for (const p of already.players) assert.equal(p.currency, 42);
});

test('마이그레이션: 두 번 돌려도(migrateToCurrent) 이미 최신 버전이면 손대지 않는다', () => {
  const once = migrateToCurrent(v1Fixture());
  assert.equal(once.version, CURRENT_VERSION);
  const twice = migrateToCurrent(once);
  assert.equal(twice, once, '이미 최신 버전이면 그대로 반환');
});

test('Store: 버전 1 파일을 열면 자동으로 변환되어 저장되고, 변환 전 백업이 남는다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-mig-'));
  const file = path.join(dir, 'league.json');
  fs.writeFileSync(file, JSON.stringify(v1Fixture()));

  const store = new Store(file);
  assert.equal(store.data.version, CURRENT_VERSION);
  assert.equal(store.data.athletes.length, 6);

  const backups = fs.readdirSync(dir).filter((f) => f.includes('premigrate'));
  assert.equal(backups.length, 1, '변환 전 백업 파일이 하나 생성됨');
  const backedUp = JSON.parse(fs.readFileSync(path.join(dir, backups[0]), 'utf8'));
  assert.equal(backedUp.version, 1, '백업은 변환 전(버전 1) 그대로');

  // 파일에도 이미 버전 2로 저장되어, 다시 열어도 또 변환하지 않는다
  const store2 = new Store(file);
  assert.equal(store2.data.version, CURRENT_VERSION);
  const backups2 = fs.readdirSync(dir).filter((f) => f.includes('premigrate'));
  assert.equal(backups2.length, 1, '두 번째로 열 때는 추가 백업이 생기지 않음(이미 버전 2)');
});

test('서버: 마이그레이션된 기존 계정으로도 로그인·전적·로비가 그대로 작동한다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-mig-'));
  const file = path.join(dir, 'league.json');
  fs.writeFileSync(file, JSON.stringify(v1Fixture()));
  const app = createApp({ dataFile: file, adminPassword: 'pw' });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  try {
    // 마이그레이션 직후에는 PIN이 없어요(버전 3: pinHash: null) → 관리자가 발급해야 로그인할 수 있습니다.
    const noPin = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerId: 'p_a' }) }).then((r) => r.json());
    assert.equal(noPin.code, 'no_pin');
    const adminToken = await fetch(base + '/api/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: 'pw' }) }).then((r) => r.json()).then((r) => r.adminToken);
    const issued = await fetch(base + '/api/admin/players/issue-pins', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-admin-token': adminToken }, body: '{}' }).then((r) => r.json());
    assert.equal(issued.issued.length, 2, '마이그레이션된 두 계정 모두 PIN이 없어서 함께 발급됨');
    const pinA = issued.issued.find((x) => x.id === 'p_a').tempPin;

    const login = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ playerId: 'p_a', pin: pinA }) }).then((r) => r.json());
    assert.equal(login.player.name, '에이');
    assert.equal(login.mustChangePin, true);
    const prof = await fetch(base + '/api/players/p_a').then((r) => r.json());
    assert.equal(prof.w, 1, '마이그레이션 전 경기 기록(승)도 그대로 보임');
    assert.equal(prof.roster.WS.attack, 190, '160(기본) 두 배 아님 — 실제 두 배 변환값(95*2)');
    const state = await fetch(base + '/api/state').then((r) => r.json());
    assert.ok(state.ranking.find((r) => r.name === '에이').rating > require('../src/config').START_RATING, 'ELO가 경기 기록으로 재계산됨');
  } finally {
    await new Promise((r) => app.server.close(r));
  }
});

// ── 최고 레벨 30(데이터 v5) ──
test('마이그레이션 v4→v5: 30을 넘는 선수·매물은 30으로, 최고 레벨이면 남은 경험치를 버리고, 30 이하는 그대로', () => {
  const { migrateV4toV5 } = require('../src/migrate');
  const out = migrateV4toV5({ version: 4, athletes: [{ id: 'a', level: 50, exp: 10 }, { id: 'b', level: 12, exp: 7 }], market: [{ id: 'm', level: 40 }, { id: 'n', level: 5 }] });
  assert.equal(out.version, 5);
  assert.deepEqual(out.athletes.map((a) => [a.level, a.exp]), [[30, 0], [12, 7]]);
  assert.deepEqual(out.market.map((l) => l.level), [30, 5]);
});
