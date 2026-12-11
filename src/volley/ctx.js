'use strict';

// 경기 한 판의 공유 상태(컨텍스트). 모든 엔진 모듈이 이 객체를 통해 이벤트를 쌓고 선수 상태를 읽습니다.

const { Rng } = require('./rng');
const players = require('./players');

const DIR = [1, -1]; // 팀 0은 +x 방향(오른쪽)으로, 팀 1은 -x 방향으로 공격

function deepMerge(base, over) {
  if (!over) return base;
  const out = Array.isArray(base) ? base.slice() : Object.assign({}, base);
  for (const k of Object.keys(over)) {
    const v = over[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] && typeof base[k] === 'object' ? deepMerge(base[k], v) : v;
  }
  return out;
}

// 네트에서 depth만큼 자기 코트 쪽으로 떨어진 x 좌표
function depthX(cfg, team, depth) {
  return cfg.court.netX - DIR[team] * depth;
}

// 팀 전술 키를 정리합니다. 모르는 값이면 'balanced'.
function tacticKey(cfg, key) {
  const T = cfg.teamTactics || {};
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(T, key) ? key : 'balanced';
}

function createCtx({ seed, rosters, cfg, tactics, traits, styles }) {
  const events = [];
  let seq = 0;
  const contrib = {}; // 선수 id(예: "0S") → 경기 기여도 점수 합계
  const ctx = {
    cfg,
    seed: seed >>> 0,
    rng: new Rng(seed),
    events,
    t: 0, // 지금 시각(ms)
    score: [0, 0],
    setNo: 0,
    setsWon: [0, 0],
    teams: [],
    players: [],
    contrib,
    // 팀 전술(키와 설정)과 기세(연속 득점) 상태
    tacticKeys: [0, 1].map((i) => tacticKey(cfg, tactics && tactics[i])),
    tactics: [0, 1].map((i) => (cfg.teamTactics || {})[tacticKey(cfg, tactics && tactics[i])] || {}),
    streak: [0, 0],
    momentum: [false, false],
    comeback: [0, 0], // 역전의 흐름 남은 랠리 수
    killShot: null, // 이번 랠리를 끝낸 득점 공격(역전의 흐름 판정용)
    // 성공한 동작에만 호출하세요. 실패한 동작에는 기여도를 주지 않습니다.
    addContrib(p, points) {
      contrib[p.id] = (contrib[p.id] || 0) + points;
    },
    emit(e) {
      e.t = Math.round(e.t);
      e.seq = seq++;
      events.push(e);
      return e;
    },
    log(t, text, level = 'info') {
      return ctx.emit({ type: 'log', t, text, level });
    },
  };

  for (let team = 0; team < 2; team++) {
    const byPos = {};
    const list = [];
    for (const pos of Object.keys(cfg.roles)) {
      const stats = rosters[team][pos];
      const p = players.createPlayerState(stats, pos, team, depthX(cfg, team, cfg.depths[pos]), cfg);
      // 선수 특성(v8): 이 포지션에 나올 수 있는 특성만 받아요.
      // v23 한계 돌파: 문자열/null(예전) 또는 { main, extra }. 추가 특성은 패시브·능력치만(액티브·쿨타임 특성은 무시).
      const raw = traits && traits[team] ? traits[team][pos] : null;
      const tk = raw && typeof raw === 'object' ? raw.main : raw;
      const ek = raw && typeof raw === 'object' ? raw.extra : null;
      if (tk && cfg.traits && cfg.traits[tk] && cfg.traits[tk].pos.includes(pos)) p.trait = tk;
      p.extra = null;
      if (ek && ek !== p.trait && cfg.traits && cfg.traits[ek] && cfg.traits[ek].pos.includes(pos) && cfg.traits[ek].kind !== 'active' && cfg.traits[ek].cdMs == null) p.extra = ek;
      // v15: 쿨타임이 있는 특성(액티브·최후의 저항)은 skill 상태를 가져요. readyAt = 처음 쓸 수 있는 시각(firstMs). 스텝 1·2 능력치 특성은 엔진이 몰라요.
      if (p.trait && cfg.traits[p.trait].cdMs != null) p.skill = { readyAt: cfg.traits[p.trait].firstMs || 0, until: 0, since: 0, uses: 0 };
      if (p.trait && cfg.traits[p.trait].hpMul) { p.hpMax *= cfg.traits[p.trait].hpMul; p.hp = p.hpMax; } // 특성: 지구력
      if (p.extra && cfg.traits[p.extra].hpMul) { p.hpMax *= cfg.traits[p.extra].hpMul; p.hp = p.hpMax; }
      // 윙스파이커 성격(v11): styles[team]이 알려진 키면 윙스파이커에게만 붙어요.
      if (pos === 'WS' && styles && styles[team] && cfg.wsStyles && cfg.wsStyles[styles[team]]) p.style = styles[team];
      byPos[pos] = p;
      list.push(p);
      ctx.players.push(p);
      contrib[p.id] = 0;
    }
    ctx.teams.push({ idx: team, label: cfg.teamLabels[team], byPos, list });
  }
  return ctx;
}

// 로그용 이름: "BLUE의 WS", 주격 조사 포함 "BLUE의 WS가"
function who(ctx, p) { return `${ctx.teams[p.team].label}의 ${p.pos}`; }
function whoGa(ctx, p) { return who(ctx, p) + (p.pos === 'L' ? '이' : '가'); }
function teamGa(ctx, team) { return ctx.teams[team].label + ctx.cfg.teamLabelGa[team]; }

// 역할 표식(canSet, canReceive ...)을 가진 첫 선수
function findRole(ctx, team, flag) {
  return ctx.teams[team].list.find((p) => ctx.cfg.roles[p.pos][flag]) || null;
}
function findAll(ctx, team, flag) {
  return ctx.teams[team].list.filter((p) => ctx.cfg.roles[p.pos][flag]);
}

// 팀 전술 값(없으면 기본값 fallback)
function tacticOf(ctx, team, key, fallback) {
  const v = ctx.tactics && ctx.tactics[team] ? ctx.tactics[team][key] : undefined;
  return typeof v === 'number' ? v : fallback;
}

// 선수 특성 값(없으면 null)
// v23: 주 특성과 추가 특성(p.extra)을 모두 봐요. 같은 값이 둘 다 있으면 ...Mul은 곱, 확률 가산형은 합, 그 외는 주 특성 값.
const ADD_KEYS = new Set(['receiveBonus', 'perfectBonus', 'receiveAll', 'slideBonus', 'strongShift', 'quickOppPenalty', 'teamOppReceivePenalty', 'trailOppPenalty', 'serveSpikeShift']);
const ADD_CAP1_KEYS = new Set(['perfectTossSave', 'trailTossSave']);
function traitOf(ctx, p, key) {
  if (!p || !ctx.cfg.traits) return null;
  const T = p.trait ? ctx.cfg.traits[p.trait] : null;
  const a = T && T[key] != null ? T[key] : null;
  if (!p.extra) return a;
  const E = ctx.cfg.traits[p.extra];
  const b = E && E[key] != null ? E[key] : null;
  if (b == null) return a;
  if (a == null) return b;
  if (typeof a === 'number' && typeof b === 'number') {
    if (/Mul$/.test(key)) return a * b;
    if (ADD_KEYS.has(key)) return a + b;
    if (ADD_CAP1_KEYS.has(key)) return Math.min(1, a + b);
  }
  return a;
}
// 이 선수가 key 특성(패시브/능력치)을 주 특성이나 추가 특성으로 갖고 있나
function hasTrait(p, key) { return !!p && !!key && (p.trait === key || p.extra === key); }
function traitsOf(p) { return p ? [p.trait, p.extra].filter(Boolean) : []; }
// 클러치 상황: 이번 세트에서 한쪽이 fromPoints점 이상
function isClutch(ctx, p) {
  const from = traitOf(ctx, p, 'fromPoints');
  return from != null && Math.max(ctx.score[0], ctx.score[1]) >= from;
}

module.exports = { DIR, deepMerge, depthX, createCtx, tacticKey, tacticOf, traitOf, hasTrait, traitsOf, isClutch, who, whoGa, teamGa, findRole, findAll };
