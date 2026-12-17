# Court League 디자인 시스템

> 2026-12-16 기준 `public/index.html`, `public/style.css`, `public/app.js`, `public/court.js`를 분석해 정리했어요.
> **새 기능의 UI를 만들기 전에 이 문서와 비슷한 기존 화면 코드를 먼저 읽으세요.** 새 색·폰트·컴포넌트를 만들기 전에 여기 있는 것을 재사용하는 것이 원칙이에요.

---

## 0. 꼭 지킬 원칙 (요약)

1. **토큰만 쓰기** — 색은 `var(--bg)`, `var(--fg)`, `var(--muted)`, `var(--line)`, `var(--surface)`, `var(--win)`, `var(--loss)` 등 기존 CSS 변수로. 새 hex 값은 "테마 영역"(아레나·도깨비·코스믹) 안에서만 써요.
2. **라이트/다크 둘 다** — 기본 토큰은 `prefers-color-scheme: dark`에서 자동으로 바뀌어요. 새 색 변수를 추가하면 다크 값도 함께 정의해요(`:root` + `@media (prefers-color-scheme: dark) { :root { … } }`).
3. **숫자는 숫자 서체** — 점수, 레이팅, 재화, 능력치, 카운트다운은 `font-family: var(--font-num)` + `font-variant-numeric: tabular-nums`.
4. **미니멀 + 매트** — 일반 화면은 흰 카드, 테두리 없음, 아주 옅은 그림자를 써요. 선수단·강화·한계 돌파에서는 **그라데이션·광택·글로우·글자 그라데이션 금지**(2026-12-13 Song 결정). 화려한 연출은 경기 중계(아레나)와 리그 이벤트 카드에만 써요.
5. **모바일 우선** — 본문 최대 폭 640px(중계만 1280px). 640px 이하에서 한 열로 접히는지 확인하고, 터치 대상은 최소 40~44px로 해요.
6. **움직임 줄이기 존중** — 애니메이션을 추가하면 `@media (prefers-reduced-motion: reduce)`에서 꺼요. 무한 반복 애니메이션이나 `box-shadow`·`backdrop-filter` 애니메이션은 중계 화면 성능 문제로 피해요(v18 교훈). 움직임은 `opacity`와 `transform`만으로 해요.
7. **한국어 UI, 존댓말 "~해요"체** — 버튼과 안내 문구는 짧고 친근하게 써요(예: "불러오는 중…", "세 칸이 다 차야 경기에 나갈 수 있어요.").
8. **기존 코드는 건드리지 말고 덧붙이기** — CSS는 파일 끝에 날짜·버전 주석으로 새 구역을 만들어 추가해요(예: `/* ---------- (v28) 기능명 ---------- */`). 이전 구역의 규칙이 뒤 구역에서 덮어써지는 구조이므로 **같은 선택자가 뒤에서 재정의되는지 반드시 grep**해요.

---

## 1. 파일 구조와 렌더 방식

| 파일 | 역할 |
|---|---|
| `public/index.html` | 골격만: `header.top`(워드마크 + `#who` 로그인 버튼), `nav.tabs`, `#patch-bar`, `main#view`, `footer.foot`, 로그인 시트 `#picker`, `#toast`. 스크립트 순서: `court.js` → `cosmic-fx.js` → `cannon-fx.js` → `sfx.js` → `app.js` |
| `public/style.css` | 단일 스타일시트(~1150줄). 날짜·버전별 구역이 차례로 쌓여 있고 뒤 구역이 앞을 덮어써요 |
| `public/app.js` | 바닐라 JS IIFE. 해시 라우팅 → `render*()` 함수가 HTML 문자열을 만들어 `view.innerHTML`에 넣어요 |
| `public/court.js` | 캔버스 경기 중계 렌더러(`CourtReplay`), 팀 색 테마 `TEAM_THEMES` |
| `public/cosmic-fx.js`, `cannon-fx.js` | 특수 스킬 연출(캔버스) |
| `public/sfx.js` | 효과음 |
| `public/patch-notes.json` | 패치 내역(최신이 맨 앞). 매 업데이트마다 항목 추가 |

### 렌더 패턴 (새 화면도 이렇게)
- **라우팅**: `parseHash()`가 `#name=id`를 읽어요. 허용 목록: `ranking, match, stage, shop, team, player, traits, admin, watch, patch`. 새 화면을 추가하면 이 목록, `render()` 분기, `updateTabs()` 그리고 필요하면 `index.html`의 `nav.tabs`도 함께 고쳐요.
- **HTML 문자열 + `esc()`**: 사용자/서버 문자열은 반드시 `esc()`로 이스케이프해요.
- **이벤트 위임**: 버튼에 `data-act="동작" data-id="…"`를 달고, `document`의 클릭 핸들러(`app.js` 약 2111행)에 `if (act === '…')` 분기를 추가해요. 개별 `addEventListener`는 쓰지 않아요.
- **비동기 버튼**: `var done = busy(btn, '처리 중…'); api(...).then(...).then(done)`처럼 처리해요.
- **피드백**: 짧은 결과는 `toast('…했어요.')`, 오류는 `handleErr`/`.err` 문구로 보여 줘요.
- **로그인 필요 화면**: `<div class="empty"><span>…하려면 먼저 로그인하세요.</span><button class="btn primary" data-act="open-picker">로그인 / 처음 시작하기</button></div>`
- **로딩**: `<p class="empty">불러오는 중…</p>`
- **유틸**: `num()`(천 단위 쉼표), `pct()`, `signed()`, `fmtTime()`, `fmtDur()`, `fmtCd()`(mm:ss), `lsGet/lsSet`(localStorage는 `court-` 접두어).

---

## 2. 색상

### 2.1 기본 토큰 (`:root`)
| 토큰 | 라이트 | 다크 | 용도 |
|---|---|---|---|
| `--bg` | `#F4F5F3` | `#0C0F0E` | 페이지 배경, 카드 안 보조 면(입력칸, `.kv` 칸, 보조 버튼) |
| `--surface` | `#FFFFFF` | `#161A19` | 카드, 시트, 목록 |
| `--fg` | `#111614` | `#EEF2F0` | 본문 글자, 강조 |
| `--muted` | `#7A847F` | `#8B9590` | 보조 글자, 라벨, 시간 |
| `--line` | `#E6E9E6` | `#262C2A` | 구분선, 빈 막대 |
| `--accent` / `--on-accent` | `#111614` / `#FFF` | `#EEF2F0` / `#0C0F0E` | 주 버튼(검정↔흰 반전) |
| `--win` | `#18A058` | `#4ADE80` | 승리, 상승(+), 체력 |
| `--loss` | `#E5484D` | `#FF6B6B` | 패배, 하락, 위험, 알림 배지 |
| `--blue` / `--red` | `#3D7BFF` / `#FF4D5E` | `#5B93FF` / `#F0675C` | 팀/포지션 색 |

> 일반 화면은 **무채색 + 의미색(승/패)** 만 써요. 강조는 색이 아니라 `--fg`의 굵기·크기로 해요.

### 2.2 티어 (`--t-*`)
bronze `#B8733F` · silver `#8C99A6` · gold `#D9A520` · platinum `#22B3A6` · diamond `#4F6BFF` · master `#9B4DE0` · conqueror `#D3263F` · champion `#E8B931` (다크 값 별도). 엠블럼 SVG는 `tierIcon(id, name, cls)`가 그려요(`TIER_ART` 금속 팔레트). 직접 그리지 말고 이 함수를 쓰세요.

### 2.3 선수 등급·특성 스텝
- 등급 `--g-D #8A918D`, `--g-C #3FA866`, `--g-B #3B82E0`, `--g-A #9159E0`, `--g-S #E0A82E`, S+는 도깨비 블랙+금(`.grade.g-SP`). → `gradeBadge(g)`
- 특성 스텝 `--st1` 회색, `--st2` 청록, `--st3` 보라, `--st4` 빨강, 5스텝은 도깨비/코스믹 얼굴 SVG. → `stepMark()` / `stepBadge()`
- 보너스 `--bonus #E08A1E`(특성 능력치 보너스, 노력 재화)
- 포지션: `.p-S` → `--blue`, `.p-L` → `--t-platinum`, `.p-WS` → `--red` (`--pc` 변수로 전달)

### 2.4 매트 포인트색 (선수단 성장 UI)
`--mt-lb #B07A1E`(한계 돌파), `--mt-enh #6F63D9`(강화), `--mt-enh4 #D2573F`, `--mt-enh5 #B8902F` — 단색으로만 써요.

### 2.5 테마 영역 전용 팔레트 (여기서만 직접 hex 허용)
| 영역 | 핵심 색 |
|---|---|
| **아레나(경기 중계)** `.arena` | 배경 `#070B14`, 글자 `#E9EEF7`, 보조 `#7E8BA3`/`#C9D3E6`, 팀색 `--t0`/`--t1`(court.js 테마가 덮어씀), 서브 표시 `#FFD25A`, HP `#4ADE80`→`#FACC15`→`#F43F5E` |
| **팀 테마** `court.js TEAM_THEMES` | BLUE/RED, BLACK/WHITE, MINT/ORANGE 중 경기 id 해시로 하나 선택. 서버 라벨은 BLUE/RED 그대로 두고 화면에서만 `relabel()` |
| **도깨비 리그** `.dk-league`, `.dk-market` | `--dk-bg #0E0E10`, `--dk-ink #ECE7DB`, `--dk-mute #8F8A80`, `--dk-gold #D9A441`, `--dk-gold2 #F6D27A`, `--dk-ember #C8361F`, `--dk-wisp #5FD4FF` |
| **코스믹 리그** `.cs-league` | 같은 `--dk-*` 변수를 남색·보라·청록으로 재정의(`--dk-gold #8FA8FF`, `--dk-wisp #7FE8FF` …) + 별(`.cs-stars`)·오로라 |
| **챔피언 배너** `.banner` | `#111614` 배경 + 흰 글자, 진행 막대는 `--t-gold` |

> 새 리그/이벤트 테마가 필요하면 코스믹처럼 **`--dk-*` 변수를 재정의하는 래퍼 클래스**를 만들어 기존 `.dk-*` 컴포넌트를 재사용해요.

---

## 3. 타이포그래피

| 토큰 | 값 | 용도 |
|---|---|---|
| `--font-ui` | `"Noto Sans KR"`, system-ui, Apple SD Gothic Neo, Malgun Gothic | 한글·본문 전부 |
| `--font-num` | `"CL Num"`(Barlow Condensed **Italic**, 셀프호스팅, 숫자·`%+-.:/` 등만) → `"Space Grotesk"`(영문) → Noto Sans KR | 숫자, 영문 라벨(대문자 eyebrow), 워드마크 |

- 본문: `14.5px / 1.55`, `word-break: keep-all`(한글을 낱말 단위로 줄바꿈)
- 굵기: 500(보조), 700(기본 강조), 800~900(이름·큰 제목)
- **크기 사다리**(실제 사용값):
  - 미세 라벨 `0.62–0.72rem` — 배지, eyebrow, 칩
  - 보조 `0.75–0.85rem` — `.rsub`, `.hint`, 표 헤더
  - 본문 `0.9–1rem`
  - 이름/강조 `1.05–1.4rem` — `.bn-name`, `.pname`
  - 큰 숫자 `1.6–2.2rem` — `.me-rt`, `.pbig`, 스코어
  - 히어로 `clamp(2.6rem, 9vw, 4rem)` — 승리 카드, 도깨비 타이틀 `clamp(1.9rem, 6.5vw, 2.8rem)`
- **카드 제목 `.card h2`**: `700 0.72rem var(--font-num)`, `letter-spacing: .12em`, `--muted` 색. 짧은 대문자 영문이나 짧은 한글로 써요.
- **eyebrow**: `0.7rem`, `letter-spacing: .14–.16em`, opacity 0.6~0.75
- 워드마크 `h1.wm`: `COURT <span>LEAGUE</span>`, `0.95rem`, `letter-spacing .2em`, span은 muted

---

## 4. 레이아웃·간격·모양

- 컨테이너 `.wrap`: `max-width 640px`, 가운데 정렬, `display:grid; gap:18px`. 중계 화면(`body.watching`)은 `min(1280px,100%)`.
- `main#view`: `grid; gap 14px` — 섹션(카드)을 세로로 쌓아요.
- body 패딩: 좌우 16px(safe-area 반영), 아래 56px.
- **모서리 반경**: 카드·배너·빈 상태 `18px`, 아레나 `22px`(모바일 16px), 스테이지 장 `16px`, 시트 상단 `16px`, 버튼 `12px`(주 버튼 `14px`, small `10px`), 입력 `12px`, 작은 배지 `5–6px`, 알약 `999px`.
- **그림자**: 일반 카드 `0 1px 2px rgba(0,0,0,.04)`만. 강한 그림자는 툴팁·테마 카드에만 써요.
- **테두리**: 리디자인 이후 일반 카드·버튼·입력은 테두리가 없어요(면 색 차이로 구분). 목록 구분은 `1px solid var(--line)`.
- **간격 단위**: 4 / 6 / 8 / 10 / 12 / 14 / 18px. 카드 안 `gap: 12px`, 카드 패딩 `18px`.
- **격자 패턴**:
  - 카드 격자 `grid-template-columns: repeat(auto-fill, minmax(150–330px, 1fr))` (`.dk-grid` 150, `.cx-list` 260, `.dkm-grid` 250, `.shop-grid` 330)
  - 3열 고정 `repeat(3, minmax(0,1fr))` (`.dk-slots`, `.kv`, `.pcs`, `.seg`)
  - 목록 행 `grid-template-columns: 2rem 30px minmax(0,1fr) auto` (`.rrow`)
  - `min-width: 0`과 `overflow-wrap: anywhere`로 긴 이름이 넘치지 않게 해요.
- **반응형 기준점**: `640px`(주 기준: 한 열로 접기, 아레나 축소), `560px`, `360px`, `641–980px`(중계 스킬 칩), `pointer: coarse`(터치 대상 키우기).

---

## 5. 컴포넌트 카탈로그

### 5.1 기본
| 클래스 | 설명 |
|---|---|
| `.card` (`section.card`) | 기본 컨테이너. 흰 면, 반경 18, 패딩 18, `grid gap 12`. 첫 줄은 `<h2>` 라벨 |
| `.btn` | 기본 버튼, 높이 40, 테두리 없음, 카드 안에서는 `--bg` 면 |
| `.btn.primary` | 주 행동, 높이 48, 검정(다크에선 흰색), 900 굵기. **한 화면에 하나** |
| `.btn.small` | 높이 34(터치 기기 40) |
| `.btn.danger` / `.btn.danger-o` | 위험 동작(빨간 테두리) / 빨간 글자만 |
| `.btn.on` | 토글 켜짐(필터 버튼 등) |
| `a.btn` | 링크를 버튼 모양으로 |
| 입력 `select, input[type=text/tel/…]` | 높이 46, 반경 12, `--bg` 면, 테두리 없음 |
| `.field > span` | 입력 라벨(0.78rem muted) |
| `.row-form`, `.acts`, `.arow` (+ `.grow`) | 가로 배치 도우미 |
| `.empty` | 빈 상태/로딩/로그인 유도. 가운데 정렬 + 버튼 |
| `.hint` / `.hint.warn` / `.err` / `.lg-warn` | 안내 / 경고 / 오류 문구 |
| `.chip` | 알약형 작은 라벨(`--bg` 면) |
| `.muted`, `.sr`/`.sr-only` | 보조색 / 스크린리더 전용 |
| `details.rules`, `details.fold` | 접이식 설명 |
| `.seg` | 3분할 세그먼트 탭(`button[aria-pressed]`) |
| `.mk-filter` | 필터 버튼 묶음(`.btn.small` + `.on`) |
| `.toast` | 하단 중앙 알림(`toast()`로 3.2초) |
| `.sheet > .sheet-card` | 하단 시트 모달(로그인 `#picker`, 선수 상세 `#ath-sheet`). `.sheet-head`는 sticky, `.sheet-x` 닫기. 열리면 `body.sheet-open` |
| `.patch-bar` | 탭 아래 검정 알림 줄(새 패치), `.pb-new` 빨간 NEW |
| `.alert-bar` | 경기 요청 알림 줄 |
| `.tab-badge` | 탭 위 빨간 숫자 배지 |

### 5.2 데이터 표시
| 클래스 | 설명 |
|---|---|
| `.tier` + `tierIcon()` / `.temb` | 티어 엠블럼(18/22/30/50px) + 이름 |
| `.grade.g-{D,C,B,A,S,SP}` | 선수 등급 배지 → `gradeBadge()` |
| `.step.s1~s5` | 특성 스텝 원형 배지 |
| `.dk-pos` (+`.p-S/L/WS`) | 포지션 배지(포지션 색 면) |
| `.dk-ovr` | 종합 능력치 큰 숫자 |
| `.money` / `.eff` | 재화(fg) / 노력(bonus 주황) 숫자 |
| `.sbars` (`.sb-l` `.sb-bar` `.sb-v`) | 능력치 막대: 기본(fg), 보너스(`i.d` 주황), 강화(`i.e` 보라), 잠재(`i.g` 옅은 막대) → `statBars(a)` |
| `.st-pips` / `.pen-pips` | 관통력 4칸 표시 |
| `.mk-tbl` | 현재/잠재 능력치 표 → `statCompare()` |
| `.vs-line .up/.down/.same` | 주전 대비 증감 |
| `.bar`, `.tbar`, `.stg-bar`, `.segbar` | 진행 막대(`--f` 0~100 변수 또는 내부 `<i style=width>`) |
| `.kv` | 3칸 키-값 타일 |
| `.rank > li > a.rrow` | 순위 행(`.rk` 순위, 엠블럼, `.rname`, `.mine` "나" 배지, `.rsub`, `.rpt` 점수). 내 행은 `.me` |
| `.recent`, `.mlist`, `.tx-list`, `.alist` | 목록(위 구분선, 오른쪽 `time`) |
| `.res.w/.l` | 원형 승/패 표시 |
| `.dl.pos/.neg` | 점수 증감 |
| `table` / `.tbl` / `.sum-tbl` / `.stat-tbl` | 표: 숫자 열 오른쪽 정렬 + 숫자 서체, 첫 열 왼쪽 + UI 서체 |
| `.chart` (SVG) | 레이팅 추이 선 그래프(`.grid`, `.ln`, `.pt`) |
| `.live-dot` | 빨간 점(opacity 깜빡임) |

### 5.3 화면 고유 컴포넌트
| 영역 | 클래스 |
|---|---|
| 챔피언 히어로 | `.banner` (`.eyebrow`, `.bn-name`, `.bn-sub`, `.segbar`) |
| 내 정보(PvP) | `.me-top`, `.me-rt`, `.tprog`(다음 티어 진행), `.kv`, `.me-lineup` |
| PIN | `.pin span`(숫자 칸), `.pin-input` |
| 선수단 덱 | `.dk-deck`, `.dk-wallet`, `.dk-slots > .dk-slot`(위 4px 포지션 색, `.on` 교체 중, `.empty` 점선), `.dk-tools`, `.dk-note`, `.dk-grid > .dk-card`(왼쪽 4px 포지션 색, `.is-on` 출전 중) `> .dk-open`, `.dk-put` |
| 한계 돌파 / 강화 | `.lb-*`(`.lb-strip`, `.lb-prog`, `.lb-bar`, `.btn.lb-cta`, `.lb-tr.r1~r3`), `.dk-enh`, `.enh-stars`, `.enh-tag.e4/.e5`, `.enh-odds` — **매트 규칙 적용** |
| 상점 | `.shop-grid > .card.shop-card.g-{등급}`(등급색 2px 테두리, `.bought`), `.mk-head`, `.mk-price`, `.mk-meta`, `.mk-story`, `.mk-trait` |
| 스테이지 | `.stg-head`, `.stg-active`, `details.stg-ch`(장, 왼쪽 4px 장 색), `.stg-row.n2/.n3 > .stg-card`(`.open/.cleared/.locked/.boss/.live`), `.stg-tag`(`.gate`, `.fin`), `.stg-tr`, `.stg-rw`, `.stg-link` |
| 도깨비/코스믹 리그 | `.dk-league`/`.cs-league`, `.dk-kick`, `.dk-badge`, `.dk-title`, `.dk-ladder li(.ok/.now/.boss)`, `.dk-reward`(`.dkr-*`), `.dkm-grid > .dkm-card` |
| 도감 | `.tr-grp`, `.tr-list > .tr-row`(`.tr-h`, `.tr-d`, `.tr-m`), `.cx-list > .cx-card(.sp)`, `.cx-league-h` |
| 패치 내역 | `.patch-h`, `.card.patch-card`(`.patch-top`) |
| 관리자 | `.alist`, `.arow`, `.practice-row`, `.roster-grid` (기능 위주, 꾸밈 최소) |
| 심해 이벤트 | `.ds-inventory`(보유/필요 재료), `.ds-recipe`(조합 재료와 획득처), `.event-fold`(기간 전·종료 이벤트 접기) |
| 매점(바닷가 상점) | `.beach-shop`(크림·모래 바탕), `.bs-awning`(빨강·흰 줄무늬 차양), `.bs-scene`(해·갈매기·야자수·파도·모래), `.bs-sign`(나무 간판), `.bs-shelf`(나무 선반 진열대) |

### 5.4 경기 중계(아레나) `#watch`
`.arena`(어두운 방송 화면) 구성:
- `.ar-top` — 모드/부제 한 줄(대문자 숫자 서체, `#7E8BA3`)
- `.stage` + `canvas` — court.js 렌더. 위에 `.sb`(방송식 스코어바: `.sb-tm.s0/.s1`, `.sc` 점수(`.pop` 득점 확대), `.srv` 서브 점, `.sb-mid`, `.pips` 세트 점), `.plus`(+1), `.tagl/.tagr`(랠리·세트/매치 포인트), `.overlay .cd`(카운트다운)
- `.hud > .hud-team.t0/.t1 > .pcs > .pc` — 선수 카드(`.pc-h`, `.ath-name` + `.ath-tip` 능력치 툴팁, `.hp-bar i(.mid/.low)`, `.sk-chip` 스킬 칩: `--p` 쿨타임 각도, `.ready`, `.on`, `.pass`, `.s4`, `.s5`)
- `.feed` — 문자 중계(첫 줄 강조)
- `.ctl` — `.cb` 조작 버튼(`.on` 흰 반전), 재생 막대
- 결과: `.w-result > .vict(.lost)`(팀색 `--wc` 방사 그라데이션, `vin` 등장, `.confetti`)
- 640px 이하: 스코어바가 캔버스 위로 빠지고, 선수 카드는 한 열이 돼요. 전체 화면은 `.arena:fullscreen`.

---

## 6. 화면 목록

| 해시 | 탭 이름 | 렌더 함수 | 주요 구성 |
|---|---|---|---|
| `#ranking` (기본) | 순위 | `renderRanking` | 챔피언 배너 → 지금 중계 중 카드 → 순위 목록 → 최근 경기 → 규칙 접기 |
| `#match` | PvP | `renderMatch` / `showMatchMode` | 내 정보 카드, 상대 고르기 `.seg`(친구·랭크 상대·연습), 요청 목록, `#match=<id>` 상대 미리 선택 |
| `#stage` | 스테이지 | `renderStage` → `paintStages` | 진행 헤더, 진행 중 경기, 장별 스테이지 카드, 도깨비/코스믹 리그 카드 |
| `#shop` | 상점 | `renderShop` → `drawShop` | 갱신 카운트다운, 등급별 선수 카드, 도깨비/코스믹 시장 |
| `#team` | 선수단 | `renderTeam`, `renderAthSheet` | 출전 덱 3칸 → 보유 선수 격자(필터·정렬) → 팀 전술. 카드를 누르면 하단 시트(능력치·특성·훈련·강화·한계 돌파·방출) |
| `#player[=id]` | 전적 | `renderPlayer` | 이름·레이팅 큰 숫자, 승률 막대, 레이팅 차트, 경기 목록 |
| `#traits` | 도감 | `renderTraits`, `renderPlayerCodex` | 특성 도감(스텝별), 선수 도감(리그별 구역) |
| `#watch=id` | (PvP 탭 활성) | `renderWatch` → `startWatch` | 아레나 중계 + 결과 카드 |
| `#patch` | 푸터 링크 | `renderPatch` | 패치 카드 목록 |
| `#admin` | 푸터 링크 | `renderAdmin` | 관리 도구 |

---

## 7. 접근성·상호작용 규칙

- 탭은 `aria-current="page"`, 토글은 `aria-pressed`, 모달은 `role="dialog" aria-modal="true"`, 상태는 `role="status" aria-live="polite"`를 써요.
- 포커스: 전역 `:focus-visible { outline: 2px solid var(--accent) }`. 커스텀 버튼에서 지우지 않아요.
- 장식 SVG에는 `aria-label`이나 대체 텍스트를 달아요(티어 엠블럼에는 이름 전달).
- 색으로만 의미를 전달하지 않아요(승/패는 글자로도 표시하고, 증감에는 +/− 부호를 붙여요).
- 키보드: 중계 화면은 스페이스(재생/정지), ←/→(5초)를 지원해요.
- 확인이 필요한 위험 동작(구매, 방출, 리롤)은 버튼을 두 번 누르는 "확인 상태"(`.arm`, `state.buyConfirm`)로 처리해요.

---

## 8. 새 기능을 만들 때 체크리스트

- [ ] 가장 비슷한 기존 화면/컴포넌트를 찾아 마크업·클래스를 재사용했나요? (위 5장)
- [ ] 새 색은 토큰으로 만들었고 다크 값도 있나요? 테마 영역 밖에서 hex를 직접 쓰지 않았나요?
- [ ] 숫자에 `--font-num` + `tabular-nums`를 썼나요?
- [ ] 640px 이하에서 한 열로 접히고, 긴 한글 이름도 넘치지 않나요(`min-width:0`)?
- [ ] 터치 대상이 40px 이상인가요?
- [ ] 애니메이션에 `prefers-reduced-motion` 대응이 있나요? 무한 반복이나 box-shadow 애니메이션은 없나요?
- [ ] 선수단 성장 UI에 그라데이션이나 광택을 넣지 않았나요(매트 규칙)?
- [ ] `esc()`로 이스케이프하고 `data-act` 위임 방식으로 이벤트를 연결했나요?
- [ ] CSS를 파일 끝 새 구역에 날짜·버전 주석과 함께 추가했나요?
- [ ] 라이트·다크 모드 모두 localhost에서 확인했나요? `patch-notes.json`에 항목을 추가했나요?
