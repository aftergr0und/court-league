'use strict';

// penetrationEngine: 공격을 받은 선수의 체력이 0일 때만, 리시브 뒤 공의 속도·방향을 바꿉니다.
// 체력이 남아 있거나 관통력이 0단계면 아무것도 바꾸지 않아요(체력 고갈 자체와 관통력 효과는 별개).

const { aim } = require('./physics');

/**
 * @param {object} args
 * @param {number} args.stage         공격한 선수의 관통력 단계(0~4)
 * @param {number} args.receiverHp    데미지를 받은 뒤 리시브한 선수의 체력
 * @param {{vx:number,vy:number}} args.incoming  리시브 직전 공의 속도 벡터
 * @param {{x:number,y:number}} args.from        리시브 지점
 * @param {{x:number,y:number}} args.setTarget   세터가 있는 지점
 * @param {{vx:number,vy:number}} args.normal    관통력이 없을 때의 리시브 후 속도 벡터
 * @param {number} args.passFlightS   일반 리시브의 비행 시간(초)
 */
function apply(cfg, { stage, receiverHp, incoming, from, setTarget, normal, passFlightS }) {
  if (!(receiverHp <= 0) || !(stage > 0)) return { applied: false, stage: 0, vec: normal };

  const P = cfg.penetration;
  const g = cfg.gravity;

  if (stage >= 4) return { applied: true, stage: 4, mode: 'passThrough', vec: incoming };

  const c = P[stage];

  if (stage === 1) {
    // 공이 높고 빠르게 튀어 오름: 세터를 향하지만 비행 시간이 길어 높이 떴다가 빠르게 떨어집니다.
    const vec = aim(from, setTarget, c.flightMs / 1000, g);
    return { applied: true, stage, mode: 'vector', vec, retain: 0, forceQuality: c.forceQuality || null, sigmaX: c.sigmaX, flightS: c.flightMs / 1000 };
  }

  // 2~3단계: 리시브 전 속도·방향을 일부 유지. 공이 매우 빠르면 더 많이 유지되어 제자리에 뜨거나 뒤로 밀립니다.
  const speed = Math.hypot(incoming.vx, incoming.vy);
  let retain = c.retain;
  if (speed > c.veryFastSpeed) retain = Math.min(0.95, retain + c.veryFastExtra);
  const mirror = { vx: incoming.vx, vy: Math.abs(incoming.vy) * P.restitution };
  const vec = {
    vx: (1 - retain) * normal.vx + retain * mirror.vx,
    vy: (1 - retain) * normal.vy + retain * mirror.vy,
  };
  return { applied: true, stage, mode: 'vector', vec, retain, forceQuality: c.forceQuality || null, sigmaX: c.sigmaX, flightS: passFlightS };
}

const STAGE_LOG = {
  1: '관통력 1단계의 영향으로 공이 높고 빠르게 튀어 올랐습니다.',
  2: '관통력 2단계의 영향으로 공의 속도가 일부 유지되었습니다.',
  3: '관통력 3단계의 영향으로 공의 속도가 유지되었습니다.',
  4: '관통력 4단계의 영향으로 리시브가 무시되었습니다.',
};

module.exports = { apply, STAGE_LOG };
