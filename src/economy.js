'use strict';

// 경제 시스템의 "순수 계산" 부분: 재화 자체의 저장 위치(db)는 모르고,
// 주어진 선수(player) 객체의 currency 필드를 바꾸고 거래 내역 한 건을 "만들어서 반환"합니다.
// 실제 db.transactions에 넣고 store.save()를 호출하는 일은 server.js가 합니다.

const cfg = require('./config');

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

// 점수차(scoreDiff) · 평균 ELO(avgElo) · 승패(won)로 보상을 계산합니다. 결과는 항상 정수입니다.
// R = baseReward × M × E × W
//   M = 1 + 0.5 × min(scoreDiff / scoreDiffMax, 1)
//   E = clamp(1 + (avgElo - eloBase) / eloScale, eloMin, eloMax)
//   W = 승리면 winMultiplier, 패배면 lossMultiplier
function computeReward({ scoreDiff, avgElo, won }, c = cfg.ECONOMY) {
  const D = Math.max(0, Number(scoreDiff) || 0);
  const M = 1 + 0.5 * Math.min(D / c.scoreDiffMax, 1);
  const E = clamp(1 + ((Number(avgElo) || 0) - c.eloBase) / c.eloScale, c.eloMin, c.eloMax);
  const W = won ? c.winMultiplier : c.lossMultiplier;
  return Math.round(c.baseReward * M * E * W);
}

// player.currency를 바꾸고, 거래 내역(아직 id는 없음 — server.js가 채움) 한 건을 반환합니다.
// amount: 양수(지급)·음수(차감) 모두 가능. allowNegative가 아니면 잔액이 0 밑으로 내려가는 요청을 거부합니다.
function applyLedger(player, opts) {
  const amount = Math.round(Number(opts.amount) || 0);
  const isEffort = opts.unit === 'effort';
  const field = isEffort ? 'effort' : 'currency';
  const before = player[field] || 0;
  const after = before + amount;
  if (!opts.allowNegative && after < 0) {
    const err = new Error(isEffort ? '노력이 부족해요.' : '재화가 부족해요.');
    err.code = isEffort ? 'insufficient_effort' : 'insufficient_funds';
    throw err;
  }
  player[field] = after;
  return Object.assign({
    userId: player.id,
    amount,
    kind: opts.kind,
    at: opts.now,
    matchId: opts.matchId || null,
    athleteId: opts.athleteId || null,
    balanceBefore: before,
    balanceAfter: after,
    note: opts.note || null,
  }, isEffort ? { unit: 'effort' } : {});
}

// 방출 시 돌려받는 노력: round(총 경험치 × releaseRate / expPerEffort). 총 경험치 = Lv1부터 현재 레벨까지 필요 경험치 합 + 보유 경험치.
function releaseEffort(athlete) {
  const progression = require('./progression');
  const lv = progression.clampLevel(athlete.level);
  let total = Math.max(0, Number(athlete.exp) || 0);
  for (let l = progression.MIN_LEVEL; l < lv; l++) total += progression.expToNext(l);
  const E = cfg.EFFORT;
  return Math.round(total * E.releaseRate / E.expPerEffort);
}

module.exports = { computeReward, applyLedger, releaseEffort };
