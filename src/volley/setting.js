'use strict';

// settingEngine: 리시브된 공을 세터가 토스합니다.
// 세터가 공에 닿지 못하면 연결 실패, 닿더라도 리시브 품질과 도착 여유에 따라 토스 품질이 달라져 공격이 제한됩니다.
// (재미 요소 패치) 완벽한 토스 상황에서는 가끔 토스 대신 네트 너머로 공을 밀어 넣는 세터 페인트를 합니다.

const phys = require('./physics');
const { depthX, findRole, findAll, whoGa, who, tacticOf, traitOf } = require('./ctx');
const { launch, settleDefense } = require('./attack');
const skills = require('./skills');
const { planMove, commitMove } = require('./movement');

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
// (12/14) 세터 토스 능력치 효과: [토스 0, 200] 사이 값(증폭한 토스 기준, 200을 넘으면 더 커져요). 토스 설정이 없으면 1배·0.
function tossEff(ctx, setter, key, dflt) {
  const T = ctx.cfg.toss, v = setter && (setter.eff || setter.stats) && (setter.eff || setter.stats).toss;
  if (!T || !T[key] || v == null) return dflt;
  const f = clamp(v / 200, 0, 1.5);
  return T[key][0] + (T[key][1] - T[key][0]) * f;
}

// opts.third: 이미 두 번 닿은 공(리베로가 팀원 실수를 슬라이딩으로 살린 공)이라 세터의 터치가 세 번째예요.
//   이때는 토스하지 않고 바로 상대 코트로 넘겨요(4터치 반칙 방지, v11).
function resolve(ctx, team, pass, opts = {}) {
  const cfg = ctx.cfg;
  const g = cfg.gravity;
  const seg = pass.seg;
  const setter = findRole(ctx, team, 'canSet');

  // 공이 세터 높이까지 내려오는 시각. 너무 낮게 뜨면 낮은 높이에서 받습니다.
  let h = cfg.heights.set;
  let tau = phys.timeAtHeight(seg, h, g);
  if (tau == null) { h = cfg.heights.setLow; tau = phys.timeAtHeight(seg, h, g); }

  const landMs = seg.t0 + phys.landingTime(seg, g) * 1000;
  if (tau == null) {
    ctx.log(seg.t0, `${ctx.teams[team].label}의 ${setter.pos}에게 공이 연결되지 않았습니다.`, 'fault');
    return { status: 'dropped', landMs };
  }

  const setMs = seg.t0 + tau * 1000;
  const setX = phys.posAt(seg, tau, g).x;
  const plan = planMove(setter, setX, seg.t0, cfg.roles[setter.pos].reactionMs);
  const reachable = plan.arriveMs <= setMs;
  commitMove(ctx, setter, plan);
  if (!reachable) {
    ctx.log(setMs, `${ctx.teams[team].label}의 ${setter.pos}에게 공이 연결되지 않았습니다.`, 'fault');
    return { status: 'dropped', landMs };
  }

  if (opts.third) {
    const R = cfg.launch.free_return; // v21: 공격력 무관·안전 깊이로, 네트 근처에서 살짝 뛰어올라 넘겨요(예전엔 낮은 타점에서 free를 그대로 써서 약 절반이 아웃)
    const shot = launch(ctx, { by: setter, from: { x: setX, y: R ? Math.max(h, R.height || 0) : h }, tMs: setMs, typeKey: R ? 'free_return' : 'free', kind: 'free' });
    ctx.emit({ type: 'touch', t: shot.tMs, p: setter.id, action: 'free', third: true });
    ctx.log(shot.tMs, `세 번째 터치라 ${whoGa(ctx, setter)} 공을 바로 네트 너머로 넘겼습니다.`, 'attack');
    settleDefense(ctx, team, shot.tMs);
    return { status: 'over', setter, setMs, shot };
  }

  const margin = clamp((setMs - plan.arriveMs) / Math.max(1, setMs - seg.t0), 0, 1);
  // 특성: 오로라 토스(액티브, v19) - 발동하면 durationMs 동안 이 세터의 토스가 전부 완벽하고, 속공·페인트·토스 정확도가 크게 올라요.
  if (skills.canUse(ctx, setter, 'aurora_set', setMs)) skills.startWindow(ctx, setter, setMs);
  const aurora = skills.active(ctx, setter, 'aurora_set', setMs);
  // v20: 3스텝 세터 액티브(퀵 콤비·사냥꾼)는 토스 때 구간을 열어요(setWin).
  const Ts = skills.defOf(ctx, setter);
  if (Ts && Ts.kind === 'active' && Ts.setWin && skills.canUse(ctx, setter, setter.trait, setMs)) skills.startWindow(ctx, setter, setMs);
  const sw = skills.win(ctx, setter, setMs);
  let quality = aurora || (pass.quality === 'perfect' && margin >= cfg.reception.perfectToss.minMargin) ? 'perfect' : 'unstable';
  // 특성: 정밀 토스는 불안정한 공도 일정 확률로 완벽한 토스로 살려요. 침착한 손은 2점 이상 지고 있을 때 더 크게 살려요.
  const trailing = ctx.score[1 - team] - ctx.score[team] >= 2;
  const pts = (traitOf(ctx, setter, 'perfectTossSave') || 0) + (trailing ? traitOf(ctx, setter, 'trailTossSave') || 0 : 0) + Math.max(0, tossEff(ctx, setter, 'save', 0)); // (12/14) 토스 능력치
  if (quality === 'unstable' && pts && ctx.rng.chance(Math.min(1, pts))) quality = 'perfect';

  // 세터 페인트(투 어택): 토스 대신 네트 바로 너머로 밀어 넣을 수도 있어요.
  const dump = tryDump(ctx, team, setter, { x: setX, y: h }, setMs, quality, setMs);
  if (dump) return { status: 'dump', setter, quality, margin, setMs, shot: dump };

  // 속공(v7): 윙스파이커가 토스 전에 먼저 뛰어들고, 세터는 낮고 빠른 토스를 바로 올려 줘요.
  let quick = tryQuick(ctx, team, seg.t0, setMs, quality, setMs);

  // 특성: 제로 템포(액티브) - 자연스러운 속공이 아니고 윙스파이커가 빠른 토스에 맞춰 뛰어들 수 있으면 발동해서
  // 이번 공격을 속공으로 강제해요(성격·자리 무시). 블로킹 불가, 상대 리시브 감점은 attack.spike가 shot에 실어요.
  let zero = false;
  if (!quick && skills.canUse(ctx, setter, 'zero_tempo', setMs) && cfg.timing.tossFlightMs.quick != null) {
    const wsp = findRole(ctx, team, 'canAttack');
    if (wsp) {
      const zp = planMove(wsp, depthX(cfg, team, cfg.depths.attack), seg.t0, cfg.roles[wsp.pos].reactionMs);
      if (zp.arriveMs <= setMs + cfg.timing.tossFlightMs.quick - cfg.timing.spikeApproachMs - 20) {
        zero = true;
        quick = true;
        skills.use(ctx, setter, setMs);
      }
    }
  }

  // v26 4스텝 카운터 토스: 상대의 강타·스킬 공격(opts.incoming)을 우리 팀이 받아 낸 직후, 윙스파이커가 빠른 토스에 맞출 수 있으면
  // 번개 속공으로 되받아쳐요(받아 낸 공 데미지 × counterMul을 실음, 블로킹 불가). 공격 쪽 효과는 attack.spike가 실어요.
  let counter = null;
  const inc = opts.incoming;
  if (!zero && inc && (inc.kind === 'spike' || inc.kind === 'serve') && (inc.skill || (cfg.penetration.strongKinds || []).includes(inc.typeKey)) && skills.canUse(ctx, setter, 'counter_set', setMs) && cfg.timing.tossFlightMs.quick != null) {
    const wsp = findRole(ctx, team, 'canAttack');
    const cp = wsp ? planMove(wsp, depthX(cfg, team, cfg.depths.attack), seg.t0, cfg.roles[wsp.pos].reactionMs) : null;
    if (cp && (quick || cp.arriveMs <= setMs + cfg.timing.tossFlightMs.quick - cfg.timing.spikeApproachMs - 20)) {
      counter = { dmg: (inc.dmg || 0) * cfg.traits.counter_set.counterMul };
      quick = true;
      quality = 'perfect';
      skills.use(ctx, setter, setMs, { target: inc.by ? inc.by.id : null, dmg: Math.round(counter.dmg * 10) / 10 });
    }
  }

  // v26 템포 체인저: 이번 공격의 템포(속공/높은 토스)가 직전과 다르면 tempoShift
  if (!ctx.tempo) ctx.tempo = [null, null];
  const nowTempo = quick ? 'quick' : 'high';
  const tempoShift = !!ctx.tempo[team] && ctx.tempo[team] !== nowTempo && !!traitOf(ctx, setter, 'tempoShiftOpp');
  ctx.tempo[team] = nowTempo;

  // 토스: 윙스파이커가 서는 위치로 올립니다. 품질이 낮으면 위치가 흔들려요(속공 토스는 짧아서 덜 흔들려요).
  const spotNoise = ctx.rng.normal(0, cfg.reception.tossSigma[quality] * (quick ? 0.6 : 1) * (traitOf(ctx, setter, 'tossSigmaMul') || 1) * (trailing ? traitOf(ctx, setter, 'trailSigmaMul') || 1 : 1) * (aurora ? aurora.auroraSigmaMul : 1) * Math.max(0.3, tossEff(ctx, setter, 'sigmaMul', 1))); // (12/14) 토스 능력치: 높을수록 정확해요 // 특성: 정밀 토스, 오로라 토스
  // 자기 코트 안에서, 네트에서 0.6m 이상 떨어진 곳에서만 공격할 수 있습니다.
  const depth = clamp(cfg.depths.attack + spotNoise, 0.6, cfg.court.netX - 0.5);
  const spotX = depthX(cfg, team, depth);

  const flightMs = quick ? cfg.timing.tossFlightMs.quick * (sw && sw.wQuickFlightMul || 1) : cfg.timing.tossFlightMs[quality]; // 퀵 콤비: 빠른 토스가 더 빨라요
  const T = flightMs / 1000;
  const from = { x: setX, y: h };
  const v = phys.aim(from, { x: spotX, y: cfg.heights.spike }, T, g);
  const tossSeg = { t0: Math.round(setMs), x0: setX, y0: h, vx: v.vx, vy: v.vy };

  const setEv = { type: 'touch', t: setMs, p: setter.id, action: 'set', quality };
  if (quick) setEv.quick = true;
  if (tempoShift) setEv.tempoShift = true;
  if (zero) setEv.skill = 'zero_tempo';
  else if (counter) setEv.skill = 'counter_set';
  else if (aurora) setEv.skill = 'aurora_set';
  ctx.emit(setEv);
  if (counter) ctx.log(setMs, `카운터 토스! ${whoGa(ctx, setter)} 받아 낸 힘을 그대로 실어 번개처럼 되돌립니다!`, 'trait');
  else ctx.log(setMs, quick ? `${whoGa(ctx, setter)} 빠른 토스를 올렸습니다. 속공!` : `${whoGa(ctx, setter)} ${quality === 'perfect' ? '안정적으로 토스했습니다' : '불안정하게 토스했습니다'}.`, 'set');

  return {
    status: 'ok', setter, quality, margin, quick, skill: zero ? 'zero_tempo' : counter ? 'counter_set' : null, counterDmg: counter ? counter.dmg : 0, tempoShift,
    setMs, tossSeg, spotX,
    contactMs: setMs + flightMs,
    landMs: tossSeg.t0 + phys.landingTime(tossSeg, g) * 1000,
  };
}

// 세터 페인트를 시도할지 정하고, 시도하면 공을 발사해 shot을 돌려줍니다(아니면 null).
// 조건: 완벽한 토스 상황 + 상대 리시버가 모두 네트에서 oppMinDepth 이상 떨어져 있음. 확률은 세터 공격력과 팀 전술로 정해요.
function tryDump(ctx, team, setter, from, setMs, quality, tAct) {
  const cfg = ctx.cfg, D = cfg.dump;
  if (!D || quality !== 'perfect' || !cfg.launch.dump) return null;
  const opp = findAll(ctx, 1 - team, 'canReceive');
  if (!opp.length || opp.some((p) => Math.abs(p.x - cfg.court.netX) < D.oppMinDepth)) return null;
  const chance = (D.base + D.perAttack * (setter.eff || setter.stats).attack) * tacticOf(ctx, team, 'dumpMul', 1) * (traitOf(ctx, setter, 'dumpMul') || 1) * (skills.active(ctx, setter, 'aurora_set', tAct == null ? setMs : tAct) ? cfg.traits.aurora_set.auroraDumpMul : 1); // 특성: 트릭스터, 오로라 토스
  if (!ctx.rng.chance(Math.min(0.5, chance))) return null;
  // 세터가 살짝 뛰어올라 네트보다 높은 곳(D.height)에서 밀어 넣어요.
  const shot = launch(ctx, { by: setter, from: { x: from.x, y: Math.max(from.y, D.height || 0) }, tMs: setMs, typeKey: 'dump', kind: 'dump', depthRange: D.depth });
  ctx.emit({ type: 'touch', t: shot.tMs, p: setter.id, action: 'dump' });
  ctx.log(shot.tMs, `${whoGa(ctx, setter)} 토스하는 척하다가 네트 너머로 공을 밀어 넣었습니다! (페인트)`, 'attack');
  settleDefense(ctx, team, shot.tMs);
  return shot;
}

// 속공을 할지 정합니다. 완벽한 토스 상황에서, 윙스파이커가 공격 위치에 미리 도착해(토스 전 leadMs) 도약할 수 있을 때만.
// 확률은 윙스파이커 스피드(빠를수록 자주)와 팀 전술(quickMul)로 정해요. 이동 자체는 attack.spike가 확정합니다.
// 윙스파이커 성격(v11)이 있으면 토스 품질과 무관하게(자리만 잡으면) 성격의 chance로 정하고, 없으면 예전 규칙(완벽한 토스 + 스피드)이에요.
// v26 템포 체인저: 직전 공격이 높은 토스면 속공 확률 ×tempoAfterHigh, 속공이면 ×tempoAfterQuick
function tempoQuickMul(ctx, team, setter) {
  const prev = ctx.tempo ? ctx.tempo[team] : null;
  if (!prev) return 1;
  return (prev === 'high' ? traitOf(ctx, setter, 'tempoAfterHigh') : traitOf(ctx, setter, 'tempoAfterQuick')) || 1;
}

function tryQuick(ctx, team, fromMs, setMs, quality, tAct) {
  const cfg = ctx.cfg, Q = cfg.tactics.quick;
  const atker = findRole(ctx, team, 'canAttack');
  if (!atker) return false;
  const style = atker.style && cfg.wsStyles ? cfg.wsStyles[atker.style] : null;
  if (!Q || (!style && quality !== 'perfect') || cfg.timing.tossFlightMs.quick == null) return false;
  const spot = depthX(cfg, team, cfg.depths.attack);
  const plan = planMove(atker, spot, fromMs, cfg.roles[atker.pos].reactionMs);
  // 빠른 토스가 타점에 닿기 전에 도약 준비(spikeApproachMs)를 마치고, 토스보다 leadMs 먼저 자리를 잡아야 해요.
  if (plan.arriveMs > setMs - (Q.leadMs || 0)) return false;
  const f = clamp(((atker.eff || atker.stats).speed - cfg.stats.min) / (cfg.stats.max - cfg.stats.min), 0, 1);
  const setter = findRole(ctx, team, 'canSet');
  const chance = (style ? style.chance : Q.chance[0] + (Q.chance[1] - Q.chance[0]) * f) * tacticOf(ctx, team, 'quickMul', 1) * (traitOf(ctx, setter, 'quickMul') || 1) * (skills.active(ctx, setter, 'aurora_set', tAct == null ? setMs : tAct) ? cfg.traits.aurora_set.auroraQuickMul : 1) * (traitOf(ctx, atker, 'quickAtkMul') || 1) * ((skills.win(ctx, setter, tAct == null ? setMs : tAct) || {}).wQuickMul || 1) * tempoQuickMul(ctx, team, setter); // 특성: 플레이메이커, 오로라 토스, 질풍 공격, 퀵 콤비
  return ctx.rng.chance(Math.min(style ? 0.97 : 0.85, chance));
}

module.exports = { tossEff, resolve, tryDump, tryQuick, who };
