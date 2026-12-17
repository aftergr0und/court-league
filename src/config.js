'use strict';

// 리그 규칙을 한곳에 모았습니다. 숫자를 바꾸면 순위와 티어가 다음 계산부터 바로 바뀝니다.
const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

module.exports = {
  DAY,

  // ELO
  // (2026-12-10 Song 요청: 시작 점수 1000 → 500. 점수는 경기 기록으로 매번 다시 계산하므로 기존 선수도 모두 500점 기준으로 바뀝니다.)
  START_RATING: 500,
  K_FACTOR: 96, // 클수록 한 경기의 점수 변동이 커집니다. (12/11 Song 요청 'elo 성장폭 대폭 늘리기': 32 → 96, 비슷한 상대를 이기면 약 +48)

  // 티어: 점수가 min 이상이면 해당 티어입니다. (브론즈는 그 아래 전부)
  // (2026-12-10 Song 요청: 티어 간격 100 → 150점으로 넓히고, 각 티어를 3·2·1 세 단계(50점씩)로 나눔. 1이 가장 높아요.)
  TIERS: [
    { id: 'bronze', name: '브론즈', min: 0 },
    { id: 'silver', name: '실버', min: 650 },
    { id: 'gold', name: '골드', min: 800 },
    { id: 'platinum', name: '플래티넘', min: 950 },
    { id: 'diamond', name: '다이아', min: 1100 },
    // (12/12 Song 요청: 다이아 위에 마스터·정복자. 간격은 똑같이 150점)
    { id: 'master', name: '마스터', min: 1250 },
    { id: 'conqueror', name: '정복자', min: 1400 },
  ],
  TIER_DIVISIONS: 3,
  // 점수 일괄 조정(league.computeLeague가 경기 순서 사이에 끼워 적용). at 시각에 점수가 minRating 이상인 선수에게 delta.
  // (12/12 Song 요청 '티어 인플레': 실버(650) 이상 플레이어 -200. 되돌리려면 이 항목을 지우면 돼요.)
  RATING_ADJUSTMENTS: [
    { id: 'deflate-2026-12-12', at: Date.UTC(2026, 11, 12, 14, 0, 0), minRating: 650, delta: -200 },
  ],
  // 낮은 티어 상승 보정(12/13 Song 요청): 경기 전 점수가 below(플래티넘) 미만인 선수는 이길 때 gainMul배, 질 때 lossMul배로 바뀌어요.
  // 유저가 적어도 위로 올라갈 수 있게 상승폭을 하락폭보다 크게 합니다. since 이후에 끝난 경기에만 적용돼요(지난 경기 점수는 그대로).
  LOW_TIER_BOOST: { below: 950, gainMul: 1.5, lossMul: 1, since: Date.UTC(2026, 11, 12, 15, 30, 0) },
  // 티어 차이 규칙(12/11 Song 요청): 경기 전 점수 기준 큰 티어(브론즈 0 … 다이아 4)가 minGap단계 이상 벌어지면
  // ELO 상승·하락(양쪽 모두)과 재화 보상이 이 배율로 줄어요. 플레이어 경기와 랭크 가상 상대 경기에 모두 적용됩니다.
  TIER_GAP: { minGap: 4, eloMul: 0.25, rewardMul: 0.25 }, // minGap은 세부 티어 단계 수(브론즈 3 → 2 → 1 → 실버 3 …)

  // 최고 티어: 1위를 holdMs 동안 연속으로 지키면 얻고, 1위를 뺏기면 사라집니다.
  CHAMPION: { id: 'champion', name: '챔피언', holdMs: 4 * DAY },

  // 경기 신청
  PIN_DIGITS: 4,
  PIN_MAX_ATTEMPTS: 5, // PIN을 이만큼 틀리면 그 경기는 취소됩니다.

  // 로그인(계정) PIN — 경기 신청 PIN과는 별개입니다.
  LOGIN_PIN_DIGITS: 4,
  LOGIN_PIN_MAX_ATTEMPTS: 10, // 이 횟수만큼 틀리면 잠시 잠깁니다(계정은 그대로 남아요).
  LOGIN_PIN_LOCK_MS: 10 * 60 * 1000,
  WAITING_TTL_MS: DAY, // (예전 값) 입장 대기 만료 — 지금은 MATCH_START_TTL_MS가 먼저 적용돼요
  MATCH_START_TTL_MS: 60 * 1000, // (12/17 Song) 경기 신청 뒤 1분 안에 경기가 시작되지 않으면(입장·시작 전) 자동 취소
  PLAYING_TTL_MS: 12 * HOUR, // 결과를 입력하지 않으면 이 시간 뒤 만료(점수 반영 없음)
  SIM_START_DELAY_MS: 6000, // '경기 시작'을 누르고 이만큼 뒤에 경기가 시작됩니다(카운트다운). 모두가 같은 시각에 봅니다.
  MAX_OPEN_MATCHES: 5, // 한 사람이 동시에 시작해 둘 수 있는 경기 수

  NAME_MAX: 12,
  // 자가 가입: 한 IP에서 이 시간 동안 만들 수 있는 계정 수(장난 가입 방지)
  SIGNUP: { windowMs: 60 * 60 * 1000, maxPerWindow: 5 },

  // 경제 시스템: 경기 보상 공식 R = baseReward × M(점수차) × E(평균 ELO) × W(승패)
  ECONOMY: {
    startCurrency: 1000, // 계정을 처음 만들 때 주는 재화
    baseReward: 100,
    scoreDiffMax: 10, // 이 이상 점수차가 나도 점수차 보정은 더 커지지 않음
    eloBase: 500, // 평균 ELO 보정의 기준점(시작 점수와 같게: 처음 경기의 보상이 예전과 같아요)
    eloScale: 2000, // 평균 ELO가 이만큼 올라갈 때마다 보정이 1 늘어남
    eloMin: 0.75,
    eloMax: 1.5,
    winMultiplier: 1.5,
    lossMultiplier: 1.0,
  },

  // 선수 성장: 경기 기여도 기반 경험치 지급 + 훈련(재화로 경험치 구매)
  GROWTH: {
    // 경기당 EXP_i = matchBaseExp + matchBonusExp × (해당 선수 기여도 / 팀 전체 기여도)
    // 기여도 합이 0인 경우(아무도 성공 동작을 못 쌓은 극단적인 경기)에는 보너스 없이 base만 균등 지급합니다.
    matchBaseExp: 60, // (12/11: 20 → 60, 경기 경험치 3배)
    matchBonusExp: 90, // (12/11: 30 → 90)
  },
  // 선수 시장: 관리자가 등록하는 매물의 가격 상한과, 레벨을 따로 정하지 않았을 때의 시작 레벨.
  MARKET: {
    priceMax: 1000000,
    defaultLevel: 1,
  },
  // 개인 상점(v15): 30분마다 사람마다 따로 초기화. 가격 = gradeBase × 능력치 보정(0.85~1.15) + 특성 스텝 가산.
  SHOP: {
    periodMs: 10 * 60 * 1000, // (12/11: 30분 → 10분)
    slots: 6, // 0~2번은 S/L/WS 고정, 3~5번은 랜덤 포지션
    odds: { C: 0.36, B: 0.32, A: 0.2, S: 0.12 }, // D급은 팔지 않아요 (12/11: A 15% → 20%, S 3% → 12%)
    basePrice: { D: 150, C: 400, B: 1000, A: 2200, S: 5000, 'S+': 8000 }, // S+(v25)는 상점에 안 나오고 방출 환급 계산에만 써요 // D는 상점에 안 나오고 방출 환급 계산에만 써요
    stepBonus: { 0: 0, 1: 100, 2: 300, 3: 700, 4: 1500, 5: 3000 },
    priceMul: { A: 1.8, S: 1.8 }, // (12/13 Song '1.5~2배') 상점 구매가만 올려요. 방출 환급(basePrice × releaseRate)과 관리자가 직접 적은 S급 가격은 그대로
    rerollBase: 100, // n번째 새로고침 비용 = rerollBase × n
    releaseRate: 0.3, // 방출하면 gradeBase × releaseRate 환급
    priceMax: 1000000, // S급 캐릭터 직접 가격 상한
  },
  // 노력(v16): 경기 보상으로 받고 훈련·방출에 쓰는 재화.
  EFFORT: { matchWin: 25, matchLoss: 15, practiceWin: 12, practiceLoss: 7, releaseRate: 0.25, expPerEffort: 4 },
  // 한계 돌파(v23): 사용 기록 기준과 뽑기 비용. need는 한 선수가 주전으로 약 25경기 뛰면 도달하도록 시뮬레이션으로 맞췄어요
  // (기본 로스터 미러전 400판 = 팀 800개 기준, 선수 1명의 경기당 평균: WS 스파이크 성공 4.79 / S 토스 16.68 / L 디그 0.39 + 리시브 14.92 = 15.31 → ×25 ≈ 120 / 417 / 383).
  // 집계 방식은 athletes.usageFromEvents 주석 참고. 비용은 노력. 첫 뽑기와 다시 뽑기 모두 150.
  LIMIT_BREAK: {
    need: { WS: 120, S: 420, L: 380 },
    minGrade: 'A', // 이 등급 이상(A, S)만 한계 돌파 가능. 사용 기록은 모든 선수가 쌓음
    draw: { first: 150, redraw: 150 },
    weights: { 1: 0.45, 2: 0.35, 3: 0.2 },
  },
  // (12/13 Song) 선수 강화: 최고 레벨(30) 선수를 재화로 최대 5강까지. 확률은 성공·실패(그대로)·하강(한 단계 내려감).
  //   steps[i] = (i)강 → (i+1)강 도전. (12/13 Song 2차) 엔드 콘텐츠라 진입 비용을 높게: 1강 30,000 ~ 5강 80,000, 대신 확률은 5강 성공 25% 기준으로 조금 높게.
  //   능력치: 강화 1단계마다 레벨 능력치(방어·스피드·공격·민첩)의 +statPct%. 관통은 그대로. 5강이면 +7.5%예요.
  ENHANCE: {
    max: 5,
    statPct: 1.5,
    steps: [
      { cost: 30000, success: 0.85, down: 0 },
      { cost: 42000, success: 0.65, down: 0.005 },
      { cost: 55000, success: 0.5, down: 0.01 },
      { cost: 67000, success: 0.36, down: 0.015 },
      { cost: 80000, success: 0.25, down: 0.02 },
    ],
  },
  // (12/13 Song) 도깨비 시장: 도깨비 특성 S급 선수는 일반 상점에 안 나오고, 도깨비 리그 기간에만 여기서 한정 판매해요.
  DOK_MARKET: { price: 150000 },
  // (12/14 Song 요청) 우주 정거장: 코스믹 리그 기간에만 한정 판매. 특성(traitKey)별 가격.
  COSMIC_MARKET: { prices: { comet_ex: 300000, gravity_set: 150000, event_horizon: 150000 } },
  SNACK_BAR: { prices: { sand_set: 300000, tsunami: 300000, tidal_ex: 300000 }, recipe: { coral: 13, pearl: 10, scale: 8, tooth: 8 } },
  TRAINING: {
    // 선수 1명을 대상으로 노력을 내고 즉시 경험치를 지급하는 훈련 등급.
    basic: { effort: 10, exp: 40 },
    focused: { effort: 25, exp: 110 },
    special: { effort: 50, exp: 240 },
  },
};
