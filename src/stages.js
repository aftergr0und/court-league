'use strict';

// 스테이지(12/12 Song 요청): PvP와 따로, 고정된 가상 팀을 차근차근 이기며 나아가는 모드.
// - 브론즈~골드: 한 팀을 이기면 여러 팀이 열려요(갈래 길). 장(챕터) 끝의 보스는 정해진 팀들을 이겨야 열려요.
// - 플래티넘~다이아: 개성 있는 팀과 한 팀씩 차례로 붙어요(일렬).
// - 마스터~정복자: 관문 팀을 넘으면 기존 팀보다 강한 도전 팀들이 한꺼번에 열리고, 모두 이기면 보스가 열려요.
// 스테이지 경기는 ELO·순위에 영향이 없고, 한 번에 하나만 진행할 수 있어요. 그래서 첫 클리어 보상이 매우 커요.
// 팀은 랭크 가상 상대(bots.js)를 그대로 쓰고, 스테이지 전용 팀(NEW_DEFS)을 더했어요.
// 진행 상황은 따로 저장하지 않고 끝난 스테이지 경기(m.stage, 내가 이긴 경기)로 매번 계산해요.

const practice = require('./practice');
const bots = require('./bots');
const athletes = require('./athletes');

const STAGE_PREFIX = 'stg:';
const isStageBotId = (id) => typeof id === 'string' && id.startsWith(STAGE_PREFIX);

// 장(챕터). points: 이 장의 일반 스테이지는 몇 점 내기인지(12/12 Song 요청 '낮은 티어는 5점 내기', 보스는 기본 10점 그대로). 없으면 기본 규칙.
// reward: 첫 클리어 기본 보상(장 안에서 뒤로 갈수록 최대 +60%, 보스는 ×1.5).
const COSMIC_UNTIL = Date.UTC(2026, 11, 18, 16, 0, 0); // 12/19(토) 01:00 KST 코스믹 리그·우주 정거장 종료 (12/17 Song 요청)
const DEEPSEA_FROM = COSMIC_UNTIL + 2 * 3600000; // 12/19(토) 03:00 KST 심해 리그·매점 오픈
const DEEPSEA_UNTIL = DEEPSEA_FROM + 3.5 * 86400000; // 3일 12시간 뒤 12/22(화) 15:00 KST 종료
const DOKKAEBI_UNTIL = Date.UTC(2026, 11, 15, 12, 45, 0); // 도깨비 리그 끝: 12/15 21:45 (한국 시간). (12/15) 도깨비 리그는 없앴지만 코스믹 리그 일정이 이 시각에 묶여 있어서 그대로 둬요.
const CHAPTERS = [
  { id: 'bronze', name: '브론즈', tier: 'bronze', mode: 'branch', points: 5, desc: '한 팀을 이기면 여러 팀이 열려요. 마음에 드는 길로 가세요.', reward: { currency: 500, effort: 40 } },
  { id: 'silver', name: '실버', tier: 'silver', mode: 'branch', points: 5, desc: '갈래 길이 넓어져요. 보스를 열려면 두 팀을 이겨야 해요.', reward: { currency: 1000, effort: 60 } },
  { id: 'gold', name: '골드', tier: 'gold', mode: 'branch', points: 5, desc: '골드 마지막 갈림길. 개성이 뚜렷한 팀들이 기다려요.', reward: { currency: 1600, effort: 80 } },
  { id: 'platinum', name: '플래티넘', tier: 'platinum', mode: 'linear', desc: '이제부터는 한 팀씩. 팀마다 무기가 달라요.', reward: { currency: 2600, effort: 110 } },
  { id: 'diamond', name: '다이아', tier: 'diamond', mode: 'linear', desc: 'S급 선수와 4단계 특성을 가진 팀들과 차례로 붙어요.', reward: { currency: 4000, effort: 150 } },
  { id: 'master', name: '마스터', tier: 'master', mode: 'challenge', desc: '랭크 상대보다 강한 팀들. 관문을 넘으면 도전 팀이 모두 열려요.', reward: { currency: 6500, effort: 200 } },
  // (v26 12/13 Song 요청) 정복자는 매일 오전 5시(한국 시간)에 초기화되고, 그때마다 팀 라인업이 바뀌어요(CONQ_POOL 로테이션).
  { id: 'conqueror', name: '정복자', tier: 'conqueror', mode: 'challenge', daily: true, desc: '가장 강한 팀들. 매일 오전 5시에 초기화되고 새 팀들이 나와요. 모두 이기면 오늘의 왕좌가 열려요.', reward: { currency: 10000, effort: 300 } },
  // (v25 12/13 Song 요청) 스페셜 스테이지: 도깨비 리그. 골드 보스를 깨면 열리고, 골드 난이도에서 정복자 난이도까지 10단계를 한 팀씩 올라가요.
  // 마지막 10단계 보스에 S+ 선수 '도깨비'가 나오고, 처음 이기면 그 '도깨비'를 보상으로 받아요(rewardAthlete).
  // (12/15 Song 요청) 도깨비 리그 종료: retired 장은 화면·새 도전·잠금 해제 목록에서 빠져요. 예전 경기 기록·리플레이·보상 선수는 그대로라서 팀 정의는 남겨 둬요.
  { id: 'dokkaebi', name: '도깨비 리그', tier: 'dokkaebi', mode: 'linear', special: true, retired: true,
    // 운영 기간(12/13 안내: '오늘 새벽부터 일주일 간'). until이 지나면 새 경기를 시작할 수 없어요(진행 중 경기는 끝까지). 늘리려면 DOKKAEBI_UNTIL만 바꾸면 돼요(코스믹 리그도 따라 움직여요).
    from: Date.UTC(2026, 11, 12, 17, 0, 0), until: DOKKAEBI_UNTIL, // (12/13 Song: 바로 시작, 남은 기간 2일 12시간으로 단축) 12/13 02:00 ~ 12/15 21:45 (한국 시간)
    desc: '달 없는 밤에만 열리는 도깨비들의 리그. 10단계를 모두 이기면 S+ 선수 \'도깨비\'가 내 팀에 와요.', reward: { currency: 4000, effort: 150 } },
  // (v27 12/14 Song 요청) 스페셜 스테이지: 코스믹 리그. 플래티넘 보스(마에스트로)를 깨면 열리고, 다이아 난이도에서 시작해 9단계 중간 보스 '혜성EX'(정복자급),
  // 10단계 '코스모스'(가장 강한 팀)까지 한 팀씩 올라가요. 모든 경기에 우주 기믹(태양풍·감마선 폭발·블랙홀·유성우)이 일어나요(gimmicks).
  // 운영 기간: 도깨비 리그가 끝나고 2시간 뒤에 열려요(DOKKAEBI_UNTIL + 2시간). 기간은 7일.
  { id: 'cosmic', name: '코스믹 리그', tier: 'cosmic', mode: 'linear', special: true, gimmicks: 'cosmic',
    from: DOKKAEBI_UNTIL + 2 * 3600000, until: COSMIC_UNTIL,
    desc: '별과 별 사이에 열린 코트. 태양풍·감마선·블랙홀이 경기를 뒤흔들어요. 10단계를 모두 이기면 S+ 세터 \'코스모스\'가 내 팀에 와요.', reward: { currency: 5000, effort: 170 } },
  { id: 'deepsea', name: '심해 리그', tier: 'deepsea', mode: 'linear', special: true, theme: 'deepsea', from: DEEPSEA_FROM, until: DEEPSEA_UNTIL, desc: '햇빛이 닿지 않는 바다 밑 코트. 7~10단계에서 재료를 모아 매점에서 S+ 리베로 샤크를 조합할 수 있어요.', reward: { currency: 5000, effort: 170 } },
];

// 도깨비 리그 최종 보상 선수(S+, 5스텝 '도깨비 수호신'). 보스 팀의 윙스파이커와 같은 능력치예요.
const DOKKAEBI_REWARD = {
  legendId: 'dokkaebi', grade: 'S+', position: 'WS', name: '도깨비', level: 30, wsStyle: 'power', traitKey: 'dokkaebi',
  story: '달 없는 밤, 도깨비 리그를 끝까지 이겨 낸 감독에게만 나타나는 수호신. 공을 도깨비불로 바꾸고, 거대한 도깨비 방망이를 휘둘러요.',
  potentialStats: { defense: 168, speed: 172, attack: 200, penetration: 3 },
};

// 코스믹 리그 최종 보상 선수(S+, 5스텝 '코스믹 코트' 세터). 보스 팀의 세터와 같은 능력치예요.
const COSMOS_REWARD = {
  legendId: 'cosmos', grade: 'S+', position: 'S', name: '코스모스', level: 30, traitKey: 'cosmos',
  story: '별이 태어나고 사라지는 것을 지켜본 세터. 그가 공을 올릴 때마다 코트에 은하가 피어나고, 마지막 순간엔 새로운 우주가 태어나요.',
  potentialStats: { defense: 176, speed: 200, attack: 176, penetration: 0 },
};
// 9단계 중간 보스 '혜성EX'(상점 S급 혜성EX와 같은 능력치)
const COMET_EX_STATS = { defense: 134, speed: 164, attack: 196, penetration: 3 };
const SHARK_REWARD = { legendId: 'shark', grade: 'S+', position: 'L', name: '샤크', level: 30, traitKey: 'shark', story: '심해를 지키는 포식자. 물고기와 고래의 힘으로 코트를 장악해요.', potentialStats: { defense: 198, speed: 150, attack: 65, penetration: 0, agility: 200 } };

// 스테이지 전용 팀(랭크 상대에는 없음). boost·extras는 마스터 이상 팀을 기존 팀보다 강하게 만드는 값이에요.
const NEW_DEFS = [
  // 브론즈
  { id: 'puddle', name: '웅덩이 첨벙단', theme: 'splash', themeName: '물장구', tagline: '비 온 뒤 웅덩이에서 연습해요. 넘어져도 즐거워요.',
    grade: 'C', level: 3, tactic: 'balanced',
    members: { S: ['첨벙 세터', null], L: ['장화 리베로', 's1_agile'], WS: ['물방울 윙', null] } },
  { id: 'lunchbox', name: '도시락 배구회', theme: 'lunch', themeName: '점심시간', tagline: '점심시간마다 모여서 한 판. 손발이 꽤 잘 맞아요.',
    grade: 'C', level: 10, tactic: 'balanced',
    members: { S: ['젓가락 세터', 's1_guard'], L: ['보온병 리베로', 's1_dash'], WS: ['주먹밥 윙', 's1_power'] } },
  // 실버
  { id: 'lantern', name: '등불 야간조', theme: 'night', themeName: '야간 훈련', tagline: '밤늦게까지 훈련하는 끈기의 팀. 긴 랠리에 강해요.',
    grade: 'C', level: 20, tactic: 'defense',
    members: { S: ['초롱 세터', 's1_guard'], L: ['새벽 리베로', 'stamina'], WS: ['반딧불 윙', 's1_power'] } },
  // 골드
  { id: 'beehive', name: '꿀벌 군단', theme: 'swarm', themeName: '벌떼', tagline: '쉴 새 없이 몰려드는 벌떼 수비. 빈틈이 없어요.',
    grade: 'B', level: 22, tactic: 'balanced',
    members: { S: ['여왕벌 세터', 's2_tempo'], L: ['일벌 리베로', 'safehands'], WS: ['침 스파이커', 's2_runner'] } },
  { id: 'jester', name: '광대 극단', theme: 'trick', themeName: '환영', tagline: '웃는 얼굴로 속여요. 페인트와 속공이 번갈아 나와요.',
    grade: 'B', level: 18, tactic: 'trick',
    members: { S: ['광대 세터', 'mind_game'], L: ['외발자전거', 's2_acrobat'], WS: ['저글러 윙', 'storm_runner'] } },
  { id: 'glacier', name: '빙하 수비대', theme: 'ice', themeName: '빙하', tagline: '얼음벽처럼 차갑고 단단해요. 파도처럼 버텨요.',
    grade: 'A', level: 18, tactic: 'defense',
    members: { S: ['빙벽 세터', 's2_core'], L: ['만년설 리베로', 'tide_guard'], WS: ['고드름 윙', 's2_slugger'] } },
  // 다이아
  { id: 'eclipse', name: '일식 사냥단', theme: 'hunt', themeName: '사냥꾼', tagline: '해가 가려지면 사냥이 시작돼요. 세 명 모두 헌터예요.',
    grade: 'S', level: 28, tactic: 'attack',
    members: { S: ['월식 몰이꾼', 'hunt_set'], L: ['그늘 덫꾼', 'poacher'], WS: ['일식 헌터', 'hunt_exec'] } },
  // 마스터 (기존 최강 팀보다 능력치 +8, 관통 최대, 추가 패시브)
  { id: 'valkyrie', name: '발키리 전사단', theme: 'sky', themeName: '천공', tagline: '하늘에서 내려온 전사들. 스카이 스파이크가 쉬지 않고 떨어져요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 8,
    members: { S: ['전령 세터', 'aurora_set'], L: ['방패 처녀', 'iron_wall_dig'], WS: ['창공의 창', 'sky_spike'] },
    extras: { S: 'precision', L: 'safehands', WS: 'blaster' } },
  { id: 'leviathan', name: '리바이어던', theme: 'tide', themeName: '해일', tagline: '심해의 괴수. 받고 또 받다가 혜성 같은 한 방을 꽂아요.',
    grade: 'S', level: 30, tactic: 'defense', boost: 8,
    members: { S: ['해류 세터', 'zero_tempo'], L: ['심해 수문장', 'tidal_dig'], WS: ['비늘 스파이커', 'comet_spike'] },
    extras: { S: 'calm_hand', L: 'stamina', WS: 'blaster' } },
  { id: 'thunderforge', name: '뇌신의 대장간', theme: 'flame', themeName: '화염', tagline: '벼락으로 달군 캐논. 지친 상대를 골라 부숴요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 8,
    members: { S: ['벼락 몰이꾼', 'hunt_set'], L: ['모루 수호자', 'last_stand'], WS: ['뇌신의 망치', 'cannon'] },
    extras: { S: 'playmaker', L: 'digger', WS: 'blaster' } },
  { id: 'labyrinth', name: '미궁 마술단', theme: 'trick', themeName: '환영', tagline: '들어오면 길을 잃어요. 제로 템포와 그림자 걸음의 미로.',
    grade: 'S', level: 30, tactic: 'trick', boost: 8,
    members: { S: ['미궁의 주인', 'zero_tempo'], L: ['그림자 안내자', 'shadow_step'], WS: ['미노타우로스', 'hunt_exec'] },
    extras: { S: 'trickster', L: 'quickstep', WS: 'clutch' } },
  { id: 'colossus', name: '거신 수비대', theme: 'bastion', themeName: '철옹', tagline: '마스터의 보스. 산처럼 서서 막고, 대포처럼 되받아쳐요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 4,
    members: { S: ['거신의 손', 'wall'], L: ['거신의 발', 'absolute_guard'], WS: ['거신의 주먹', 'cannon'] },
    extras: { S: 'calm_hand', L: 'safehands', WS: 'blaster' } },
  // 정복자 (능력치 +16 이상)
  { id: 'dragonlord', name: '용왕 근위대', theme: 'dragon', themeName: '용', tagline: '정복자의 관문. 용의 숨결 같은 혜성 스파이크를 막아 보세요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 32,
    members: { S: ['용의 눈', 'aurora_set'], L: ['용린 수문장', 'absolute_guard'], WS: ['용의 숨결', 'comet_spike'] },
    extras: { S: 'playmaker', L: 'anchor', WS: 'clutch' } },
  { id: 'celestial', name: '천상 합창단', theme: 'heaven', themeName: '천상', tagline: '완벽한 화음. 토스·디그·스파이크가 한 박자도 어긋나지 않아요.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 40,
    members: { S: ['지휘 천사', 'aurora_set'], L: ['수호 천사', 'iron_wall_dig'], WS: ['심판 천사', 'sky_spike'] },
    extras: { S: 'calm_hand', L: 'safehands', WS: 'clutch' } },
  { id: 'abyss', name: '심연의 군주', theme: 'abyss', themeName: '심연', tagline: '끝없이 받아 내는 심연. 버티다 보면 캐논이 날아와요.',
    grade: 'S', level: 30, tactic: 'defense', boost: 40,
    members: { S: ['심연의 손', 'zero_tempo'], L: ['심연의 벽', 'tidal_dig'], WS: ['심연의 포', 'cannon'] },
    extras: { S: 'playmaker', L: 'digger', WS: 'clutch' } },
  { id: 'nemesis', name: '네메시스', theme: 'hunt', themeName: '사냥꾼', tagline: '복수의 여신. 가장 약한 한 명을 끝까지 노려요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 44,
    members: { S: ['응징의 토스', 'hunt_set'], L: ['추적의 덫', 'poacher'], WS: ['복수의 화살', 'hunt_exec'] },
    extras: { S: 'playmaker', L: 'quickstep', WS: 'clutch' } },
  { id: 'ragnarok', name: '라그나로크', theme: 'chaos', themeName: '종말', tagline: '모든 것이 무너지는 날. 속임수와 혜성이 함께 와요.',
    grade: 'S', level: 30, tactic: 'trick', boost: 44,
    members: { S: ['황혼의 세터', 'zero_tempo'], L: ['최후의 방패', 'last_stand'], WS: ['종말의 혜성', 'comet_spike'] },
    extras: { S: 'trickster', L: 'anchor', WS: 'clutch' } },
  // 도깨비 리그(v25): 도깨비 테마 특성(dok_*)으로 짠 10팀. 1단계 골드 → 3~4 플래티넘 → 5~6 다이아 → 7 마스터 → 8~9 정복자 → 10 보스
  { id: 'dk_market', name: '도깨비 장터', theme: 'dokkaebi', themeName: '도깨비', tagline: '달 없는 밤에만 열리는 장터의 패거리. 장난이 심하니 페인트를 조심하세요.',
    grade: 'B', level: 26, tactic: 'trick',
    members: { S: ['장터 호객꾼', 'dok_prank'], L: ['씨름꾼 돌쇠', 'dok_ssireum'], WS: ['엿장수 도깨비', 's2_slugger'] } },
  { id: 'dk_buckwheat', name: '메밀밭 도깨비', theme: 'dokkaebi', themeName: '도깨비', tagline: '메밀묵을 배불리 먹고 지치지 않아요. 홀림불에 홀리지 마세요.',
    grade: 'A', level: 22, tactic: 'defense',
    members: { S: ['메밀꽃 세터', 's2_tempo'], L: ['묵 한 사발', 'dok_muk'], WS: ['홀림불 윙', 'dok_lure'] } },
  { id: 'dk_onefoot', name: '외다리 도깨비단', theme: 'dokkaebi', themeName: '도깨비', tagline: '한 다리로 뛰어올라 내리찍는 무거운 강타가 주무기예요.',
    grade: 'A', level: 28, tactic: 'attack',
    members: { S: ['외눈 세터', 'precision'], L: ['돌다리 리베로', 'dok_ssireum'], WS: ['외다리 장사', 'dok_onefoot'] } },
  { id: 'dk_ssireum', name: '씨름판 도깨비', theme: 'dokkaebi', themeName: '도깨비', tagline: '밤새 씨름으로 단련한 몸. 감투를 쓰면 공이 어디로 가는지 다 보여요.',
    grade: 'A', level: 27, tactic: 'defense',
    members: { S: ['샅바 세터', 'dok_prank'], L: ['감투 장사', 'dok_gamtu'], WS: ['천하장사 윙', 'cannon'] } },
  { id: 'dk_gamtu', name: '감투 도깨비단', theme: 'dokkaebi', themeName: '도깨비', tagline: '"금 나와라 뚝딱!" 사라졌다 나타나는 감투와 번개 같은 속공.',
    grade: 'S', level: 24, tactic: 'trick',
    members: { S: ['뚝딱 세터', 'dok_ttukttak'], L: ['그림자 감투', 'dok_gamtu'], WS: ['홀림불 사냥꾼', 'dok_lure'] } },
  { id: 'dk_forge', name: '방망이 대장간', theme: 'dokkaebi', themeName: '도깨비', tagline: '도깨비 방망이를 두드려 만드는 대장간. 망치 소리처럼 강타가 쏟아져요.',
    grade: 'S', level: 27, tactic: 'attack',
    members: { S: ['풀무 세터', 'dok_ttukttak'], L: ['모루 도깨비', 'dok_muk'], WS: ['쇠망치 외다리', 'dok_onefoot'] } },
  { id: 'dk_moonlight', name: '달빛 놀이패', theme: 'dokkaebi', themeName: '도깨비', tagline: '달빛 아래 북과 꽹과리. 신명 나면 아무도 못 막는 도깨비 놀이패예요.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 4,
    members: { S: ['상쇠 도깨비', 'dok_ttukttak'], L: ['북잡이 감투', 'dok_gamtu'], WS: ['장구 외다리', 'dok_onefoot'] },
    extras: { S: 'dok_prank', L: 'dok_muk', WS: 'blaster' } },
  { id: 'dk_eoduk', name: '어둑서니', theme: 'dokkaebi', themeName: '도깨비', tagline: '올려다볼수록 커지는 어둠 도깨비. 끝없이 받아 내고 커다랗게 덮쳐 와요.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 6,
    members: { S: ['어둠의 손', 'dok_ttukttak'], L: ['커지는 그림자', 'dok_gamtu'], WS: ['덮치는 어둠', 'dok_onefoot'] },
    extras: { S: 'dok_prank', WS: 'blaster' } },
  { id: 'dk_royal', name: '도깨비 대왕 근위대', theme: 'dokkaebi', themeName: '도깨비', tagline: '도깨비 대왕을 지키는 마지막 관문. 이 문을 넘으면 그가 기다려요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 30,
    members: { S: ['근위대장 뚝딱', 'dok_ttukttak'], L: ['금빛 감투', 'dok_gamtu'], WS: ['검은 외다리', 'dok_onefoot'] },
    extras: { S: 'dok_prank', L: 'dok_ssireum', WS: 'clutch' } },
  { id: 'dk_boss', name: '도깨비', theme: 'dokkaebi', themeName: '도깨비', tagline: '도깨비 리그의 주인. 도깨비불과 도깨비 방망이를 다루는 S+ 수호신이 직접 나와요.',
    grade: 'S', level: 30, tactic: 'defense', boost: 6, overcap: 100, // (12/13 Song, 잠수함: 더 어렵게·상한 돌파 허용) 능력치 +100(엔진 최대 300), 수비형 전술, 보스 전용 추가 특성
    memberGrades: { WS: 'S+' }, memberStats: { WS: DOKKAEBI_REWARD.potentialStats },
    members: { S: ['도깨비 대왕', 'dok_ttukttak'], L: ['감투 쓴 수문장', 'dok_gamtu'], WS: ['도깨비', 'dokkaebi'] },
    extras: { S: 'dok_king_hand', L: 'dok_king_hat', WS: 'dok_king_club' } }, // 이전 설정(calm_hand·dok_muk·clutch, 상한 안)은 현재 S급 최선 조합에 약 50%까지 졌어요
  // 코스믹 리그(v27): 우주 테마 팀 10개. 모든 경기에 우주 기믹. 1~3 다이아 → 4~6 다이아 상위·마스터 → 7~8 마스터 → 9 혜성EX(정복자급) → 10 코스모스
  { id: 'cs_orbit', name: '궤도 관제단', theme: 'cosmic', themeName: '우주', tagline: '지구 궤도를 도는 관제 위성. 펄서처럼 정확한 박자로 토스가 올라와요.',
    grade: 'S', level: 26, tactic: 'balanced',
    members: { S: ['관제 위성', 'cos_pulsar'], L: ['방열판 리베로', 'cos_nebula'], WS: ['궤도 포격수', 's2_slugger'] } },
  { id: 'cs_voyager', name: '보이저 탐사대', theme: 'cosmic', themeName: '우주', tagline: '태양풍도 블랙홀도 익숙한 탐사대. 우주 기믹이 일어나면 오히려 강해져요.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 4,
    members: { S: ['탐사선 1호', 'cos_voyager'], L: ['탐사선 2호', 'cos_voyager'], WS: ['골든 레코드', 'comet_spike'] },
    extras: { WS: 'cos_voyager' } },
  { id: 'cs_flare', name: '태양 플레어단', theme: 'cosmic', themeName: '우주', tagline: '태양 표면에서 솟구치는 불꽃. 스파이크 한 방 한 방이 뜨거워요.',
    grade: 'S', level: 30, tactic: 'attack',
    members: { S: ['홍염 세터', 'aurora_set'], L: ['흑점 리베로', 'safehands'], WS: ['플레어 스파이커', 'cos_flare'] },
    extras: { WS: 'blaster' } },
  { id: 'cs_nebula', name: '성운 요람', theme: 'cosmic', themeName: '우주', tagline: '별이 태어나는 가스 구름. 성운 장막과 사건의 지평선이 공을 삼켜요.',
    grade: 'S', level: 30, tactic: 'defense', boost: 4,
    members: { S: ['원시별 세터', 'cos_pulsar'], L: ['지평선의 문지기', 'event_horizon'], WS: ['성간풍 윙', 'cos_flare'] },
    extras: { L: 'cos_nebula' } },
  { id: 'cs_pulsar', name: '펄서 등대', theme: 'cosmic', themeName: '우주', tagline: '우주의 등대. 휘어진 토스가 블로커를 비껴가 빈자리에 꽂혀요.',
    grade: 'S', level: 30, tactic: 'trick', boost: 6,
    members: { S: ['등대지기', 'gravity_set'], L: ['자기장 리베로', 'cos_nebula'], WS: ['전파 스파이커', 'cos_flare'] },
    extras: { S: 'cos_pulsar', WS: 'clutch' } },
  { id: 'cs_ring', name: '토성 고리 수비대', theme: 'cosmic', themeName: '우주', tagline: '얼음 조각이 도는 거대한 고리. 겹겹이 받아 내다 혜성처럼 반격해요.',
    grade: 'S', level: 30, tactic: 'defense', boost: 4,
    members: { S: ['고리의 수호자', 'wall'], L: ['카시니 간극', 'event_horizon'], WS: ['타이탄', 'comet_spike'] },
    extras: { S: 'cos_pulsar', WS: 'cos_flare' } },
  { id: 'cs_supernova', name: '초신성 폭격대', theme: 'cosmic', themeName: '우주', tagline: '별의 마지막 폭발. 중력으로 휘어진 토스에 초신성 같은 강타가 실려요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 12,
    members: { S: ['중력 조타수', 'gravity_set'], L: ['잔해 구름', 'iron_wall_dig'], WS: ['초신성', 'cannon'] },
    extras: { S: 'cos_pulsar', L: 'cos_nebula', WS: 'cos_flare' } },
  { id: 'cs_galaxy', name: '은하 함대', theme: 'cosmic', themeName: '우주', tagline: '은하를 가로지르는 함대. 기믹이 터지면 일제 사격이 시작돼요.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 12,
    members: { S: ['기함 세터', 'aurora_set'], L: ['방어 위성', 'event_horizon'], WS: ['주포', 'comet_spike'] },
    extras: { S: 'cos_voyager', L: 'cos_nebula', WS: 'clutch' } },
  { id: 'cs_comet', name: '혜성EX', theme: 'cosmic', themeName: '우주', tagline: '코스믹 리그의 중간 보스. 네 번째 스파이크마다 은빛 혜성이 블로킹을 뚫고 떨어져요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 40,
    memberStats: { WS: COMET_EX_STATS },
    members: { S: ['꼬리별 세터', 'gravity_set'], L: ['오르트 구름', 'event_horizon'], WS: ['혜성EX', 'comet_ex'] },
    extras: { S: 'cos_pulsar', L: 'cos_nebula', WS: 'cos_flare' } },
  { id: 'cs_boss', name: '코스모스', theme: 'cosmic', themeName: '우주', tagline: '코스믹 리그의 주인. 코스믹 코트를 펼치는 S+ 세터 코스모스가 직접 나와요.',
    grade: 'S', level: 30, tactic: 'defense', boost: 6, overcap: 100, // 능력치는 엔진 상한(증폭 300)에 닿아 있어서 세기는 보스 전용 추가 특성·전술로 맞춰요(도깨비 보스와 같은 방식)
    memberGrades: { S: 'S+' }, memberStats: { S: COSMOS_REWARD.potentialStats },
    members: { S: ['코스모스', 'cosmos'], L: ['사건의 지평선', 'event_horizon'], WS: ['빅뱅', 'comet_spike'] },
    extras: { S: 'cos_king_core', L: 'cos_king_void', WS: 'cos_king_nova' } },
  // 심해 리그(v28): 10팀, 7~10단계에서 재료를 얻어요 (12/17 Song 요청)
  { id:'ds_surf', name:'파도타기 클럽', theme:'deepsea', themeName:'바다', tagline:'서핑 동호회의 쉬운 시작이에요.', grade:'S', level:26, tactic:'balanced', members:{S:['물결 세터','sea_current'],L:['해변 리베로','s1_agile'],WS:['파도 스파이커','s2_slugger']} },
  { id:'ds_coral', name:'산호초 수비대', theme:'deepsea', themeName:'바다', tagline:'산호초처럼 단단하게 받아 내요.', grade:'S', level:28, tactic:'defense', members:{S:['산호 세터','zero_tempo'],L:['조개 수비수','sea_shell'],WS:['해류 공격수','comet_spike']} },
  { id:'ds_jelly', name:'해파리 유령단', theme:'deepsea', themeName:'바다', tagline:'느릿한 움직임 뒤에 속임수가 숨어 있어요.', grade:'S', level:30, tactic:'trick', members:{S:['해파리 세터','zero_tempo'],L:['투명 리베로','tidal_dig'],WS:['촉수 스파이커','phantom_feint']} },
  { id:'ds_dolphin', name:'돌고래 곡예단', theme:'deepsea', themeName:'바다', tagline:'모래 바닥을 깔고 빈 곳을 노려요.', grade:'S', level:30, tactic:'balanced', members:{S:['도약 세터','sand_set'],L:['곡예 수비수','tidal_dig'],WS:['돌핀 스파이커','sky_spike']} },
  { id:'ds_gull', name:'갈매기 해변단', theme:'deepsea', themeName:'바다', tagline:'서브와 함께 쓰나미가 밀려와요.', grade:'S', level:30, tactic:'attack', members:{S:['갈매기 세터','aurora_set'],L:['해변 수문장','absolute_guard'],WS:['큰 파도','tsunami']} },
  { id:'ds_whirl', name:'소용돌이 해적단', theme:'deepsea', themeName:'바다', tagline:'타이달 디그EX로 끈질기게 버텨요.', grade:'S', level:30, tactic:'defense', members:{S:['해적 세터','zero_tempo'],L:['소용돌이 리베로','tidal_ex'],WS:['해적 스파이커','comet_ex']} },
  { id:'ds_angler', name:'심해 아귀단', theme:'deepsea', themeName:'바다', tagline:'심해의 불빛으로 상대를 유인해요.', grade:'S', level:30, tactic:'attack', boost:12, members:{S:['아귀 세터','hunt_set'],L:['심해 수비수','tidal_ex'],WS:['미끼 스파이커','tsunami']}, extras:{S:'sea_current',L:'sea_shell',WS:'sea_wave'} },
  { id:'ds_kraken', name:'크라켄 함대', theme:'deepsea', themeName:'바다', tagline:'문어발처럼 빈틈없이 공격해요.', grade:'S', level:30, tactic:'defense', boost:16, members:{S:['크라켄 세터','sand_set'],L:['크라켄 수비수','tidal_ex'],WS:['크라켄 윙','tsunami']}, extras:{S:'sea_current',L:'sea_shell',WS:'sea_wave'} },
  { id:'ds_poseidon', name:'포세이돈 근위대', theme:'deepsea', themeName:'바다', tagline:'심해의 왕을 지키는 정복자급 관문이에요.', grade:'S', level:30, tactic:'defense', boost:28, members:{S:['포세이돈','gravity_set'],L:['삼지창 수문장','tidal_ex'],WS:['해일 기사','comet_ex']}, extras:{S:'sea_current',L:'sea_shell',WS:'sea_wave'} },
  { id:'ds_boss', name:'샤크', theme:'deepsea', themeName:'바다', tagline:'샤크와 심해의 힘이 기다리는 최종 보스예요.', grade:'S', level:30, tactic:'defense', boost:20, overcap:100, memberGrades:{L:'S+'}, memberStats:{L:SHARK_REWARD.potentialStats}, members:{S:['모래의 왕','sand_set'],L:['샤크','shark'],WS:['쓰나미의 왕','tsunami']}, extras:{S:'sea_king_core',L:'sea_king_guard',WS:'sea_king_tide'} },
  // 정복자 로테이션 팀(v26): 새 특성(카운터 토스·역습 디그·환영 페이크·생명 착취, 3스텝 패시브 6종)을 섞은 개성 팀.
  // 정복자 칸(관문·도전·왕좌)에 들어가면 그 칸의 강화(boost)를 받아요. 여기 boost는 단독으로 쓸 때의 기본값이에요.
  // 조합은 정복자 팀끼리 돌려 본 승률(기존 팀 38~58%)에 맞췄어요. 칸 강화는 능력치 상한에 닿아 있어서 세기는 특성 조합이 정해요.
  { id: 'mirage', name: '신기루 왕국', theme: 'mirage', themeName: '신기루', tagline: '보이는 공은 가짜예요. 템포를 흔들고 페이크로 블로커를 허공에 띄워요.',
    grade: 'S', level: 30, tactic: 'trick', boost: 40,
    members: { S: ['사막의 지휘자', 'zero_tempo'], L: ['모래 그림자', 'shadow_step'], WS: ['신기루 기사', 'phantom_feint'] },
    extras: { S: 'tempo_changer', L: 'rally_runner', WS: 'knuckle' } },
  { id: 'vampire', name: '흡혈 귀족회', theme: 'blood', themeName: '흡혈', tagline: '때릴수록 살아나요. 상대의 힘을 빨아 마시는 밤의 귀족들.',
    grade: 'S', level: 30, tactic: 'attack', boost: 40,
    members: { S: ['피의 집사', 'hunt_set'], L: ['박쥐 수문장', 'last_stand'], WS: ['백작', 'life_drain'] },
    extras: { S: 'gambler', L: 'taunt', WS: 'clutch' } },
  { id: 'mirror', name: '거울 궁정', theme: 'mirror', themeName: '거울', tagline: '내 강타가 그대로 돌아와요. 받아치고 되받아치는 반격의 궁정.',
    grade: 'S', level: 30, tactic: 'defense', boost: 40,
    members: { S: ['거울 재상', 'counter_set'], L: ['반사의 방패', 'riposte_dig'], WS: ['은빛 혜성', 'comet_spike'] },
    extras: { S: 'calm_hand', L: 'stamina', WS: 'blaster' } },
  { id: 'casino', name: '황금 카지노', theme: 'gamble', themeName: '도박', tagline: '모 아니면 도. 승부수 토스와 환영 페이크로 판을 뒤집어요.',
    grade: 'S', level: 30, tactic: 'trick', boost: 40,
    members: { S: ['딜러', 'aurora_set'], L: ['칩 수집가', 'poacher'], WS: ['잭팟', 'phantom_feint'] },
    extras: { S: 'gambler', L: 'quickstep', WS: 'clutch' } },
  { id: 'warband', name: '광전사 부족', theme: 'rage', themeName: '광폭', tagline: '피가 끓을수록 강해져요. 몸을 아끼지 않는 캐논이 쏟아져요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 40,
    members: { S: ['족장의 북', 'hunt_set'], L: ['상처투성이', 'riposte_dig'], WS: ['광전사', 'cannon'] },
    extras: { S: 'playmaker', L: 'stamina', WS: 'berserker' } },
  { id: 'stormknights', name: '폭풍 기사단', theme: 'storm', themeName: '폭풍', tagline: '끝없는 랠리 끝에 폭풍이 몰아쳐요. 받을수록 빨라지는 기사들.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 40,
    members: { S: ['폭풍의 눈', 'zero_tempo'], L: ['바람막이', 'iron_wall_dig'], WS: ['천둥 창기사', 'life_drain'] },
    extras: { S: 'tempo_changer', L: 'rally_runner', WS: 'clutch' } },
  { id: 'monastery', name: '방패 수도원', theme: 'shield', themeName: '수도원', tagline: '"나를 쳐라." 도발로 공을 모아 받고, 흔들리는 공으로 되갚아요.',
    grade: 'S', level: 30, tactic: 'defense', boost: 40,
    members: { S: ['수도원장', 'wall'], L: ['도발의 수도사', 'riposte_dig'], WS: ['침묵의 창', 'sky_spike'] },
    extras: { S: 'calm_hand', L: 'taunt', WS: 'knuckle' } },
  { id: 'shadowplay', name: '그림자 극단', theme: 'shade', themeName: '그림자', tagline: '막으면 되받아치고, 뛰면 속여요. 끝까지 정체를 알 수 없는 극단.',
    grade: 'S', level: 30, tactic: 'trick', boost: 40,
    members: { S: ['연출가', 'counter_set'], L: ['그림자 배우', 'shadow_step'], WS: ['가면 무희', 'phantom_feint'] },
    extras: { S: 'trickster', L: 'rally_runner', WS: 'clutch' } },
  { id: 'inferno', name: '불꽃 군주', theme: 'flame', themeName: '화염', tagline: '불꽃처럼 타오르는 생명 착취. 한 번 불붙으면 꺼지지 않아요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 40,
    members: { S: ['불씨 세터', 'aurora_set'], L: ['재의 수호자', 'absolute_guard'], WS: ['불꽃 군주', 'life_drain'] },
    extras: { S: 'playmaker', L: 'taunt', WS: 'clutch' } },
  // 정복자 왕좌(보스) 로테이션: 영원의 왕좌 · 시간의 지배자 · 공허의 왕이 하루씩 번갈아 나와요.
  { id: 'chronos', name: '시간의 지배자', theme: 'time', themeName: '시간', tagline: '시간을 비트는 왕좌. 템포·반격·페이크가 한꺼번에 몰아쳐요.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 60,
    members: { S: ['시계탑의 주인', 'counter_set'], L: ['되감기 수호자', 'riposte_dig'], WS: ['찰나의 환영', 'phantom_feint'] },
    extras: { S: 'tempo_changer', L: 'rally_runner', WS: 'blaster' } },
  { id: 'voidking', name: '공허의 왕', theme: 'void', themeName: '공허', tagline: '모든 것을 빨아들이는 왕좌. 도발로 끌어들이고 생명을 빼앗아요.',
    grade: 'S', level: 30, tactic: 'attack', boost: 60,
    members: { S: ['공허의 손', 'hunt_set'], L: ['블랙홀', 'absolute_guard'], WS: ['공허의 왕', 'life_drain'] },
    extras: { S: 'gambler', L: 'taunt', WS: 'berserker' } },
  { id: 'eternal', name: '영원의 왕좌', theme: 'throne', themeName: '왕좌', tagline: '마지막 스테이지. 모든 능력치가 한계에 닿은 왕좌의 팀이에요.',
    grade: 'S', level: 30, tactic: 'balanced', boost: 60,
    members: { S: ['왕좌의 성벽', 'wall'], L: ['왕좌의 방패', 'absolute_guard'], WS: ['왕좌의 혜성', 'comet_spike'] },
    extras: { S: 'playmaker', L: 'anchor', WS: 'clutch' } },
];

// 스테이지 순서와 길. from: 이 팀들 중 need개(기본 1)를 이기면 열려요. 비어 있으면 처음부터 열려 있어요.
// linear 장은 from을 비우면 바로 앞 스테이지가 자동으로 들어가요.
const PATH = [
  // 브론즈
  { id: 'pebble', chapter: 'bronze', from: [] },
  { id: 'squirrel', chapter: 'bronze', from: ['pebble'] },
  { id: 'sledge', chapter: 'bronze', from: ['pebble'] },
  { id: 'puddle', chapter: 'bronze', from: ['pebble'] },
  { id: 'sprout', chapter: 'bronze', from: ['squirrel', 'puddle'] },
  { id: 'cushion', chapter: 'bronze', from: ['squirrel', 'sledge'] },
  { id: 'kennel', chapter: 'bronze', from: ['sledge', 'puddle'] },
  { id: 'lunchbox', chapter: 'bronze', from: ['sprout', 'cushion'] },
  { id: 'reflex', chapter: 'bronze', from: ['cushion', 'kennel'] },
  { id: 'harbor', chapter: 'bronze', from: ['sprout', 'kennel'] },
  { id: 'chalk', chapter: 'bronze', from: ['lunchbox', 'reflex'] },
  { id: 'tidepool', chapter: 'bronze', from: ['reflex', 'harbor'] },
  { id: 'breeze', chapter: 'bronze', from: ['chalk', 'tidepool'], need: 2, boss: true },
  // 실버
  { id: 'meadow', chapter: 'silver', from: ['breeze'] },
  { id: 'clutchers', chapter: 'silver', from: ['breeze'] },
  { id: 'bulwark', chapter: 'silver', from: ['breeze'] },
  { id: 'lantern', chapter: 'silver', from: ['meadow', 'clutchers'] },
  { id: 'ember', chapter: 'silver', from: ['meadow', 'bulwark'] },
  { id: 'circus', chapter: 'silver', from: ['clutchers', 'bulwark'] },
  { id: 'ironwood', chapter: 'silver', from: ['lantern', 'ember'] },
  { id: 'gearworks', chapter: 'silver', from: ['ember', 'circus'] },
  { id: 'phoenix', chapter: 'silver', from: ['ironwood', 'gearworks'], need: 2, boss: true },
  // 골드
  { id: 'wolfpack', chapter: 'gold', from: ['phoenix'] },
  { id: 'redwave', chapter: 'gold', from: ['phoenix'] },
  { id: 'beehive', chapter: 'gold', from: ['phoenix'] },
  { id: 'tsunami', chapter: 'gold', from: ['wolfpack', 'redwave'] },
  { id: 'jester', chapter: 'gold', from: ['redwave', 'beehive'] },
  { id: 'umbra', chapter: 'gold', from: ['wolfpack', 'beehive'] },
  { id: 'glacier', chapter: 'gold', from: ['tsunami', 'umbra'] },
  { id: 'rampart', chapter: 'gold', from: ['tsunami', 'jester', 'umbra', 'glacier'], need: 3, boss: true },
  // 플래티넘 (한 팀씩)
  { id: 'granite', chapter: 'platinum', from: ['rampart'] },
  { id: 'sandstone', chapter: 'platinum' },
  { id: 'crimson', chapter: 'platinum' },
  { id: 'ace', chapter: 'platinum' },
  { id: 'forge', chapter: 'platinum' },
  { id: 'aurora', chapter: 'platinum' },
  { id: 'gale', chapter: 'platinum' },
  { id: 'maestro', chapter: 'platinum', boss: true },
  // 다이아 (한 팀씩)
  { id: 'mechanica', chapter: 'diamond' },
  { id: 'comet', chapter: 'diamond' },
  { id: 'phantom', chapter: 'diamond' },
  { id: 'citadel', chapter: 'diamond' },
  { id: 'eclipse', chapter: 'diamond' },
  { id: 'tempest', chapter: 'diamond' },
  { id: 'olympus', chapter: 'diamond', boss: true },
  // 마스터: 관문 → 도전 팀 5개(순서 자유) → 보스
  { id: 'maelstrom', chapter: 'master', from: ['olympus'], gate: true },
  { id: 'thunderforge', chapter: 'master', from: ['maelstrom'] },
  { id: 'valkyrie', chapter: 'master', from: ['maelstrom'] },
  { id: 'ironclad', chapter: 'master', from: ['maelstrom'] },
  { id: 'labyrinth', chapter: 'master', from: ['maelstrom'] },
  { id: 'leviathan', chapter: 'master', from: ['maelstrom'] },
  { id: 'colossus', chapter: 'master', from: ['ironclad', 'valkyrie', 'leviathan', 'thunderforge', 'labyrinth'], need: 5, boss: true },
  // 정복자: 관문 → 도전 팀 4개 → 마지막 스테이지
  { id: 'dragonlord', chapter: 'conqueror', from: ['colossus'], gate: true },
  { id: 'ragnarok', chapter: 'conqueror', from: ['dragonlord'] },
  { id: 'celestial', chapter: 'conqueror', from: ['dragonlord'] },
  { id: 'nemesis', chapter: 'conqueror', from: ['dragonlord'] },
  { id: 'abyss', chapter: 'conqueror', from: ['dragonlord'] },
  { id: 'eternal', chapter: 'conqueror', from: ['celestial', 'abyss', 'nemesis', 'ragnarok'], need: 4, boss: true, final: true },
  // 도깨비 리그(스페셜): 골드 보스(성채 방패단)를 깨면 1단계가 열리고, 한 팀씩 차례로(일렬).
  { id: 'dk_market', chapter: 'dokkaebi', from: ['rampart'] },
  { id: 'dk_buckwheat', chapter: 'dokkaebi' },
  { id: 'dk_onefoot', chapter: 'dokkaebi' },
  { id: 'dk_ssireum', chapter: 'dokkaebi' },
  { id: 'dk_gamtu', chapter: 'dokkaebi' },
  { id: 'dk_forge', chapter: 'dokkaebi' },
  { id: 'dk_moonlight', chapter: 'dokkaebi' },
  { id: 'dk_eoduk', chapter: 'dokkaebi' },
  { id: 'dk_royal', chapter: 'dokkaebi', gate: true },
  { id: 'dk_boss', chapter: 'dokkaebi', boss: true, rewardAthlete: DOKKAEBI_REWARD },
  // 코스믹 리그(스페셜): 플래티넘 보스(마에스트로 오케스트라)를 깨면 1단계가 열리고, 한 팀씩 차례로(일렬).
  { id: 'cs_orbit', chapter: 'cosmic', from: ['maestro'] },
  { id: 'cs_voyager', chapter: 'cosmic' },
  { id: 'cs_nebula', chapter: 'cosmic' },
  { id: 'cs_flare', chapter: 'cosmic' },
  { id: 'cs_pulsar', chapter: 'cosmic' },
  { id: 'cs_supernova', chapter: 'cosmic' },
  { id: 'cs_ring', chapter: 'cosmic' },
  { id: 'cs_galaxy', chapter: 'cosmic' },
  { id: 'cs_comet', chapter: 'cosmic', gate: true },
  { id: 'cs_boss', chapter: 'cosmic', boss: true, rewardAthlete: COSMOS_REWARD },
  ...['ds_surf','ds_coral','ds_jelly','ds_dolphin','ds_gull','ds_whirl','ds_angler','ds_kraken','ds_poseidon','ds_boss'].map((id,i)=>({id,chapter:'deepsea',...(i===0?{from:['maestro']}:{}),...(i===8?{gate:true}:{}),...(i===9?{boss:true}:{})})),
];

// 다시 도전(이미 깬 스테이지) 보상: 첫 클리어 재화의 이 비율, 노력은 고정. 지면 노력만 조금.
// (12/12 Song 요청 '스테이지를 반복해서 재화 수급': 5% → 15%, 노력 15 → 20. 가상 팀 PvP 경기를 없앤 대신 혼자 버는 길이에요.)
// (12/13 Song) 다시 이겼을 때 노력도 스테이지가 어려울수록 많이: 첫 클리어 노력 × effortRate(5 단위), 최소 effortWin.
// (12/13 Song) 다시 하기 재화 = 첫 클리어 보상 × 30%~50%. 어려운 팀(첫 클리어 보상이 큰 팀)일수록 높아요(보상 순위로 고르게 나눠요).
const REPLAY = { currencyRateMin: 0.3, currencyRateMax: 0.5, effortWin: 20, effortRate: 0.25, effortLoss: 7 };

const newById = new Map(NEW_DEFS.map((d) => [d.id, d]));
const chapterById = new Map(CHAPTERS.map((c) => [c.id, c]));
const round50 = (n) => Math.round(n / 50) * 50;

function defOf(id) {
  if (newById.has(id)) return newById.get(id);
  const d = bots.DEFS.find((x) => x.id === id);
  if (!d) throw new Error(`스테이지 팀 ${id}이(가) 없어요.`);
  return d;
}

// 스테이지 목록을 만듭니다(순서 = PATH 순서).
const STAGES = [];
const slotBoostOf = (p) => (newById.has(p.id) ? newById.get(p.id).boost || 0 : 0);
{
  const byChapter = {};
  PATH.forEach((p) => { (byChapter[p.chapter] = byChapter[p.chapter] || []).push(p); });
  let prev = null;
  PATH.forEach((p, i) => {
    const ch = chapterById.get(p.chapter);
    if (!ch) throw new Error(`장 ${p.chapter}이(가) 없어요.`);
    const def = defOf(p.id);
    const team = practice.build(Object.assign({ desc: def.tagline }, def), STAGE_PREFIX);
    const inCh = byChapter[p.chapter];
    const k = inCh.indexOf(p), f = inCh.length > 1 ? k / (inCh.length - 1) : 0;
    const mul = (1 + 0.6 * f) * (p.boss ? 1.5 : 1);
    const from = p.from || (prev ? [prev.id] : []);
    const st = {
      id: p.id, no: i + 1, chapter: p.chapter, theme: def.theme || ch.theme || null, boss: !!p.boss, gate: !!p.gate, final: !!p.final, special: !!ch.special,
      step: inCh.indexOf(p) + 1, rewardAthlete: p.rewardAthlete || null, // step: 장 안에서 몇 단계인지(도깨비 리그 1~10)
      points: !p.boss && ch.points ? ch.points : null, // 짧은 경기(점수 내기). null = 기본 규칙(10점)
      from, need: Math.min(p.need || 1, from.length || 1),
      reward: { currency: round50(ch.reward.currency * mul), effort: Math.round(ch.reward.effort * mul / 5) * 5 },
      team: Object.assign(team, { theme: def.theme, themeName: def.themeName, tagline: def.tagline, boost: def.boost || 0 }),
      daily: !!ch.daily, slotBoost: slotBoostOf(p), // daily: 매일 초기화·라인업 교체(정복자)
      gimmicks: ch.gimmicks || null, // v27 코스믹 리그: 우주 기믹
    };
    st.replayReward = { currency: 0, effort: Math.max(REPLAY.effortWin, Math.round(st.reward.effort * REPLAY.effortRate / 5) * 5) };
    STAGES.push(st);
    prev = p;
  });
  // 다시 하기 재화 비율: 첫 클리어 재화가 작은 팀 30% → 가장 큰 팀 50%(같은 보상은 같은 비율)
  const vals = [...new Set(STAGES.map((s) => s.reward.currency))].sort((a, b) => a - b);
  for (const s of STAGES) {
    const f = vals.length > 1 ? vals.indexOf(s.reward.currency) / (vals.length - 1) : 1;
    s.replayRate = Math.round((REPLAY.currencyRateMin + (REPLAY.currencyRateMax - REPLAY.currencyRateMin) * f) * 100) / 100;
    s.replayReward.currency = round50(s.reward.currency * s.replayRate);
  }
  const ids = new Set(STAGES.map((s) => s.id));
  if (ids.size !== STAGES.length) throw new Error('스테이지 ID가 겹쳐요.');
  for (const s of STAGES) for (const f of s.from) if (!ids.has(f)) throw new Error(`스테이지 ${s.id}의 선행 ${f}이(가) 없어요.`);
}
const stageById = new Map(STAGES.map((s) => [s.id, s]));

const getStage = (id) => stageById.get(id) || null;

// ── 정복자 일일 로테이션(v26 12/13 Song 요청) ──
// 매일 오전 5시(한국 시간 = UTC 20:00)에 하루가 바뀌어요. 그날 깬 정복자 스테이지만 '깬 것'으로 쳐서, 매일 처음부터 다시 도전해요.
// 칸(관문 1 + 도전 4)은 CONQ_POOL을 정해진 순서로 5팀씩 돌아가며 채우고(14팀이라 이틀 연속 같은 팀이 나오지 않아요), 왕좌는 CONQ_BOSSES를 하루씩 번갈아요.
// 칸의 강화(boost)·보상은 그대로고, 팀(선수·특성·전술)만 바뀌어요.
const DAY_MS = 86400000;
const RESET_OFFSET_MS = 20 * 3600000; // 05:00 KST
const dayOf = (t) => Math.floor((t - RESET_OFFSET_MS) / DAY_MS);
const nextResetAt = (t) => (dayOf(t) + 1) * DAY_MS + RESET_OFFSET_MS;
const CONQ_BASE_DAY = dayOf(Date.UTC(2026, 11, 13, 3, 0, 0)); // 로테이션 시작일(12/13): 이날은 새 팀들부터
const CONQ_POOL = ['mirage', 'vampire', 'mirror', 'casino', 'warband', 'dragonlord', 'stormknights', 'monastery', 'celestial', 'shadowplay', 'abyss', 'inferno', 'nemesis', 'ragnarok'];
const CONQ_BOSSES = ['chronos', 'voidking', 'eternal'];
const CONQ_SLOTS = STAGES.filter((s) => s.daily && !s.boss).map((s) => s.id); // 관문, 도전 4칸(PATH 순서)
const mod = (a, n) => ((a % n) + n) % n;
// 그날 이 칸에 나오는 팀 ID
function conqDefIdOf(slotId, day) {
  const s = getStage(slotId);
  if (!s || !s.daily) return null;
  const k = day - CONQ_BASE_DAY;
  if (s.boss) return CONQ_BOSSES[mod(k, CONQ_BOSSES.length)];
  return CONQ_POOL[mod(k * CONQ_SLOTS.length + CONQ_SLOTS.indexOf(slotId), CONQ_POOL.length)];
}
const dailyCache = new Map();
// 칸 + 팀 → 스테이지(같은 칸 정보에 팀만 바꿔요). 상대 ID는 'stg:<칸>@<팀>'
function slotStage(slotId, defId) {
  const s = getStage(slotId);
  if (!s || !s.daily || !newById.has(defId)) return null;
  const key = slotId + '@' + defId;
  if (!dailyCache.has(key)) {
    const def = defOf(defId);
    const team = practice.build(Object.assign({ desc: def.tagline }, def, { id: key, boost: s.slotBoost  }), STAGE_PREFIX);
    Object.assign(team, { theme: def.theme, themeName: def.themeName, tagline: def.tagline, boost: s.slotBoost  });
    dailyCache.set(key, Object.assign({}, s, { team, rotTeam: defId }));
  }
  return dailyCache.get(key);
}
// 그날의 스테이지. 정복자가 아니거나 day가 없으면(예전 경기) 원래 스테이지 그대로예요.
function stageFor(id, day) {
  const s = getStage(id);
  if (!s || !s.daily || day == null) return s;
  return slotStage(id, conqDefIdOf(id, day));
}
const teamOfStageBot = (id) => {
  if (!isStageBotId(id)) return null;
  const [slot, defId] = id.slice(STAGE_PREFIX.length).split('@');
  const s = defId ? slotStage(slot, defId) : getStage(slot);
  return s ? s.team : null;
};

// 깬 스테이지 목록(Set) → 각 스테이지 상태: cleared / open / locked
function statusOf(stage, cleared) {
  if (cleared.has(stage.id)) return 'cleared';
  if (!stage.from.length) return 'open';
  const n = stage.from.filter((f) => cleared.has(f)).length;
  return n >= stage.need ? 'open' : 'locked';
}
const isRetired = (stage) => { const ch = stage && chapterById.get(stage.chapter); return !!(ch && ch.retired); };
const isUnlocked = (stage, cleared) => statusOf(stage, cleared) !== 'locked'; // 끝난 장(retired)은 periodState가 'closed'라 새 경기를 막아요
// 이 스테이지를 깨면 새로 열리는 스테이지(지금 기준)
function unlockedBy(stageId, cleared, day) {
  const after = new Set(cleared); after.add(stageId);
  return STAGES.filter((s) => !isRetired(s) && !cleared.has(s.id) && s.id !== stageId && statusOf(s, cleared) === 'locked' && statusOf(s, after) === 'open').map((s) => stageFor(s.id, day));
}

// 스페셜 장 운영 기간 밖이면 'soon'(아직) | 'closed'(끝남), 기간 안(또는 기간 없음)이면 null
function periodState(stage, t) {
  const ch = stage && chapterById.get(stage.chapter);
  if (ch && ch.retired) return 'closed';
  if (!ch || !ch.special) return null;
  if (ch.from && t < ch.from) return 'soon';
  if (ch.until && t >= ch.until) return 'closed';
  return null;
}

// 엔진 규칙 덮어쓰기(simulateMatch의 cfg). 짧은 경기가 아니면 null
// v27: 코스믹 리그는 우주 기믹 규칙(gimmicks)을 함께 넘겨요(m.sim.rules에 저장돼 다시 계산할 때도 같아요).
function rulesOf(stage) {
  if (!stage || (!stage.points && !stage.gimmicks && stage.theme !== 'deepsea')) return null;
  const r = {};
  if (stage.points) r.setPoints = stage.points;
  if (stage.gimmicks) r.gimmicks = stage.gimmicks;
  if (stage.theme === 'deepsea') r.theme = 'deepsea';
  return r;
}

// 화면용 팀 요약
function teamView(t) {
  return {
    name: t.name, theme: t.theme, themeName: t.themeName, tagline: t.tagline, grade: t.grade, level: t.level, tactic: t.tactic, ovr: t.ovr, boost: t.boost || 0,
    members: Object.fromEntries(athletes.POSITIONS.map((pos) => [pos, { name: t.info[pos].name, trait: t.info[pos].trait, extraTrait: t.info[pos].extraTrait || null }])),
  };
}

// 보상 선수 화면용(능력치는 레벨 적용 + 특성 보너스, 특성 정보 포함)
function rewardView(R) {
  const made = athletes.makeAthlete({ id: 'stage_reward_' + R.legendId, ownerId: 'stage', name: R.name, story: R.story, position: R.position, potentialStats: Object.assign({}, R.potentialStats), level: R.level, exp: 0, createdAt: 0, wsStyle: R.wsStyle, traitKey: R.traitKey, grade: R.grade, legendId: R.legendId });
  const a = made.athlete;
  return { name: a.name, grade: a.grade, statBonus: athletes.statBonusOf(a), potentialStats: a.potentialStats, level: a.level, position: a.position, story: a.story, stats: athletes.effectiveStats(a), trait: athletes.traitOf(a), ovr: athletes.ovrOfStats(athletes.effectiveStats(a), a.position) };
}

// 내 진행 상황 전체(장별로 묶음)
function view(cleared, t) {
  const day = t == null ? null : dayOf(t);
  const nameOf = (id) => (getStage(id) ? stageFor(id, day).team.name : id);
  return CHAPTERS.filter((ch) => !ch.retired).map((ch) => {
    const list = STAGES.filter((s) => s.chapter === ch.id).map((s) => stageFor(s.id, day)).map((s) => ({
      id: s.id, no: s.no, step: s.step, boss: s.boss, gate: s.gate, final: s.final, points: s.points,
      material: s.chapter === 'deepsea' && s.step >= 7 ? [{key:'coral',name:'산호 조각',win:1,loss:0},{key:'pearl',name:'흑진주',win:1,loss:0},{key:'scale',name:'심해 비늘',win:1,loss:0},{key:'tooth',name:'샤크 이빨',win:3,loss:1}][s.step-7] : null,
      rewardAthlete: s.rewardAthlete ? rewardView(s.rewardAthlete) : null,
      status: statusOf(s, cleared), from: s.from.map((f) => ({ id: f, name: nameOf(f), cleared: cleared.has(f) })), need: s.need,
      reward: s.reward, replayReward: s.replayReward, replayRate: s.replayRate, team: teamView(s.team),
    }));
    const done = list.filter((s) => s.status === 'cleared').length;
    return { id: ch.id, name: ch.name, tier: ch.tier, mode: ch.mode, special: !!ch.special, daily: !!ch.daily, resetAt: ch.daily && t != null ? nextResetAt(t) : null, from: ch.from || null, until: ch.until || null, desc: ch.desc, total: list.length, cleared: done, unlocked: list.some((s) => s.status !== 'locked'), stages: list };
  });
}

module.exports = { dayOf, nextResetAt, stageFor, conqDefIdOf, CONQ_POOL, CONQ_BOSSES, periodState, isRetired, DOKKAEBI_REWARD, COSMOS_REWARD, SHARK_REWARD, COSMIC_UNTIL, DEEPSEA_FROM, DEEPSEA_UNTIL, DOKKAEBI_UNTIL, rewardView, rulesOf, STAGE_PREFIX, isStageBotId, CHAPTERS, NEW_DEFS, STAGES, REPLAY, getStage, teamOfStageBot, statusOf, isUnlocked, unlockedBy, view };
