# v23 한계 돌파 (Limit Break) 기획

Song 요청: "특정 선수를 오래 사용하면(WS: 스파이크 n번 성공, S: 토스 n회, L: 디그 n번·리시브 n번 등) 한계 돌파 가능 → 한계 돌파 시 추가 패시브 특성 랜덤 뽑기 가능(노력 재화 사용)"

## 흐름
1. 선수가 경기에 나가면 역할별 **사용 기록**이 쌓인다(경기 종료 때 반영).
2. 기록이 기준(need)에 닿으면 선수 시트에 **한계 돌파** 버튼이 켜진다(재화·노력 소모 없음, 선수당 1번).
3. 돌파하면 선수에게 **추가 특성 칸**이 생기고, **노력**으로 패시브 특성을 랜덤 뽑기한다.
   - 첫 뽑기: 노력 150. 결과는 바로 적용.
   - 다시 뽑기: 노력 150(첫 뽑기와 같음, Song 요청). 새 결과가 나오면 **새 특성 / 기존 특성 중 고르기**(고르기 전에는 적용 안 됨).
4. 추가 특성은 주 특성과 함께 경기에서 동시에 적용된다(패시브/능력치 특성만 — 액티브는 뽑히지 않음).

## 등급 제한
- **A급·S급만** 한계 돌파 가능(`cfg.LIMIT_BREAK.minGrade: 'A'`). `limitBreakView`에 `eligible`, `minGrade`, `reason`이 추가되고 B 이하는 `ready:false`.
- B 이하에게 POST `/limit-break`는 409 `grade_too_low`. 사용 기록은 모든 선수가 계속 쌓는다.
- 이미 돌파한 선수는 등급과 무관하게 상태를 유지하고 뽑기·고르기도 그대로 된다.
- 화면: 돌파를 마친 선수 이름은 금→장미 그라데이션(`.lb-name`), 준비된 카드는 금색 테두리·◆, 자격 있는 카드는 얇은 진행 줄, 덱 위에 '한계 돌파 가능 N명' 한 줄. 자격 없는 선수는 시트에만 'A급 이상부터' 안내.

## 사용 기록 (선수 객체에 누적, 기본 0)
`athlete.usage = { spikes, sets, digs, receives }` — 모두 **성공한** 동작만.
| 포지션 | 지표(metric) | 표시 이름 | 기준 |
|---|---|---|---|
| WS | spikes (득점이 된 스파이크 또는 상대가 받지 못한 스파이크) | 스파이크 성공 | cfg.LIMIT_BREAK.need.WS |
| S | sets (범실 없이 올린 토스) | 토스 | cfg.LIMIT_BREAK.need.S |
| L | digs + receives (성공한 디그·리시브 합) | 디그·리시브 | cfg.LIMIT_BREAK.need.L |
기준은 시뮬레이션으로 한 선수가 **주전으로 약 25경기** 뛰면 도달하도록 맞춘다(포지션별 경기당 평균을 먼저 측정). 연습 경기도 똑같이 센다.

## 데이터
- `athlete.limitBreak`: `{ at }` 있으면 돌파 완료
- `athlete.extraTraitKey`: 적용 중인 추가 특성 키(없으면 null)
- `athlete.extraPending`: 다시 뽑기로 나온, 아직 고르지 않은 후보 키(없으면 null)
- `athlete.extraDraws`: 지금까지 뽑은 횟수
- 데이터 버전 올리지 않는다(없으면 기본값으로 읽음).

## 뽑기 규칙 (cfg.LIMIT_BREAK)
- 후보: 그 포지션이 쓸 수 있는 `kind` ∈ {stat, passive}, step 1–3, 주 특성과 같은 계열(family) 제외, 이미 가진 추가 특성 제외.
- 확률 가중치: step1 45% / step2 35% / step3 20%.
- 비용: `{ first: 150, redraw: 150 }` (노력, 첫 뽑기와 다시 뽑기가 같다). 거래 내역 `unit:'effort'`, kind `limit_break_draw`.
- 시드 없이 `crypto.randomInt`(서버 결정, 클라이언트는 결과만 받음).

## API
- `athleteView.limitBreak = { metric, label, count, need, ready, done, extra: {key,label,desc,step}|null, pending: {...}|null, drawCost, draws }`
- `POST /api/me/athletes/:id/limit-break` → `{ athlete }` (409 `not_ready` / `already_done`)
- `POST /api/me/athletes/:id/limit-break/draw` → `{ athlete, effort, transaction, drew: {key,label,desc,step}, applied: bool }` (첫 뽑기는 applied true, 다시 뽑기는 pending에 저장되고 applied false). 409 `not_broken`, `insufficient_effort`, `pending_choice`(고르기 전엔 더 못 뽑음)
- `POST /api/me/athletes/:id/limit-break/pick` `{ choice: 'new'|'old' }` → `{ athlete }`
- 방출 시 추가 특성은 그대로 사라짐(환급 계산은 변화 없음).
- 관리자 선수 지급(`/api/admin/players/:id/athletes`)은 한계 돌파 안 된 상태로 만든다.

## 엔진
- 로스터의 `traits` 인자: `{ S: 'key' | { main:'key', extra:'key2' } }`. 추가 특성은 패시브/능력치만 허용.
- `players[].trait`(주 특성)은 그대로, `players[].extraTrait = { key, label, step, kind }`를 match_start에 추가.
- 능력치 보너스(statBonus)는 주+추가를 합산(총합 상한은 기존 effectiveStats 규칙 그대로 200).
- 패시브 효과 판정은 `hasTrait(p, key)` 헬퍼로 주/추가 둘 다 보게 바꾼다. 주 특성만 있는 선수의 동작은 한 치도 바뀌면 안 된다(기존 테스트·승률 표 유지).

## 화면
- 선수 시트: '한계 돌파' 섹션 — 진행 막대(예: 스파이크 성공 132 / 250), 준비되면 버튼, 돌파 후 '추가 특성' 줄과 '특성 뽑기 (노력 150)' / '다시 뽑기 (노력 250)', 다시 뽑기 후 새/기존 고르기.
- 덱 카드와 선수 컬렉션 카드: 준비된 선수에 작은 표시(◆).
- 경기 화면의 선수 정보 칩: 추가 패시브도 정적 칩으로 표시.
- 특성 도감: 패시브/능력치 특성에 '한계 돌파 뽑기 가능' 표시.
- 뽑기 연출은 가볍게(숫자·이름 교체 + 짧은 하이라이트), 박스형 알약 남발 금지.

## 테스트
- 기록 누적(포지션별), 기준 도달 → ready, 돌파 1회 제한, 뽑기 후보 필터(액티브 제외·family 제외), 비용 차감·거래 기록, 다시 뽑기 고르기, 엔진 두 특성 동시 적용(주 특성 단독 선수는 결과 동일), 방출·관리자 지급 영향 없음.
