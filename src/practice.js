'use strict';

// 연습 상대(임시 팀): 혼자서 게임할 때 붙는 고정 팀 5개. 코드에만 있고 선수/랭킹/DB에는 들어가지 않아요.
// 연습 경기는 ELO·재화·승패 기록에 영향이 없고, 경험치와 (절반의) 노력만 줘요.
// 능력치는 상점과 같은 등급 범위(balance.grades)의 중간값으로 만들어서, 항상 같은 팀이 나와요.

const volley = require('./volley');
const athletes = require('./athletes');

const BOT_PREFIX = 'bot:';
const isBotId = (id) => typeof id === 'string' && id.startsWith(BOT_PREFIX);
const teamIdOf = (id) => (isBotId(id) ? id.slice(BOT_PREFIX.length) : null);

// 팀 정의: 등급·레벨·포지션별 [이름, 특성키]·전술
const DEFS = [
  {
    id: 'rookie', name: '루키 연습생', label: '입문', grade: 'C', level: 5, tactic: 'balanced',
    desc: '막 시작한 선수들이에요. 가볍게 몸을 풀어 보세요.',
    members: { S: ['연습생 새싹', null], L: ['연습생 바람', null], WS: ['연습생 도약', null] },
  },
  {
    id: 'amateur', name: '동네 아마추어', label: '쉬움', grade: 'C', level: 30, tactic: 'balanced',
    desc: 'C급이지만 완전히 성장한 팀이에요.',
    members: { S: ['아마 토스', 's1_dash'], L: ['아마 이베로', 's1_guard'], WS: ['아마 스윙', 's1_power'] },
  },
  {
    id: 'semipro', name: '세미프로 클럽', label: '보통', grade: 'B', level: 30, tactic: 'defense',
    desc: 'B급 선수들로 짜인 탄탄한 팀이에요.',
    members: { S: ['세미 플레이', 's2_tempo'], L: ['세미 가드', 's2_core'], WS: ['세미 슬러거', 's2_slugger'] },
  },
  {
    id: 'pro', name: '프로 에이스', label: '어려움', grade: 'A', level: 30, tactic: 'attack',
    desc: 'A급 선수들에 3~4단계 특성까지 갖춘 강팀이에요.',
    members: { S: ['에이스 세터', 'precision'], L: ['에이스 리베로', 's2_acrobat'], WS: ['에이스 캐논', 'cannon'] },
  },
  {
    id: 'legend', name: '레전드 올스타', label: '최강', grade: 'S', level: 30, tactic: 'attack',
    desc: 'S급 선수들이 4단계 특성을 들고 나와요. 이기면 자랑해도 좋아요.',
    members: { S: ['전설의 세터', 'zero_tempo'], L: ['전설의 수문장', 'absolute_guard'], WS: ['전설의 스파이커', 'sky_spike'] },
  },
];

const mid = (r) => Math.round((r[0] + r[1]) / 2);

// 등급 범위의 중간값으로 잠재능력치를 만듭니다(상점 rollStats와 같은 구조).
// boost(스테이지 마스터·정복자 팀): 주·보조 능력치에 더하는 값(최대치 200에서 잘려요). 있으면 관통력도 등급 최대치.
function midStats(position, grade, boost = 0) {
  const g = volley.balance.grades[grade];
  const cap = (v) => Math.min(volley.balance.stats.max, v + boost);
  const main = cap(mid(g.main)), sub = cap(mid(g.sub));
  if (position === 'S') return Object.assign({}, volley.balance.fixedStats.S, { speed: main, toss: sub }); // (12/14) 세터: 스피드·토스
  if (position === 'L') return Object.assign({ defense: main, speed: sub, agility: main }, volley.balance.fixedStats.L);
  return { defense: sub, speed: sub, attack: main, penetration: boost ? g.pen[1] : Math.floor(mid(g.pen)) };
}

// 팀 하나를 엔진이 바로 쓰는 모양으로 만듭니다.
function build(def, prefix = BOT_PREFIX) {
  const byPos = {};
  for (const pos of athletes.POSITIONS) {
    const [name, traitKey] = def.members[pos];
    const grade = (def.memberGrades && def.memberGrades[pos]) || def.grade; // (v25) 선수별 등급(도깨비 리그 보스의 S+ '도깨비')
    const made = athletes.makeAthlete({
      id: `${prefix}${def.id}_${pos}`, ownerId: 'bot', name, position: pos,
      potentialStats: (def.memberStats && def.memberStats[pos]) ? Object.assign({}, def.memberStats[pos]) : midStats(pos, grade, def.boost || 0), level: def.level, exp: 0, createdAt: 0,
      grade, traitKey: traitKey || null,
    });
    if (made.error) throw new Error(`연습 팀 ${def.id}/${pos}: ${made.error}`);
    // 추가 특성(한계 돌파와 같은 칸, 패시브·능력치 특성만 효과가 있어요): 스테이지 상위 팀용
    if (def.extras && def.extras[pos]) {
      made.athlete.extraTraitKey = def.extras[pos];
      if (!athletes.extraTraitKeyOf(made.athlete)) throw new Error(`연습 팀 ${def.id}/${pos}: 추가 특성 ${def.extras[pos]}을(를) 쓸 수 없어요.`);
    }
    byPos[pos] = made.athlete;
  }
  const info = {};
  for (const pos of athletes.POSITIONS) {
    const a = byPos[pos];
    info[pos] = { name: a.name, level: a.level, grade: a.grade, trait: athletes.traitOf(a), extraTrait: athletes.extraTraitOf(a), style: athletes.styleOf(a) };
  }
  const roster = athletes.rosterFromLineup(byPos);
  // overcap(스테이지 최종 보스용): 최대치(200)를 넘겨 방어·스피드·공격·민첩에 그대로 더해요. 엔진은 1.5배까지 받아요.
  if (def.overcap) for (const pos of athletes.POSITIONS) for (const k of ['defense', 'speed', 'attack', 'agility', 'toss']) if (roster[pos][k] != null && !(volley.balance.fixedStats[pos] && volley.balance.fixedStats[pos][k] != null)) roster[pos][k] += def.overcap; // (12/14) 고정값 능력치는 빼고, 세터 토스는 더해요
  return {
    id: def.id, botId: prefix + def.id, name: def.name, label: def.label, grade: def.grade, level: def.level,
    desc: def.desc, tactic: def.tactic, roster, traits: athletes.traitsFromLineup(byPos),
    style: athletes.styleKeyOf(byPos.WS), info, ovr: athletes.teamOvr(roster),
  };
}

const TEAMS = DEFS.map((d) => build(d));
const byId = new Map(TEAMS.map((t) => [t.id, t]));

const getTeam = (id) => byId.get(id) || null;
// 'bot:<teamId>' 또는 팀 ID → 팀
const teamOfBot = (id) => getTeam(isBotId(id) ? teamIdOf(id) : id);

// 목록 화면용 요약
function list() {
  return TEAMS.map((t) => ({
    id: t.id, name: t.name, label: t.label, grade: t.grade, level: t.level, desc: t.desc, tactic: t.tactic,
    ovr: t.ovr,
    members: Object.fromEntries(athletes.POSITIONS.map((pos) => [pos, { name: t.info[pos].name, trait: t.info[pos].trait }])),
  }));
}

module.exports = { BOT_PREFIX, isBotId, teamIdOf, TEAMS, getTeam, teamOfBot, list, build };
