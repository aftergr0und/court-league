# v15 개편 기획서: 선수 등급 · 특성 스텝 · 30분 상점

Song 요청(2026-12-11) 원문 요약
- 선수 등급 D/C/B/A/S. D=기본급 이하, C=기본급(낮은 능력치), B=준수, A=좋은 능력치+간단한 패시브, S=매우 좋은 능력치+강력한 액티브/패시브.
- 특성 스텝 1(단일 능력치 +), 2(여러 능력치 또는 큰 폭 +), 3(매우 큰 상승 또는 특수 능력, 패시브/액티브), 4(확정 득점급, 흐름을 뒤집는 액티브).
- 상점: 30분마다 초기화. C~A는 랜덤 생성, S는 Song이 설계한 캐릭터 풀에서 랜덤. 리베로는 방어·민첩, 세터는 스피드, 윙스파이커는 공격력·특성 위주. 가격은 Claude가 정함.
- 등급·특성 스텝 밸런스를 맞추고 성장의 재미가 있게.

이 문서가 구현의 기준이에요. 숫자는 `src/volley/balance.js`의 `traits`, `grades`, `lowAttack`에 이미 들어가 있어요(특성 카탈로그는 기획자가 직접 넣었음).

---

## 1. 등급(grade)

- 선수마다 `athlete.grade` ∈ `'D'|'C'|'B'|'A'|'S'` 저장(필수). 등급은 바뀌지 않아요(레벨로 크는 건 능력치).
- 등급별 잠재능력치 생성 범위: `balance.grades[g].main / sub / pen`, 리베로 공격력은 `balance.lowAttack`.
  - S(세터): main = speed, sub = defense, attack
  - L(리베로): main = defense, agility / sub = speed / attack = lowAttack
  - WS(윙스파이커): main = attack / sub = defense, speed / penetration = pen 범위
- 등급 판정 함수 `gradeOfStats(position, potentialStats)`(마이그레이션·관리자 참고용): 포지션 점수 = 주 능력치 평균 × 0.6 + 나머지(리베로는 speed만) 평균 × 0.4. 점수 < 90 → D, < 112 → C, < 135 → B, < 160 → A, 그 이상 S. (생성 범위 중앙이 각 등급 안에 들어오는지 테스트로 확인하고 필요하면 경계만 조정)
- 기본 선수(새 계정 3명, 기존 계정의 기본 선수)는 **C급**. 새 계정 기본 선수도 `volley.defaultRoster()` 능력치 그대로 두고 grade 'C'와 1스텝 특성 하나를 줘요(아래 4장).

## 2. 특성 스텝

- `balance.traits[k].step`(1~4), `.kind`('stat'|'passive'|'active'), `.pos`.
- 선수당 특성 0~1개, **저장**: `athlete.traitKey`(문자열 또는 `null`=특성 없음). ID 해시로 정하던 방식(traitKeyOf의 해시 폴백)은 `traitKey` 필드 자체가 없는 객체(예전 데이터·테스트용 객체)에만 남겨요. 마이그레이션 뒤 모든 선수는 필드를 가져요.
- 등급별 특성 생성: `balance.grades[g].traitSteps`(예: B = 1스텝 70%, 2스텝 30%). A급은 `passiveOnly`라 3스텝이면 passive만. S급은 관리자가 3·4스텝 중 고름.
- **1·2스텝(stat)**: 엔진은 모름. `athletes.effectiveStats(athlete)` = `currentStats` + `statBonus`(각 능력치 최대 `stats.max`). `rosterFromLineup`, OVR, 화면 표시 모두 effectiveStats를 써요. 리베로가 아니면 agility 보너스는 무시.
- **3·4스텝**: 엔진 효과(아래 5장).
- API·화면용 `traitOf(athlete)` → `{ key, label, desc, step, kind }`, 특성이 없으면 `null`.
- `GET /api/traits` → 전체 카탈로그 `[ { key, label, desc, step, kind, pos } ]` (app.js가 하드코딩한 TRAITS 목록을 없애고 이걸 씀).

## 3. 상점(시장 대체)

- **사람마다 따로** 보는 상점(친구끼리 같은 매물을 두고 경쟁하지 않음). 기존 공용 시장(`db.market`)은 데이터는 그대로 두되 화면·API에서 내려요(관리자 '예전 시장 매물'은 읽기 전용 목록으로만).
- 주기: `cfg.SHOP.periodMs = 30분`. `window = floor(now / periodMs)`. 다음 초기화 `endsAt = (window+1)×periodMs`. (KST가 UTC+9라 매시 정각·30분에 바뀜)
- 슬롯 `cfg.SHOP.slots = 6`. 슬롯 0/1/2는 포지션 S/L/WS 고정, 3~5는 랜덤 포지션.
- 등급 확률(슬롯마다): C 50%, B 32%, A 15%, S 3%. S 풀에 그 사람이 아직 갖지 않은 활성 S 캐릭터가 없거나 그 포지션의 S가 없으면 S 대신 A.
- 결정적 생성: 시드 = FNV(`userId|window|rerolls|slot`) → `volley` Rng(`src/volley/rng.js`)로 등급·포지션·능력치·특성·이름을 굴려요. 상점 상태는 저장하지 않고 매번 다시 계산(저장은 `player.shop = { window, rerolls, bought: [slot...] }`만). window가 바뀌면 rerolls/bought 초기화.
- 이름: 한국식 랜덤 이름(성 15개 × 이름 음절 조합). S급은 캐릭터 이름 그대로.
- 레벨: 상점 선수는 모두 `progression.START_LEVEL`(10)로 와요.
- 윙스파이커 성격(wsStyle): 랜덤 생성 선수는 시드로 3종 중 하나 고정 저장. S급은 캐릭터 설정값(없으면 시드).
- 가격(10 단위 반올림): `gradeBase × statFactor + stepBonus`
  - gradeBase: C 400, B 1000, A 2200, S 5000 (`cfg.SHOP.basePrice`)
  - statFactor: 그 등급 생성 범위 안에서 포지션 점수가 하한이면 0.85, 상한이면 1.15(선형)
  - stepBonus: 없음 0, 1스텝 100, 2스텝 300, 3스텝 700, 4스텝 1500 (`cfg.SHOP.stepBonus`)
  - S 캐릭터에 관리자가 `price`를 적었으면 그 값.
  - 참고: 경기 보상은 한 판 100~225(평균 약 150). C ≈ 3판, B ≈ 7판, A ≈ 15판, S ≈ 35~45판.
- 새로고침(리롤): 같은 30분 안에서 n번째 리롤 비용 `100 × n`(1번째 100, 2번째 200 …). 거래 기록 kind `'shop_reroll'`.
- 구매: `POST /api/shop/buy { slot, window, rerolls }` — 요청의 window/rerolls가 지금과 다르면 409 `'shop_changed'`(화면이 다시 불러옴). 이미 산 슬롯 409. 재화 부족 409. 성공 시 선수 생성(`grade`, `traitKey`, `wsStyle`, `legendId`(S급만) 저장), 거래 kind `'athlete_purchase'`, note에 등급·이름.
- 방출(판매): `POST /api/me/athletes/:id/release` — 출전 덱(lineup)에 있는 선수는 안 됨(409 `'in_lineup'`). 받는 재화 `round(gradeBase × 0.3)`(`cfg.SHOP.releaseRate`). 선수는 `db.athletes`에서 지우지 말고 `ownerId: null, releasedAt`으로 표시하고 `ownedAthleteIds`에서 뺌(경기 기록·리플레이 보호). 거래 kind `'athlete_release'`.
- `GET /api/shop`(로그인 필요) → `{ window, endsAt, now, rerolls, rerollCost, slots: [ { slot, grade, price, bought, athlete: { name, story, position, level, potentialStats, currentStats(=effective), hpMax, trait, style, legendId? } } ] }`.

## 4. S급 캐릭터 풀(관리자)

- `db.legends = [ { id:'lg_…', name, story, position, potentialStats, traitKey, wsStyle?, price?, active, createdAt, updatedAt } ]`. store 기본값 빈 배열.
- 검사: 포지션별 능력치 0~200 정수, traitKey는 그 포지션의 **3·4스텝** 특성만(필수). 능력치가 S 판정 기준보다 낮으면 저장은 되지만 응답에 `warning`.
- 관리자 API: `GET/POST /api/admin/legends`, `PATCH/DELETE /api/admin/legends/:id`. 삭제해도 이미 산 선수는 그대로(선수에 값이 복사돼 있음).
- 처음에 예시 3명(포지션별, 4스텝 특성 하나씩)을 넣어 둬요 — 이름 끝에 '(예시)'. Song이 고치거나 지우면 됨.
  - S: '번개 세터 (예시)' speed 190 def 135 atk 140, zero_tempo
  - L: '수호신 (예시)' def 190 agi 185 spd 140 atk 60, absolute_guard
  - WS: '하늘을 나는 에이스 (예시)' atk 195 def 130 spd 150 pen 3, sky_spike

## 5. 엔진(3·4스텝 새 특성)

모두 `src/volley/*`. 기존 15종 동작은 그대로.
- `last_stand`(패시브): 데미지를 받아 hp < hpMax × hpBelow가 되는 순간, 쿨타임이 끝났으면 durationMs 동안 버프(받는 데미지 ×buffDamageTakenMul, 리시브 성공 +buffReceiveBonus, 반응 시간 ×buffReactMul). 이벤트 `{ type:'skill', key, team, pid, label, step, phase:'on' }`과 끝날 때 `phase:'off'`.
- 액티브 공통: 선수 상태 `p.skill = { readyAt }`(firstMs), 발동하면 `readyAt = t + cdMs`. 감독 AI가 조건이 맞을 때 바로 써요. 발동 이벤트 `{ type:'skill', key, team, pid, label, step, phase:'use' }` + 로그 문구(예: "BLUE의 WS가 스카이 스파이크를 발동!").
- `hunter`: 그 WS가 스파이크할 차례에 준비됐으면 발동 → 강타로 고정, 목표는 상대 중 체력이 가장 낮은 리시버, 데미지 ×dmgMul.
- `sky_spike`: WS가 스파이크할 차례(토스가 너무 나쁘지 않을 때)에 발동 → touch에 `skill:'sky_spike'`, 타점 높이 ×jumpMul(중계용, 물리는 높이에 맞게), 구속 ×speedMul, 데미지 ×dmgMul(spikeSpeed.maxDamage 상한도 이번 공만 ×dmgMul), 블로킹 확률 ×blockMul, 받는 쪽 리시브 성공 −oppReceivePenalty. 목표 득점률 80~90%.
- `zero_tempo`: 세터가 토스할 차례에 발동 → 이번 공격을 속공으로 강제(윙스파이커 성격·자리 무시), 블로킹 확률 ×blockMul(0이면 시도 안 함), 상대 리시브 −oppReceivePenalty. touch `skill:'zero_tempo'`.
- `absolute_guard`: 상대의 spike_strong·serve_spike·sky_spike가 리베로 쪽(또는 리베로가 받을 수 있는 공)으로 올 때 준비됐으면 발동 → 리베로가 받으러 가서 완벽한 리시브, 데미지 0, 관통 무시. touch `skill:'absolute_guard'`. sky_spike를 정면으로 막을 수 있는 유일한 수단.
- 경기 기여도: 액티브 발동으로 득점하면 해당 선수에 +3.
- `simulateMatch` 결과의 `match_start.players[].trait`에 `step`, `kind`도 넣어요.
- **밸런스 측정(필수)**: 기본 로스터 Lv30 미러전에서 한쪽에만 특성 하나를 줘서 각 특성 단독 승률을 시드 400판 이상으로 측정하고, 목표(1스텝 51~53, 2스텝 54~56, 3스텝 57~61, 4스텝 63~68%)를 벗어나면 그 특성 수치만 조정. 결과표를 `docs/v15-balance.md`에 남김.
- 등급 측정: 각 등급 생성 범위 중앙값으로 만든 3인 팀(Lv30, 특성 없음)끼리: C vs C 50%, B vs C 약 62~70%, A vs B 약 62~70%, S(특성 포함) vs A 약 65~75%가 목표. 벗어나면 `balance.grades` 범위를 조정. 결과는 같은 문서에.
- balance version 15.

## 6. 데이터 마이그레이션 v5 → v6 (`src/migrate.js`)

- 모든 선수에 `grade`와 `traitKey`(명시값) 채움:
  - 기본 선수(traitSeed 없음 + 능력치가 defaultRoster와 같음, 리베로 agility 100 포함 비교) → grade 'C', traitKey = 그 포지션 1스텝 특성 중 선수 ID 해시로 하나.
  - 예전 시장에서 산 선수(traitSeed 있음) → grade = max(gradeOfStats, 'A'), traitKey = 예전 규칙으로 정해지던 특성(저장값 또는 traitSeed 해시를 **예전 15종 목록 기준으로** 계산 — 새 카탈로그로 계산하면 특성이 바뀌니 주의). 돈 주고 산 3스텝 특성을 지켜 줘요.
  - 그 밖(관리자가 능력치를 바꾼 기본 선수 등) → grade = gradeOfStats, traitKey = 그 등급 규칙에 따라 ID 해시로(특성 없음 가능). 단, 예전 ID 해시 특성이 3스텝이고 grade가 A 이상이면 그대로 유지.
- 계정: `player.shop` 없음(첫 접속 때 생김). `db.legends` 없으면 예시 3명으로 채움.
- `db.market`은 그대로 둠.
- CURRENT_VERSION 6, migrate.test 갱신.
- 실데이터 적용 전 백업: `data/league.json.before-v15-20261211-113022.bak`(이미 만들어 둠) + 코드 백업 `../backup-code-before-v15/`.

## 7. 화면(public/app.js · style.css · court.js)

- 메뉴 '시장' → '상점'(#shop, 예전 #market 주소는 #shop으로). 상단에 "다음 초기화까지 mm:ss" 카운트다운(0이 되면 자동으로 다시 불러옴), '새로고침 (N 재화)' 버튼, 슬롯 카드 6개.
- 등급 배지 색: D 회색, C 초록, B 파랑, A 보라, S 금색(반짝임 애니메이션). 카드 테두리도 등급색.
- 특성 표시: 스텝 배지 '①~④'(1 회색, 2 청록, 3 보라, 4 빨강·금색), 종류(능력치/패시브/액티브) 작은 글씨, 설명.
- 상점 카드: 이름·포지션·등급·Lv·능력치 막대(stat 특성 보너스는 다른 색 +N), 내 주전 대비 차이(기존 시장 화면 기능 유지), 가격, '구매' / '구매 완료'.
- 선수단(덱 편집): 카드에 등급 배지, 정렬에 '등급' 추가(기본 정렬: 등급 → 종합), 상세 시트에 '방출 (+N 재화)' 버튼(덱에 있으면 비활성, 확인 대화상자).
- 관리자: '시장 관리' → 'S급 캐릭터 풀'(목록·추가·수정·삭제·활성 토글, 특성은 GET /api/traits에서 포지션·3·4스텝만, S 판정 미달이면 경고 표시). 예전 시장 매물은 접어 둔 읽기 전용 목록.
- 중계(court.js): `skill` 이벤트 컷인 배너(특성 이름 + 스텝색, 4스텝은 화면 어둡게 + 큰 글씨 0.9초), sky_spike는 점프 높이 2배·잔상·착지 충격파 강화, zero_tempo는 토스 궤적 번개 효과, absolute_guard는 리베로 방패 오라, hunter는 목표 선수 위 조준 표시, last_stand는 선수 붉은 오라(버프 동안). 기존 연출 스타일(어두운 아레나, 알약 배지) 유지.

## 8. 테스트

- 기존 시장 테스트(test/market.test.js)는 상점 테스트로 교체: 결정적 생성(같은 window·rerolls면 같은 슬롯), 30분 경계에서 바뀜, 슬롯 0~2 포지션, 등급 확률(대량 생성 시 대략 맞음), 가격 공식, 리롤 비용 증가, 구매/중복 구매/재화 부족/shop_changed, 방출(덱 선수 불가, 재화 지급, 소유 해제).
- 특성: effectiveStats 보너스와 200 상한, traitOf에 step/kind, 특성 없음(null) 처리, 액티브 4종이 경기에서 실제로 발동(이벤트 존재)하고 쿨타임을 지킴.
- 마이그레이션 v5→v6 케이스(기본 선수, 산 선수, 수정된 선수, legends 시드).
- 전부 `npm test` 통과.
