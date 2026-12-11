'use strict';

// attackEngine: 서브와 스파이크가 공유하는 공 발사 계산, 윙스파이커의 공격 선택.
// 공격력은 데미지(damageOf)와 구속(수평 속도)을 따로 결정합니다.

const phys = require('./physics');
const { DIR, depthX, findRole, findAll, whoGa, who, tacticOf, traitOf, isClutch } = require('./ctx');
const stamina = require('./stamina');
const { damageOf, spikeDamageOf } = stamina;
const { planMove, commitMove } = require('./movement');

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

// 상대 코트에서 수비가 가장 늦게 닿는 지점을 후보 중에서 고릅니다.
// 포물선으로 네트를 넘어 너무 가까운 곳에 떨어뜨릴 수는 없고, 너무 높이 띄우는 공도 어색하므로
// 필요한 최소 구속을 낼 수 없거나 정점이 maxApex를 넘는 지점은 후보에서 뺍니다.
function chooseTarget(ctx, team, from, L, speedStat, depthRange, aimAt) {
  const cfg = ctx.cfg;
  const g = cfg.gravity;
  const dir = DIR[team];
  const receivers = findAll(ctx, 1 - team, 'canReceive');
  const un = (cfg.court.netX - from.x) * dir;
  let best = null;
  let fallback = null;
  let feasible = 0;
  for (let i = 0; i < cfg.tactics.targetCandidates * 4 && feasible < cfg.tactics.targetCandidates; i++) {
    const range = depthRange || cfg.tactics.targetDepth;
    const depth = ctx.rng.range(range[0], range[1]);
    const x = cfg.court.netX + dir * depth;
    let minEta = Infinity;
    for (const p of receivers) minEta = Math.min(minEta, Math.abs(p.x - x) / p.speedMps);
    const ut = un + depth;
    const geo = phys.maxSpeedOverNet(from.y, un, ut, cfg.court.netHeight + L.clearance, g);
    const vh = Math.max(4, Math.min(speedStat, geo));
    const T = ut / vh;
    const vy = (-from.y + 0.5 * g * T * T) / T;
    const apex = vy > 0 ? from.y + (vy * vy) / (2 * g) : from.y;
    if (!fallback || apex < fallback.apex) fallback = { x, apex };
    if (geo < (L.minSpeed != null ? L.minSpeed : cfg.launch.minSpeed) || apex > cfg.launch.maxApex) continue;
    feasible += 1;
    // 특성: 스나이퍼는 체력이 가장 낮은 선수 쪽을 노려요(aimAt). 아니면 가장 받기 어려운 곳.
    const score = aimAt ? -Math.abs(aimAt.x - x) : minEta;
    if (!best || score > best.score) best = { x, score };
  }
  return (best || fallback).x;
}

/**
 * 공을 발사하고 네트·아웃 판정까지 마칩니다.
 * 구속은 공격력으로 정해지지만 네트를 넘길 수 있는 속도보다 빠르게는 치지 않고,
 * 낙하지점 오차(sigmaX)가 커서 네트에 걸리거나 밖으로 나가는 실수가 생깁니다.
 */
function launch(ctx, { by, from, tMs, typeKey, kind, sigmaMul = 1, depthRange = null }) {
  const cfg = ctx.cfg;
  let L = cfg.launch[typeKey];
  // 특성: 서브 마스터는 스파이크 서브를 네트에 더 낮게 붙여(clearance) 더 빠르게 꽂아요. 구속 상한이 네트 높이로 정해지기 때문이에요.
  const scm = typeKey === 'serve_spike' ? traitOf(ctx, by, 'serveClearanceMul') : null;
  if (scm != null) L = Object.assign({}, L, { clearance: L.clearance * scm, sigmaC: (L.sigmaC || 0) * scm });
  const g = cfg.gravity;
  const team = by.team;
  const dir = DIR[team];
  const atk = by.stats.attack;
  sigmaMul *= tacticOf(ctx, team, 'aimSigmaMul', 1); // 팀 전술: 공격형은 범실이 늘고 수비형은 줄어요
  if (kind === 'serve') sigmaMul *= traitOf(ctx, by, 'serveSigmaMul') || 1; // 특성: 서브 마스터

  const minSpeed = L.minSpeed != null ? L.minSpeed : cfg.launch.minSpeed; // 세터 페인트처럼 느린 공은 종류별 하한을 씁니다
  const speedStat = Math.max(minSpeed, (L.base + L.perAttack * atk) * (kind === 'spike' ? traitOf(ctx, by, 'spikeSpeedMul') || 1 : 1) * (typeKey === 'serve_spike' ? traitOf(ctx, by, 'serveSpeedMul') || 1 : 1)); // 구속(공격력 기반, 특성: 캐논 스파이크·서브 마스터)
  // 특성: 스나이퍼(리워크) - 스파이크는 상대 중 지금 체력이 가장 낮은 선수를 노려요.
  let aimAt = null;
  if (kind === 'spike' && traitOf(ctx, by, 'ignoreChance') && ctx.rng.chance(traitOf(ctx, by, 'aimChance') || 1)) {
    for (const q of findAll(ctx, 1 - team, 'canReceive')) { stamina.sync(ctx, q, tMs); if (!aimAt || q.hp < aimAt.hp) aimAt = q; }
  }
  const target = chooseTarget(ctx, team, from, L, speedStat, depthRange || L.depth, aimAt); // L.depth(v10): 종류별 노리는 깊이(예: 스파이크 서브는 깊게)
  // 낙하지점 오차와 네트 위 여유 높이 오차를 먼저 굴리고, 그 결과에 맞는 포물선을 칩니다.
  // 여유가 음수로 나오면(공이 네트 높이 아래로 지나면) 네트에 걸리고, 낙하지점이 선 밖이면 아웃입니다.
  const actualRaw = target + dir * ctx.rng.normal(0, L.sigmaX * sigmaMul);
  const actual = dir > 0 ? Math.max(actualRaw, cfg.court.netX + 0.3) : Math.min(actualRaw, cfg.court.netX - 0.3);
  const clearance = L.clearance + ctx.rng.normal(0, (L.sigmaC || 0) * sigmaMul);
  const un = (cfg.court.netX - from.x) * dir;
  let ut = (actual - from.x) * dir;
  let vh, T;
  // 오차 때문에 너무 짧은 곳으로 떨어지면 공이 비정상적으로 높이 뜨므로, 자연스러운 궤도가 되는 곳까지 낙하지점을 밀어 줍니다.
  for (let k = 0; k < 24; k++) {
    const geo = phys.maxSpeedOverNet(from.y, un, ut, cfg.court.netHeight + clearance, g);
    vh = Math.max(4, Math.min(speedStat, geo));
    T = Math.max(0.5, ut) / vh;
    const vy0 = (-from.y + 0.5 * g * T * T) / T;
    const apex = vy0 > 0 ? from.y + (vy0 * vy0) / (2 * g) : from.y;
    if (geo >= minSpeed && apex <= cfg.launch.maxApex) break;
    ut += 0.5;
  }
  const seg = { t0: Math.round(tMs), x0: from.x, y0: from.y, vx: dir * vh, vy: (-from.y + 0.5 * g * T * T) / T };
  const flight = phys.judgeFlight(seg, dir, cfg.court, g);
  const launchSpeed = Math.hypot(seg.vx, seg.vy);
  const baseDmg = damageOf(cfg, atk, typeKey);
  // 윙스파이커 스파이크만 구속이 빠를수록 데미지가 커집니다. 서브·자유공격은 기존 데미지 그대로예요.
  const sd = kind === 'spike' ? spikeDamageOf(cfg, baseDmg, launchSpeed) : { dmg: baseDmg, bonus: 0 };
  // 기세(연속 득점, 지금은 배율 1)와 역전의 흐름 중인 팀은 서브·공격 데미지가 커집니다.
  let mo = ctx.momentum && ctx.momentum[team] && cfg.momentum ? cfg.momentum.dmgMul : 1;
  if (ctx.comeback && ctx.comeback[team] > 0 && cfg.comeback) mo *= cfg.comeback.dmgMul;
  if (isClutch(ctx, by)) mo *= traitOf(ctx, by, 'dmgMul') || 1; // 특성: 클러치
  if (kind === 'spike') {
    mo *= traitOf(ctx, by, 'spikeDmgMul') || 1; // 특성: 파괴자
  }
  if (mo !== 1) { sd.dmg *= mo; sd.bonus = sd.dmg - baseDmg; }

  return {
    by, team, kind, typeKey, seg,
    tMs: seg.t0,
    fault: flight.fault,
    flightMs: flight.tauMs,
    landingX: flight.landingX,
    launchSpeed,
    speedStat,
    baseDmg,
    dmg: sd.dmg,
    dmgBonus: sd.bonus,
    momentum: mo !== 1,
    comeback: !!(ctx.comeback && ctx.comeback[team] > 0),
    penetration: by.stats.penetration,
  };
}

// 공격이 끝난 팀은 다음 수비를 위해 기본 위치로 돌아갑니다.
function settleDefense(ctx, team, tMs) {
  for (const p of ctx.teams[team].list) {
    const plan = planMove(p, depthX(ctx.cfg, team, ctx.cfg.depths[p.pos]), tMs, 0);
    commitMove(ctx, p, plan);
  }
}

/**
 * 토스를 받아 윙스파이커가 공격합니다.
 * @param tossInfo 세터가 올린 토스 정보({ spotX, contactMs, quality })
 * @param anchorMs 상대가 공격한 시각(이때부터 공격 위치로 이동 시작)
 */
function spike(ctx, team, tossInfo, anchorMs) {
  const cfg = ctx.cfg;
  const atker = findRole(ctx, team, 'canAttack');
  const plan = planMove(atker, tossInfo.spotX, anchorMs, cfg.roles[atker.pos].reactionMs);
  const spare = tossInfo.contactMs - cfg.timing.spikeApproachMs - plan.arriveMs;
  commitMove(ctx, atker, plan);

  if (spare < 0) {
    ctx.log(tossInfo.contactMs, `${whoGa(ctx, atker)} 토스를 따라가지 못했습니다.`, 'fault');
    return { status: 'miss', atker };
  }

  const readiness = clamp(spare / cfg.timing.readySpareMs, 0, 1);
  const tac = cfg.tactics;
  let typeKey;
  let kind = 'spike';
  if (tossInfo.quick && cfg.launch.spike_quick) typeKey = 'spike_quick'; // 속공: 이미 뛰어올라 있어서 바로 때려요
  else if (readiness < tac.freeBallBelowReadiness) { typeKey = 'free'; kind = 'free'; }
  else {
    // 특성: 파괴자는 강타 확률이 오르고, 토스가 불안정해도 (strongAnyToss배 확률로) 강타를 노려요.
    const sc = Math.min(0.97, tacticOf(ctx, team, 'strongSpikeChance', tac.strongSpikeChance) + (traitOf(ctx, atker, 'strongShift') || 0));
    const anyToss = traitOf(ctx, atker, 'strongAnyToss');
    typeKey = (tossInfo.quality === 'perfect' ? ctx.rng.chance(sc) : anyToss != null && ctx.rng.chance(sc * anyToss)) ? 'spike_strong' : 'spike_normal';
  }

  const sigmaMul = (1 + (tossInfo.quick ? 0 : (1 - readiness) * 0.6)) * (tossInfo.quality === 'unstable' ? 1.3 : 1);
  const shot = launch(ctx, { by: atker, from: { x: tossInfo.spotX, y: cfg.heights.spike }, tMs: tossInfo.contactMs, typeKey, kind, sigmaMul });

  const text = typeKey === 'spike_quick' ? '속공 스파이크를' : typeKey === 'spike_strong' ? '강력한 스파이크를' : typeKey === 'free' ? '가볍게 넘기는 공을' : '스파이크를';
  const touch = { type: 'touch', t: shot.tMs, p: atker.id, action: kind, strong: typeKey === 'spike_strong' };
  if (typeKey === 'spike_quick') { touch.quick = true; shot.quick = true; }
  if (kind === 'spike') {
    // 화면 상단 구속 표시와 타격 이펙트용(표시 전용, 판정에는 쓰지 않음)
    touch.kmh = Math.round(shot.launchSpeed * 3.6);
    touch.vx = Math.round(shot.seg.vx * 100) / 100;
    touch.vy = Math.round(shot.seg.vy * 100) / 100;
  }
  ctx.emit(touch);
  ctx.log(shot.tMs, `${whoGa(ctx, atker)} ${text} ${kind === 'free' ? '보냈습니다' : '시도했습니다'}.`, 'attack');
  settleDefense(ctx, team, shot.tMs);
  return { status: 'ok', shot, readiness };
}

module.exports = { chooseTarget, launch, settleDefense, spike, who };
