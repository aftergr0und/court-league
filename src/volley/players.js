'use strict';

// 선수 데이터(영구)와 경기 중 상태(일시)를 분리합니다.
// - 선수 데이터: { defense, speed, attack, penetration }  → 영입·훈련 시스템이 읽고 쓰는 값
// - 경기 중 상태: 체력, 위치, 회복 타이머 → 경기가 끝나면 사라집니다.

const bal = require('./balance');

const POSITIONS = Object.keys(bal.roles); // ['S', 'L', 'WS']

function clampInt(n, lo, hi) {
  return Math.min(hi, Math.max(lo, Math.round(Number(n))));
}

// 능력치 한 명분을 검사해서 정리합니다. 잘못된 값이면 { error }.
// 민첩성(agility)은 리베로 전용 능력치예요. opts.withAgility면(리베로) 값이 없을 때 기본값으로 채우고,
// 아니면 민첩성은 저장하지 않습니다.
function normalizeStats(raw, cfg = bal, opts = {}) {
  const { min, penetrationMax } = cfg.stats;
  const max = opts.max != null ? opts.max : cfg.stats.max; // 경기 엔진은 상한을 넘긴 값(강화)을 overMax까지 받아요
  if (!raw || typeof raw !== 'object') return { error: '능력치가 필요해요.' };
  const out = {};
  // (12/14 능력치 개편) 세터의 방어·공격·관통, 리베로의 공격·관통은 없앤 능력치라 포지션 고정값(balance.fixedStats)으로 채워요(입력값은 무시).
  const fixed = opts.pos && cfg.fixedStats ? cfg.fixedStats[opts.pos] || null : null;
  raw = fixed ? Object.assign({}, raw, fixed) : raw;
  for (const k of ['defense', 'speed', 'attack']) {
    const v = Number(raw[k]);
    if (!Number.isFinite(v)) return { error: `${k} 능력치가 숫자가 아니에요.` };
    out[k] = clampInt(v, min, max);
  }
  const p = Number(raw.penetration == null ? 0 : raw.penetration);
  if (!Number.isFinite(p)) return { error: '관통력이 숫자가 아니에요.' };
  out.penetration = clampInt(p, 0, penetrationMax);
  if (opts.withAgility) {
    const a = Number(raw.agility == null || raw.agility === '' ? cfg.stats.agilityDefault : raw.agility);
    if (!Number.isFinite(a)) return { error: '민첩성이 숫자가 아니에요.' };
    out.agility = clampInt(a, min, max);
  }
  if (opts.withToss) {
    const t = Number(raw.toss == null || raw.toss === '' ? legacyToss(raw, cfg) : raw.toss);
    if (!Number.isFinite(t)) return { error: '토스가 숫자가 아니에요.' };
    out.toss = clampInt(t, min, max);
  }
  return { stats: out };
}

// 민첩성을 쓰는 포지션(리베로)
function hasAgility(pos) { return pos === 'L'; }
// (12/14) 토스를 쓰는 포지션(세터)
function hasToss(pos) { return pos === 'S'; }
// 토스 값이 없는 예전 세터: 예전 방어력·공격력의 평균을 토스로 봐요(둘 다 없으면 기본값). 예전 등급 점수와 똑같이 맞춰져요.
function legacyToss(p, cfg = bal) {
  const d = Number(p && p.defense), a = Number(p && p.attack);
  return Number.isFinite(d) && Number.isFinite(a) ? Math.round((d + a) / 2) : cfg.stats.tossDefault;
}

// 능력치 범위는 0~200(balance.js). 예전 1~100 때의 기본 로스터를 그대로 두 배 한 값이라
// 마이그레이션으로 옮겨진 기존 선수와 성능이 같습니다.
function defaultRoster() {
  return {
    S: { defense: 100, speed: 120, attack: 80, penetration: 0 },
    L: { defense: 130, speed: 140, attack: 60, penetration: 0, agility: 100 },
    WS: { defense: 110, speed: 120, attack: 140, penetration: 2 }, // 관통력 기본 1 → 2(밸런스 패치)
  };
}

// 로스터 전체(포지션별 능력치)를 검사합니다.
function normalizeRoster(raw, cfg = bal) {
  if (!raw || typeof raw !== 'object') return { error: '로스터가 필요해요.' };
  const roster = {};
  for (const pos of Object.keys(cfg.roles)) {
    // (12/13 수정) 강화로 200을 넘긴 능력치가 경기에서 200으로 잘리던 문제: 엔진은 stats.overMax(300)까지 그대로 받아요.
    // (12/14) 토스가 없는 예전 세터 로스터는 예전 방어·공격 평균으로 채운 다음 고정값을 적용해요(legacyToss가 원래 값을 먼저 읽도록 순서 유의).
    const src = raw[pos] && hasToss(pos) && (raw[pos].toss == null || raw[pos].toss === '') ? Object.assign({}, raw[pos], { toss: legacyToss(raw[pos], cfg) }) : raw[pos];
    const r = normalizeStats(src, cfg, { withAgility: hasAgility(pos), withToss: hasToss(pos), pos, max: cfg.stats.overMax || cfg.stats.max });
    if (r.error) return { error: `${pos}: ${r.error}` };
    roster[pos] = r.stats;
  }
  return { roster };
}

// 능력치 차이 증폭(v16): 기준 능력치(pivot)에서 멀수록 차이를 k배로 키워요. 기준 근처 성능은 그대로예요.
// 엔진 계산식은 증폭한 값(p.eff)을 쓰고, 화면용 p.stats는 원래 값 그대로예요.
function ampStat(key, v, cfg = bal) {
  const A = cfg.amp;
  if (!A || v == null) return v;
  const kk = A[key] != null ? A[key] : 1;
  const k = Array.isArray(kk) ? (v >= A.pivot ? kk[1] : kk[0]) : kk; // [기준 아래 기울기, 기준 위 기울기] 또는 하나의 값
  return Math.min(A.max, Math.max(0, A.pivot + k * (v - A.pivot)));
}
function effStats(stats, cfg = bal) {
  const out = Object.assign({}, stats);
  for (const k of ['defense', 'speed', 'attack', 'agility', 'toss']) if (stats[k] != null) out[k] = ampStat(k, stats[k], cfg);
  return out;
}

function hpMax(stats, cfg = bal) {
  return Math.round((cfg.hp.base + cfg.hp.perDefense * ampStat('defense', stats.defense, cfg)) * 10) / 10; // 0.1 단위(화면·서버도 0.1 단위로 보여줘요)
}

// 이동속도(m/s). 스피드 1~100이 70~130%로 바뀝니다.
function speedMps(stats, cfg = bal) {
  const f = (ampStat('speed', stats.speed, cfg) - cfg.stats.min) / (cfg.stats.max - cfg.stats.min);
  return cfg.speed.baseMps * (cfg.speed.minMul + (cfg.speed.maxMul - cfg.speed.minMul) * f);
}

function createPlayerState(stats, pos, team, x, cfg = bal) {
  const max = hpMax(stats, cfg);
  return {
    id: `${team}${pos}`,
    team,
    pos,
    stats,
    eff: effStats(stats, cfg),
    hpMax: max,
    hp: max,
    speedMps: speedMps(stats, cfg),
    x,
    freeAtMs: 0, // 이 시각까지는 이동 중
    regen: { lastMs: 0, lockUntilMs: 0, lockPending: false },
  };
}

module.exports = { POSITIONS, hasAgility, hasToss, legacyToss, normalizeStats, normalizeRoster, defaultRoster, hpMax, speedMps, ampStat, effStats, createPlayerState };
