'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cfg = require('./config');
const { Store } = require('./store');
const league = require('./league');
const volley = require('./volley');
const athletesLib = require('./athletes');
const auth = require('./auth');
const economyLib = require('./economy');
const progression = require('./progression');
const marketLib = require('./market'); // 예전 공용 시장(읽기 전용 보관)
const shopLib = require('./shop');
const practiceLib = require('./practice'); // 연습 상대(고정 임시 팀 5개)
const botsLib = require('./bots'); // 랭크 가상 상대(고정 점수 사다리)
const presentation = require('./presentation');
const stagesLib = require('./stages'); // 스테이지(PvP와 따로, 가상 팀을 차례로 깨는 모드)
const zlib = require('node:zlib');
const { resetLeague } = require('./reset');

class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || 'error';
  }
}
const bad = (msg, code) => new HttpError(400, msg, code);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}
const newId = (prefix) => prefix + '_' + crypto.randomBytes(6).toString('hex');
const newToken = () => crypto.randomBytes(24).toString('base64url');
const makePin = () => String(crypto.randomInt(0, 10 ** cfg.PIN_DIGITS)).padStart(cfg.PIN_DIGITS, '0');
const makeLoginPin = () => String(crypto.randomInt(0, 10 ** cfg.LOGIN_PIN_DIGITS)).padStart(cfg.LOGIN_PIN_DIGITS, '0');

function cleanName(raw) {
  const name = String(raw == null ? '' : raw).replace(/\s+/g, ' ').trim();
  if (!name) throw bad('이름을 입력하세요.', 'name_empty');
  if ([...name].length > cfg.NAME_MAX) throw bad(`이름은 ${cfg.NAME_MAX}자까지 쓸 수 있어요.`, 'name_long');
  return name;
}

function createApp(opts = {}) {
  const now = opts.now || Date.now;
  const store = new Store(opts.dataFile || path.join(__dirname, '..', 'data', 'league.json'));
  const adminPassword = opts.adminPassword;
  if (!adminPassword) throw new Error('adminPassword가 필요해요.');
  const publicDir = path.resolve(opts.publicDir || path.join(__dirname, '..', 'public'));
  const trustProxy = !!opts.trustProxy;
  // 경기 PIN 생략: 켜면 신청하는 즉시 상대가 입장한 것으로 처리해서 PIN 없이 바로 경기를 시작할 수 있어요.
  // 실제 서버(node src/server.js)는 기본으로 켜요(MATCH_PIN=1 환경 변수로 예전처럼 PIN 입장). 테스트용 createApp 기본값은 꺼져 있어요.
  const noMatchPin = !!opts.noMatchPin;
  // 가상 팀 PvP 경기(연습 상대·랭크 가상 상대): 12/12 Song 요청으로 없앴어요(혼자 하기는 스테이지). 테스트만 켜서 써요.
  const allowVirtualPvp = !!opts.allowVirtualPvp;
  const virtualOff = () => { throw new HttpError(410, '가상 팀 경기는 없어졌어요. 스테이지 탭에서 도전하세요.', 'virtual_removed'); };
  const allowManual = !!opts.allowManual;
  // PvP 한 번에 한 상대(12/13). 예전 동시 경기 테스트만 pvpOneAtATime: false로 꺼요.
  const pvpOneAtATime = opts.pvpOneAtATime !== false; // 예전 방식(사람이 직접 승패 입력)을 서버에서 허용할지. 화면에는 나오지 않아요.
  const db = store.data;
  // (12/13) 다시 보기 기능을 없앴어요: 경기 영상 파일(data/replays)을 더 만들지 않고, 남은 파일도 지워요.
  // 진행 중인 경기의 이벤트는 메모리에만 잠깐 두고(끝나면 버림), 서버가 다시 켜졌으면 시드로 다시 계산해요.
  const oldReplayDir = path.resolve(opts.replayDir || path.join(path.dirname(store.file), 'replays'));
  try { fs.rmSync(oldReplayDir, { recursive: true, force: true }); } catch (e) { /* 없으면 그만 */ }
  const liveEvents = new Map(); // 경기 id -> 이벤트 목록(중계 중일 때만)
  const WATCH_GRACE_MS = 15 * 1000; // 끝난 직후 잠깐은 열어 줘요(결과 화면으로 넘어가는 중)
  // 끝나고 보상까지 지급된 경기에서 영상 재계산용 데이터(시드·로스터 등)를 지워 저장 용량을 줄여요.
  const REPLAY_ONLY_SIM = ['seed', 'rosters', 'traits', 'styles', 'usage', 'version', 'rules', 'highlights', 'contrib'];
  function stripReplayData(m) {
    if (!m.sim || m.status === 'playing') return false;
    if (kindOf(m) === 'volley' && (!m.econApplied || !m.growthApplied)) return false;
    let changed = false;
    for (const k of REPLAY_ONLY_SIM) if (k in m.sim) { delete m.sim[k]; changed = true; }
    if (m.sim.lineup && m.sim.athletesInfo) { delete m.sim.lineup; changed = true; }
    return changed;
  }
  const adminTokens = new Map(); // 토큰 -> 만료 시각
  const adminFailures = new Map(); // IP -> { n, reset }
  const pinFailures = new Map(); // 사용자ID -> { n, reset } (로그인 PIN 시도 제한)

  const findPlayer = (id) => db.players.find((p) => p.id === id);
  function deepseaData(player) {
    if (!player.deepsea || typeof player.deepsea !== 'object') player.deepsea = { mats: { coral:0, pearl:0, scale:0, tooth:0 }, crafted:false };
    player.deepsea.mats = Object.assign({ coral:0, pearl:0, scale:0, tooth:0 }, player.deepsea.mats || {});
    player.deepsea.crafted = !!player.deepsea.crafted;
    return player.deepsea;
  }
  const isAnyBot = (id) => practiceLib.isBotId(id) || botsLib.isRankedBotId(id) || stagesLib.isStageBotId(id); // 연습·랭크 가상·스테이지 상대
  const botTeamOf = (id) => (practiceLib.isBotId(id) ? practiceLib.teamOfBot(id) : stagesLib.isStageBotId(id) ? stagesLib.teamOfStageBot(id) : botsLib.botOf(id));
  // 내가 깬 스테이지(Set): 끝난 스테이지 경기 중 내가 이긴 것. exceptId 경기는 빼고 셉니다(보상 계산용).
  // (v26) 정복자(매일 초기화)는 그날(stageDay === day) 이긴 경기만 셉니다. day를 안 주면 오늘.
  const stageToday = () => stagesLib.dayOf(now());
  const stageClearsOf = (playerId, exceptId, day = stageToday()) => new Set(db.matches
    .filter((m) => m.stage && m.status === 'done' && m.a === playerId && m.winnerId === playerId && m.id !== exceptId)
    .filter((m) => { const st = stagesLib.getStage(m.stage); return !(st && st.daily) || m.stageDay === day; })
    .map((m) => m.stage));
  // 이 경기에서 붙은 스테이지(정복자는 그날의 팀)
  const stageOfMatch = (m) => stagesLib.stageFor(m.stage, m.stageDay);
  // 진행 중인 스테이지 경기: 첫 클리어 도전(한 번에 1개)과 깬 스테이지 다시 하기(m.stageReplay, 동시에 STAGE_REPLAY_MAX개, 12/12 Song 요청)
  const openStagesOf = (playerId) => db.matches.filter((m) => m.stage && m.a === playerId && (m.status === 'waiting' || m.status === 'playing'));
  const openStageMatchOf = (playerId) => openStagesOf(playerId).find((m) => !m.stageReplay) || null;
  const openStageReplaysOf = (playerId) => openStagesOf(playerId).filter((m) => m.stageReplay);
  const STAGE_REPLAY_MAX = 3;
  const nameOf = (id) => {
    if (isAnyBot(id)) { const t = botTeamOf(id); return t ? t.name : '가상 상대'; }
    return findPlayer(id) ? findPlayer(id).name : '(알 수 없음)';
  };
  const kindOf = (m) => m.kind || 'manual'; // kind가 없는 예전 경기는 직접 입력 방식
  const findAthlete = (id) => db.athletes.find((a) => a.id === id);
  if (!Array.isArray(db.market)) db.market = [];
  if (!Array.isArray(db.legends)) db.legends = [];
  const findLegend = (id) => db.legends.find((l) => l.id === id);

  // 사용자의 S/L/WS 선수단을 엔진이 바로 쓰는 로스터({defense,speed,attack,penetration})로 바꿉니다.
  // 선수단이 아직 없거나(비정상 상태) 선수를 못 찾으면 기본 능력치로 대신합니다.
  const rosterOf = (userId) => {
    if (isAnyBot(userId)) { const t = botTeamOf(userId); return t ? t.roster : volley.defaultRoster(); }
    const p = findPlayer(userId);
    if (!p || !p.lineup) return volley.defaultRoster();
    const byPos = {};
    for (const pos of athletesLib.POSITIONS) {
      const id = p.lineup[pos];
      byPos[pos] = id ? findAthlete(id) : null;
    }
    return athletesLib.rosterFromLineup(byPos);
  };

  // (12/14) S+ 선수는 한 팀에 한 명만: 예전에 두 명을 넣어 둔 덱은 경기를 시작하기 전에 덱을 고치게 해요.
  const sPlusOver = (userId) => {
    if (isAnyBot(userId)) return false;
    const p = findPlayer(userId);
    if (!p || !p.lineup) return false;
    const byId = new Map();
    for (const pos of athletesLib.POSITIONS) { const id = p.lineup[pos]; const a = id ? findAthlete(id) : null; if (a) byId.set(id, a); }
    return athletesLib.sPlusInLineup(p.lineup, byId).length > 1;
  };
  const assertSPlus = (userId, who) => { if (sPlusOver(userId)) throw new HttpError(409, (who ? who + ': ' : '') + athletesLib.SPLUS_MSG + ' 선수단에서 덱을 바꿔 주세요.', 'splus_limit'); };

  // 출전 선수들의 특성({ S: 키, L: 키, WS: 키 }). 선수단이 없으면 특성 없음.
  const traitsOfUser = (userId) => {
    if (isAnyBot(userId)) { const t = botTeamOf(userId); return t ? Object.assign({}, t.traits) : {}; }
    const p = findPlayer(userId);
    const byPos = {};
    for (const pos of athletesLib.POSITIONS) byPos[pos] = p && p.lineup && p.lineup[pos] ? findAthlete(p.lineup[pos]) : null;
    return athletesLib.traitsFromLineup(byPos);
  };
  // 출전 윙스파이커의 성격 키(v11). 선수단이 없으면 null(예전 속공 규칙).
  const styleOfUser = (userId) => {
    if (isAnyBot(userId)) { const t = botTeamOf(userId); return t ? t.style : null; }
    const p = findPlayer(userId);
    return p && p.lineup && p.lineup.WS ? athletesLib.styleKeyOf(findAthlete(p.lineup.WS)) : null;
  };

  // 팀 전술(감독이 고름). 저장값이 없거나 모르는 값이면 'balanced'.
  const tacticOfUser = (userId) => {
    if (isAnyBot(userId)) { const t = botTeamOf(userId); return t ? t.tactic : 'balanced'; }
    const p = findPlayer(userId);
    return p && volley.TACTICS.includes(p.tactic) ? p.tactic : 'balanced';
  };
  const tacticList = () => volley.TACTICS.map((key) => ({ key, label: volley.balance.teamTactics[key].label, desc: volley.balance.teamTactics[key].desc }));

  // 선수 등록(관리자)/마이그레이션 공통: 한 사용자를 위한 S/L/WS 선수 3명을 새로 만듭니다.
  // roster가 주어지면 그 능력치를 잠재능력치로 삼고(레벨 50, 즉 현재=잠재), 없으면 기본 로스터를 씁니다.
  // 계정을 만들 때 받는 기본 선수 이름(포지션별)
  const STARTER_NAMES = { S: '토스트', L: '이베로', WS: '스윙스' };
  function createStarterAthletes(ownerId, ownerName, roster) {
    const ids = {};
    for (const pos of athletesLib.POSITIONS) {
      const id = newId('ath');
      // v15: 기본 선수는 C급이고 1스텝 능력치 특성 하나(선수 ID 해시)를 가져요.
      const made = athletesLib.makeAthlete({
        id, ownerId, name: STARTER_NAMES[pos] || pos, position: pos,
        potentialStats: roster[pos], level: progression.START_LEVEL, exp: 0, createdAt: now(),
        grade: 'C', traitKey: athletesLib.starterTraitKey(id, pos),
      });
      if (made.error) return { error: made.error };
      db.athletes.push(made.athlete);
      ids[pos] = id;
    }
    return { lineup: ids, ownedAthleteIds: [ids.S, ids.L, ids.WS] };
  }
  // 출전 선수단(lineup: 포지션→선수 ID)의 이름·레벨. 선수를 못 찾으면 그 포지션은 null.
  function lineupInfoOf(lineup) {
    const out = {};
    for (const pos of athletesLib.POSITIONS) {
      const a = lineup && lineup[pos] ? findAthlete(lineup[pos]) : null;
      out[pos] = a ? { name: a.name, level: a.level, grade: a.grade || null, trait: athletesLib.traitOf(a), extraTrait: athletesLib.extraTraitOf(a), style: athletesLib.styleOf(a), enhance: athletesLib.enhanceOf(a) } : null; // enhance: 강화 단계(0~5, 12/13)
    }
    return out;
  }
  const computeNow = () => league.computeLeague({ players: db.players, matches: db.matches, now: now() });

  // 재화 거래 한 건을 기록합니다(잔액 변경 + 거래 내역 생성을 한 번에, 원자적으로).
  // allowNegative가 아니면 잔액 부족 시 'insufficient_funds' 에러를 던지고 아무것도 바꾸지 않습니다.
  function recordTx(player, opts) {
    const rec = economyLib.applyLedger(player, Object.assign({ now: now() }, opts));
    rec.id = newId('tx');
    db.transactions.push(rec);
    return rec;
  }

  // 경기가 끝났을 때(volley 시뮬레이션만 해당) 양쪽에게 보상을 지급합니다.
  // m.econApplied로 멱등성을 보장합니다 — 이미 지급됐으면 다시 지급하지 않습니다.
  function applyMatchEconomy(m) {
    if (m.econApplied) return;
    if (kindOf(m) !== 'volley' || !m.sim || !m.sim.eloSnapshot || !m.winnerId) { m.econApplied = true; return; }
    if (m.stage) { // 스테이지: 첫 클리어는 큰 보상, 이미 깬 스테이지는 조금, 지면 노력만
      const me = findPlayer(m.a), st = stageOfMatch(m);
      if (me && st) {
        const won = m.winnerId === m.a;
        const first = won && !stageClearsOf(me.id, m.id, m.stageDay != null ? m.stageDay : stageToday()).has(st.id);
        m.stageFirst = first;
        const name = st.team.name;
        if (st.chapter === 'deepsea' && st.step >= 7 && st.step <= 10) {
          const defs = [{key:'coral',name:'산호 조각',win:1,loss:0},{key:'pearl',name:'흑진주',win:1,loss:0},{key:'scale',name:'심해 비늘',win:1,loss:0},{key:'tooth',name:'샤크 이빨',win:3,loss:0}];
          const d = defs[st.step - 7];
          const n = won ? d.win : d.key === 'tooth' && (m.sim.sets || []).some((x) => (x[0] || 0) >= 5) ? 1 : d.loss;
          if (n) {
            deepseaData(me);
            me.deepsea.mats[d.key] += n;
            m.stageMaterial = { key:d.key, name:d.name, n };
          }
        }
        if (first) {
          recordTx(me, { amount: st.reward.currency, kind: 'stage_reward', matchId: m.id, note: `스테이지 첫 클리어 보상 · ${name}` });
          recordTx(me, { unit: 'effort', amount: st.reward.effort, kind: 'match_effort', matchId: m.id, note: `스테이지 첫 클리어 노력 · ${name}` });
          if (st.rewardAthlete) grantStageAthlete(me, st, m); // 도깨비 리그 마지막 보상: S+ 선수 '도깨비'
        } else if (won) {
          if (st.replayReward.currency) recordTx(me, { amount: st.replayReward.currency, kind: 'stage_reward', matchId: m.id, note: `스테이지 다시 클리어 · ${name}` });
          recordTx(me, { unit: 'effort', amount: st.replayReward.effort, kind: 'match_effort', matchId: m.id, note: `스테이지 다시 클리어 노력 · ${name}` });
        } else {
          recordTx(me, { unit: 'effort', amount: stagesLib.REPLAY.effortLoss, kind: 'match_effort', matchId: m.id, note: `스테이지 패배 노력 · ${name}` });
        }
      }
      m.econApplied = true;
      return;
    }
    if (m.practice) { // 연습 경기: 재화 없음, 내 쪽 노력만 절반 비율로
      const me = findPlayer(m.a);
      if (me) {
        const won = m.winnerId === m.a;
        recordTx(me, { unit: 'effort', amount: won ? cfg.EFFORT.practiceWin : cfg.EFFORT.practiceLoss, kind: 'match_effort', matchId: m.id, note: won ? '연습 경기 승리 노력' : '연습 경기 패배 노력' });
      }
      m.econApplied = true;
      return;
    }
    const pa = findPlayer(m.a);
    const pb = m.rbot ? null : findPlayer(m.b); // 랭크 가상 상대는 지급 대상이 아니에요
    if (!pa || (!pb && !m.rbot)) { m.econApplied = true; return; }
    const sets = m.sim.sets || [];
    const last = sets[sets.length - 1] || [0, 0];
    const scoreDiff = Math.abs((last[0] || 0) - (last[1] || 0));
    const avgElo = (m.sim.eloSnapshot.a + m.sim.eloSnapshot.b) / 2;
    // 티어 차이가 크면(경기 전 점수 기준) 재화 보상이 줄어요. 노력은 그대로.
    const gapMul = league.isTierGap(m.sim.eloSnapshot.a, m.sim.eloSnapshot.b, cfg) ? cfg.TIER_GAP.rewardMul : 1;
    for (const p of [pa, pb].filter(Boolean)) {
      const won = p.id === m.winnerId;
      const amount = Math.round(economyLib.computeReward({ scoreDiff, avgElo, won }) * gapMul);
      recordTx(p, { amount, kind: won ? 'match_win_reward' : 'match_loss_reward', matchId: m.id, note: won ? '경기 승리 보상' : '경기 패배 보상' });
      recordTx(p, { unit: 'effort', amount: won ? cfg.EFFORT.matchWin : cfg.EFFORT.matchLoss, kind: 'match_effort', matchId: m.id, note: won ? '경기 승리 노력' : '경기 패배 노력' });
    }
    m.econApplied = true;
  }

  // (v25) 스테이지 첫 클리어 선수 보상(도깨비 리그 10단계 → S+ '도깨비'). 같은 보상 선수를 이미 가졌으면 다시 주지 않아요.
  function grantStageAthlete(me, st, m) {
    const R = st.rewardAthlete;
    const owned = (me.ownedAthleteIds || []).map(findAthlete).some((a) => a && a.legendId === R.legendId);
    if (owned) return null;
    const made = shopLib.athleteFromSpec(Object.assign({}, R, { potentialStats: Object.assign({}, R.potentialStats) }), { id: newId('ath'), ownerId: me.id, createdAt: now() });
    if (made.error) return null;
    made.athlete.origin = 'stage';
    db.athletes.push(made.athlete);
    me.ownedAthleteIds = (me.ownedAthleteIds || []).concat(made.athlete.id);
    recordTx(me, { amount: 0, kind: 'stage_athlete', matchId: m.id, athleteId: made.athlete.id, note: `스테이지 보상 선수: ${R.grade} ${R.name} Lv${R.level}` });
    m.stageAthleteId = made.athlete.id;
    return made.athlete;
  }

  // 관리자가 승자를 바꾸거나 경기를 무효 처리할 때, 그 경기로 지급됐던 보상을 되돌립니다.
  // 지급 기록은 지우지 않고, 반대 금액의 "되돌림" 거래를 추가로 남깁니다(원본에는 reversedByTxId만 표시).
  function reverseMatchEconomy(m) {
    if (!m.econApplied) return;
    const toReverse = db.transactions.filter((t) => t.matchId === m.id && (t.kind === 'match_win_reward' || t.kind === 'match_loss_reward' || t.kind === 'stage_reward' || t.kind === 'match_effort') && !t.reversedByTxId);
    for (const tx of toReverse) {
      const p = findPlayer(tx.userId);
      if (!p) continue;
      const rev = recordTx(p, { unit: tx.unit === 'effort' ? 'effort' : undefined, amount: -tx.amount, kind: tx.kind + '_reversal', matchId: m.id, note: '승자 정정/무효 처리로 보상을 되돌림', allowNegative: true });
      tx.reversedByTxId = rev.id;
    }
    m.econApplied = false;
  }

  // 경기가 끝났을 때 경기 기여도에 비례해 출전 선수 6명에게 경험치를 지급합니다.
  // m.growthApplied로 멱등성을 보장합니다. 재화 보상과 달리 승패가 아니라 "기여도 비율"로만 정해지므로,
  // 관리자가 승자만 정정하는 경우(/winner)에는 다시 계산할 필요가 없습니다(그대로 둡니다).
  function applyMatchGrowth(m) {
    if (m.growthApplied) return;
    if (kindOf(m) !== 'volley' || !m.sim || !m.sim.lineup || !m.sim.contrib) { m.growthApplied = true; return; }
    const G = cfg.GROWTH;
    const contrib = m.sim.contrib;
    const sideTeam = { a: 0, b: 1 };
    const snapshot = {}; // 되돌리기용(관리자 무효 처리 시) — 지급 직전의 레벨/경험치
    const usageLog = {}; // 한계 돌파 사용 기록으로 더해진 횟수(무효 처리 시 같은 값을 뺌)
    const log = {}; // 지급 내역(경기 결과 화면용): 선수별 기여도·경험치·레벨 변화
    for (const side of ['a', 'b']) {
      const lineup = m.sim.lineup[side];
      if (!lineup) continue;
      const team = sideTeam[side];
      const entries = athletesLib.POSITIONS
        .map((pos) => ({ pos, athleteId: lineup[pos], c: Math.max(0, contrib[`${team}${pos}`] || 0) }))
        .filter((e) => e.athleteId);
      const total = entries.reduce((s, e) => s + e.c, 0);
      for (const e of entries) {
        const a = findAthlete(e.athleteId);
        if (!a) continue;
        // 기여도 합이 0이면(둘 다 성공 동작을 못 쌓은 극단적인 경기) 보너스 없이 기본 경험치만 균등 지급합니다.
        const share = total > 0 ? e.c / total : 0;
        const exp = Math.round(G.matchBaseExp + G.matchBonusExp * share);
        snapshot[a.id] = { level: a.level, exp: a.exp };
        const result = progression.grantExp(a, exp);
        a.level = result.level;
        a.exp = result.exp;
        const gain = m.sim.usage && m.sim.usage[side] ? m.sim.usage[side][e.pos] : null; // startVolley가 이벤트에서 센 이 경기 성공 동작 수
        if (gain) {
          if (!a.usage) a.usage = athletesLib.emptyUsage();
          const rec = {};
          for (const k of athletesLib.USAGE_FIELDS) { const n = Math.max(0, Math.round(Number(gain[k]) || 0)); a.usage[k] = (a.usage[k] || 0) + n; rec[k] = n; }
          usageLog[a.id] = rec;
        }
        log[a.id] = { side, pos: e.pos, usageGain: usageLog[a.id] || null, name: a.name, contrib: e.c, exp, levelBefore: snapshot[a.id].level, levelAfter: a.level, levelsGained: result.levelsGained };
      }
    }
    m.growthSnapshot = snapshot;
    m.growthLog = log;
    m.usageLog = usageLog;
    m.growthApplied = true;
  }

  // 관리자가 경기를 무효 처리할 때, 그 경기로 지급됐던 경험치/레벨을 지급 직전 상태로 되돌립니다.
  // (승자 정정은 기여도 기반 지급액에 영향을 주지 않으므로 되돌리지 않습니다 — applyMatchGrowth 주석 참고.)
  function reverseMatchGrowth(m) {
    if (!m.growthApplied || !m.growthSnapshot) return;
    for (const athleteId of Object.keys(m.growthSnapshot)) {
      const a = findAthlete(athleteId);
      if (!a) continue;
      const snap = m.growthSnapshot[athleteId];
      a.level = snap.level;
      a.exp = snap.exp;
    }
    for (const [athleteId, rec] of Object.entries(m.usageLog || {})) { // 사용 기록도 같은 양만큼 되돌림
      const a = findAthlete(athleteId);
      if (!a || !a.usage) continue;
      for (const k of athletesLib.USAGE_FIELDS) a.usage[k] = Math.max(0, (a.usage[k] || 0) - (rec[k] || 0));
    }
    m.usageLog = null;
    m.growthApplied = false;
    m.growthSnapshot = null;
    m.growthLog = null;
  }

  // 신청만 하고 아직 시작하지 않은 대결(입장 대기, 또는 입장했지만 시작 버튼을 안 누른 경기). 스테이지·연습·랭크 봇 경기는 만들 때 바로 시작돼요.
  const notStarted = (m) => !m.sim && !m.stage && (m.status === 'waiting' || (m.status === 'playing' && m.kind === 'volley'));
  // 만료된 경기를 정리합니다. 요청이 올 때마다 가볍게 실행합니다.
  function sweep() {
    const t = now();
    let changed = false;
    for (const m of db.matches) {
      if (notStarted(m) && t - m.createdAt > cfg.MATCH_START_TTL_MS) { m.status = 'cancelled'; m.cancelReason = 'timeout'; changed = true; } // (12/17 Song) 신청 뒤 1분 안에 시작 안 하면 자동 취소
      else if (m.status === 'playing' && m.sim) {
        // 시뮬레이션 경기: 끝나는 시각이 되면 결과를 확정합니다(점수는 이때 반영).
        if (t >= m.sim.endsAt) {
          m.status = 'done'; m.finishedAt = m.sim.endsAt;
          applyMatchEconomy(m);
          applyMatchGrowth(m);
          changed = true;
        }
      } else if (m.status === 'playing' && t - (m.joinedAt || m.createdAt) > cfg.PLAYING_TTL_MS) { m.status = 'expired'; changed = true; }
      // 끝난 경기: 중계용 이벤트를 버리고 다시 보기용 데이터를 지워요(12/13)
      if (m.status !== 'playing' && m.sim && m.sim.seed != null && t > m.sim.endsAt + WATCH_GRACE_MS) {
        liveEvents.delete(m.id);
        if (stripReplayData(m)) changed = true;
      }
    }
    if (changed) store.save();
  }

  function requirePlayer(req) {
    const token = req.headers['x-token'];
    const sess = token && db.sessions[token];
    const p = sess && findPlayer(sess.playerId);
    if (!p || !p.active) throw new HttpError(401, '먼저 로그인해 주세요.', 'no_session');
    return p;
  }
  function optionalPlayer(req) { try { return requirePlayer(req); } catch (e) { return null; } }
  function requireAdmin(req) {
    const token = req.headers['x-admin-token'];
    const exp = token && adminTokens.get(token);
    if (!exp || exp < now()) {
      if (token) adminTokens.delete(token);
      throw new HttpError(401, '관리자 로그인이 필요해요.', 'no_admin');
    }
  }
  function clientIp(req) {
    if (trustProxy && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',')[0].trim();
    return req.socket.remoteAddress || 'unknown';
  }

  const isOpen = (m) => m.status === 'waiting' || m.status === 'playing';

  function checkPinLock(playerId) {
    const f = pinFailures.get(playerId);
    if (f && f.n >= cfg.LOGIN_PIN_MAX_ATTEMPTS && now() < f.reset) {
      throw new HttpError(429, 'PIN을 너무 많이 틀렸어요. 잠시 뒤 다시 시도하세요.', 'pin_rate_limited');
    }
  }
  function registerPinFailure(playerId) {
    const cur = pinFailures.get(playerId);
    const base = cur && now() < cur.reset ? cur : { n: 0, reset: now() + cfg.LOGIN_PIN_LOCK_MS };
    base.n += 1;
    pinFailures.set(playerId, base);
  }
  function clearPinFailures(playerId) { pinFailures.delete(playerId); }
  function dropSessionsOf(playerId) {
    for (const [t, s] of Object.entries(db.sessions)) if (s.playerId === playerId) delete db.sessions[t];
  }
  // 바깥(관리자 화면·로그인 응답)에 내보내는 사용자 정보: 비밀번호 해시 등 민감한 필드는 절대 포함하지 않습니다.
  function playerView(p) {
    return { id: p.id, name: p.name, active: p.active, createdAt: p.createdAt, lineup: p.lineup, ownedAthleteIds: p.ownedAthleteIds, currency: p.currency || 0, effort: p.effort || 0, mustChangePin: !!p.mustChangePin };
  }

  // 선수 1명의 성장 상태를 포함한 전체 정보. 소유자 본인에게만 보여 줍니다.
  // currentStats는 실효 능력치(레벨 능력치 + 능력치 특성 보너스, 최대 200), baseStats는 보너스를 뺀 레벨 능력치, statBonus는 실제로 얹힌 보너스예요.
  function athleteView(a) {
    const eff = athletesLib.effectiveStats(a);
    return {
      id: a.id, ownerId: a.ownerId, name: a.name, story: a.story, position: a.position,
      grade: a.grade || null, releasePrice: shopLib.releasePrice(a.grade), releaseEffort: economyLib.releaseEffort(a),
      level: a.level, exp: a.exp, expToNext: progression.expToNext(a.level), maxLevel: a.level >= progression.MAX_LEVEL,
      potentialStats: a.potentialStats, currentStats: eff, baseStats: athletesLib.currentStats(a), statBonus: athletesLib.statBonusOf(a),
      hpMax: Math.round(volley.hpMax(eff) * 10) / 10,
      enhance: enhanceView(a),
      createdAt: a.createdAt, trait: athletesLib.traitOf(a), extraTrait: athletesLib.extraTraitOf(a), limitBreak: athletesLib.limitBreakView(a), style: athletesLib.styleOf(a), wsStyle: a.wsStyle || null, legendId: a.legendId || null,
    };
  }

  // (12/13) 강화 정보: 지금 단계, 다음 도전(비용·성공·실패·하강 확률), 능력치 배율
  function enhanceView(a) {
    const E = cfg.ENHANCE, lv = athletesLib.enhanceOf(a), st = E.steps[lv];
    return { level: lv, max: E.max, statPct: E.statPct, bonusPct: Math.round(E.statPct * lv * 10) / 10, unlocked: a.level >= progression.MAX_LEVEL,
      next: st ? { cost: st.cost, success: st.success, down: lv > 0 ? st.down : 0, fail: Math.round((1 - st.success - (lv > 0 ? st.down : 0)) * 1000) / 1000 } : null };
  }
  function matchView(m, viewerId) {
    const role = m.a === viewerId ? 'starter' : 'opponent';
    const otherId = role === 'starter' ? m.b : m.a;
    const v = {
      id: m.id, role, status: m.status, otherId, otherName: nameOf(otherId),
      createdAt: m.createdAt, joinedAt: m.joinedAt || null,
      kind: kindOf(m), practice: m.practice || null, rbot: m.rbot || null, stage: m.stage || null,
      expiresAt: notStarted(m) ? m.createdAt + cfg.MATCH_START_TTL_MS : m.status === 'waiting' ? m.createdAt + cfg.WAITING_TTL_MS : m.sim ? m.sim.endsAt : (m.joinedAt || m.createdAt) + cfg.PLAYING_TTL_MS,
      // 승자는 경기가 끝나기 전에는 내려 주지 않습니다.
      sim: m.sim ? { startAt: m.sim.startAt, endsAt: m.sim.endsAt, durationMs: m.sim.durationMs } : null,
      youAre: role === 'starter' ? 'BLUE' : 'RED',
    };
    if (role === 'starter' && m.status === 'waiting') v.pin = m.pin; // PIN은 신청한 사람에게만 보입니다.
    return v;
  }

  function doneView(lg, m) {
    const pm = lg.perMatch.get(m.id);
    return { id: m.id, at: m.finishedAt, winnerId: pm.winnerId, winnerName: nameOf(pm.winnerId), loserId: pm.loserId, loserName: nameOf(pm.loserId), delta: pm.delta, loss: pm.loss };
  }
  function recentDone(lg, limit) {
    return db.matches
      .filter((m) => m.status === 'done' && lg.perMatch.has(m.id) && !m.rbot) // 가상 상대 경기는 최근 경기 목록에 없어요
      .sort((x, y) => y.finishedAt - x.finishedAt)
      .slice(0, limit)
      .map((m) => doneView(lg, m));
  }

  /* ---------------- 라우트 ---------------- */
  const routes = [];
  function route(method, pattern, handler) {
    routes.push({ method, re: new RegExp('^' + pattern.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), handler });
  }

  // 공개 읽기
  // (12/13) 공개 중계 목록: 깬 스테이지 '다시 하기'는 비공개(본인 스테이지 화면에서만 볼 수 있어요).
  //   주요 경기 표시(featured): PvP는 두 팀 ELO 합이 가장 높은 경기, 스테이지는 가장 높은 단계 경기. 주요 경기를 맨 위로.
  function liveList(lg) {
    const rating = {}; for (const r of lg.ranking) rating[r.playerId] = r.rating;
    const stageNo = {}; stagesLib.STAGES.forEach((s, i) => { stageNo[s.id] = i; });
    const list = db.matches.filter((m) => m.status === 'playing' && m.sim && now() < m.sim.endsAt && !m.stageReplay)
      .map((m) => ({ id: m.id, aName: nameOf(m.a), bName: nameOf(m.b), startAt: m.sim.startAt, endsAt: m.sim.endsAt, practice: m.practice || undefined, rbot: m.rbot || undefined, stage: m.stage || undefined,
        _elo: (rating[m.a] || 0) + (rating[m.b] || 0), _no: m.stage ? stageNo[m.stage] : -1 }));
    const pvp = list.filter((x) => !x.practice && !x.rbot && !x.stage).sort((a, b) => b._elo - a._elo)[0];
    const stg = list.filter((x) => x.stage).sort((a, b) => b._no - a._no)[0];
    if (pvp) pvp.featured = 'pvp';
    if (stg) stg.featured = 'stage';
    const rank = (x) => (x.featured === 'pvp' ? 0 : x.featured === 'stage' ? 1 : 2);
    return list.sort((a, b) => rank(a) - rank(b)).map((x) => { delete x._elo; delete x._no; return x; });
  }
  route('GET', '/api/state', () => {
    const lg = computeNow();
    const withName = (o) => (o ? Object.assign({}, o, { name: nameOf(o.playerId) }) : null);
    return {
      now: now(),
      rules: {
        startRating: cfg.START_RATING, k: cfg.K_FACTOR,
        tiers: league.expandTiers(cfg.TIERS, cfg.TIER_DIVISIONS).map(({ id, name, min, base, division }) => ({ id, name, min, base, division })), // 세분화된 티어(브론즈 3 → 다이아 1)
        champion: { id: cfg.CHAMPION.id, name: cfg.CHAMPION.name, holdMs: cfg.CHAMPION.holdMs },
        loginPinDigits: cfg.LOGIN_PIN_DIGITS,
        matchPin: !noMatchPin, // false면 경기 신청 즉시 시작(PIN 없음)
        training: cfg.TRAINING, // 훈련 등급별 노력 비용·경험치(화면에서 훈련 전에 보여 주기용)
        effort: { matchWin: cfg.EFFORT.matchWin, matchLoss: cfg.EFFORT.matchLoss, releaseRate: cfg.EFFORT.releaseRate, expPerEffort: cfg.EFFORT.expPerEffort },
      },
      volley: { stats: volley.balance.stats, positions: volley.POSITIONS, hp: volley.balance.hp, setPoints: volley.balance.rules.setPoints, defaultRoster: volley.defaultRoster() },
      live: liveList(lg),
      players: db.players.filter((p) => p.active).map((p) => (p.autoAccept ? { id: p.id, name: p.name, autoAccept: true } : { id: p.id, name: p.name })),
      ranking: lg.ranking.map((r) => Object.assign({}, r, { ovr: athletesLib.teamOvr(rosterOf(r.playerId)).team })), // ovr: 팀 종합 능력치(출전 3명 평균)
      champion: withName(lg.champion),
      leaderProgress: withName(lg.leaderProgress),
      recent: recentDone(lg, 15),
    };
  });

  route('GET', '/api/players/:id', ({ params }) => {
    const lg = computeNow();
    const prof = league.playerProfile(lg, db.players, db.matches, params.id);
    if (!prof) throw new HttpError(404, '선수를 찾을 수 없어요.', 'no_player');
    const roster = rosterOf(params.id);
    const info = lineupInfoOf(findPlayer(params.id) && findPlayer(params.id).lineup);
    return Object.assign({}, prof, {
      ovr: athletesLib.teamOvr(roster), // 팀 종합 능력치 { team, S, L, WS }
      // roster[pos] = 실효 능력치 + hpMax + 출전 선수 정보(name, level, grade, trait{step,kind}, style)
      roster: Object.fromEntries(Object.entries(roster).map(([pos, st]) => [pos, Object.assign({ hpMax: Math.round(volley.hpMax(st) * 10) / 10 }, st, info[pos] || {})])),
    });
  });

  // (12/13) 선수 도감: 상점에 나오는 S급 선수(특성당 한 명)와 S+ 선수의 최대 능력치·특성. 로그인 없이 볼 수 있어요.
  route('GET', '/api/codex', () => {
    const pick = (l, extra) => Object.assign({ id: l.id || l.legendId, name: l.name, grade: l.grade || 'S', position: l.position, potentialStats: Object.assign({}, l.potentialStats), traitKey: l.traitKey, wsStyle: l.wsStyle || null, story: l.story || '' }, extra || {});
    return {
      s: shopLib.legendPool(db.legends).map((l) => pick(l, { source: 'shop' })),
      dok: shopLib.dokLegendPool(db.legends).map((l) => pick(l, { source: 'dok_market', price: cfg.DOK_MARKET.price })),
      cosmic: shopLib.cosmicLegendPool(db.legends).map((l) => pick(l, { source: 'cosmic_market', price: cfg.COSMIC_MARKET.prices[l.traitKey] })),
      deepsea: shopLib.snackLegendPool(db.legends).map((l) => pick(l, { source: 'snack', price: cfg.SNACK_BAR.prices[l.traitKey] })),
      shark: pick(stagesLib.SHARK_REWARD, { grade: 'S+', source: '심해 매점 조합' }),
      sPlus: [pick(stagesLib.DOKKAEBI_REWARD, { grade: 'S+', source: '도깨비 리그 10단계 보상' }), pick(stagesLib.COSMOS_REWARD, { grade: 'S+', source: '코스믹 리그 10단계 보상' }), pick(stagesLib.SHARK_REWARD, { grade: 'S+', source: '심해 매점 조합' })],
    };
  });

  // 특성 카탈로그(화면이 목록을 따로 들고 있지 않도록). 로그인 없이 볼 수 있어요.
  route('GET', '/api/traits', () => ({
    // (12/13 Song) 도깨비 리그 보스 전용 특성(exclusive 'dokkaebi_boss')은 도감에 안 보여요(한계 돌파 뽑기에도 안 나와요: athletes.limitBreakCandidates)
    traits: Object.entries(volley.balance.traits).filter(([, t]) => t.exclusive !== 'dokkaebi_boss' && t.exclusive !== 'cosmic_boss' && t.exclusive !== 'deepsea_boss').map(([key, t]) => {
      const o = { key, label: t.label, desc: t.desc, step: t.step, kind: t.kind, pos: t.pos.slice() };
      if (t.theme === 'dokkaebi' || t.theme === 'cosmic' || t.theme === 'deepsea') o.theme = t.theme; // (12/17) 심해 리그 구역
      for (const f of ['cdMs', 'firstMs', 'durationMs']) if (t[f] != null) o[f] = t[f];
      if (o.cdMs == null && t.fishCdMs != null) o.cdMs = t.fishCdMs; // (12/17) 샤크 물고기 쿨타임
      if (t.statBonus != null) o.statBonus = JSON.parse(JSON.stringify(t.statBonus));
      return o;
    }),
  }));

  // 같은 이름 판단: 앞뒤·중복 공백을 정리하고 대소문자는 무시합니다(가입·관리자 등록·이름 바꾸기 공통).
  const nameKey = (name) => String(name == null ? '' : name).replace(/\s+/g, ' ').trim().toLowerCase();
  function findPlayerByName(name) {
    const k = nameKey(name);
    return k ? db.players.find((p) => nameKey(p.name) === k) || null : null;
  }

  // 새 계정 만들기(자가 가입·관리자 등록 공통). 기본 선수 3명과 시작 재화를 줍니다.
  function createPlayerAccount(name, { roster, autoAccept } = {}) {
    const p = { id: newId('p'), name, active: true, createdAt: now(), currency: cfg.ECONOMY.startCurrency };
    if (autoAccept) p.autoAccept = true;
    const started = createStarterAthletes(p.id, name, roster || volley.defaultRoster());
    if (started.error) throw bad(started.error, 'bad_roster');
    p.lineup = started.lineup;
    p.ownedAthleteIds = started.ownedAthleteIds;
    return p;
  }

  const signupHits = new Map(); // IP -> { n, reset } (가입 남용 방지)

  // 처음 시작: 내 이름을 적고 PIN을 직접 정해서 계정을 만들고, 바로 로그인합니다.
  route('POST', '/api/signup', ({ req, body }) => {
    const name = cleanName(body.name);
    const pin = String(body.pin == null ? '' : body.pin).trim();
    if (!auth.isValidPinFormat(pin, cfg.LOGIN_PIN_DIGITS)) throw bad(`PIN은 숫자 ${cfg.LOGIN_PIN_DIGITS}자리여야 해요.`, 'bad_pin_format');
    if (findPlayerByName(name)) {
      throw new HttpError(409, `'${name}' 이름은 이미 있어요. 내 계정이면 로그인하고, 아니면 이름 뒤에 숫자나 글자를 붙여 주세요(예: ${name}2).`, 'name_taken');
    }
    const ip = clientIp(req);
    const hit = signupHits.get(ip);
    const cur = hit && now() < hit.reset ? hit : { n: 0, reset: now() + cfg.SIGNUP.windowMs };
    if (cur.n >= cfg.SIGNUP.maxPerWindow) throw new HttpError(429, '이 기기에서 계정을 너무 많이 만들었어요. 잠시 뒤 다시 시도하세요.', 'signup_rate_limited');
    cur.n += 1;
    signupHits.set(ip, cur);
    const p = createPlayerAccount(name);
    p.pinHash = auth.hashPin(pin);
    p.selfSignup = true;
    db.players.push(p);
    const token = newToken();
    db.sessions[token] = { playerId: p.id, createdAt: now() };
    store.save();
    return { token, player: { id: p.id, name: p.name }, mustChangePin: false };
  });

  // 이름 + PIN으로 로그인. 예전 화면이 보내는 playerId도 계속 받아요.
  route('POST', '/api/login', ({ body }) => {
    const p = body.playerId != null && body.playerId !== '' ? findPlayer(body.playerId) : findPlayerByName(body.name);
    if (!p || !p.active) throw new HttpError(404, '그 이름의 계정이 없어요. 이름을 확인하거나, 처음이라면 새로 시작하기를 누르세요.', 'no_player');
    if (!p.pinHash) throw new HttpError(409, '이 계정은 아직 PIN이 없어요. 관리자에게 임시 PIN 발급을 요청하세요.', 'no_pin');
    checkPinLock(p.id);
    const pin = String(body.pin == null ? '' : body.pin).trim();
    if (!auth.verifyPin(pin, p.pinHash)) {
      registerPinFailure(p.id);
      throw new HttpError(403, 'PIN이 맞지 않아요.', 'bad_pin');
    }
    clearPinFailures(p.id);
    const token = newToken();
    db.sessions[token] = { playerId: p.id, createdAt: now() };
    store.save();
    return { token, player: { id: p.id, name: p.name }, mustChangePin: !!p.mustChangePin };
  });

  // 이 기기에서 로그아웃(세션만 지웁니다)
  route('POST', '/api/logout', ({ req }) => {
    const token = req.headers['x-token'];
    if (token && db.sessions[token]) { delete db.sessions[token]; store.save(); }
    return { ok: true };
  });

  // 내 PIN 바꾸기(최초 로그인 시 강제, 이후에도 자유롭게)
  route('POST', '/api/me/pin', ({ req, body }) => {
    const me = requirePlayer(req);
    if (me.pinHash) {
      const cur = String(body.currentPin == null ? '' : body.currentPin).trim();
      if (!auth.verifyPin(cur, me.pinHash)) throw new HttpError(403, '현재 PIN이 맞지 않아요.', 'bad_pin');
    }
    const next = String(body.newPin == null ? '' : body.newPin).trim();
    if (!auth.isValidPinFormat(next, cfg.LOGIN_PIN_DIGITS)) throw bad(`PIN은 숫자 ${cfg.LOGIN_PIN_DIGITS}자리여야 해요.`, 'bad_pin_format');
    me.pinHash = auth.hashPin(next);
    me.mustChangePin = false;
    clearPinFailures(me.id);
    store.save();
    return { ok: true };
  });

  route('GET', '/api/me', ({ req }) => {
    const me = requirePlayer(req);
    const lg = computeNow();
    const row = lg.ranking.find((r) => r.playerId === me.id);
    const open = db.matches
      .filter((m) => isOpen(m) && (m.a === me.id || m.b === me.id))
      .sort((x, y) => y.createdAt - x.createdAt)
      .map((m) => matchView(m, me.id));
    const last = db.matches
      .filter((m) => m.status === 'done' && lg.perMatch.has(m.id) && (m.a === me.id || m.b === me.id) && now() - m.finishedAt < 30 * 60 * 1000)
      .sort((x, y) => y.finishedAt - x.finishedAt)[0];
    let lastResult = null;
    if (last) {
      const pm = lg.perMatch.get(last.id);
      const won = pm.winnerId === me.id;
      lastResult = {
        matchId: last.id, at: last.finishedAt, won,
        opponentName: nameOf(last.a === me.id ? last.b : last.a),
        delta: won ? pm.delta : -pm.loss,
        ratingAfter: won ? pm.winnerBefore + pm.delta : pm.loserBefore - pm.loss,
      };
    }
    const myAthletes = (me.ownedAthleteIds || []).map(findAthlete).filter(Boolean).map(athleteView);
    return { me: { id: me.id, name: me.name, rating: row.rating, rank: row.rank, tier: row.tier, w: row.w, l: row.l, currency: me.currency || 0, effort: me.effort || 0, lineup: me.lineup || null, tactic: tacticOfUser(me.id) }, open, lastResult, athletes: myAthletes, tactics: tacticList() };
  });

  // 내가 보유한 선수 목록(성장 상태 포함). 훈련 화면에서 씁니다.
  route('GET', '/api/me/athletes', ({ req }) => {
    const me = requirePlayer(req);
    const list = (me.ownedAthleteIds || []).map(findAthlete).filter(Boolean).map(athleteView);
    return { athletes: list };
  });

  // 재화를 내고 보유 선수 1명에게 즉시 경험치를 지급합니다(훈련).
  route('POST', '/api/me/athletes/:id/train', ({ req, params, body }) => {
    const me = requirePlayer(req);
    const a = findAthlete(params.id);
    if (!a || a.ownerId !== me.id) throw new HttpError(404, '본인 소유의 선수만 훈련할 수 있어요.', 'no_athlete');
    const tierKey = String(body.tier || '');
    const tier = cfg.TRAINING[tierKey];
    if (!tier) throw bad(`훈련 등급은 ${Object.keys(cfg.TRAINING).join('/')} 중 하나여야 해요.`, 'bad_tier');
    if (a.level >= progression.MAX_LEVEL) throw new HttpError(409, '이미 최고 레벨이에요.', 'max_level');
    let tx;
    try {
      tx = recordTx(me, { unit: 'effort', amount: -tier.effort, kind: 'effort_training', athleteId: a.id, note: `${a.name} 훈련(${tierKey})` });
    } catch (e) {
      if (e.code === 'insufficient_effort') throw new HttpError(409, '노력이 부족해요.', 'insufficient_effort');
      throw e;
    }
    const result = progression.grantExp(a, tier.exp);
    a.level = result.level;
    a.exp = result.exp;
    store.save();
    return { athlete: athleteView(a), effort: me.effort || 0, transaction: tx, leveledUp: result.leveledUp, levelsGained: result.levelsGained };
  });

  /* ---------------- 선수 강화(12/13) ---------------- */
  route('POST', '/api/me/athletes/:id/enhance', ({ req, params }) => {
    const me = requirePlayer(req);
    const a = findAthlete(params.id);
    if (!a || a.ownerId !== me.id || !(me.ownedAthleteIds || []).includes(a.id)) throw new HttpError(404, '본인 소유의 선수만 강화할 수 있어요.', 'no_athlete');
    if (a.level < progression.MAX_LEVEL) throw new HttpError(409, `Lv ${progression.MAX_LEVEL}(최고 레벨)에 도달한 선수만 강화할 수 있어요.`, 'not_max_level');
    const E = cfg.ENHANCE, from = athletesLib.enhanceOf(a), st = E.steps[from];
    if (!st) throw new HttpError(409, `이미 최고 강화(${E.max}강)예요.`, 'max_enhance');
    if ((me.currency || 0) < st.cost) throw new HttpError(409, '재화가 부족해요.', 'insufficient_funds');
    const down = from > 0 ? st.down : 0;
    const r = crypto.randomInt(0, 100000) / 100000;
    const result = r < st.success ? 'success' : r < st.success + down ? 'down' : 'fail';
    const to = result === 'success' ? from + 1 : result === 'down' ? from - 1 : from;
    let tx;
    try {
      tx = recordTx(me, { amount: -st.cost, kind: 'athlete_enhance', athleteId: a.id, note: `${a.name} ${from + 1}강 도전 · ${result === 'success' ? '성공' : result === 'down' ? '하강' : '실패'}` });
    } catch (e) {
      if (e.code === 'insufficient_funds') throw new HttpError(409, '재화가 부족해요.', 'insufficient_funds');
      throw e;
    }
    if (to) a.enhance = to; else delete a.enhance;
    store.save();
    return { result, from, to, athlete: athleteView(a), currency: me.currency || 0, transaction: tx };
  });

  /* ---------------- 한계 돌파(v23) ---------------- */
  function ownedAthlete(me, id) {
    const a = findAthlete(id);
    if (!a || a.ownerId !== me.id || !(me.ownedAthleteIds || []).includes(a.id)) throw new HttpError(404, '본인 소유의 선수만 할 수 있어요.', 'no_athlete');
    return a;
  }
  route('POST', '/api/me/athletes/:id/limit-break', ({ req, params }) => {
    const me = requirePlayer(req);
    const a = ownedAthlete(me, params.id);
    const v = athletesLib.limitBreakView(a);
    if (v.done) throw new HttpError(409, '이미 한계 돌파한 선수예요.', 'already_done');
    if (!v.eligible) throw new HttpError(409, `${v.minGrade}급 이상 선수만 한계 돌파할 수 있어요.`, 'grade_too_low');
    if (!v.ready) throw new HttpError(409, '아직 한계 돌파 기록이 모자라요.', 'not_ready');
    a.limitBreak = { at: now() };
    store.save();
    return { athlete: athleteView(a) };
  });
  route('POST', '/api/me/athletes/:id/limit-break/draw', ({ req, params }) => {
    const me = requirePlayer(req);
    const a = ownedAthlete(me, params.id);
    if (!(a.limitBreak && a.limitBreak.at)) throw new HttpError(409, '먼저 한계 돌파를 해야 해요.', 'not_broken');
    if (a.extraPending) throw new HttpError(409, '새 특성과 기존 특성 중 먼저 골라 주세요.', 'pending_choice');
    const L = cfg.LIMIT_BREAK;
    const redraw = (a.extraDraws || 0) > 0;
    const cost = redraw ? L.draw.redraw : L.draw.first;
    if ((me.effort || 0) < cost) throw new HttpError(409, '노력이 부족해요.', 'insufficient_effort');
    const cands = athletesLib.limitBreakCandidates(a);
    if (!cands.length) throw new HttpError(409, '뽑을 수 있는 특성이 없어요.', 'no_candidates');
    const T = volley.balance.traits;
    const total = cands.reduce((s, k) => s + (L.weights[T[k].step] || 0), 0);
    let r = crypto.randomInt(0, Math.max(1, Math.round(total * 1000)));
    let key = cands[cands.length - 1];
    for (const k of cands) { r -= Math.round((L.weights[T[k].step] || 0) * 1000); if (r < 0) { key = k; break; } }
    const tx = recordTx(me, { unit: 'effort', amount: -cost, kind: 'limit_break_draw', athleteId: a.id, note: `${a.name} 한계 돌파 ${redraw ? '다시 ' : ''}뽑기` });
    if (redraw) tx.redraw = true;
    a.extraDraws = (a.extraDraws || 0) + 1;
    let applied;
    if (!redraw) { a.extraTraitKey = key; a.extraPending = null; applied = true; }
    else { a.extraPending = key; applied = false; }
    store.save();
    const t = T[key];
    return { athlete: athleteView(a), effort: me.effort || 0, transaction: tx, drew: { key, label: t.label, desc: t.desc, step: t.step }, applied };
  });
  route('POST', '/api/me/athletes/:id/limit-break/pick', ({ req, params, body }) => {
    const me = requirePlayer(req);
    const a = ownedAthlete(me, params.id);
    if (!a.extraPending) throw new HttpError(409, '고를 새 특성이 없어요.', 'no_pending');
    const choice = String(body.choice == null ? '' : body.choice);
    if (choice !== 'new' && choice !== 'old') throw bad("choice는 'new' 또는 'old'여야 해요.", 'bad_choice');
    if (choice === 'new') a.extraTraitKey = a.extraPending;
    a.extraPending = null;
    store.save();
    return { athlete: athleteView(a) };
  });

  // 선수단 편성: 보유 선수 중에서 S/L/WS에 한 명씩 배치합니다.
  // 소유권·포지션 일치·중복 배치를 서버에서 검사하고, 이미 시작된 경기는 시작 때 떠 둔 스냅샷을 쓰므로 영향이 없어요.
  route('PUT', '/api/me/lineup', ({ req, body }) => {
    const me = requirePlayer(req);
    const raw = body.lineup && typeof body.lineup === 'object' ? body.lineup : {};
    const lineup = {};
    for (const pos of athletesLib.POSITIONS) lineup[pos] = raw[pos] == null ? '' : String(raw[pos]);
    const byId = new Map();
    for (const id of me.ownedAthleteIds || []) { const a = findAthlete(id); if (a) byId.set(id, a); }
    const v = athletesLib.validateLineup({ lineup, ownedAthleteIds: me.ownedAthleteIds, athletesById: byId });
    if (v.error) throw bad(v.error, 'bad_lineup');
    me.lineup = lineup;
    store.save();
    return { lineup: me.lineup };
  });

  // 팀 전술: 다음 경기부터 적용돼요(이미 시작된 경기는 시작 때 정한 전술 그대로).
  route('GET', '/api/tactics', () => ({ tactics: tacticList() }));
  route('PUT', '/api/me/tactic', ({ req, body }) => {
    const me = requirePlayer(req);
    const key = String(body.tactic == null ? '' : body.tactic);
    if (!volley.TACTICS.includes(key)) throw bad('알 수 없는 전술이에요.', 'bad_tactic');
    me.tactic = key;
    store.save();
    return { tactic: me.tactic };
  });

  /* ---------------- 개인 상점(v15) ---------------- */
  // 사용자가 가진 S급 캐릭터 ID들(이미 가진 캐릭터는 상점 S 슬롯에서 빠져요)
  const ownedLegendIdsOf = (p) => new Set((p.ownedAthleteIds || []).map(findAthlete).filter((a) => a && a.legendId).map((a) => a.legendId));
  const shopViewOf = (me) => shopLib.shopView({ userId: me.id, t: now(), state: shopLib.stateOf(me, now()), legends: db.legends, ownedLegendIds: ownedLegendIdsOf(me) });
  // 요청이 말하는 상점(window, rerolls)이 지금 상점과 같은지 확인합니다. 다르면 화면이 다시 불러오도록 409.
  function requireSameShop(state, body) {
    if (Number(body.window) !== state.window || Number(body.rerolls) !== state.rerolls) {
      throw new HttpError(409, '상점이 바뀌었어요. 다시 불러올게요.', 'shop_changed');
    }
  }
  // 저장돼 있는 player.shop을 지금 구간 상태로 맞춰 돌려줍니다(구간이 바뀌었으면 초기화).
  function currentShopState(me) {
    const st = shopLib.stateOf(me, now());
    me.shop = { window: st.window, rerolls: st.rerolls, bought: st.bought, boughtLegends: st.boughtLegends };
    return me.shop;
  }

  route('GET', '/api/shop', ({ req }) => shopViewOf(requirePlayer(req)));

  /* ---------------- 우주 정거장(코스믹 리그 한정 시장) ---------------- */
  // 코스믹 리그와 같은 기간에만 열려요. 한 명씩 한정 판매(계정마다 한 번). (12/15 Song 요청) 도깨비 시장은 없앴어요.
  function dokMarketView(me) {
    const ch = stagesLib.CHAPTERS.find((c) => c.id === 'cosmic') || {};
    const t = now(), period = ch.from && t < ch.from ? 'soon' : ch.until && t >= ch.until ? 'closed' : 'on';
    const owned = me ? ownedLegendIdsOf(me) : new Set();
    const pool = shopLib.cosmicLegendPool(db.legends);
    const items = pool.map((l) => {
      const price = cfg.COSMIC_MARKET.prices[l.traitKey];
      const spec = { grade: 'S', position: l.position, name: l.name, story: l.story || '', level: progression.START_LEVEL, potentialStats: Object.assign({}, l.potentialStats), traitKey: l.traitKey, wsStyle: l.position === 'WS' ? (l.wsStyle || 'power') : null, legendId: l.id, price };
      return { legendId: l.id, price: spec.price, owned: owned.has(l.id), athlete: shopLib.athleteInfo(shopLib.athleteFromSpec(spec, { id: 'dok_preview', ownerId: 'shop', createdAt: 0 }).athlete), _spec: spec };
    });
    return { from: ch.from || null, until: ch.until || null, now: t, period, price: null, items };
  }
  const publicDok = (v) => Object.assign({}, v, { items: v.items.map((it) => { const o = Object.assign({}, it); delete o._spec; return o; }) });
  route('GET', '/api/cosmic-market', ({ req }) => publicDok(dokMarketView(optionalPlayer(req))));
  const limitedBuy = (kind) => ({ req, body }) => {
    const mname = '우주 정거장';
    const me = requirePlayer(req);
    const v = dokMarketView(me);
    if (v.period === 'soon') throw new HttpError(409, mname + '은 아직 열리지 않았어요.', kind + '_market_soon');
    if (v.period === 'closed') throw new HttpError(409, mname + '이 닫혔어요.', kind + '_market_closed');
    const it = v.items.find((x) => x.legendId === String(body.legendId || ''));
    if (!it) throw bad('없는 선수예요.', 'bad_legend');
    if (it.owned) throw new HttpError(409, '이미 가진 선수예요.', 'already_owned');
    if ((me.currency || 0) < it.price) throw new HttpError(409, '재화가 부족해요.', 'insufficient_funds');
    const made = shopLib.athleteFromSpec(it._spec, { id: newId('ath'), ownerId: me.id, createdAt: now() });
    if (made.error) throw new HttpError(500, '선수를 만들 수 없어요.', 'server');
    made.athlete.origin = 'cosmic_market';
    let tx;
    try {
      tx = recordTx(me, { amount: -it.price, kind: 'athlete_purchase', athleteId: made.athlete.id, note: `${mname} ${it._spec.name} 구매` });
    } catch (e) {
      if (e.code === 'insufficient_funds') throw new HttpError(409, '재화가 부족해요.', 'insufficient_funds');
      throw e;
    }
    db.athletes.push(made.athlete);
    me.ownedAthleteIds = (me.ownedAthleteIds || []).concat(made.athlete.id);
    store.save();
    return { athlete: athleteView(made.athlete), currency: me.currency || 0, transaction: tx, market: publicDok(dokMarketView(me)) };
  };
  route('POST', '/api/cosmic-market/buy', limitedBuy('cosmic'));

  // 심해 매점은 심해 S급 3종을 한 번씩 팔고 재료로 샤크를 조합해요 (12/17 Song 요청)
  function snackView(me) {
    const ch = stagesLib.CHAPTERS.find((c) => c.id === 'deepsea') || {};
    const t = now(), period = t < ch.from ? 'soon' : t >= ch.until ? 'closed' : 'on';
    const owned = me ? ownedLegendIdsOf(me) : new Set();
    const pool = shopLib.fullLegendPool ? shopLib.fullLegendPool(db.legends).filter(shopLib.isSnackLegend) : shopLib.AUTO_LEGENDS.filter(shopLib.isSnackLegend);
    const items = pool.map((l) => {
      const price = cfg.SNACK_BAR.prices[l.traitKey];
      const spec = { grade:'S', position:l.position, name:l.name, story:l.story||'', level:progression.START_LEVEL, potentialStats:Object.assign({},l.potentialStats), traitKey:l.traitKey, wsStyle:l.position==='WS'?(l.wsStyle||'power'):null, legendId:l.id, price };
      return { legendId:l.id, price, owned:owned.has(l.id), athlete:shopLib.athleteInfo(shopLib.athleteFromSpec(spec,{id:'snack_preview',ownerId:'shop',createdAt:0}).athlete), _spec:spec };
    });
    const ds = me ? deepseaData(me) : {};
    const athlete = shopLib.athleteFromSpec(Object.assign({}, stagesLib.SHARK_REWARD, { potentialStats:Object.assign({},stagesLib.SHARK_REWARD.potentialStats) }), {id:'shark_preview',ownerId:'shop',createdAt:0}).athlete;
    return { from:ch.from, until:ch.until, now:t, period, items, mats:Object.assign({coral:0,pearl:0,scale:0,tooth:0},ds.mats||{}), recipe:cfg.SNACK_BAR.recipe, shark:{crafted:!!ds.crafted,athlete:shopLib.athleteInfo(athlete)}, matDefs:[{key:'coral',name:'산호 조각',stage:7,win:1,loss:0},{key:'pearl',name:'흑진주',stage:8,win:1,loss:0},{key:'scale',name:'심해 비늘',stage:9,win:1,loss:0},{key:'tooth',name:'샤크 이빨',stage:10,win:3,loss:1}] };
  }
  const publicSnack = (v) => Object.assign({},v,{items:v.items.map(({_spec,...it})=>it)});
  route('GET','/api/snack-bar',({req})=>publicSnack(snackView(optionalPlayer(req))));
  route('POST','/api/snack-bar/buy',({req,body})=>{
    const me=requirePlayer(req), v=snackView(me);
    if(v.period==='soon') throw new HttpError(409,'매점은 아직 열리지 않았어요.','snack_market_soon');
    if(v.period==='closed') throw new HttpError(409,'매점이 닫혔어요.','snack_market_closed');
    const it=v.items.find(x=>x.legendId===String(body.legendId||''));
    if(!it) throw bad('없는 선수예요.','bad_legend'); if(it.owned) throw new HttpError(409,'이미 가진 선수예요.','already_owned');
    if((me.currency||0)<it.price) throw new HttpError(409,'재화가 부족해요.','insufficient_funds');
    const spec=snackView(me).items.find(x=>x.legendId===it.legendId)._spec;
    const made=shopLib.athleteFromSpec(spec,{id:newId('ath'),ownerId:me.id,createdAt:now()}); if(made.error) throw new HttpError(500,'선수를 만들 수 없어요.','server');
    made.athlete.origin='snack'; const tx=recordTx(me,{amount:-it.price,kind:'athlete_purchase',athleteId:made.athlete.id,note:`매점 ${spec.name} 구매`});
    db.athletes.push(made.athlete); me.ownedAthleteIds=(me.ownedAthleteIds||[]).concat(made.athlete.id); store.save();
    return {athlete:athleteView(made.athlete),currency:me.currency||0,transaction:tx,market:publicSnack(snackView(me))};
  });
  route('POST','/api/snack-bar/craft',({req})=>{
    const me=requirePlayer(req), v=snackView(me);
    if(v.period==='soon') throw new HttpError(409,'매점은 아직 열리지 않았어요.','snack_market_soon');
    if(v.period==='closed') throw new HttpError(409,'매점이 닫혔어요.','snack_market_closed');
    if((me.deepsea && me.deepsea.crafted) || (me.ownedAthleteIds||[]).map(findAthlete).some(a=>a&&a.legendId==='shark')) throw new HttpError(409,'이미 조합했어요.','already_owned');
    for(const [k,n] of Object.entries(cfg.SNACK_BAR.recipe)) if((v.mats[k]||0)<n) throw new HttpError(409,'재료가 부족해요.','not_enough_materials');
    const made=shopLib.athleteFromSpec(Object.assign({},stagesLib.SHARK_REWARD,{potentialStats:Object.assign({},stagesLib.SHARK_REWARD.potentialStats)}),{id:newId('ath'),ownerId:me.id,createdAt:now()});
    if(made.error) throw new HttpError(500,'선수를 만들 수 없어요.','server'); made.athlete.origin='snack_craft';
    me.deepsea=me.deepsea||{mats:v.mats,crafted:false}; for(const [k,n] of Object.entries(cfg.SNACK_BAR.recipe)) me.deepsea.mats[k]-=n; me.deepsea.crafted=true;
    db.athletes.push(made.athlete); me.ownedAthleteIds=(me.ownedAthleteIds||[]).concat(made.athlete.id); store.save();
    return {athlete:athleteView(made.athlete),market:publicSnack(snackView(me))};
  });

  if (opts.testRoutes) {
    route('POST','/__test/skip',({req})=>{const me=requirePlayer(req),m=openStagesOf(me.id).find(x=>x.status==='playing');if(!m||!m.sim)throw new HttpError(404,'진행 중인 경기가 없어요.','no_match');m.sim.endsAt=now();store.save();return {ok:true,matchId:m.id};});
    route('GET','/__test/mats',({req,query})=>{const me=requirePlayer(req),mats=Object.assign({coral:0,pearl:0,scale:0,tooth:0},me.deepsea&&me.deepsea.mats||{});for(const k of Object.keys(mats)){const v=query.get(k);if(v!=null&&Number.isFinite(Number(v)))mats[k]=Math.max(0,Math.floor(Number(v)));}me.deepsea=Object.assign({crafted:false},me.deepsea||{},{mats});store.save();return {ok:true,mats:me.deepsea.mats};});
  }

  // 구매: 검증 → 재화 차감 + 거래 기록 → 선수 생성(소유권) → 산 슬롯 표시를 한 번에 처리합니다(await 없음).
  route('POST', '/api/shop/buy', ({ req, body }) => {
    const me = requirePlayer(req);
    const state = shopLib.stateOf(me, now());
    requireSameShop(state, body);
    const slot = Number(body.slot);
    if (!Number.isInteger(slot) || slot < 0 || slot >= cfg.SHOP.slots) throw bad('없는 슬롯이에요.', 'bad_slot');
    if (state.bought.includes(slot)) throw new HttpError(409, '이미 구매한 선수예요.', 'already_bought');
    const spec = shopLib.generateSlots({ userId: me.id, state, legends: db.legends, ownedLegendIds: ownedLegendIdsOf(me) })[slot];
    // 같은 상점의 다른 슬롯에서 이미 산 S급 캐릭터를 또 사는 것을 막아요.
    if (spec.legendId && ownedLegendIdsOf(me).has(spec.legendId)) throw new HttpError(409, '이미 가진 캐릭터예요.', 'already_owned');
    if ((me.currency || 0) < spec.price) throw new HttpError(409, '재화가 부족해요.', 'insufficient_funds');
    const made = shopLib.athleteFromSpec(spec, { id: newId('ath'), ownerId: me.id, createdAt: now() });
    if (made.error) throw new HttpError(500, '선수를 만들 수 없어요.', 'server');
    let tx;
    try {
      tx = recordTx(me, { amount: -spec.price, kind: 'athlete_purchase', athleteId: made.athlete.id, note: `${spec.grade}급 ${spec.name} 구매` });
    } catch (e) {
      if (e.code === 'insufficient_funds') throw new HttpError(409, '재화가 부족해요.', 'insufficient_funds');
      throw e;
    }
    db.athletes.push(made.athlete);
    me.ownedAthleteIds = (me.ownedAthleteIds || []).concat(made.athlete.id);
    const shop = currentShopState(me);
    shop.bought.push(slot);
    if (spec.legendId) shop.boughtLegends.push(spec.legendId);
    store.save();
    return { athlete: athleteView(made.athlete), currency: me.currency || 0, transaction: tx, shop: shopViewOf(me) };
  });

  // 새로고침: 같은 30분 안에서 n번째는 rerollBase × n. 슬롯이 전부 새로 나오고 구매 표시는 초기화돼요.
  route('POST', '/api/shop/reroll', ({ req, body }) => {
    const me = requirePlayer(req);
    const state = shopLib.stateOf(me, now());
    if (body.window !== undefined || body.rerolls !== undefined) requireSameShop(state, body);
    const cost = shopLib.rerollCost(state.rerolls);
    let tx;
    try {
      tx = recordTx(me, { amount: -cost, kind: 'shop_reroll', note: `상점 새로고침(${state.rerolls + 1}번째)` });
    } catch (e) {
      if (e.code === 'insufficient_funds') throw new HttpError(409, '재화가 부족해요.', 'insufficient_funds');
      throw e;
    }
    const shop = currentShopState(me);
    shop.rerolls += 1;
    shop.bought = [];
    shop.boughtLegends = [];
    store.save();
    return { currency: me.currency || 0, transaction: tx, shop: shopViewOf(me) };
  });

  // 방출(판매): 출전 덱에 있는 선수는 안 돼요. 선수 기록은 지우지 않고 소유자만 비워요(경기 기록·리플레이 보호).
  route('POST', '/api/me/athletes/:id/release', ({ req, params }) => {
    const me = requirePlayer(req);
    const a = findAthlete(params.id);
    if (!a || a.ownerId !== me.id || !(me.ownedAthleteIds || []).includes(a.id)) throw new HttpError(404, '본인 소유의 선수만 방출할 수 있어요.', 'no_athlete');
    if (me.lineup && athletesLib.POSITIONS.some((pos) => me.lineup[pos] === a.id)) throw new HttpError(409, '출전 덱에 있는 선수는 방출할 수 없어요. 먼저 덱에서 빼 주세요.', 'in_lineup');
    const price = shopLib.releasePrice(a.grade);
    const effortGained = economyLib.releaseEffort(a);
    const tx = recordTx(me, { amount: price, kind: 'athlete_release', athleteId: a.id, note: `${a.grade || '-'}급 ${a.name} 방출` });
    let effortTx = null;
    if (effortGained > 0) effortTx = recordTx(me, { unit: 'effort', amount: effortGained, kind: 'athlete_release_effort', athleteId: a.id, note: `${a.name} 방출 노력 환급` });
    a.releasedFrom = me.id;
    a.ownerId = null;
    a.releasedAt = now();
    me.ownedAthleteIds = (me.ownedAthleteIds || []).filter((id) => id !== a.id);
    store.save();
    return { ok: true, athleteId: a.id, refund: price, currency: me.currency || 0, effortGained, effort: me.effort || 0, transaction: tx, effortTransaction: effortTx };
  });

  // 경기 신청 → PIN 생성
  route('POST', '/api/matches', ({ req, body }) => {
    const me = requirePlayer(req);
    assertSPlus(me.id);
    const opp = findPlayer(body.opponentId);
    if (!opp || !opp.active) throw new HttpError(404, '상대를 찾을 수 없어요.', 'no_opponent');
    if (opp.id === me.id) throw bad('나 자신에게는 신청할 수 없어요.', 'self');
    const open = db.matches.filter(isOpen);
    if (open.some((m) => (m.a === me.id && m.b === opp.id) || (m.a === opp.id && m.b === me.id))) {
      throw new HttpError(409, '이 상대와 이미 진행 중인 경기가 있어요.', 'already_open');
    }
    if (open.filter((m) => m.a === me.id).length >= cfg.MAX_OPEN_MATCHES) {
      throw new HttpError(409, `동시에 만들 수 있는 경기는 ${cfg.MAX_OPEN_MATCHES}개까지예요.`, 'too_many');
    }
    // PvP는 한 번에 한 상대만(12/13 Song 요청): 나든 상대든 진행 중인(신청·대기·경기 중) PvP가 있으면 새로 못 걸어요.
    const isPvp = (m) => !m.stage && !m.practice && !m.rbot && !isAnyBot(m.a) && !isAnyBot(m.b);
    const pvpOf = (pid) => open.find((m) => isPvp(m) && (m.a === pid || m.b === pid));
    const mine = pvpOneAtATime ? pvpOf(me.id) : null;
    if (mine) {
      const err = new HttpError(409, `PvP는 한 번에 한 명하고만 할 수 있어요. ${nameOf(mine.a === me.id ? mine.b : mine.a)}님과의 경기를 먼저 끝내거나 취소하세요.`, 'pvp_busy');
      err.extra = { matchId: mine.id };
      throw err;
    }
    if (pvpOneAtATime && pvpOf(opp.id)) throw new HttpError(409, `${opp.name}님은 지금 다른 PvP 경기 중이에요. 끝나면 다시 신청해 주세요.`, 'opponent_busy');
    const kind = allowManual && body.kind === 'manual' ? 'manual' : 'volley';
    const m = { id: newId('m'), kind, a: me.id, b: opp.id, pin: makePin(), status: 'waiting', createdAt: now(), attempts: 0 };
    // 자동 수락 계정(관리자가 지정한 테스트 상대)은 PIN 입력 없이 바로 입장한 것으로 처리합니다.
    if (opp.autoAccept || noMatchPin) { m.status = 'playing'; m.joinedAt = now(); m.autoJoined = true; }
    db.matches.push(m);
    store.save();
    return { match: matchView(m, me.id) };
  });

  // 연습 경기(혼자 하기): 고정 임시 팀과 바로 경기를 시작해요. ELO·재화는 그대로, 경험치와 절반의 노력만 받아요.
  route('GET', '/api/practice', ({ req }) => {
    requirePlayer(req);
    return { teams: practiceLib.list(), effort: { win: cfg.EFFORT.practiceWin, loss: cfg.EFFORT.practiceLoss } };
  });
  route('POST', '/api/practice', ({ req, body }) => {
    const me = requirePlayer(req);
    assertSPlus(me.id);
    if (!allowVirtualPvp) virtualOff();
    const team = practiceLib.getTeam(String(body.teamId == null ? '' : body.teamId));
    if (!team) throw new HttpError(404, '연습 상대를 찾을 수 없어요.', 'no_practice_team');
    const open = db.matches.filter(isOpen);
    if (open.filter((m) => m.a === me.id).length >= cfg.MAX_OPEN_MATCHES) {
      throw new HttpError(409, `동시에 만들 수 있는 경기는 ${cfg.MAX_OPEN_MATCHES}개까지예요.`, 'too_many');
    }
    const m = { id: newId('m'), kind: 'volley', practice: team.id, a: me.id, b: team.botId, status: 'playing', createdAt: now(), joinedAt: now(), autoJoined: true, attempts: 0 };
    db.matches.push(m);
    startVolley(m);
    store.save();
    return { match: matchView(m, me.id) };
  });

  // 랭크 가상 상대(혼자 ELO 올리기): 점수가 고정된 가상 팀과 바로 경기. 내 ELO·재화·노력은 보통 경기와 같고,
  // 세부 티어가 4단계 이상 차이나면 점수·재화가 줄어요. 가상 팀은 순위·프로필·상대 전적에 나오지 않아요.
  route('GET', '/api/ranked-bot', ({ req }) => {
    const me = requirePlayer(req);
    const lg = computeNow();
    const row = lg.ranking.find((r) => r.playerId === me.id);
    const myRating = row ? row.rating : cfg.START_RATING;
    return {
      myRating,
      myTier: league.tierOf(myRating, cfg.TIERS, cfg.TIER_DIVISIONS),
      tierGap: cfg.TIER_GAP,
      bots: botsLib.list().map((b) => Object.assign({}, b, {
        tier: league.tierOf(b.rating, cfg.TIERS, cfg.TIER_DIVISIONS),
        gap: league.isTierGap(myRating, b.rating, cfg), // 지금 내 점수로는 점수·재화가 줄어드는 상대인지
      })),
    };
  });
  route('POST', '/api/ranked-bot', ({ req, body }) => {
    const me = requirePlayer(req);
    assertSPlus(me.id);
    if (!allowVirtualPvp) virtualOff();
    const team = botsLib.getBot(String(body.botId == null ? '' : body.botId));
    if (!team) throw new HttpError(404, '랭크 가상 상대를 찾을 수 없어요.', 'no_ranked_bot');
    const open = db.matches.filter(isOpen);
    if (open.filter((m) => m.a === me.id).length >= cfg.MAX_OPEN_MATCHES) {
      throw new HttpError(409, `동시에 만들 수 있는 경기는 ${cfg.MAX_OPEN_MATCHES}개까지예요.`, 'too_many');
    }
    const m = { id: newId('m'), kind: 'volley', rbot: team.id, a: me.id, b: team.botId, status: 'playing', createdAt: now(), joinedAt: now(), autoJoined: true, attempts: 0 };
    db.matches.push(m);
    startVolley(m);
    store.save();
    return { match: matchView(m, me.id) };
  });

  // 스테이지(12/12): 내 진행 상황과 도전. 스테이지 경기는 ELO·순위와 상관없고, 한 번에 하나만 진행할 수 있어요.
  route('GET', '/api/stages', ({ req }) => {
    const me = requirePlayer(req);
    const cleared = stageClearsOf(me.id);
    const active = openStageMatchOf(me.id);
    const replays = openStageReplaysOf(me.id);
    const stageView = (m) => Object.assign(matchView(m, me.id), { stageName: stageOfMatch(m) ? stageOfMatch(m).team.name : null });
    const chapters = stagesLib.view(cleared, now());
    const live = stagesLib.STAGES.filter((s) => !stagesLib.isRetired(s)); // (12/15) 끝난 도깨비 리그는 빼요
    const total = live.length;
    const current = live.filter((s) => stagesLib.statusOf(s, cleared) === 'open').map((s) => s.id);
    const ds = deepseaData(me), mats = ds.mats;
    const matDefs = [{key:'coral',name:'산호 조각',stage:7,win:1,loss:0},{key:'pearl',name:'흑진주',stage:8,win:1,loss:0},{key:'scale',name:'심해 비늘',stage:9,win:1,loss:0},{key:'tooth',name:'샤크 이빨',stage:10,win:3,loss:1}];
    return {
      chapters, cleared: cleared.size, total, open: current, now: now(),
      deepsea: { mats, recipe: cfg.SNACK_BAR.recipe, matDefs, crafted: ds.crafted },
      active: active ? stageView(active) : null, // 첫 클리어 도전(1개)
      replays: replays.map(stageView), // 깬 스테이지 다시 하기(최대 replayMax개)
      replayMax: STAGE_REPLAY_MAX,
      replay: { currencyRateMin: stagesLib.REPLAY.currencyRateMin, currencyRateMax: stagesLib.REPLAY.currencyRateMax, effortWin: stagesLib.REPLAY.effortWin, effortRate: stagesLib.REPLAY.effortRate, effortLoss: stagesLib.REPLAY.effortLoss },
    };
  });
  route('POST', '/api/stages/:id/start', ({ req, params }) => {
    const me = requirePlayer(req);
    assertSPlus(me.id);
    const day = stageToday();
    const st = stagesLib.stageFor(params.id, day); // 정복자는 오늘의 팀
    if (!st) throw new HttpError(404, '스테이지를 찾을 수 없어요.', 'no_stage');
    const cleared = stageClearsOf(me.id, undefined, day);
    if (!stagesLib.isUnlocked(st, cleared)) throw new HttpError(403, '아직 열리지 않은 스테이지예요.', 'stage_locked');
    const period = stagesLib.periodState(st, now()); // 스페셜 스테이지(코스믹 리그) 운영 기간, 끝난 리그(도깨비)는 closed
    if (period === 'soon') throw new HttpError(403, '아직 열리지 않은 스페셜 스테이지예요.', 'special_soon');
    if (period === 'closed') throw new HttpError(403, '스페셜 스테이지 기간이 끝났어요.', 'special_closed');
    const replay = cleared.has(st.id); // 이미 깬 스테이지면 '다시 하기'(동시에 여러 개 가능)
    if (replay) {
      const reps = openStageReplaysOf(me.id);
      if (reps.length >= STAGE_REPLAY_MAX) {
        const err = new HttpError(409, `깬 스테이지는 동시에 ${STAGE_REPLAY_MAX}경기까지 할 수 있어요. 하나가 끝나면 다시 도전하세요.`, 'stage_replay_full');
        err.extra = { matchIds: reps.map((m) => m.id) };
        throw err;
      }
    } else {
      const active = openStageMatchOf(me.id);
      if (active) {
        const err = new HttpError(409, '새 스테이지 도전은 한 번에 하나예요. 진행 중인 도전이 끝나면 다음 스테이지에 도전할 수 있어요.', 'stage_in_progress');
        err.extra = { matchId: active.id };
        throw err;
      }
    }
    const open = db.matches.filter(isOpen);
    if (open.filter((m) => m.a === me.id).length >= cfg.MAX_OPEN_MATCHES) {
      throw new HttpError(409, `동시에 만들 수 있는 경기는 ${cfg.MAX_OPEN_MATCHES}개까지예요.`, 'too_many');
    }
    const m = { id: newId('m'), kind: 'volley', stage: st.id, stageDay: st.daily ? day : undefined, stageReplay: replay || undefined, a: me.id, b: st.team.botId, status: 'playing', createdAt: now(), joinedAt: now(), autoJoined: true, attempts: 0 };
    db.matches.push(m);
    startVolley(m);
    store.save();
    return { match: matchView(m, me.id), firstClear: !replay };
  });

  function loadMatch(id) {
    const m = db.matches.find((x) => x.id === id);
    if (!m) throw new HttpError(404, '경기를 찾을 수 없어요.', 'no_match');
    return m;
  }

  // 상대가 PIN을 입력해 입장
  route('POST', '/api/matches/:id/join', ({ req, params, body }) => {
    const me = requirePlayer(req);
    assertSPlus(me.id);
    const m = loadMatch(params.id);
    if (m.b !== me.id) throw new HttpError(403, '이 경기를 신청받은 사람만 입장할 수 있어요.', 'not_opponent');
    if (m.status !== 'waiting') throw new HttpError(409, '입장할 수 없는 경기예요. (이미 시작됐거나 끝났어요)', 'not_waiting');
    const pin = String(body.pin == null ? '' : body.pin).trim();
    if (pin !== m.pin) {
      m.attempts = (m.attempts || 0) + 1;
      const left = cfg.PIN_MAX_ATTEMPTS - m.attempts;
      if (left <= 0) {
        m.status = 'cancelled';
        m.cancelReason = 'pin_locked';
        store.save();
        throw new HttpError(403, 'PIN을 너무 많이 틀려서 경기가 취소됐어요. 상대에게 다시 신청해 달라고 하세요.', 'pin_locked');
      }
      store.save();
      const err = new HttpError(403, `PIN이 맞지 않아요. (${left}번 남았어요)`, 'bad_pin');
      err.extra = { attemptsLeft: left };
      throw err;
    }
    m.status = 'playing';
    m.joinedAt = now();
    store.save();
    return { match: matchView(m, me.id) };
  });

  // 경기를 시작한 사람이 승패를 입력 → 즉시 ELO 반영
  route('POST', '/api/matches/:id/result', ({ req, params, body }) => {
    const me = requirePlayer(req);
    const m = loadMatch(params.id);
    if (m.a !== me.id) throw new HttpError(403, '경기를 시작한 사람만 결과를 입력할 수 있어요.', 'not_starter');
    if (kindOf(m) !== 'manual') throw new HttpError(409, '배구 경기는 시뮬레이션이 결과를 정해요. "경기 시작"을 눌러 주세요.', 'sim_only');
    if (m.status !== 'playing') throw new HttpError(409, '결과를 입력할 수 있는 상태가 아니에요.', 'not_playing');
    if (body.winnerId !== m.a && body.winnerId !== m.b) throw bad('승자는 이 경기의 두 사람 중 한 명이어야 해요.', 'bad_winner');
    m.status = 'done';
    m.winnerId = body.winnerId;
    m.finishedAt = now();
    store.save();
    const lg = computeNow();
    const pm = lg.perMatch.get(m.id);
    const won = pm.winnerId === me.id;
    return {
      matchId: m.id, winnerId: pm.winnerId, delta: pm.delta, loss: pm.loss,
      you: { won, delta: won ? pm.delta : -pm.loss, rating: won ? pm.winnerBefore + pm.delta : pm.loserBefore - pm.loss },
    };
  });

  // 경기를 시작한 사람이 "경기 시작"을 누르면 서버가 경기를 한 번에 계산합니다.
  // 결과(승자)는 이때 정해지지만, 점수 반영과 공개는 경기가 끝나는 시각에 이뤄집니다.
  route('POST', '/api/matches/:id/start', ({ req, params }) => {
    const me = requirePlayer(req);
    const m = loadMatch(params.id);
    if (m.a !== me.id) throw new HttpError(403, '경기를 시작한 사람만 경기를 시작할 수 있어요.', 'not_starter');
    if (kindOf(m) !== 'volley') throw new HttpError(409, '시뮬레이션 경기가 아니에요.', 'not_volley');
    if (m.status !== 'playing') throw new HttpError(409, '상대가 PIN으로 입장한 뒤에 시작할 수 있어요.', 'not_playing');
    if (m.sim) throw new HttpError(409, '이미 시작된 경기예요.', 'already_started');
    assertSPlus(m.a); assertSPlus(m.b, '상대 팀');
    startVolley(m);
    store.save();
    return { match: matchView(m, me.id) };
  });

  // 내가 신청했고 상대가 입장해서 시작만 기다리는 배구 경기를 한 번에 모두 시작해요.
  route('POST', '/api/matches/start-all', ({ req }) => {
    const me = requirePlayer(req);
    const ready = db.matches.filter((m) => m.a === me.id && m.status === 'playing' && !m.sim && kindOf(m) === 'volley' && !sPlusOver(m.a) && !sPlusOver(m.b));
    for (const m of ready) startVolley(m);
    if (ready.length) store.save();
    return { started: ready.length, matches: ready.map((m) => matchView(m, me.id)) };
  });

  // 배구 경기 한 판을 계산해 m.sim과 영상 파일을 만들어요(저장은 부르는 쪽에서).
  function startVolley(m) {
    const seed = crypto.randomInt(1, 2 ** 31);
    const rosters = [rosterOf(m.a), rosterOf(m.b)];
    const tactics = [tacticOfUser(m.a), tacticOfUser(m.b)];
    const traits = [traitsOfUser(m.a), traitsOfUser(m.b)];
    const styles = [styleOfUser(m.a), styleOfUser(m.b)];
    // 스테이지 짧은 경기(낮은 티어 5점 내기 등): 규칙 덮어쓰기를 m.sim.rules와 영상 파일에 함께 저장해 다시 계산할 때도 같게 해요.
    const rules = m.stage ? stagesLib.rulesOf(stageOfMatch(m)) : null;
    const res = volley.simulateMatch({ seed, rosters, tactics, traits, styles, cfg: rules ? { rules } : undefined });
    const startAt = now() + cfg.SIM_START_DELAY_MS;
    // 경기 보상 계산에 쓸 스냅샷: 시작 시점의 ELO와 출전 선수 ID(결과가 끝난 뒤 ELO/소유권이 바뀌어도 영향받지 않게).
    const lg = computeNow();
    const botTeam = m.practice ? practiceLib.getTeam(m.practice) : m.rbot ? botsLib.getBot(m.rbot) : m.stage ? stageOfMatch(m).team : null; // 연습/랭크 가상 경기의 B편(선수가 아니라 고정 팀)
    // 랭크 가상 상대는 고정 점수를 상대 점수로 씁니다(연습 상대는 점수 없음).
    const eloSnapshot = { a: lg.stats.get(m.a).rating, b: m.rbot ? botTeam.rating : botTeam ? null : lg.stats.get(m.b).rating };
    const lineupA = findPlayer(m.a).lineup, lineupB = botTeam ? null : findPlayer(m.b).lineup;
    const lineup = { a: lineupA ? Object.assign({}, lineupA) : null, b: lineupB ? Object.assign({}, lineupB) : null };
    // 출전 선수 이름·레벨 스냅샷(중계 화면 표시용). 나중에 선수가 팔리거나 레벨이 올라도 이 경기에선 그대로 보여요.
    const athletesInfo = { a: lineupInfoOf(lineup.a), b: botTeam ? JSON.parse(JSON.stringify(botTeam.info)) : lineupInfoOf(lineup.b) };
    const usageByTeam = athletesLib.usageFromEvents(res.events);
    const usage = { a: {}, b: {} };
    for (const pos of athletesLib.POSITIONS) { usage.a[pos] = usageByTeam['0' + pos] || athletesLib.emptyUsage(); usage.b[pos] = usageByTeam['1' + pos] || athletesLib.emptyUsage(); }
    m.sim = { seed, usage, version: res.version, rosters, startAt, durationMs: res.durationMs, playMs: presentation.presentationMs(res.events, res.durationMs), endsAt: 0, sets: res.sets.map((s) => s.score), eloSnapshot, lineup, athletesInfo, contrib: res.contrib, tactics, traits, styles, mvp: res.mvp, highlights: res.highlights };
    m.sim.endsAt = startAt + m.sim.playMs; // (12/14) 슬로우·컷신·히트스탑을 넣은 연출 시간표로 끝 시각을 정해요(중계가 배속 없이 서버와 같은 박자)
    if (rules) m.sim.rules = rules;
    m.winnerId = res.winner === 0 ? m.a : m.b;
    liveEvents.set(m.id, res.events);
  }

  // 경기 영상(이벤트 목록). 누구나 볼 수 있어요. 클라이언트는 serverNow로 시계를 맞춰 같은 장면을 재생합니다.
  route('GET', '/api/matches/:id/replay', ({ params }) => {
    const m = loadMatch(params.id);
    if (!m.sim) throw new HttpError(404, '아직 시작되지 않은 경기예요.', 'no_replay');
    // (12/13) 다시 보기는 없어졌어요: 중계 중인 경기만 볼 수 있어요.
    if (now() > m.sim.endsAt + WATCH_GRACE_MS || !m.sim.rosters) throw new HttpError(410, '끝난 경기는 다시 볼 수 없어요. 결과는 경기 화면과 전적에서 확인하세요.', 'replay_removed');
    let events = liveEvents.get(m.id);
    if (!events) { // 서버가 다시 켜졌으면 시드로 똑같이 복원해서 끝날 때까지 메모리에 둬요
      events = volley.simulateMatch({ seed: m.sim.seed, rosters: m.sim.rosters, tactics: m.sim.tactics, traits: m.sim.traits, styles: m.sim.styles, cfg: m.sim.rules ? { rules: m.sim.rules } : undefined }).events;
      liveEvents.set(m.id, events);
    }
    const finished = now() >= m.sim.endsAt;
    return {
      serverNow: now(),
      match: {
        practice: m.practice || null, rbot: m.rbot || null, stage: m.stage || null, id: m.id, aId: m.a, bId: m.b, aName: nameOf(m.a), bName: nameOf(m.b),
        startAt: m.sim.startAt, endsAt: m.sim.endsAt, durationMs: m.sim.durationMs, finished,
        winnerId: finished ? m.winnerId : null, status: m.status,
      },
      // 출전 선수 이름·레벨(BLUE, RED 순서). 스냅샷이 없는 예전 경기는 출전 선수 ID로 지금 정보를 찾아요.
      athletes: [m.sim.athletesInfo ? m.sim.athletesInfo.a : lineupInfoOf(m.sim.lineup && m.sim.lineup.a), m.sim.athletesInfo ? m.sim.athletesInfo.b : lineupInfoOf(m.sim.lineup && m.sim.lineup.b)],
      events,
    };
  });

  // 경기 결과 화면(출전한 두 사람만): 승패, 최종 점수, ELO 변동, 획득 재화, 내 선수별 기여도·경험치·레벨 변화.
  // 모든 수치는 서버가 경기 종료 시 확정해 저장한 값(거래 내역·지급 내역)에서 읽어 옵니다.
  route('GET', '/api/matches/:id/summary', ({ req, params }) => {
    const me = requirePlayer(req);
    const m = loadMatch(params.id);
    if (m.a !== me.id && m.b !== me.id) throw new HttpError(403, '이 경기에 출전한 사람만 볼 수 있어요.', 'not_participant');
    if (!m.sim) throw new HttpError(404, '아직 시작되지 않은 경기예요.', 'no_replay');
    const side = m.a === me.id ? 'a' : 'b';
    if (m.status === 'void') return { matchId: m.id, finished: true, voided: true };
    if (m.status !== 'done') return { matchId: m.id, finished: false };
    const lg = computeNow();
    const pm = lg.perMatch.get(m.id);
    const won = m.winnerId === me.id;
    const sets = m.sim.sets || [];
    const last = sets[sets.length - 1] || [0, 0];
    const score = side === 'a' ? [last[0], last[1]] : [last[1], last[0]];
    const reward = db.transactions
      .filter((t) => t.matchId === m.id && t.userId === me.id && (t.kind === 'match_win_reward' || t.kind === 'match_loss_reward' || t.kind === 'stage_reward') && !t.reversedByTxId)
      .reduce((s, t) => s + t.amount, 0);
    const effortOf = (uid) => db.transactions
      .filter((t) => t.matchId === m.id && t.userId === uid && t.kind === 'match_effort' && !t.reversedByTxId)
      .reduce((s, t) => s + t.amount, 0);
    const players = Object.entries(m.growthLog || {})
      .filter(([, g]) => g.side === side)
      .map(([athleteId, g]) => {
        // 한계 돌파: 이번 경기로 늘어난 기록(gain)과 지금 진행 상태. becameReady = 이번 경기로 기준에 처음 닿았는지.
        const a = findAthlete(athleteId);
        const lb = a ? athletesLib.limitBreakView(a) : null;
        const ug = g.usageGain || null;
        const gain = ug ? (g.pos === 'WS' ? ug.spikes : g.pos === 'S' ? ug.sets : (ug.digs || 0) + (ug.receives || 0)) || 0 : 0;
        const limitBreak = lb ? { label: lb.label, count: lb.count, need: lb.need, eligible: lb.eligible, ready: lb.ready, done: lb.done, becameReady: lb.ready && lb.count - gain < lb.need } : null;
        return { athleteId, pos: g.pos, name: g.name, contrib: g.contrib, exp: g.exp, levelBefore: g.levelBefore, levelAfter: g.levelAfter, levelsGained: g.levelsGained, usageGain: ug, gain, limitBreak };
      })
      .sort((x, y) => athletesLib.POSITIONS.indexOf(x.pos) - athletesLib.POSITIONS.indexOf(y.pos));
    let elo = null;
    if (pm) elo = { delta: won ? pm.delta : -pm.loss, ratingAfter: won ? pm.winnerBefore + pm.delta : pm.loserBefore - pm.loss };
    // 경기 MVP(있으면): 선수 이름은 출전 스냅샷에서 찾아요. mine = 내 팀 선수인지
    let mvp = null;
    if (m.sim.mvp) {
      const mvSide = m.sim.mvp.team === 0 ? 'a' : 'b';
      const info = m.sim.athletesInfo && m.sim.athletesInfo[mvSide] ? m.sim.athletesInfo[mvSide][m.sim.mvp.pos] : null;
      mvp = { pos: m.sim.mvp.pos, contrib: m.sim.mvp.contrib, name: info && info.name ? info.name : null, mine: mvSide === side };
    }
    const tierGap = pm ? !!pm.gap : !!(m.sim.eloSnapshot && m.sim.eloSnapshot.b != null && league.isTierGap(m.sim.eloSnapshot.a, m.sim.eloSnapshot.b, cfg));
    // 스테이지: 첫 클리어였는지, 이번에 새로 열린 스테이지(이 경기 전까지 깬 것 기준)
    let stage = null;
    if (m.stage && stagesLib.getStage(m.stage)) {
      const st = stageOfMatch(m);
      const before = stageClearsOf(m.a, m.id, m.stageDay != null ? m.stageDay : stageToday());
      const unlocked = m.stageFirst ? stagesLib.unlockedBy(st.id, before, m.stageDay).map((s) => ({ id: s.id, name: s.team.name, chapter: s.chapter })) : [];
      const ch = stagesLib.CHAPTERS.find((c) => c.id === st.chapter);
      const rewardAth = m.stageAthleteId ? findAthlete(m.stageAthleteId) : null;
      stage = { id: st.id, no: st.no, step: st.step, name: st.team.name, chapter: st.chapter, chapterName: ch ? ch.name : '', special: st.special, boss: st.boss, final: st.final, firstClear: !!m.stageFirst, unlocked, rewardAthlete: rewardAth ? { id: rewardAth.id, name: rewardAth.name, grade: rewardAth.grade, level: rewardAth.level, position: rewardAth.position } : null, materials: m.stageMaterial ? [{ key:m.stageMaterial.key, name:m.stageMaterial.name, n:m.stageMaterial.n }] : [] };
    }
    return { matchId: m.id, finished: true, practice: m.practice || null, rbot: m.rbot || null, stage, tierGap, won, score, sets, elo, reward, effort: effortOf(me.id), opponentEffort: effortOf(side === 'a' ? m.b : m.a), players, opponentName: nameOf(side === 'a' ? m.b : m.a), mvp, tactic: m.sim.tactics ? m.sim.tactics[side === 'a' ? 0 : 1] : null };
  });

  // 취소(시작한 사람) / 거절(신청받은 사람, 입장 전)
  route('POST', '/api/matches/:id/cancel', ({ req, params }) => {
    const me = requirePlayer(req);
    const m = loadMatch(params.id);
    if (m.sim && m.status === 'playing' && m.a === me.id) throw new HttpError(409, '이미 시작된 경기는 취소할 수 없어요.', 'already_started');
    const canStarter = m.a === me.id && isOpen(m);
    const canOpponent = m.b === me.id && m.status === 'waiting';
    if (!canStarter && !canOpponent) throw new HttpError(403, '취소할 수 없는 경기예요.', 'cannot_cancel');
    m.status = 'cancelled';
    m.cancelReason = canStarter ? 'starter' : 'declined';
    store.save();
    return { ok: true };
  });

  /* ---------------- 관리자 ---------------- */
  route('POST', '/api/admin/login', ({ req, body }) => {
    const ip = clientIp(req);
    const f = adminFailures.get(ip);
    if (f && f.n >= 10 && now() < f.reset) throw new HttpError(429, '시도가 너무 많아요. 잠시 뒤에 다시 해 주세요.', 'rate_limited');
    if (!safeEqual(body.password == null ? '' : body.password, adminPassword)) {
      const cur = f && now() < f.reset ? f : { n: 0, reset: now() + 10 * 60 * 1000 };
      cur.n += 1;
      adminFailures.set(ip, cur);
      throw new HttpError(403, '관리자 비밀번호가 맞지 않아요.', 'bad_admin');
    }
    adminFailures.delete(ip);
    const token = newToken();
    adminTokens.set(token, now() + 12 * 60 * 60 * 1000);
    return { adminToken: token };
  });

  route('GET', '/api/admin/overview', ({ req }) => {
    requireAdmin(req);
    const lg = computeNow();
    const stat = (id) => lg.stats.get(id);
    return {
      players: db.players.map((p) => ({
        id: p.id, name: p.name, active: p.active, createdAt: p.createdAt,
        rating: stat(p.id).rating, games: stat(p.id).w + stat(p.id).l,
        roster: rosterOf(p.id), currency: p.currency || 0, effort: p.effort || 0, athleteCount: (p.ownedAthleteIds || []).length,
        hasPin: !!p.pinHash, mustChangePin: !!p.mustChangePin, autoAccept: !!p.autoAccept,
      })),
      open: db.matches.filter(isOpen).sort((x, y) => y.createdAt - x.createdAt)
        .map((m) => ({ id: m.id, status: m.status, aName: nameOf(m.a), bName: nameOf(m.b), createdAt: m.createdAt })),
      done: db.matches.filter((m) => m.status === 'done' && lg.perMatch.has(m.id))
        .sort((x, y) => y.finishedAt - x.finishedAt).slice(0, 50)
        .map((m) => Object.assign(doneView(lg, m), { aId: m.a, bId: m.b, aName: nameOf(m.a), bName: nameOf(m.b) })),
      // 연습 경기는 순위·기록에 없으니 관리자가 무효 처리할 수 있게 따로 보여 줘요.
      practice: db.matches.filter((m) => m.practice && (m.status === 'done' || isOpen(m))).sort((x, y) => y.createdAt - x.createdAt).slice(0, 30)
        .map((m) => ({ id: m.id, status: m.status, practice: m.practice, aName: nameOf(m.a), bName: nameOf(m.b), winnerId: m.status === 'done' ? m.winnerId : null, createdAt: m.createdAt })),
    };
  });

  function nameTaken(name, exceptId) {
    const k = nameKey(name);
    return db.players.some((p) => p.id !== exceptId && nameKey(p.name) === k);
  }

  route('POST', '/api/admin/players', ({ req, body }) => {
    requireAdmin(req);
    const name = cleanName(body.name);
    if (nameTaken(name)) throw new HttpError(409, '같은 이름의 선수가 이미 있어요.', 'name_taken');
    let roster;
    if (body.roster !== undefined) {
      const r = volley.normalizeRoster(body.roster);
      if (r.error) throw bad(r.error, 'bad_roster');
      roster = r.roster;
    }
    const p = createPlayerAccount(name, { roster, autoAccept: !!body.autoAccept });
    const tempPin = makeLoginPin();
    p.pinHash = auth.hashPin(tempPin);
    p.mustChangePin = true;
    db.players.push(p);
    store.save();
    return { player: playerView(p), tempPin };
  });

  route('PATCH', '/api/admin/players/:id', ({ req, params, body }) => {
    requireAdmin(req);
    const p = findPlayer(params.id);
    if (!p) throw new HttpError(404, '선수를 찾을 수 없어요.', 'no_player');
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if (nameTaken(name, p.id)) throw new HttpError(409, '같은 이름의 선수가 이미 있어요.', 'name_taken');
      p.name = name;
    }
    if (body.roster !== undefined) {
      const r = volley.normalizeRoster(body.roster);
      if (r.error) throw bad(r.error, 'bad_roster');
      // 선수단(S/L/WS)의 잠재능력치를 바로 바꿉니다. 현재 능력치는 선수 레벨에 따라 그 비율만큼 반영돼요(최고 레벨이면 그대로).
      // 이미 진행 중인 경기는 시작할 때 떠 놓은 스냅샷을 쓰므로 영향이 없어요.
      if (!p.lineup) throw new HttpError(409, '이 사용자는 아직 선수단이 없어요.', 'no_lineup');
      for (const pos of athletesLib.POSITIONS) {
        const a = findAthlete(p.lineup[pos]);
        if (a) a.potentialStats = r.roster[pos];
      }
    }
    if (body.autoAccept !== undefined) p.autoAccept = !!body.autoAccept; // 테스트 상대: 경기 신청을 자동으로 수락
    if (body.active !== undefined) {
      p.active = !!body.active;
      if (!p.active) { // 비활성화하면 그 선수의 접속도 끊고, 열려 있던 경기는 취소합니다.
        dropSessionsOf(p.id);
        for (const m of db.matches) if (isOpen(m) && (m.a === p.id || m.b === p.id)) { m.status = 'cancelled'; m.cancelReason = 'player_inactive'; }
      }
    }
    store.save();
    return { player: playerView(p) };
  });

  // 임시 PIN을 (다시) 발급합니다. 계정을 못 찾거나 PIN을 잊었을 때, 또는 최초 도입 때 씁니다.
  // 평문 PIN은 이 응답에만 담겨 나가고 저장되지 않으니, 관리자가 바로 복사해 전달해야 해요.
  route('POST', '/api/admin/players/:id/reset-pin', ({ req, params }) => {
    requireAdmin(req);
    const p = findPlayer(params.id);
    if (!p) throw new HttpError(404, '선수를 찾을 수 없어요.', 'no_player');
    const tempPin = makeLoginPin();
    p.pinHash = auth.hashPin(tempPin);
    p.mustChangePin = true;
    clearPinFailures(p.id);
    dropSessionsOf(p.id); // 새 PIN을 받은 사람만 다시 들어오도록, 기존 접속은 끊습니다.
    store.save();
    return { player: playerView(p), tempPin };
  });

  // 아직 PIN이 없는 사용자 전원(또는 ids로 지정한 사용자들)에게 임시 PIN을 한 번에 발급합니다.
  route('POST', '/api/admin/players/issue-pins', ({ req, body }) => {
    requireAdmin(req);
    const ids = Array.isArray(body.ids) && body.ids.length ? new Set(body.ids) : null;
    const targets = db.players.filter((p) => (ids ? ids.has(p.id) : !p.pinHash));
    const issued = targets.map((p) => {
      const tempPin = makeLoginPin();
      p.pinHash = auth.hashPin(tempPin);
      p.mustChangePin = true;
      clearPinFailures(p.id);
      dropSessionsOf(p.id);
      return { id: p.id, name: p.name, tempPin };
    });
    if (issued.length) store.save();
    return { issued };
  });

  route('POST', '/api/admin/matches/:id/winner', ({ req, params, body }) => {
    requireAdmin(req);
    const m = loadMatch(params.id);
    if (m.status !== 'done') throw new HttpError(409, '끝난 경기만 승자를 바꿀 수 있어요.', 'not_done');
    if (body.winnerId !== m.a && body.winnerId !== m.b) throw bad('승자는 이 경기의 두 사람 중 한 명이어야 해요.', 'bad_winner');
    if (body.winnerId !== m.winnerId) {
      reverseMatchEconomy(m); // 예전 승자 기준 보상을 되돌리고
      m.winnerId = body.winnerId;
      applyMatchEconomy(m); // 새 승자 기준으로 다시 지급
    }
    m.correctedAt = now();
    store.save();
    return { ok: true };
  });

  route('POST', '/api/admin/matches/:id/void', ({ req, params }) => {
    requireAdmin(req);
    const m = loadMatch(params.id);
    if (m.status !== 'done') throw new HttpError(409, '끝난 경기만 무효로 할 수 있어요.', 'not_done');
    reverseMatchEconomy(m); // 지급됐던 보상을 되돌림(경기 자체는 ELO 계산에서도 자동으로 제외됨)
    reverseMatchGrowth(m); // 지급됐던 경험치/레벨도 지급 직전 상태로 되돌림
    m.status = 'void';
    m.voidedAt = now();
    store.save();
    return { ok: true };
  });

  // 관리자가 재화를 지급(양수)하거나 차감(음수)합니다. 차감 시 잔액이 0 밑으로 내려가면 거부합니다.
  route('POST', '/api/admin/players/:id/currency', ({ req, params, body }) => {
    requireAdmin(req);
    const p = findPlayer(params.id);
    if (!p) throw new HttpError(404, '선수를 찾을 수 없어요.', 'no_player');
    const amount = Math.round(Number(body.amount));
    if (!Number.isFinite(amount) || amount === 0) throw bad('0이 아닌 숫자를 입력하세요.', 'bad_amount');
    const isEffort = body.unit === 'effort';
    let tx;
    try {
      tx = recordTx(p, { unit: isEffort ? 'effort' : undefined, amount, kind: amount > 0 ? 'admin_grant' : 'admin_deduct', note: body.note ? String(body.note).slice(0, 200) : null });
    } catch (e) {
      if (e.code === 'insufficient_funds' || e.code === 'insufficient_effort') throw new HttpError(409, '차감 후 잔액이 0보다 작아질 수 없어요.', e.code);
      throw e;
    }
    store.save();
    return { player: playerView(p), transaction: tx };
  });

  // 특정 사용자의 최근 거래 내역(최신순)을 봅니다.
  route('GET', '/api/admin/players/:id/transactions', ({ req, params }) => {
    requireAdmin(req);
    const p = findPlayer(params.id);
    if (!p) throw new HttpError(404, '선수를 찾을 수 없어요.', 'no_player');
    const txs = db.transactions.filter((t) => t.userId === p.id).sort((x, y) => y.at - x.at).slice(0, 100);
    return { transactions: txs };
  });

  // 특정 사용자가 보유한 선수 목록(구매·소유 현황 확인용).
  route('GET', '/api/admin/players/:id/athletes', ({ req, params }) => {
    requireAdmin(req);
    const p = findPlayer(params.id);
    if (!p) throw new HttpError(404, '선수를 찾을 수 없어요.', 'no_player');
    return { athletes: (p.ownedAthleteIds || []).map(findAthlete).filter(Boolean).map(athleteView), lineup: p.lineup || null };
  });

  // 관리자가 S급 캐릭터 풀의 캐릭터로 만든 선수를 선수에게 지급합니다(재화 차감 없음, 비활성 캐릭터도 가능, 중복 허용).
  route('POST', '/api/admin/players/:id/athletes', ({ req, params, body }) => {
    requireAdmin(req);
    const p = findPlayer(params.id);
    if (!p) throw new HttpError(404, '선수를 찾을 수 없어요.', 'no_player');
    const lg = findLegend(body && body.legendId) || shopLib.AUTO_LEGENDS.find((l) => l.id === (body && body.legendId)); // (12/13) 자동 S급 캐릭터도 지급할 수 있어요
    if (!lg) throw new HttpError(404, '없는 캐릭터예요.', 'no_legend');
    let level = progression.START_LEVEL;
    if (body.level !== undefined && body.level !== null && body.level !== '') {
      level = Number(body.level);
      if (!Number.isInteger(level) || level < progression.MIN_LEVEL || level > progression.MAX_LEVEL) {
        throw bad(`레벨은 ${progression.MIN_LEVEL}~${progression.MAX_LEVEL} 사이의 정수여야 해요.`, 'bad_level');
      }
    }
    const spec = {
      grade: 'S', position: lg.position, name: lg.name, story: lg.story || '', level,
      potentialStats: Object.assign({}, lg.potentialStats), traitKey: lg.traitKey || null,
      wsStyle: lg.position === 'WS' ? (lg.wsStyle || null) : null, legendId: lg.id,
    };
    const made = shopLib.athleteFromSpec(spec, { id: newId('ath'), ownerId: p.id, createdAt: now() });
    if (made.error) throw new HttpError(500, '선수를 만들 수 없어요.', 'server');
    made.athlete.origin = 'admin';
    recordTx(p, { amount: 0, kind: 'admin_grant', athleteId: made.athlete.id, note: `관리자 지급: S급 ${lg.name} Lv${level}` });
    db.athletes.push(made.athlete);
    p.ownedAthleteIds = (p.ownedAthleteIds || []).concat(made.athlete.id);
    store.save();
    return { athlete: athleteView(made.athlete) };
  });

  /* ---------------- 관리자: 예전 시장(읽기 전용) ---------------- */
  // v15에서 공용 시장은 내려갔어요. 예전 매물 데이터는 그대로 남아 있고, 관리자 화면에서 읽기만 할 수 있어요.
  function adminListingView(l) {
    return Object.assign(marketLib.publicView(l), { soldTo: l.soldTo, soldToName: l.soldTo ? nameOf(l.soldTo) : null, soldAt: l.soldAt, athleteId: l.athleteId, updatedAt: l.updatedAt });
  }

  route('GET', '/api/admin/market', ({ req }) => {
    requireAdmin(req);
    return { listings: db.market.slice().sort((x, y) => y.createdAt - x.createdAt).map(adminListingView) };
  });

  /* ---------------- 관리자: S급 캐릭터 풀 ---------------- */
  // 응답의 legend는 저장된 값 + grade(능력치 판정) + trait(특성 정보), 능력치가 S 기준에 못 미치면 legend.warning과 최상위 warning이 붙어요.
  const legendResponse = (l) => {
    const view = shopLib.legendView(l);
    return view.warning ? { legend: view, warning: view.warning } : { legend: view };
  };

  route('GET', '/api/admin/legends', ({ req }) => {
    requireAdmin(req);
    return { legends: db.legends.slice().sort((x, y) => x.createdAt - y.createdAt).map(shopLib.legendView) };
  });

  route('POST', '/api/admin/legends', ({ req, body }) => {
    requireAdmin(req);
    const made = shopLib.makeLegend(body, { id: newId('lg'), createdAt: now() });
    if (made.error) throw bad(made.error, 'bad_legend');
    db.legends.push(made.legend);
    store.save();
    return legendResponse(made.legend);
  });

  route('PATCH', '/api/admin/legends/:id', ({ req, params, body }) => {
    requireAdmin(req);
    const l = findLegend(params.id);
    if (!l) throw new HttpError(404, '없는 캐릭터예요.', 'no_legend');
    const res = shopLib.updateLegend(l, body, now());
    if (res.error) throw bad(res.error, 'bad_legend');
    Object.assign(l, res.legend);
    for (const k of ['wsStyle', 'price']) if (!(k in res.legend)) delete l[k];
    store.save();
    return legendResponse(l);
  });

  // 삭제해도 이미 산 선수는 그대로예요(선수에 값이 복사돼 있어요).
  route('DELETE', '/api/admin/legends/:id', ({ req, params }) => {
    requireAdmin(req);
    const l = findLegend(params.id);
    if (!l) throw new HttpError(404, '없는 캐릭터예요.', 'no_legend');
    db.legends = db.legends.filter((x) => x !== l);
    store.save();
    return { ok: true };
  });

  route('POST', '/api/admin/matches/:id/cancel', ({ req, params }) => {
    requireAdmin(req);
    const m = loadMatch(params.id);
    if (!isOpen(m)) throw new HttpError(409, '진행 중인 경기만 취소할 수 있어요.', 'not_open');
    m.status = 'cancelled';
    m.cancelReason = 'admin';
    store.save();
    return { ok: true };
  });

  // 관리자 백업: 현재 데이터 전체를 내려받기용 JSON으로(관리자 비밀번호 값은 db에 없지만, 혹시 있어도 뺍니다).
  route('GET', '/api/admin/export', ({ req }) => {
    requireAdmin(req);
    const copy = Object.assign({}, db);
    for (const k of Object.keys(copy)) if (/^admin/i.test(k)) delete copy[k];
    const stamp = new Date(now()).toISOString().replace(/[:.]/g, '-');
    return {
      raw: true, status: 200, contentType: 'application/json; charset=utf-8',
      headers: { 'Content-Disposition': `attachment; filename="court-league-backup-${stamp}.json"` },
      body: JSON.stringify(copy, null, 2),
    };
  });

  // 리그 초기화(계정만 남기기): 경기·거래·산/받은 선수를 지우고 기본 선수 3명으로 되돌려요. 되돌릴 수 없으니 먼저 백업을 받으세요.
  route('POST', '/api/admin/reset-league', ({ req, body }) => {
    requireAdmin(req);
    if (body.confirm !== '초기화') throw bad('확인 문구로 "초기화"를 입력해 주세요.', 'bad_confirm');
    let out;
    try { out = resetLeague(db, { now }); } catch (e) { throw new HttpError(409, e.message, 'reset_failed'); }
    liveEvents.clear();
    store.save();
    return { ok: true, summary: out.summary };
  });


  /* ---------------- HTTP 처리 ---------------- */
  function send(res, status, obj) {
    if (obj && obj.raw === true) {
      const buf = Buffer.from(obj.body, 'utf8');
      res.writeHead(obj.status || status, Object.assign({ 'Content-Type': obj.contentType, 'Cache-Control': 'no-store', 'Content-Length': buf.length }, obj.headers));
      res.end(buf);
      return;
    }
    const body = Buffer.from(JSON.stringify(obj), 'utf8');
    const req = res.req;
    const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    // (12/13 트래픽 줄이기) GET 응답에 ETag: 내용이 그대로면 304(본문 없이)로 답해요. 계정별로 따로 캐시돼요.
    if (req && req.method === 'GET' && status === 200) {
      const etag = 'W/"' + crypto.createHash('sha1').update(body).digest('base64url').slice(0, 22) + '"';
      Object.assign(headers, { 'Cache-Control': 'private, no-cache', ETag: etag, Vary: 'Accept-Encoding, x-token, x-admin-token' });
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
    }
    sendBody(res, status, headers, body);
  }
  // 1KB가 넘으면 gzip으로 압축해서 보내요(JSON은 보통 1/5~1/7로 줄어요).
  function acceptsGzip(req) { return !!(req && /\bgzip\b/.test(req.headers['accept-encoding'] || '')); }
  function sendBody(res, status, headers, body) {
    if (body.length > 1024 && acceptsGzip(res.req)) {
      body = zlib.gzipSync(body, { level: 6 });
      headers['Content-Encoding'] = 'gzip';
      headers.Vary = headers.Vary || 'Accept-Encoding';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(status, headers);
    res.end(res.req && res.req.method === 'HEAD' ? undefined : body);
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > 16 * 1024) { reject(new HttpError(413, '요청이 너무 커요.', 'too_large')); req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => {
        if (!chunks.length) return resolve({});
        try {
          const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
          resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {});
        } catch (e) { reject(bad('JSON 형식이 올바르지 않아요.', 'bad_json')); }
      });
      req.on('error', reject);
    });
  }

  function serveStatic(req, res, pathname) {
    let rel;
    try { rel = decodeURIComponent(pathname); } catch (e) { rel = ''; }
    if (rel === '/' || rel === '') rel = '/index.html';
    const file = path.resolve(publicDir, '.' + rel);
    if (!file.startsWith(publicDir + path.sep)) { res.writeHead(403); res.end('Forbidden'); return; }
    fs.stat(file, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('찾을 수 없어요.'); return; }
      const ext = path.extname(file).toLowerCase();
      // (12/13 트래픽 줄이기) ETag를 붙여서, 바뀌지 않은 파일은 다시 받지 않고 304로 끝나요.
      // 예전엔 ETag가 없어 새로고침할 때마다 app.js·court.js 등 약 900KB를 통째로 다시 받았어요.
      const etag = '"' + st.size.toString(36) + '-' + Math.floor(st.mtimeMs).toString(36) + '"';
      const headers = {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json' ? 'no-cache' : 'public, max-age=604800',
        ETag: etag, Vary: 'Accept-Encoding',
      };
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers); res.end(); return; }
      const compressible = COMPRESSIBLE.has(ext);
      if (!compressible) {
        headers['Content-Length'] = st.size;
        res.writeHead(200, headers);
        if (req.method === 'HEAD') res.end(); else fs.createReadStream(file).pipe(res);
        return;
      }
      // 글자 파일(js·css·html·json·svg)은 한 번 압축해서 메모리에 두고 계속 써요.
      let hit = staticCache.get(file);
      if (!hit || hit.etag !== etag) {
        try { const raw = fs.readFileSync(file); hit = { etag, raw, gz: zlib.gzipSync(raw, { level: 9 }) }; staticCache.set(file, hit); }
        catch (e) { res.writeHead(500); res.end(); return; }
      }
      const gz = acceptsGzip(req);
      if (gz) headers['Content-Encoding'] = 'gzip';
      const body = gz ? hit.gz : hit.raw;
      headers['Content-Length'] = body.length;
      res.writeHead(200, headers);
      res.end(req.method === 'HEAD' ? undefined : body);
    });
  }
  const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.svg', '.txt']);
  const staticCache = new Map(); // 파일 경로 -> { etag, raw, gz }

  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'");
    try {
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        let matched = null;
        let allowed = false;
        for (const r of routes) {
          const m = r.re.exec(url.pathname);
          if (!m) continue;
          allowed = true;
          if (r.method === req.method) { matched = { r, params: m.groups || {} }; break; }
        }
        if (!matched) throw new HttpError(allowed ? 405 : 404, allowed ? '허용되지 않는 요청이에요.' : '없는 주소예요.', 'no_route');
        sweep();
        const body = req.method === 'GET' ? {} : await readBody(req);
        const params = {};
        for (const [k, v] of Object.entries(matched.params)) params[k] = decodeURIComponent(v);
        const out = await matched.r.handler({ req, params, body, query: url.searchParams });
        send(res, 200, out);
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        serveStatic(req, res, url.pathname);
      } else {
        res.writeHead(405); res.end();
      }
    } catch (e) {
      if (e instanceof HttpError) send(res, e.status, Object.assign({ error: e.message, code: e.code }, e.extra || {}));
      else { console.error(e); send(res, 500, { error: '서버에 문제가 생겼어요. 잠시 뒤 다시 해 주세요.', code: 'server' }); }
    }
  });

  return { server, store, adminTokens };
}

// 관리자 비밀번호: 환경변수 > data/admin-password.txt > 처음 실행할 때 자동 생성
function resolveAdminPassword(dataFile) {
  if (process.env.ADMIN_PASSWORD) return process.env.ADMIN_PASSWORD;
  const file = path.join(path.dirname(dataFile), 'admin-password.txt');
  try { return fs.readFileSync(file, 'utf8').trim(); } catch (e) { /* 없으면 새로 만든다 */ }
  const pw = crypto.randomBytes(5).toString('hex');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, pw + '\n', { mode: 0o600 });
  console.log(`관리자 비밀번호를 새로 만들었어요: ${pw}  (${file}에 저장됨. ADMIN_PASSWORD 환경변수로 바꿀 수 있어요)`);
  return pw;
}

if (require.main === module) {
  const dataFile = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'league.json');
  const adminPassword = resolveAdminPassword(dataFile);
  const app = createApp({ dataFile, adminPassword, trustProxy: process.env.TRUST_PROXY === '1', noMatchPin: process.env.MATCH_PIN !== '1' });
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  app.server.listen(port, host, () => console.log(`코트 리그 서버가 켜졌어요: http://localhost:${port}  (관리자: /#admin)`));
}

module.exports = { createApp, resolveAdminPassword };
