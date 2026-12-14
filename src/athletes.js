'use strict';

// 배구 선수(athlete) 데이터: 사용자 계정(db.players)과 분리된, 소유권이 있는 선수 한 명입니다.
// 영구 데이터는 { ownerId, name, story, position, level, exp, potentialStats, grade, traitKey }(+ wsStyle, legendId)이고,
// 실제 경기에 쓰는 "현재 능력치"는 저장하지 않고 잠재능력치 + 레벨(+ 능력치 특성 보너스)로 항상 다시 계산합니다(중복 저장 방지).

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
function makeAthlete({ id, ownerId, name, story, position, potentialStats, level, exp, createdAt, wsStyle, traitKey, grade, legendId }) {
  if (!id || !ownerId) return { error: '내부 오류: id/ownerId가 필요해요.' };
  if (!POSITIONS.includes(position)) return { error: `포지션은 ${POSITIONS.join('/')} 중 하나여야 해요.` };
  const cleanName = cleanText(name, NAME_MAX);
  if (!cleanName) return { error: '선수 이름을 입력하세요.' };
  // (12/14) 세터는 토스도 저장해요(없으면 예전 방어·공격 평균). 세터 방어·공격·리베로 공격·관통은 쓰이지 않는 숨은 값이에요.
  const res = volley.normalizeStats(Object.assign({}, volley.balance.fixedStats[position] ? Object.fromEntries(Object.entries(volley.balance.fixedStats[position]).filter(([k]) => potentialStats && potentialStats[k] == null)) : {}, potentialStats), volley.balance, { withAgility: volley.hasAgility(position), withToss: volley.hasToss(position) });
  if (res.error) return { error: res.error };
  // 윙스파이커 성격(v11): 비워 두면 선수 ID로 정해져요(styleKeyOf). 윙스파이커가 아니면 무시해요.
  const st = cleanStyle(wsStyle, position);
  if (st.error) return { error: st.error };
  // 선수 특성(v12·v15): traitKey가 undefined(또는 'auto')면 필드를 만들지 않아요(예전 방식: 선수 ID 해시).
  // null/빈 문자열은 "특성 없음"으로 명시 저장하고, 문자열이면 그 포지션이 가질 수 있는 특성인지 검사해요.
  let tr;
  if (traitKey === undefined || traitKey === 'auto') tr = { absent: true };
  else if (traitKey === null || traitKey === '') tr = { none: true };
  else { tr = cleanTrait(traitKey, position); if (tr.error) return { error: tr.error }; }
  // 등급(v15): 비우면 잠재능력치로 판정해요. 값이 있으면 D/C/B/A/S 중 하나여야 해요.
  if (grade != null && !GRADES.includes(grade)) return { error: `등급은 ${GRADES.join('/')} 중 하나여야 해요.` };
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
  athlete.grade = grade || gradeOfStats(position, res.stats);
  if (st.style) athlete.wsStyle = st.style;
  if (tr.trait) athlete.traitKey = tr.trait;
  else if (tr.none) athlete.traitKey = null;
  if (legendId) athlete.legendId = legendId;
  return { athlete };
}

/* ---------------- 등급(v15) ---------------- */
const GRADES = ['D', 'C', 'B', 'A', 'S', 'S+']; // S+(v25): 도깨비 리그 보상 전용
const gradeRank = (g) => (GRADES.includes(g) ? GRADES.indexOf(g) : 0);
const GRADE_CUTS = [[90, 'D'], [112, 'C'], [135, 'B'], [160, 'A']]; // 점수가 이 값 미만이면 그 등급, 그 이상이면 S

// 포지션 점수에 쓰는 능력치: main(가중치 0.6) / sub(가중치 0.4). 관통력은 점수에 넣지 않아요.
const SCORE_KEYS = {
  S: { main: ['speed'], sub: ['toss'] }, // (12/14) 세터: 방어·공격 대신 토스(예전 세터는 방어·공격 평균이 토스라 점수가 그대로예요)
  L: { main: ['defense', 'agility'], sub: ['speed'] },
  WS: { main: ['attack'], sub: ['defense', 'speed'] },
};
const avgOf = (arr) => arr.reduce((s, v) => s + v, 0) / arr.length;
// 포지션 점수 = 주 능력치 평균 × 0.6 + 나머지 평균 × 0.4 (리베로는 민첩성이 없으면 기본값 100)
function positionScore(position, stats) {
  const keys = SCORE_KEYS[position];
  if (!keys) return 0;
  const val = (k) => {
    const v = stats && stats[k];
    if (v == null) return k === 'agility' ? volley.balance.stats.agilityDefault : k === 'toss' ? volley.legacyToss(stats) : 0;
    return Number(v) || 0;
  };
  return avgOf(keys.main.map(val)) * 0.6 + avgOf(keys.sub.map(val)) * 0.4;
}
// 그 등급 생성 범위의 점수 하한/상한(상점 가격의 능력치 보정에 씀)
function gradeScoreRange(position, grade) {
  const g = volley.balance.grades[grade];
  const keys = SCORE_KEYS[position];
  const at = (idx) => {
    const stats = {};
    for (const k of keys.main) stats[k] = g.main[idx];
    for (const k of keys.sub) stats[k] = g.sub[idx];
    return stats;
  };
  return { lo: positionScore(position, at(0)), hi: positionScore(position, at(1)) };
}
// 잠재능력치로 등급을 판정합니다(마이그레이션·관리자 참고용): <90 D, <112 C, <135 B, <160 A, 그 이상 S
function gradeOfStats(position, potentialStats) {
  const score = positionScore(position, potentialStats);
  for (const [cut, g] of GRADE_CUTS) if (score < cut) return g;
  return 'S';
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
  // (12/14) 세터 전용 토스: 다른 능력치처럼 레벨에 따라 자라요. 토스가 생기기 전 세터는 예전 방어·공격 평균을 잠재값으로 봐요.
  if (volley.hasToss(athlete.position)) out.toss = progression.currentStatValue(p.toss == null ? volley.legacyToss(p) : p.toss, athlete.level);
  return out;
}

// 실효 능력치(v15): 현재 능력치 + 능력치 특성(1·2스텝)의 보너스. 각 능력치는 stats.max를 넘지 않고,
// 민첩성 보너스는 리베로만 받아요. 엔진·종합 능력치(OVR)·화면 표시는 모두 이 값을 써요.
// (12/13) 강화 단계(0~5)와 강화 배율: 레벨 능력치에 +statPct% × 단계(관통 제외)
function enhanceOf(athlete) { const e = Math.floor(Number(athlete && athlete.enhance) || 0); return Math.max(0, Math.min(cfgEnh().max, e)); }
function cfgEnh() { return require('./config').ENHANCE; }
function effectiveStats(athlete) {
  const out = currentStats(athlete);
  // (12/13 Song) 강화한 선수(1강 이상)는 상한(200)을 돌파해요: 레벨 능력치 + 특성 보너스 + 레벨 능력치 × 강화%를 모두 더해요.
  //   강화하지 않은 선수는 예전처럼 레벨 능력치 + 특성 보너스를 200에서 잘라요.
  const enh = enhanceOf(athlete), m = enh ? cfgEnh().statPct / 100 * enh : 0;
  const gain = {}; if (m) for (const k of ['defense', 'speed', 'attack', 'agility', 'toss']) if (out[k] != null) gain[k] = Math.round(out[k] * m);
  const bonus = statBonusOf(athlete);
  const max = volley.balance.stats.max;
  for (const [k, v] of Object.entries(bonus)) out[k] = enh ? (out[k] == null ? 0 : out[k]) + v : Math.min(max, (out[k] == null ? 0 : out[k]) + v);
  for (const [k, g] of Object.entries(gain)) out[k] += g;
  return out;
}
// 능력치 특성의 보너스(없으면 {}). 리베로가 아니면 민첩성 보너스는 무시해요.
function statBonusOf(athlete) {
  const out = {};
  for (const key of [traitKeyOf(athlete), extraTraitKeyOf(athlete)]) {
    const T = key ? volley.balance.traits[key] : null;
    if (!T || !T.statBonus || (T.kind !== 'stat' && !(T.step >= 5))) continue; // 5스텝(도깨비 수호신)은 액티브 + 능력치 상승
    for (const [k, v] of Object.entries(T.statBonus)) {
      if (k === 'agility' && !volley.hasAgility(athlete.position)) continue;
      // (12/14) 세터는 방어·공격 능력치가 없어져서, 그 보너스는 토스 보너스로 받아요(코스모스·빠른 손·강타/수비 연습 등).
      const kk = volley.hasToss(athlete.position) && (k === 'defense' || k === 'attack') ? 'toss' : k;
      if (Number.isFinite(v) && v !== 0) out[kk] = (out[kk] || 0) + v; // 주 + 추가 특성 보너스 합산
    }
  }
  return out;
}

/* ---------------- 한계 돌파(v23) ---------------- */
// 추가 특성 키(한계 돌파 뒤 뽑기로 얻은 패시브/능력치 특성). 그 포지션이 쓸 수 있는 특성이 아니면 무시해요.
function extraTraitKeyOf(athlete) {
  const k = athlete && athlete.extraTraitKey;
  const T = k ? volley.balance.traits[k] : null;
  return T && T.pos.includes(athlete.position) ? k : null;
}
function traitInfo(k) {
  const T = volley.balance.traits[k];
  return { key: k, label: T.label, desc: T.desc, step: T.step, kind: T.kind };
}
function extraTraitOf(athlete) {
  const k = extraTraitKeyOf(athlete);
  return k ? traitInfo(k) : null;
}
// 포지션별 사용 기록 지표
const LB_METRICS = {
  WS: { metric: 'spikes', label: '스파이크 성공', fields: ['spikes'] },
  S: { metric: 'sets', label: '토스', fields: ['sets'] },
  L: { metric: 'digsReceives', label: '디그·리시브', fields: ['digs', 'receives'] },
};
const emptyUsage = () => ({ spikes: 0, sets: 0, digs: 0, receives: 0 });
const USAGE_FIELDS = ['spikes', 'sets', 'digs', 'receives'];
function usageCountOf(athlete) {
  const m = LB_METRICS[athlete.position];
  const u = athlete.usage || {};
  return m ? m.fields.reduce((s, f) => s + (Number(u[f]) || 0), 0) : 0;
}
// 뽑을 수 있는 추가 특성 후보: 그 포지션의 stat/passive 1~3스텝, 주 특성과 같은 계열 제외, 이미 가진 추가 특성 제외.
function limitBreakCandidates(athlete) {
  const T = volley.balance.traits || {};
  const mainKey = traitKeyOf(athlete);
  const mainFamily = mainKey ? T[mainKey].family : null;
  const cur = extraTraitKeyOf(athlete);
  return Object.keys(T).filter((k) => {
    const t = T[k];
    if (!t.pos.includes(athlete.position)) return false;
    if (t.kind !== 'stat' && t.kind !== 'passive') return false;
    if (!(t.step >= 1 && t.step <= 3)) return false;
    if (t.exclusive) return false; // 도깨비 리그 전용 특성은 뽑기에 안 나와요
    if (k === mainKey || k === cur) return false;
    if (mainFamily && t.family === mainFamily) return false;
    return true;
  });
}
function limitBreakView(athlete) {
  const cfg = require('./config').LIMIT_BREAK;
  const m = LB_METRICS[athlete.position];
  const done = !!(athlete.limitBreak && athlete.limitBreak.at);
  const need = cfg.need[athlete.position];
  const count = usageCountOf(athlete);
  const draws = athlete.extraDraws || 0;
  const pk = athlete.extraPending && volley.balance.traits[athlete.extraPending] ? athlete.extraPending : null;
  const minGrade = cfg.minGrade || 'A';
  const eligible = gradeRank(athlete.grade) >= gradeRank(minGrade);
  return {
    metric: m.metric, label: m.label, count, need, eligible, minGrade,
    ready: !done && eligible && count >= need, done,
    reason: !done && !eligible ? `${minGrade}급 이상부터 한계 돌파할 수 있어요.` : null,
    extra: extraTraitOf(athlete), pending: pk ? traitInfo(pk) : null,
    drawCost: draws === 0 ? cfg.draw.first : cfg.draw.redraw, draws,
  };
}

// 경기 이벤트에서 선수별 성공 동작 횟수를 셉니다(엔진 이벤트만 사용). 반환: { '0S': {spikes,sets,digs,receives}, ... }
//  - spikes: touch(action 'spike') 직후 그 랠리가 같은 팀의 point(reason kill/penetration/reception_fail)로 끝난 경우(마지막 공격이 그 스파이크일 때)
//  - sets: touch(action 'set') (엔진도 범실 없는 토스에만 이 이벤트를 남김 = 기여도 creditSet과 같은 기준)
//  - digs/receives: touch(action 'receive') 중 성공한 것. slide:true면 디그, 아니면 리시브.
//    실패 = 바로 다음 이벤트가 reception_fail/penetration 득점이거나, 이어서 슬라이딩 구제(save:true) 터치가 나온 경우.
function usageFromEvents(events) {
  const out = {};
  const row = (id) => out[id] || (out[id] = emptyUsage());
  let lastAtk = null; // 마지막 공격성 터치(serve/spike/free/dump)
  let pending = null; // 아직 성공/실패가 확정되지 않은 리시브 터치
  const settle = (ok) => { if (pending && ok) row(pending.p)[pending.slide ? 'digs' : 'receives'] += 1; pending = null; };
  for (const e of events || []) {
    if (e.type === 'rally_start') { lastAtk = null; pending = null; }
    else if (e.type === 'touch') {
      if (e.action === 'receive') {
        if (e.save) settle(false); else settle(true);
        pending = { p: e.p, slide: !!e.slide };
      } else if (e.action === 'block') { /* 블록은 리시브 확정에 영향 없음 */ }
      else {
        settle(true);
        if (e.action === 'set') row(e.p).sets += 1;
        if (e.action === 'spike' || e.action === 'serve' || e.action === 'free' || e.action === 'dump') lastAtk = { p: e.p, action: e.action, team: String(e.p).charAt(0) };
      }
    } else if (e.type === 'point') {
      settle(!(e.reason === 'reception_fail' || e.reason === 'penetration'));
      if (lastAtk && lastAtk.action === 'spike' && String(e.team) === lastAtk.team && (e.reason === 'kill' || e.reason === 'penetration' || e.reason === 'reception_fail')) row(lastAtk.p).spikes += 1;
      lastAtk = null;
    }
  }
  return out;
}


// { S: athlete, L: athlete, WS: athlete } → 엔진이 바로 쓰는 로스터 모양(실효 능력치).
// 비어 있는 포지션은 기본 로스터로 채워 방어적으로 동작합니다.
function rosterFromLineup(athletesByPos) {
  const fallback = volley.defaultRoster();
  const out = {};
  for (const pos of POSITIONS) {
    const a = athletesByPos[pos];
    out[pos] = a ? effectiveStats(a) : fallback[pos];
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
  const sp = sPlusInLineup(lineup, athletesById);
  if (sp.length > 1) return { error: SPLUS_MSG };
  return { ok: true };
}
// (12/14 Song) S+ 선수는 한 팀(출전 덱)에 한 명만 쓸 수 있어요.
const SPLUS_MSG = 'S+ 선수는 한 팀에 한 명만 출전할 수 있어요.';
function sPlusInLineup(lineup, athletesById) {
  const out = [];
  for (const pos of POSITIONS) { const a = lineup && lineup[pos] ? athletesById.get(lineup[pos]) : null; if (a && a.grade === 'S+') out.push(pos); }
  return out;
}

// 선수 특성(v8): 선수 ID로 정해지는 고유 특성 하나. 저장하지 않고 매번 계산하므로 기존 선수도 바로 특성을 가져요.
// 포지션에 맞는 특성 목록(balance.traits의 pos) 중에서 ID 해시로 고릅니다. 시장에서 산 선수는 매물 ID(traitSeed)를 써요.
// v15: 선수에 traitKey 필드가 있으면(문자열 또는 null=특성 없음) 그 값이 전부예요. 필드 자체가 없는 객체
// (예전 데이터·시장 매물·테스트용 객체)에만 위의 ID 해시 규칙을 써요.
function traitKeyOf(athlete) {
  if (!athlete) return null;
  const T = volley.balance.traits || {};
  const keys = Object.keys(T).filter((k) => T[k].pos.includes(athlete.position));
  if (!keys.length) return null;
  if (athlete.traitKey !== undefined) return athlete.traitKey && keys.includes(athlete.traitKey) ? athlete.traitKey : null;
  if (!athlete.id) return null;
  // 해시 대체값은 v19 이전 특성만으로 고정해요(새 특성을 넣으면 예전 선수의 특성이 바뀌는 걸 막아요).
  const oldKeys = keys.filter((k) => !T[k].addedIn);
  if (!oldKeys.length) return null;
  let h = 2166136261;
  for (const ch of String(athlete.traitSeed || athlete.id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return oldKeys[h % oldKeys.length];
}
function traitOf(athlete) {
  const k = traitKeyOf(athlete);
  return k ? traitInfo(k) : null;
}
// 그 포지션이 가질 수 있는 특정 스텝의 특성 키 목록(카탈로그 순서)
function traitKeysFor(position, step) {
  const T = volley.balance.traits || {};
  return Object.keys(T).filter((k) => T[k].pos.includes(position) && (step == null || T[k].step === step) && !T[k].exclusive); // exclusive(도깨비 리그 전용)는 상점·기본 선수에 안 나와요
}
// 선수 ID 해시로 고른 1스텝 특성(기본 선수용)
function starterTraitKey(id, position) {
  const keys = traitKeysFor(position, 1);
  if (!keys.length) return null;
  let h = 2166136261;
  for (const ch of String(id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return keys[h % keys.length];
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
  for (const pos of POSITIONS) {
    const main = traitKeyOf(athletesByPos[pos]);
    const extra = volley.supportsExtraTrait ? extraTraitKeyOf(athletesByPos[pos]) : null; // 엔진이 아직 모르면 주 특성만 넘겨 주 특성을 잃지 않게 해요
    // 추가 특성이 있을 때만 { main, extra } 모양(없으면 예전처럼 키 문자열)
    out[pos] = extra ? { main, extra } : main;
  }
  return out;
}

// 종합 능력치(OVR): 선수 1명은 현재 능력치 방어·스피드·공격(리베로는 민첩까지)의 평균, 팀은 출전 3명의 평균이에요.
// 화면(app.js ovrOf)과 같은 공식이에요.
function ovrOfStats(stats, position) {
  const s = stats || {};
  // (12/14) 세터 = 스피드·토스, 리베로 = 방어·스피드·민첩(공격·관통은 없앤 능력치)
  const v = position === 'S' ? [s.speed, s.toss != null ? s.toss : volley.legacyToss(s)] : position === 'L' ? [s.defense, s.speed] : [s.defense, s.speed, s.attack];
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

module.exports = {
  POSITIONS, NAME_MAX, STORY_MAX, GRADES, GRADE_CUTS, gradeRank, gradeOfStats, positionScore, gradeScoreRange,
  ovrOfStats, teamOvr, makeAthlete, currentStats, effectiveStats, statBonusOf, rosterFromLineup, validateLineup, sPlusInLineup, SPLUS_MSG,
  enhanceOf, traitKeyOf, traitOf, extraTraitKeyOf, extraTraitOf, limitBreakCandidates, limitBreakView, usageFromEvents, usageCountOf, emptyUsage, USAGE_FIELDS, LB_METRICS, traitKeysFor, starterTraitKey, traitsFromLineup, cleanTrait, cleanStyle, styleKeyOf, styleOf,
};
