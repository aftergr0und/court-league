'use strict';

// playerMovement: 선수가 공의 낙하지점에 도달할 수 있는지 계산하고 이동을 기록합니다.
// 선수는 코트 길이 방향(x)으로만 움직입니다. 반응 시간 뒤에 출발해서, 이전 이동이 끝나기 전에는 출발하지 못해요.

// 현재 위치에서 x까지 걸리는 시간(초)
function etaSeconds(p, x) {
  return Math.abs(x - p.x) / p.speedMps;
}

// startMs(공이 맞는 순간 등)부터 반응 시간을 거쳐 x로 가는 계획. 실제로 움직이지는 않습니다.
function planMove(p, x, startMs, reactionMs = 0) {
  const beginMs = Math.max(startMs + reactionMs, p.freeAtMs || 0);
  const dist = Math.abs(x - p.x);
  return { x, dist, beginMs, arriveMs: beginMs + (dist / p.speedMps) * 1000 };
}

// 계획을 확정하고 이동 이벤트를 남깁니다.
function commitMove(ctx, p, plan) {
  if (plan.dist > 0.01) {
    ctx.emit({
      type: 'move', t: plan.beginMs, p: p.id,
      x0: Math.round(p.x * 100) / 100, x1: Math.round(plan.x * 100) / 100,
      ms: Math.round(plan.arriveMs - plan.beginMs),
    });
  }
  p.x = plan.x;
  p.freeAtMs = plan.arriveMs;
  return plan;
}

module.exports = { etaSeconds, planMove, commitMove };
