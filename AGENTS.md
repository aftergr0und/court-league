# AGENTS.md — Court League 작업 규칙 (Codex 등 코딩 에이전트용)

## UI 작업 전 필수
화면(`public/` 아래 HTML·CSS·JS)을 추가하거나 바꾸는 모든 작업은 다음 순서를 따라요.

1. **`DESIGN_SYSTEM.md`를 처음부터 끝까지 읽어요.** 색 토큰, 타이포그래피, 레이아웃, 컴포넌트 카탈로그, 체크리스트가 정리되어 있어요.
2. **가장 비슷한 기존 화면 코드를 읽어요.** (`public/app.js`의 해당 `render*` 함수와 `public/style.css`의 해당 구역)
3. 새로 만들기 전에 기존 클래스·헬퍼(`gradeBadge`, `stepMark`, `tierIcon`, `statBars`, `busy`, `toast`, `esc`, `num` 등)를 재사용해요.
4. 새 CSS는 `style.css` 끝에 날짜·버전 주석으로 새 구역을 만들어 추가하고, 기존 규칙은 고치지 않아요.
5. 끝나면 `DESIGN_SYSTEM.md` 8장 체크리스트로 스스로 점검하고, 결과 보고에 어떤 기존 컴포넌트를 재사용했는지 적어요.
6. 새 공용 컴포넌트나 토큰을 만들었다면 `DESIGN_SYSTEM.md`의 해당 표에도 한 줄 추가해요.

## 일반 규칙
- UI 문구는 한국어 "~해요"체로 써요.
- 라이트·다크 모드, 640px 이하 모바일, `prefers-reduced-motion`을 모두 지원해요.
- 선수단 성장 UI(강화·한계 돌파 등)에는 그라데이션·광택·글로우를 쓰지 않아요(매트 디자인).
- `data/`(실제 리그 데이터)는 직접 수정하지 않아요.
- 업데이트마다 `public/patch-notes.json` 맨 앞에 패치 항목을 추가해요.
- 테스트: `npm test`
