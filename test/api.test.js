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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: PW, now: () => clock.t, allowManual: true, pvpOneAtATime: false }); // 예전 동시 경기 테스트(한 번에 한 명 규칙은 stages.test에서)
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const state = { manual: true }; // 예전(직접 승패 입력) 흐름을 시험할 때는 true, 배구 흐름은 false
  const call = async (method, url, { body, token, admin } = {}) => {
    if (state.manual && method === 'POST' && url === '/api/matches') body = Object.assign({ kind: 'manual' }, body);
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const json = await res.json().catch(() => ({}));
    return { status: res.status, json };
  };
  const adminLogin = async () => (await call('POST', '/api/admin/login', { body: { password: PW } })).json.adminToken;
  const addPlayer = async (admin, name, roster) => {
    const r = (await call('POST', '/api/admin/players', { admin, body: roster ? { name, roster } : { name } })).json;
    return Object.assign({}, r.player, { _tempPin: r.tempPin }); // 테스트 편의상 임시 PIN을 함께 들고 다님(실제 응답엔 player에 없음)
  };
  const login = async (p) => (await call('POST', '/api/login', { body: { playerId: p.id, pin: p._tempPin } })).json.token;
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, adminLogin, addPlayer, login, close, state, dir };
}

test('관리자: 비밀번호 확인, 선수 등록, 중복·권한 검사', async () => {
  const t = await boot();
  try {
    assert.equal((await t.call('POST', '/api/admin/login', { body: { password: 'wrong' } })).status, 403);
    const admin = await t.adminLogin();
    assert.ok(admin);
    assert.equal((await t.call('POST', '/api/admin/players', { body: { name: '민수' } })).status, 401, '토큰 없이는 등록 불가');
    const a = await t.call('POST', '/api/admin/players', { admin, body: { name: '  민수  ' } });
    assert.equal(a.status, 200);
    assert.equal(a.json.player.name, '민수', '공백은 정리된다');
    assert.equal((await t.call('POST', '/api/admin/players', { admin, body: { name: '민수' } })).status, 409);
    assert.equal((await t.call('POST', '/api/admin/players', { admin, body: { name: '' } })).status, 400);
    assert.equal((await t.call('POST', '/api/admin/players', { admin, body: { name: '가'.repeat(13) } })).status, 400);
    const s = await t.call('GET', '/api/state');
    assert.deepEqual(s.json.players.map((p) => p.name), ['민수']);
  } finally { await t.close(); }
});

test('경기 흐름: 신청 → PIN 입장 → 시작한 사람이 결과 입력 → ELO 반영', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const C = await t.addPlayer(admin, '씨');
    const ta = await t.login(A), tb = await t.login(B), tc = await t.login(C);

    // 신청
    const created = await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } });
    assert.equal(created.status, 200);
    const mv = created.json.match;
    assert.match(mv.pin, /^\d{4}$/);
    assert.equal(mv.status, 'waiting');

    // 상대의 목록에는 PIN이 없다
    const meB = await t.call('GET', '/api/me', { token: tb });
    assert.equal(meB.json.open.length, 1);
    assert.equal(meB.json.open[0].role, 'opponent');
    assert.equal(meB.json.open[0].pin, undefined);
    assert.equal(meB.json.open[0].otherName, '에이');

    // 제3자는 입장 불가, 상대도 틀린 PIN은 불가
    assert.equal((await t.call('POST', `/api/matches/${mv.id}/join`, { token: tc, body: { pin: mv.pin } })).status, 403);
    const wrongPin = mv.pin === '0000' ? '1111' : '0000';
    const wrong = await t.call('POST', `/api/matches/${mv.id}/join`, { token: tb, body: { pin: wrongPin } });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.json.code, 'bad_pin');
    assert.equal(wrong.json.attemptsLeft, cfg.PIN_MAX_ATTEMPTS - 1);

    // 입장 전에는 결과 입력 불가
    assert.equal((await t.call('POST', `/api/matches/${mv.id}/result`, { token: ta, body: { winnerId: A.id } })).status, 409);

    // 올바른 PIN
    const joined = await t.call('POST', `/api/matches/${mv.id}/join`, { token: tb, body: { pin: mv.pin } });
    assert.equal(joined.status, 200);
    assert.equal(joined.json.match.status, 'playing');

    // 신청받은 사람은 결과를 입력할 수 없다 / 이상한 승자도 불가
    assert.equal((await t.call('POST', `/api/matches/${mv.id}/result`, { token: tb, body: { winnerId: B.id } })).status, 403);
    assert.equal((await t.call('POST', `/api/matches/${mv.id}/result`, { token: ta, body: { winnerId: C.id } })).status, 400);

    // 시작한 사람이 입력
    const done = await t.call('POST', `/api/matches/${mv.id}/result`, { token: ta, body: { winnerId: A.id } });
    assert.equal(done.status, 200);
    assert.equal(done.json.delta, cfg.K_FACTOR / 2);
    assert.equal(done.json.you.rating, cfg.START_RATING + cfg.K_FACTOR / 2);
    assert.equal((await t.call('POST', `/api/matches/${mv.id}/result`, { token: ta, body: { winnerId: B.id } })).status, 409, '이중 입력 불가');

    // 순위와 전적
    const state = (await t.call('GET', '/api/state')).json;
    const byName = Object.fromEntries(state.ranking.map((r) => [r.name, r]));
    assert.equal(byName['에이'].rating, cfg.START_RATING + cfg.K_FACTOR / 2);
    assert.equal(byName['비'].rating, cfg.START_RATING - cfg.K_FACTOR / 2);
    assert.equal(byName['에이'].rank, 1);
    assert.equal(byName['씨'].rank, null);
    assert.equal(state.leaderProgress.name, '에이');
    assert.equal(state.recent.length, 1);

    const prof = (await t.call('GET', `/api/players/${B.id}`)).json;
    assert.equal(prof.l, 1);
    assert.equal(prof.matches[0].opponentName, '에이');
    assert.equal(prof.matches[0].delta, -cfg.K_FACTOR / 2);

    // 방금 결과가 양쪽에게 보인다
    const meA2 = (await t.call('GET', '/api/me', { token: ta })).json;
    const meB2 = (await t.call('GET', '/api/me', { token: tb })).json;
    assert.equal(meA2.lastResult.won, true);
    assert.equal(meB2.lastResult.won, false);
    assert.equal(meB2.lastResult.delta, -cfg.K_FACTOR / 2);
    assert.equal(meA2.open.length, 0);
  } finally { await t.close(); }
});

test('신청 규칙: 자기 자신, 중복, 거절·취소', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const ta = await t.login(A), tb = await t.login(B);
    assert.equal((await t.call('POST', '/api/matches', { token: ta, body: { opponentId: A.id } })).status, 400);
    assert.equal((await t.call('POST', '/api/matches', { token: 'nope', body: { opponentId: B.id } })).status, 401);
    const m = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
    assert.equal((await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).status, 409);
    assert.equal((await t.call('POST', '/api/matches', { token: tb, body: { opponentId: A.id } })).status, 409, '반대 방향 중복도 막는다');
    // 상대가 거절
    assert.equal((await t.call('POST', `/api/matches/${m.id}/cancel`, { token: tb })).status, 200);
    const again = await t.call('POST', '/api/matches', { token: tb, body: { opponentId: A.id } });
    assert.equal(again.status, 200, '취소된 뒤에는 다시 신청 가능');
  } finally { await t.close(); }
});

test('PIN을 5번 틀리면 경기가 취소된다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const ta = await t.login(A), tb = await t.login(B);
    const m = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
    const wrongPin = m.pin === '0000' ? '1111' : '0000';
    let last;
    for (let i = 0; i < cfg.PIN_MAX_ATTEMPTS; i++) last = await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin: wrongPin } });
    assert.equal(last.json.code, 'pin_locked');
    const next = await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin: m.pin } });
    assert.equal(next.status, 409, '취소된 경기에는 맞는 PIN으로도 입장 불가');
  } finally { await t.close(); }
});

test('자동 취소(12/17): 신청 뒤 1분 안에 시작하지 않은 경기(입장 대기·입장 후 시작 전)는 점수 없이 취소된다', async () => {
  const t = await boot();
  try {
    t.state.manual = false; // 배구 경기 흐름
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const C = await t.addPlayer(admin, '씨');
    const ta = await t.login(A), tb = await t.login(B);
    const m1 = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
    const m2 = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: C.id } })).json.match;
    assert.equal(m2.expiresAt, m2.createdAt + cfg.MATCH_START_TTL_MS, '남은 시간 표시용 만료 시각');
    await t.call('POST', `/api/matches/${m1.id}/join`, { token: tb, body: { pin: m1.pin } }); // 입장만 하고 시작 버튼은 안 눌러요
    t.clock.t += cfg.MATCH_START_TTL_MS - 1000;
    let meA = (await t.call('GET', '/api/me', { token: ta })).json;
    assert.equal(meA.open.length, 2, '1분이 지나기 전에는 그대로');
    t.clock.t += 2000;
    meA = (await t.call('GET', '/api/me', { token: ta })).json;
    assert.equal(meA.open.length, 0, '1분이 지나면 둘 다 자동 취소');
    assert.equal((await t.call('POST', `/api/matches/${m2.id}/join`, { token: (await t.login(C)) , body: { pin: m2.pin } })).status, 409, '취소된 신청에는 입장 불가');
    assert.equal((await t.call('POST', `/api/matches/${m1.id}/start`, { token: ta })).status >= 400, true, '취소된 경기는 시작 불가');
    const s = (await t.call('GET', '/api/state')).json;
    assert.ok(s.ranking.every((r) => r.rating === cfg.START_RATING));
  } finally { await t.close(); }
});

test('관리자 정정: 승자 변경과 무효 처리가 순위에 바로 반영된다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const ta = await t.login(A), tb = await t.login(B);
    const m = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
    await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin: m.pin } });
    await t.call('POST', `/api/matches/${m.id}/result`, { token: ta, body: { winnerId: A.id } });

    assert.equal((await t.call('POST', `/api/admin/matches/${m.id}/winner`, { body: { winnerId: B.id } })).status, 401);
    assert.equal((await t.call('POST', `/api/admin/matches/${m.id}/winner`, { admin, body: { winnerId: B.id } })).status, 200);
    let s = (await t.call('GET', '/api/state')).json;
    assert.equal(s.ranking.find((r) => r.name === '비').rating, cfg.START_RATING + cfg.K_FACTOR / 2);
    assert.equal(s.ranking.find((r) => r.name === '에이').rating, cfg.START_RATING - cfg.K_FACTOR / 2);

    assert.equal((await t.call('POST', `/api/admin/matches/${m.id}/void`, { admin })).status, 200);
    s = (await t.call('GET', '/api/state')).json;
    assert.ok(s.ranking.every((r) => r.rating === cfg.START_RATING && r.games === 0));
    assert.equal(s.recent.length, 0);
  } finally { await t.close(); }
});

test('챔피언: 1위를 4일 지키면 상태에 챔피언이 나타난다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const ta = await t.login(A), tb = await t.login(B);
    const m = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
    await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin: m.pin } });
    await t.call('POST', `/api/matches/${m.id}/result`, { token: ta, body: { winnerId: A.id } });
    t.clock.t += 3 * cfg.DAY;
    let s = (await t.call('GET', '/api/state')).json;
    assert.equal(s.champion, null);
    assert.ok(s.leaderProgress.remainingMs > 0);
    t.clock.t += cfg.DAY;
    s = (await t.call('GET', '/api/state')).json;
    assert.equal(s.champion.name, '에이');
    assert.equal(s.ranking[0].tier.id, 'champion');
  } finally { await t.close(); }
});

test('비활성화: 접속이 끊기고 열린 경기가 취소되며 순위에서 빠진다', async () => {
  const t = await boot();
  try {
    const admin = await t.adminLogin();
    const A = await t.addPlayer(admin, '에이');
    const B = await t.addPlayer(admin, '비');
    const ta = await t.login(A);
    await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } });
    assert.equal((await t.call('PATCH', `/api/admin/players/${A.id}`, { admin, body: { active: false } })).status, 200);
    assert.equal((await t.call('GET', '/api/me', { token: ta })).status, 401);
    assert.equal((await t.call('POST', '/api/login', { body: { playerId: A.id } })).status, 404);
    const s = (await t.call('GET', '/api/state')).json;
    assert.deepEqual(s.players.map((p) => p.name), ['비']);
    const ov = (await t.call('GET', '/api/admin/overview', { admin })).json;
    assert.equal(ov.open.length, 0);
    // 이름 변경과 중복 검사
    assert.equal((await t.call('PATCH', `/api/admin/players/${B.id}`, { admin, body: { name: '에이' } })).status, 409);
    assert.equal((await t.call('PATCH', `/api/admin/players/${B.id}`, { admin, body: { name: '비비' } })).status, 200);
  } finally { await t.close(); }
});

test('저장: 서버를 다시 켜도 선수·경기·접속이 남아 있다', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-'));
  const dataFile = path.join(dir, 'league.json');
  const open = async () => {
    const app = createApp({ dataFile, adminPassword: PW });
    await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
    return { app, base: `http://127.0.0.1:${app.server.address().port}` };
  };
  const post = (base, url, body, headers = {}) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }).then((r) => r.json());
  let s = await open();
  const adm = (await post(s.base, '/api/admin/login', { password: PW })).adminToken;
  const created = await post(s.base, '/api/admin/players', { name: '지속' }, { 'x-admin-token': adm });
  const p = created.player;
  const token = (await post(s.base, '/api/login', { playerId: p.id, pin: created.tempPin })).token;
  await new Promise((r) => s.app.server.close(r));
  s = await open();
  const me = await fetch(s.base + '/api/me', { headers: { 'x-token': token } }).then((r) => r.json());
  assert.equal(me.me.name, '지속');
  await new Promise((r) => s.app.server.close(r));
});

test('잘못된 요청: 없는 주소, 깨진 JSON, 허용되지 않는 메서드', async () => {
  const t = await boot();
  try {
    assert.equal((await t.call('GET', '/api/nothing')).status, 404);
    assert.equal((await t.call('DELETE', '/api/state')).status, 405);
    const res = await fetch(`http://127.0.0.1:${t.app.server.address().port}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' });
    assert.equal(res.status, 400);
  } finally { await t.close(); }
});

/* ---------------- 배구 시뮬레이션 경기 ---------------- */
const V = require('../src/volley');
// (v15) 기본 선수에 1스텝 특성이 붙어 약팀도 아주 가끔 이겨서, 강팀 능력치를 200으로 올려 결과를 확실하게 해요.
const strong = { S: { defense: 200, speed: 200, attack: 200, penetration: 4 }, L: { defense: 200, speed: 200, attack: 200, penetration: 4 }, WS: { defense: 200, speed: 200, attack: 200, penetration: 4 } };
const weak = { S: { defense: 1, speed: 1, attack: 1, penetration: 0 }, L: { defense: 1, speed: 1, attack: 1, penetration: 0 }, WS: { defense: 1, speed: 1, attack: 1, penetration: 0 } };

async function volleySetup(t, rosterA, rosterB) {
  t.state.manual = false;
  const admin = await t.adminLogin();
  const A = await t.addPlayer(admin, '에이', rosterA);
  const B = await t.addPlayer(admin, '비', rosterB);
  const ta = await t.login(A), tb = await t.login(B);
  const m = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: B.id } })).json.match;
  const pin = m.pin;
  return { admin, A, B, ta, tb, m, pin };
}

test('배구 경기: 신청 → PIN 입장 → 시작 → 재생 시간이 끝나야 ELO가 반영된다', async () => {
  const t = await boot();
  try {
    const { A, B, ta, tb, m, pin } = await volleySetup(t, strong, weak);
    assert.equal(m.kind, 'volley');
    assert.equal((await t.call('POST', `/api/matches/${m.id}/start`, { token: ta })).status, 409, '입장 전에는 시작 불가');
    assert.equal((await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin } })).status, 200);

    // 사람이 직접 결과를 넣는 길은 막혀 있다
    assert.equal((await t.call('POST', `/api/matches/${m.id}/result`, { token: ta, body: { winnerId: A.id } })).json.code, 'sim_only');
    // 시작은 경기를 만든 사람만
    assert.equal((await t.call('POST', `/api/matches/${m.id}/start`, { token: tb })).status, 403);

    const t0 = t.clock.t;
    const st = await t.call('POST', `/api/matches/${m.id}/start`, { token: ta });
    assert.equal(st.status, 200);
    const sim = st.json.match.sim;
    assert.equal(sim.startAt, t0 + cfg.SIM_START_DELAY_MS);
    assert.ok(sim.durationMs > 20000);
    assert.ok(sim.endsAt >= sim.startAt + sim.durationMs); // (12/14) 끝 시각은 연출 시간표 길이(슬로우·컷신·히트스탑 포함)
    assert.equal(st.json.match.youAre, 'BLUE');
    assert.ok(!('winnerId' in st.json.match) && !JSON.stringify(st.json).includes('winner'), '승자는 내려 주지 않음');
    assert.equal((await t.call('POST', `/api/matches/${m.id}/start`, { token: ta })).status, 409, '이중 시작 불가');
    assert.equal((await t.call('POST', `/api/matches/${m.id}/cancel`, { token: ta })).status, 409, '시작 뒤에는 취소 불가');

    // 중계 중: 점수 반영 없음, 라이브 목록에 보임, 영상은 받을 수 있다
    t.clock.t = sim.startAt + 10000;
    let s = await t.call('GET', '/api/state');
    assert.equal(s.json.live.length, 1);
    assert.equal(s.json.live[0].id, m.id);
    assert.ok(s.json.ranking.every((r) => r.w === 0 && r.l === 0));
    assert.equal((await t.call('GET', '/api/me', { token: ta })).json.open[0].status, 'playing');
    const rp = await t.call('GET', `/api/matches/${m.id}/replay`);
    assert.equal(rp.status, 200);
    assert.equal(rp.json.match.winnerId, null, '끝나기 전에는 승자 비공개');
    assert.equal(rp.json.match.finished, false);
    assert.equal(rp.json.serverNow, t.clock.t);
    assert.ok(rp.json.events.length > 200);
    assert.equal(rp.json.events[0].type, 'match_start');

    // 재생이 끝나면 확정
    t.clock.t = sim.endsAt + 1;
    const me = await t.call('GET', '/api/me', { token: ta });
    assert.equal(me.json.open.length, 0);
    assert.ok(me.json.lastResult, '결과가 확정되어야 함');
    assert.equal(me.json.lastResult.won, true, '능력치가 압도적인 팀이 이긴다');
    s = await t.call('GET', '/api/state');
    assert.equal(s.json.live.length, 0);
    assert.equal(s.json.ranking[0].playerId, A.id);
    assert.equal(s.json.ranking[0].rating, cfg.START_RATING + cfg.K_FACTOR / 2);
    assert.equal(s.json.recent[0].winnerId, A.id);
    const lastScore = rp.json.events.filter((e) => e.type === 'point').pop().score;
    assert.equal(V.setWinner(lastScore, V.balance.rules), 0);
    // 끝난 직후(15초 안)는 결과 화면용으로 열리고, 그 뒤로는 다시 보기가 없어요(12/13)
    const rp2 = await t.call('GET', `/api/matches/${m.id}/replay`);
    assert.equal(rp2.json.match.finished, true);
    assert.equal(rp2.json.match.winnerId, A.id);
    t.clock.t = sim.endsAt + 60000;
    const gone = await t.call('GET', `/api/matches/${m.id}/replay`);
    assert.equal(gone.status, 410);
    assert.equal(gone.json.code, 'replay_removed');
    assert.equal((await t.call('GET', `/api/players/${B.id}`)).json.l, 1);
  } finally { await t.close(); }
});

test('배구 경기: 영상 파일은 저장하지 않고(12/13), 중계는 시드로 똑같이 만들며, 끝나면 다시 보기용 데이터를 지운다', async () => {
  const t = await boot();
  try {
    const { ta, tb, m, pin } = await volleySetup(t, undefined, undefined);
    await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin } });
    await t.call('POST', `/api/matches/${m.id}/start`, { token: ta });
    assert.equal(fs.existsSync(path.join(t.dir, 'replays', m.id + '.json')), false, '영상 파일은 만들지 않아요');
    const sim = JSON.parse(JSON.stringify(t.app.store.data.matches.find((x) => x.id === m.id).sim));
    // 경기 입력은 시드·로스터에 팀 전술과 선수 특성까지(v8)
    const again = V.simulateMatch({ seed: sim.seed, rosters: sim.rosters, tactics: sim.tactics, traits: sim.traits, styles: sim.styles });
    const rp = await t.call('GET', `/api/matches/${m.id}/replay`);
    assert.equal(rp.status, 200);
    assert.equal(JSON.stringify(rp.json.events), JSON.stringify(again.events));
    assert.equal((await t.call('GET', '/api/matches/nope/replay')).status, 404);
    // 끝나고 보상이 지급되면 시드·로스터 등을 지워 저장 용량을 줄여요(결과 화면에 쓰는 값은 남겨요)
    t.clock.t = sim.endsAt + 60000;
    await t.call('GET', '/api/state');
    const after = t.app.store.data.matches.find((x) => x.id === m.id).sim;
    for (const k of ['seed', 'rosters', 'traits', 'styles', 'usage', 'contrib', 'lineup']) assert.ok(!(k in after), k);
    for (const k of ['startAt', 'endsAt', 'sets', 'eloSnapshot', 'athletesInfo', 'mvp', 'tactics']) assert.ok(k in after, k);
    const sm = await t.call('GET', `/api/matches/${m.id}/summary`, { token: ta });
    assert.equal(sm.status, 200);
    assert.equal(sm.json.finished, true);
    assert.equal((await t.call('GET', `/api/matches/${m.id}/replay`)).status, 410);
  } finally { await t.close(); }
});

test('배구 경기: 시작하지 않은 경기는 영상이 없고, 입장한 경기도 12시간이 지나면 만료된다', async () => {
  const t = await boot();
  try {
    const { ta, tb, m, pin } = await volleySetup(t, undefined, undefined);
    assert.equal((await t.call('GET', `/api/matches/${m.id}/replay`)).status, 404);
    await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin } });
    t.clock.t += cfg.PLAYING_TTL_MS + 1000;
    assert.equal((await t.call('GET', '/api/me', { token: ta })).json.open.length, 0);
    assert.equal((await t.call('POST', `/api/matches/${m.id}/start`, { token: ta })).status, 409);
  } finally { await t.close(); }
});

test('능력치: 관리자만 바꿀 수 있고 범위를 검사하며, 프로필에 보인다. 이미 시작한 경기에는 영향이 없다', async () => {
  const t = await boot();
  try {
    const { admin, A, B, ta, tb, m, pin } = await volleySetup(t, undefined, undefined);
    await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin } });
    await t.call('POST', `/api/matches/${m.id}/start`, { token: ta });
    const saved = JSON.parse(JSON.stringify(t.app.store.data.matches.find((x) => x.id === m.id).sim));

    assert.equal((await t.call('PATCH', `/api/admin/players/${A.id}`, { body: { roster: strong } })).status, 401);
    assert.equal((await t.call('PATCH', `/api/admin/players/${A.id}`, { admin, body: { roster: { S: {}, L: {}, WS: {} } } })).json.code, 'bad_roster');
    assert.equal((await t.call('PATCH', `/api/admin/players/${A.id}`, { admin, body: { roster: strong } })).status, 200);

    // 프로필은 현재 능력치(레벨 반영)를 보여 줘요. 기본 선수는 레벨 progression.START_LEVEL로 시작해요.
    // (v15: 기본 선수의 1스텝 능력치 특성 보너스도 실효 능력치에 들어가므로, 그 사람의 실제 선수 특성을 그대로 써서 계산해요.)
    const athletesLib = require('../src/athletes');
    const lvRoster = (r, who) => {
      const o = {};
      const owner = t.app.store.data.players.find((p) => p.id === who.id);
      for (const pos of ['S', 'L', 'WS']) {
        const real = t.app.store.data.athletes.find((x) => x.id === owner.lineup[pos]);
        o[pos] = athletesLib.effectiveStats(Object.assign({}, real, { potentialStats: r[pos], level: require('../src/progression').START_LEVEL }));
      }
      return o;
    };
    const prof = (await t.call('GET', `/api/players/${A.id}`)).json;
    assert.equal(prof.roster.WS.attack, lvRoster(strong, A).WS.attack);
    assert.equal(prof.roster.L.hpMax, V.hpMax(lvRoster(strong, A).L));
    assert.equal(prof.roster.WS.grade, 'C', '프로필 로스터에 등급·특성이 함께 실려요');
    assert.ok(prof.roster.WS.trait && prof.roster.WS.trait.step === 1 && prof.roster.WS.trait.kind === 'stat');
    const other = (await t.call('GET', `/api/players/${B.id}`)).json;
    assert.equal(other.roster.L.defense, lvRoster(V.defaultRoster(), B).L.defense, '바꾸지 않았으면 기본 능력치(레벨 반영)');
    assert.deepEqual(saved.rosters[0], lvRoster(V.defaultRoster(), A), '시작한 경기는 시작할 때의 능력치로 고정');
    const ov = (await t.call('GET', '/api/admin/overview', { admin })).json;
    assert.equal(ov.players.find((p) => p.id === A.id).roster.WS.attack, lvRoster(strong, A).WS.attack); // (12/14) 세터 공격력은 없앤 능력치(고정값)
  } finally { await t.close(); }
});

test('일괄 시작: 내가 신청했고 상대가 입장한 배구 경기만 한 번에 시작된다', async () => {
  const t = await boot();
  try {
    const { admin, A, ta, tb, m, pin } = await volleySetup(t, strong, weak);
    const C = await t.addPlayer(admin, '씨', weak);
    const tc = await t.login(C);
    const D = await t.addPlayer(admin, '디', weak);
    const td = await t.login(D);
    const m2 = (await t.call('POST', '/api/matches', { token: ta, body: { opponentId: C.id } })).json.match;
    const m3 = (await t.call('POST', '/api/matches', { token: td, body: { opponentId: A.id } })).json.match; // 상대가 신청한 경기
    assert.equal((await t.call('POST', `/api/matches/${m.id}/join`, { token: tb, body: { pin } })).status, 200);
    assert.equal((await t.call('POST', `/api/matches/${m2.id}/join`, { token: tc, body: { pin: m2.pin } })).status, 200);
    assert.equal((await t.call('POST', `/api/matches/${m3.id}/join`, { token: ta, body: { pin: m3.pin } })).status, 200);
    const r = await t.call('POST', '/api/matches/start-all', { token: ta });
    assert.equal(r.status, 200);
    assert.equal(r.json.started, 2);
    assert.deepEqual(r.json.matches.map((x) => x.id).sort(), [m.id, m2.id].sort());
    assert.ok(r.json.matches.every((x) => x.sim));
    assert.equal((await t.call('POST', '/api/matches/start-all', { token: ta })).json.started, 0);
    assert.equal((await t.call('POST', `/api/matches/${m3.id}/start`, { token: td })).status, 200);
  } finally { await t.close(); }
});

test('코덱스: 코스믹 마켓 S급은 일반 상점 선수와 분리해 반환한다', async () => {
  const t = await boot();
  try {
    const codex = await t.call('GET', '/api/codex');
    assert.equal(codex.status, 200);
    assert.deepEqual(codex.json.cosmic.map((l) => l.traitKey).sort(), ['comet_ex', 'event_horizon', 'gravity_set']);
    assert.ok(codex.json.cosmic.every((cosmic) => !codex.json.s.some((normal) => normal.traitKey === cosmic.traitKey)));
  } finally { await t.close(); }
});
