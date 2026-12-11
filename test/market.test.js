'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');
const market = require('../src/market');
const athletes = require('../src/athletes');

/* ---------------- 순수 함수(src/market.js) ---------------- */

const baseInput = (over = {}) => Object.assign({
  id: 'mk_1', name: '이도현', story: '빠른 판단력과 안정적인 토스가 장점이다.', position: 'S',
  price: 300, potentialStats: { defense: 150, speed: 180, attack: 120, penetration: 0 }, createdAt: 1,
}, over);

test('시장 등록: 잠재 능력치 0과 200, 관통력 0과 4는 그대로 들어간다', () => {
  const lo = market.makeListing(baseInput({ potentialStats: { defense: 0, speed: 0, attack: 0, penetration: 0 } }));
  assert.ok(!lo.error, lo.error);
  assert.deepEqual(lo.listing.potentialStats, { defense: 0, speed: 0, attack: 0, penetration: 0 });
  const hi = market.makeListing(baseInput({ potentialStats: { defense: 200, speed: 200, attack: 200, penetration: 4 } }));
  assert.ok(!hi.error, hi.error);
  assert.deepEqual(hi.listing.potentialStats, { defense: 200, speed: 200, attack: 200, penetration: 4 });
  assert.equal(hi.listing.status, 'on_sale');
  assert.equal(hi.listing.level, cfg.MARKET.defaultLevel);
});

test('시장 등록: 범위를 벗어난 능력치·관통력·가격·포지션은 거부한다(잘라 내지 않음)', () => {
  for (const ps of [
    { defense: 201, speed: 100, attack: 100, penetration: 0 },
    { defense: -1, speed: 100, attack: 100, penetration: 0 },
    { defense: 100, speed: 100.5, attack: 100, penetration: 0 },
    { defense: 100, speed: 100, attack: 100, penetration: 5 },
    { defense: 100, speed: 100, penetration: 0 },
  ]) {
    assert.ok(market.makeListing(baseInput({ potentialStats: ps })).error, JSON.stringify(ps));
  }
  assert.ok(market.makeListing(baseInput({ price: -1 })).error);
  assert.ok(market.makeListing(baseInput({ price: 'abc' })).error);
  assert.ok(market.makeListing(baseInput({ price: cfg.MARKET.priceMax + 1 })).error);
  assert.ok(market.makeListing(baseInput({ position: 'MB' })).error);
  assert.ok(market.makeListing(baseInput({ name: '   ' })).error);
  assert.ok(market.makeListing(baseInput({ level: 51 })).error);
});

test('시장 수정: 판매 중 ↔ 판매 중지만 가능하고, 판매 완료는 직접 정하거나 되돌릴 수 없다', () => {
  const l = market.makeListing(baseInput()).listing;
  const paused = market.updateListing(l, { status: 'paused' }, 2);
  assert.equal(paused.listing.status, 'paused');
  assert.equal(l.status, 'on_sale', '원본은 그대로');
  assert.equal(market.updateListing(l, { status: 'sold' }, 2).code, 'sold_locked');
  const sold = Object.assign({}, l, { status: 'sold' });
  assert.equal(market.updateListing(sold, { status: 'on_sale' }, 2).code, 'sold_locked');
  assert.ok(market.updateListing(l, { price: -5 }, 2).error);
});

test('시장 매물 보기: 현재 능력치는 레벨로 계산하고 잠재 능력치와 구분된다', () => {
  const l = market.makeListing(baseInput({ level: 1 })).listing;
  const v = market.publicView(l);
  assert.deepEqual(v.potentialStats, { defense: 150, speed: 180, attack: 120, penetration: 0 });
  assert.deepEqual(v.currentStats, { defense: 75, speed: 90, attack: 60, penetration: 0 });
  assert.equal(v.soldTo, undefined, '구매자 정보는 사용자 화면에 내보내지 않음');
});

/* ---------------- 서버 통합 ---------------- */

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-market-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', now: () => clock.t });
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
  const admin = (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
  const addUser = async (name) => {
    const r = (await call('POST', '/api/admin/players', { admin, body: { name } })).json;
    const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
    return { id: r.player.id, token };
  };
  const list = async (over = {}) => (await call('POST', '/api/admin/market', { admin, body: Object.assign({
    name: '이도현', story: '빠른 판단력과 안정적인 토스가 장점이다.\n어린 시절부터 팀의 중심을 맡아왔다.', position: 'S', price: 300,
    potentialStats: { defense: 150, speed: 180, attack: 120, penetration: 1 },
  }, over) })).json.listing;
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, admin, addUser, list, close };
}

const user = (app, id) => app.store.data.players.find((p) => p.id === id);

test('시장 API: 관리자만 선수를 등록·수정할 수 있다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('유저');
    const body = { name: 'X', position: 'S', price: 10, potentialStats: { defense: 1, speed: 1, attack: 1, penetration: 0 } };
    assert.equal((await t.call('POST', '/api/admin/market', { body })).status, 401);
    assert.equal((await t.call('POST', '/api/admin/market', { body, token: u.token })).status, 401);
    const l = await t.list();
    assert.equal((await t.call('PATCH', `/api/admin/market/${l.id}`, { body: { price: 1 }, token: u.token })).status, 401);
    const bad = await t.call('POST', '/api/admin/market', { admin: t.admin, body: Object.assign({}, body, { potentialStats: { defense: 300, speed: 1, attack: 1 } }) });
    assert.equal(bad.status, 400);
    assert.equal(t.app.store.data.market.length, 1);
  } finally { await t.close(); }
});

test('시장 API: 판매 중인 선수만 목록에 보이고, 포지션으로 거를 수 있다', async () => {
  const t = await boot();
  try {
    const s = await t.list({ position: 'S' });
    const l = await t.list({ position: 'L', name: '리베로' });
    const paused = await t.list({ position: 'WS', name: '중지됨' });
    await t.call('PATCH', `/api/admin/market/${paused.id}`, { admin: t.admin, body: { status: 'paused' } });
    const all = (await t.call('GET', '/api/market')).json.listings.map((x) => x.id).sort();
    assert.deepEqual(all, [s.id, l.id].sort());
    const onlyL = (await t.call('GET', '/api/market?position=L')).json.listings;
    assert.deepEqual(onlyL.map((x) => x.id), [l.id]);
    assert.equal((await t.call('GET', `/api/market/${paused.id}`)).status, 404);
    const detail = (await t.call('GET', `/api/market/${s.id}`)).json.listing;
    assert.ok(detail.currentStats && detail.potentialStats && detail.story.includes('\n'));
  } finally { await t.close(); }
});

test('구매: 재화 차감·소유권 이전·판매 완료·거래 기록이 한 번에 이뤄진다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('구매자');
    const l = await t.list({ price: 300, level: 5 });
    const before = user(t.app, u.id).currency;
    const r = await t.call('POST', `/api/market/${l.id}/buy`, { token: u.token });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.currency, before - 300);
    const me = user(t.app, u.id);
    assert.equal(me.currency, before - 300);
    const a = t.app.store.data.athletes.find((x) => x.id === r.json.athlete.id);
    assert.equal(a.ownerId, u.id);
    assert.ok(me.ownedAthleteIds.includes(a.id));
    assert.equal(a.level, 5);
    assert.equal(a.exp, 0);
    assert.equal(a.name, '이도현');
    assert.deepEqual(a.potentialStats, { defense: 150, speed: 180, attack: 120, penetration: 1 });
    const stored = t.app.store.data.market.find((x) => x.id === l.id);
    assert.equal(stored.status, 'sold');
    assert.equal(stored.soldTo, u.id);
    assert.equal(stored.athleteId, a.id);
    const txs = t.app.store.data.transactions.filter((x) => x.userId === u.id && x.kind === 'athlete_purchase');
    assert.equal(txs.length, 1);
    assert.deepEqual([txs[0].amount, txs[0].balanceBefore, txs[0].balanceAfter, txs[0].athleteId], [-300, before, before - 300, a.id]);
    // 팔린 선수는 시장 목록에서 사라짐
    assert.equal((await t.call('GET', '/api/market')).json.listings.length, 0);
    // 내 선수 목록에 들어옴
    const mine = (await t.call('GET', '/api/me/athletes', { token: u.token })).json.athletes.map((x) => x.id);
    assert.ok(mine.includes(a.id));
  } finally { await t.close(); }
});

test('구매: 같은 선수를 두 번 살 수 없고, 다른 사람도 이미 팔린 선수는 살 수 없다(재화는 한 번만 차감)', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('첫째'), v = await t.addUser('둘째');
    const l = await t.list({ price: 100 });
    const before = user(t.app, u.id).currency;
    assert.equal((await t.call('POST', `/api/market/${l.id}/buy`, { token: u.token })).status, 200);
    const again = await t.call('POST', `/api/market/${l.id}/buy`, { token: u.token });
    assert.equal(again.status, 409);
    assert.equal(again.json.code, 'already_owned');
    const other = await t.call('POST', `/api/market/${l.id}/buy`, { token: v.token });
    assert.equal(other.status, 409);
    assert.equal(other.json.code, 'already_sold');
    assert.equal(user(t.app, u.id).currency, before - 100);
    assert.equal(user(t.app, v.id).currency, cfg.ECONOMY.startCurrency);
    assert.equal(t.app.store.data.transactions.filter((x) => x.kind === 'athlete_purchase').length, 1);
    assert.equal(t.app.store.data.athletes.filter((a) => a.name === '이도현').length, 1);
  } finally { await t.close(); }
});

test('구매: 동시에 여러 요청이 들어와도 한 명만 산다', async () => {
  const t = await boot();
  try {
    const users = [];
    for (let i = 0; i < 4; i++) users.push(await t.addUser('동시' + i));
    const l = await t.list({ price: 100 });
    const results = await Promise.all(users.flatMap((u) => [u, u]).map((u) => t.call('POST', `/api/market/${l.id}/buy`, { token: u.token })));
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    assert.equal(t.app.store.data.transactions.filter((x) => x.kind === 'athlete_purchase').length, 1);
    assert.equal(t.app.store.data.athletes.filter((a) => a.name === '이도현').length, 1);
    const spent = users.map((u) => cfg.ECONOMY.startCurrency - user(t.app, u.id).currency);
    assert.deepEqual(spent.slice().sort((a, b) => a - b), [0, 0, 0, 100]);
  } finally { await t.close(); }
});

test('구매: 판매 중지·없는 선수·잔액 부족이면 거부하고 아무것도 바뀌지 않는다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('가난');
    const pricey = await t.list({ price: cfg.ECONOMY.startCurrency + 1 });
    const paused = await t.list({ price: 1 });
    await t.call('PATCH', `/api/admin/market/${paused.id}`, { admin: t.admin, body: { status: 'paused' } });
    const athletesBefore = t.app.store.data.athletes.length;

    const poor = await t.call('POST', `/api/market/${pricey.id}/buy`, { token: u.token });
    assert.equal(poor.status, 409);
    assert.equal(poor.json.code, 'insufficient_funds');
    const p = await t.call('POST', `/api/market/${paused.id}/buy`, { token: u.token });
    assert.equal(p.status, 409);
    assert.equal(p.json.code, 'not_on_sale');
    assert.equal((await t.call('POST', '/api/market/mk_nope/buy', { token: u.token })).status, 404);
    assert.equal((await t.call('POST', `/api/market/${pricey.id}/buy`)).status, 401, '로그인 없이는 구매 불가');

    assert.equal(user(t.app, u.id).currency, cfg.ECONOMY.startCurrency);
    assert.equal(t.app.store.data.athletes.length, athletesBefore);
    assert.equal(t.app.store.data.transactions.length, 0);
    assert.equal(t.app.store.data.market.find((x) => x.id === pricey.id).status, 'on_sale');

    // 판매를 다시 열면 살 수 있다
    await t.call('PATCH', `/api/admin/market/${paused.id}`, { admin: t.admin, body: { status: 'on_sale' } });
    assert.equal((await t.call('POST', `/api/market/${paused.id}/buy`, { token: u.token })).status, 200);
    // 팔린 매물은 판매 상태를 되돌릴 수 없다
    assert.equal((await t.call('PATCH', `/api/admin/market/${paused.id}`, { admin: t.admin, body: { status: 'on_sale' } })).status, 409);
  } finally { await t.close(); }
});

test('구매 후 관리자가 시장 원본을 고쳐도 이미 산 선수는 바뀌지 않는다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('보유자');
    const l = await t.list();
    const bought = (await t.call('POST', `/api/market/${l.id}/buy`, { token: u.token })).json.athlete;
    const edit = await t.call('PATCH', `/api/admin/market/${l.id}`, { admin: t.admin, body: {
      name: '바뀐 이름', story: '바뀐 이야기', price: 9999, potentialStats: { defense: 1, speed: 2, attack: 3, penetration: 4 },
    } });
    assert.equal(edit.status, 200, JSON.stringify(edit.json));
    assert.equal(edit.json.listing.name, '바뀐 이름');
    const a = t.app.store.data.athletes.find((x) => x.id === bought.id);
    assert.equal(a.name, '이도현');
    assert.ok(a.story.startsWith('빠른 판단력'));
    assert.deepEqual(a.potentialStats, { defense: 150, speed: 180, attack: 120, penetration: 1 });
    // 관리자 화면에서 구매자를 확인할 수 있다
    const adminList = (await t.call('GET', '/api/admin/market', { admin: t.admin })).json.listings;
    assert.equal(adminList[0].soldToName, '보유자');
    const owned = (await t.call('GET', `/api/admin/players/${u.id}/athletes`, { admin: t.admin })).json.athletes.map((x) => x.id);
    assert.ok(owned.includes(bought.id));
  } finally { await t.close(); }
});

test('선수단 편성: 산 선수를 포지션에 배치할 수 있고, 잘못된 편성은 거부한다', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('감독'), other = await t.addUser('남');
    const ws = await t.list({ name: '새 공격수', position: 'WS', potentialStats: { defense: 60, speed: 150, attack: 200, penetration: 3 }, level: 30 });
    const otherS = await t.list({ name: '남의 세터', position: 'S' });
    const boughtWs = (await t.call('POST', `/api/market/${ws.id}/buy`, { token: u.token })).json.athlete;
    const othersAthlete = (await t.call('POST', `/api/market/${otherS.id}/buy`, { token: other.token })).json.athlete;
    const cur = user(t.app, u.id).lineup;

    const put = (lineup) => t.call('PUT', '/api/me/lineup', { token: u.token, body: { lineup } });
    // 포지션 불일치(WS 선수를 S에)
    assert.equal((await put({ S: boughtWs.id, L: cur.L, WS: cur.WS })).status, 400);
    // 남의 선수
    assert.equal((await put({ S: othersAthlete.id, L: cur.L, WS: cur.WS })).status, 400);
    // 없는 선수 / 빈 자리 / 중복 배치
    assert.equal((await put({ S: 'ath_fake', L: cur.L, WS: cur.WS })).status, 400);
    assert.equal((await put({ S: cur.S, L: cur.L })).status, 400);
    assert.equal((await put({ S: cur.S, L: cur.S, WS: cur.WS })).status, 400);
    assert.deepEqual(user(t.app, u.id).lineup, cur, '실패하면 편성은 그대로');
    assert.equal((await t.call('PUT', '/api/me/lineup', { body: { lineup: cur } })).status, 401);

    const ok = await put({ S: cur.S, L: cur.L, WS: boughtWs.id });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(user(t.app, u.id).lineup.WS, boughtWs.id);
    const me = (await t.call('GET', '/api/me', { token: u.token })).json.me;
    assert.equal(me.lineup.WS, boughtWs.id);

    // 경기 시작 시 새 선수의 능력치·ID가 스냅샷으로 들어간다
    const created = (await t.call('POST', '/api/matches', { token: u.token, body: { opponentId: other.id } })).json.match;
    await t.call('POST', `/api/matches/${created.id}/join`, { token: other.token, body: { pin: created.pin } });
    const st = await t.call('POST', `/api/matches/${created.id}/start`, { token: u.token });
    assert.equal(st.status, 200);
    const m = t.app.store.data.matches.find((x) => x.id === created.id);
    assert.equal(m.sim.lineup.a.WS, boughtWs.id);
    const a = t.app.store.data.athletes.find((x) => x.id === boughtWs.id);
    assert.deepEqual(m.sim.rosters[0].WS, athletes.currentStats(a));
    // 시작 뒤에 편성을 바꿔도 진행 중인 경기 스냅샷은 그대로
    await put(cur);
    assert.equal(m.sim.lineup.a.WS, boughtWs.id);
  } finally { await t.close(); }
});

test('관리자: 매물 전체 수정, 판매 완료 기록 삭제(산 선수는 남음), 판매 중 매물은 삭제 불가', async () => {
  const t = await boot();
  try {
    const u = await t.addUser('구매자');
    const a = await t.list({ price: 100 });
    const ed = await t.call('PATCH', `/api/admin/market/${a.id}`, { admin: t.admin, body: {
      name: '새이름', position: 'WS', price: 50, level: 7, story: '바뀐 이야기',
      potentialStats: { defense: 90, speed: 91, attack: 199, penetration: 3 }, wsStyle: 'tempo', traitKey: 'sniper' } });
    assert.equal(ed.status, 200);
    const l = t.app.store.data.market.find((x) => x.id === a.id);
    assert.deepEqual([l.name, l.position, l.price, l.level, l.potentialStats.attack, l.wsStyle, l.traitKey], ['새이름', 'WS', 50, 7, 199, 'tempo', 'sniper']);
    assert.equal((await t.call('DELETE', `/api/admin/market/${a.id}`, { admin: t.admin })).status, 409);
    assert.equal((await t.call('DELETE', `/api/admin/market/${a.id}`, { token: u.token })).status, 401);
    assert.equal((await t.call('POST', `/api/market/${a.id}/buy`, { token: u.token })).status, 200);
    const b = await t.list({ name: '중지', price: 10 });
    await t.call('PATCH', `/api/admin/market/${b.id}`, { admin: t.admin, body: { status: 'paused' } });
    assert.equal((await t.call('DELETE', `/api/admin/market/${b.id}`, { admin: t.admin })).status, 200);
    const c = (await t.call('POST', '/api/admin/market/clear-sold', { admin: t.admin })).json;
    assert.equal(c.removed, 1);
    assert.equal(t.app.store.data.market.length, 0);
    assert.ok(user(t.app, u.id).ownedAthleteIds.some((id) => t.app.store.data.athletes.find((x) => x.id === id && x.name === '새이름')));
  } finally { await t.close(); }
});
