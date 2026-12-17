'use strict';

// blockEngine(v8): 상대 스파이크가 네트를 넘는 순간, 네트 앞의 세터가 뛰어올라 막을 수 있어요.
//   stuff(킬 블록): 공이 공격 팀 코트로 그대로 떨어져 블로킹 팀 득점
//   soft(유효 블록): 손에 맞고 느려진 공이 블로킹 팀 코트로 떠서 리시브하기 쉬워짐(데미지도 줄어요)
//   out(블록 아웃): 손에 맞고 밖으로 튕겨 나가 공격 팀 득점
// 수치는 balance.block. 세터가 네트 근처에 서 있고(이동 중이 아니어야 함) 공이 손이 닿는 높이로 지나갈 때만 시도해요.

const phys = require('./physics');
const { DIR, findRole, whoGa, traitOf } = require('./ctx');
const { damageOf } = require('./stamina');
const skills = require('./skills');

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
function lerp(a, b, f) { return a + (b - a) * f; }

// 블로킹 시도 판정. 시도하지 않으면 null, 시도해서 손에 닿았으면 { result, blocker, tMs, x, y }.
function tryBlock(ctx, defTeam, shot) {
  const cfg = ctx.cfg, B = cfg.block, g = cfg.gravity;
  if (!B || shot.kind !== 'spike' || shot.fault) return null;
  if (shot.blockMul === 0 && !shot.fishPierce) return null; // 제로 템포: 블로킹 시도 자체를 못 해요
  const blocker = findRole(ctx, defTeam, B.role || 'canSet');
  if (!blocker) return null;
  const netX = cfg.court.netX, seg = shot.seg;
  if (!(seg.vx !== 0)) return null;
  const tau = (netX - seg.x0) / seg.vx;
  if (!(tau > 0)) return null;
  const tMs = seg.t0 + tau * 1000;
  const y = phys.posAt(seg, tau, g).y;
  // 블로커가 네트 근처에 있고, 그 시각에 이동을 마쳤어야 해요.
  if (Math.abs(blocker.x - netX) > B.maxDist || (blocker.freeAtMs || 0) > tMs - B.readyMs) return null;
  const fs = (k) => clamp(((blocker.eff || blocker.stats)[k] - cfg.stats.min) / (cfg.stats.max - cfg.stats.min), 0, 1.5);
  const reach = cfg.court.netHeight + lerp(B.reach[0], B.reach[1], fs('speed'));
  if (y > reach) return null; // 손 위로 지나가는 공
  // v28 샤크(12/17 Song): 물고기 공은 블로킹을 뚫어요. 블로커가 막으러 뛰었고 평소라면 손에 닿았을 공만 '블로킹 관통'으로 남겨요.
  //   손에 닿았을지는 평소 확률로 따지되, 경기 난수(ctx.rng)는 쓰지 않아요(시각으로 만든 고정 값) → 다른 결과는 그대로예요.
  if (shot.fishPierce) {
    const fs0 = (k) => clamp(((blocker.eff || blocker.stats)[k] - cfg.stats.min) / (cfg.stats.max - cfg.stats.min), 0, 1.5);
    let pc = lerp(B.chance[0], B.chance[1], fs0('defense'));
    if (shot.quick) pc *= B.quickMul;
    if (shot.typeKey === 'spike_strong') pc *= B.strongMul;
    pc *= traitOf(ctx, blocker, 'blockMul') || 1;
    const bw0 = skills.win(ctx, blocker, tMs); if (bw0 && bw0.wBlockMul) pc *= bw0.wBlockMul;
    const sbm0 = shot.by ? traitOf(ctx, shot.by, 'spikeBlockMul') : null; if (sbm0 != null) pc *= sbm0;
    const h = Math.sin(Math.round(tMs) * 12.9898 + 78.233) * 43758.5453, roll = h - Math.floor(h);
    if (roll < pc) { // 관통: 백상아리는 블로킹을 물어뜯고 사라져요(상대에게 옮겨 붙지 않아요)
      ctx.emit({ type: 'deepsea', phase: 'pierce', t: Math.round(tMs), p: blocker.id, team: defTeam, y: Math.round(y * 100) / 100 });
      if (ctx.deepsea) ctx.deepsea.fish = null;
    }
    return null;
  }
  let chance = lerp(B.chance[0], B.chance[1], fs('defense'));
  if (shot.quick) chance *= B.quickMul; // 속공은 따라 뛰기 어려워요
  if (shot.typeKey === 'spike_strong') chance *= B.strongMul;
  chance *= traitOf(ctx, blocker, 'blockMul') || 1; // (예전 패시브 철벽 값)
  // v20 특성: 철벽(액티브) - 블로킹을 시도할 수 있는 순간 쿨타임이 끝났으면 구간을 열어요(durationMs 동안 블로킹 확률·킬 블록 확률 상승).
  const TB = ctx.cfg.traits && blocker.trait ? ctx.cfg.traits[blocker.trait] : null;
  if (TB && TB.kind === 'active' && TB.blockWin && skills.canUse(ctx, blocker, blocker.trait, tMs)) skills.startWindow(ctx, blocker, tMs, { target: shot.by ? shot.by.id : null });
  const bw = skills.win(ctx, blocker, tMs);
  if (bw && bw.wBlockMul) chance *= bw.wBlockMul;
  if (shot.blockMul != null) chance *= shot.blockMul; // 스카이 스파이크 등 이번 공만 블로킹이 어려워져요
  const sbm = shot.by ? traitOf(ctx, shot.by, 'spikeBlockMul') : null; // v27 공격수 패시브: 스파이크가 막히기 어려워요(코스믹 보스)
  if (sbm != null) chance *= sbm;
  if (!ctx.rng.chance(chance)) return null;
  // 손에 닿았을 때 결과
  const stuff = lerp(B.stuff[0], B.stuff[1], fs('defense')) + (bw && bw.wStuffAdd || 0);
  const r = ctx.rng.next();
  const result = r < stuff ? 'stuff' : r < stuff + B.outChance ? 'out' : 'soft';
  return { result, blocker, tMs: Math.round(tMs), x: netX, y: Math.max(cfg.court.netHeight + 0.1, y) };
}

// 블록 결과를 이벤트로 남기고, 다음 진행을 알려 줍니다.
//   { end: true, scorer, reason, seg, landMs } 이거나, 유효 블록이면 { end: false, shot }(블로킹 팀이 받을 공)
function applyBlock(ctx, defTeam, attTeam, shot, blk) {
  const cfg = ctx.cfg, g = cfg.gravity, B = cfg.block;
  const dirAtt = DIR[attTeam];
  ctx.emit({ type: 'touch', t: blk.tMs, p: blk.blocker.id, action: 'block', result: blk.result });
  if (blk.result === 'stuff') {
    const seg = { t0: blk.tMs, x0: blk.x - dirAtt * 0.15, y0: blk.y, vx: -dirAtt * B.stuffSpeed, vy: -1.5 };
    const landMs = seg.t0 + phys.landingTime(seg, g) * 1000;
    ctx.log(blk.tMs, `${whoGa(ctx, blk.blocker)} 블로킹으로 스파이크를 막아 냈습니다! (킬 블록)`, 'attack');
    return { end: true, scorer: defTeam, reason: 'block', seg, landMs };
  }
  if (blk.result === 'out') {
    const seg = { t0: blk.tMs, x0: blk.x + dirAtt * 0.15, y0: blk.y, vx: dirAtt * (B.outVx || 9), vy: B.outVy != null ? B.outVy : 5 }; // (12/14) 블록 아웃 공이 조금 더 빨리 떨어져요
    const landMs = seg.t0 + phys.landingTime(seg, g) * 1000;
    ctx.log(blk.tMs, `공이 ${whoGa(ctx, blk.blocker)} 손에 맞고 밖으로 나갔습니다. (블록 아웃)`, 'fault');
    return { end: true, scorer: attTeam, reason: 'block_out', seg, landMs };
  }
  // 유효 블록: 느려진 공이 블로킹 팀 코트 안쪽으로 떠올라요. 공격 데미지는 softDmgMul배로 줄어요.
  const seg = { t0: blk.tMs, x0: blk.x + dirAtt * 0.15, y0: blk.y, vx: dirAtt * B.softSpeed, vy: B.softVy };
  const flight = phys.judgeFlight(seg, dirAtt, cfg.court, g);
  ctx.log(blk.tMs, `${whoGa(ctx, blk.blocker)} 블로킹으로 공의 힘을 뺐습니다. (유효 블록)`, 'receive');
  const dmg = Math.max(damageOf(cfg, 0, 'free'), shot.dmg * B.softDmgMul);
  return {
    end: false,
    shot: Object.assign({}, shot, {
      kind: 'block', typeKey: 'free', seg, tMs: seg.t0, fault: null, flightMs: flight.tauMs, landingX: flight.landingX,
      launchSpeed: Math.hypot(seg.vx, seg.vy), dmg, dmgBonus: 0, penetration: 0, quick: false, float: false, blocked: true,
      skill: null, skillBy: null, blockMul: null, oppReceivePenalty: 0,
    }),
  };
}

module.exports = { tryBlock, applyBlock };
