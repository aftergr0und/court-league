'use strict';

// 선수 성장(레벨) 공식을 한곳에 모았습니다. 숫자만 바꾸면 다음 계산부터 반영돼요.
// 경험치·훈련 비용 등 나머지 성장 수치는 4단계(선수 성장 시스템)에서 이 파일에 추가합니다.

const MAX_LEVEL = 30; // (2026-12 변경: 50 → 30. 기존 30 초과 선수는 migrate.migrateV4toV5에서 30으로 맞춰요)
const MIN_LEVEL = 1;
// 계정을 만들 때 받는 기본 선수 3명과 리그 초기화 뒤 선수의 시작 레벨(2026-12 결정: 10)
const START_LEVEL = 10;

// 레벨 1에서는 잠재능력치의 50%, 최고 레벨(30)에서는 100%에 도달합니다.
// S(L) = S_max × (START_FRACTION + (1 - START_FRACTION) × (L - 1) / (MAX_LEVEL - 1))
const GROWTH = { startFraction: 0.5 };
const EXP = { base: 80, perLevel: 15 };

function clampLevel(level) {
  const n = Math.round(Number(level));
  if (!Number.isFinite(n)) return MIN_LEVEL;
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, n));
}

// 잠재능력치(sMax)와 레벨로 현재 능력치를 구합니다. 정수로 반올림해요.
function currentStatValue(sMax, level) {
  const L = clampLevel(level);
  const frac = GROWTH.startFraction + (1 - GROWTH.startFraction) * (L - MIN_LEVEL) / (MAX_LEVEL - MIN_LEVEL);
  return Math.round(sMax * frac);
}

// 경기 기여도 → 경험치 → 레벨업 (4단계: 선수 성장 시스템)
// 레벨 L에서 L+1로 올라가는 데 필요한 경험치: 80 + 15 × (L - 1)  (2026-12: 100 + 25 × (L - 1)에서 더 쉽게)
// (레벨이 오를수록 다음 레벨까지 조금씩 더 많은 경험치가 필요해집니다.)
function expToNext(level) {
  const L = clampLevel(level);
  return EXP.base + EXP.perLevel * (L - MIN_LEVEL);
}

// 선수에게 경험치를 지급합니다. 한 번에 여러 레벨이 오를 수 있고(이월 처리),
// 이미 최고 레벨(MAX_LEVEL)이면 더 이상 레벨업이 없으므로 경험치를 쌓지 않고 버립니다
// (의미 없는 경험치를 영구히 데이터에 쌓아 두지 않기 위함).
// 반환값은 athlete를 바꾸지 않는 순수 결과입니다: { level, exp, leveledUp, levelsGained }.
function grantExp(athlete, amount) {
  let level = clampLevel(athlete.level);
  let exp = Math.max(0, Number(athlete.exp) || 0);
  const gain = Math.max(0, Math.round(Number(amount) || 0));

  if (level >= MAX_LEVEL) return { level: MAX_LEVEL, exp: 0, leveledUp: false, levelsGained: 0 };

  exp += gain;
  let levelsGained = 0;
  while (level < MAX_LEVEL) {
    const need = expToNext(level);
    if (exp < need) break;
    exp -= need;
    level += 1;
    levelsGained += 1;
  }
  if (level >= MAX_LEVEL) {
    level = MAX_LEVEL;
    exp = 0; // 만렙에 도달하면 더 쓸 곳이 없는 남은 경험치는 버립니다.
  }
  return { level, exp, leveledUp: levelsGained > 0, levelsGained };
}

module.exports = { MAX_LEVEL, MIN_LEVEL, START_LEVEL, GROWTH, EXP, clampLevel, currentStatValue, expToNext, grantExp };
