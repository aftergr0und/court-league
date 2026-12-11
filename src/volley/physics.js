'use strict';

// 공의 포물선 운동. 공 한 구간(seg)은 { t0(ms), x0, y0, vx, vy } 입니다.
// 속도는 2차원 벡터이고, 위치는 출발 후 경과 시간(초) tau로 바로 계산해요.
// 클라이언트도 같은 식으로 그리기 때문에 서버가 보낸 이벤트와 화면이 어긋나지 않습니다.

const bal = require('./balance');

function posAt(seg, tau, g = bal.gravity) {
  return { x: seg.x0 + seg.vx * tau, y: seg.y0 + seg.vy * tau - 0.5 * g * tau * tau };
}

function velAt(seg, tau, g = bal.gravity) {
  return { vx: seg.vx, vy: seg.vy - g * tau };
}

function speedOf(v) { return Math.hypot(v.vx, v.vy); }

// 높이 h를 내려오면서 지나는 시각(초). 그 높이에 닿지 않으면 null
function timeAtHeight(seg, h, g = bal.gravity) {
  const disc = seg.vy * seg.vy + 2 * g * (seg.y0 - h);
  if (disc < 0) return null;
  const tau = (seg.vy + Math.sqrt(disc)) / g;
  return tau >= 0 ? tau : null;
}

function landingTime(seg, g = bal.gravity) {
  const tau = timeAtHeight(seg, 0, g);
  return tau == null ? 0 : tau;
}

// from에서 to까지 T초에 도달하는 출발 속도
function aim(from, to, T, g = bal.gravity) {
  return { vx: (to.x - from.x) / T, vy: (to.y - from.y + 0.5 * g * T * T) / T };
}

function apexOf(seg, g = bal.gravity) {
  return seg.vy > 0 ? seg.y0 + (seg.vy * seg.vy) / (2 * g) : seg.y0;
}

// 네트 위를 지나는 높이를 확인해 네트에 걸리는지, 코트 밖으로 나가는지 판정합니다.
// 반환: { fault: null | 'net' | 'out', tauMs: 공이 멈추는 시점(ms), landingX }
function judgeFlight(seg, dir, court, g = bal.gravity) {
  const land = landingTime(seg, g);
  const landingX = seg.x0 + seg.vx * land;
  const crosses = (court.netX - seg.x0) * dir > 0;
  if (crosses) {
    const tauN = (court.netX - seg.x0) / seg.vx;
    const yN = seg.y0 + seg.vy * tauN - 0.5 * g * tauN * tauN;
    if (yN < court.netHeight) return { fault: 'net', tauMs: Math.max(0, tauN) * 1000, landingX };
  }
  if (landingX < 0 || landingX > court.length) return { fault: 'out', tauMs: land * 1000, landingX };
  return { fault: null, tauMs: land * 1000, landingX };
}

// 출발점에서 네트 위 netY를 지나 targetU 지점(바닥)에 떨어지는 포물선의 수평 속도.
// 이보다 빠르면 네트에 걸리므로, 공격 쪽은 이 속도를 넘지 않게 칩니다. 해가 없으면 Infinity.
function maxSpeedOverNet(fromY, un, ut, netY, g = bal.gravity) {
  if (!(un > 0) || !(ut > un)) return Infinity;
  const q = (netY - fromY + (fromY * un) / ut) / (un * (ut - un));
  return q > 0 ? Math.sqrt(g / (2 * q)) : Infinity;
}

module.exports = { posAt, velAt, speedOf, timeAtHeight, landingTime, aim, apexOf, judgeFlight, maxSpeedOverNet };
