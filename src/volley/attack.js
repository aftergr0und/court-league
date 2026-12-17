'use strict';

// attackEngine: 서브와 스파이크가 공유하는 공 발사 계산, 윙스파이커의 공격 선택.
// 공격력은 데미지(damageOf)와 구속(수평 속도)을 따로 결정합니다.

const phys = require('./physics');
const { DIR, depthX, findRole, findAll, whoGa, who, tacticOf, traitOf, isClutch } = require('./ctx');
const stamina = require('./stamina');
const skills = require('./skills');
const cosmic = require('./cosmic');
const deepsea = require('./deepsea');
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
  const maxApex = Math.max(cfg.launch.maxApex, from.y + 0.3); // 스카이 스파이크처럼 아주 높은 타점에서는 타점 높이를 기준으로 봐요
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
    if (geo < (L.minSpeed != null ? L.minSpeed : cfg.launch.minSpeed) || apex > maxApex) continue;
    feasible += 1;
    // 특성: 스나이퍼는 체력이 가장 낮은 선수 쪽을 노려요(aimAt). 아니면 가장 받기 어려운 곳.
    const score = aimAt ? (aimAt.random ? ctx.rng.next() : -Math.abs(aimAt.x - x)) : minEta;
    if (!best || score > best.score) best = { x, score };
  }
  return (best || fallback).x;
}

/**
 * 공을 발사하고 네트·아웃 판정까지 마칩니다.
 * 구속은 공격력으로 정해지지만 네트를 넘길 수 있는 속도보다 빠르게는 치지 않고,
 * 낙하지점 오차(sigmaX)가 커서 네트에 걸리거나 밖으로 나가는 실수가 생깁니다.
 */
// opts.skill(v15 액티브): { key, speedMul, dmgMul, aimAt, blockMul, oppReceivePenalty, by } - 이번 공에만 적용되는 스킬 효과
function launch(ctx, { by, from, tMs, typeKey, kind, sigmaMul = 1, depthRange = null, skill = null, extraSpeed = 1 }) {
  const cfg = ctx.cfg;
  let L = cfg.launch[typeKey];
  // 특성: 서브 마스터는 스파이크 서브를 네트에 더 낮게 붙여(clearance) 더 빠르게 꽂아요. 구속 상한이 네트 높이로 정해지기 때문이에요.
  const scm = typeKey === 'serve_spike' ? (skill && skill.clearanceMul != null ? skill.clearanceMul : traitOf(ctx, by, 'serveClearanceMul')) : null;
  if (scm != null) L = Object.assign({}, L, { clearance: L.clearance * scm, sigmaC: (L.sigmaC || 0) * scm });
  const g = cfg.gravity;
  const team = by.team;
  const dir = DIR[team];
  const atk = (by.eff || by.stats).attack;
  sigmaMul *= tacticOf(ctx, team, 'aimSigmaMul', 1); // 팀 전술: 공격형은 범실이 늘고 수비형은 줄어요
  if (ctx.cosmic) sigmaMul *= cosmic.aimSigmaMul(ctx, team, by, tMs); // v27 태양풍: 맞바람 팀은 범실이 늘어요
  if (kind === 'serve') sigmaMul *= (traitOf(ctx, by, 'serveSigmaMul') || 1) * (skill && skill.sigmaMul || 1); // 특성: 서브 마스터(v20 액티브 서브)

  // v26 특성: 광전사 - 자신의 체력이 낮을수록 스파이크 구속·데미지가 커져요(체력 100% → berserkFull에서 최대).
  const bk = kind === 'spike' ? berserkK(ctx, by) : 0;
  const bkSpeed = bk ? 1 + (traitOf(ctx, by, 'berserkSpeed') - 1) * bk : 1;
  const minSpeed = L.minSpeed != null ? L.minSpeed : cfg.launch.minSpeed; // 세터 페인트처럼 느린 공은 종류별 하한을 씁니다
  const speedStat = Math.max(minSpeed, (L.base + L.perAttack * atk) * (kind === 'spike' ? traitOf(ctx, by, 'spikeSpeedMul') || 1 : 1) * (typeKey === 'serve_spike' ? traitOf(ctx, by, 'serveSpeedMul') || 1 : 1) * (skill && skill.speedMul || 1) * bkSpeed * extraSpeed * (ctx.cosmic && kind === 'spike' ? cosmic.spikeSpeedMul(ctx, team, by, tMs) : 1) * (ctx.deepsea && kind === 'spike' ? deepsea.spikeSpeedMul(ctx, by, tMs) : 1)); // 구속(공격력 기반, 특성: 캐논 스파이크·서브 마스터, 스카이 스파이크)
  // 특성: 스나이퍼(리워크) - 스파이크는 상대 중 지금 체력이 가장 낮은 선수를 노려요. 헌터는 반드시 그 선수를 노려요(skill.aimAt).
  let aimAt = skill && skill.aimAt || null, skillTaunt = null;
  // v26 특성: 도발 - 상대 리베로가 도발을 가졌으면 스파이크가 tauntChance 확률로 그 리베로 쪽으로 가요.
  if (!aimAt && kind === 'spike' && !(skill && skill.feint)) {
    const tl = findAll(ctx, 1 - team, 'canReceive').find((q) => traitOf(ctx, q, 'tauntChance'));
    if (tl && ctx.rng.chance(traitOf(ctx, tl, 'tauntChance'))) { aimAt = tl; skillTaunt = tl.id; }
  }
  if (!aimAt && kind === 'spike' && traitOf(ctx, by, 'ignoreChance') && ctx.rng.chance(traitOf(ctx, by, 'aimChance') || 1)) {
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
    if (L.minFlightMs) vh = Math.min(vh, Math.max(0.5, ut) / (L.minFlightMs / 1000)); // v21: 네트 바로 앞에서 짧게 넘기는 공이 0.2초 만에 곤두박질치지 않게(세터 페인트 등) 최소 체공 시간
    T = Math.max(0.5, ut) / vh;
    const vy0 = (-from.y + 0.5 * g * T * T) / T;
    const apex = vy0 > 0 ? from.y + (vy0 * vy0) / (2 * g) : from.y;
    if (geo >= minSpeed && apex <= Math.max(cfg.launch.maxApex, from.y + 0.3)) break;
    ut += 0.5;
  }
  // 스카이 스파이크: 높은 타점에서는 수평 속도만 정하면 수직 낙하 속도가 너무 커져서(200km/h 이상) 아무도 받을 수 없어요.
  // 그래서 이 스킬은 "실제 발사 구속(수평+수직)"이 speedStat이 되도록 수평 속도를 줄여요.
  if (skill && skill.capLaunch) {
    for (let v = vh; v >= 6; v -= 0.25) {
      const Tv = Math.max(0.5, ut) / v;
      if (Math.hypot(v, (-from.y + 0.5 * g * Tv * Tv) / Tv) <= speedStat) { vh = v; T = Tv; break; }
    }
  }
  // (12/13) 도깨비 방망이: 최저 구속(skill.minLaunch, m/s)을 보장해요. 같은 자리에 더 빠르게 꽂을 수 없으면(네트) 엔드라인 쪽으로 더 깊이 꽂아요.
  if (skill && skill.minLaunch && Math.hypot(vh, (-from.y + 0.5 * g * T * T) / T) < skill.minLaunch) {
    const end = dir > 0 ? cfg.court.length - 0.4 - from.x : from.x - 0.4, netY = cfg.court.netHeight + 0.3; // 거대한 도깨비의 강타는 높게 띄우는 실수가 없어요
    let best = null;
    for (let u2 = Math.max(0.5, ut); u2 <= Math.max(ut, end) + 1e-9 && !(best && best.ok); u2 += 0.25) {
      const cap = Math.min(60, phys.maxSpeedOverNet(from.y, un, u2, netY, g));
      for (let v = Math.max(4, vh); v <= cap + 1e-9; v += 0.25) {
        const Tv = u2 / v, sp = Math.hypot(v, (-from.y + 0.5 * g * Tv * Tv) / Tv);
        if (!best || sp > best.sp) best = { v, u: u2, T: Tv, sp, ok: sp >= skill.minLaunch };
        if (sp >= skill.minLaunch) break;
      }
    }
    if (best) { vh = best.v; ut = best.u; T = best.T; }
  }
  const seg = { t0: Math.round(tMs), x0: from.x, y0: from.y, vx: dir * vh, vy: (-from.y + 0.5 * g * T * T) / T };
  const flight = phys.judgeFlight(seg, dir, cfg.court, g);
  const launchSpeed = Math.hypot(seg.vx, seg.vy);
  const baseDmg = damageOf(cfg, atk, typeKey);
  // 윙스파이커 스파이크만 구속이 빠를수록 데미지가 커집니다. 서브·자유공격은 기존 데미지 그대로예요.
  let sd = kind === 'spike' ? spikeDamageOf(cfg, baseDmg, launchSpeed) : { dmg: baseDmg, bonus: 0 };
  // 스킬 데미지 배율: 스파이크 구속 상한(maxDamage)도 이번 공만 같은 배율로 커져요.
  if (kind === 'spike' && skill && skill.dmgMul && skill.dmgMul !== 1) {
    const S = cfg.damage.spikeSpeed;
    sd = spikeDamageOf({ damage: { spikeSpeed: S ? Object.assign({}, S, { maxDamage: S.maxDamage * skill.dmgMul }) : S } }, baseDmg * skill.dmgMul, launchSpeed);
  }
  // v20: 액티브 서브(서브 마스터·점프 서브 에이스)는 서브 데미지도 배율만큼 커져요.
  if (kind === 'serve' && skill && skill.dmgMul && skill.dmgMul !== 1) sd = { dmg: baseDmg * skill.dmgMul, bonus: 0 };
  // 기세(연속 득점, 지금은 배율 1)와 역전의 흐름 중인 팀은 서브·공격 데미지가 커집니다.
  let mo = ctx.momentum && ctx.momentum[team] && cfg.momentum ? cfg.momentum.dmgMul : 1;
  if (ctx.comeback && ctx.comeback[team] > 0 && cfg.comeback) mo *= cfg.comeback.dmgMul;
  if (isClutch(ctx, by)) mo *= traitOf(ctx, by, 'dmgMul') || 1; // 특성: 클러치
  if (ctx.cosmic) mo *= cosmic.dmgMul(ctx, team, by, tMs); // v27 코스믹 코트 단계·우주 기믹·우주 유영
  if (kind === 'spike') {
    mo *= traitOf(ctx, by, 'spikeDmgMul') || 1; // 특성: 파괴자
    if (ctx.deepsea) mo *= deepsea.spikeDmgMul(ctx, by, tMs); // v28 거대 오징어에 감긴 선수
    if (bk) mo *= 1 + (traitOf(ctx, by, 'berserkDmg') - 1) * bk; // v26 특성: 광전사
  }
  if (mo !== 1) { sd.dmg *= mo; sd.bonus = sd.dmg - baseDmg; }
  // v26: 카운터 토스·역습 디그는 받아 낸 공의 힘을 실어요(최소 데미지 dmgFloor).
  if (skill && skill.dmgFloor && sd.dmg < skill.dmgFloor) { sd.dmg = skill.dmgFloor; sd.bonus = sd.dmg - baseDmg; }

  const skillFields = skill ? { skill: skill.key, skillBy: skill.by || by, blockMul: skill.blockMul != null ? skill.blockMul : null, oppReceivePenalty: skill.oppReceivePenalty || 0, skillIgnore: skill.ignore || 0 } : {};
  if (skill) for (const k of ['reactAdd', 'drain', 'drainLockMs', 'feint']) if (skill[k]) skillFields[k] = skill[k]; // v26: 반응 지연(환영 페이크·역습 디그), 생명 착취
  return Object.assign({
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
    taunt: skillTaunt, // v26 도발: 이 리베로를 노린 공
    penetration: skill && skill.penetration != null ? skill.penetration : by.stats.penetration, // 도깨비 방망이(v25): 이번 공만 관통력 3(12/13 Song: 4 → 3)
  }, skillFields);
}

// v25 도깨비불: 공이 도깨비불로 변해 천천히(W.flightMs) 떨어져요. 상대가 받기 가장 어려운 곳으로, 네트·아웃 범실 없이.
// 상대는 알아채지 못해요(shot.unseen → reception이 바로 'unreached', 블로킹도 없음). 화면은 이 궤적 대신 일렁이는 불꽃 길을 그려요.
function wispify(ctx, shot, W) {
  const cfg = ctx.cfg, g = cfg.gravity, from = { x: shot.seg.x0, y: shot.seg.y0 };
  const target = chooseTarget(ctx, shot.team, from, cfg.launch.spike_normal, 8, W.depth || [2.5, 10], null);
  const T = W.flightMs / 1000;
  shot.seg = { t0: shot.seg.t0, x0: from.x, y0: from.y, vx: (target - from.x) / T, vy: (-from.y + 0.5 * g * T * T) / T };
  shot.flightMs = W.flightMs; shot.landingX = target; shot.fault = null;
  shot.launchSpeed = Math.hypot(shot.seg.vx, shot.seg.vy); shot.dmg = 0; shot.dmgBonus = 0;
  shot.unseen = true; shot.blockMul = 0;
}

// v26 광전사 강도(0~1): 체력 100%면 0, berserkFull 이하면 1
function berserkK(ctx, p) {
  const full = traitOf(ctx, p, 'berserkFull');
  if (full == null || !(p.hpMax > 0)) return 0;
  return clamp((1 - p.hp / p.hpMax) / (1 - full), 0, 1);
}

// v26 4스텝 역습 디그: 구간 중 리베로가 스파이크를 받아 내면(슬라이딩 제외) 세터에게 올리지 않고 그 자리에서 그대로 상대 빈자리로 되받아쳐요.
// 되받아친 공은 받아 낸 공 데미지의 ripMul배(최소)를 싣고, 블로킹 없이, 상대 반응이 ripReactAdd ms 늦어요. 아니면 null.
function riposte(ctx, team, rec, incoming) {
  if (!rec || rec.status !== 'ok' || rec.save || !incoming || incoming.kind !== 'spike') return null;
  const L = rec.p;
  const T = skills.active(ctx, L, 'riposte_dig', rec.contactMs);
  if (!T || rec.slide) return null;
  const skill = { key: 'riposte_dig', by: L, blockMul: 0, oppReceivePenalty: T.ripOpp, reactAdd: T.ripReactAdd, dmgFloor: (incoming.dmg || 0) * T.ripMul };
  const shot = launch(ctx, { by: L, from: { x: rec.contactX, y: Math.max(rec.contactY || 0, ctx.cfg.heights.receive) }, tMs: rec.contactMs + 1, typeKey: 'riposte', kind: 'spike', skill });
  shot.riposte = true;
  ctx.emit({ type: 'touch', t: shot.tMs, p: L.id, action: 'free', skill: 'riposte_dig', riposte: true, kmh: Math.round(shot.launchSpeed * 3.6), vx: Math.round(shot.seg.vx * 100) / 100, vy: Math.round(shot.seg.vy * 100) / 100 });
  ctx.log(shot.tMs, `역습 디그! ${whoGa(ctx, L)} 받은 공을 그대로 상대 코트로 되받아쳤습니다!`, 'trait');
  settleDefense(ctx, team, shot.tMs);
  return shot;
}

// 공격이 끝난 팀은 다음 수비를 위해 기본 위치로 돌아갑니다.
function settleDefense(ctx, team, tMs) {
  for (const p of ctx.teams[team].list) {
    const plan = planMove(p, depthX(ctx.cfg, team, ctx.cfg.depths[p.pos]), tMs, 0);
    commitMove(ctx, p, plan);
  }
}

// 상대 리시버 중 체력이 가장 낮은 선수(없으면 null)
function lowestOpp(ctx, team, t) {
  let low = null;
  for (const q of findAll(ctx, 1 - team, 'canReceive')) { stamina.sync(ctx, q, t); if (!low || q.hp < low.hp) low = q; }
  return low;
}

// v20 3스텝 윙스파이커 액티브(fx 필드): 지속형(durationMs)이면 구간 동안, 아니면 charges번의 스파이크에 효과를 줘요.
//   trigLowHp: 상대 중 체력 비율이 이 값 이하인 선수가 있을 때만 발동 / execHp: 그 비율 이하면 쿨타임과 상관없이(execGapMs 간격) 발동
function stepSpikeFx(ctx, atker, tc, contactMs, team) {
  const T = skills.defOf(ctx, atker);
  if (!T || T.kind !== 'active' || !T.fx || T.fx.serve || !atker.skill) return null;
  const F = T.fx, sk = atker.skill, key = atker.trait;
  const need = F.aim === 'low' || T.trigLowHp != null || T.execHp != null;
  const low = need ? lowestOpp(ctx, team, contactMs) : null;
  const ratio = low ? low.hp / low.hpMax : 1;
  const okTrig = T.trigLowHp == null || ratio <= T.trigLowHp;
  let fire = false;
  if (T.durationMs) {
    if (okTrig && skills.canUse(ctx, atker, key, tc)) skills.startWindow(ctx, atker, tc, { target: low ? low.id : null });
    fire = !!skills.active(ctx, atker, key, contactMs);
  } else {
    if (!(sk.charges > 0)) {
      const exec = T.execHp != null && ratio <= T.execHp && tc - (sk.lastExec == null ? -1e9 : sk.lastExec) >= (T.execGapMs || 0);
      if (exec || (okTrig && skills.canUse(ctx, atker, key, tc))) {
        if (exec) sk.lastExec = tc;
        skills.use(ctx, atker, tc, { target: low ? low.id : null, charges: T.charges || 1 });
        sk.charges = T.charges || 1;
      }
    }
    if (sk.charges > 0) { sk.charges -= 1; fire = true; }
  }
  if (!fire) return null;
  return { key, by: atker, speedMul: F.speed, dmgMul: F.dmg, blockMul: F.block, oppReceivePenalty: F.opp, strong: !!F.strong, aimAt: F.aim === 'low' ? low : null, ignore: F.ignore, feint: !!F.feint, reactAdd: F.reactAdd, drain: F.drain, drainLockMs: F.drainLockMs };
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
    const bkS = (traitOf(ctx, atker, 'berserkStrong') || 0) * berserkK(ctx, atker); // v26 광전사: 체력이 낮을수록 강타를 더 노려요(토스가 불안정해도)
    const sc = Math.min(0.97, tacticOf(ctx, team, 'strongSpikeChance', tac.strongSpikeChance) + (traitOf(ctx, atker, 'strongShift') || 0) + bkS);
    const anyToss = traitOf(ctx, atker, 'strongAnyToss') != null ? traitOf(ctx, atker, 'strongAnyToss') : bkS > 0 ? bkS : null;
    typeKey = (tossInfo.quality === 'perfect' ? ctx.rng.chance(sc) : anyToss != null && ctx.rng.chance(sc * anyToss)) ? 'spike_strong' : 'spike_normal';
  }

  // 스킬(v15, 감독 AI): 스파이크를 제대로 때릴 수 있는 토스(준비 50% 이상, 속공 아님)면 쿨타임이 끝난 액티브를 바로 써요.
  //   skillEv는 발동 시각을 토스가 올라가는 도중(타점 직전)으로 잡아서 중계 컷인이 먼저 보이게 해요.
  let skill = null, jumpY = null;
  if (kind === 'spike' && !tossInfo.quick && readiness >= 0.5) {
    const lead = tossInfo.setMs != null ? Math.max(tossInfo.setMs, tossInfo.contactMs - 700) : tossInfo.contactMs - 700;
    if (skills.canUse(ctx, atker, 'dokkaebi', lead)) {
      // v25 5스텝 도깨비 수호신: 도깨비불(아무도 모르게 떨어지는 느린 공) 또는 도깨비 방망이(거대한 도깨비의 관통력 3 강타)
      const T = cfg.traits.dokkaebi;
      const variant = ctx.rng.chance(T.wispChance) ? 'wisp' : 'club';
      skills.use(ctx, atker, lead, { variant });
      if (variant === 'club') {
        typeKey = 'spike_strong';
        skill = { key: 'dokkaebi', variant, by: atker, minLaunch: T.club.minKmh / 3.6, speedMul: T.club.speedMul, dmgMul: T.club.dmgMul, blockMul: T.club.blockMul, oppReceivePenalty: T.club.oppReceivePenalty, penetration: T.club.penetration };
      } else {
        typeKey = 'spike_normal';
        skill = { key: 'dokkaebi', variant, by: atker, blockMul: 0, wisp: T.wisp };
      }
    } else if (skills.canUse(ctx, atker, 'sky_spike', lead)) {
      const T = cfg.traits.sky_spike;
      typeKey = 'spike_strong';
      jumpY = cfg.heights.spike * T.jumpMul;
      skill = { key: 'sky_spike', by: atker, capLaunch: true, aimAt: { random: true }, speedMul: T.speedMul, dmgMul: T.dmgMul, blockMul: T.blockMul, oppReceivePenalty: T.oppReceivePenalty };
      skills.use(ctx, atker, lead, { jump: jumpY });
    } else if (skills.canUse(ctx, atker, 'hunter', lead)) {
      const T = cfg.traits.hunter;
      let aimAt = null;
      for (const q of findAll(ctx, 1 - team, 'canReceive')) { stamina.sync(ctx, q, tossInfo.contactMs); if (!aimAt || q.hp < aimAt.hp) aimAt = q; }
      typeKey = 'spike_strong';
      skill = { key: 'hunter', by: atker, dmgMul: T.dmgMul, speedMul: T.speedMul, aimAt, oppReceivePenalty: T.oppReceivePenalty, ignore: T.ignore }; // v24: 선택 필드 oppReceivePenalty(상대 리시브 성공 감점)·ignore(그 선수가 받으면 리시브 무시 확률) // v17: 구속이 데미지·리시브를 좌우해서 헌터도 구속 보정(speedMul)을 가져요
      skills.use(ctx, atker, lead, { target: aimAt ? aimAt.id : null });
    }
  } else if (tossInfo.skill === 'counter_set') {
    const T = cfg.traits.counter_set; // v26: 세터가 발동한 카운터 속공(setting.js). 받아 낸 공의 데미지를 실어요.
    skill = { key: 'counter_set', by: tossInfo.setter, blockMul: 0, oppReceivePenalty: T.counterOpp, speedMul: T.counterSpeed, dmgFloor: tossInfo.counterDmg || 0 };
  } else if (tossInfo.skill === 'zero_tempo') {
    const T = cfg.traits.zero_tempo; // 세터가 발동한 속공(setting.js). 활성화한 사람은 세터예요.
    skill = { key: 'zero_tempo', by: tossInfo.setter, blockMul: T.blockMul, oppReceivePenalty: T.oppReceivePenalty };
  }

  // 특성: 코메트 스파이크(액티브, v19) - 속공이든 아니든 스파이크 직전에 발동하면 durationMs 동안 구간이 열려서,
  // 구간 안의 모든 스파이크가 강타가 되고 구속·데미지가 커지며 상대 리시브·블로킹이 어려워져요. (스카이 스파이크처럼 높이 뛰지는 않아요)
  if (!skill && kind === 'spike') {
    const tc = Math.max(tossInfo.setMs != null ? tossInfo.setMs : 0, tossInfo.contactMs - 700);
    const ck = atker.trait === 'comet_ex' ? 'comet_ex' : 'comet_spike'; // v27 코메트 스파이크 EX(혜성EX)
    if (skills.canUse(ctx, atker, ck, tc)) skills.startWindow(ctx, atker, tc);
    const C = skills.active(ctx, atker, ck, tossInfo.contactMs);
    if (C) {
      typeKey = tossInfo.quick ? typeKey : 'spike_strong';
      skill = { key: ck, by: atker, speedMul: C.cometSpeedMul, dmgMul: C.cometDmgMul, blockMul: C.cometBlockMul, oppReceivePenalty: C.cometOppPenalty };
      // EX: 이 상태로 때린 스파이크를 세어(구간이 바뀌어도 이어서) exEvery번째마다 은빛 혜성 — 블로킹 완전 무시 + 더 강한 강타
      if (C.exEvery) {
        atker.skill.exCount = (atker.skill.exCount || 0) + 1;
        skill.cometN = ((atker.skill.exCount - 1) % C.exEvery) + 1;
        if (skill.cometN === C.exEvery) Object.assign(skill, { cometEx: true, speedMul: C.exSpeedMul, dmgMul: C.exDmgMul, blockMul: 0, oppReceivePenalty: C.exOppPenalty, penetration: C.exPenetration });
      }
    }
  }

  // v20: 3스텝 새 액티브(캐논·사냥 본능·스나이퍼 등)와 세터 구간 효과(사냥꾼의 조준)
  if (!skill && kind === 'spike') {
    const tc3 = Math.max(tossInfo.setMs != null ? tossInfo.setMs : 0, tossInfo.contactMs - 700);
    const fx = stepSpikeFx(ctx, atker, tc3, tossInfo.contactMs, team);
    if (fx) { if (fx.strong && !tossInfo.quick) typeKey = 'spike_strong'; if (fx.feint && cfg.launch.feint) typeKey = 'feint'; skill = fx; }
    else if (tossInfo.setter && tossInfo.setMs != null) {
      const sw = skills.win(ctx, tossInfo.setter, tossInfo.setMs);
      const qf = sw && tossInfo.quick && sw.wQuickDmg; // 퀵 콤비: 구간 중 속공은 빠르고 아프고 막기 어려워요
      if (sw && (sw.wAim === 'low' || qf)) skill = { key: tossInfo.setter.trait, by: tossInfo.setter, aimAt: sw.wAim === 'low' ? lowestOpp(ctx, team, tossInfo.contactMs) : null, speedMul: qf ? sw.wQuickSpeed : undefined, dmgMul: qf ? sw.wQuickDmg : undefined, blockMul: qf ? sw.wQuickBlock : undefined };
      else if (sw && sw.wAllSpeed) skill = { key: tossInfo.setter.trait, by: tossInfo.setter, speedMul: sw.wAllSpeed, blockMul: sw.wAllBlock }; // v27 그래비티 토스: 구간 중 모든 스파이크(상대 리시브 감점은 attackPenalty가 wOppPenalty로)
    }
  }

  const sigmaMul = (1 + (tossInfo.quick ? 0 : (1 - readiness) * 0.6)) * (tossInfo.quality === 'unstable' ? 1.3 : 1);
  // 스카이 스파이크: 타점이 jumpMul배 높아져요. 토스도 그 높이까지 올라가도록 다시 그려서 중계 화면이 어긋나지 않게 해요.
  // (12/13) 도깨비 방망이: 뒤쪽 먼 자리에서는 4.2m 타점으로 최저 구속을 낼 수 없어요(네트). 거대한 도깨비가 공을 더 높은 곳에서 내리치게 타점을 올려요.
  let clubY = null;
  if (skill && skill.minLaunch) {
    const un = (cfg.court.netX - tossInfo.spotX) * DIR[team], endU = (DIR[team] > 0 ? cfg.court.length - 0.4 - tossInfo.spotX : tossInfo.spotX - 0.4), g = cfg.gravity;
    for (let y = cfg.heights.spike; y <= 8 + 1e-9; y += 0.25) {
      const geo = Math.min(60, phys.maxSpeedOverNet(y, un, endU, cfg.court.netHeight + 0.3, g)), Tg = endU / geo;
      clubY = y; if (Math.hypot(geo, (-y + 0.5 * g * Tg * Tg) / Tg) >= skill.minLaunch + 0.5) break;
    }
    if (clubY <= cfg.heights.spike + 1e-9) clubY = null;
  }
  const fromY = jumpY != null ? jumpY : clubY != null ? clubY : cfg.heights.spike;
  if ((jumpY != null || clubY != null) && tossInfo.tossSeg) {
    const ts = tossInfo.tossSeg;
    const v = phys.aim({ x: ts.x0, y: ts.y0 }, { x: tossInfo.spotX, y: fromY }, (tossInfo.contactMs - ts.t0) / 1000, cfg.gravity);
    tossInfo.tossSeg = { t0: ts.t0, x0: ts.x0, y0: ts.y0, vx: v.vx, vy: v.vy };
  }
  // v26 특성: 광전사 - 스파이크를 때릴 때마다 자기 체력을 berserkCost만큼 태워요(최대 체력의 10% 아래로는 안 내려가요). 체력이 낮을수록 강해져요.
  const bCost = kind === 'spike' ? traitOf(ctx, atker, 'berserkCost') : null;
  if (bCost) {
    stamina.sync(ctx, atker, tossInfo.contactMs);
    const floor = atker.hpMax * 0.1;
    if (atker.hp > floor) { atker.hp = Math.max(floor, atker.hp - atker.hpMax * bCost); ctx.emit({ type: 'hp_all', t: tossInfo.contactMs, hp: stamina.hpSnapshot(ctx), cause: 'berserk' }); }
  }
  // v26 특성: 승부사 토스(세터) - 완벽한 토스면 구속 ×gambleSpeed·데미지 ×gambleWin, 불안정하면 데미지 ×gambleLose
  const gw = kind === 'spike' && tossInfo.setter ? traitOf(ctx, tossInfo.setter, 'gambleWin') : null;
  const gWin = gw ? tossInfo.quality === 'perfect' : null;
  const shot = launch(ctx, { by: atker, from: { x: tossInfo.spotX, y: fromY }, tMs: tossInfo.contactMs, typeKey, kind, sigmaMul, skill, extraSpeed: gWin ? traitOf(ctx, tossInfo.setter, 'gambleSpeed') || 1 : 1 });
  if (skill && skill.wisp) wispify(ctx, shot, skill.wisp);
  if (gw) { shot.dmg *= gWin ? gw : traitOf(ctx, tossInfo.setter, 'gambleLose') || 1; shot.dmgBonus = shot.dmg - shot.baseDmg; shot.gamble = gWin ? 'win' : 'lose'; }
  if (tossInfo.tempoShift) shot.tempoShift = true; // v26 템포 체인저: 템포가 바뀐 공격
  const fishOn = ctx.deepsea && kind === 'spike' ? deepsea.fishOn(ctx, team) : null; // v28 샤크: 물고기가 붙은 공은 블로킹을 뚫어요(12/17 Song)
  if (fishOn === 'whiteshark') { shot.blockMul = 0; shot.fishPierce = true; } // (12/17 Song) 블로킹 관통은 백상아리일 때만

  const text = typeKey === 'feint' ? '강타 자세에서 살짝 떨어뜨리는 페인트를' : typeKey === 'spike_quick' ? '속공 스파이크를' : typeKey === 'spike_strong' ? '강력한 스파이크를' : typeKey === 'free' ? '가볍게 넘기는 공을' : '스파이크를';
  const touch = { type: 'touch', t: shot.tMs, p: atker.id, action: kind, strong: typeKey === 'spike_strong' };
  if (typeKey === 'spike_quick') { touch.quick = true; shot.quick = true; }
  if (skill) touch.skill = skill.key;
  if (typeKey === 'feint') touch.feint = true; // v26 환영 페이크
  if (shot.gamble) touch.gamble = shot.gamble; // v26 승부사 토스
  if (skill && skill.variant) touch.variant = skill.variant; // 도깨비 수호신: 'wisp'(도깨비불) | 'club'(도깨비 방망이)
  if (skill && skill.cometN) touch.cometN = skill.cometN; // v27 코메트 스파이크 EX: 몇 번째 스파이크(4번째 = 은빛 혜성)
  if (skill && skill.cometEx) touch.cometEx = true;
  if (fishOn) touch.fish = fishOn;
  if (ctx.cosmic && ctx.cosmic[team] && ctx.cosmic[team].level) touch.cosmic = ctx.cosmic[team].level; // v27 코스믹 코트 단계(중계 연출)
  if (jumpY != null) { touch.jump = Math.round(jumpY * 100) / 100; touch.jumpMul = cfg.traits.sky_spike.jumpMul; } // 타점 높이(m)와 배율(중계용)
  if (skill && skill.aimAt && skill.aimAt.id) touch.target = skill.aimAt.id; // 헌터가 노린 선수
  if (kind === 'spike') {
    // 화면 상단 구속 표시와 타격 이펙트용(표시 전용, 판정에는 쓰지 않음)
    touch.kmh = Math.round(shot.launchSpeed * 3.6);
    touch.vx = Math.round(shot.seg.vx * 100) / 100;
    touch.vy = Math.round(shot.seg.vy * 100) / 100;
  }
  ctx.emit(touch);
  if (skill && skill.variant === 'wisp') ctx.log(shot.tMs, `도깨비불! ${who(ctx, atker)}의 공이 도깨비불로 변해 소리 없이 떠내려갑니다...`, 'trait');
  else if (skill && skill.cometEx) ctx.log(shot.tMs, `은빛 혜성! ${who(ctx, atker)}의 코메트 스파이크 EX가 블로킹을 뚫고 떨어집니다!`, 'trait');
  else if (skill && skill.variant === 'club') ctx.log(shot.tMs, `도깨비 방망이! ${who(ctx, atker)} 뒤에 거대한 도깨비가 나타나 방망이를 내리칩니다!`, 'trait');
  else ctx.log(shot.tMs, `${whoGa(ctx, atker)} ${text} ${kind === 'free' ? '보냈습니다' : '시도했습니다'}.`, 'attack');
  settleDefense(ctx, team, shot.tMs);
  return { status: 'ok', shot, readiness };
}

module.exports = { chooseTarget, launch, settleDefense, spike, riposte, who };
