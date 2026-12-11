'use strict';

// 데이터 버전 1(사용자 계정에 roster가 직접 들어있던 시절) → 2(사용자/선수 분리, 능력치 0~200).
// 순수 함수입니다: 입력 데이터를 바꾸지 않고 새 데이터를 돌려줘요. 실패하면 예외를 던지고, 그러면
// store.js가 원본 파일을 그대로 둡니다(덮어쓰지 않음).

const crypto = require('node:crypto');
const volley = require('./volley');
const athletes = require('./athletes');
const progression = require('./progression');
const cfg = require('./config');
const shop = require('./shop');
const { Rng } = require('./volley/rng');

const newAthleteId = () => 'ath_' + crypto.randomBytes(6).toString('hex');

// 예전 1~100 능력치를 0~200으로 옮깁니다(두 배, 범위 밖으로 나가지 않게 정리).
function doubleStat(raw) {
  const n = Math.round(Number(raw) * 2);
  if (!Number.isFinite(n)) return 0;
  return Math.min(volley.balance.stats.max, Math.max(volley.balance.stats.min, n));
}

function migratedPotentialStats(oldStats, pos) {
  if (!oldStats) return volley.defaultRoster()[pos]; // 예전에도 "로스터 없음 = 기본 능력치"였어요.
  return {
    defense: doubleStat(oldStats.defense),
    speed: doubleStat(oldStats.speed),
    attack: doubleStat(oldStats.attack),
    penetration: Math.min(volley.balance.stats.penetrationMax, Math.max(0, Math.round(Number(oldStats.penetration) || 0))),
  };
}

const POS_NAME = { S: '기존 세터', L: '기존 리베로', WS: '기존 윙스파이커' };
const MIGRATION_STORY = '예전 능력치 시스템에서 이어받은 선수예요. 능력치는 관리자가 바꿀 수 있어요.';

function migrateV1toV2(data, opts = {}) {
  const now = opts.now || Date.now;
  const t = now();
  const newAthletes = (data.athletes || []).slice();
  const players = (data.players || []).map((p) => {
    const next = Object.assign({}, p);
    delete next.roster;
    const ownedAthleteIds = [];
    const lineup = {};
    for (const pos of volley.POSITIONS) {
      const potentialStats = migratedPotentialStats(p.roster && p.roster[pos], pos);
      const id = newAthleteId();
      const made = athletes.makeAthlete({
        id, ownerId: p.id, name: POS_NAME[pos], story: MIGRATION_STORY, position: pos,
        potentialStats, level: progression.MAX_LEVEL, exp: 0, createdAt: t,
      });
      if (made.error) throw new Error(`마이그레이션 실패(${p.id}/${pos}): ${made.error}`);
      newAthletes.push(made.athlete);
      ownedAthleteIds.push(id);
      lineup[pos] = id;
    }
    next.ownedAthleteIds = ownedAthleteIds;
    next.lineup = lineup;
    return next;
  });
  return Object.assign({}, data, { version: 2, players, athletes: newAthletes });
}

// 버전 2 → 3: 계정에 로그인 PIN 자리를 마련합니다(평문 PIN은 절대 저장하지 않음).
// 기존 계정은 아직 PIN이 없는 상태(pinHash: null)로 두고, mustChangePin을 켜 둡니다.
// 실제 임시 PIN 발급은 관리자가 /#admin에서 "임시 PIN 일괄 발급"을 눌러야 이뤄집니다(여기서는 하지 않음).
function migrateV2toV3(data) {
  const players = (data.players || []).map((p) => {
    if (p.pinHash !== undefined) return p; // 이미 필드가 있으면 손대지 않음(방어적)
    return Object.assign({}, p, { pinHash: null, mustChangePin: true });
  });
  return Object.assign({}, data, { version: 3, players });
}

// 버전 3 → 4: 경제 시스템 도입. 계정에 재화(currency)를 채우고, 거래 내역(transactions) 배열을 마련합니다.
// 기존 계정도 시작 재화를 동일하게 받습니다(이미 있던 계정이라고 불이익을 주지 않음).
function migrateV3toV4(data) {
  const players = (data.players || []).map((p) => (p.currency !== undefined ? p : Object.assign({}, p, { currency: cfg.ECONOMY.startCurrency })));
  return Object.assign({}, data, { version: 4, players, transactions: data.transactions || [] });
}

// 버전 4 → 5: 최고 레벨이 50에서 30으로 바뀌었어요. 30을 넘는 선수와 시장 매물은 30으로 맞추고(그 레벨이면 능력치가 잠재능력치 100%),
// 최고 레벨이 된 선수의 남은 경험치는 버립니다. 30 이하인 선수는 레벨을 그대로 두어요(같은 레벨이면 능력치가 오히려 올라요).
function migrateV4toV5(data) {
  const MAX = progression.MAX_LEVEL;
  const athletes = (data.athletes || []).map((a) => (a.level > MAX || (a.level === MAX && a.exp) ? Object.assign({}, a, { level: Math.min(a.level, MAX), exp: 0 }) : a));
  const market = (data.market || []).map((l) => (l.level > MAX ? Object.assign({}, l, { level: MAX }) : l));
  const out = Object.assign({}, data, { version: 5, athletes });
  if (data.market) out.market = market;
  return out;
}

// 버전 5 → 6 (v15 개편): 모든 선수에 등급(grade)과 특성(traitKey, 명시값)을 채우고, S급 캐릭터 풀(legends)을 마련합니다.
// - 기본 선수(traitSeed 없음 + 능력치가 defaultRoster와 같음): 'C', 그 포지션 1스텝 특성 중 선수 ID 해시로 하나
// - 예전 시장에서 산 선수(traitSeed 있음): max(능력치 판정 등급, 'A'), 예전에 보이던 특성 그대로
// - 그 밖(관리자가 능력치를 바꾼 기본 선수 등): 능력치 판정 등급, 등급 규칙에 따라 선수 ID로 특성 결정
//   (예전 ID 해시 특성은 3스텝이라, 등급이 A 이상이면 그대로 지켜요)
// 시장(db.market)은 그대로 둡니다. 계정의 상점 상태(player.shop)는 첫 접속 때 생겨요.

// v14까지 쓰던 15종 특성의 순서. 예전 ID 해시는 이 순서(포지션으로 거른 목록)로 정해졌으니, 새 카탈로그(30종)로
// 계산하면 선수가 보던 특성이 바뀌어요. 그래서 옛 순서를 여기에 고정해 둡니다.
const LEGACY_TRAIT_ORDER = ['clutch', 'iron', 'quickstep', 'wall', 'playmaker', 'trickster', 'digger', 'server', 'cannon', 'precision', 'stamina', 'anchor', 'blaster', 'sniper', 'safehands'];

function legacyTraitKeyOf(a) {
  const T = volley.balance.traits || {};
  const keys = LEGACY_TRAIT_ORDER.filter((k) => T[k] && T[k].pos.includes(a.position));
  if (!keys.length) return null;
  if (a.traitKey && keys.includes(a.traitKey)) return a.traitKey; // 관리자가 골라 둔 특성(v12)
  if (!a.id) return null;
  let h = 2166136261;
  for (const ch of String(a.traitSeed || a.id)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return keys[h % keys.length];
}

// 능력치(레벨 아닌 잠재능력치)가 계정을 만들 때 받는 기본 로스터와 같은지(리베로 민첩성 기본 100 포함)
function isDefaultStats(a) {
  const d = volley.defaultRoster()[a.position];
  const p = a.potentialStats || {};
  if (!d) return false;
  for (const k of ['defense', 'speed', 'attack', 'penetration']) if (Number(p[k]) !== d[k]) return false;
  if (volley.hasAgility(a.position)) return Number(p.agility == null ? volley.balance.stats.agilityDefault : p.agility) === d.agility;
  return true;
}

function migrateV5toV6(data, opts = {}) {
  const now = opts.now || Date.now;
  const rank = athletes.gradeRank;
  const out = (data.athletes || []).map((a) => {
    let grade, traitKey;
    if (a.traitSeed) {
      const g = athletes.gradeOfStats(a.position, a.potentialStats);
      grade = rank(g) >= rank('A') ? g : 'A';
      traitKey = legacyTraitKeyOf(a);
    } else if (isDefaultStats(a)) {
      grade = 'C';
      traitKey = athletes.starterTraitKey(a.id, a.position);
    } else {
      grade = athletes.gradeOfStats(a.position, a.potentialStats);
      const legacy = legacyTraitKeyOf(a);
      if (rank(grade) >= rank('A')) traitKey = legacy;
      else traitKey = shop.rollTraitKey(new Rng(shop.fnv(a.id + '|trait')), grade, a.position);
    }
    return Object.assign({}, a, { grade, traitKey: traitKey || null });
  });
  const legends = Array.isArray(data.legends) && data.legends.length ? data.legends : shop.exampleLegends(now());
  return Object.assign({}, data, { version: 6, athletes: out, legends });
}

const MIGRATIONS = { 1: migrateV1toV2, 2: migrateV2toV3, 3: migrateV3toV4, 4: migrateV4toV5, 5: migrateV5toV6 };
const CURRENT_VERSION = 6;

// 데이터 버전이 최신이 될 때까지 순서대로 적용합니다(지금은 1→2 하나뿐).
function migrateToCurrent(data) {
  let cur = data;
  let from = cur.version || 1;
  while (from < CURRENT_VERSION) {
    const step = MIGRATIONS[from];
    if (!step) throw new Error(`버전 ${from}에서 올리는 방법을 몰라요.`);
    cur = step(cur);
    from = cur.version;
  }
  return cur;
}

module.exports = { migrateV1toV2, migrateV2toV3, migrateV3toV4, migrateV4toV5, migrateV5toV6, legacyTraitKeyOf, migrateToCurrent, CURRENT_VERSION };
