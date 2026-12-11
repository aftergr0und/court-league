'use strict';
// 7단계: 경기 결과 화면 API(/api/matches/:id/summary)와 훈련 설정 노출.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp } = require('../src/server');
const cfg = require('../src/config');

async function boot() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-summary-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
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
  const admin = (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
  const addUser = async (name) => {
    const r = (await call('POST', '/api/admin/players', { admin, body: { name } })).json;
    const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
    return { id: r.player.id, token, lineup: r.player.lineup };
  };
  const close = () => new Promise((r) => app.server.close(r));
  return { app, clock, call, admin, addUser, close };
}

async function playMatch(t) {
  const A = await t.addUser('에이'), B = await t.addUser('비'), C = await t.addUser('씨');
  // 성장이 보이도록 레벨을 낮춰 둡니다(관리자가 만든 기본 선수단은 레벨 50).
  for (const a of t.app.store.data.athletes) { a.level = 1; a.exp = 0; }
  const created = (await t.call('POST', '/api/matches', { token: A.token, body: { opponentId: B.id } })).json.match;
  await t.call('POST', `/api/matches/${created.id}/join`, { token: B.token, body: { pin: created.pin } });
  const m = (await t.call('POST', `/api/matches/${created.id}/start`, { token: A.token })).json.match;
  return { A, B, C, m };
}

test('경기 결과 화면: 끝나기 전엔 미확정, 끝나면 승패·점수·ELO·재화·선수별 기여도와 경험치를 서버 기록대로 보여 준다', async () => {
  const t = await boot();
  try {
    const { A, B, C, m } = await playMatch(t);
    const early = await t.call('GET', `/api/matches/${m.id}/summary`, { token: A.token });
    assert.equal(early.status, 200);
    assert.equal(early.json.finished, false);
    assert.equal((await t.call('GET', `/api/matches/${m.id}/summary`, { token: C.token })).status, 403, '출전하지 않은 사람은 못 봄');
    assert.equal((await t.call('GET', `/api/matches/${m.id}/summary`)).status, 401);

    t.clock.t = m.sim.endsAt + 1;
    const raw = t.app.store.data.matches.find((x) => x.id === m.id);
    for (const [who, other] of [[A, B], [B, A]]) {
      const s = (await t.call('GET', `/api/matches/${m.id}/summary`, { token: who.token })).json;
      assert.equal(s.finished, true);
      assert.equal(s.won, raw.winnerId === who.id);
      const txSum = t.app.store.data.transactions.filter((x) => x.userId === who.id && x.matchId === m.id && x.unit !== 'effort').reduce((a, x) => a + x.amount, 0);
      assert.equal(s.reward, txSum);
      assert.ok(s.reward > 0);
      assert.equal(s.effort, s.won ? cfg.EFFORT.matchWin : cfg.EFFORT.matchLoss);
      assert.equal(s.opponentEffort, s.won ? cfg.EFFORT.matchLoss : cfg.EFFORT.matchWin);
      assert.equal(s.elo.delta > 0, s.won);
      assert.equal(s.players.length, 3);
      assert.deepEqual(s.players.map((p) => p.pos), ['S', 'L', 'WS']);
      const total = s.players.reduce((a, p) => a + p.contrib, 0);
      for (const p of s.players) {
        const expected = Math.round(cfg.GROWTH.matchBaseExp + cfg.GROWTH.matchBonusExp * (total > 0 ? p.contrib / total : 0));
        assert.equal(p.exp, expected);
        const a = t.app.store.data.athletes.find((x) => x.id === p.athleteId);
        assert.equal(a.ownerId, who.id, '내 선수만 나옴');
        assert.equal(p.levelAfter, a.level);
        assert.equal(p.levelsGained, p.levelAfter - p.levelBefore);
      }
      assert.equal(s.opponentName, other === B ? '비' : '에이');
    }
    // 관리자가 무효 처리하면 결과 화면도 무효로 바뀐다
    await t.call('POST', `/api/admin/matches/${m.id}/void`, { admin: t.admin });
    const v = (await t.call('GET', `/api/matches/${m.id}/summary`, { token: A.token })).json;
    assert.equal(v.voided, true);
  } finally { await t.close(); }
});

test('훈련 등급별 비용·경험치가 화면용 규칙(/api/state)에 그대로 나온다', async () => {
  const t = await boot();
  try {
    const st = (await t.call('GET', '/api/state')).json;
    assert.deepEqual(st.rules.training, cfg.TRAINING);
    assert.deepEqual(st.rules.training.basic, { effort: 10, exp: 40 });
    assert.deepEqual(st.rules.effort, { matchWin: 25, matchLoss: 15, releaseRate: 0.25, expPerEffort: 4 });
  } finally { await t.close(); }
});
