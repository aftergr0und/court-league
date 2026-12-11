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
  const { min, max, penetrationMax } = cfg.stats;
  if (!raw || typeof raw !== 'object') return { error: '능력치가 필요해요.' };
  const out = {};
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
  return { stats: out };
}

// 민첩성을 쓰는 포지션(리베로)
function hasAgility(pos) { return pos === 'L'; }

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
    const r = normalizeStats(raw[pos], cfg, { withAgility: hasAgility(pos) });
    if (r.error) return { error: `${pos}: ${r.error}` };
    roster[pos] = r.stats;
  }
  return { roster };
}

function hpMax(stats, cfg = bal) {
  return cfg.hp.base + cfg.hp.perDefense * stats.defense;
}

// 이동속도(m/s). 스피드 1~100이 70~130%로 바뀝니다.
function speedMps(stats, cfg = bal) {
  const f = (stats.speed - cfg.stats.min) / (cfg.stats.max - cfg.stats.min);
  return cfg.speed.baseMps * (cfg.speed.minMul + (cfg.speed.maxMul - cfg.speed.minMul) * f);
}

function createPlayerState(stats, pos, team, x, cfg = bal) {
  const max = hpMax(stats, cfg);
  return {
    id: `${team}${pos}`,
    team,
    pos,
    stats,
    hpMax: max,
    hp: max,
    speedMps: speedMps(stats, cfg),
    x,
    freeAtMs: 0, // 이 시각까지는 이동 중
    regen: { lastMs: 0, lockUntilMs: 0, lockPending: false },
  };
}

module.exports = { POSITIONS, hasAgility, normalizeStats, normalizeRoster, defaultRoster, hpMax, speedMps, createPlayerState };
