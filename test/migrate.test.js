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
  assert.deepEqual(aS.potentialStats, { defense: 160, speed: 180, attack: 80, penetration: 0, toss: 120 }, '능력치가 두 배로 변환됨(세터 토스는 방어·공격 평균, 12/14)');
  const aWS = athletesById.get(a.lineup.WS);
  assert.equal(aWS.potentialStats.penetration, 3, '관통력은 두 배로 바뀌지 않음');

  const b = out.players.find((p) => p.id === 'p_b');
  const bS = athletesById.get(b.lineup.S);
  assert.deepEqual(bS.potentialStats, Object.assign({}, volley.defaultRoster().S, { toss: volley.legacyToss(volley.defaultRoster().S) }), 'roster가 없던 선수는 기본 로스터로 채워짐(세터 토스는 방어·공격 평균, 12/14)');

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

// ── v15 개편(데이터 v6): 등급·특성 명시값·S급 캐릭터 풀 ──
function v5Athlete(over) {
  return Object.assign({ id: 'ath_x', ownerId: 'p1', name: '선수', story: '', position: 'S', level: 10, exp: 0, createdAt: 1, potentialStats: volley.defaultRoster().S }, over);
}
// 예전(15종) 규칙: 포지션으로 거른 옛 목록을 ID(또는 traitSeed) FNV 해시로 골랐어요. 테스트에서 따로 계산해 맞춰 봐요.
const OLD15 = ['clutch', 'iron', 'quickstep', 'wall', 'playmaker', 'trickster', 'digger', 'server', 'cannon', 'precision', 'stamina', 'anchor', 'blaster', 'sniper', 'safehands'];
function oldTraitOf(seed, position) {
  const keys = OLD15.filter((k) => volley.balance.traits[k].pos.includes(position));
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return keys[h % keys.length];
}

test('마이그레이션 v5→v6: 기본 선수는 C급 + 그 포지션 1스텝 특성(선수 ID 해시), 리베로 민첩성 100도 기본으로 본다', () => {
  const { migrateV5toV6 } = require('../src/migrate');
  const athletesLib = require('../src/athletes');
  const d = volley.defaultRoster();
  const input = { version: 5, players: [], athletes: [
    v5Athlete({ id: 'ath_s1', position: 'S', potentialStats: d.S }),
    v5Athlete({ id: 'ath_l1', position: 'L', potentialStats: Object.assign({}, d.L) }),
    v5Athlete({ id: 'ath_l2', position: 'L', potentialStats: (({ agility, ...rest }) => rest)(d.L) }), // 민첩성이 없던 옛 리베로
    v5Athlete({ id: 'ath_w1', position: 'WS', potentialStats: d.WS }),
  ] };
  const snapshot = JSON.stringify(input);
  const out = migrateV5toV6(input);
  assert.equal(JSON.stringify(input), snapshot, '입력 데이터는 바뀌지 않음');
  assert.equal(out.version, 6);
  for (const a of out.athletes) {
    assert.equal(a.grade, 'C', a.id);
    assert.equal(a.traitKey, athletesLib.starterTraitKey(a.id, a.position));
    const t = volley.balance.traits[a.traitKey];
    assert.equal(t.step, 1); assert.equal(t.kind, 'stat'); assert.ok(t.pos.includes(a.position));
  }
});

test('마이그레이션 v5→v6: 예전 시장에서 산 선수는 A 이상 등급이고, 예전 15종 순서로 계산한 그 특성을 그대로 지킨다', () => {
  const { migrateV5toV6, legacyTraitKeyOf } = require('../src/migrate');
  const athletesLib = require('../src/athletes');
  // 새 카탈로그(30종)로 해시하면 다른 특성이 나오는 매물 씨앗을 찾아요(옛 순서를 지켜야 한다는 증거).
  const seeds = [];
  for (let i = 0; seeds.length < 8 && i < 500; i++) {
    const seed = 'mk_' + i.toString(16).padStart(6, '0');
    if (oldTraitOf(seed, 'WS') !== athletesLib.traitKeyOf({ id: 'x', traitSeed: seed, position: 'WS' })) seeds.push(seed);
  }
  assert.ok(seeds.length >= 8);
  const stats = { defense: 100, speed: 100, attack: 150, penetration: 2 }; // 능력치만 보면 B~C 수준
  const input = { version: 5, athletes: seeds.map((seed, i) => v5Athlete({ id: 'ath_b' + i, position: 'WS', traitSeed: seed, potentialStats: stats })) };
  const out = migrateV5toV6(input);
  out.athletes.forEach((a, i) => {
    assert.equal(a.traitKey, oldTraitOf(seeds[i], 'WS'), '예전에 화면에서 보던 특성');
    assert.ok(volley.balance.traits[a.traitKey].step >= 3); // v22: 일부(캐논 등)는 4스텝으로 승격
    assert.ok(athletesLib.gradeRank(a.grade) >= athletesLib.gradeRank('A'), '돈 주고 산 선수는 최소 A급');
    assert.equal(legacyTraitKeyOf(input.athletes[i]), a.traitKey);
  });
  // 관리자가 매물에서 고른 특성(traitKey 저장값)은 그대로, 능력치가 S급이면 S등급
  const picked = migrateV5toV6({ version: 5, athletes: [
    v5Athlete({ id: 'ath_p1', position: 'S', traitSeed: 'mk_p', traitKey: 'wall', potentialStats: { defense: 130, speed: 190, attack: 140, penetration: 0 } }),
    v5Athlete({ id: 'ath_p2', position: 'L', traitSeed: 'mk_q', traitKey: 'iron', potentialStats: { defense: 60, speed: 60, attack: 60, penetration: 0, agility: 60 } }),
  ] }).athletes;
  assert.deepEqual(picked.map((a) => [a.grade, a.traitKey]), [['S', 'wall'], ['A', 'iron']]);
});

test('마이그레이션 v5→v6: 능력치를 바꾼 기본 선수는 능력치로 등급을 판정하고, A 이상이면 예전 해시 특성을 지키며, D/C/B는 등급 규칙을 따른다', () => {
  const { migrateV5toV6 } = require('../src/migrate');
  const athletesLib = require('../src/athletes');
  const mk = (id, position, ps) => v5Athlete({ id, position, potentialStats: ps });
  const input = { version: 5, athletes: [
    mk('ath_d', 'S', { defense: 50, speed: 50, attack: 50, penetration: 0 }), // D
    mk('ath_b', 'S', { defense: 100, speed: 130, attack: 100, penetration: 0 }), // B
    mk('ath_a', 'WS', { defense: 110, speed: 120, attack: 170, penetration: 2 }), // A (점수 150)
    mk('ath_s', 'WS', { defense: 100, speed: 120, attack: 200, penetration: 2 }), // S
    mk('ath_c', 'WS', { defense: 80, speed: 80, attack: 130, penetration: 1 }), // C
  ] };
  const out = Object.fromEntries(migrateV5toV6(input).athletes.map((a) => [a.id, a]));
  assert.deepEqual(['ath_d', 'ath_b', 'ath_a', 'ath_s', 'ath_c'].map((k) => out[k].grade), ['D', 'B', 'A', 'S', 'C']);
  assert.equal(out.ath_d.traitKey, null, 'D급은 특성 없음');
  assert.equal(out.ath_a.traitKey, oldTraitOf('ath_a', 'WS'), 'A급은 예전 3스텝 해시 특성 그대로');
  assert.equal(out.ath_s.traitKey, oldTraitOf('ath_s', 'WS'));
  const T = volley.balance.traits;
  assert.ok([1, 2].includes(T[out.ath_b.traitKey].step), 'B급은 1·2스텝(ID로 결정)');
  assert.ok(out.ath_c.traitKey === null || T[out.ath_c.traitKey].step === 1);
  // 같은 데이터를 다시 옮기면 같은 결과(결정적)
  assert.deepEqual(migrateV5toV6(input).athletes, Object.values(out));
  // 모든 선수에 명시값이 있어서 ID 해시 대신 저장값을 써요(특성 없음도 null로 명시)
  for (const a of Object.values(out)) { assert.ok(a.traitKey === null || typeof a.traitKey === 'string'); assert.equal(athletesLib.traitKeyOf(a), a.traitKey); }
});

test('마이그레이션 v5→v6: legends가 없으면 예시 3명(포지션별 4스텝 특성)으로 채우고, 있으면 그대로 두며, market은 건드리지 않는다', () => {
  const { migrateV5toV6 } = require('../src/migrate');
  const market = [{ id: 'mk_1', status: 'sold', name: '예전 매물' }];
  const out = migrateV5toV6({ version: 5, athletes: [], market });
  assert.equal(out.legends.length, 3);
  assert.deepEqual(out.legends.map((l) => [l.position, l.traitKey, l.active]), [['S', 'zero_tempo', true], ['L', 'absolute_guard', true], ['WS', 'sky_spike', true]]);
  assert.ok(out.legends.every((l) => l.name.endsWith('(예시)') && /^lg_/.test(l.id)));
  const athletesLib = require('../src/athletes');
  for (const l of out.legends) assert.equal(athletesLib.gradeOfStats(l.position, l.potentialStats), 'S');
  assert.deepEqual(out.legends[0].potentialStats, { defense: 135, speed: 190, attack: 140, penetration: 0 });
  assert.equal(out.legends[1].potentialStats.agility, 185);
  assert.equal(out.legends[2].potentialStats.penetration, 3);
  assert.deepEqual(out.market, market);
  const mine = [{ id: 'lg_mine', name: '내 캐릭터' }];
  assert.deepEqual(migrateV5toV6({ version: 5, athletes: [], legends: mine }).legends, mine);
});

test('Store: 버전 5 파일을 열면 v6으로 옮기고 예시 S급 캐릭터가 들어가며, 새 파일은 legends가 빈 배열이다', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-mig6-'));
  const file = path.join(dir, 'league.json');
  const v5 = { version: 5, players: [{ id: 'p1', name: '에이', active: true, createdAt: 1 }], matches: [], sessions: {}, athletes: [v5Athlete({ id: 'ath_1', ownerId: 'p1' })], transactions: [], market: [] };
  fs.writeFileSync(file, JSON.stringify(v5));
  const store = new Store(file);
  assert.equal(store.data.version, 6);
  assert.equal(store.data.legends.length, 3, 'Store 기본값 [] 때문에 시드가 막히지 않음');
  assert.equal(store.data.athletes[0].grade, 'C');
  assert.ok(fs.readdirSync(dir).some((f) => f.includes('premigrate-v5')));
  const again = new Store(file);
  assert.equal(again.data.legends.length, 3);
  const fresh = new Store(path.join(dir, 'new.json'));
  assert.deepEqual(fresh.data.legends, []);
  assert.equal(fresh.data.version, CURRENT_VERSION);
});