'use strict';

// 랭크 가상 상대: 혼자서도 ELO를 올릴 수 있게 하는 고정 점수의 가상 팀 사다리(테마 팀 여러 개).
// 가상 팀의 점수는 절대 변하지 않고, 순위·프로필·챔피언·상대 전적에도 나오지 않아요.
// 내 ELO는 "가상 팀의 고정 점수를 상대 점수로" 해서 보통 경기와 똑같이 오르내려요.
// (세부 티어가 5단계 이상 벌어지면 league.js/server.js의 TIER_GAP 규칙으로 점수·재화가 줄어요.)
// 팀 구성은 연습 상대(practice.js)와 같은 방식으로 만들고, 등급·레벨·특성 단계가 점수에 맞춰 올라가요.
// 팀마다 테마(theme)가 있어요: 사냥꾼·폭풍·요새·환영·정밀·화염·해일·그림자 … 대표 특성이 팀의 색깔이에요.
// 점수는 scripts 시뮬레이션(경기 수백~수천 판)으로 이웃 팀과의 승률을 맞춰 정했어요(밸런스 v22 기준).

const practice = require('./practice');
const athletes = require('./athletes');

const RBOT_PREFIX = 'rbot:';
const isRankedBotId = (id) => typeof id === 'string' && id.startsWith(RBOT_PREFIX);

// 팀 정의(점수 오름차순). members: 포지션별 [이름, 특성키]
const DEFS = [
  // ── 브론즈 ──
  { id: 'sprout', name: '새싹 클럽', theme: 'rookie', themeName: '입문', tagline: '이제 막 모인 입문 팀이에요.',
    rating: 450, grade: 'C', level: 8, tactic: 'balanced',
    members: { S: ['새싹 토스', null], L: ['새싹 리시브', null], WS: ['새싹 스윙', null] } },
  { id: 'kennel', name: '사냥개 훈련소', theme: 'hunt', themeName: '사냥꾼', tagline: '아직 어리지만, 약한 상대부터 물고 늘어져요.',
    rating: 500, grade: 'C', level: 8, tactic: 'attack',
    members: { S: ['어린 몰이꾼', 's1_dash'], L: ['풋내기 덫꾼', 's1_guard'], WS: ['새끼 사냥개', 'hunter'] } },
  { id: 'harbor', name: '항구 배구단', theme: 'harbor', themeName: '항구', tagline: '잘 받아 내는 동네 팀이에요.',
    rating: 550, grade: 'C', level: 13, tactic: 'defense',
    members: { S: ['파도 세터', 's1_dash'], L: ['닻 리베로', 's1_guard'], WS: ['등대 스파이커', null] } },
  { id: 'tidepool', name: '갯벌 소년단', theme: 'tide', themeName: '해일', tagline: '밀물처럼 천천히, 지치지 않고 받아 내요.',
    rating: 600, grade: 'C', level: 14, tactic: 'defense',
    members: { S: ['갯바위 세터', 's1_guard'], L: ['조개 리베로', 'tide_guard'], WS: ['물보라 윙', 's1_power'] } },
  { id: 'breeze', name: '산들바람 라이더스', theme: 'storm', themeName: '폭풍', tagline: '바람처럼 빠른 속공이 장기인 신예 팀이에요.',
    rating: 620, grade: 'C', level: 11, tactic: 'attack',
    members: { S: ['미풍 세터', 'quick_combo'], L: ['돌개바람', 's1_dash'], WS: ['연 날리기', 's1_power'] } },

  // ── 실버 ──
  { id: 'meadow', name: '들판 라이더스', theme: 'field', themeName: '들판', tagline: 'C급이지만 끝까지 성장한 균형 잡힌 팀이에요.',
    rating: 650, grade: 'C', level: 19, tactic: 'balanced',
    members: { S: ['들판 토서', 's1_dash'], L: ['바람막이', 's1_guard'], WS: ['들불 윙', 's1_power'] } },
  { id: 'bulwark', name: '돌담 수비대', theme: 'fortress', themeName: '요새', tagline: '돌담처럼 쌓은 블로킹으로 길을 막아요.',
    rating: 690, grade: 'C', level: 22, tactic: 'defense',
    members: { S: ['돌담 세터', 'wall'], L: ['성문지기', 's1_guard'], WS: ['망루 윙', 's1_guard'] } },
  { id: 'ember', name: '불씨 클럽', theme: 'flame', themeName: '화염', tagline: '작은 불씨가 큰 불이 돼요. 스파이크가 뜨거워요.',
    rating: 710, grade: 'C', level: 21, tactic: 'attack',
    members: { S: ['불씨 세터', 's1_power'], L: ['재투성이', 's1_dash'], WS: ['불꽃 윙', 'flame_core'] } },
  { id: 'circus', name: '마술 서커스단', theme: 'trick', themeName: '환영', tagline: '세터 페인트와 변칙 토스로 눈을 속여요.',
    rating: 730, grade: 'B', level: 14, tactic: 'trick',
    members: { S: ['마술사 토서', 'mind_game'], L: ['곡예 리베로', 's1_agile'], WS: ['저글링 윙', 's1_dash'] } },
  { id: 'ironwood', name: '아이언우드', theme: 'ironwood', themeName: '강타', tagline: 'B급으로 막 올라선, 공격이 거친 팀이에요.',
    rating: 750, grade: 'B', level: 16, tactic: 'attack',
    members: { S: ['참나무 세터', 's1_dash'], L: ['버팀목', 's1_guard'], WS: ['도끼날 윙', 's2_slugger'] } },
  { id: 'gearworks', name: '톱니 공방', theme: 'precision', themeName: '정밀', tagline: '오차 없는 토스. 톱니처럼 맞물려 돌아가요.',
    rating: 780, grade: 'B', level: 18, tactic: 'balanced',
    members: { S: ['톱니 세터', 'calm_hand'], L: ['나사 리베로', 's1_guard'], WS: ['태엽 스파이커', 's1_power'] } },

  // ── 골드 ──
  { id: 'wolfpack', name: '늑대 사냥단', theme: 'hunt', themeName: '사냥꾼', tagline: '지친 상대를 끝까지 쫓아가 사냥해요.',
    rating: 820, grade: 'B', level: 23, tactic: 'attack',
    members: { S: ['무리의 몰이꾼', 's2_tempo'], L: ['굴지기', 's2_core'], WS: ['늑대 추적자', 'hunter'] } },
  { id: 'redwave', name: '레드웨이브', theme: 'wave', themeName: '변칙', tagline: '변칙 토스로 허를 찌르는 B급 완성형 팀이에요.',
    rating: 850, grade: 'B', level: 22, tactic: 'trick',
    members: { S: ['붉은 템포', 's2_tempo'], L: ['파도 수호', 's2_core'], WS: ['적조 스윙', 's2_allround'] } },
  { id: 'tsunami', name: '해일 수호대', theme: 'tide', themeName: '해일', tagline: '체력이 곧 무기. 파도처럼 밀려와도 끄떡없어요.',
    rating: 880, grade: 'B', level: 24, tactic: 'defense',
    members: { S: ['방파제 세터', 's2_core'], L: ['조류 수문장', 'tide_guard'], WS: ['해일 윙', 's2_allround'] } },
  { id: 'umbra', name: '그림자 결사', theme: 'shadow', themeName: '그림자', tagline: '보이지 않는 발걸음. 어떤 공도 그림자처럼 따라가요.',
    rating: 900, grade: 'A', level: 15, tactic: 'trick',
    members: { S: ['그늘 세터', 'trickster'], L: ['그림자 발', 'shadow_step'], WS: ['밤 스파이커', 's2_slugger'] } },
  { id: 'rampart', name: '성채 방패단', theme: 'fortress', themeName: '요새', tagline: '철벽 블록과 철벽 디그로 벽을 세워요. 한 번 막으면 안 뚫려요.',
    rating: 930, grade: 'A', level: 17, tactic: 'defense',
    members: { S: ['방패 세터', 'wall'], L: ['성채 수문장', 'iron_wall_dig'], WS: ['보루 윙', 's2_allround'] } },

  // ── 플래티넘 ──
  { id: 'granite', name: '그래나이트 유나이티드', theme: 'stone', themeName: '화강암', tagline: 'A급 선수와 단단한 수비를 갖춘 팀이에요.',
    rating: 950, grade: 'A', level: 23, tactic: 'defense',
    members: { S: ['화강 세터', 's2_tempo'], L: ['바위 리베로', 's2_core'], WS: ['돌풍 윙', 's2_slugger'] } },
  { id: 'crimson', name: '붉은 사냥꾼단', theme: 'hunt', themeName: '사냥꾼', tagline: '체력이 약한 상대를 낙인찍고, 쿨타임도 없이 사냥해요.',
    rating: 1000, grade: 'A', level: 25, tactic: 'attack',
    members: { S: ['몰이 대장', 'hunt_set'], L: ['사냥터지기', 'poacher'], WS: ['붉은 헌터', 'hunt_exec'] } },
  { id: 'forge', name: '화염 대장간', theme: 'flame', themeName: '화염', tagline: '캐논처럼 터지는 스파이크는 막아도 뜨거워요.',
    rating: 1030, grade: 'A', level: 28, tactic: 'attack',
    members: { S: ['풀무 세터', 's2_tempo'], L: ['잿불 리베로', 'last_stand'], WS: ['용광로 윙', 'flame_core'] } },
  { id: 'aurora', name: '오로라 스타즈', theme: 'aurora', themeName: '극광', tagline: 'A급 완성형. 정밀 토스와 캐논 EX로 무장했어요.',
    rating: 1050, grade: 'A', level: 26, tactic: 'attack',
    members: { S: ['극광 세터', 'precision'], L: ['북극성 리베로', 'safehands'], WS: ['오로라 캐논', 'cannon'] } },
  { id: 'gale', name: '질풍 스톰라이더', theme: 'storm', themeName: '폭풍', tagline: '속공, 속공, 또 속공. 블로커가 따라오지 못해요.',
    rating: 1080, grade: 'A', level: 27, tactic: 'attack',
    members: { S: ['번개 세터', 'quick_combo'], L: ['돌풍 리베로', 'quickstep'], WS: ['질풍 윙', 'storm_runner'] } },

  // ── 다이아 ──
  { id: 'mechanica', name: '메카니카 정밀단', theme: 'precision', themeName: '정밀', tagline: '기계처럼 정확한 토스, 흔들리지 않는 서브.',
    rating: 1110, grade: 'S', level: 24, tactic: 'balanced',
    members: { S: ['정밀 세터', 'calm_hand'], L: ['기어 리베로', 'safehands'], WS: ['서보 스파이커', 'server'] } },
  { id: 'phantom', name: '팬텀 서클', theme: 'phantom', themeName: '팬텀', tagline: 'S급 선수들이 변칙 전술로 흔들어요.',
    rating: 1150, grade: 'S', level: 25, tactic: 'trick',
    members: { S: ['환영 세터', 'playmaker'], L: ['그림자 리베로', 'digger'], WS: ['유령 스파이커', 'blaster'] } },
  { id: 'citadel', name: '철옹성 기사단', theme: 'fortress', themeName: '요새', tagline: '뚫을 수 없는 절대 방어. 요새는 무너지지 않아요.',
    rating: 1170, grade: 'S', level: 23, tactic: 'defense',
    members: { S: ['성벽 세터', 'wall'], L: ['불괴의 수문장', 'absolute_guard'], WS: ['기사 스파이커', 'clutch'] } },
  { id: 'tempest', name: '폭풍의 군주', theme: 'storm', themeName: '폭풍', tagline: '폭풍 한가운데서 혜성이 떨어져요.',
    rating: 1190, grade: 'S', level: 30, tactic: 'attack',
    members: { S: ['뇌우 세터', 'quick_combo'], L: ['태풍의 눈', 'absolute_guard'], WS: ['혜성 스파이커', 'comet_spike'] } },
  { id: 'olympus', name: '올림푸스 레전드', theme: 'olympus', themeName: '신화', tagline: 'S급 완성형에 4단계 특성까지. 사다리의 끝이에요.',
    rating: 1250, grade: 'S', level: 30, tactic: 'attack',
    members: { S: ['신탁의 세터', 'zero_tempo'], L: ['불멸의 수문장', 'absolute_guard'], WS: ['천둥의 스파이커', 'sky_spike'] } },
];

const TEAMS = DEFS.map((d) => Object.assign(practice.build(Object.assign({ desc: d.tagline }, d), RBOT_PREFIX), {
  rating: d.rating, theme: d.theme, themeName: d.themeName, tagline: d.tagline,
})).sort((a, b) => a.rating - b.rating);
const byId = new Map(TEAMS.map((t) => [t.id, t]));

const getBot = (id) => byId.get(id) || null;
const botOf = (id) => (isRankedBotId(id) ? getBot(id.slice(RBOT_PREFIX.length)) : null); // 'rbot:<id>' → 팀
const ratingOf = (id) => { const t = botOf(id); return t ? t.rating : null; };

// 목록 화면용 요약(티어 이름은 서버가 붙여요)
function list() {
  return TEAMS.map((t) => ({
    id: t.id, name: t.name, theme: t.theme, themeName: t.themeName, tagline: t.tagline,
    rating: t.rating, grade: t.grade, level: t.level, desc: t.desc, tactic: t.tactic, ovr: t.ovr,
    members: Object.fromEntries(athletes.POSITIONS.map((pos) => [pos, { name: t.info[pos].name, trait: t.info[pos].trait }])),
  }));
}

module.exports = { RBOT_PREFIX, isRankedBotId, DEFS, TEAMS, getBot, botOf, ratingOf, list };
