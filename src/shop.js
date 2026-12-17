'use strict';

// 개인 상점(v15): 공용 시장을 대신해요. 사람마다 따로, 30분마다 초기화되는 선수 6명을 팝니다.
// 이 파일은 순수 계산/검증만 합니다(db를 모름). 재화 차감·저장은 server.js가 한 번에 처리해요.
//
// 상점 상태는 저장하지 않고 매번 다시 계산합니다: 같은 (사용자, 30분 구간, 새로고침 횟수, 슬롯)이면 항상 같은 선수가 나와요.
// 저장되는 것은 player.shop = { window, rerolls, bought: [슬롯...], boughtLegends: [S급 캐릭터 ID...] }뿐입니다.

const { AUTO_LEGENDS } = require('./auto-legends');
const cfg = require('./config');
const volley = require('./volley');
const { Rng } = require('./volley/rng');
const athletes = require('./athletes');
const progression = require('./progression');

const SLOT_POSITIONS = ['S', 'L', 'WS']; // 슬롯 0/1/2는 이 포지션으로 고정

// FNV-1a 32비트 해시
function fnv(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
const rollInt = (rng, lo, hi) => lo + Math.floor(rng.float() * (hi - lo + 1));
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const round10 = (v) => Math.round(v / 10) * 10;

/* ---------------- 이름·이야기 ---------------- */
const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '한', '오', '서', '신', '권'];
const GIVEN_1 = ['민', '서', '지', '현', '도', '하', '준', '예', '수', '유', '태', '소', '재', '은', '시'];
const GIVEN_2 = ['준', '우', '윤', '아', '현', '진', '영', '빈', '연', '호', '린', '율', '성', '원', '희'];
const STORIES = {
  S: ['공을 띄우기 전에 상대 블로커의 발끝부터 보는 세터예요.', '손끝 감각 하나로 팀의 공격 리듬을 만들어 온 세터예요.', '빠른 판단과 가벼운 발놀림이 장기인 세터예요.'],
  L: ['어떤 공이든 끝까지 쫓아가 코트에 살려 내는 리베로예요.', '바닥에 몸을 던지는 걸 두려워하지 않는 수비수예요.', '조용하지만 팀의 마지막 방패를 맡아 온 리베로예요.'],
  WS: ['한 방에 흐름을 뒤집는 공격력이 자랑인 윙스파이커예요.', '높은 타점에서 내리꽂는 스파이크가 일품인 윙스파이커예요.', '공격과 수비를 두루 해내는 믿음직한 윙스파이커예요.'],
};
function rollName(rng) {
  const pick = (arr) => arr[Math.floor(rng.float() * arr.length)];
  return pick(SURNAMES) + pick(GIVEN_1) + pick(GIVEN_2);
}

/* ---------------- 생성 규칙 ---------------- */
// 등급 확률(C/B/A/S)로 등급을 굴립니다. 확률은 cfg.SHOP.odds를 그대로 읽어요.
function rollGrade(rng) {
  const odds = cfg.SHOP.odds;
  const order = ['C', 'B', 'A', 'S'].filter((g) => odds[g] > 0);
  const total = order.reduce((s, g) => s + odds[g], 0);
  let r = rng.float() * total;
  for (const g of order) { if (r < odds[g]) return g; r -= odds[g]; }
  return order[order.length - 1];
}

// 등급 생성 범위(balance.grades)에서 잠재능력치를 굴립니다. 리베로 공격력은 balance.lowAttack, 관통력은 윙스파이커만.
function rollStats(rng, position, grade) {
  const g = volley.balance.grades[grade];
  const r = (range) => rollInt(rng, range[0], range[1]);
  // (12/14) 세터: 스피드(주)·토스(보조). 방어·공격·관통은 없앤 능력치라 고정값으로 저장해요.
  if (position === 'S') return Object.assign({}, volley.balance.fixedStats.S, { speed: r(g.main), toss: r(g.sub) });
  if (position === 'L') return Object.assign({ defense: r(g.main), speed: r(g.sub), agility: r(g.main) }, volley.balance.fixedStats.L); // (12/14) 리베로 공격·관통은 고정값
  return { defense: r(g.sub), speed: r(g.sub), attack: r(g.main), penetration: rollPen(rng, g) };
}

// penRare([[값, 확률], ...])를 순서대로 굴려 처음 맞은 값을, 없으면 pen 범위에서 고릅니다.
function rollPen(rng, g) {
  for (const [value, prob] of g.penRare || []) if (rng.float() < prob) return value;
  return rollInt(rng, g.pen[0], g.pen[1]);
}

// 등급 규칙(balance.grades[g].traitSteps)으로 특성을 굴립니다. 없으면 null.
// A급(passiveOnly)은 3스텝 이상일 때 패시브만. 마이그레이션도 이 함수를 써요.
function rollTraitKey(rng, grade, position) {
  const g = volley.balance.grades[grade];
  const steps = (g && g.traitSteps) || [];
  const roll = rng.float();
  const pickRoll = rng.float();
  let acc = 0;
  let step = 0;
  for (const [s, p] of steps) { acc += p; if (roll < acc) { step = s; break; } }
  if (!step) return null;
  const T = volley.balance.traits;
  let keys = athletes.traitKeysFor(position, step);
  if (g.passiveOnly && step >= 3) keys = keys.filter((k) => T[k].kind === 'passive');
  if (!keys.length) return null;
  return keys[Math.floor(pickRoll * keys.length)];
}

// 가격(10 단위 반올림) = gradeBase × statFactor + stepBonus. S 캐릭터에 관리자가 가격을 적었으면 그 값.
function priceOf({ grade, position, potentialStats, traitKey, fixedPrice }) {
  if (Number.isInteger(fixedPrice) && fixedPrice >= 0) return fixedPrice;
  const SH = cfg.SHOP;
  const { lo, hi } = athletes.gradeScoreRange(position, grade);
  const score = athletes.positionScore(position, potentialStats);
  const t = hi > lo ? clamp01((score - lo) / (hi - lo)) : 0.5;
  const factor = 0.85 + 0.3 * t;
  const T = traitKey ? volley.balance.traits[traitKey] : null;
  const bonus = SH.stepBonus[T ? T.step : 0] || 0;
  const mul = (SH.priceMul && SH.priceMul[grade]) || 1; // (12/13 Song) A·S급 상점 가격 인상
  return round10(((SH.basePrice[grade] || 0) * factor + bonus) * mul);
}

// 방출(판매) 환급: gradeBase × releaseRate
function releasePrice(grade) {
  return Math.round((cfg.SHOP.basePrice[grade] || 0) * cfg.SHOP.releaseRate);
}
// 지금까지 n번 새로고침했다면 다음(n+1번째) 새로고침 비용
function rerollCost(rerolls) {
  return cfg.SHOP.rerollBase * ((rerolls | 0) + 1);
}

/**
 * 슬롯 하나를 결정적으로 만듭니다.
 * @param {object} o
 * @param {string} o.userId
 * @param {number} o.window     floor(now / periodMs)
 * @param {number} o.rerolls    이 구간에서 새로고침한 횟수
 * @param {number} o.slot       0~(slots-1)
 * @param {object[]} [o.legends]          S급 캐릭터 풀(db.legends)
 * @param {Set<string>} [o.ownedLegendIds] 이 사람이 이미 가진 캐릭터 ID(상점에서 빼요)
 * @returns 구매 시 선수를 만들 수 있는 명세 { slot, grade, position, name, story, level, potentialStats, traitKey, wsStyle, legendId?, price }
 */
// (12/13) S급 캐릭터 풀 = 관리자가 만든 캐릭터(먼저 만든 순) + 자동 캐릭터(src/auto-legends.js). 특성 하나당 한 명, 4스텝 이상 특성만.
//   예전 예시 캐릭터(lg_example_*)는 자동 캐릭터로 바뀌면서 상점에 더 나오지 않아요(이미 가진 선수는 그대로).
// (12/13 Song) 도깨비 특성(family 'dokkaebi') S급은 일반 상점에 안 나오고 도깨비 시장에서만 팔아요.
function isDokLegend(l) { const t = l && volley.balance.traits[l.traitKey]; return !!(t && t.family === 'dokkaebi'); }
// 우주 정거장 한정 선수(혜성EX·중력렌즈·지평선): 일반 상점에는 나오지 않아요.
const COSMIC_MARKET_TRAITS = Object.keys(cfg.COSMIC_MARKET.prices);
const SNACK_TRAITS = Object.keys(cfg.SNACK_BAR.prices);
function isSnackLegend(l) { return !!(l && SNACK_TRAITS.includes(l.traitKey)); }
function isCosmicLegend(l) { return !!(l && COSMIC_MARKET_TRAITS.includes(l.traitKey)); }
function cosmicLegendPool(dbLegends) { return fullLegendPool(dbLegends).filter(isCosmicLegend); }
function snackLegendPool(dbLegends) { return fullLegendPool(dbLegends).filter(isSnackLegend); }
function legendPool(dbLegends) { return fullLegendPool(dbLegends).filter((l) => !isDokLegend(l) && !isCosmicLegend(l) && !isSnackLegend(l)); }
function dokLegendPool(dbLegends) { return fullLegendPool(dbLegends).filter(isDokLegend); }
function fullLegendPool(dbLegends) {
  const out = [], seen = new Set();
  const T = volley.balance.traits;
  const custom = (dbLegends || []).filter((l) => l && l.active !== false && !/^lg_example_/.test(l.id) && T[l.traitKey] && T[l.traitKey].step >= 4) // S급은 4스텝 이상만.slice().sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  for (const l of custom) { if (seen.has(l.traitKey)) continue; seen.add(l.traitKey); out.push(l); }
  for (const l of AUTO_LEGENDS) if (!seen.has(l.traitKey)) { seen.add(l.traitKey); out.push(l); }
  return out;
}

function generateSlot({ userId, window, rerolls, slot, legends, ownedLegendIds }) {
  const rng = new Rng(fnv(`${userId}|${window}|${rerolls}|${slot}`));
  const posRoll = rng.float();
  const position = slot < SLOT_POSITIONS.length ? SLOT_POSITIONS[slot] : SLOT_POSITIONS[Math.floor(posRoll * SLOT_POSITIONS.length)];
  let grade = rollGrade(rng);
  const legendRoll = rng.float();
  let legend = null;
  if (grade === 'S') {
    const owned = ownedLegendIds || new Set();
    const pool = legendPool(legends).filter((l) => l.position === position && !owned.has(l.id));
    if (pool.length) legend = pool[Math.floor(legendRoll * pool.length)];
    else grade = 'A'; // 풀이 비었거나 이미 다 가졌으면 S 대신 A
  }
  const styleRoll = rng.float();
  const styles = Object.keys(volley.balance.wsStyles || {});
  const seedStyle = position === 'WS' && styles.length ? styles[Math.floor(styleRoll * styles.length)] : null;

  let potentialStats, traitKey, name, story, wsStyle = seedStyle, legendId;
  if (legend) {
    potentialStats = Object.assign({}, legend.potentialStats);
    traitKey = legend.traitKey;
    name = legend.name;
    story = legend.story || '';
    if (position === 'WS' && styles.includes(legend.wsStyle)) wsStyle = legend.wsStyle;
    legendId = legend.id;
  } else {
    potentialStats = rollStats(rng, position, grade);
    traitKey = rollTraitKey(rng, grade, position);
    name = rollName(rng);
    const list = STORIES[position];
    story = list[Math.floor(rng.float() * list.length)];
  }
  const spec = {
    slot, grade, position, name, story, level: progression.START_LEVEL,
    potentialStats, traitKey: traitKey || null, wsStyle: position === 'WS' ? wsStyle : null,
  };
  if (legendId) spec.legendId = legendId;
  spec.price = priceOf({ grade, position, potentialStats, traitKey: spec.traitKey, fixedPrice: legend ? legend.price : null });
  return spec;
}

// 이 사람의 상점 상태(저장된 player.shop이 지금 구간이 아니면 새 구간의 빈 상태)
function stateOf(player, t) {
  const w = Math.floor(t / cfg.SHOP.periodMs);
  const s = player && player.shop;
  if (!s || s.window !== w) return { window: w, rerolls: 0, bought: [], boughtLegends: [] };
  return { window: w, rerolls: s.rerolls | 0, bought: (s.bought || []).slice(), boughtLegends: (s.boughtLegends || []).slice() };
}

// 상점 전체(슬롯 명세 목록). 방금 산 S급 캐릭터는 "가진 것"에서 빼서, 산 슬롯이 그대로 보이게 해요.
function generateSlots({ userId, state, legends, ownedLegendIds }) {
  const owned = new Set([...(ownedLegendIds || [])].filter((id) => !state.boughtLegends.includes(id)));
  const out = [];
  for (let slot = 0; slot < cfg.SHOP.slots; slot++) out.push(generateSlot({ userId, window: state.window, rerolls: state.rerolls, slot, legends, ownedLegendIds: owned }));
  return out;
}

// 명세로 구매자 소유의 선수를 만듭니다(이름·이야기·능력치·특성은 복사). 산 선수는 origin: 'shop' 표시.
function athleteFromSpec(spec, { id, ownerId, createdAt }) {
  const made = athletes.makeAthlete({
    id, ownerId, name: spec.name, story: spec.story, position: spec.position,
    potentialStats: Object.assign({}, spec.potentialStats), level: spec.level, exp: 0, createdAt,
    wsStyle: spec.wsStyle || undefined, traitKey: spec.traitKey || null, grade: spec.grade, legendId: spec.legendId,
  });
  if (made.athlete) made.athlete.origin = 'shop';
  return made;
}

// 화면용 선수 정보(현재 능력치는 실효 능력치 = 레벨 능력치 + 능력치 특성 보너스)
function previewAthlete(spec) {
  return athleteFromSpec(spec, { id: 'shop_preview', ownerId: 'shop', createdAt: 0 }).athlete;
}
function athleteInfo(a) {
  const eff = athletes.effectiveStats(a);
  return {
    name: a.name, story: a.story, position: a.position, level: a.level,
    potentialStats: a.potentialStats, currentStats: eff, baseStats: athletes.currentStats(a), statBonus: athletes.statBonusOf(a),
    hpMax: Math.round(volley.hpMax(eff) * 10) / 10,
    trait: athletes.traitOf(a), style: athletes.styleOf(a), wsStyle: a.wsStyle || null,
    legendId: a.legendId || undefined,
  };
}
function slotView(spec, bought) {
  return { slot: spec.slot, grade: spec.grade, price: spec.price, bought: !!bought, athlete: athleteInfo(previewAthlete(spec)) };
}

// GET /api/shop 응답
function shopView({ userId, t, state, legends, ownedLegendIds }) {
  const specs = generateSlots({ userId, state, legends, ownedLegendIds });
  return {
    window: state.window,
    endsAt: (state.window + 1) * cfg.SHOP.periodMs,
    now: t,
    rerolls: state.rerolls,
    rerollCost: rerollCost(state.rerolls),
    slots: specs.map((s) => slotView(s, state.bought.includes(s.slot))),
  };
}

/* ---------------- S급 캐릭터 풀(관리자) ---------------- */
const LEGEND_NAME_MAX = athletes.NAME_MAX;

function cleanLegendStats(raw, position) {
  if (!raw || typeof raw !== 'object') return { error: '잠재 능력치가 필요해요.' };
  // (12/14) 없앤 능력치(세터 방어·공격·관통, 리베로 공격·관통)는 고정값으로 채워요.
  const fx = volley.balance.fixedStats[position];
  const lt = volley.legacyToss(raw); // 토스를 비우면 예전처럼 방어·공격 평균을 토스로(둘 다 없으면 기본값)
  if (fx) raw = Object.assign({}, raw, fx);
  const { min, max, penetrationMax } = volley.balance.stats;
  const LABEL = { defense: '방어력', speed: '스피드', attack: '공격력' };
  const out = {};
  for (const k of ['defense', 'speed', 'attack']) {
    const v = raw[k];
    if (v === '' || v == null || !Number.isInteger(Number(v)) || Number(v) < min || Number(v) > max) return { error: `잠재 ${LABEL[k]}은(는) ${min}~${max} 사이의 정수여야 해요.` };
    out[k] = Number(v);
  }
  const pen = raw.penetration == null || raw.penetration === '' ? 0 : Number(raw.penetration);
  if (!Number.isInteger(pen) || pen < 0 || pen > penetrationMax) return { error: `관통력은 0~${penetrationMax}단계 정수여야 해요.` };
  out.penetration = pen;
  if (volley.hasAgility(position)) {
    const ag = raw.agility == null || raw.agility === '' ? volley.balance.stats.agilityDefault : Number(raw.agility);
    if (!Number.isInteger(ag) || ag < min || ag > max) return { error: `잠재 민첩성은 ${min}~${max} 사이의 정수여야 해요.` };
    out.agility = ag;
  }
  if (volley.hasToss(position)) {
    const t = raw.toss == null || raw.toss === '' ? lt : Number(raw.toss);
    if (!Number.isInteger(t) || t < min || t > max) return { error: `잠재 토스는 ${min}~${max} 사이의 정수여야 해요.` };
    out.toss = t;
  }
  return { stats: out };
}

// 캐릭터 한 명의 입력 전체를 검사해서 정리된 값을 돌려줍니다(만들기·수정 공통).
function checkLegend(o) {
  if (!athletes.POSITIONS.includes(o.position)) return { error: `포지션은 ${athletes.POSITIONS.join('/')} 중 하나여야 해요.` };
  const name = [...String(o.name == null ? '' : o.name).replace(/\s+/g, ' ').trim()].slice(0, LEGEND_NAME_MAX).join('');
  if (!name) return { error: '캐릭터 이름을 입력하세요.' };
  const story = [...String(o.story == null ? '' : o.story).replace(/[ \t]+/g, ' ').trim()].slice(0, athletes.STORY_MAX).join('');
  const st = cleanLegendStats(o.potentialStats, o.position);
  if (st.error) return { error: st.error };
  const T = volley.balance.traits;
  const tk = o.traitKey;
  if (!tk || !T[tk]) return { error: 'S급 캐릭터의 특성을 골라 주세요.' };
  if (!T[tk].pos.includes(o.position)) return { error: `'${T[tk].label}' 특성은 ${T[tk].pos.join('/')} 포지션만 가질 수 있어요.` };
  if (T[tk].step < 4) return { error: 'S급 캐릭터의 특성은 4스텝 이상만 고를 수 있어요.' };
  let wsStyle = null;
  if (o.position === 'WS' && o.wsStyle != null && o.wsStyle !== '' && o.wsStyle !== 'auto') {
    if (!Object.keys(volley.balance.wsStyles || {}).includes(o.wsStyle)) return { error: `윙스파이커 성격은 ${Object.keys(volley.balance.wsStyles).join('/')} 중 하나여야 해요.` };
    wsStyle = o.wsStyle;
  }
  let price = null;
  if (o.price != null && o.price !== '') {
    const n = Number(o.price);
    if (!Number.isInteger(n) || n < 0 || n > cfg.SHOP.priceMax) return { error: `가격은 0~${cfg.SHOP.priceMax} 사이의 정수여야 해요. (비우면 자동 계산)` };
    price = n;
  }
  const active = o.active === undefined ? true : !!o.active;
  return { value: { name, story, position: o.position, potentialStats: st.stats, traitKey: tk, wsStyle, price, active } };
}

function makeLegend(input, { id, createdAt }) {
  const r = checkLegend(input);
  if (r.error) return { error: r.error };
  const l = Object.assign({ id }, r.value, { createdAt, updatedAt: createdAt });
  if (!l.wsStyle) delete l.wsStyle;
  if (l.price == null) delete l.price;
  return { legend: l };
}

// patch에 있는 필드만 바꿉니다(원본은 건드리지 않고 새 객체를 돌려줘요).
function updateLegend(legend, patch, at) {
  const merged = Object.assign({}, legend);
  for (const k of ['name', 'story', 'position', 'potentialStats', 'traitKey', 'wsStyle', 'price', 'active']) if (patch[k] !== undefined) merged[k] = patch[k];
  const r = checkLegend(merged);
  if (r.error) return { error: r.error };
  const l = Object.assign({ id: legend.id }, r.value, { createdAt: legend.createdAt, updatedAt: at });
  if (!l.wsStyle) delete l.wsStyle;
  if (l.price == null) delete l.price;
  return { legend: l };
}

// 능력치가 S 판정 기준에 못 미치면 경고 문장(없으면 null)
function legendWarning(l) {
  const grade = athletes.gradeOfStats(l.position, l.potentialStats);
  if (grade === 'S') return null;
  const score = Math.round(athletes.positionScore(l.position, l.potentialStats) * 10) / 10;
  const need = athletes.GRADE_CUTS[athletes.GRADE_CUTS.length - 1][0];
  return `능력치가 S급 기준에 못 미쳐요(포지션 점수 ${score}, 기준 ${need} 이상 → 지금은 ${grade}급 수준). 저장은 되었어요.`;
}
function legendView(l) {
  const out = Object.assign({}, l, {
    price: l.price == null ? null : l.price,
    wsStyle: l.wsStyle || null,
    grade: athletes.gradeOfStats(l.position, l.potentialStats),
    trait: athletes.traitOf({ position: l.position, traitKey: l.traitKey }),
  });
  const w = legendWarning(l);
  if (w) out.warning = w;
  return out;
}

// 처음 한 번 넣어 두는 예시 캐릭터 3명(Song이 고치거나 지우면 돼요)
function exampleLegends(t) {
  const mk = (id, v) => Object.assign({ id, story: '', active: true, createdAt: t, updatedAt: t }, v);
  return [
    mk('lg_example_s', { name: '번개 세터 (예시)', position: 'S', story: '눈 깜짝할 사이에 공을 올려 상대 블로커를 따돌리는 세터예요.', potentialStats: { defense: 135, speed: 190, attack: 140, penetration: 0 }, traitKey: 'zero_tempo' }),
    mk('lg_example_l', { name: '수호신 (예시)', position: 'L', story: '어떤 강타도 몸으로 받아 내는 코트의 마지막 방패예요.', potentialStats: { defense: 190, speed: 140, attack: 60, penetration: 0, agility: 185 }, traitKey: 'absolute_guard' }),
    mk('lg_example_ws', { name: '하늘을 나는 에이스 (예시)', position: 'WS', story: '누구보다 높이 뛰어올라 코트를 가르는 에이스예요.', potentialStats: { defense: 130, speed: 150, attack: 195, penetration: 3 }, traitKey: 'sky_spike', wsStyle: 'power' }),
  ];
}

module.exports = {
  SLOT_POSITIONS, fnv, rollStats, rollTraitKey, priceOf, releasePrice, rerollCost,
  generateSlot, generateSlots, stateOf, athleteFromSpec, slotView, shopView, athleteInfo,
  makeLegend, updateLegend, legendView, legendWarning, exampleLegends, legendPool, dokLegendPool, isDokLegend, cosmicLegendPool, isCosmicLegend, isSnackLegend, snackLegendPool, AUTO_LEGENDS,
};
