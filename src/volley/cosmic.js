'use strict';

// cosmicEngine(v27 코스믹 리그, 12/14 Song 요청)
//  ① 5스텝 '코스믹 코트'(S+ 세터 코스모스): 우리 팀이 상대 체력을 깎은 만큼, 그리고 우리 스파이크가 상대 바닥에 닿을 때마다 게이지가 차요. 다 찰 때마다 1→2→3단계로 올라가고,
//     단계가 오를수록 팀 전체 능력(공격 데미지·받는 데미지·리시브·이동·스파이크 구속)이 강해져요. 세트가 바뀌어도 이어져요.
//     3단계에서 경기를 이기면 마무리 연출 '빅뱅'(경기 끝 시각을 bigBangMs만큼 늘려 화면이 연출을 다 보여 줘요).
//  ② 우주 기믹(cfg.rules.gimmicks === 'cosmic', 코스믹 리그 경기만): 랠리가 시작될 때 일정 확률로 태양풍·감마선 폭발·블랙홀·유성우가 일어나요.
//     같은 시드면 같은 경기(ctx.rng만 써요). 기믹이 없는 경기는 난수를 하나도 더 쓰지 않아서 예전 경기와 결과가 같아요.
// 이벤트: { type:'cosmic', phase:'gauge'|'level'|'bigbang', team, gauge, level, max }
//        { type:'cosmic_env', phase:'on'|'off'|'hit', kind, team, until, dmg }

const { traitOf, hasTrait } = require('./ctx');

const r1 = (n) => Math.round(n * 10) / 10;
function C(ctx) { return ctx.cfg.cosmic || null; }

// ── ① 코스믹 코트 ──
// 이 팀에 코스믹 코트를 가진 선수가 있으면 팀 상태를 만들어요(경기 시작 때 한 번).
function init(ctx) {
  const K = C(ctx);
  ctx.cosmic = [null, null];
  ctx.env = null;
  ctx.envNext = 0;
  if (!K) return;
  for (const tm of ctx.teams) {
    const owner = tm.list.find((p) => p.trait === 'cosmos');
    if (owner) {
      ctx.cosmic[tm.idx] = { owner, gauge: 0, level: 0 };
      for (const p of tm.list) p.baseSpeedMps = p.speedMps;
    }
  }
  // 코스믹 코트도 우주 기믹도 없는 경기는 아무것도 하지 않아요(ctx.cosmic = null → 모든 훅을 건너뜀)
  if (!ctx.cosmic[0] && !ctx.cosmic[1] && !(ctx.cfg.rules && ctx.cfg.rules.gimmicks === 'cosmic')) ctx.cosmic = null;
}

function lv(ctx, team) {
  const s = ctx.cosmic && ctx.cosmic[team];
  if (!s || !s.level) return null;
  return C(ctx).levels[s.level - 1];
}

// 상대 체력이 dmg만큼 깎였어요 → 공격 팀(코스믹 코트 팀이면) 게이지를 채워요.
function onDamage(ctx, victim, dealt, tMs) {
  if (!ctx.cosmic || !(dealt > 0)) return;
  charge(ctx, 1 - victim.team, dealt, tMs);
}
// (12/17 Song) 우리 팀 스파이크가 상대 코트 바닥에 닿으면(킬·관통·리시브 실패) 게이지가 spikeFloorGauge만큼 차요.
function onSpikeFloor(ctx, team, tMs) {
  if (!ctx.cosmic || !ctx.cosmic[team]) return;
  const amt = C(ctx).spikeFloorGauge || 0;
  if (amt > 0) charge(ctx, team, amt, tMs, 'spike_floor');
}
function charge(ctx, team, amt, tMs, cause) {
  const s = ctx.cosmic[team];
  if (!s || s.level >= 3) return;
  const K = C(ctx);
  s.gauge += amt;
  const ev = { type: 'cosmic', phase: 'gauge', t: tMs, team, gauge: r1(s.gauge), level: s.level, max: K.gauge[K.gauge.length - 1] };
  if (cause) ev.cause = cause;
  ctx.emit(ev);
  while (s.level < 3 && s.gauge >= K.gauge[s.level]) {
    s.level += 1;
    const L = K.levels[s.level - 1];
    for (const p of ctx.teams[team].list) if (p.baseSpeedMps) p.speedMps = p.baseSpeedMps * (L.moveMul || 1);
    ctx.emit({ type: 'cosmic', phase: 'level', t: tMs, team, level: s.level, pid: s.owner.id, gauge: r1(s.gauge) });
    ctx.log(tMs, `코스믹 코트 ${s.level}단계! ${ctx.teams[team].label} 코트에 ${['', '별빛이 내려앉습니다', '은하가 소용돌이칩니다', '우주가 열립니다'][s.level]}.`, 'trait');
  }
}

// 공격 데미지 배율(서브·스파이크·모든 공격)
function dmgMul(ctx, team, by, t) { const L = lv(ctx, team); return (L ? L.dmgMul : 1) * envDmgMul(ctx, team, t) * voyagerDmg(ctx, by, t); }
// 스파이크 구속 배율
function spikeSpeedMul(ctx, team, by, t) { const L = lv(ctx, team); return (L ? L.spikeSpeedMul || 1 : 1) * envSpeedMul(ctx, team, by, t); }
// 받는 데미지 배율
function takenMul(ctx, p) { const L = lv(ctx, p.team); return L ? L.takenMul : 1; }
// 리시브 성공 보너스(감점이면 음수)
function recvBonus(ctx, p, t) { const L = lv(ctx, p.team); return (L ? L.recvBonus : 0) + envRecvBonus(ctx, p, t); }

// ── ② 우주 기믹 ──
function envOn(ctx, t) {
  const e = ctx.env;
  return e && t >= e.since && t < e.until ? e : null;
}
// 이 선수가 기믹의 나쁜 효과를 받지 않나(우주 유영)
const immune = (ctx, p) => !!(p && traitOf(ctx, p, 'envImmune'));
// 기믹 중 우주 유영 선수 보너스
function voyager(ctx, p, key, t) { return immune(ctx, p) && envOn(ctx, t == null ? ctx.t : t) ? traitOf(ctx, p, key) : null; }

function envDmgMul(ctx, team, t) {
  const e = envOn(ctx, t), K = C(ctx);
  if (!e || !K) return 1;
  const E = K.env[e.kind];
  if (e.kind === 'meteor_shower') return E.dmgMul;
  if (e.kind === 'solar_wind') return e.team === team ? E.favorDmg : 1;
  return 1;
}
function envSpeedMul(ctx, team, by, t) {
  const e = envOn(ctx, t), K = C(ctx);
  let m = 1;
  if (e && K) {
    const E = K.env[e.kind];
    if (e.kind === 'meteor_shower') m = E.speedMul;
    else if (e.kind === 'solar_wind') m = e.team === team ? E.favorSpeed : immune(ctx, by) ? 1 : E.againstSpeed;
  }
  const vd = by ? voyager(ctx, by, 'envDmg', t) : null; // 우주 유영: 기믹 중 공격이 강해져요(구속에도 조금)
  return vd ? m * (1 + (vd - 1) * 0.5) : m;
}
// 공격 낙하 오차 배율(태양풍을 맞받는 쪽은 범실이 늘어요)
function aimSigmaMul(ctx, team, by, t) {
  const e = envOn(ctx, t), K = C(ctx);
  if (!e || !K || e.kind !== 'solar_wind' || e.team === team || immune(ctx, by)) return 1;
  return K.env.solar_wind.againstSigma;
}
// 리시브 보정(블랙홀이 뜬 코트는 감점, 감마선을 맞은 코트는 잠깐 감점, 우주 유영은 보너스)
function envRecvBonus(ctx, p, t) {
  const e = envOn(ctx, t == null ? ctx.t : t), K = C(ctx);
  if (!e || !K) return 0;
  let b = 0;
  if (!immune(ctx, p) && e.team === p.team) {
    if (e.kind === 'black_hole') b -= K.env.black_hole.recvPenalty;
    else if (e.kind === 'gamma_burst') b -= K.env.gamma_burst.recvPenalty;
  }
  const v = voyager(ctx, p, 'envRecv', t);
  return b + (v || 0);
}
// 블랙홀이 뜬 코트는 공이 휘어 반응이 늦어요(ms)
function envReactAdd(ctx, team, t) {
  const e = envOn(ctx, t), K = C(ctx);
  return e && K && e.kind === 'black_hole' && e.team === team ? K.env.black_hole.reactAdd : 0;
}
// 우주 유영 선수 데미지 배율(서브·스파이크)
function voyagerDmg(ctx, by, t) { return (by && voyager(ctx, by, 'envDmg', t)) || 1; }

// 랠리 시작: 끝난 기믹을 정리하고, 없으면 확률로 새 기믹을 일으켜요.
function rallyTick(ctx, t) {
  const K = C(ctx);
  if (!K || !ctx.cfg.rules || ctx.cfg.rules.gimmicks !== 'cosmic') return;
  if (ctx.env && t >= ctx.env.until) ctx.env = null;
  if (ctx.env || t < ctx.envNext) return;
  if (!ctx.rng.chance(K.envChance)) return;
  const kinds = Object.keys(K.env), w = kinds.map((k) => K.env[k].weight || 1), sum = w.reduce((a, b) => a + b, 0);
  let r = ctx.rng.next() * sum, kind = kinds[kinds.length - 1];
  for (let i = 0; i < kinds.length; i++) { r -= w[i]; if (r < 0) { kind = kinds[i]; break; } }
  const E = K.env[kind], team = ctx.rng.chance(0.5) ? 0 : 1;
  const since = t, until = t + E.ms;
  ctx.env = { kind, team, since, until };
  ctx.envNext = until + K.envGapMs;
  ctx.emit({ type: 'cosmic_env', phase: 'on', t: since, kind, team, until: Math.round(until), label: E.label });
  ctx.emit({ type: 'cosmic_env', phase: 'off', t: until, kind, team });
  ctx.log(since, E.log.replace('{T}', ctx.teams[team].label), 'cosmic');
  if (kind === 'gamma_burst') {
    const stamina = require('./stamina');
    const hit = {};
    for (const p of ctx.teams[team].list) {
      stamina.sync(ctx, p, since);
      if (immune(ctx, p)) continue;
      const d = Math.min(p.hp - p.hpMax * E.floor, p.hpMax * E.hpLoss);
      if (d > 0) { p.hp -= d; hit[p.id] = r1(d); }
    }
    ctx.emit({ type: 'cosmic_env', phase: 'hit', t: since + E.hitDelayMs, kind, team, dmg: hit });
    ctx.emit({ type: 'hp_all', t: since + E.hitDelayMs, hp: stamina.hpSnapshot(ctx), cause: 'gamma' });
  }
}

// 경기를 끝내는 세트에서 3단계 코스믹 코트 팀이 이기면 빅뱅. 연출 시간(ms)을 돌려줘요(없으면 0).
function finisher(ctx, winnerTeam, tMs) {
  const s = ctx.cosmic && ctx.cosmic[winnerTeam];
  if (!s || s.level < 3) return 0;
  const K = C(ctx);
  ctx.emit({ type: 'cosmic', phase: 'bigbang', t: tMs, team: winnerTeam, pid: s.owner.id, level: 3 });
  ctx.log(tMs, `빅뱅! 마지막 공이 떠올라 새로운 우주가 태어납니다.`, 'trait');
  return K.bigBangMs;
}

module.exports = { init, onDamage, onSpikeFloor, dmgMul, spikeSpeedMul, takenMul, recvBonus, aimSigmaMul, envReactAdd, voyagerDmg, rallyTick, finisher, envOn, hasTrait };
