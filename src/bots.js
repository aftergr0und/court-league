'use strict';

// 랭크 가상 상대: 혼자서도 ELO를 올릴 수 있게 하는 고정 점수의 가상 팀 사다리(테마 팀 여러 개).
// 가상 팀의 점수는 절대 변하지 않고, 순위·프로필·챔피언·상대 전적에도 나오지 않아요.
// 내 ELO는 "가상 팀의 고정 점수를 상대 점수로" 해서 보통 경기와 똑같이 오르내려요.
// (세부 티어가 4단계 이상 벌어지면 league.js/server.js의 TIER_GAP 규칙으로 점수·재화가 줄어요.)
// 팀 구성은 연습 상대(practice.js)와 같은 방식으로 만들고, 등급·레벨·특성 단계가 점수에 맞춰 올라가요.
// 팀마다 테마(theme)가 있어요: 사냥꾼·폭풍·요새·환영·정밀·화염·해일·그림자 … 대표 특성이 팀의 색깔이에요.
// 점수는 scripts 시뮬레이션(경기 수백~수천 판)으로 이웃 팀과의 승률을 맞춰 정했어요(밸런스 v24 기준).

const practice = require('./practice');
const athletes = require('./athletes');

const RBOT_PREFIX = 'rbot:';
const isRankedBotId = (id) => typeof id === 'string' && id.startsWith(RBOT_PREFIX);

// 팀 정의(점수 오름차순). members: 포지션별 [이름, 특성키]
const DEFS = [
  // ── 브론즈 ──
  { id: 'pebble', name: '조약돌 동호회', theme: 'basics', themeName: '기본기', tagline: '공 만지는 법부터 배우는 동네 동호회예요. 특성 없이 기본기로 승부해요.',
    rating: 360, grade: 'C', level: 2, tactic: 'balanced',
    members: { S: ['조약돌 토스', null], L: ['모래알 리시브', null], WS: ['자갈 스윙', null] } },
  { id: 'squirrel', name: '다람쥐 발재간단', theme: 'dash', themeName: '발놀림', tagline: '작은 몸으로 코트를 누벼요. 발만 빠르면 반은 이긴 거예요.',
    rating: 395, grade: 'C', level: 2, tactic: 'balanced',
    members: { S: ['도토리 세터', null], L: ['쪼르르 리베로', 's1_dash'], WS: ['폴짝 윙', 's1_dash'] } },
  { id: 'sledge', name: '모루 강타 교실', theme: 'power', themeName: '기본 강타', tagline: '일단 세게 때려요. 수비는 나중에 배울래요.',
    rating: 425, grade: 'C', level: 5, tactic: 'attack',
    members: { S: ['망치 세터', 's1_power'], L: ['모루 리베로', null], WS: ['대장간 윙', 's1_power'] } },
  { id: 'sprout', name: '새싹 클럽', theme: 'rookie', themeName: '입문', tagline: '이제 막 모인 입문 팀이에요.',
    rating: 450, grade: 'C', level: 9, tactic: 'balanced',
    members: { S: ['새싹 토스', null], L: ['새싹 리시브', null], WS: ['새싹 스윙', null] } },
  { id: 'cushion', name: '쿠션 리시브회', theme: 'receive', themeName: '리시브', tagline: '어떤 공이든 부드럽게 받아 올려요.',
    rating: 475, grade: 'C', level: 6, tactic: 'defense',
    members: { S: ['방석 세터', 's1_guard'], L: ['쿠션 리베로', 'digger'], WS: ['솜뭉치 윙', 's1_guard'] } },
  { id: 'kennel', name: '사냥개 훈련소', theme: 'hunt', themeName: '사냥꾼', tagline: '아직 어리지만, 약한 상대부터 물고 늘어져요.',
    rating: 500, grade: 'C', level: 7, tactic: 'attack',
    members: { S: ['어린 몰이꾼', 's1_dash'], L: ['풋내기 덫꾼', 's1_guard'], WS: ['새끼 사냥개', 'hunter'] } },
  { id: 'reflex', name: '반사신경 클럽', theme: 'react', themeName: '반응', tagline: '공이 뜨기 전에 먼저 움직여요.',
    rating: 525, grade: 'C', level: 9, tactic: 'balanced',
    members: { S: ['눈치 세터', 's1_dash'], L: ['번개 눈', 'quickstep'], WS: ['깜짝 윙', null] } },
  { id: 'harbor', name: '항구 배구단', theme: 'harbor', themeName: '항구', tagline: '잘 받아 내는 동네 팀이에요.',
    rating: 550, grade: 'C', level: 13, tactic: 'defense',
    members: { S: ['파도 세터', 's1_dash'], L: ['닻 리베로', 's1_guard'], WS: ['등대 스파이커', null] } },
  { id: 'chalk', name: '분필 토스 교실', theme: 'toss', themeName: '토스', tagline: '칠판에 그린 대로 정확하게 올려 줘요.',
    rating: 575, grade: 'C', level: 12, tactic: 'balanced',
    members: { S: ['분필 세터', 'precision'], L: ['지우개 리베로', 's1_guard'], WS: ['출석부 윙', 's1_power'] } },
  { id: 'tidepool', name: '갯벌 소년단', theme: 'tide', themeName: '해일', tagline: '밀물처럼 천천히, 지치지 않고 받아 내요.',
    rating: 600, grade: 'C', level: 15, tactic: 'defense',
    members: { S: ['갯바위 세터', 's1_guard'], L: ['조개 리베로', 'tide_guard'], WS: ['물보라 윙', 's1_power'] } },
  { id: 'breeze', name: '산들바람 라이더스', theme: 'storm', themeName: '폭풍', tagline: '바람처럼 빠른 속공이 장기인 신예 팀이에요.',
    rating: 620, grade: 'C', level: 11, tactic: 'attack',
    members: { S: ['미풍 세터', 'quick_combo'], L: ['돌개바람', 's1_dash'], WS: ['연 날리기', 's1_power'] } },

  // ── 실버 ──
  { id: 'meadow', name: '들판 라이더스', theme: 'field', themeName: '들판', tagline: 'C급이지만 끝까지 성장한 균형 잡힌 팀이에요.',
    rating: 650, grade: 'C', level: 19, tactic: 'balanced',
    members: { S: ['들판 토서', 's1_dash'], L: ['바람막이', 's1_guard'], WS: ['들불 윙', 's1_power'] } },
  { id: 'clutchers', name: '막판 뒤집기단', theme: 'clutch', themeName: '승부사', tagline: '점수가 모자랄수록 침착해져요. 마지막 한 점이 특기예요.',
    rating: 670, grade: 'C', level: 16, tactic: 'balanced',
    members: { S: ['동점 세터', 's1_dash'], L: ['마지막 리베로', 'clutch'], WS: ['역전 윙', 'clutch'] } },
  { id: 'bulwark', name: '돌담 수비대', theme: 'fortress', themeName: '요새', tagline: '돌담처럼 쌓은 블로킹으로 길을 막아요.',
    rating: 690, grade: 'C', level: 22, tactic: 'defense',
    members: { S: ['돌담 세터', 'wall'], L: ['성문지기', 's1_guard'], WS: ['망루 윙', 's1_guard'] } },
  { id: 'ember', name: '불씨 클럽', theme: 'flame', themeName: '화염', tagline: '작은 불씨가 큰 불이 돼요. 스파이크가 뜨거워요.',
    rating: 710, grade: 'C', level: 21, tactic: 'attack',
    members: { S: ['불씨 세터', 's1_power'], L: ['재투성이', 's1_dash'], WS: ['불꽃 윙', 'flame_core'] } },
  { id: 'circus', name: '마술 서커스단', theme: 'trick', themeName: '환영', tagline: '세터 페인트와 변칙 토스로 눈을 속여요.',
    rating: 730, grade: 'B', level: 13, tactic: 'trick',
    members: { S: ['마술사 토서', 'mind_game'], L: ['곡예 리베로', 's1_agile'], WS: ['저글링 윙', 's1_dash'] } },
  { id: 'ironwood', name: '아이언우드', theme: 'ironwood', themeName: '강타', tagline: 'B급으로 막 올라선, 공격이 거친 팀이에요.',
    rating: 750, grade: 'B', level: 16, tactic: 'attack',
    members: { S: ['참나무 세터', 's1_dash'], L: ['버팀목', 's1_guard'], WS: ['도끼날 윙', 's2_slugger'] } },
  { id: 'gearworks', name: '톱니 공방', theme: 'precision', themeName: '정밀', tagline: '오차 없는 토스. 톱니처럼 맞물려 돌아가요.',
    rating: 780, grade: 'B', level: 18, tactic: 'balanced',
    members: { S: ['톱니 세터', 'calm_hand'], L: ['나사 리베로', 's1_guard'], WS: ['태엽 스파이커', 's1_power'] } },
  { id: 'phoenix', name: '불사조 체력단', theme: 'vital', themeName: '체력', tagline: '아무리 뛰어도 지치지 않아요. 긴 랠리는 우리 몫이에요.',
    rating: 800, grade: 'B', level: 19, tactic: 'defense',
    members: { S: ['불씨 토서', 's2_core'], L: ['불사조 리베로', 'iron'], WS: ['잿더미 윙', 's2_allround'] } },

  // ── 골드 ──
  { id: 'wolfpack', name: '늑대 사냥단', theme: 'hunt', themeName: '사냥꾼', tagline: '지친 상대를 끝까지 쫓아가 사냥해요.',
    rating: 820, grade: 'B', level: 21, tactic: 'attack',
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
  { id: 'sandstone', name: '사암 리시브단', theme: 'receive', themeName: '리시브', tagline: '받는 순간 올려 주는 A급 리시브 팀이에요.',
    rating: 975, grade: 'A', level: 23, tactic: 'defense',
    members: { S: ['사암 세터', 's2_tempo'], L: ['모래시계 리베로', 'digger'], WS: ['절벽 윙', 's2_allround'] } },
  { id: 'crimson', name: '붉은 사냥꾼단', theme: 'hunt', themeName: '사냥꾼', tagline: '체력이 약한 상대를 낙인찍고, 쿨타임도 없이 사냥해요.',
    rating: 1000, grade: 'A', level: 22, tactic: 'attack', // (12/14 메타 패치: 헌터 토스·헌터 EX 상향으로 25 → 22)
    members: { S: ['몰이 대장', 'hunt_set'], L: ['사냥터지기', 'poacher'], WS: ['붉은 헌터', 'hunt_exec'] } },
  { id: 'ace', name: '에이스 서브 클럽', theme: 'serve', themeName: '서브', tagline: '서브 하나로 랠리를 끝내요. 점프 서브가 무기예요.',
    rating: 1015, grade: 'A', level: 28, tactic: 'attack',
    members: { S: ['서브 코치', 's2_tempo'], L: ['받침대 리베로', 'safehands'], WS: ['에이스 윙', 'jump_serve_ace'] } },
  { id: 'forge', name: '화염 대장간', theme: 'flame', themeName: '화염', tagline: '캐논처럼 터지는 스파이크는 막아도 뜨거워요.',
    rating: 1030, grade: 'A', level: 28, tactic: 'attack',
    members: { S: ['풀무 세터', 's2_tempo'], L: ['잿불 리베로', 'last_stand'], WS: ['용광로 윙', 'flame_core'] } },
  { id: 'aurora', name: '오로라 스타즈', theme: 'aurora', themeName: '극광', tagline: 'A급 완성형. 정밀 토스와 캐논 EX로 무장했어요.',
    rating: 1050, grade: 'A', level: 28, tactic: 'attack', // 캐논 EX 너프 뒤 사다리 순서를 지키려고 올려요: (12/16) 26 → 27, (12/18, 3발 → 2발) 27 → 28
    members: { S: ['극광 세터', 'precision'], L: ['북극성 리베로', 'safehands'], WS: ['오로라 캐논', 'cannon'] } },
  { id: 'gale', name: '질풍 스톰라이더', theme: 'storm', themeName: '폭풍', tagline: '속공, 속공, 또 속공. 블로커가 따라오지 못해요.',
    rating: 1080, grade: 'A', level: 26, tactic: 'attack',
    members: { S: ['번개 세터', 'quick_combo'], L: ['돌풍 리베로', 'quickstep'], WS: ['질풍 윙', 'storm_runner'] } },
  { id: 'maestro', name: '마에스트로 오케스트라', theme: 'toss', themeName: '토스', tagline: '지휘자의 손끝에서 모든 공격이 시작돼요.',
    rating: 1095, grade: 'S', level: 24, tactic: 'balanced',
    members: { S: ['지휘자 세터', 'aurora_set'], L: ['바이올린 리베로', 's2_core'], WS: ['팀파니 스파이커', 's2_slugger'] } },

  // ── 다이아 ──
  { id: 'mechanica', name: '메카니카 정밀단', theme: 'precision', themeName: '정밀', tagline: '기계처럼 정확한 토스, 흔들리지 않는 서브.',
    rating: 1110, grade: 'S', level: 25, tactic: 'balanced',
    members: { S: ['정밀 세터', 'calm_hand'], L: ['기어 리베로', 'safehands'], WS: ['서보 스파이커', 'server'] } },
  { id: 'comet', name: '혜성 유성우단', theme: 'spike', themeName: '직격', tagline: '하늘에서 떨어지는 스파이크. 맞으면 끝이에요.',
    rating: 1130, grade: 'S', level: 24, tactic: 'attack',
    members: { S: ['별빛 세터', 'precision'], L: ['유성 리베로', 's2_acrobat'], WS: ['유성우 스파이커', 'comet_spike'] } },
  { id: 'phantom', name: '팬텀 서클', theme: 'phantom', themeName: '팬텀', tagline: 'S급 선수들이 변칙 전술로 흔들어요.',
    rating: 1150, grade: 'S', level: 26, tactic: 'trick', // (12/14 능력치·블로킹 개편: 25 → 26)
    members: { S: ['환영 세터', 'playmaker'], L: ['그림자 리베로', 'digger'], WS: ['유령 스파이커', 'blaster'] } },
  { id: 'citadel', name: '철옹성 기사단', theme: 'fortress', themeName: '요새', tagline: '뚫을 수 없는 절대 방어. 요새는 무너지지 않아요.',
    rating: 1170, grade: 'S', level: 21, tactic: 'defense',
    members: { S: ['성벽 세터', 'wall'], L: ['불괴의 수문장', 'absolute_guard'], WS: ['기사 스파이커', 'clutch'] } },
  { id: 'tempest', name: '폭풍의 군주', theme: 'storm', themeName: '폭풍', tagline: '폭풍 한가운데서 혜성이 떨어져요.',
    rating: 1190, grade: 'S', level: 30, tactic: 'attack',
    members: { S: ['뇌우 세터', 'quick_combo'], L: ['태풍의 눈', 'absolute_guard'], WS: ['혜성 스파이커', 'comet_spike'] } },
  { id: 'olympus', name: '올림푸스 레전드', theme: 'olympus', themeName: '신화', tagline: 'S급 완성형에 4단계 특성까지 갖춘 신화급 팀이에요.',
    rating: 1225, grade: 'S', level: 30, tactic: 'attack',
    members: { S: ['신탁의 세터', 'zero_tempo'], L: ['불멸의 수문장', 'absolute_guard'], WS: ['천둥의 스파이커', 'sky_spike'] } },
  { id: 'maelstrom', name: '마엘스트롬 해일단', theme: 'tide', themeName: '해일', tagline: '깊은 곳에서 올라오는 해일은 막을 수 없어요.',
    rating: 1260, grade: 'S', level: 30, tactic: 'defense',
    members: { S: ['심연 세터', 'aurora_set'], L: ['해구 수문장', 'tidal_dig'], WS: ['쓰나미 스파이커', 'comet_spike'] } },
  { id: 'ironclad', name: '아이언클래드 철벽대', theme: 'bastion', themeName: '철옹', tagline: '절대 방어에 캐논 한 방. 막고, 막고, 한 번에 끝내요.',
    rating: 1300, grade: 'S', level: 30, tactic: 'defense',
    members: { S: ['방벽 세터', 'wall'], L: ['불침 수문장', 'absolute_guard'], WS: ['대포 스파이커', 'cannon'] } },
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
