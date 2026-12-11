'use strict';

// 배구 선수(athlete) 데이터: 사용자 계정(db.players)과 분리된, 소유권이 있는 선수 한 명입니다.
// 영구 데이터는 { ownerId, name, story, position, level, exp, potentialStats }뿐이고,
// 실제 경기에 쓰는 "현재 능력치"는 저장하지 않고 잠재능력치 + 레벨로 항상 다시 계산합니다(중복 저장 방지).

const volley = require('./volley');
const progression = require('./progression');

const POSITIONS = volley.POSITIONS; // ['S', 'L', 'WS']
const NAME_MAX = 20;
const STORY_MAX = 200; // 2~3줄 정도

function cleanText(raw, max) {
  const s = String(raw == null ? '' : raw).replace(/[ \t]+/g, ' ').trim();
  return [...s].slice(0, max).join('');
}

/**
 * 선수 한 명을 만듭니다. 잘못된 입력이면 { error }.
 * @param {object} opts
 * @param {string} opts.id          서버가 미리 발급한 고유 ID
 * @param {string} opts.ownerId     소유자(사용자 계정) ID
 * @param {string} opts.name        선수 이름
 * @param {string} [opts.story]     선수 스토리(2~3줄)
 * @param {string} opts.position    'S' | 'L' | 'WS'
 * @param {object} opts.potentialStats  레벨 50(잠재) 능력치 { defense, speed, attack, penetration }
 * @param {number} [opts.level]     1~50 (기본 1)
 * @param {number} [opts.exp]       보유 경험치(기본 0)
 * @param {number} opts.createdAt
 */
function makeAthlete({ id, ownerId, name, story, position, potentialStats, level, exp, createdAt, wsStyle, traitKey }) {
  if (!id || !ownerId) return { error: '내부 오류: id/ownerId가 필요해요.' };
  if (!POSITIONS.includes(position)) return { error: `포지션은 ${POSITIONS.join('/')} 중 하나여야 해요.` };
  const cleanName = cleanText(name, NAME_MAX);
  if (!cleanName) return { error: '선수 이름을 입력하세요.' };
  const res = volley.normalizeStats(potentialStats, volley.balance, { withAgility: volley.hasAgility(position) });
  if (res.error) return { error: res.error };
  // 윙스파이커 성격(v11): 비워 두면 선수 ID로 정해져요(styleKeyOf). 윙스파이커가 아니면 무시해요.
  const st = cleanStyle(wsStyle, position);
  if (st.error) return { error: st.error };
  // 선수 특성(v12): 관리자가 고른 특성(선택). 비우면 선수 ID로 정해져요(traitKeyOf).
  const tr = cleanTrait(traitKey, position);
  if (tr.error) return { error: tr.error };
  const athlete = {
    id, ownerId,
    name: cleanName,
    story: cleanText(story, STORY_MAX),
    position,
    level: progression.clampLevel(level == null ? 1 : level),
    exp: Math.max(0, Number(exp) || 0),
    potentialStats: res.stats,
    createdAt,
  };
  if (st.style) athlete.wsStyle = st.style;
  if (tr.trait) athlete.traitKey = tr.trait;
  return { athlete };
}

// 현재(레벨 적용) 능력치. 관통력은 레벨 성장과 무관하게 잠재능력치 그대로예요.
// 민첩성(리베로 전용)은 다른 능력치처럼 레벨에 따라 자라요. 민첩성이 생기기 전에 만들어진 리베로는 기본값(100)을 잠재값으로 봅니다.
function currentStats(athlete) {
  const p = athlete.potentialStats;
  const out = {
    defense: progression.currentStatValue(p.defense, athlete.level),
    speed: progression.currentStatValue(p.speed, athlete.level),
    attack: progression.currentStatValue(p.attack, athlete.level),
    penetration: p.penetration,
  };
  if (volley.hasAgility(athlete.position)) {
    out.agility = progression.currentStatValue(p.agility == null ? volley.balance.stats.agilityDefault : p.agility, athlete.level);
  }
  return out;
}

// { S: athlete, L: athlete, WS: athlete } → 엔진이 바로 쓰는 로스터 모양.
// 비어 있는 포지션은 기본 로스터로 채워 방어적으로 동작합니다.
function rosterFromLineup(athletesByPos) {
  const fallback = volley.defaultRoster();
  const out = {};
  for (const pos of POSITIONS) {
    const a = athletesByPos[pos];
    out[pos] = a ? currentStats(a) : fallback[pos];
  }
  return out;
}

// 사용자가 보유한 선수로 S/L/WS를 구성할 수 있는지 검사합니다.
// lineup: { S: athleteId, L: athleteId, WS: athleteId }
function validateLineup({ lineup, ownedAthleteIds, athletesById }) {
  if (!lineup || typeof lineup !== 'object') return { error: '선수단 구성이 필요해요.' };
  const owned = new Set(ownedAthleteIds || []);
  const used = new Set();
  for (const pos of POSITIONS) {
    const id = lineup[pos];
    if (!id) return { error: `${pos} 포지션에 선수를 배치하세요.` };
    if (used.has(id)) return { error: '같은 선수를 여러 포지션에 배치할 수 없어요.' };
    used.add(id);
    if (!owned.has(id)) return { error: '본인 소유의 선수만 배치할 수 있어요.' };
    const a = athletesById.get(id);
    if (!a) return { error: '존재하지 않는 선수예요.' };
    if (a.position !== pos) return { error: `${a.name}은(는) ${pos} 포지션이 아니에요.` };
  }
  return { ok: true };
}

// 선수 특성(v8): 선수 ID로 정해지는 고유 특성 하나. 저장하지 않고 매번 계산하므로 기존 선수도 바로 특성을 가져요.
// 포지션에 맞는 특성 목록(balance.traits의 pos) 중에서 ID 해시로 고릅니다. 시장에서 산 선수는 매물 ID(traitSeed)를 써요.
function traitKeyOf(athlete) {
  if (!athlete) return null;
  const T = volley.balance.traits || {};
  const keys = Object.keys(T).filter((k) => T[k].pos.includes(athlete.position));
  if (!keys.length) return null;
  if (athlete.traitKey && keys.includes(athlete.traitKey)) return athlete.traitKey; // 관리자가 고른 특성(v12)
  if (!athlete.id) return null;
  let h = 2166136261;
  for (const ch of String(athlete.traitSeed || athlete.id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return keys[h % keys.length];
}
function traitOf(athlete) {
  const k = traitKeyOf(athlete);
  if (!k) return null;
  const T = volley.balance.traits[k];
  return { key: k, label: T.label, desc: T.desc };
}
// 관리자가 고른 특성 검사(v12): 'auto'나 빈 값이면 null(자동), 그 포지션에 나올 수 없는 특성이면 오류.
function cleanTrait(raw, position) {
  if (raw == null || raw === '' || raw === 'auto') return { trait: null };
  const T = volley.balance.traits || {};
  if (!T[raw]) return { error: '알 수 없는 특성이에요.' };
  if (!T[raw].pos.includes(position)) return { error: `'${T[raw].label}' 특성은 ${T[raw].pos.join('/')} 포지션만 가질 수 있어요.` };
  return { trait: raw };
}

// 윙스파이커 성격(v11): 오픈 스파이크와 속공 비율. 저장값(wsStyle)이 있으면 그것, 없으면 ID 해시로 정해요.
const STYLE_KEYS = () => Object.keys(volley.balance.wsStyles || {});
function cleanStyle(raw, position) {
  if (raw == null || raw === '' || raw === 'auto' || position !== 'WS') return { style: null };
  if (!STYLE_KEYS().includes(raw)) return { error: `윙스파이커 성격은 ${STYLE_KEYS().join('/')} 중 하나여야 해요.` };
  return { style: raw };
}
function styleKeyOf(athlete) {
  if (!athlete || athlete.position !== 'WS') return null;
  const keys = STYLE_KEYS();
  if (!keys.length) return null;
  if (athlete.wsStyle && keys.includes(athlete.wsStyle)) return athlete.wsStyle;
  if (!athlete.id) return null;
  let h = 2166136261;
  for (const ch of String(athlete.traitSeed || athlete.id) + ':style') { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return keys[h % keys.length];
}
function styleOf(athlete) {
  const k = styleKeyOf(athlete);
  if (!k) return null;
  const S = volley.balance.wsStyles[k];
  return { key: k, label: S.label, desc: S.desc };
}

// { S: athlete, L: athlete, WS: athlete } → 엔진에 넘길 { S: 특성키, ... }
function traitsFromLineup(athletesByPos) {
  const out = {};
  for (const pos of POSITIONS) out[pos] = traitKeyOf(athletesByPos[pos]);
  return out;
}

// 종합 능력치(OVR): 선수 1명은 현재 능력치 방어·스피드·공격(리베로는 민첩까지)의 평균, 팀은 출전 3명의 평균이에요.
// 화면(app.js ovrOf)과 같은 공식이에요.
function ovrOfStats(stats, position) {
  const s = stats || {};
  const v = [s.defense, s.speed, s.attack];
  if (position === 'L') v.push(s.agility != null ? s.agility : volley.balance.stats.agilityDefault);
  return Math.round(v.reduce((x, y) => x + (Number(y) || 0), 0) / v.length);
}
// roster: { S: 현재 능력치, L: ..., WS: ... } → { team, S, L, WS }
function teamOvr(roster) {
  const out = {};
  for (const pos of POSITIONS) out[pos] = ovrOfStats(roster[pos], pos);
  out.team = Math.round(POSITIONS.reduce((x, pos) => x + out[pos], 0) / POSITIONS.length);
  return out;
}

module.exports = { POSITIONS, NAME_MAX, STORY_MAX, ovrOfStats, teamOvr, makeAthlete, currentStats, rosterFromLineup, validateLineup, traitKeyOf, traitOf, traitsFromLineup, cleanTrait, cleanStyle, styleKeyOf, styleOf };
