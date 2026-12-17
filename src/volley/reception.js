'use strict';

// receptionEngine: 리시브할 선수 선정 → 이동 → 리시브 판정 → 체력 감소 → 관통력 → 리시브 품질.
// 리시브 성공 여부와 품질(완벽/불안정)은 따로 굴립니다.

const phys = require('./physics');
const penetration = require('./penetration');
const stamina = require('./stamina');
const { DIR, depthX, findRole, findAll, whoGa, who, traitOf, isClutch } = require('./ctx');
const skills = require('./skills');
const cosmic = require('./cosmic');
const deepsea = require('./deepsea');
const { planMove, commitMove } = require('./movement');

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
const r1 = (n) => Math.round(n * 10) / 10;

const lerp = (a, b, f) => a + (b - a) * f;
// v28: 타이달 디그EX(tidal_ex)는 타이달 디그와 같은 구간 효과를 써요(수치만 더 강해요).
const tdigOf = (ctx, p, t) => skills.active(ctx, p, 'tidal_dig', t) || skills.active(ctx, p, 'tidal_ex', t);

// 리베로 민첩성(0~1로 환산). 민첩성이 없는 선수(리베로가 아님)는 null.
function agilityF(ctx, p) {
  const a = (p.eff || p.stats) && (p.eff || p.stats).agility;
  return a == null ? null : clamp(a / ctx.cfg.stats.max, 0, 1.5);
}
// 반응 시간(ms): 역할 기본값 × 민첩성 배율(민첩성 100이면 1배)
function reactionOf(ctx, p, t) {
  const tdig = tdigOf(ctx, p, t); // 특성: 타이달 디그·EX(구간 중)
  const base = ctx.cfg.roles[p.pos].reactionMs * (traitOf(ctx, p, 'reactMul') || 1) * (tdig ? tdig.digReactMul : 1) *(skills.buff(ctx, p, 'buffReactMul', t) || 1) * chainMul(ctx, p, 'chainReact', -1), f = agilityF(ctx, p), A = ctx.cfg.agility; // 특성: 순발력, 최후의 저항(버프 중)
  return f == null || !A ? base : base * lerp(A.reactMul[0], A.reactMul[1], f);
}
// v26 특성: 랠리 러너 - 이번 랠리에서 리시브에 성공한 횟수(p.chain, 최대 chainMax)만큼 쌓인 효과. sign -1이면 1-값(반응 배율), +1이면 값(가산).
function chainMul(ctx, p, key, sign) {
  const v = p && p.chain ? traitOf(ctx, p, key) : null;
  if (!v) return sign < 0 ? 1 : 0;
  const n = Math.min(p.chain, traitOf(ctx, p, 'chainMax') || 5);
  return sign < 0 ? Math.max(0.3, 1 - v * n) : v * n;
}
// 빠른 공 감점 배율: 민첩할수록 빠른 스파이크에도 덜 흔들립니다(민첩성 100이면 1배).
function speedPenaltyMul(ctx, p) {
  const f = agilityF(ctx, p), A = ctx.cfg.agility;
  return f == null || !A ? 1 : lerp(A.speedPenaltyMul[0], A.speedPenaltyMul[1], f);
}

// 공이 바닥에 닿기 전에 닿을 수 있는 선수 중 가장 먼저 가는 선수(리베로는 우선권)
function chooseReceiver(ctx, defTeam, contactX, fromMs, contactMs, extraReactMs = 0) {
  let best = null;
  for (const p of findAll(ctx, defTeam, 'canReceive')) {
    const role = ctx.cfg.roles[p.pos];
    const plan = planMove(p, contactX, fromMs, reactionOf(ctx, p, fromMs) + extraReactMs);
    if (ctx.deepsea) { const mm = deepsea.moveMul(ctx, p, fromMs); if (mm !== 1) plan.arriveMs = plan.beginMs + (plan.arriveMs - plan.beginMs) / mm; } // v28 모래 바닥: 느리게 움직여요 // v26: 환영 페이크·역습 디그·무회전 서브는 반응이 늦어요
    if (plan.arriveMs > contactMs) continue; // 도달 불가
    const score = plan.arriveMs - role.receive.priorityMs;
    if (!best || score < best.score) best = { p, plan, score };
  }
  return best;
}

// 관통이 실제로 일어난 직후: 공을 받은 수비 선수(체력 0)를 최대 체력의 50%로 즉시 회복하고,
// 중계 화면의 체력 막대도 바로 바뀌도록 체력 이벤트를 남깁니다.
function penetrationRecover(ctx, p, tMs) {
  const r = stamina.recoverOnPenetration(ctx, p, tMs);
  if (!r) return;
  ctx.log(tMs, `${who(ctx, p)}의 체력이 관통 후 ${Math.round(ctx.cfg.penetrationRecover * 100)}%로 회복되었습니다.`, 'stamina');
  ctx.emit({ type: 'hp_all', t: tMs, hp: stamina.hpSnapshot(ctx), cause: 'penetration' });
}

// 중계 화면용 리시브 정확도 등급(판정에는 영향 없음).
//   bad: 리시브 실패·관통 4단계 통과, 또는 세터 목표에서 reception.grade.okMaxErr(m)보다 크게 벗어남
//   perfect: 완벽한 리시브(관통 영향 없음)이고 오차가 good 범위 이내
//   good / ok: 그 밖의 성공 리시브를 세터 목표와의 오차로 나눔
function receiveGrade(cfg, quality, penApplied, passErr) {
  const G = cfg.reception.grade || { goodMaxErr: 0.6, okMaxErr: 1.5 };
  const err = Math.abs(passErr);
  if (err > G.okMaxErr) return 'bad';
  if (quality === 'perfect' && !penApplied && err <= G.goodMaxErr) return 'perfect';
  return err <= G.goodMaxErr ? 'good' : 'ok';
}

// 성공 확률과 완벽한 리시브 확률(공식은 balance.reception)
// 리베로는 민첩성에 따라 빠른 공 감점(wSpeed, wSpeedQ)이 줄거나 늘어요. slide면 슬라이딩 감점을 뺍니다.
function probabilities(ctx, p, margin, speedNorm, fatigue, opts = {}) {
  const R = ctx.cfg.reception;
  const role = ctx.cfg.roles[p.pos].receive;
  const [lo, hi] = R.clamp;
  const sm = speedPenaltyMul(ctx, p);
  const S = opts.slide ? ctx.cfg.slide : null;
  const FP = { success: 0, perfect: 0 }; // 플로터 서브(흔들리는 공)·속공(자리 잡기 전) 감점
  const fm = opts.floatMul || 1; // v26 무회전 서브: 흔들림 감점 배율
  if (opts.float && R.floatPenalty && fm !== 1) { FP.success += R.floatPenalty.success * (fm - 1); FP.perfect += R.floatPenalty.perfect * (fm - 1); }
  for (const pen of [opts.float && R.floatPenalty, opts.quick && R.quickPenalty, opts.spikeServe && R.spikeServePenalty]) if (pen) { FP.success += pen.success; FP.perfect += pen.perfect; }
  // 특성: 클러치(세트 막판 리시브 성공 보너스), 디그 장인(완벽한 리시브 보너스)는 감점을 빼는 식으로 더해요.
  if (isClutch(ctx, p)) FP.success -= traitOf(ctx, p, 'receiveBonus') || 0;
  FP.perfect -= traitOf(ctx, p, 'perfectBonus') || 0;
  const tdig = tdigOf(ctx, p, opts.t); // 특성: 타이달 디그(구간 중 완벽한 리시브 보너스)
  if (tdig) FP.perfect -= tdig.digPerfectBonus;
  FP.success -= traitOf(ctx, p, 'receiveAll') || 0; // 특성: 안정감
  FP.success -= chainMul(ctx, p, 'chainRecv', 1); // v26 특성: 랠리 러너
  FP.success -= skills.buff(ctx, p, 'buffReceiveBonus', opts.t) || 0; // 특성: 최후의 저항(버프 중)
  FP.perfect -= skills.buff(ctx, p, 'buffPerfectBonus', opts.t) || 0; // v20 특성: 철벽 디그(구간 중)
  FP.success -= (skills.buff(ctx, p, 'poachSucc', opts.t) || 0) * fatigue; // v20 특성: 밀렵꾼(구간 중 체력이 낮을수록 안정적)
  FP.perfect -= (skills.buff(ctx, p, 'poachPerf', opts.t) || 0) * fatigue;
  FP.success += opts.atkPenalty || 0; // 특성: 스나이퍼·정밀 토스·플레이메이커(공격하는 팀)
  if (ctx.cosmic) FP.success -= cosmic.recvBonus(ctx, p, opts.t); // v27 코스믹 코트 단계·블랙홀·감마선·우주 유영
  const tb = ctx.tactics && ctx.tactics[p.team] && typeof ctx.tactics[p.team].receiveBonus === 'number' ? ctx.tactics[p.team].receiveBonus : 0; // 팀 전술(수비형)
  return {
    success: clamp(R.successBase + R.wMargin * margin - R.wSpeed * sm * speedNorm - R.wFatigue * fatigue + role.successBonus + tb - FP.success - (S ? S.successPenalty : 0), lo, hi),
    perfect: clamp(R.perfectBase + R.wMarginQ * margin - R.wSpeedQ * sm * speedNorm - R.wFatigueQ * fatigue + role.perfectBonus - FP.perfect - (S ? S.perfectPenalty : 0), lo, hi),
  };
}

// 공격하는 팀의 특성이 주는 리시브 감점(스파이크만): 공격수의 스나이퍼, 세터의 정밀 토스·플레이메이커(속공일 때)
function attackPenalty(ctx, shot) {
  if (shot.kind === 'serve' && shot.by) return shot.oppReceivePenalty || 0; // v20: 액티브 서브(서브 마스터·점프 서브 에이스)
  if (shot.kind !== 'spike' || !shot.by) return 0;
  const setter = findRole(ctx, shot.team, 'canSet');
  const sw = skills.win(ctx, setter, shot.tMs); // v20: 사냥꾼·퀵 콤비 구간
  const trailing = ctx.score[1 - shot.team] - ctx.score[shot.team] >= 2;
  const v20 = (sw ? (sw.wOppPenalty || 0) + (shot.quick ? sw.wQuickOpp || 0 : 0) : 0) + (trailing ? traitOf(ctx, setter, 'trailOppPenalty') || 0 : 0) + (shot.quick ? traitOf(ctx, shot.by, 'quickOppPenalty') || 0 : 0);
  // 액티브 스킬(스카이 스파이크·제로 템포)은 이번 공만 상대 리시브 성공 확률을 깎아요(shot.oppReceivePenalty).
  const au = skills.active(ctx, setter, 'aurora_set', shot.tMs); // 특성: 오로라 토스(구간 중 우리 팀 스파이크)
  const tempo = shot.tempoShift ? traitOf(ctx, setter, 'tempoShiftOpp') || 0 : 0; // v26 특성: 템포 체인저
  const tossOpp = require('./setting').tossEff(ctx, setter, 'oppPenalty', 0); // (12/14) 세터 토스 능력치: 좋은 토스는 받기 어려운 스파이크로 이어져요
  return tossOpp + tempo + v20 + (au ? au.auroraOppPenalty : 0) +(traitOf(ctx, setter, 'teamOppReceivePenalty') || 0) +(shot.quick ? traitOf(ctx, setter, 'quickOppPenalty') || 0 : 0) + (shot.oppReceivePenalty || 0);
}

// 슬라이딩(리베로 전용, 가끔): 걸어서는 닿지 못하는 공을 몸을 던져 낮은 높이(slide.height)에서 받을 수 있는지.
// 된다면 { p, plan, contactMs, contactX, tau }(이동은 아직 확정하지 않음), 아니면 null.
// excludeId: 방금 리시브에 실패한 선수(자기 실수를 자기가 살리지는 않음)
function trySlide(ctx, defTeam, seg, fromMs, excludeId) {
  const cfg = ctx.cfg, S = cfg.slide, g = cfg.gravity;
  if (!S) return null;
  const L = findAll(ctx, defTeam, 'canReceive').find((q) => q.pos === 'L' && q.id !== excludeId);
  if (!L) return null;
  const tau = phys.timeAtHeight(seg, S.height, g);
  if (tau == null) return null;
  const contactMs = seg.t0 + tau * 1000;
  const x = phys.posAt(seg, tau, g).x;
  // 자기 코트 쪽(엔드라인 뒤 1.5m까지)으로 떨어지는 공만 쫓아갑니다.
  const depth = (cfg.court.netX - x) * DIR[defTeam];
  if (!(depth > 0.3) || depth > cfg.court.netX + 1.5) return null;
  const plan = planMove(L, x, fromMs, reactionOf(ctx, L, fromMs));
  if (plan.beginMs >= contactMs || plan.dist < (S.minDist || 0)) return null;
  const covered = ((contactMs - plan.beginMs) / 1000) * L.speedMps;
  const gap = plan.dist - covered;
  const f = agilityF(ctx, L) == null ? 0.5 : agilityF(ctx, L);
  const tdig = tdigOf(ctx, L, fromMs); // 특성: 타이달 디그(구간 중 슬라이딩 범위·확률 증가)
  if (gap > lerp(S.reach[0], S.reach[1], f) * (tdig ? tdig.digReachMul : 1)) return null;
  if (!ctx.rng.chance(Math.min(0.95, lerp(S.chance[0], S.chance[1], f) + (traitOf(ctx, L, 'slideBonus') || 0) + (tdig ? tdig.digSlideBonus : 0) + (skills.buff(ctx, L, 'buffSlideBonus', fromMs) || 0)))) return null; // 특성: 디그 장인
  // 몸을 던져 접촉 순간에 딱 도착하는 이동(걷는 속도보다 빠른 돌진)
  return { p: L, plan: { x, dist: plan.dist, beginMs: plan.beginMs, arriveMs: contactMs }, contactMs, contactX: x, tau };
}

// 낮은 높이에서 세터 쪽으로 올리는 공(슬라이딩 리시브·디그 공통)
function slidePass(ctx, defTeam, x, y, tMs, quality) {
  const cfg = ctx.cfg, g = cfg.gravity;
  const setTarget = { x: depthX(cfg, defTeam, cfg.depths.setTarget), y: cfg.heights.set };
  const flightS = (cfg.timing.passFlightMs.unstable + 150) / 1000;
  const v = phys.aim({ x, y }, setTarget, flightS, g);
  const sigma = quality === 'perfect' ? cfg.reception.passSigma.perfect : (cfg.reception.slideSigma || cfg.reception.passSigma.unstable);
  const passErr = ctx.rng.normal(0, sigma);
  return { seg: { t0: Math.round(tMs), x0: x, y0: y, vx: v.vx + passErr / flightS, vy: v.vy }, passErr };
}

// 팀원의 리시브 실패로 튄 공(seg)을 리베로가 슬라이딩으로 살리기. 시도하지 않으면 null,
// 시도했으면 { status: 'ok' | 'failed', ... }('ok'면 세터에게 가는 pass 포함).
function slideSave(ctx, defTeam, seg, failedRec) {
  const cfg = ctx.cfg, g = cfg.gravity;
  const sl = trySlide(ctx, defTeam, seg, seg.t0, failedRec && failedRec.p ? failedRec.p.id : null);
  if (!sl) return null;
  const p = sl.p;
  commitMove(ctx, p, sl.plan);
  stamina.sync(ctx, p, sl.contactMs);
  const fatigue = 1 - p.hp / p.hpMax;
  const incoming = phys.velAt(seg, sl.tau, g);
  const speed = phys.speedOf(incoming);
  const speedNorm = clamp((speed - cfg.reception.speedRef.min) / (cfg.reception.speedRef.max - cfg.reception.speedRef.min), 0, 1);
  const touchEv = { type: 'touch', t: sl.contactMs, p: p.id, action: 'receive', slide: true, save: true, dmg: 0, hp: r1(p.hp), hpMax: r1(p.hpMax), speed: r1(speed) };
  ctx.emit(touchEv);
  const prob = probabilities(ctx, p, 0, speedNorm, fatigue, { slide: true, t: sl.contactMs });
  const base = { p, contactMs: sl.contactMs, contactX: sl.contactX, contactY: cfg.slide.height, incoming, speed, slide: true, save: true };
  if (!ctx.rng.chance(prob.success)) {
    touchEv.grade = 'bad';
    ctx.log(sl.contactMs, `${whoGa(ctx, p)} 슬라이딩으로 몸을 던졌지만 공을 살리지 못했습니다.`, 'receive');
    return Object.assign({ status: 'failed', prob }, base);
  }
  const quality = ctx.rng.chance(prob.perfect) ? 'perfect' : 'unstable';
  const ps = slidePass(ctx, defTeam, sl.contactX, cfg.slide.height, sl.contactMs, quality);
  touchEv.grade = receiveGrade(cfg, quality, false, ps.passErr);
  ctx.log(sl.contactMs, `${whoGa(ctx, p)} 슬라이딩으로 몸을 던져 공을 살려 냈습니다!`, 'receive');
  return Object.assign({ status: 'ok', quality, prob, pen: { applied: false }, pass: { seg: ps.seg, quality, penetration: 0 } }, base);
}

// (12/14 블로킹 개편, Song) 블록 아웃: 블로커 손에 맞고 우리 코트 뒤쪽으로 튀는 공(seg)을 리베로가 쫓아가 몸을 던져 살려요.
//   닿는 거리·확률은 민첩성(balance.block.outSave). 살리면 세터에게 올리는 공(블로킹 터치는 터치 수에 안 쳐요),
//   못 닿으면 null, 몸을 던졌지만 놓치면 { status: 'failed' }.
function blockOutSave(ctx, defTeam, seg) {
  const cfg = ctx.cfg, O = cfg.block && cfg.block.outSave, g = cfg.gravity;
  if (!O || !cfg.slide) return null;
  const L = findAll(ctx, defTeam, 'canReceive').find((q) => q.pos === 'L');
  if (!L) return null;
  const tau = phys.timeAtHeight(seg, cfg.slide.height, g);
  if (tau == null) return null;
  const contactMs = seg.t0 + tau * 1000;
  const x = phys.posAt(seg, tau, g).x;
  const depth = (cfg.court.netX - x) * DIR[defTeam];
  if (!(depth > 0.3) || depth > cfg.court.netX + O.maxDepth) return null;
  const plan = planMove(L, x, seg.t0, reactionOf(ctx, L, seg.t0));
  if (plan.beginMs >= contactMs) return null;
  const covered = ((contactMs - plan.beginMs) / 1000) * L.speedMps;
  const f = agilityF(ctx, L) == null ? 0.5 : agilityF(ctx, L);
  if (plan.dist - covered > lerp(O.reach[0], O.reach[1], f)) return null;
  commitMove(ctx, L, { x, dist: plan.dist, beginMs: plan.beginMs, arriveMs: contactMs });
  stamina.sync(ctx, L, contactMs);
  const incoming = phys.velAt(seg, tau, g), speed = phys.speedOf(incoming);
  const touchEv = { type: 'touch', t: Math.round(contactMs), p: L.id, action: 'receive', slide: true, blockOut: true, dmg: 0, hp: r1(L.hp), hpMax: r1(L.hpMax), speed: r1(speed) };
  ctx.emit(touchEv);
  const base = { p: L, contactMs, contactX: x, contactY: cfg.slide.height, incoming, speed, slide: true, blockOut: true };
  const chance = Math.min(0.95, lerp(O.chance[0], O.chance[1], f) + (traitOf(ctx, L, 'slideBonus') || 0) * 0.5 + (skills.buff(ctx, L, 'buffSlideBonus', contactMs) || 0) * 0.5);
  if (!ctx.rng.chance(chance)) {
    touchEv.grade = 'bad';
    ctx.log(contactMs, `${whoGa(ctx, L)} 블록 아웃된 공을 쫓아 몸을 던졌지만 닿지 못했습니다.`, 'receive');
    return Object.assign({ status: 'failed' }, base);
  }
  const quality = ctx.rng.chance(0.25) ? 'perfect' : 'unstable';
  const ps = slidePass(ctx, defTeam, x, cfg.slide.height, contactMs, quality);
  touchEv.grade = receiveGrade(cfg, quality, false, ps.passErr);
  ctx.log(contactMs, `블록 아웃! ${whoGa(ctx, L)} 끝까지 쫓아가 몸을 던져 공을 살려 냈습니다!`, 'receive');
  return Object.assign({ status: 'ok', quality, pen: { applied: false }, pass: { seg: ps.seg, quality, penetration: 0 } }, base);
}

// v26 4스텝 생명 착취: 스파이크가 준 데미지의 drain배만큼 공격 팀 전원 체력 회복, 맞은 상대(상시 회복 역할)는 drainLockMs 동안 회복 중단.
function drainHeal(ctx, shot, victim, dmg, tMs) {
  const heal = dmg * shot.drain;
  for (const q of ctx.teams[shot.team].list) { stamina.sync(ctx, q, tMs); q.hp = Math.min(q.hpMax, q.hp + heal); }
  if (shot.drainLockMs && ctx.cfg.roles[victim.pos].regen && victim.regen) {
    victim.regen.lockUntilMs = Math.max(victim.regen.lockUntilMs || 0, tMs + shot.drainLockMs);
  }
  ctx.emit({ type: 'effect', t: tMs, kind: 'drain', p: victim.id, by: shot.by ? shot.by.id : null, heal: r1(heal) });
  ctx.emit({ type: 'hp_all', t: tMs, hp: stamina.hpSnapshot(ctx), cause: 'drain' });
}

function resolve(ctx, defTeam, shot) {
  const cfg = ctx.cfg;
  const g = cfg.gravity;
  const seg = shot.seg;

  let tau = phys.timeAtHeight(seg, cfg.heights.receive, g);
  if (tau == null) tau = phys.landingTime(seg, g);
  let contactMs = seg.t0 + tau * 1000;
  let contactX = phys.posAt(seg, tau, g).x;
  const windowMs = Math.max(1, contactMs - seg.t0);

  // v25 도깨비불: 상대는 공을 알아채지 못해요. 아무도 움직이지 않고 그대로 바닥에 닿아요(절대 방어·슬라이딩도 없음).
  if (shot.unseen) return { status: 'unreached', landMs: seg.t0 + phys.landingTime(seg, g) * 1000, unseen: true };

  // 0) 특성: 절대 방어(액티브) - 강타·스파이크 서브·스카이 스파이크가 날아오고, 리베로가 닿을 수 있으면(몸을 던져서라도) 발동.
  //    리베로가 직접 받으러 가서 데미지 0, 관통 무시, 리시브 성공·완벽한 품질로 받아 내요.
  let guard = null;
  if ((shot.kind === 'spike' || shot.kind === 'serve') && (shot.skill === 'sky_spike' || (cfg.penetration.strongKinds || []).includes(shot.typeKey))) {
    const lb = findAll(ctx, defTeam, 'canReceive').find((q) => q.pos === 'L');
    const tUse = Math.max(seg.t0, contactMs - 300);
    if (lb && skills.canUse(ctx, lb, 'absolute_guard', tUse)) {
      const gp = planMove(lb, contactX, seg.t0, reactionOf(ctx, lb, seg.t0));
      let ok = gp.arriveMs <= contactMs;
      if (!ok && gp.beginMs < contactMs && cfg.slide) {
        const gap = gp.dist - ((contactMs - gp.beginMs) / 1000) * lb.speedMps;
        ok = gap <= cfg.slide.reach[1];
        if (ok) gp.arriveMs = contactMs; // 몸을 던져 접촉 순간에 도착
      }
      if (ok) guard = { p: lb, plan: gp, tUse };
    }
  }

  // 0.5) 특성: 타이달 디그(액티브, v19) - 스파이크·서브가 날아오면 구간을 열어요(durationMs 동안 반응·슬라이딩·완벽한 리시브 보너스, 리시브 실패 없음).
  if (shot.kind === 'spike' || shot.kind === 'serve') {
    const lbT = findAll(ctx, defTeam, 'canReceive').find((q) => q.pos === 'L');
    if (lbT && (skills.canUse(ctx, lbT, 'tidal_dig', seg.t0) || skills.canUse(ctx, lbT, 'tidal_ex', seg.t0))) skills.startWindow(ctx, lbT, seg.t0, { target: shot.by ? shot.by.id : null });
  }

  // 1) 리시브할 선수 선정과 이동. 아무도 닿지 못하면 리베로가 가끔 슬라이딩으로 몸을 던집니다.
  let pick = guard ? { p: guard.p, plan: guard.plan, score: 0 } : chooseReceiver(ctx, defTeam, contactX, seg.t0, contactMs, (shot.reactAdd || 0) + (ctx.cosmic ? cosmic.envReactAdd(ctx, defTeam, seg.t0) : 0)); // v27 블랙홀: 공이 휘어 반응이 늦어요
  let slide = null;
  if (!pick) {
    slide = shot.kind === 'spike' ? trySlide(ctx, defTeam, seg, seg.t0, null) : null; // 슬라이딩은 스파이크에만
    if (!slide) return { status: 'unreached', landMs: seg.t0 + phys.landingTime(seg, g) * 1000 };
    pick = { p: slide.p, plan: slide.plan };
    tau = slide.tau; contactMs = slide.contactMs; contactX = slide.contactX;
  }
  const recvH = slide ? cfg.slide.height : cfg.heights.receive;
  const p = pick.p;
  commitMove(ctx, p, pick.plan);
  const margin = guard ? 1 : slide ? 0 : clamp((contactMs - pick.plan.arriveMs) / windowMs, 0, 1);
  if (guard) skills.use(ctx, p, guard.tUse, { target: shot.by ? shot.by.id : null });

  // 2) 판정에 쓸 값(데미지를 받기 전 체력 상태)
  stamina.sync(ctx, p, contactMs);
  // v20 특성: 강철 체력·철벽 디그·밀렵꾼(액티브) - 스파이크·서브를 받는 순간 쿨타임이 끝났고(trigHp가 있으면 체력 비율이 그 이하) 구간을 열어요.
  if (!guard && (shot.kind === 'spike' || shot.kind === 'serve')) {
    const TR = skills.defOf(ctx, p);
    if (TR && TR.kind === 'active' && TR.recvWin && (TR.trigHp == null || p.hp / p.hpMax <= TR.trigHp) && skills.canUse(ctx, p, p.trait, contactMs)) skills.startWindow(ctx, p, contactMs, { target: shot.by ? shot.by.id : null });
  }
  const fatigue = 1 - p.hp / p.hpMax;
  const incoming = phys.velAt(seg, tau, g);
  const speed = phys.speedOf(incoming);
  const snm = skills.buff(ctx, p, 'buffSpeedNormMul', contactMs); // v27 이벤트 호라이즌: 날아오는 공이 느려져요(빠른 공 감점 축소)
  const speedNorm = clamp((speed - cfg.reception.speedRef.min) / (cfg.reception.speedRef.max - cfg.reception.speedRef.min), 0, 1) * (snm != null ? snm : 1);

  // 3) 체력 감소
  // 슬라이딩으로 받으면 무리한 자세라 체력이 더 깎여요(balance.slide.damageMul).
  const hit = stamina.applyDamage(ctx, p, guard ? 0 : slide ? shot.dmg * (cfg.slide.damageMul || 1) : shot.dmg, contactMs);
  // grade(정확도 등급)는 아래 판정이 끝난 뒤 채웁니다(같은 이벤트 객체).
  const touchEv = {
    type: 'touch', t: contactMs, p: p.id, action: 'receive',
    dmg: r1(hit.dmg), hp: r1(hit.hpAfter), hpMax: r1(p.hpMax), speed: r1(speed),
  };
  if (slide) touchEv.slide = true;
  if (shot.taunt && shot.taunt === p.id) touchEv.taunt = true; // v26 도발에 걸려든 공을 받았어요
  if (guard) touchEv.skill = 'absolute_guard';
  ctx.emit(touchEv);
  if (guard) ctx.log(contactMs, `${whoGa(ctx, p)} 몸을 던져 ${who(ctx, shot.by)}의 공을 데미지 없이 완벽하게 받아 냈습니다!`, 'trait');
  else ctx.log(contactMs, slide ? `${whoGa(ctx, p)} 슬라이딩으로 몸을 던져 공을 받았습니다!` : `${whoGa(ctx, p)} 공을 리시브했습니다.`, 'receive');
  if (hit.justDepleted) ctx.log(contactMs, `${who(ctx, p)}의 체력이 고갈되었습니다.`, 'stamina');
  if (shot.drain && hit.dmg > 0) drainHeal(ctx, shot, p, hit.dmg, contactMs);

  const base = { p, contactMs, contactX, contactY: recvH, incoming, speed, hit, margin, slide: !!slide };

  // 관통력 너프(v10): 낮은 단계는 강타가 아니면 받아 낼 수 있고, 높은 단계는 극적인 세이브가 가능해요.
  const PC = cfg.penetration;
  let penStage = guard ? 0 : shot.penetration || 0, penForce = null; // 절대 방어: 관통력 무시
  if (hit.depleted && penStage > 0 && penStage <= (PC.weakUpTo || 0) && !(PC.strongKinds || []).includes(shot.typeKey)) {
    ctx.log(contactMs, `관통력 ${penStage}단계였지만 강타가 아니라서 ${who(ctx, p)}이(가) 버텨 냈습니다.`, 'penetration');
    penStage = 0; penForce = 'unstable';
  } else if (hit.depleted && penStage >= 3 && PC.save && PC.save[penStage]) {
    const fd = clamp(((p.eff || p.stats).defense - cfg.stats.min) / (cfg.stats.max - cfg.stats.min), 0, 1.5);
    if (ctx.rng.chance(lerp(PC.save[penStage][0], PC.save[penStage][1], fd))) {
      ctx.log(contactMs, `극적인 세이브! ${whoGa(ctx, p)} 관통력 ${penStage}단계 공을 끝까지 받아 냈습니다!`, 'penetration');
      ctx.emit({ type: 'effect', t: contactMs, kind: 'save', stage: penStage, p: p.id });
      penetrationRecover(ctx, p, contactMs);
      penStage = 0; penForce = 'unstable';
    }
  }

  // 4) 관통력 4단계는 리시브 판정과 반동 계산을 모두 건너뛰는 특수 판정
  if (hit.depleted && penStage >= 4) {
    ctx.log(contactMs, penetration.STAGE_LOG[4], 'penetration');
    ctx.emit({ type: 'effect', t: contactMs, kind: 'penetration', stage: 4, p: p.id, mode: 'passThrough' });
    penetrationRecover(ctx, p, contactMs);
    touchEv.grade = 'bad';
    return Object.assign({ status: 'passthrough', stage: 4 }, base);
  }

  // 4.5) 특성: 스나이퍼(리워크) - 스나이퍼의 스파이크를 팀에서 체력이 가장 낮은 선수가 받으면 ignoreChance 확률로 리시브가 무시돼요(득점).
  //      이벤트: effect { kind: 'sniper', p: 받은 선수, by: 스나이퍼 } + 이 리시브 touch에 sniper: true
  const snipeN = !guard && shot.kind === 'spike' && shot.by ? (shot.skillIgnore || traitOf(ctx, shot.by, 'ignoreChance')) : null; // v20: 스나이퍼는 액티브(skillIgnore)
  if (snipeN) {
    const rs = findAll(ctx, defTeam, 'canReceive');
    for (const q of rs) if (q !== p) stamina.sync(ctx, q, contactMs);
    const hpBefore = hit.hpBefore;
    if (rs.every((q) => q === p || q.hp >= hpBefore) && ctx.rng.chance(snipeN)) {
      ctx.log(contactMs, `스나이퍼! ${whoGa(ctx, shot.by)} ${who(ctx, p)}의 빈틈을 정확히 꿰뚫었습니다!`, 'trait');
      ctx.emit({ type: 'effect', t: contactMs, kind: 'sniper', p: p.id, by: shot.by.id });
      touchEv.sniper = true; touchEv.grade = 'bad';
      return Object.assign({ status: 'failed', sniper: true }, base);
    }
  }

  // 5) 리시브 성공 판정
  const prob = probabilities(ctx, p, margin, speedNorm, fatigue, { slide: !!slide, float: !!shot.float, quick: !!shot.quick, spikeServe: shot.typeKey === 'serve_spike', floatMul: shot.floatMul, atkPenalty: attackPenalty(ctx, shot) + (ctx.deepsea ? deepsea.recvPenalty(ctx, p, contactX, contactMs) : 0), t: contactMs }); // v28 모래 바닥·물고기
  if (!guard && (shot.kind === 'spike' || shot.kind === 'serve') && skills.active(ctx, p, 'event_horizon', contactMs)) touchEv.skill = 'event_horizon'; // v27 화면 연출용 표시(판정과 무관)
  if (guard) { prob.success = 1; prob.perfect = 1; } // 절대 방어는 판정 없이 성공·완벽
  else if (tdigOf(ctx, p, contactMs) && (shot.kind === 'spike' || shot.kind === 'serve')) { prob.success = 1; touchEv.skill = p.trait === 'tidal_ex' ? 'tidal_ex' : 'tidal_dig'; } // 타이달 디그: 리시브 실패 없음
  else if (!ctx.rng.chance(prob.success)) { touchEv.grade = 'bad'; return Object.assign({ status: 'failed', prob }, base); }

  // 6) 리시브 품질
  let quality = guard ? 'perfect' : penForce || (ctx.rng.chance(prob.perfect) ? 'perfect' : 'unstable');

  // 7) 관통력(체력 0일 때만): 공의 반동 벡터를 바꿈
  const from = { x: contactX, y: recvH };
  const setTarget = { x: depthX(cfg, defTeam, cfg.depths.setTarget), y: cfg.heights.set };
  const flightS = cfg.timing.passFlightMs[quality] / 1000;
  const normal = phys.aim(from, setTarget, flightS, g);
  const pen = penetration.apply(cfg, {
    stage: penStage, receiverHp: hit.hpAfter, incoming, from, setTarget, normal, passFlightS: flightS,
  });
  if (pen.applied) {
    ctx.log(contactMs, penetration.STAGE_LOG[pen.stage], 'penetration');
    ctx.emit({ type: 'effect', t: contactMs, kind: 'penetration', stage: pen.stage, p: p.id });
    penetrationRecover(ctx, p, contactMs);
    if (pen.forceQuality) quality = pen.forceQuality;
  }

  // 8) 세터에게 가는 공: 품질별 오차를 더합니다.
  const baseSigma = slide && quality !== 'perfect' ? (cfg.reception.slideSigma || cfg.reception.passSigma[quality]) : cfg.reception.passSigma[quality];
  const sigma = Math.max(baseSigma, pen.applied ? pen.sigmaX : 0);
  const refS = pen.applied ? pen.flightS : flightS;
  const passErr = ctx.rng.normal(0, sigma); // 세터 목표 지점에서 벗어난 거리(m)
  const vec = { vx: pen.vec.vx + passErr / refS, vy: pen.vec.vy };
  touchEv.grade = receiveGrade(cfg, quality, pen.applied, passErr);
  if (traitOf(ctx, p, 'chainReact')) { p.chain = (p.chain || 0) + 1; if (p.chain <= (traitOf(ctx, p, 'chainMax') || 5)) touchEv.chain = p.chain; } // v26 랠리 러너
  const passSeg = { t0: Math.round(contactMs), x0: contactX, y0: recvH, vx: vec.vx, vy: vec.vy };

  return Object.assign({ status: 'ok', quality, prob, pen, pass: { seg: passSeg, quality, penetration: pen.applied ? pen.stage : 0 }, guard: !!guard }, base);
}

module.exports = { chooseReceiver, probabilities, resolve, findRole, receiveGrade, trySlide, slideSave, blockOutSave, reactionOf, speedPenaltyMul };
