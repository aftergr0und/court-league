'use strict';

// 랭크 가상 상대: 혼자서도 ELO를 올릴 수 있게 하는 고정 점수의 가상 팀 9개(사다리).
// 가상 팀의 점수는 절대 변하지 않고, 순위·프로필·챔피언·상대 전적에도 나오지 않아요.
// 내 ELO는 "가상 팀의 고정 점수를 상대 점수로" 해서 보통 경기와 똑같이 오르내려요.
// (티어가 2단계 이상 벌어지면 league.js/server.js의 TIER_GAP 규칙으로 점수·재화가 줄어요.)
// 팀 구성은 연습 상대(practice.js)와 같은 방식으로 만들고, 등급·레벨·특성 단계가 점수에 맞춰 올라가요.

const practice = require('./practice');
const athletes = require('./athletes');

const RBOT_PREFIX = 'rbot:';
const isRankedBotId = (id) => typeof id === 'string' && id.startsWith(RBOT_PREFIX);

const DEFS = [
  { id: 'sprout', name: '새싹 클럽', rating: 450, grade: 'C', level: 4, tactic: 'balanced',
    desc: '이제 막 모인 입문 팀이에요.',
    members: { S: ['새싹 토스', null], L: ['새싹 리시브', null], WS: ['새싹 스윙', null] } },
  { id: 'harbor', name: '항구 배구단', rating: 550, grade: 'C', level: 9, tactic: 'defense',
    desc: '잘 받아 내는 동네 팀이에요.',
    members: { S: ['파도 세터', 's1_dash'], L: ['닻 리베로', 's1_guard'], WS: ['등대 스파이커', null] } },
  { id: 'meadow', name: '들판 라이더스', rating: 650, grade: 'C', level: 17, tactic: 'balanced',
    desc: 'C급이지만 끝까지 성장한 균형 잡힌 팀이에요.',
    members: { S: ['들판 토서', 's1_dash'], L: ['바람막이', 's1_guard'], WS: ['들불 윙', 's1_power'] } },
  { id: 'ironwood', name: '아이언우드', rating: 750, grade: 'B', level: 22, tactic: 'attack',
    desc: 'B급으로 막 올라선, 공격이 거친 팀이에요.',
    members: { S: ['참나무 세터', 's1_dash'], L: ['버팀목', 's1_guard'], WS: ['도끼날 윙', 's2_slugger'] } },
  { id: 'redwave', name: '레드웨이브', rating: 850, grade: 'B', level: 30, tactic: 'trick',
    desc: '변칙 토스로 허를 찌르는 B급 완성형 팀이에요.',
    members: { S: ['붉은 템포', 's2_tempo'], L: ['파도 수호', 's2_core'], WS: ['적조 스윙', 's2_allround'] } },
  { id: 'granite', name: '그래나이트 유나이티드', rating: 950, grade: 'A', level: 24, tactic: 'defense',
    desc: 'A급 선수와 단단한 수비를 갖춘 팀이에요.',
    members: { S: ['화강 세터', 's2_tempo'], L: ['바위 리베로', 's2_core'], WS: ['돌풍 윙', 's2_slugger'] } },
  { id: 'aurora', name: '오로라 스타즈', rating: 1050, grade: 'A', level: 30, tactic: 'attack',
    desc: 'A급 완성형. 3스텝 특성으로 무장했어요.',
    members: { S: ['극광 세터', 'precision'], L: ['북극성 리베로', 'safehands'], WS: ['오로라 캐논', 'cannon'] } },
  { id: 'phantom', name: '팬텀 서클', rating: 1150, grade: 'S', level: 24, tactic: 'trick',
    desc: 'S급 선수들이 변칙 전술로 흔들어요.',
    members: { S: ['환영 세터', 'playmaker'], L: ['그림자 리베로', 'digger'], WS: ['유령 스파이커', 'blaster'] } },
  { id: 'olympus', name: '올림푸스 레전드', rating: 1250, grade: 'S', level: 30, tactic: 'attack',
    desc: 'S급 완성형에 4스텝 특성까지. 사다리의 끝이에요.',
    members: { S: ['신탁의 세터', 'zero_tempo'], L: ['불멸의 수문장', 'absolute_guard'], WS: ['천둥의 스파이커', 'sky_spike'] } },
];

const TEAMS = DEFS.map((d) => Object.assign(practice.build(d, RBOT_PREFIX), { rating: d.rating }));
const byId = new Map(TEAMS.map((t) => [t.id, t]));

const getBot = (id) => byId.get(id) || null;
const botOf = (id) => (isRankedBotId(id) ? getBot(id.slice(RBOT_PREFIX.length)) : null); // 'rbot:<id>' → 팀
const ratingOf = (id) => { const t = botOf(id); return t ? t.rating : null; };

// 목록 화면용 요약(티어 이름은 서버가 붙여요)
function list() {
  return TEAMS.map((t) => ({
    id: t.id, name: t.name, rating: t.rating, grade: t.grade, level: t.level, desc: t.desc, tactic: t.tactic, ovr: t.ovr,
    members: Object.fromEntries(athletes.POSITIONS.map((pos) => [pos, { name: t.info[pos].name, trait: t.info[pos].trait }])),
  }));
}

module.exports = { RBOT_PREFIX, isRankedBotId, TEAMS, getBot, botOf, ratingOf, list };
