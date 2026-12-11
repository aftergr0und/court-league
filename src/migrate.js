'use strict';

// 데이터 버전 1(사용자 계정에 roster가 직접 들어있던 시절) → 2(사용자/선수 분리, 능력치 0~200).
// 순수 함수입니다: 입력 데이터를 바꾸지 않고 새 데이터를 돌려줘요. 실패하면 예외를 던지고, 그러면
// store.js가 원본 파일을 그대로 둡니다(덮어쓰지 않음).

const crypto = require('node:crypto');
const volley = require('./volley');
const athletes = require('./athletes');
const progression = require('./progression');
const cfg = require('./config');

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

const MIGRATIONS = { 1: migrateV1toV2, 2: migrateV2toV3, 3: migrateV3toV4, 4: migrateV4toV5 };
const CURRENT_VERSION = 5;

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

module.exports = { migrateV1toV2, migrateV2toV3, migrateV3toV4, migrateV4toV5, migrateToCurrent, CURRENT_VERSION };
