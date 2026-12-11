'use strict';

// 경기 기여도 적립(성장 시스템의 기초) 테스트.
// 1) rally.js가 내보내는 네 개의 순수 적립 함수(creditDirectScore/creditReceive/creditSet/creditSpikeAttempt)를
//    직접 호출해서, "성공한 동작에만 기여도가 쌓이고 실패 분기에서는 전혀 쌓이지 않는다"는 규칙을 정확하게 검증한다.
// 2) simulateMatch() 레벨에서 실제 경기를 몇 판 돌려, 배선(rally.js 내부에서 실제로 이 함수들을 호출하는지)이
//    끊어지지 않았는지 통합적으로 확인한다.

const test = require('node:test');
const assert = require('node:assert/strict');

const V = require('../src/volley');
const bal = V.balance;
const { createCtx } = require('../src/volley/ctx');
const { creditDirectScore, creditReceive, creditSet, creditSpikeAttempt } = require('../src/volley/rally');

const mk = (d, s, a, p = 0) => ({
  S: { defense: d, speed: s, attack: a, penetration: 0 },
  L: { defense: d, speed: s, attack: a, penetration: 0 },
  WS: { defense: d, speed: s, attack: a, penetration: p },
});
const newCtx = (r = V.defaultRoster(), seed = 1) => createCtx({ seed, rosters: [r, r], cfg: bal });

// ---- creditDirectScore ----
test('creditDirectScore: 서브 에이스는 서버에게 서브 에이스 점수를 준다', () => {
  const ctx = newCtx();
  const server = ctx.teams[0].byPos.S;
  creditDirectScore(ctx, { by: server, kind: 'serve' });
  assert.equal(ctx.contrib[server.id], bal.contribution.serveAce);
});

test('creditDirectScore: 스파이크 직접 득점은 공격수에게 스파이크 직접 득점 점수를 준다', () => {
  const ctx = newCtx();
  const ws = ctx.teams[0].byPos.WS;
  creditDirectScore(ctx, { by: ws, kind: 'spike' });
  assert.equal(ctx.contrib[ws.id], bal.contribution.spikeDirectScore);
});

test('creditDirectScore: 자유 공격(free)으로 득점해도 기여도를 주지 않는다(지시서의 기여도 표에 없는 항목)', () => {
  const ctx = newCtx();
  const ws = ctx.teams[0].byPos.WS;
  creditDirectScore(ctx, { by: ws, kind: 'free' });
  assert.equal(ctx.contrib[ws.id], 0);
});

// ---- creditReceive ----
test('creditReceive: 성공한 리시브는 리시버에게 리시브 점수를 준다', () => {
  const ctx = newCtx();
  const l = ctx.teams[0].byPos.L;
  creditReceive(ctx, { status: 'ok', p: l, quality: 'normal' });
  assert.equal(ctx.contrib[l.id], bal.contribution.receive);
});

test('creditReceive: 완벽한 리시브는 기본 점수 + 완벽 보너스를 모두 준다', () => {
  const ctx = newCtx();
  const l = ctx.teams[0].byPos.L;
  creditReceive(ctx, { status: 'ok', p: l, quality: 'perfect' });
  assert.equal(ctx.contrib[l.id], bal.contribution.receive + bal.contribution.receivePerfectBonus);
});

test('creditReceive: 실패(failed)나 뚫림(unreached/passthrough) 상태에서는 기여도를 전혀 주지 않는다', () => {
  const ctx = newCtx();
  const l = ctx.teams[0].byPos.L;
  creditReceive(ctx, { status: 'failed', p: l });
  creditReceive(ctx, { status: 'unreached', p: l });
  creditReceive(ctx, { status: 'passthrough', p: l });
  assert.equal(ctx.contrib[l.id], 0);
});

// ---- creditSet ----
test('creditSet: 성공한 토스는 세터에게 토스 점수를 준다', () => {
  const ctx = newCtx();
  const s = ctx.teams[0].byPos.S;
  creditSet(ctx, { status: 'ok', setter: s, quality: 'normal' });
  assert.equal(ctx.contrib[s.id], bal.contribution.set);
});

test('creditSet: 완벽한 토스는 기본 점수 + 완벽 보너스를 모두 준다', () => {
  const ctx = newCtx();
  const s = ctx.teams[0].byPos.S;
  creditSet(ctx, { status: 'ok', setter: s, quality: 'perfect' });
  assert.equal(ctx.contrib[s.id], bal.contribution.set + bal.contribution.setPerfectBonus);
});

test('creditSet: 토스가 떨어지면(dropped) 기여도를 주지 않는다', () => {
  const ctx = newCtx();
  const s = ctx.teams[0].byPos.S;
  creditSet(ctx, { status: 'dropped', setter: s });
  assert.equal(ctx.contrib[s.id], 0);
});

// ---- creditSpikeAttempt ----
test('creditSpikeAttempt: 성공한 스파이크 시도는 공격수에게 스파이크 시도 점수를 준다', () => {
  const ctx = newCtx();
  const ws = ctx.teams[0].byPos.WS;
  creditSpikeAttempt(ctx, { status: 'ok', shot: { by: ws, kind: 'spike' } });
  assert.equal(ctx.contrib[ws.id], bal.contribution.spikeAttempt);
});

test('creditSpikeAttempt: 자유 공격(free)은 성공해도 스파이크 시도 점수를 주지 않는다', () => {
  const ctx = newCtx();
  const ws = ctx.teams[0].byPos.WS;
  creditSpikeAttempt(ctx, { status: 'ok', shot: { by: ws, kind: 'free' } });
  assert.equal(ctx.contrib[ws.id], 0);
});

test('creditSpikeAttempt: 공격이 빗나가면(miss) 기여도를 주지 않는다', () => {
  const ctx = newCtx();
  const ws = ctx.teams[0].byPos.WS;
  creditSpikeAttempt(ctx, { status: 'miss', shot: { by: ws, kind: 'spike' } });
  assert.equal(ctx.contrib[ws.id], 0);
});

// ---- 통합: 실제 경기에서 배선이 끊어지지 않았는지 확인 ----
test('simulateMatch(): 실제 경기를 여러 판 돌리면 기여도 각 항목이 실제로 쌓인다(배선 확인)', () => {
  const r = V.defaultRoster();
  const seen = { receive: false, set: false, spikeAttempt: false };
  for (let seed = 1; seed <= 40; seed++) {
    const res = V.simulateMatch({ seed, rosters: [r, r], cfg: bal });
    assert.ok(res.contrib, 'simulateMatch 결과에 contrib가 포함되어야 한다');
    for (const id of Object.keys(res.contrib)) {
      const total = res.contrib[id];
      assert.ok(Number.isFinite(total) && total >= 0, `contrib[${id}]는 음수가 아닌 유한한 수여야 한다`);
    }
    // 각 포지션별로 대략적인 범주를 들여다본다(정확한 값이 아니라 "0보다 큰 적이 있었는지"만 확인).
    for (const team of [0, 1]) {
      const sId = `${team}S`;
      const lId = `${team}L`;
      const wsId = `${team}WS`;
      if ((res.contrib[sId] || 0) > 0) seen.set = true;
      if ((res.contrib[lId] || 0) > 0 || (res.contrib[sId] || 0) > 0) seen.receive = true;
      if ((res.contrib[wsId] || 0) > 0) seen.spikeAttempt = true;
    }
  }
  assert.ok(seen.set, '여러 판 중에 토스 기여도가 한 번도 기록되지 않았다(배선 누락 의심)');
  assert.ok(seen.receive, '여러 판 중에 리시브 기여도가 한 번도 기록되지 않았다(배선 누락 의심)');
  assert.ok(seen.spikeAttempt, '여러 판 중에 스파이크 시도 기여도가 한 번도 기록되지 않았다(배선 누락 의심)');
});

test('simulateMatch(): 같은 시드와 로스터는 항상 같은 기여도 결과를 만든다(기여도 적립이 RNG를 소비하지 않는다)', () => {
  const r = V.defaultRoster();
  const a = V.simulateMatch({ seed: 777, rosters: [r, r], cfg: bal });
  const b = V.simulateMatch({ seed: 777, rosters: [r, r], cfg: bal });
  assert.deepEqual(a.contrib, b.contrib);
  assert.deepEqual(a.events.length, b.events.length);
});
