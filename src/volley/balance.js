'use strict';

// 배구 경기 시뮬레이션의 모든 밸런스 수치입니다. 여기 숫자만 바꾸면 다음 경기부터 달라집니다.
//
// 좌표계(옆에서 본 2D 코트): x는 코트 길이 방향(m, 0~24, 네트는 x=12), y는 바닥에서의 높이(m).
// 팀 0(BLUE)은 왼쪽(x<12)에서 오른쪽으로, 팀 1(RED)은 오른쪽에서 왼쪽으로 공격합니다.
// 공은 중력만 받는 포물선으로 움직이고, 공의 속도는 { vx, vy } 2차원 벡터로 다룹니다.

module.exports = {
  version: 28,// 27: 코스믹 리그 — 5스텝 코스믹 코트(게이지 3단계·빅뱅), 4스텝 코메트 스파이크 EX·그래비티 토스·이벤트 호라이즌, 코스믹 전용 3스텝 4종, 우주 기믹(태양풍·감마선 폭발·블랙홀·유성우) / 26: 개성 특성 — 4스텝 환영 페이크·카운터 토스·역습 디그·생명 착취, 3스텝 패시브 템포 체인저·승부사 토스·도발·랠리 러너·무회전 서브·광전사 / 25: 도깨비 리그 — 5스텝 특성 도깨비 수호신(도깨비불·도깨비 방망이), 도깨비 테마 특성 7종(exclusive), S+ 등급 / 24: 전 특성 단독 승률 재조정(헌터에 상대 리시브 감점·리시브 무시 추가; 클러치·지구력·순발력·퀵 콤비 EX·점프 서브 EX·정밀 토스 EX·절대 방어·오로라 토스·제로 템포·스나이퍼·1~2스텝 일부 상향, 점프 서브·디그 장인 소폭 하향. docs/v15-balance.md v24) / 23: 한계 돌파(추가 특성) / 22: 3스텝 강한 특성 5종을 4스텝으로 승격(캐논 EX·철벽 블록·헌터 토스·철벽 디그·헌터 EX, 수치 재조정)하고, 비슷한 특성은 같은 이름 줄기+접미사(헌터/헌터 EX 등)로 계열(family) 표기 / 21: 세터의 세 번째 터치 넘기기(free_return)는 공격력과 무관하게 안전한 깊이로 넘겨 범실(주로 아웃)을 줄임 / 20: 3스텝 특성 개편(캐논·철벽·서브 마스터·강철 체력·스나이퍼가 액티브로, 새 액티브 6종·패시브 6종 추가) / 19: 새 4스텝 특성 3종(오로라 토스·타이달 디그·코메트 스파이크, 지속형 액티브) / 17: 스파이크 데미지는 구속이 결정(공격력 항 축소·구속 지수 2.0), 공격력별 구속 편차 확대, 네트 2.9m·타점 상향 / 16: 능력치 차이 증폭(amp, pivot 100) / 3: 스파이크 구속 데미지, 리베로 회복 3배, 관통 후 회복(6단계) / 4: 공격력 전반 상향(경기 템포), 스파이크 구속 배율 데미지 / 5: 코트 18m→24m 확장 / 6: 세터 페인트, 기세, 팀 전술, MVP, 역전의 흐름 / 7: 서브 3종, 속공, 높은 토스·타점 / 8: 블로킹, 작전 타임, 선수 특성 / 9: 슬라이딩 리시브 상향, 더 높은 토스·타점 / 10: 관통력 너프(약한 공은 버팀, 극적인 세이브), 서브 구속 / 11: 윙스파이커 성격, 4터치 방지 / 12: 스파이크 서브 확률 소폭 하향·성능 강화 / 13: 특성 전체 버프, 새 특성 6종 / 14: 스나이퍼 리워크(체력 최저 선수 리시브 무시) / 15: 선수 등급·특성 스텝 개편(스텝 1·2 능력치 특성, 3·4스텝 액티브: 헌터·스카이 스파이크·제로 템포·절대 방어, 패시브 최후의 저항)

  // 코트 확장 패치(v5): 18m(네트 9m) → 24m(네트 12m). 수비 범위가 넓어져 더 많이 뛰고 슬라이딩도 잦아요.
  // 깊은 곳을 노릴 수 있어 공도 빨라지므로 이동 속도·리시브 구속 기준·스파이크 기준 구속을 함께 올려 템포·승률을 예전과 비슷하게 맞췄어요.
  court: { length: 24, netX: 12, netHeight: 2.9 }, // (v17 시각 개선: 2.43 → 2.9m. 타점·블로킹 손 높이도 같은 만큼 올림),
  gravity: 9.8,
  teamLabels: ['BLUE', 'RED'],
  teamLabelGa: ['가', '가'], // "BLUE가", "RED가"처럼 붙는 조사

  rules: {
    setPoints: 10, // 10점 선취
    winBy: 2, // 9:9 이후에는 2점 차가 날 때까지 듀스
    setsToWin: 1, // 단판. 3세트 2선승으로 바꾸려면 2
    maxPointsPerSet: 60, // 극단적인 능력치에서도 경기가 끝나도록 하는 안전장치
  },

  // 포지션별 역할. 새 포지션은 여기에 한 줄 추가하면 엔진이 그대로 씁니다.
  roles: {
    S: { canSet: true, reactionMs: 160, receive: { successBonus: -0.10, perfectBonus: -0.10, priorityMs: 0 } },
    L: { canReceive: true, regen: true, reactionMs: 190, receive: { successBonus: 0.15, perfectBonus: 0.12, priorityMs: 250 } },
    WS: { canReceive: true, canAttack: true, canServe: true, reactionMs: 230, receive: { successBonus: 0, perfectBonus: 0, priorityMs: 0 } },
  },

  // 능력치 (1~100, 관통력은 0~4단계)
  stats: { min: 0, max: 200, overMax: 300, penetrationMax: 4, agilityDefault: 100, tossDefault: 100 }, // overMax: 경기 엔진이 받는 최댓값(강화로 200을 넘긴 선수) // 능력치 범위는 여기서만 바꿉니다(athletes.js도 이 값을 그대로 씁니다)
  // HP_MAX = 36 + 0.3 × 방어력 (체력 하향 패치: 예전 45 + 0.375 × 방어력의 80%. 방어 0 → 36, 100 → 66, 200 → 96)
  hp: { base: 36, perDefense: 0.3 },
  // 능력치 차이 증폭(v16): 엔진 계산식에 쓰는 능력치 = pivot + k × (능력치 − pivot) (0~max로 제한).
  // pivot(100) 근처 성능은 v15와 같고, 높으면 더 좋고 낮으면 더 나빠져요(이동속도·체력·구속·데미지·서브 확률·블로킹·리시브 반응/감점 모두 이 값을 써요).
  // 값이 [a, b]면 a는 기준 아래, b는 기준 위 기울기예요(높은 쪽을 더 가파르게 해서 A·S급 차이가 크게 느껴지게 함).
  amp: { pivot: 100, max: 300, speed: [1.4, 2.0], defense: [1.4, 2.9], attack: [1.4, 2.9], agility: [1.4, 2.9], toss: [1.4, 2.9] },
  speed: { baseMps: 7.0, minMul: 0.5, maxMul: 1.5 }, // (코트 확장 패치: 5.5 → 7.0) // 스피드 0~200 → 이동속도 50~150%(v16: 70~130%에서 확대, 100에서 100%는 그대로)

  // DAMAGE = 14 + 0.2 × 공격력 × 공격 종류 보정
  // (공격력 상향 패치: 예전 9 + 0.125 × 공격력. 경기 템포를 빠르게 하려고 전반적으로 올림)
  damage: {
    base: 14,
    perAttack: 0.2,
    types: { serve_normal: 0.8, serve_strong: 1.0, serve_spike: 1.3, serve_float: 0.8, serve_stand: 0.6, spike_normal: 1.0, spike_strong: 1.2, spike_quick: 1.05, free: 0.5, free_return: 0.5, dump: 0.5, feint: 0.4, riposte: 0.8 },
    // 윙스파이커 스파이크만: 실제 발사 구속 v(m/s, 발사 순간 속도 벡터의 크기)가 빠를수록 데미지를 더합니다.
    // 구속 배율 방식: D = D_base × clamp((v / vRef)^power, minMul, maxMul), 최종 데미지는 maxDamage를 넘지 않음.
    // vRef 16m/s(약 58km/h, 실측 평균 구속)에서 배율 1.0. 느리면 최소 0.4배, 빠르면 최대 2.2배(약 95km/h 이상).
    // 실측 스파이크 구속은 대략 8~40m/s(29~145km/h). 서브·자유공격에는 적용하지 않아요.
    // (구속 편차 패치: 예전 가산 방식 v0 11, k 0.06, maxBonus 20 — 느린 공과 빠른 공의 데미지 차이가 작았음)
    // (코트 확장 패치: vRef 16 → 19. 코트가 길어져 평균 구속이 약 57 → 68km/h로 올라서 기준도 함께 올림)
    // (코트 확장 패치: power 1.6 → 1.2. 긴 코트에서 구속 편차가 커져서, 데미지 편차가 예전(약 17~71)과 비슷한 19~67이 되도록)
    // (v17 구속 중심 데미지: 스파이크의 기본 데미지는 spikeBase + spikePerAttack × 공격력 × 종류 보정으로 공격력 영향을 줄이고(공격력 30→300에서 약 1.7배, 예전 약 4배),
    //  구속 배율을 vRef 19→22, power 1.2→2.0, 범위 0.4~2.2 → 0.25~2.6로 키워 구속 차이가 데미지 차이의 대부분을 만들어요. 공격력은 launch의 구속 기울기(perAttack)를 통해 영향을 줘요.)
    spikeBase: 30,
    spikePerAttack: 0.07,
    spikeSpeed: { vRef: 22, power: 2.0, minMul: 0.25, maxMul: 2.6, maxDamage: 80 },
  },

  // 공의 구속(수평 속도, m/s) = base + perAttack × 공격력. 데미지와는 별개로 계산합니다.
  // clearance는 네트 위로 노리는 여유 높이(m), sigmaC는 그 높이의 오차, sigmaX는 낙하지점 오차(m)입니다.
  // 강한 공격일수록 여유가 작아 네트에 걸리는 실수가 늘어요.
  launch: {
    minSpeed: 7,
    maxApex: 6.0, // 공이 이보다 높이 뜨는 지점은 노리지 않습니다(m)
    // perAttack은 능력치 범위가 0~200이라 예전(0~100) 값의 절반입니다.
    // (공격력 상향 패치: 서브·스파이크의 base와 perAttack을 올림. 예전 10/0.04, 13/0.06, 15/0.06, 18/0.08)
    serve_normal: { base: 12, perAttack: 0.05, clearance: 0.9, sigmaC: 0.3, sigmaX: 0.55 },
    serve_strong: { base: 15, perAttack: 0.075, clearance: 0.6, sigmaC: 0.3, sigmaX: 0.8 },
    // (코트 확장 패치: 스파이크 base/perAttack 18/0.09→20.5/0.045, 21/0.11→23/0.055. 긴 코트에서는 네트가 구속을 덜 막아서
    //  공격력 차이가 그대로 구속 차이가 되므로 공격력 영향을 줄였어요. 110km/h 넘는 공은 예전처럼 경기당 7번 안팎)
    // (v17 구속 편차 확대: 스파이크 base/perAttack 20.5/0.045→15.5/0.09, 23/0.055→17/0.10, 속공 18/0.04→14/0.08, 스파이크 서브 18/0.085→15/0.115. 공격력 1점당 구속이 약 2배 늘어요)
    spike_normal: { base: 15.5, perAttack: 0.09, clearance: 0.6, sigmaC: 0.3, sigmaX: 0.5 },
    spike_strong: { base: 17, perAttack: 0.10, clearance: 0.4, sigmaC: 0.3, sigmaX: 0.75 },
    free: { base: 8, perAttack: 0.015, clearance: 0.9, sigmaC: 0.3, sigmaX: 0.55 },
    // v21: 세터가 세 번째 터치로 넘기는 공. 공격력과 무관(perAttack 0)하고, 안전한 깊이로 낮은 낙하 오차로 넘겨요(예전엔 free를 그대로 써서 약 53%가 아웃).
    free_return: { minSpeed: 3, base: 7, perAttack: 0, clearance: 0.3, sigmaC: 0.2, sigmaX: 0.7, depth: [3, 9], height: 3.8, minFlightMs: 320 },
    dump: { minFlightMs: 320, minSpeed: 3, base: 6, perAttack: 0.01, clearance: 0.3, sigmaC: 0.12, sigmaX: 0.35 }, // 세터 페인트: 느리고 짧게 네트 바로 너머로
    feint: { minFlightMs: 300, minSpeed: 4, base: 10, perAttack: 0.01, clearance: 0.7, sigmaC: 0.08, sigmaX: 0.35, depth: [1.5, 3.5] }, // v26 환영 페이크: 강타 자세에서 네트 앞 빈자리로 살짝
    riposte: { minSpeed: 6, base: 14, perAttack: 0, clearance: 0.5, sigmaC: 0.2, sigmaX: 0.6, depth: [3, 10] }, // v26 역습 디그: 리베로가 받은 자리에서 그대로 되받아쳐요
    // 서브 3종(v7). serve_normal/serve_strong은 예전 경기·테스트용으로 남겨 둔 값이에요.
    //   스파이크 서브: 뛰어올라 세게 때림(빠르고 아프지만 범실이 많음)
    //   플로터 서브: 회전 없이 흔들리며 날아감(구속은 보통, 리시브 정확도를 크게 떨어뜨림)
    //   스탠딩 서브: 선 채로 안전하게 넣음(느리고 약하지만 범실이 거의 없음)
    serve_spike: { base: 15, perAttack: 0.115, clearance: 0.45, sigmaC: 0.22, sigmaX: 0.7, depth: [6.5, 10.8] }, // (v10: 네트 여유 0.6 → 0.45, 깊게 노려서 더 빠르게)
    serve_float: { base: 13, perAttack: 0.04, clearance: 0.7, sigmaC: 0.25, sigmaX: 0.6 },
    serve_stand: { base: 10, perAttack: 0.03, clearance: 1.0, sigmaC: 0.2, sigmaX: 0.45 },
    // 속공 스파이크: 빠른 토스를 바로 때려 상대 수비가 자리 잡기 전에 꽂음(구속은 보통, 정확함)
    spike_quick: { base: 14, perAttack: 0.08, clearance: 0.5, sigmaC: 0.25, sigmaX: 0.55 },
  },

  // 공이 닿는 높이(m)
  // (v7 시각 개선: 윙스파이커 타점 3.3 → 3.5m, 스파이크 서브는 뛰어서 3.4m, 스탠딩 서브는 2.6m)
  // (v17: 네트 +0.47m에 맞춰 서브 3.2/3.4/2.6 → 3.7/3.9/3.1, 스파이크 3.7 → 4.2, 토스 2.3 → 2.5(2.7은 랠리가 5% 길어져서 2.5로 타협). 네트와 타점의 높이 차는 거의 그대로라 궤도·범실률이 비슷해요)
  heights: { serve: 3.7, serveSpike: 3.9, serveStand: 3.1, spike: 4.2, set: 2.5, setLow: 1.0, receive: 0.8 },

  // 네트에서 얼마나 떨어져 서는지(m)
  // (코트 확장 패치: L 6.2→8.3, WS 3.8→5.1, serve 9.8→13. 세터·공격 위치는 네트 기준이라 그대로)
  depths: { S: 1.0, L: 8.3, WS: 5.1, serve: 13, attack: 2.4, setTarget: 1.0, serveByType: { spike: 15, float: 13.8, stand: 12.6 } }, // serveByType(v10): 서브 종류별 서는 자리(네트에서 m). 엔드라인은 12

  timing: {
    gapMs: 1800, // 랠리 사이 대기(선수 위치 정리)
    serveTossMs: 600,
    passFlightMs: { perfect: 1150, unstable: 1400 },
    tossFlightMs: { perfect: 1500, unstable: 1650, quick: 480 }, // (v9: 더 높이 1250/1400 → 1500/1650, 스파이크 타점 3.5 → 3.7. v7: 토스를 더 높이 올림 1000/1150 → 1250/1400. quick = 속공 토스)
    spikeApproachMs: 350, // 도약 준비 시간
    readySpareMs: 700, // 이만큼 여유가 있으면 공격 준비 100%
    settleMs: 400, // 점수 후 잠깐 멈춤
  },

  // 공격 쪽 판단(감독 AI)
  tactics: {
    strongServeChance: 0.4, // (예전 서브 2종용. v7부터는 아래 serveTypes를 씀)
    // 서브 종류 확률: 공격력 0일 때와 200일 때 값 사이를 이어요. 나머지 확률은 스탠딩 서브.
    //   팀 전술 serveSpikeShift만큼 스파이크 서브 확률을 더하거나 빼요(그만큼 스탠딩 서브가 줄거나 늘어요).
    serveTypes: { spike: [0.04, 0.47], float: [0.35, 0.3] }, // (v12: 스파이크 서브 확률 소폭 하향 0.05~0.55 → 0.04~0.47)
    // 속공: 리시브가 완벽하고 윙스파이커가 토스 전에 공격 위치에 도착할 수 있으면 chance 확률로 시도.
    //   윙스파이커 스피드가 높을수록 자주([스피드 0, 200]). 팀 전술 quickMul을 곱해요.
    quick: { chance: [0.06, 0.26], leadMs: 120 },
    strongSpikeChance: 0.55,
    freeBallBelowReadiness: 0.2, // 준비가 이보다 부족하면 가볍게 넘김
    targetCandidates: 4, // 후보 지점 중 수비가 가장 늦는 곳을 노림
    targetDepth: [1.0, 11.0], // 상대 코트에서 노리는 범위(네트 기준 깊이, 코트 확장 패치: 8.2 → 11)
  },

  // 리시브 판정: 성공 여부와 품질(완벽/불안정)은 따로 굴립니다.
  reception: {
    // (공격력 상향 패치: 빠른 공과 체력 소모가 리시브를 더 크게 흔들도록 wSpeed 0.28→0.45, wFatigue 0.10→0.35,
    //  wSpeedQ 0.35→0.40, wFatigueQ 0.12→0.30. 공격이 강할수록 랠리가 빨리 끝나요.)
    successBase: 0.75, wMargin: 0.38, wSpeed: 0.45, wFatigue: 0.35,
    perfectBase: 0.50, wMarginQ: 0.35, wSpeedQ: 0.40, wFatigueQ: 0.30,
    speedRef: { min: 9, max: 40 }, // 공 속도(m/s)를 0~1로 바꾸는 범위(코트 확장 패치: 8~30 → 9~40)
    clamp: [0.04, 0.97],
    spikeServePenalty: { success: 0.07, perfect: 0.15 }, // 스파이크 서브를 받을 때 감점(v12: 스파이크 서브 강화)
  floatPenalty: { success: 0.05, perfect: 0.2 }, // 플로터 서브를 받을 때 성공·완벽 확률 감점(v7)
    quickPenalty: { success: 0.02, perfect: 0.08 }, // (v11: 성격별 속공 비율이 커져서 0.1/0.15 → 0.02/0.08) 속공을 받을 때: 수비가 자리를 잡기 전이라 성공·완벽 확률 감점(v7)
    passSigma: { perfect: 0.35, unstable: 1.0 }, // 세터에게 가는 공의 오차(m)
    slideSigma: 1.3, // 슬라이딩 리시브로 올린 공의 오차(m)
    // 중계 화면용 리시브 정확도 등급 기준(판정에는 영향 없음): 세터 목표와의 오차(m)
    // perfect = 완벽한 리시브 + 오차 ≤ goodMaxErr, good = 오차 ≤ goodMaxErr, ok = 오차 ≤ okMaxErr, 그 밖·실패 = bad
    grade: { goodMaxErr: 0.6, okMaxErr: 1.5 },
    tossSigma: { perfect: 0.3, unstable: 0.9 },
    perfectToss: { minMargin: 0.1 }, // 세터가 이 정도 여유로 도착해야 완벽한 토스
  },

  // 관통력: 공격을 받은 선수의 체력이 0일 때만 작동합니다.
  penetration: {
    restitution: 0.4, // 반동 벡터의 수직 성분 유지 비율
    1: { flightMs: 1900, forceQuality: 'unstable', sigmaX: 1.1 }, // 높고 빠르게 튀어 올라 세터에게 불리
    2: { retain: 0.1, veryFastSpeed: 22, veryFastExtra: 0.05, sigmaX: 1.0 }, // (v10 너프: 0.25/0.35 → 0.1/0.05) // 속력·방향을 조금 유지
    3: { retain: 0.6, veryFastSpeed: 22, veryFastExtra: 0.2, sigmaX: 2.0, forceQuality: 'unstable' }, // 상당 부분 유지
    4: { mode: 'passThrough' }, // 리시브 과정을 건너뜀
    // (v10 너프) weakUpTo단계 이하는 강타(strongKinds)가 아니면 효과 없이 받아 낼 수 있어요(불안정한 리시브로만).
    weakUpTo: 2, strongKinds: ['spike_strong', 'serve_spike'],
    // (v10 너프) 3단계 이상은 받은 선수가 확률로 '극적인 세이브'를 해서 효과를 무효화해요. [방어 0, 200]일 때 확률
    save: { 3: [0.3, 0.55], 4: [0.2, 0.42] },
  },

  // 체력 회복
  recovery: {
    scorer: [0.2, 0.5], // 득점한 팀: 최대 체력의 20~50%
    conceder: [0.5, 0.8], // 실점한 팀: 50~80%
    rallyFullSeconds: 20, // 랠리가 이만큼 길면 회복량 최대
  },
  regen: { ratePerSec: [0.015, 0.03], lockMs: 3000 }, // 리베로 상시 회복: 초당 1.5~3%(예전 0.5~1%의 3배, 방어력이 높을수록 빠름), 0 도달 후 3초 중단(밸런스 패치: 10초 → 3초)
  // 관통이 실제로 일어나면(1~3단계 효과 적용, 또는 4단계 리시브 무시) 공을 받은 수비 선수 체력을 최대 체력의 이 비율로 즉시 회복.
  // 리베로의 10초 상시 회복 중단은 그대로 유지합니다.
  penetrationRecover: 0.5,

  // 리베로 민첩성(0~200, 기본 100): 값은 [민첩성 0일 때, 200일 때]이고 100에서 1배(예전과 같음).
  //   reactMul: 반응 시간 배율(리베로 기본 190ms → 민첩 200이면 약 162ms)
  //   speedPenaltyMul: 빠른 공일수록 리시브 성공·정확도가 떨어지는 폭의 배율(민첩할수록 빠른 스파이크도 잘 받음)
  agility: { reactMul: [1.15, 0.85], speedPenaltyMul: [1.25, 0.75] },

  // (12/14 능력치 개편, Song) 세터 전용 능력치 '토스'(0~200, 기본 100). 세터의 방어력·공격력·관통력, 리베로의 공격력·관통력은 없앴어요.
  //   값은 [토스 0일 때, 200일 때](증폭한 값 기준, 200 넘으면 그 비율로 더 커져요).
  //   sigmaMul: 토스 위치 오차 배율 / save: 불안정한 공을 완벽한 토스로 살릴 확률 / oppPenalty: 우리 팀 스파이크를 받는 상대 리시브 성공 감점
  toss: { sigmaMul: [1.9, 0.55], save: [0, 0.35], oppPenalty: [-0.12, 0.08] },
  // 없앤 능력치는 엔진 안에서 포지션마다 이 고정값을 써요(체력·받는 데미지·블로킹·서브·페인트 계산용). 화면에는 나오지 않아요.
  fixedStats: { S: { defense: 115, attack: 115, penetration: 0 }, L: { attack: 60, penetration: 0 } },

  // 리베로 슬라이딩 리시브(가끔): 공이 너무 멀어 걸어서는 닿지 못할 때 몸을 던져 받습니다.
  //   ① 상대 공격(스파이크 등)을 아무도 받지 못하는 경우, ② 팀원의 리시브 실패로 튄 공을 살리는 경우.
  //   height: 슬라이딩으로 받는 높이(m, 일반 리시브 0.8m보다 낮음) — 공이 더 내려올 때까지 시간을 법니다.
  //   reach: 걸어서 못 미치는 거리를 몸을 던져 메울 수 있는 최대 거리(m), [민첩 0, 200]
  //   chance: 조건이 맞을 때 실제로 슬라이딩을 시도할 확률, [민첩 0, 200]
  //   successPenalty / perfectPenalty: 슬라이딩 리시브의 성공·완벽 확률 감점
  //   minDist: 이보다 가까운 공은 슬라이딩하지 않음(m) — 멀어서 못 받는 공에만 몸을 던집니다.
  //   damageMul: 슬라이딩으로 받은 공격의 체력 감소 배율(밸런스 패치: 1.5배). 팀원 실패를 살리는 슬라이딩은 원래 데미지가 없어요.
  slide: { damageMul: 1.5, height: 0.3, minDist: 0.8, reach: [1.0, 2.4], chance: [0.3, 0.75], successPenalty: 0.02, perfectPenalty: 0.38 }, // (v9: 성공률 소폭 상승 0.08/0.45 → 0.02/0.38)

  // ── 재미 요소 패치(v6) ──
  // 세터 페인트(투 어택): 리시브가 완벽해 세터가 여유 있게 공 아래 섰고, 상대 수비가 모두 네트에서 멀리 있으면
  // 토스하는 척하다가 네트 바로 너머로 살짝 밀어 넣습니다. 세터의 공격력이 높을수록 자주 시도해요(예전엔 쓰이지 않던 능력치).
  //   chance = base + perAttack × 세터 공격력 (× 팀 전술 dumpMul), oppMinDepth: 상대 리시버가 모두 이만큼(m) 이상 네트에서 떨어져 있어야 시도
  dump: { base: 0.03, perAttack: 0.0003, oppMinDepth: 3.0, depth: [0.6, 2.4], height: 3.8 },

  // 기세: 한 팀이 연속으로 streak점을 내면 "기세" 상태가 됩니다(dmgMul배 데미지, 지금은 1 = 효과 없음).
  // 상대가 한 점이라도 내면 기세가 끊겨요. 크게 뒤처진 팀이 따라붙는 장면을 만들려고 너무 세게 잡지 않았어요.
  // (2026-12-10 Song 요청: 연속 득점의 공격력 상향은 없앰. 연속 득점은 중계 화면 연출로만 남아요.)
  momentum: { streak: 3, dmgMul: 1 },

  // 역전의 흐름: minDeficit점 이상 지고 있는 팀이 세터 페인트로 득점하거나, smashKmh 이상 스파이크(SMASH)로 상대 코트에 꽂아 득점하면
  // 다음 rallies번의 랠리 동안 서브·공격 데미지가 dmgMul배가 됩니다. 세트가 끝나면 사라져요.
  comeback: { minDeficit: 3, smashKmh: 110, dmgMul: 1.3, rallies: 3 },

  // 팀 전술(감독이 팀 화면에서 고름). 값이 없는 항목은 위의 기본값(tactics, dump)을 씁니다.
  //   serveSpikeShift: 스파이크 서브 확률 보정, strongSpikeChance: 강한 스파이크를 고를 확률, quickMul: 속공 확률 배율
  //   aimSigmaMul: 공격 낙하지점·네트 여유 오차 배율(1보다 크면 범실이 늘어요)
  //   receiveBonus: 리시브 성공 확률 보정, dumpMul: 세터 페인트 확률 배율
  teamTactics: {
    balanced: { label: '균형', desc: '기본 전술' },
    attack: { label: '공격형', desc: '강타를 자주 노리지만 범실이 늘어요', serveSpikeShift: 0.2, strongSpikeChance: 0.85, aimSigmaMul: 1.08 }, // (v10: 1.12 → 1.08)
    defense: { label: '수비형', desc: '안정적으로 넘기고 리시브에 집중해요', serveSpikeShift: -0.15, strongSpikeChance: 0.4, aimSigmaMul: 0.9, receiveBonus: 0.03 }, // (v10: 관통력 너프로 수비형이 강해져서 0.85/0.06 → 0.9/0.03)
    trick: { label: '변칙형', desc: '세터 페인트와 속공을 자주 섞어 허를 찔러요', dumpMul: 3, quickMul: 1.6 },
  },

  // 블로킹(v8): 상대 스파이크가 네트를 넘을 때 세터가 뛰어올라 막아요(block.js).
  //   maxDist: 세터가 네트에서 이만큼(m) 안에 있어야 시도, readyMs: 그 시각보다 이만큼 먼저 이동을 마쳐야 함
  //   reach: 네트 위로 손이 닿는 높이(m), [스피드 0, 200] / chance: 손에 닿을 확률, [방어 0, 200]
  //   quickMul·strongMul: 속공·강타일 때 확률 배율 / stuff: 닿았을 때 킬 블록 확률, [방어 0, 200] / outChance: 블록 아웃 확률
  //   softSpeed·softVy: 유효 블록으로 떠오른 공의 속도 / softDmgMul: 유효 블록 뒤 데미지 배율 / stuffSpeed: 킬 블록 공 속도
  block: { maxDist: 1.8, readyMs: 150, reach: [0.6, 1.0], chance: [0.15, 0.32], quickMul: 0.6, strongMul: 0.8, stuff: [0.07, 0.15], outChance: 0.28, outVx: 10, outVy: 3.6, outSave: { chance: [0.3, 0.65], reach: [1.6, 3.2], maxDepth: 4 }, softSpeed: 2.4, softVy: 3.2, softDmgMul: 0.4, stuffSpeed: 4 }, // (12/14 블로킹 개편, Song: 킬 블록이 너무 잦아 지루함) 블로킹 시도 0.2~0.42 → 0.15~0.32, 킬 블록 0.22~0.42 → 0.07~0.15, 블록 아웃 0.15 → 0.28, 블록 아웃 공이 더 빨리 떨어짐(vx 9→10, vy 5→3.6), outSave: 블록 아웃 공을 리베로가 쫓아가 살리기(민첩성 [0, 200]에 따른 확률·닿는 거리, 엔드라인 뒤 maxDepth m까지)

  // 선수 특성(v15 개편): 선수마다 특성 0~1개(athlete.traitKey에 저장, null이면 특성 없음). pos: 이 특성이 나올 수 있는 포지션
  //   step: 특성 스텝 1~4 / kind: 'stat'(능력치 상승) | 'passive'(조건부·상시 효과) | 'active'(쿨타임마다 감독 AI가 발동)
  //   스텝 1·2(stat)는 엔진이 몰라요: athletes.effectiveStats가 현재 능력치에 statBonus를 더해 엔진에 넘겨요(최대 200).
  //   스텝 3·4는 엔진이 키로 읽는 효과예요. 액티브는 firstMs(경기 시작 뒤 처음 쓸 수 있는 시각)·cdMs(쿨타임, 경기 시간 ms).
  //   목표 단독 승률(같은 팀에 특성 하나만 더했을 때): 1스텝 51~53% · 2스텝 54~56% · 3스텝 57~61% · 4스텝 63~68%
  traits: {
    // ── 1스텝: 간단한 능력치 상승 ──
    s1_power: { step: 1, kind: 'stat', family: 'power', label: '강타 연습', desc: '공격력 +10 (세터는 토스 +10)', pos: ['S', 'WS'], statBonus: { attack: 10 } },
    s1_guard: { step: 1, kind: 'stat', family: 'guard', label: '수비 연습', desc: '방어력 +10 (세터는 토스 +10)', pos: ['S', 'L', 'WS'], statBonus: { defense: 10 } },
    s1_dash: { step: 1, kind: 'stat', family: 'speed', label: '발놀림', desc: '스피드 +40', pos: ['S', 'L', 'WS'], statBonus: { speed: 40 } },
    s1_agile: { step: 1, kind: 'stat', family: 'agile', label: '유연성', desc: '민첩성 +10', pos: ['L'], statBonus: { agility: 10 } },
    // ── 2스텝: 여러 능력치 또는 큰 폭 상승 ──
    s2_slugger: { step: 2, kind: 'stat', family: 'power', label: '강타 연습 EX', desc: '공격력 +15', pos: ['WS'], statBonus: { attack: 15 } },
    s2_allround: { step: 2, kind: 'stat', family: 'allround', label: '공수 겸장', desc: '공격력 +13, 방어력 +16', pos: ['WS'], statBonus: { attack: 13, defense: 16 } },
    s2_core: { step: 2, kind: 'stat', family: 'guard', label: '수비 연습 EX', desc: '방어력 +19 (세터는 토스 +19)', pos: ['S', 'L'], statBonus: { defense: 19 } },
    s2_tempo: { step: 2, kind: 'stat', family: 'speed', label: '빠른 손', desc: '스피드 +34, 토스 +26', pos: ['S'], statBonus: { speed: 34, toss: 26 } }, // (12/14 능력치 개편: 세터 방어·공격이 없어져 스피드 +60·공격 +14·방어 +6 → 스피드 +34·토스 +26)
    s2_acrobat: { step: 2, kind: 'stat', family: 'agile', label: '유연성 EX', desc: '민첩성 +11, 방어력 +6', pos: ['L'], statBonus: { agility: 11, defense: 6 } },
    s2_runner: { step: 2, kind: 'stat', family: 'speed', label: '발놀림 EX', desc: '스피드 +50', pos: ['L', 'WS'], statBonus: { speed: 50 } },
    // ── 3스텝: 매우 큰 상승 또는 특수 능력(기존 15종 + 새 2종) ──
    // (2026-12-11 전체 버프 + 새 특성 6종. 특성 하나만 있을 때 팀 승률이 대략 55~60%가 되게 맞췄어요)
    clutch: { step: 3, kind: 'passive', family: 'clutch', label: '클러치', desc: '세트 막판(한쪽이 6점 이상)에 공격 데미지 ×2.2, 리시브 성공 +20%', pos: ['L', 'WS'], dmgMul: 2.2, receiveBonus: 0.2, fromPoints: 6 },
    iron: { step: 3, kind: 'active', family: 'vital', label: '강철 체력', desc: '체력이 90% 이하일 때 공을 받으면 10초 동안 받는 데미지 -75%, 리시브 성공 +15% (쿨타임 35초)', pos: ['L'], firstMs: 12000, cdMs: 35000, durationMs: 10000, recvWin: true, trigHp: 0.9, buffDamageTakenMul: 0.25, buffReceiveBonus: 0.15 }, // (v20 패시브 → 액티브)
    quickstep: { step: 3, kind: 'passive', family: 'react', label: '순발력', desc: '리시브 반응 시간 -50%', pos: ['L'], reactMul: 0.5 }, // (12/11: 리베로 전용으로 이동)
    playmaker: { step: 3, kind: 'passive', family: 'quick', label: '퀵 콤비', desc: '퀵 콤비 기본형. 속공 확률 ×3, 속공을 받는 상대 리시브 성공 -14%', pos: ['S'], quickMul: 3, quickOppPenalty: 0.14 },
    trickster: { step: 3, kind: 'passive', family: 'trick', label: '트릭스터', desc: '세터 페인트 확률 ×12', pos: ['S'], dumpMul: 12 },
    digger: { step: 3, kind: 'passive', family: 'receive', label: '디그 장인', desc: '슬라이딩 리시브 확률 +30%p, 리시브 성공 +4%, 완벽한 리시브 +9%', pos: ['L'], slideBonus: 0.3, perfectBonus: 0.09, receiveAll: 0.04 },
    server: { step: 3, kind: 'active', family: 'serve', label: '점프 서브', desc: '점프 서브 기본형. 발동하면 다음 서브가 강력한 스파이크 서브(구속 ×1.15, 서브 데미지 ×1.15, 상대 리시브 성공 -12%, 범실 적음) (쿨타임 35초)', pos: ['WS'], firstMs: 8000, cdMs: 35000, fx: { serve: true, speed: 1.15, dmg: 1.15, opp: 0.12, clearance: 0.4, sigma: 0.8 } }, // (v20 패시브 → 액티브)
    precision: { step: 3, kind: 'passive', family: 'toss', label: '정밀 토스', desc: '정밀 토스 기본형. 불안정한 공도 50% 확률로 완벽한 토스로 살리고, 우리 팀 스파이크를 받는 상대 리시브 성공 -8%', pos: ['S'], tossSigmaMul: 0.5, perfectTossSave: 0.5, teamOppReceivePenalty: 0.08 },
    stamina: { step: 3, kind: 'passive', family: 'vital', label: '지구력', desc: '최대 체력 +55%', pos: ['L'], hpMul: 1.55 },
    anchor: { step: 3, kind: 'passive', family: 'vital', label: '회복의 달인', desc: '리베로 상시 체력 회복 속도 ×2.5', pos: ['L'], regenMul: 2.5 },
    blaster: { step: 3, kind: 'passive', family: 'spike', label: '파괴자', desc: '강타 확률 +25%p(토스가 불안정해도 강타 가능), 스파이크 데미지 ×1.38', pos: ['WS'], spikeDmgMul: 1.38, strongShift: 0.25, strongAnyToss: 0.5 },
    sniper: { step: 3, kind: 'active', family: 'hunt', label: '헌터 스나이퍼', desc: '헌터 계열 저격형. 발동하면 10초 동안 스파이크가 전부 상대 중 체력이 가장 낮은 선수를 노리고, 그 선수가 받으면 60% 확률로 리시브를 무시하고 득점 (쿨타임 40초)', pos: ['WS'], firstMs: 10000, cdMs: 40000, durationMs: 10000, fx: { aim: 'low', ignore: 0.6 } }, // (v20 패시브 → 액티브)
    safehands: { step: 3, kind: 'passive', family: 'receive', label: '안정감', desc: '리시브 성공 +7%', pos: ['L'], receiveAll: 0.07 }, // (12/11: 리베로 전용으로 이동)
    // 새 3스텝(v15). 수치는 엔진 구현 때 단독 승률 57~61%로 맞춰요.
    last_stand: { step: 3, kind: 'passive', family: 'vital', label: '최후의 저항', desc: '체력이 35% 미만이 되면 10초 동안 받는 데미지 -45%, 리시브 성공 +12%, 반응 시간 -25% (쿨타임 30초)', pos: ['L'], hpBelow: 0.35, durationMs: 10000, cdMs: 30000, buffDamageTakenMul: 0.55, buffReceiveBonus: 0.12, buffReactMul: 0.75 }, // (v15 측정으로 8초/35초/30% → 10초/30초/35%)
    hunter: { step: 3, kind: 'active', family: 'hunt', label: '헌터', desc: '헌터 계열 기본형. 발동하면 다음 스파이크를 상대 중 체력이 가장 낮은 선수에게 강타로 꽂아요(데미지 ×1.5, 그 공을 받는 상대 리시브 성공 -15%, 12% 확률로 리시브 무시, 쿨타임 20초)', pos: ['WS'], firstMs: 10000, cdMs: 20000, dmgMul: 1.5, oppReceivePenalty: 0.15, ignore: 0.12 },
    // ── v20 새 3스텝 12종(addedIn 20: 기존 선수의 해시 대체에서는 제외). theme: 봇·팀 구성용 계열 태그 ──
    // 새 액티브 6종(포지션당 2): 지속형은 durationMs 동안 구간, 충전형(charges)은 다음 스파이크 N번, 서브형(fx.serve)은 다음 서브.
    quick_combo: { step: 3, kind: 'active', family: 'quick', addedIn: 20, theme: 'storm', label: '퀵 콤비 EX', desc: '퀵 콤비 강화형. 8초 동안 속공 확률 ×4, 속공 토스가 20% 더 빨라지고 속공은 구속 ×1.3, 데미지 ×1.3, 블로킹이 어려워지며 상대 리시브 성공 -15% (쿨타임 32초)', pos: ['S'], firstMs: 10000, cdMs: 32000, durationMs: 8000, setWin: true, wQuickMul: 4, wQuickFlightMul: 0.8, wQuickOpp: 0.15, wQuickSpeed: 1.3, wQuickDmg: 1.3, wQuickBlock: 0.4 },
    poacher: { step: 3, kind: 'active', family: 'hunt', addedIn: 20, theme: 'hunt', label: '헌터 디그', desc: '헌터 계열 수비형. 체력이 80% 이하일 때 공을 받으면 12초 동안 자신의 체력이 낮을수록 리시브 성공(최대 +50%)·완벽한 리시브(최대 +60%)가 올라가요 (쿨타임 35초)', pos: ['L'], firstMs: 12000, cdMs: 35000, durationMs: 12000, recvWin: true, trigHp: 0.8, poachSucc: 0.5, poachPerf: 0.6 },
    jump_serve_ace: { step: 3, kind: 'active', family: 'serve', addedIn: 20, theme: 'storm', label: '점프 서브 EX', desc: '점프 서브 강화형. 발동하면 다음 서브가 점프 서브(구속 ×1.8, 서브 데미지 ×2.0, 상대 리시브 성공 -25%, 범실 위험 있음) (쿨타임 35초)', pos: ['WS'], firstMs: 8000, cdMs: 35000, fx: { serve: true, speed: 1.8, dmg: 2.0, opp: 0.25, clearance: 0.3, sigma: 1.2 } },
    // 새 패시브 6종(포지션당 2)
    calm_hand: { step: 3, kind: 'passive', family: 'toss', addedIn: 20, theme: 'precision', label: '정밀 토스 EX', desc: '정밀 토스 강화형. 토스 오차 ×0.4, 불안정한 공을 80% 확률로 완벽한 토스로 살리고 우리 팀 스파이크를 받는 상대 리시브 성공 -7%, 2점 이상 지고 있으면 구제 확률 75%·오차 ×0.4·상대 리시브 성공 -14%', pos: ['S'], perfectTossSave: 0.8, tossSigmaMul: 0.4, teamOppReceivePenalty: 0.07, trailTossSave: 0.3, trailSigmaMul: 0.7, trailOppPenalty: 0.1 },
    mind_game: { step: 3, kind: 'passive', family: 'trick', addedIn: 20, theme: 'trick', label: '심리전', desc: '세터 페인트 확률 ×4.5, 우리 팀 스파이크를 받는 상대 리시브 성공 -6%', pos: ['S'], dumpMul: 4.5, teamOppReceivePenalty: 0.06 },
    shadow_step: { step: 3, kind: 'passive', family: 'react', addedIn: 20, theme: 'shadow', label: '그림자 걸음', desc: '리시브 반응 시간 -35%, 슬라이딩 리시브 확률 +30%p', pos: ['L'], reactMul: 0.65, slideBonus: 0.3 },
    tide_guard: { step: 3, kind: 'passive', family: 'tide', addedIn: 20, theme: 'tide', label: '타이달 방어', desc: '타이달 계열 수비형. 받는 데미지 -5%, 리시브 성공 +2%, 상시 체력 회복 ×1.3', pos: ['L'], damageTakenMul: 0.95, receiveAll: 0.02, regenMul: 1.3 },
    flame_core: { step: 3, kind: 'passive', family: 'cannon', addedIn: 20, theme: 'flame', label: '캐논', desc: '캐논 기본형. 스파이크 구속 +18%, 스파이크 데미지 ×1.28', pos: ['WS'], spikeSpeedMul: 1.18, spikeDmgMul: 1.28 },
    storm_runner: { step: 3, kind: 'passive', family: 'quick', addedIn: 20, theme: 'storm', label: '퀵 어택', desc: '퀵 어택. 속공 확률 ×3, 속공을 받는 상대 리시브 성공 -10%, 스파이크 구속 +8%', pos: ['WS'], quickAtkMul: 3, quickOppPenalty: 0.1, spikeSpeedMul: 1.08 },
    // ── 4스텝: 경기 흐름을 뒤집는 액티브(S급 전용) ──
    sky_spike: { step: 4, kind: 'active', family: 'spike', label: '스카이 스파이크', desc: '평소보다 2배 높이 날아올라 내리꽂는 스파이크. 구속 ×1.1(높이 때문에 실제로는 훨씬 빠름), 데미지 ×1.8, 블로킹 거의 불가, 리시브 성공 -25% (쿨타임 100초)', pos: ['WS'], firstMs: 30000, cdMs: 100000, jumpMul: 2, speedMul: 1.1, dmgMul: 1.8, blockMul: 0.2, oppReceivePenalty: 0.25 }, // (v15 측정: 75초/-45%/×1.35 → 단독 승률 72%라 낮춤. speedMul은 수평+수직을 합친 실제 발사 구속의 상한)
    zero_tempo: { step: 4, kind: 'active', family: 'quick', label: '제로 템포', desc: '상대가 자리 잡기 전에 번개처럼 올리는 토스. 다음 공격이 무조건 속공이 되고 블로킹 불가, 상대 리시브 성공 -45% (쿨타임 40초)', pos: ['S'], firstMs: 15000, cdMs: 40000, blockMul: 0, oppReceivePenalty: 0.45 }, // (12/14 메타 패치: 54초/-35% → 40초/-45%)
    absolute_guard: { step: 4, kind: 'active', family: 'wall', label: '절대 방어', desc: '상대의 강타·스파이크 서브가 날아올 때 몸을 던져 데미지 없이 완벽하게 받아 내요. 관통력도 무시해요 (쿨타임 28초)', pos: ['L'], firstMs: 15000, cdMs: 28000 }, // (v15 측정: 60초 → 45초) (12/14 메타 패치: 35초 → 28초)
    // v22: 3스텝에서 승격한 4스텝 5종(키는 그대로라 기존 선수가 유지). 단독 승률 63~68%에 맞춰 수치를 다시 잡았어요.
    wall: { step: 4, kind: 'active', family: 'wall', label: '철벽 블록', desc: '철벽 계열. 상대 스파이크를 막을 수 있는 순간 발동해 7초 동안 블로킹 확률 ×2.3, 킬 블록 확률 +20%p (쿨타임 48초)', pos: ['S'], firstMs: 10000, cdMs: 48000, durationMs: 7000, blockWin: true, wBlockMul: 2.3, wStuffAdd: 0.2 }, // (v22: 3→4스텝 승격 40초/8초/×1.8/+8%p → 35초/9초/×2.1/+12%p. v20 패시브 → 액티브) (12/14 메타 패치: 35초/9초/×2.1/+12%p → 45초/7초/×1.6/+6%p) (12/14 블로킹 개편으로 기본 킬 블록이 줄어 블로킹 전문 특성 보정: 45초/7초/×1.6/+6%p → 38초/9초/×2.3/+20%p) (12/16 너프: 38초/9초 → 48초/7초)
    cannon: { step: 4, kind: 'active', family: 'cannon', label: '캐논 EX', desc: '캐논 계열 상위형. 발동하면 다음 스파이크 3번이 캐논 샷(구속 ×1.5, 데미지 ×1.85) (쿨타임 38초)', pos: ['WS'], firstMs: 12000, cdMs: 38000, charges: 3, fx: { speed: 1.5, dmg: 1.85 } }, // (v22: 3→4스텝 승격 35초/2발/×1.6/×1.25 → 22초/3발/×1.9/×1.9. v20 패시브 → 액티브) (12/14 메타 패치: 22초/×1.9 → 16초/×2.1) (12/14 능력치 개편 후 재조정: ×2.1 → ×1.85) (12/16 Song: 구속 ×1.9 → ×1.5, 300km/h 넘는 캐논 샷 약 31% → 5%; 쿨타임 16초 → 38초)
    hunt_set: { step: 4, kind: 'active', family: 'hunt', addedIn: 20, theme: 'hunt', label: '헌터 토스', desc: '헌터 계열 토스형. 11초 동안 모든 토스가 상대 중 체력이 가장 낮은 선수를 겨냥하고, 우리 팀 스파이크를 받는 상대 리시브 성공 -42% (쿨타임 26초)', pos: ['S'], firstMs: 10000, cdMs: 26000, durationMs: 11000, setWin: true, wAim: 'low', wOppPenalty: 0.42 }, // (v22: 3→4스텝 승격 40초/8초/-30% → 28초/10초/-50%) (12/14 메타 패치: 28초/10초 → 26초/11초) (12/14 능력치 개편 후 재조정: -50% → -42%)
    iron_wall_dig: { step: 4, kind: 'active', family: 'wall', addedIn: 20, theme: 'fortress', label: '철벽 디그', desc: '철벽 계열 수비형. 스파이크·서브를 받는 순간 발동해 10초 동안 리시브 성공 +35%, 완벽한 리시브 +45%, 반응 -35%, 슬라이딩 +40%p (쿨타임 26초)', pos: ['L'], firstMs: 12000, cdMs: 26000, durationMs: 10000, recvWin: true, buffReceiveBonus: 0.35, buffPerfectBonus: 0.45, buffReactMul: 0.65, buffSlideBonus: 0.4 }, // (v22: 3→4스텝 승격 40초/8초/+22%/+28%/-20%/+25%p → 28초/10초/+35%/+45%/-35%/+40%p) (12/14 메타 패치: 28초 → 26초)
    hunt_exec: { step: 4, kind: 'active', family: 'hunt', addedIn: 20, theme: 'hunt', label: '헌터 EX', desc: '헌터 계열 상위형. 상대 중 체력이 80% 이하인 선수가 있으면 발동해 다음 스파이크 2번을 그 선수에게 강타로 꽂아요(데미지 ×2.3, 블로킹이 어려워지고, 그 선수가 받으면 50% 확률로 리시브 무시). 체력이 30% 이하인 선수가 있으면 쿨타임과 상관없이(8초 간격) 발동 (쿨타임 20초)', pos: ['WS'], firstMs: 10000, cdMs: 20000, charges: 2, trigLowHp: 0.8, execHp: 0.3, execGapMs: 8000, fx: { aim: 'low', strong: true, dmg: 2.3, speed: 1.2, ignore: 0.5, block: 0.5 } }, // (v22: 3→4스텝 승격 35초/1발 → 26초/2발) (12/14 메타 패치: 26초/70%/×2.2/40% → 20초/80%/×2.5/50%, 블로킹 ×0.5) (12/14 능력치 개편 후 재조정: ×2.5 → ×2.3)
    // v19 새 4스텝 3종(지속형 액티브: 발동하면 durationMs 동안 효과 구간, 쿨타임은 발동 시각부터). 단독 승률 63~68%에 맞춰요.
    aurora_set: { step: 4, kind: 'active', family: 'toss', addedIn: 19, label: '오로라 토스', desc: '12초 동안 모든 토스가 빠르고 정확하게 올라가고, 속공·페인트가 크게 늘며 상대 리시브 성공 -40% (쿨타임 34초)', pos: ['S'], firstMs: 15000, cdMs: 34000, durationMs: 12000, auroraSigmaMul: 0.4, auroraQuickMul: 2.5, auroraDumpMul: 3, auroraOppPenalty: 0.4 }, // (12/14 메타 패치: 43초/-34% → 34초/-40%)
    tidal_dig: { step: 4, kind: 'active', family: 'tide', addedIn: 19, label: '타이달 디그', desc: '10초 동안 스파이크·서브가 날아오면 반응이 2배 빨라지고 리시브가 절대 실패하지 않으며 완벽한 리시브가 크게 늘어요 (쿨타임 40초)', pos: ['L'], firstMs: 15000, cdMs: 40000, durationMs: 10000, digReactMul: 0.5, digPerfectBonus: 0.3, digSlideBonus: 0.4, digReachMul: 1.4 }, // (12/14 메타 패치: 50초/8초 → 40초/10초)
    comet_spike: { step: 4, kind: 'active', family: 'spike', addedIn: 19, label: '코메트 스파이크', desc: '10초 동안 스파이크가 전부 강타가 되고 구속 ×1.2, 데미지 ×1.5, 상대 리시브 성공 -15%, 블로킹이 어려워져요 (쿨타임 55초)', pos: ['WS'], firstMs: 20000, cdMs: 55000, durationMs: 10000, cometSpeedMul: 1.2, cometDmgMul: 1.5, cometBlockMul: 0.5, cometOppPenalty: 0.15 }, // (12/14 메타 패치: 45초/×1.25/×1.9 → 55초/×1.2/×1.5)

    // ── v26 개성 특성(12/13 Song 요청): 능력치보다 "플레이 방식"을 바꾸는 특성. addedIn 26(기존 선수 해시 대체 제외) ──
    // 3스텝 패시브 6종(포지션당 2)
    tempo_changer: { step: 3, kind: 'passive', family: 'tempo', addedIn: 26, label: '템포 체인저', desc: '속공 다음엔 높은 토스, 높은 토스 다음엔 속공이 잘 나와요(속공 확률 ×2.5 / ×0.5). 템포가 바뀐 공격은 상대 리시브 성공 -14%', pos: ['S'], tempoAfterHigh: 2.5, tempoAfterQuick: 0.5, tempoShiftOpp: 0.14 },
    gambler: { step: 3, kind: 'passive', family: 'gamble', addedIn: 26, label: '승부사 토스', desc: '완벽한 토스면 우리 팀 스파이크 구속 ×1.3·데미지 ×1.6, 불안정한 토스면 데미지 ×0.9. 한 방에 거는 도박형 세터', pos: ['S'], gambleWin: 1.6, gambleSpeed: 1.3, gambleLose: 0.9 },
    taunt: { step: 3, kind: 'passive', family: 'taunt', addedIn: 26, label: '도발', desc: '상대 스파이크의 60%가 이 리베로를 노려요. 대신 받는 데미지 -40%, 리시브 성공 +7%, 반응 -10%. 동료를 지키는 탱커', pos: ['L'], tauntChance: 0.6, damageTakenMul: 0.6, receiveAll: 0.07, reactMul: 0.9 },
    rally_runner: { step: 3, kind: 'passive', family: 'rally', addedIn: 26, label: '랠리 러너', desc: '랠리 중 리시브에 성공할 때마다 반응 시간 -18%, 리시브 성공 +8%가 쌓여요(최대 5번). 점수가 나면 초기화', pos: ['L'], chainMax: 5, chainReact: 0.18, chainRecv: 0.08 },
    knuckle: { step: 3, kind: 'passive', family: 'knuckle', addedIn: 26, label: '무회전 서브', desc: '서브는 언제나 흔들리는 무회전 서브(점프 서브 발동 때 제외). 상대 반응이 0.15초 늦고 흔들림 감점 ×2.5', pos: ['WS'], floatOnly: true, floatMul: 2.5, floatReactAdd: 150 },
    berserker: { step: 3, kind: 'passive', family: 'berserk', addedIn: 26, label: '광전사', desc: '스파이크를 때릴 때마다 자기 체력 6%를 태워요. 체력이 낮을수록 스파이크가 강해져요(체력 85% 이하에서 최대: 구속 ×1.35, 데미지 ×1.8, 강타 확률 +70%p). 받는 데미지 +10%', pos: ['WS'], berserkFull: 0.85, berserkSpeed: 1.35, berserkDmg: 1.8, berserkStrong: 0.7, berserkCost: 0.06, damageTakenMul: 1.1 },
    // 4스텝 액티브 4종
    phantom_feint: { step: 4, kind: 'active', family: 'feint', addedIn: 26, label: '환영 페이크', desc: '발동하면 다음 공격 2번은 강타 자세로 뛰어올라 상대를 뒤로 물린 뒤 네트 앞 빈자리에 살짝 떨어뜨려요(블로킹 불가, 공이 빠르게 뚝 떨어져요, 상대 반응 0.34초 늦음, 리시브 성공 -32%) (쿨타임 30초)', pos: ['WS'], firstMs: 10000, cdMs: 30000, charges: 2, fx: { feint: true, block: 0, opp: 0.32, reactAdd: 340 } }, // (12/14 메타 패치: 36초/-28% → 30초/-32%)
    counter_set: { step: 4, kind: 'active', family: 'counter', addedIn: 26, label: '카운터 토스', desc: '상대의 강타·스킬 공격을 우리 팀이 받아 낸 순간 발동해 번개 속공으로 되받아쳐요. 받아 낸 공 데미지의 1.3배를 그대로 싣고 블로킹 불가, 상대 리시브 성공 -20% (쿨타임 28초)', pos: ['S'], firstMs: 10000, cdMs: 28000, counterMul: 1.3, counterOpp: 0.2, counterSpeed: 1.15 }, // (12/14 메타 패치: 24초/1.5배/-25% → 32초/1.1배/-15%) (12/14 능력치 개편 후 재조정: 32초/1.1배/-15% → 28초/1.3배/-20%)
    riposte_dig: { step: 4, kind: 'active', family: 'riposte', addedIn: 26, label: '역습 디그', desc: '스파이크를 받는 순간 발동해 11초 동안 받는 데미지 -15%, 리시브 성공 +12%가 되고, 받아 낸 스파이크를 토스 없이 그대로 상대 빈자리로 되받아쳐요(받은 공 데미지의 1.3배, 상대 반응 0.6초 늦음, 리시브 성공 -55%) (쿨타임 30초)', pos: ['L'], firstMs: 12000, cdMs: 30000, durationMs: 11000, recvWin: true, ripMul: 1.3, ripOpp: 0.55, ripReactAdd: 600, buffReceiveBonus: 0.12, buffDamageTakenMul: 0.85 }, // (12/14 메타 패치: 34초/10초/-50% → 30초/11초/-55%, 받는 데미지 -15%·리시브 +12% 추가)
    life_drain: { step: 4, kind: 'active', family: 'drain', addedIn: 26, label: '생명 착취', desc: '14초 동안 스파이크가 전부 강타(구속 ×1.35·데미지 ×1.8, 상대 리시브 성공 -15%), 상대에게 준 데미지의 80%만큼 우리 팀 전원의 체력을 회복하고, 맞은 상대는 3초 동안 체력 회복이 멈춰요 (쿨타임 28초)', pos: ['WS'], firstMs: 12000, cdMs: 28000, durationMs: 14000, fx: { strong: true, dmg: 1.8, speed: 1.35, opp: 0.15, drain: 0.8, drainLockMs: 3000 } }, // (12/14 메타 패치: 32초/12초/×1.3·×1.5/-10% → 28초/14초/×1.35·×2.1/-15%) (12/14 능력치 개편 후 재조정: ×2.1 → ×1.8)

    // ── v25 도깨비 리그(12/13 Song 요청): 도깨비 테마 특성. exclusive: 'dokkaebi' = 상점·한계 돌파 뽑기에는 나오지 않고 도깨비 리그 팀만 써요.
    //    새 엔진 코드 없이 기존 효과 필드(패시브 값, fx·setWin·recvWin 액티브)로 만들었어요.
    dok_prank: { step: 3, kind: 'passive', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '도깨비 장난', desc: '세터 페인트 확률 ×6, 우리 팀 스파이크를 받는 상대 리시브 성공 -7%', pos: ['S'], dumpMul: 6, teamOppReceivePenalty: 0.07 },
    dok_ssireum: { step: 3, kind: 'passive', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '도깨비 씨름', desc: '밤새 씨름하던 힘. 받는 데미지 -15%, 리시브 성공 +4%', pos: ['L'], damageTakenMul: 0.85, receiveAll: 0.04 },
    dok_muk: { step: 3, kind: 'passive', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '메밀묵 한 사발', desc: '도깨비가 좋아하는 메밀묵. 최대 체력 +30%, 상시 체력 회복 ×1.8', pos: ['L'], hpMul: 1.3, regenMul: 1.8 },
    // (12/13 Song, 잠수함) 도깨비 리그 10단계 보스 전용 추가 특성: 능력치는 엔진 상한(증폭 300)에 이미 닿아 있어서 특성으로 더 세게 만들어요.
    dok_king_hand: { step: 3, kind: 'passive', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi_boss', addedIn: 25, label: '도깨비 대왕의 손', desc: '토스 오차 ×0.35, 불안정한 공을 90% 확률로 완벽한 토스로 살리고, 우리 팀 스파이크를 받는 상대 리시브 성공 -21%, 받는 데미지 -50%', pos: ['S'], perfectTossSave: 0.9, tossSigmaMul: 0.35, teamOppReceivePenalty: 0.21, damageTakenMul: 0.5 }, // (12/14 메타 패치: 보스 난이도 유지: -16% → -23%) (12/14 능력치·블로킹 개편 뒤 보스 난이도 유지: -23% → -21%)
    dok_king_hat: { step: 3, kind: 'passive', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi_boss', addedIn: 25, label: '금빛 감투', desc: '받는 데미지 -65%, 반응 속도 +30%, 리시브 성공 +7%', pos: ['L'], damageTakenMul: 0.35, reactMul: 0.7, receiveAll: 0.07 }, // (12/14 메타 패치: 보스 난이도 유지: 반응 +25% → +30%, 리시브 +15% 추가) (12/14 능력치·블로킹 개편 뒤 보스 난이도 유지: 리시브 +15% → +7%)
    dok_king_club: { step: 3, kind: 'passive', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi_boss', addedIn: 25, label: '대왕의 방망이', desc: '스파이크 데미지 ×2, 받는 데미지 -50%', pos: ['WS'], spikeDmgMul: 2.0, damageTakenMul: 0.5 },
    dok_lure: { step: 3, kind: 'active', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '홀림불', desc: '발동하면 다음 스파이크 2번이 상대 중 체력이 가장 낮은 선수를 홀려요(데미지 ×1.6, 상대 리시브 성공 -15%, 그 선수가 받으면 45% 확률로 리시브 무시) (쿨타임 28초)', pos: ['WS'], firstMs: 10000, cdMs: 28000, charges: 2, fx: { aim: 'low', dmg: 1.6, speed: 1.1, opp: 0.15, ignore: 0.45 } },
    dok_gamtu: { step: 4, kind: 'active', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '도깨비 감투', desc: '쓰면 모습이 사라지는 감투. 공을 받는 순간 9초 동안 받는 데미지 -40%, 리시브 성공 +30%, 완벽한 리시브 +28%, 반응 -30% (쿨타임 30초)', pos: ['L'], firstMs: 12000, cdMs: 30000, durationMs: 9000, recvWin: true, buffDamageTakenMul: 0.6, buffReceiveBonus: 0.3, buffPerfectBonus: 0.28, buffReactMul: 0.7 }, // (12/14 메타 패치: 28초/12초/-60%/+38%/+35%/-40% → 30초/9초/-40%/+30%/+28%/-30%)
    dok_ttukttak: { step: 4, kind: 'active', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '뚝딱 토스', desc: '"금 나와라 뚝딱!" 10초 동안 속공 확률 ×3, 속공 토스가 20% 빨라지고 속공은 구속 ×1.35, 데미지 ×1.4, 블로킹이 어려워지며, 우리 팀 스파이크를 받는 상대 리시브 성공 -20%(속공은 -35%) (쿨타임 32초)', pos: ['S'], firstMs: 10000, cdMs: 32000, durationMs: 10000, setWin: true, wQuickMul: 3, wQuickFlightMul: 0.8, wQuickOpp: 0.15, wQuickSpeed: 1.35, wQuickDmg: 1.4, wQuickBlock: 0.35, wOppPenalty: 0.2 },
    dok_onefoot: { step: 4, kind: 'active', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '외다리 강타', desc: '외다리 도깨비의 무거운 한 방. 10초 동안 스파이크가 전부 강타(구속 ×1.3, 데미지 ×1.75, 상대 리시브 성공 -15%, 블로킹이 어려워져요) (쿨타임 38초)', pos: ['WS'], firstMs: 15000, cdMs: 38000, durationMs: 10000, fx: { strong: true, speed: 1.3, dmg: 1.75, opp: 0.15, block: 0.5 } }, // (12/14 메타 패치: 42초 → 38초)

    // ── 5스텝(v25, 유일): 도깨비 수호신. S+ 선수 '도깨비'만 가져요(도깨비 리그 마지막 보상). 능력치 상승(statBonus) + 액티브.
    //   발동하면 두 스파이크 중 하나(wispChance 30% 도깨비불, 70% 도깨비 방망이 · 12/13 Song):
    //   · 도깨비불: 공이 도깨비불로 변해 천천히(wisp.flightMs) 떨어지고, 상대는 알아채지 못해 리시브·블로킹 없이 그대로 득점
    //   · 도깨비 방망이: 뒤에 나타난 거대한 도깨비가 내리치는 강타. 관통력 3, 구속·데미지 배율, 블로킹이 거의 불가
    dokkaebi: { step: 5, kind: 'active', family: 'dokkaebi', theme: 'dokkaebi', exclusive: 'dokkaebi', addedIn: 25, label: '도깨비 수호신', desc: '능력치 상승(공격력 +15, 방어력 +15, 스피드 +30). 발동하면 두 스파이크 중 하나가 나가요(도깨비불 20%, 도깨비 방망이 80%). 도깨비불: 공이 도깨비불로 변해 천천히 떨어지고, 상대는 알아채지 못한 채 그대로 바닥에 닿아요. 도깨비 방망이: 뒤에 나타난 거대한 도깨비가 관통력 3의 강타(구속 ×1.3·최저 150km/h, 데미지 ×2.2, 블로킹 거의 불가)를 내리쳐요 (쿨타임 45초)', pos: ['WS'], statBonus: { attack: 15, defense: 15, speed: 30 }, firstMs: 12000, cdMs: 45000, wispChance: 0.2, wisp: { flightMs: 2300, depth: [2.5, 10] }, club: { penetration: 3, minKmh: 150, speedMul: 1.3, dmgMul: 2.2, blockMul: 0.15, oppReceivePenalty: 0.2 } },

    // v28 심해 특성 (12/17 Song 요청)
    sea_current: { step:3, kind:'passive', family:'deepsea', theme:'deepsea', exclusive:'deepsea', addedIn:28, label:'해류 토스', desc:'토스 오차 ×0.6, 불안정한 공을 40% 확률로 완벽한 토스로 살리고 상대 리시브 성공 -7%', pos:['S'], tossSigmaMul:0.6, perfectTossSave:0.4, teamOppReceivePenalty:0.07 },
    sea_shell: { step:3, kind:'passive', family:'deepsea', theme:'deepsea', exclusive:'deepsea', addedIn:28, label:'소라 껍데기', desc:'받는 데미지 -20%, 반응 시간 -15%', pos:['L'], damageTakenMul:0.8, reactMul:0.85 },
    sea_wave: { step:3, kind:'passive', family:'deepsea', theme:'deepsea', exclusive:'deepsea', addedIn:28, label:'너울 스파이크', desc:'스파이크 구속 +12%, 데미지 ×1.35', pos:['WS'], spikeSpeedMul:1.12, spikeDmgMul:1.35 },
    sand_set: { step: 4, kind: 'active', family: 'sand', theme: 'deepsea', addedIn: 28, label: '모래사장', desc: '12초 동안 모래를 실은 토스를 올려요. 우리 팀 스파이크를 받는 상대 리시브 성공 -15%, 스파이크가 닿은 자리에는 10초 동안 모래 바닥(반지름 2.2m)이 생겨 그 위 상대는 이동이 40% 느려지고 리시브 성공 -20% (쿨타임 30초)', pos: ['S'], firstMs: 12000, cdMs: 30000, durationMs: 12000, setWin: true, wOppPenalty: 0.15, sandRadius: 2.2, sandMs: 10000, sandMax: 2, sandMoveMul: 0.6, sandReceivePenalty: 0.2 }, // (12/17 Song 요청) 단독 승률 약 66%
    tsunami: { step: 4, kind: 'active', family: 'tsunami', theme: 'deepsea', addedIn: 28, label: '쓰나미', desc: '서브와 함께 쓰나미가 천천히 밀려가요. 파도에 닿은 우리 팀원은 최대 체력 20% 회복, 상대는 데미지 35를 받고 8초 동안 리시브 성공 -25% (쿨타임 40초)', pos: ['WS'], firstMs: 12000, cdMs: 40000, tsunamiSpeed: 2.6, tsunamiHeal: 0.2, tsunamiDamage: 35, wetMs: 8000, wetRecv: 0.25 }, // (12/17 Song 요청) 단독 승률 약 66%
    tidal_ex: { step: 4, kind: 'active', family: 'tide', theme: 'deepsea', addedIn: 28, label: '타이달 디그EX', desc: '타이달 디그 강화형. 10초 동안 스파이크·서브가 날아오면 반응이 2배 빨라지고 리시브가 절대 실패하지 않으며 완벽한 리시브·슬라이딩·닿는 거리가 크게 늘고, 리시브할 때마다 최대 체력 4% 회복 (쿨타임 42초)', pos: ['L'], firstMs: 15000, cdMs: 42000, durationMs: 10000, digReactMul: 0.5, digPerfectBonus: 0.3, digSlideBonus: 0.45, digReachMul: 1.5, digHeal: 0.04 }, // (12/17 Song 요청) 단독 승률 약 73%(타이달 디그와 비슷)
    sea_king_core: { step:3, kind:'passive', family:'deepsea', theme:'deepsea', exclusive:'deepsea_boss', addedIn:28, label:'심해의 핵', desc:'토스와 팀 공격을 강화하고 받는 피해를 줄여요.', pos:['S'], tossSigmaMul:0.35, perfectTossSave:0.9, teamOppReceivePenalty:0.28, damageTakenMul:0.5 }, // (12/17) 10단계 보스: 최강 조합 승률 약 10%
    sea_king_guard: { step:3, kind:'passive', family:'deepsea', theme:'deepsea', exclusive:'deepsea_boss', addedIn:28, label:'심해의 방패', desc:'받는 피해 감소, 반응·리시브가 강화돼요.', pos:['L'], damageTakenMul:0.35, reactMul:0.68, receiveAll:0.18 },
    sea_king_tide: { step:3, kind:'passive', family:'deepsea', theme:'deepsea', exclusive:'deepsea_boss', addedIn:28, label:'왕의 해일', desc:'스파이크 데미지가 크게 늘고 블로킹을 피하며 받는 피해가 줄어요.', pos:['WS'], spikeDmgMul:2, spikeBlockMul:0.6, damageTakenMul:0.5 },
    shark: { step: 5, kind: 'passive', family: 'deepsea', theme: 'deepsea', exclusive: 'deepsea', addedIn: 28, label: '심해 포식자', desc: '능력치 상승(방어력 +20, 스피드 +25), 상시 리시브 성공 +7%·반응 속도 +18%·받는 데미지 -10%. 서브나 스파이크를 리시브에 성공하면 65% 확률로 발동해요(발동 뒤 쿨타임 30초). 발동한 리시브는 받는 데미지 -60%. 물고기에 물린 선수는 붙어 있는 동안 리베로 상시 회복이 ×0.3으로 줄어요. 피라냐·백상아리·거대 오징어 중 한 마리가 공에 붙어요(백상아리와 오징어는 같은 확률). 백상아리가 붙은 공으로 때린 우리 팀 스파이크는 블로킹을 뚫고, 뚫는 순간 백상아리는 블로킹을 이빨로 물어뜯고 사라져요. 그 스파이크를 받은 상대에게 옮겨 붙어(피라냐 13초·백상아리 14초·오징어 15초) 출혈(최대 체력의 36~50%를 처음 4초 안에 0.8초마다 묵직하게)과 리시브 감소(피라냐 -10%, 백상아리 -20%, 오징어 -25%)를 줘요. 거대 오징어에 감긴 선수는 스파이크 구속 ×0.8·데미지 ×0.65. 향유고래(7~22%)는 샤크가 받은 공과 함께 상대 코트로 떨어져 바로 득점해요. 빠른 공(60→150km/h)을 받을수록 백상아리·거대 오징어·향유고래가 더 잘 나와요', pos: ['L'], statBonus: { defense: 20, speed: 25 }, receiveAll: 0.07, reactMul: 0.82, damageTakenMul: 0.9, firstMs: 8000, fishChance: 0.65, bleedRegenMul: 0.3, fishCdMs: 30000, procDmgCut: 0.6, bleedMs: 4000, bleedTickMs: 800, fishWeights: { piranha: 50, whiteshark: 21.5, squid: 21.5, whale: 7 }, fishWeightsStrong: { piranha: 15, whiteshark: 31.5, squid: 31.5, whale: 22 }, fishKmh: [60, 150], fish: { piranha: { ms: 13000, bleed: 0.36, recv: 0.1 }, whiteshark: { ms: 14000, bleed: 0.5, recv: 0.2 }, squid: { ms: 15000, bleed: 0.44, recv: 0.25, spikeSpeedMul: 0.8, spikeDmgMul: 0.65 } }, whale: { flightMs: 2400, depthF: 0.55 } }, // (12/17 Song: 확률 50%·쿨타임 30초) 단독 승률 약 75%(코스모스 70, 도깨비 79), 12/17 블로킹 관통 추가
    // ── v27 코스믹 리그(12/14 Song 요청): 우주 테마 4스텝 3종(포지션당 하나, 상점 S급으로도 나와요) ──
    comet_ex: { step: 4, kind: 'active', family: 'spike', theme: 'cosmic', addedIn: 27, label: '코메트 EX', desc: '코메트 스파이크EX: 코메트 스파이크 강화형. 14초 동안 스파이크가 전부 강타(구속 ×1.25, 데미지 ×1.9, 상대 리시브 성공 -15%, 블로킹이 어려워져요). 이 상태로 때린 스파이크 4번째마다 은빛 혜성이 떨어져요: 블로킹을 완전히 무시하고 구속 ×1.5, 데미지 ×2.6, 관통력 3, 상대 리시브 성공 -30% (쿨타임 40초)', pos: ['WS'], firstMs: 16000, cdMs: 40000, durationMs: 14000, cometSpeedMul: 1.25, cometDmgMul: 1.9, cometBlockMul: 0.5, cometOppPenalty: 0.15, exEvery: 4, exSpeedMul: 1.5, exDmgMul: 2.6, exOppPenalty: 0.3, exPenetration: 3 },
    gravity_set: { step: 4, kind: 'active', family: 'gravity', theme: 'cosmic', addedIn: 27, label: '그래비티 토스', desc: '중력 렌즈처럼 휘어 올라가는 토스. 10초 동안 우리 팀 스파이크는 블로킹을 받지 않고, 구속 ×1.1, 상대 리시브 성공 -14% (쿨타임 38초)', pos: ['S'], firstMs: 12000, cdMs: 38000, durationMs: 10000, setWin: true, wAllBlock: 0, wAllSpeed: 1.1, wOppPenalty: 0.14 },
    event_horizon: { step: 4, kind: 'active', family: 'gravity', theme: 'cosmic', addedIn: 27, label: '이벤트 호라이즌', desc: '공을 받는 순간 몸 주위에 사건의 지평선이 열려요. 6초 동안 날아오는 공이 느려지고(빠른 공 감점 -60%), 받는 데미지 -50%, 리시브 성공 +22%, 완벽한 리시브 +30% (쿨타임 32초)', pos: ['L'], firstMs: 12000, cdMs: 32000, durationMs: 6000, recvWin: true, buffDamageTakenMul: 0.5, buffReceiveBonus: 0.22, buffPerfectBonus: 0.3, buffSpeedNormMul: 0.4 },
    // 코스믹 리그 팀 전용 3스텝 패시브(exclusive 'cosmic': 상점·한계 돌파 뽑기에는 안 나와요)
    cos_pulsar: { step: 3, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic', addedIn: 27, label: '펄서 토스', desc: '펄서처럼 일정한 박자의 토스. 토스 오차 ×0.6, 불안정한 공을 40% 확률로 완벽한 토스로 살리고, 우리 팀 스파이크를 받는 상대 리시브 성공 -7%', pos: ['S'], tossSigmaMul: 0.6, perfectTossSave: 0.4, teamOppReceivePenalty: 0.07 },
    cos_nebula: { step: 3, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic', addedIn: 27, label: '성운 장막', desc: '몸을 감싼 성운 가스가 충격을 흩어요. 받는 데미지 -20%, 반응 시간 -15%', pos: ['L'], damageTakenMul: 0.8, reactMul: 0.85 },
    cos_flare: { step: 3, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic', addedIn: 27, label: '태양 플레어', desc: '태양 표면이 폭발하듯 타오르는 스파이크. 스파이크 구속 +12%, 스파이크 데미지 ×1.35', pos: ['WS'], spikeSpeedMul: 1.12, spikeDmgMul: 1.35 },
    cos_voyager: { step: 3, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic', addedIn: 27, label: '우주 유영', desc: '우주에 익숙한 몸. 태양풍·감마선·블랙홀 같은 우주 기믹의 나쁜 효과를 받지 않고, 기믹이 일어나는 동안 리시브 성공 +10%, 공격 데미지 ×1.2', pos: ['S', 'L', 'WS'], envImmune: true, envRecv: 0.1, envDmg: 1.2 },

    // 코스믹 리그 10단계 보스 전용 추가 특성(exclusive 'cosmic_boss': 도감·상점·뽑기에 안 나와요). 능력치가 엔진 상한에 닿아 있어서 특성으로 세기를 맞춰요.
    cos_king_core: { step: 3, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic_boss', addedIn: 27, label: '우주의 핵', desc: '토스 오차 ×0.35, 불안정한 공을 90% 확률로 완벽한 토스로 살리고, 우리 팀 스파이크를 받는 상대 리시브 성공 -20%, 받는 데미지 -50%', pos: ['S'], perfectTossSave: 0.9, tossSigmaMul: 0.35, teamOppReceivePenalty: 0.2, damageTakenMul: 0.5 }, // (12/14 능력치·블로킹 개편 뒤 보스 난이도 유지: -24% → -20%)
    cos_king_void: { step: 3, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic_boss', addedIn: 27, label: '끝없는 공허', desc: '받는 데미지 -65%, 반응 속도 +25%, 리시브 성공 +10%', pos: ['L'], damageTakenMul: 0.35, reactMul: 0.75, receiveAll: 0.1 }, // (12/14 능력치·블로킹 개편 뒤 보스 난이도 유지: 리시브 +20% → +10%)
    cos_king_nova: { step: 3, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic_boss', addedIn: 27, label: '빅뱅의 불꽃', desc: '스파이크 데미지 ×2, 블로킹당할 확률 -40%, 받는 데미지 -50%', pos: ['WS'], spikeDmgMul: 2.0, spikeBlockMul: 0.6, damageTakenMul: 0.5 },

    // ── 5스텝(v27): 코스믹 코트. S+ 세터 '코스모스'만 가져요(코스믹 리그 마지막 보상). 능력치 상승 + 게이지형 패시브(cosmic 설정).
    cosmos: { step: 5, kind: 'passive', family: 'cosmic', theme: 'cosmic', exclusive: 'cosmic', addedIn: 27, label: '코스믹 코트', desc: '능력치 상승(스피드 +20, 토스 +30). 우리 팀이 상대 체력을 깎을 때, 그리고 우리 팀 스파이크가 상대 코트 바닥에 닿을 때마다 우주 게이지가 차요. 다 찰 때마다 1단계(가벼운 강화) → 2단계(좋은 강화, 별빛 스파이크) → 3단계(매우 강한 강화, 우주 스파이크)로 올라가 팀 전체의 공격 데미지·받는 데미지·리시브·이동·스파이크 구속이 좋아져요. 3단계로 경기를 이기면 마지막 공이 떠올라 빅뱅을 일으켜요', pos: ['S'], statBonus: { speed: 20, attack: 15, defense: 15 } },
  },

  // v27 코스믹 리그(cosmic.js): 코스믹 코트 게이지·단계 효과와 우주 기믹
  //   gauge: 단계별 누적 게이지(상대 체력을 깎은 양). levels[i]: (i+1)단계 효과(dmgMul 공격 데미지, takenMul 받는 데미지, recvBonus 리시브 성공, moveMul 이동 속도, spikeSpeedMul 스파이크 구속)
  //   envChance: 기믹이 없을 때 랠리마다 새 기믹이 일어날 확률, envGapMs: 기믹이 끝난 뒤 다음 기믹까지 최소 간격
  cosmic: {
    gauge: [260, 620, 1000],
    spikeFloorGauge: 40, // (12/17 Song) 우리 팀 스파이크가 상대 바닥에 닿을 때마다(킬·관통·리시브 실패) 더 차는 게이지
    levels: [
      { dmgMul: 1.08, takenMul: 0.93, recvBonus: 0.03, moveMul: 1.03, spikeSpeedMul: 1.02 },
      { dmgMul: 1.2, takenMul: 0.84, recvBonus: 0.07, moveMul: 1.07, spikeSpeedMul: 1.06 },
      { dmgMul: 1.4, takenMul: 0.7, recvBonus: 0.12, moveMul: 1.12, spikeSpeedMul: 1.12 },
    ],
    bigBangMs: 4600,
    envChance: 0.2, envGapMs: 6000,
    env: {
      solar_wind: { label: '태양풍', weight: 1, ms: 16000, favorDmg: 1.12, favorSpeed: 1.1, againstSpeed: 0.92, againstSigma: 1.35, log: '태양풍이 {T} 쪽에서 불어옵니다! 바람을 등진 팀의 공격이 거세지고, 맞바람을 맞는 팀은 공이 흔들려요.' },
      gamma_burst: { label: '감마선 폭발', weight: 1, ms: 8000, hpLoss: 0.25, floor: 0.08, hitDelayMs: 700, recvPenalty: 0.08, log: '감마선 폭발! 하늘에서 쏟아진 감마선이 {T} 코트를 덮칩니다.' },
      black_hole: { label: '블랙홀', weight: 1, ms: 14000, recvPenalty: 0.14, reactAdd: 140, log: '{T} 코트 위에 블랙홀이 열렸습니다! 공이 휘어지며 빨려 들어가요.' },
      meteor_shower: { label: '유성우', weight: 1, ms: 14000, dmgMul: 1.3, speedMul: 1.08, log: '유성우가 쏟아집니다! 모든 공격이 유성처럼 무거워져요.' },
    },
  },

  // 선수 등급(v15): 등급마다 시장(상점) 생성 규칙. 능력치는 잠재능력치(0~200, Lv30에서 100%) 기준이에요.
  //   main: 포지션 주 능력치 범위, sub: 나머지 능력치 범위, pen: 윙스파이커 관통력 범위
  //   traitSteps: [[스텝, 확률], ...] 나머지 확률은 특성 없음 / passiveOnly: 3스텝이면 passive만
  //   주 능력치: S(세터)=스피드, L(리베로)=방어력·민첩성, WS(윙스파이커)=공격력. 리베로 공격력은 lowAttack 범위.
  grades: {
    D: { label: 'D', rank: 0, main: [70, 95], sub: [50, 80], pen: [0, 1], traitSteps: [] },
    // (v15 밸런스 측정: 중앙값 팀 대결 B>C 약 67%, A>B 약 70%, S>A 약 67%가 되게 범위를 좁혔어요. docs/v15-balance.md)
    C: { label: 'C', rank: 1, main: [110, 130], sub: [74, 102], pen: [1, 2], traitSteps: [[1, 0.4]] },
    B: { label: 'B', rank: 2, main: [128, 152], sub: [88, 116], pen: [2, 2], traitSteps: [[1, 0.7], [2, 0.3]] },
    A: { label: 'A', rank: 3, main: [148, 168], sub: [100, 126], pen: [2, 2], penRare: [[3, 0.08]], traitSteps: [[2, 0.7], [3, 0.3]], passiveOnly: true },
    S: { label: 'S', rank: 4, main: [170, 190], sub: [118, 150], pen: [2, 3], traitSteps: [] }, // S급은 관리자가 설계한 캐릭터 풀에서만 나와요(특성 3·4스텝)
    'S+': { label: 'S+', rank: 5, main: [192, 200], sub: [155, 180], pen: [3, 3], traitSteps: [] }, // (v25) S+급: 상점에 나오지 않고 도깨비 리그 보상('도깨비')으로만 얻어요(5스텝 특성)
  },
  lowAttack: [40, 80],

  // 윙스파이커 성격(v11): 선수 고유 값(athletes.styleKeyOf, 관리자가 시장 등록 때 고를 수 있음). share: 목표 속공 비율(전체 스파이크 중)
  //   chance: 속공이 가능한 상황(윙스파이커가 토스 전에 자리 잡음)에서 실제로 속공할 확률. share에 맞게 시뮬레이션으로 맞춘 값
  wsStyles: {
    power: { label: '파워 히터', desc: '오픈 스파이크 90% · 속공 10%', share: 0.1, chance: 0.1 },
    allround: { label: '올라운더', desc: '오픈 스파이크 60% · 속공 40%', share: 0.4, chance: 0.4 },
    tempo: { label: '템포 스트라이커', desc: '오픈 스파이크 30% · 속공 70%', share: 0.7, chance: 0.7 },
  },

  // 작전 타임(v8): 상대 streak연속 득점 + 우리가 지고 있을 때 세트당 perSet번 자동. 체력 hpRecover 회복, ms 동안 멈춤(rally.maybeTimeout)
  timeout: { perSet: 1, streak: 3, hpRecover: 0.2, ms: 3500 },

  maxExchanges: 60, // 한 랠리의 공방 상한(안전장치)
  rallyGapPad: 200,

  // 경기 기여도 점수(선수 성장 경험치 배분에 씁니다). 실패한 동작에는 주지 않습니다.
  contribution: {
    receive: 2, receivePerfectBonus: 1,
    set: 2, setPerfectBonus: 1,
    spikeAttempt: 2, spikeDirectScore: 3,
    serveAce: 3,
    dumpScore: 3, // 세터 페인트 득점
    blockPoint: 3, softBlock: 1, // 킬 블록, 유효 블록
    skillPoint: 3, // 액티브 스킬(헌터·스카이 스파이크·제로 템포·절대 방어)이 직접 득점으로 이어졌을 때 발동한 선수에게(v15)
  },
};
