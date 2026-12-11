# v16 성장 재미 패치 기획 (2026-12-11, Song 요청 6가지)

## 1. A급 관통력 3단계 희귀화 (서버)
- `balance.grades.A.pen = [2, 2]`, `penRare: [[3, 0.08]]` — A급 윙스파이커는 8% 확률로만 관통 3. (이미 balance.js에 반영)
- `penRare`는 [[값, 확률], ...]: 생성 때 순서대로 굴려 처음 맞은 값, 아니면 pen 범위에서. 다른 등급도 같은 규칙으로 읽음.

## 2. 4스텝 액티브 컷신·사운드 (화면)
- 4스텝 `skill` use 이벤트 때만: 약 0.9초짜리 짧은 컷신. 화면 위아래 얇은 레터박스, 발동 선수 쪽에서 사선으로 스치는 빛 띠, 스킬 영문 이름 + 한글 이름(박스 없는 굵은 타이포), 선수 실루엣 클로즈업 느낌. 동안 코트 표시는 히트스탑처럼 멈췄다가(Replay.displayT 방식) 이어짐 — 재생 시간 기준·탐색 안전.
- 사운드: public/sfx.js에 스킬별 합성음(스카이 스파이크: 상승 스윕+임팩트, 제로 템포: 전기 크랙, 절대 방어: 결정 차임+유리 깨짐). 기존 음소거 설정 따름.
- 3스텝 이하에는 컷신 없음(지금처럼 칩·이름표만).

## 3. 상점 능력치 막대 (화면)
- 상점 카드마다 능력치 막대: 현재 능력치(채운 막대, 특성 보너스는 다른 색) + 잠재 능력치(Lv30, 옅은 막대/눈금). 숫자는 "현재 / 잠재".

## 4. 특성 아카이브 (서버 + 화면)
- 새 화면 `#traits`(메뉴 또는 선수단·상점에서 링크): 스텝 1~4 묶음, 이름·스텝·종류·포지션·설명·쿨타임/첫 사용/지속시간.
- `/api/traits` 항목에 `cdMs, firstMs, durationMs, statBonus` 추가(있을 때만).

## 5. 능력치 차이 체감 키우기 (엔진)
- 능력치 100 근처의 성능은 그대로 두고, 능력치에 따라 달라지는 계수의 기울기를 키움(높으면 더 좋고 낮으면 더 나쁨): 이동속도 배율 범위, 공격력→데미지·구속, 방어력→체력, 리시브 성공/정확도의 능력치 항, 민첩·블로킹 등.
- 목표(Lv30, 특성 없음, 등급 생성 범위 중앙값 팀): C vs C 50%, B vs C 75~80%(지금 67), A vs B 75~80%(지금 70), S vs A 75~80%(지금 68). 같은 선수 Lv20 팀 vs Lv10 팀 ≥ 75%.
- 경기 시간은 지금(약 210초)에서 ±15% 안. 특성 단독 승률 표를 다시 재고, 범위에서 크게 벗어나는 것만 조정. balance version 16.

## 6. 새 재화 '노력' (서버 + 화면)
- `player.effort`(정수, 없으면 0). 경기 끝나면 승 25 / 패 15 지급(`cfg.EFFORT.matchWin/matchLoss`). 거래 기록은 transactions에 `unit: 'effort'`.
- 훈련을 노력으로 대체: `cfg.TRAINING = { basic: {effort:10, exp:40}, focused: {effort:25, exp:110}, special: {effort:50, exp:240} }`. 재화로 하던 훈련은 없앰.
- 방출 시 노력: `round(totalExp × cfg.EFFORT.releaseRate / cfg.EFFORT.expPerEffort)` (releaseRate 0.25, expPerEffort 4). totalExp = Lv1부터 지금 레벨까지 필요 경험치 합 + 보유 경험치. 예: Lv10 약 79, Lv30 약 526. 재화 환급(등급 가격 30%)도 그대로 받음.
- API: `/api/me`의 me.effort, athleteView.releaseEffort, 훈련 응답 `{ athlete, effort, transaction, leveledUp, levelsGained }`, 방출 응답에 `effortGained, effort`, 경기 요약에 양쪽 노력 지급량, `/api/state` rules.training(새 모양)·rules.effort. 관리자 재화 지급에 `unit:'effort'` 지원. 리그 초기화는 effort 0.
- 데이터 버전은 올리지 않음(없으면 0).
