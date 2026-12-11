'use strict';

// skillEngine(v15): 3·4스텝 특성 중 쿨타임이 있는 것들(헌터·스카이 스파이크·제로 템포·절대 방어, 패시브 최후의 저항).
// 선수 상태 p.skill = { readyAt, until, since, uses }: readyAt은 다시 쓸 수 있는 시각(경기 시각 ms, 처음엔 firstMs),
// until은 최후의 저항 같은 버프가 끝나는 시각. 감독 AI는 조건이 맞으면 바로 써요(각 모듈이 canUse로 물어봅니다).
// 이벤트: { type:'skill', key, team, pid, label, step, phase:'use'|'on'|'off' }

const { who, whoGa } = require('./ctx');

// 받침 있는 글자면 '을', 없으면 '를'
function eul(word) {
  const c = String(word).charCodeAt(String(word).length - 1) - 0xAC00;
  return c >= 0 && c <= 11171 && c % 28 !== 0 ? '을' : '를';
}

function defOf(ctx, p) {
  return p && p.trait && ctx.cfg.traits ? ctx.cfg.traits[p.trait] || null : null;
}

// 이 선수가 key 액티브를 t 시각에 쓸 수 있나(그 특성이고, 쿨타임이 끝났고, 첫 사용 시각이 지남)
function canUse(ctx, p, key, t) {
  const T = defOf(ctx, p);
  return !!(T && T.kind === 'active' && p.trait === key && p.skill && t >= p.skill.readyAt);
}

// 액티브 발동: 쿨타임을 걸고 이벤트와 로그를 남겨요. detail은 이벤트에 덧붙일 값.
function use(ctx, p, t, detail) {
  const T = defOf(ctx, p);
  p.skill.readyAt = t + T.cdMs;
  p.skill.uses += 1;
  const ev = ctx.emit(Object.assign({ type: 'skill', t, key: p.trait, team: p.team, pid: p.id, label: T.label, step: T.step, phase: 'use' }, detail || {}));
  ctx.log(t, `${whoGa(ctx, p)} ${T.label}${eul(T.label)} 발동!`, 'trait');
  return ev;
}

// v19 지속형 액티브(오로라 토스·타이달 디그·코메트 스파이크): 발동하면 durationMs 동안 효과 구간이 열려요.
// 쿨타임은 발동 시각부터 세요(cdMs). 구간 시작은 이벤트 'use', 끝은 미리 남기는 이벤트 phase 'off'(경기 종료 시 match.js가 당겨요).
function startWindow(ctx, p, t, detail) {
  const T = defOf(ctx, p);
  const ev = use(ctx, p, t, Object.assign({ durationMs: T.durationMs }, detail || {}));
  p.skill.since = t;
  p.skill.until = t + T.durationMs;
  ctx.emit({ type: 'skill', t: p.skill.until, key: p.trait, team: p.team, pid: p.id, label: T.label, step: T.step, phase: 'off' });
  return ev;
}

// 이 선수가 key 지속형 액티브 구간 안에 있으면 그 특성 정의(T)를, 아니면 null.
function active(ctx, p, key, t) {
  if (!p || p.trait !== key || !p.skill || !(p.skill.until > 0)) return null;
  const now = t == null ? ctx.t : t;
  if (now < p.skill.since || now >= p.skill.until) return null;
  return defOf(ctx, p);
}

// v20: 키와 상관없이 이 선수의 지속형 액티브 구간 안이면 그 특성 정의(T), 아니면 null. 3스텝 새 액티브가 w·buff 필드를 읽을 때 써요.
function win(ctx, p, t) {
  if (!p || !p.skill || !(p.skill.until > 0)) return null;
  const T = defOf(ctx, p);
  if (!T || T.kind !== 'active') return null;
  const now = t == null ? ctx.t : t;
  if (now < p.skill.since || now >= p.skill.until) return null;
  return T;
}

// 버프 중인 특성 값(최후의 저항). 버프 중이 아니면 null. t를 모르면 ctx.t.
function buff(ctx, p, key, t) {
  if (!p.skill || !(p.skill.until > 0)) return null;
  const now = t == null ? ctx.t : t;
  if (now < p.skill.since || now >= p.skill.until) return null;
  const T = defOf(ctx, p);
  return T && T[key] != null ? T[key] : null;
}

// 최후의 저항: 데미지를 받아 체력이 hpBelow 비율 밑으로 "내려가는 순간", 쿨타임이 끝났으면 durationMs 동안 버프.
// 끝나는 이벤트(off)는 미리 남겨 둬요(경기가 먼저 끝나면 match.js가 경기 종료 시각으로 당겨요).
function checkLastStand(ctx, p, hpBefore, tMs) {
  const T = defOf(ctx, p);
  if (!T || T.kind !== 'passive' || T.hpBelow == null || !p.skill) return;
  const line = p.hpMax * T.hpBelow;
  if (!(hpBefore >= line && p.hp < line) || tMs < p.skill.readyAt) return;
  p.skill.since = tMs;
  p.skill.until = tMs + T.durationMs;
  p.skill.readyAt = tMs + T.cdMs;
  p.skill.uses += 1;
  const base = { type: 'skill', key: p.trait, team: p.team, pid: p.id, label: T.label, step: T.step };
  ctx.emit(Object.assign({ t: tMs, phase: 'on' }, base));
  ctx.log(tMs, `${who(ctx, p)}의 ${T.label} 발동! ${Math.round(T.durationMs / 1000)}초 동안 버텨 냅니다.`, 'trait');
  ctx.emit(Object.assign({ t: p.skill.until, phase: 'off' }, base));
}

module.exports = { eul, defOf, canUse, use, startWindow, active, win, buff, checkLastStand };
