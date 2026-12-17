'use strict';

// staminaEngine: 체력 감소, 득점 회복, 리베로 상시 회복.
// 상시 회복은 실제 경기 시뮬레이션 시간(ms)을 기준으로 필요할 때 한꺼번에 계산합니다.

const { who, traitOf } = require('./ctx');
const skills = require('./skills');
const cosmic = require('./cosmic');

function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }
function lerp(a, b, f) { return a + (b - a) * f; }

// DAMAGE = damage.base + damage.perAttack × 공격력 × 공격 종류 보정 (수치는 balance.js)
// v17: 스파이크(spike_*)는 공격력 항을 작게 두는 별도 기본값(damage.spikeBase / spikePerAttack)을 써요.
//   스파이크 데미지는 거의 구속 배율(spikeDamageOf)로 정해지고, 공격력은 주로 구속(launch)을 통해 영향을 줘요.
function damageOf(cfg, attack, typeKey) {
  const D = cfg.damage;
  if (D.spikePerAttack != null && typeof typeKey === 'string' && typeKey.indexOf('spike_') === 0) {
    return D.spikeBase + D.spikePerAttack * attack * D.types[typeKey];
  }
  return D.base + D.perAttack * attack * D.types[typeKey];
}

// 스파이크 구속 기반 데미지(윙스파이커 스파이크 전용). baseDmg는 damageOf로 구한 기본 데미지, speed는 발사 구속(m/s).
// 구속 배율 방식: D = baseDmg × clamp((speed / vRef)^power, minMul, maxMul), 최종 maxDamage 상한.
//   기준 구속(vRef)보다 느리면 기본 데미지보다 작아지고, 빠르면 커져서 구속 차이가 체력 감소에 크게 드러나요.
// (예전 가산 방식 v0/k/maxBonus 설정도 그대로 계산할 수 있게 남겨 둡니다.) 설정이 없으면 기본 데미지 그대로.
// bonus = dmg - baseDmg (느린 공이면 음수).
function spikeMulOf(S, speed) {
  const v = Math.max(0, Number(speed) || 0);
  return Math.min(S.maxMul, Math.max(S.minMul, Math.pow(v / S.vRef, S.power)));
}
function spikeDamageOf(cfg, baseDmg, speed) {
  const S = cfg.damage.spikeSpeed;
  if (!S) return { dmg: baseDmg, bonus: 0 };
  let raw;
  if (S.vRef) raw = baseDmg * spikeMulOf(S, speed);
  else {
    const over = Math.max(0, (Number(speed) || 0) - S.v0);
    raw = baseDmg + Math.min(S.maxBonus, S.k * over * over);
  }
  const dmg = Math.min(S.maxDamage, raw);
  return { dmg, bonus: dmg - baseDmg };
}

// 관통이 실제로 일어났을 때 공을 받은 수비 선수의 체력을 최대 체력의 일정 비율로 즉시 회복합니다.
// (리베로 상시 회복 중단 시각은 건드리지 않음)
function recoverOnPenetration(ctx, p, tMs) {
  const rate = ctx.cfg.penetrationRecover;
  if (!(rate > 0)) return null;
  sync(ctx, p, tMs);
  const before = p.hp;
  p.hp = Math.min(p.hpMax, Math.max(p.hp, p.hpMax * rate));
  return { before, after: p.hp };
}

// 초당 회복 비율(최대 체력 대비). 방어력이 높을수록 빠릅니다.
function regenRate(ctx, p) {
  const [lo, hi] = ctx.cfg.regen.ratePerSec;
  const f = ((p.eff || p.stats).defense - ctx.cfg.stats.min) / (ctx.cfg.stats.max - ctx.cfg.stats.min);
  const bleedMul = p.deepseaBite ? (ctx.cfg.traits.shark.bleedRegenMul || 1) : 1; // (12/17 Song) 심해 물고기에 물린 동안 상시 회복 ×0.3
  return lerp(lo, hi, f) * (traitOf(ctx, p, 'regenMul') || 1) * bleedMul; // 특성: 회복의 달인
}

// tMs 시각까지의 상시 회복을 반영합니다. (상시 회복 역할이 없는 선수는 아무 일도 없음)
function sync(ctx, p, tMs) {
  if (!ctx.cfg.roles[p.pos].regen) return;
  const st = p.regen;
  const from = Math.max(st.lastMs, st.lockUntilMs); // 체력이 0이 된 뒤 lockMs 동안은 회복 중단
  if (tMs > from && p.hp < p.hpMax) {
    p.hp = Math.min(p.hpMax, p.hp + (p.hpMax * regenRate(ctx, p) * (tMs - from)) / 1000);
  }
  if (st.lockPending && tMs >= st.lockUntilMs) {
    st.lockPending = false;
    ctx.log(st.lockUntilMs, `${who(ctx, p)}의 상시 체력 회복이 재개되었습니다.`, 'info');
  }
  st.lastMs = Math.max(st.lastMs, tMs);
}

function syncAll(ctx, tMs) {
  for (const p of ctx.players) sync(ctx, p, tMs);
}

// 리시브한 선수의 체력을 깎습니다. 체력은 0 아래로 내려가지 않아요.
function applyDamage(ctx, p, dmg, tMs) {
  sync(ctx, p, tMs);
  const dtm = traitOf(ctx, p, 'damageTakenMul');
  if (dtm) dmg *= dtm; // 특성: 강철 체력
  const lsMul = skills.buff(ctx, p, 'buffDamageTakenMul', tMs); // 특성: 최후의 저항(버프 중)
  if (lsMul != null) dmg *= lsMul;
  if (ctx.cosmic) dmg *= cosmic.takenMul(ctx, p); // v27 코스믹 코트: 받는 데미지 감소
  const hpBefore = p.hp;
  p.hp = Math.max(0, p.hp - dmg);
  if (ctx.cosmic) cosmic.onDamage(ctx, p, hpBefore - p.hp, tMs); // v27 코스믹 코트: 상대 체력을 깎은 만큼 게이지
  skills.checkLastStand(ctx, p, hpBefore, tMs);
  const justDepleted = hpBefore > 0 && p.hp === 0;
  if (justDepleted && ctx.cfg.roles[p.pos].regen) {
    p.regen.lockUntilMs = tMs + ctx.cfg.regen.lockMs;
    p.regen.lockPending = true;
  }
  return { hpBefore, hpAfter: p.hp, dmg, depleted: p.hp === 0, justDepleted };
}

// 랠리 길이(초)를 0~1로 바꾼 값
function rallyFactor(ctx, rallyMs) {
  return clamp(rallyMs / 1000 / ctx.cfg.recovery.rallyFullSeconds, 0, 1);
}

// RECOVERY_RATE = MIN + (MAX - MIN) × 랠리 지속 계수. 최대 체력을 넘지 않아요.
function recoveryRate(ctx, scored, factor) {
  const [lo, hi] = scored ? ctx.cfg.recovery.scorer : ctx.cfg.recovery.conceder;
  return lo + (hi - lo) * factor;
}

function recoverOnPoint(ctx, scorerTeam, rallyMs, tMs) {
  const factor = rallyFactor(ctx, rallyMs);
  const out = [];
  for (const p of ctx.players) {
    sync(ctx, p, tMs);
    const rate = recoveryRate(ctx, p.team === scorerTeam, factor);
    const before = p.hp;
    p.hp = Math.min(p.hpMax, p.hp + p.hpMax * rate);
    out.push({ id: p.id, rate, gained: p.hp - before });
  }
  return out;
}

function hpSnapshot(ctx) {
  const hp = {};
  for (const p of ctx.players) hp[p.id] = Math.round(p.hp * 10) / 10;
  return hp;
}

module.exports = { damageOf, spikeDamageOf, recoverOnPenetration, regenRate, sync, syncAll, applyDamage, rallyFactor, recoveryRate, recoverOnPoint, hpSnapshot };
