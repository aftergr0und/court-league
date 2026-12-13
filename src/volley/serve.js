'use strict';

// serveEngine: 서브 수행. 서브도 공격력에 따라 데미지와 구속이 정해집니다.
// v7: 서브를 세 종류로 나눴어요. 공격력이 높을수록 스파이크 서브를 자주 넣어요(확률은 balance.tactics.serveTypes).
//   spike(스파이크 서브): 뛰어올라 강하게, 빠르고 아프지만 범실이 많아요.
//   float(플로터 서브): 흔들리며 날아가 리시브 정확도를 떨어뜨려요(balance.reception.floatPenalty).
//   stand(스탠딩 서브): 선 채로 안전하게, 약하지만 범실이 거의 없어요.

const { findRole, whoGa, tacticOf, traitOf } = require('./ctx');
const { launch, settleDefense } = require('./attack');
const skills = require('./skills');

const SERVE_TYPES = {
  spike: { typeKey: 'serve_spike', label: '스파이크 서브', heightKey: 'serveSpike' },
  float: { typeKey: 'serve_float', label: '플로터 서브', heightKey: 'serve' },
  stand: { typeKey: 'serve_stand', label: '스탠딩 서브', heightKey: 'serveStand' },
};

function lerp(a, b, f) { return a + (b - a) * f; }
function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

// 서브 종류별 확률 { spike, float, stand } (합 1)
function serveOdds(cfg, attack, shift = 0) {
  const T = cfg.tactics.serveTypes;
  const f = clamp((attack - cfg.stats.min) / (cfg.stats.max - cfg.stats.min), 0, 1.5);
  const float = clamp(lerp(T.float[0], T.float[1], f), 0, 1);
  const spike = clamp(lerp(T.spike[0], T.spike[1], f) + shift, 0, 1 - float);
  return { spike, float, stand: 1 - spike - float };
}

// 이번 서브 종류를 고릅니다. serveTypes 설정이 없으면 예전 방식(강한/보통 서브).
function pickServe(ctx, team, server) {
  const cfg = ctx.cfg;
  if (!cfg.tactics.serveTypes) {
    const strong = ctx.rng.chance(tacticOf(ctx, team, 'strongServeChance', cfg.tactics.strongServeChance));
    return { kind: strong ? 'strong' : 'normal', typeKey: strong ? 'serve_strong' : 'serve_normal', label: strong ? '강한 서브' : '서브', height: cfg.heights.serve, strong };
  }
  let odds = serveOdds(cfg, (server.eff || server.stats).attack, tacticOf(ctx, team, 'serveSpikeShift', 0) + (traitOf(ctx, server, 'serveSpikeShift') || 0));
  // 특성: 서브 마스터는 스파이크 서브 확률이 최소 serveSpikeMin. 나머지는 플로터·스탠딩 비율대로 나눠요.
  const smin = traitOf(ctx, server, 'serveSpikeMin');
  if (smin != null && odds.spike < smin) {
    const rest = odds.float + odds.stand, k = rest > 0 ? (1 - smin) / rest : 0;
    odds = { spike: smin, float: odds.float * k, stand: odds.stand * k };
  }
  const r = ctx.rng.next();
  // v20: 액티브 서브(서브 마스터·점프 서브 에이스)가 준비돼 있으면 이번 서브는 반드시 스파이크 서브(점프 서브)예요. 발동은 serve()에서.
  const TS = skills.defOf(ctx, server);
  const power = !!(TS && TS.kind === 'active' && TS.fx && TS.fx.serve && skills.canUse(ctx, server, server.trait, ctx.t));
  // v26 특성: 무회전 서브 - 액티브 점프 서브가 아니면 언제나 플로터(무회전) 서브
  const kind = power ? 'spike' : traitOf(ctx, server, 'floatOnly') ? 'float' : r < odds.spike ? 'spike' : r < odds.spike + odds.float ? 'float' : 'stand';
  const T = SERVE_TYPES[kind];
  return { kind, typeKey: T.typeKey, label: power ? '점프 서브' : T.label, height: cfg.heights[T.heightKey] || cfg.heights.serve, strong: kind === 'spike', power };
}

function serve(ctx, team, tMs) {
  const cfg = ctx.cfg;
  const server = findRole(ctx, team, 'canServe');
  const pick = ctx.nextServe || pickServe(ctx, team, server); // 랠리 시작 때 미리 골라 둔 서브(rally.setFormation)
  ctx.nextServe = null;
  let skill = null;
  if (pick.power && skills.canUse(ctx, server, server.trait, tMs)) {
    const F = cfg.traits[server.trait].fx;
    skills.use(ctx, server, tMs);
    skill = { key: server.trait, by: server, speedMul: F.speed, dmgMul: F.dmg, oppReceivePenalty: F.opp, clearanceMul: F.clearance, sigmaMul: F.sigma };
  }
  const shot = launch(ctx, { by: server, from: { x: server.x, y: pick.height }, tMs, typeKey: pick.typeKey, kind: 'serve', skill });
  shot.serveType = pick.kind;
  if (pick.kind === 'float') shot.float = true; // 리시브 판정에서 정확도 감점
  if (pick.kind === 'float' && traitOf(ctx, server, 'floatMul')) { shot.floatMul = traitOf(ctx, server, 'floatMul'); shot.reactAdd = traitOf(ctx, server, 'floatReactAdd') || 0; shot.knuckle = true; } // v26 무회전 서브
  // 중계 화면은 serveType 'spike' | 'float' | 'standing', 구속 kmh와 방향 vx·vy도 실어요(v10: 서브 구속 표시)
  ctx.emit({ type: 'touch', t: shot.tMs, p: server.id, action: 'serve', strong: pick.strong, serveType: pick.kind === 'stand' ? 'standing' : pick.kind, skill: skill ? skill.key : undefined, knuckle: shot.knuckle || undefined, kmh: Math.round(shot.launchSpeed * 3.6), vx: Math.round(shot.seg.vx * 100) / 100, vy: Math.round(shot.seg.vy * 100) / 100 });
  ctx.log(shot.tMs, `${whoGa(ctx, server)} ${pick.label}를 넣었습니다.`, 'attack');
  settleDefense(ctx, team, shot.tMs);
  return shot;
}

module.exports = { serve, serveOdds, pickServe, SERVE_TYPES };
