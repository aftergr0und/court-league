'use strict';

// (v15: 이 모듈은 예전 공용 시장의 읽기 전용 보관용이에요. 새 선수 판매는 src/shop.js의 개인 상점이 맡아요.)
// 선수 시장(5단계): 관리자가 등록한 "판매 매물(listing)"과, 그것을 산 사용자가 갖게 되는 "선수(athlete)"는
// 서로 다른 데이터입니다. 구매하는 순간 매물의 이름·스토리·포지션·잠재능력치를 복사해 새 선수를 만들기 때문에,
// 관리자가 나중에 매물 정보를 고쳐도 이미 팔린 선수에게는 영향이 없어요.
//
// 이 파일은 순수 계산/검증만 합니다(db를 모름). 실제 저장과 재화 차감은 server.js가 한 번에 처리합니다.

const cfg = require('./config');
const volley = require('./volley');
const athletes = require('./athletes');
const progression = require('./progression');

const STATUSES = ['on_sale', 'paused', 'sold'];
const STATUS_LABEL = { on_sale: '판매 중', paused: '판매 중지', sold: '판매 완료' };

function cleanPrice(raw) {
  if (raw === '' || raw == null) return { error: '판매 가격을 입력하세요.' };
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return { error: '판매 가격은 정수여야 해요.' };
  if (n < 0 || n > cfg.MARKET.priceMax) return { error: `판매 가격은 0~${cfg.MARKET.priceMax} 사이여야 해요.` };
  return { price: n };
}

// 시장 등록은 관리자가 직접 숫자를 입력하므로, 범위를 벗어난 값을 조용히 잘라 내지 않고 거부합니다.
// (방어·스피드·공격 0~200 정수, 관통력 0~4 정수)
function checkStatsStrict(raw) {
  if (!raw || typeof raw !== 'object') return { error: '잠재 능력치가 필요해요.' };
  const { min, max, penetrationMax } = volley.balance.stats;
  const LABEL = { defense: '방어력', speed: '스피드', attack: '공격력' };
  for (const k of ['defense', 'speed', 'attack']) {
    const v = raw[k];
    if (v === '' || v == null || !Number.isInteger(Number(v)) || Number(v) < min || Number(v) > max) {
      return { error: `잠재 ${LABEL[k]}은(는) ${min}~${max} 사이의 정수여야 해요.` };
    }
  }
  const pen = raw.penetration == null || raw.penetration === '' ? 0 : raw.penetration;
  if (!Number.isInteger(Number(pen)) || Number(pen) < 0 || Number(pen) > penetrationMax) {
    return { error: `관통력은 0~${penetrationMax}단계 정수여야 해요.` };
  }
  // 민첩성(리베로 전용): 입력했다면 0~200 정수. 비우면 기본값(리베로) 또는 무시(다른 포지션).
  if (raw.agility != null && raw.agility !== '') {
    const ag = Number(raw.agility);
    if (!Number.isInteger(ag) || ag < min || ag > max) return { error: `잠재 민첩성은 ${min}~${max} 사이의 정수여야 해요.` };
  }
  return { ok: true };
}

function cleanLevel(raw) {
  if (raw === '' || raw == null) return { level: cfg.MARKET.defaultLevel };
  const n = Number(raw);
  if (!Number.isInteger(n) || n < progression.MIN_LEVEL || n > progression.MAX_LEVEL) {
    return { error: `레벨은 ${progression.MIN_LEVEL}~${progression.MAX_LEVEL} 사이의 정수여야 해요.` };
  }
  return { level: n };
}

/**
 * 관리자 입력으로 새 매물을 만듭니다. 잘못된 입력이면 { error }.
 * 이름/스토리/포지션/잠재능력치 검증은 선수 생성 규칙(athletes.makeAthlete)과 똑같이 맞춥니다.
 */
function makeListing({ id, name, story, position, price, level, potentialStats, createdAt, wsStyle, traitKey }) {
  const p = cleanPrice(price);
  if (p.error) return { error: p.error };
  const lv = cleanLevel(level);
  if (lv.error) return { error: lv.error };
  // (12/14) 없앤 능력치(세터 방어·공격·관통, 리베로 공격·관통)는 입력하지 않아도 고정값으로 채워요.
  if (potentialStats && typeof potentialStats === 'object' && volley.balance.fixedStats[position]) potentialStats = Object.assign({}, potentialStats, volley.balance.fixedStats[position]);
  const st = checkStatsStrict(potentialStats);
  if (st.error) return { error: st.error };
  // 선수 생성 규칙으로 한 번 검증해 보고(실제 선수는 만들지 않음), 정리된 값만 가져옵니다.
  const probe = athletes.makeAthlete({ id, ownerId: 'market', name, story, position, potentialStats, level: lv.level, exp: 0, createdAt, wsStyle, traitKey });
  if (probe.error) return { error: probe.error };
  const a = probe.athlete;
  const out = {
    listing: {
      id,
      name: a.name,
      story: a.story,
      position: a.position,
      level: a.level,
      potentialStats: a.potentialStats,
      price: p.price,
      status: 'on_sale',
      createdAt,
      updatedAt: createdAt,
      soldTo: null,
      soldAt: null,
      athleteId: null,
    },
  };
  if (a.wsStyle) out.listing.wsStyle = a.wsStyle;
  if (a.traitKey) out.listing.traitKey = a.traitKey;
  return out;
}

/**
 * 관리자 수정: 바꿀 필드만 patch에 담아 보냅니다. 원본은 건드리지 않고 새 객체를 돌려줘요.
 * - 이름/스토리/포지션/가격/레벨/잠재능력치: 언제든 수정 가능(이미 팔린 선수에게는 반영되지 않음)
 * - status: 'on_sale' ↔ 'paused'만 바꿀 수 있고, 'sold'로 직접 바꾸거나 'sold'에서 되돌릴 수는 없어요.
 */
function updateListing(listing, patch, at) {
  const next = Object.assign({}, listing, { potentialStats: Object.assign({}, listing.potentialStats) });
  if (patch.wsStyle !== undefined) {
    // 윙스파이커 성격(v11): 'auto'나 빈 값이면 선수 ID로 정해지는 기본 성격으로 돌아가요.
    const st = athletes.cleanStyle(patch.wsStyle, patch.position !== undefined ? patch.position : listing.position);
    if (st.error) return { error: st.error };
    if (st.style) next.wsStyle = st.style; else delete next.wsStyle;
  }
  if (patch.traitKey !== undefined) {
    // 특성(v12): 'auto'나 빈 값이면 매물 ID로 정해지는 기본 특성으로 돌아가요.
    const tr = athletes.cleanTrait(patch.traitKey, patch.position !== undefined ? patch.position : listing.position);
    if (tr.error) return { error: tr.error };
    if (tr.trait) next.traitKey = tr.trait; else delete next.traitKey;
  }
  if (patch.price !== undefined) {
    const p = cleanPrice(patch.price);
    if (p.error) return { error: p.error };
    next.price = p.price;
  }
  if (patch.level !== undefined) {
    const lv = cleanLevel(patch.level);
    if (lv.error) return { error: lv.error };
    next.level = lv.level;
  }
  if (patch.name !== undefined || patch.story !== undefined || patch.position !== undefined || patch.potentialStats !== undefined) {
    if (patch.potentialStats !== undefined) {
      const st = checkStatsStrict(patch.potentialStats);
      if (st.error) return { error: st.error };
    }
    const probe = athletes.makeAthlete({
      id: listing.id, ownerId: 'market',
      name: patch.name !== undefined ? patch.name : listing.name,
      story: patch.story !== undefined ? patch.story : listing.story,
      position: patch.position !== undefined ? patch.position : listing.position,
      potentialStats: patch.potentialStats !== undefined ? patch.potentialStats : listing.potentialStats,
      level: next.level, exp: 0, createdAt: listing.createdAt,
    });
    if (probe.error) return { error: probe.error };
    next.name = probe.athlete.name;
    next.story = probe.athlete.story;
    next.position = probe.athlete.position;
    next.potentialStats = probe.athlete.potentialStats;
  }
  if (patch.status !== undefined) {
    if (!STATUSES.includes(patch.status)) return { error: `판매 상태는 ${STATUSES.join('/')} 중 하나여야 해요.` };
    if (patch.status === 'sold' || (listing.status === 'sold' && patch.status !== 'sold')) {
      return { error: '판매 완료 상태는 구매로만 정해지고, 되돌릴 수 없어요.', code: 'sold_locked' };
    }
    next.status = patch.status;
  }
  next.updatedAt = at;
  return { listing: next };
}

/**
 * 구매 가능 여부를 검사합니다(재화 잔액은 server.js가 원장으로 확인). 문제가 있으면 { status, error, code }.
 */
function checkPurchasable(listing, buyer) {
  if (!listing) return { status: 404, error: '시장에 없는 선수예요.', code: 'no_listing' };
  if (listing.status === 'sold') {
    if (listing.soldTo === buyer.id) return { status: 409, error: '이미 구매한 선수예요.', code: 'already_owned' };
    return { status: 409, error: '이미 다른 사람이 구매한 선수예요.', code: 'already_sold' };
  }
  if (listing.status !== 'on_sale') return { status: 409, error: '지금은 판매하지 않는 선수예요.', code: 'not_on_sale' };
  return null;
}

/**
 * 매물을 바탕으로 구매자 소유의 새 선수를 만듭니다. 매물과 객체를 공유하지 않도록 값을 복사해요.
 */
function athleteFromListing(listing, { id, ownerId, createdAt }) {
  const made = athletes.makeAthlete({
    id, ownerId,
    name: listing.name,
    story: listing.story,
    position: listing.position,
    potentialStats: Object.assign({}, listing.potentialStats),
    level: listing.level,
    exp: 0,
    createdAt,
    // 매물에서 본 성격 그대로(저장값이 없으면 매물 ID로 정해진 성격을 고정해 둬요)
    wsStyle: athletes.styleKeyOf(listing),
    traitKey: listing.traitKey || undefined, // 없으면 필드를 만들지 않고 매물 ID 해시(traitSeed)로 정해요
  });
  // 매물에서 본 특성이 산 뒤에도 그대로 이어지도록 매물 ID를 특성 씨앗으로 남겨요(v8).
  if (made.athlete) made.athlete.traitSeed = listing.id;
  return made;
}

// 사용자에게 보여 주는 매물 정보(구매자 ID 같은 내부 정보는 빼고, 현재 능력치를 계산해 붙입니다).
function publicView(listing) {
  return {
    id: listing.id,
    name: listing.name,
    story: listing.story,
    position: listing.position,
    level: listing.level,
    price: listing.price,
    status: listing.status,
    statusLabel: STATUS_LABEL[listing.status] || listing.status,
    potentialStats: listing.potentialStats,
    currentStats: athletes.currentStats(listing),
    hpMax: Math.round(volley.hpMax(athletes.currentStats(listing)) * 10) / 10,
    trait: athletes.traitOf(listing),
    style: athletes.styleOf(listing),
    wsStyle: listing.wsStyle || null,
    traitKey: listing.traitKey || null,
    createdAt: listing.createdAt,
  };
}

module.exports = { STATUSES, STATUS_LABEL, makeListing, updateListing, checkPurchasable, athleteFromListing, publicView };
