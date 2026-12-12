'use strict';

// 순수 계산 모듈: 저장소나 서버를 모르고, (선수, 경기, 현재 시각)만으로 순위·티어·챔피언을 구합니다.
// 점수는 저장하지 않고 완료된 경기를 시간순으로 다시 계산하므로,
// 관리자가 승자를 바꾸거나 경기를 무효로 해도 모든 점수가 일관되게 정정됩니다.

const defaults = require('./config');
const bots = require('./bots');

function expectedScore(ra, rb) {
  return 1 / (1 + Math.pow(10, (rb - ra) / 400));
}

// 승자가 얻는 점수(패자는 같은 만큼 잃음). 최소 1점이라 이겨도 0점인 경기는 없습니다.
function eloDelta(winnerRating, loserRating, k = defaults.K_FACTOR) {
  const expected = expectedScore(winnerRating, loserRating);
  return Math.max(1, Math.round(k * (1 - expected)));
}

// 티어 세분화: 각 티어를 divisions(기본 3)단계로 나눕니다. 숫자가 작을수록 높아요(브론즈 3 → 2 → 1 → 실버 3 ...).
// 단계 폭은 (다음 티어 min - 이 티어 min) / divisions. 가장 높은 티어는 바로 아래 티어와 같은 폭을 씁니다.
// id는 큰 티어 그대로라 엠블럼·색상은 바뀌지 않고, name만 '브론즈 3'처럼 바뀝니다.
const expandCache = new WeakMap();
function expandTiers(tiers = defaults.TIERS, divisions = defaults.TIER_DIVISIONS || 1) {
  const cached = expandCache.get(tiers);
  if (cached && cached.divisions === divisions) return cached.list;
  const out = [];
  if (divisions <= 1 || tiers.length < 2) {
    for (const t of tiers) out.push({ id: t.id, name: t.name, base: t.name, division: null, min: t.min });
  } else {
    tiers.forEach((t, i) => {
      // 가장 낮은 티어는 바닥(0점)부터 넓게 차지하므로, 단계 폭은 바로 위 티어와 같게 하고 윗부분 기준으로 나눕니다.
      const width = i === 0 ? (tiers.length > 2 ? tiers[2].min - tiers[1].min : tiers[1].min - t.min) : i + 1 < tiers.length ? tiers[i + 1].min - t.min : t.min - tiers[i - 1].min;
      const from = i === 0 ? tiers[1].min - width : t.min;
      const step = width / divisions;
      for (let d = 0; d < divisions; d++) {
        const division = divisions - d;
        out.push({ id: t.id, name: `${t.name} ${division}`, base: t.name, division, min: d === 0 ? t.min : Math.round(from + step * d) });
      }
    });
  }
  expandCache.set(tiers, { divisions, list: out });
  return out;
}

function tierOf(rating, tiers = defaults.TIERS, divisions = defaults.TIER_DIVISIONS) {
  const list = expandTiers(tiers, divisions);
  let found = list[0];
  for (const t of list) if (rating >= t.min) found = t;
  return { id: found.id, name: found.name, base: found.base, division: found.division, min: found.min };
}

function nextTierOf(rating, tiers = defaults.TIERS, divisions = defaults.TIER_DIVISIONS) {
  const t = expandTiers(tiers, divisions).find((x) => x.min > rating);
  return t ? { id: t.id, name: t.name, min: t.min, remaining: t.min - rating } : null;
}

// 세부 티어 번호(브론즈 3 = 0 … 다이아 1 = 14). 챔피언도 다이아로 쳐요(점수 기준이라 따로 계산하지 않습니다).
// (12/11 Song 요청: 점수·재화가 줄어드는 티어 차이를 큰 티어 2단계 → 세부 티어 5단계로)
function tierIndex(rating, cfg = defaults) {
  const list = expandTiers(cfg.TIERS, cfg.TIER_DIVISIONS || 1);
  let idx = 0;
  list.forEach((t, i) => { if (rating >= t.min) idx = i; });
  return idx;
}

// 경기 전 점수 두 개로 "티어 차이가 큰 경기"인지 판단합니다.
function isTierGap(ra, rb, cfg = defaults) {
  const g = cfg.TIER_GAP || defaults.TIER_GAP;
  return Math.abs(tierIndex(ra, cfg) - tierIndex(rb, cfg)) >= g.minGap;
}

function chrono(x, y) {
  return x.finishedAt - y.finishedAt || String(x.id).localeCompare(String(y.id));
}

function better(a, b, leaderId, nameOf) {
  if (a.rating !== b.rating) return a.rating > b.rating;
  if ((a.id === leaderId) !== (b.id === leaderId)) return a.id === leaderId; // 동점이면 현재 1위가 유지
  if (a.w !== b.w) return a.w > b.w;
  return nameOf(a.id).localeCompare(nameOf(b.id), 'ko') < 0;
}

// 1위 후보: 활동 중이고 한 경기 이상 치른 선수
function pickTop(stats, playerById, leaderId) {
  const nameOf = (id) => playerById.get(id).name;
  let best = null;
  for (const s of stats.values()) {
    if (!playerById.get(s.id).active || s.w + s.l === 0) continue;
    if (!best || better(s, best, leaderId, nameOf)) best = s;
  }
  return best;
}

function computeLeague({ players, matches, now }, cfg = defaults) {
  const playerById = new Map(players.map((p) => [p.id, p]));
  const stats = new Map(players.map((p) => [p.id, { id: p.id, rating: cfg.START_RATING, w: 0, l: 0 }]));
  const perMatch = new Map();

  // 랭크 가상 상대(bots.js)는 선수가 아니에요: 점수는 고정이고, 내 점수만 바뀝니다.
  const done = matches
    .filter((m) => m.status === 'done' && playerById.has(m.a) && (playerById.has(m.b) || bots.ratingOf(m.b) != null) && (m.winnerId === m.a || m.winnerId === m.b))
    .sort(chrono);
  const ratingOfSide = (id) => (stats.has(id) ? stats.get(id).rating : bots.ratingOf(id));

  let leader = null; // { id, since }: 지금의 1위와, 그 자리를 연속으로 지킨 시작 시각
  // 점수 일괄 조정(cfg.RATING_ADJUSTMENTS, 예: 12/12 실버 이상 -200): 그 시각이 지나는 순간, 그때 점수가 minRating 이상인 선수에게 delta를 더해요.
  // 점수는 매번 경기 기록으로 다시 계산하므로 저장 데이터는 바꾸지 않고, 경기 순서 사이에 끼워 넣어 적용합니다.
  const adjustments = (cfg.RATING_ADJUSTMENTS || []).slice().sort((x, y) => x.at - y.at);
  const adjustLog = []; // { id, playerId, at, delta, before, after }
  let adjIdx = 0;
  const applyAdjustmentsUntil = (t) => {
    while (adjIdx < adjustments.length && adjustments[adjIdx].at <= t) {
      const adj = adjustments[adjIdx++];
      let changed = false;
      for (const st of stats.values()) {
        if (st.rating < adj.minRating) continue;
        const before = st.rating;
        st.rating = Math.max(adj.floor != null ? adj.floor : 0, st.rating + adj.delta);
        adjustLog.push({ id: adj.id, playerId: st.id, at: adj.at, delta: st.rating - before, before, after: st.rating });
        changed = true;
      }
      if (changed) {
        const top = pickTop(stats, playerById, leader && leader.id);
        if (!top) leader = null;
        else if (!leader || leader.id !== top.id) leader = { id: top.id, since: adj.at };
      }
    }
  };
  for (const m of done) {
    applyAdjustmentsUntil(m.finishedAt - 1);
    const loserId = m.winnerId === m.a ? m.b : m.a;
    const W = stats.get(m.winnerId); // 가상 상대면 undefined
    const L = stats.get(loserId);
    const winnerBefore = ratingOfSide(m.winnerId);
    const loserBefore = ratingOfSide(loserId);
    const gap = isTierGap(winnerBefore, loserBefore, cfg);
    const k = gap ? cfg.K_FACTOR * (cfg.TIER_GAP || defaults.TIER_GAP).eloMul : cfg.K_FACTOR;
    const base = eloDelta(winnerBefore, loserBefore, k);
    // 낮은 티어 상승 보정: 선수마다 자기 경기 전 점수로 따로 판단해요(가상 상대 점수는 고정이라 상관없음).
    const boost = cfg.LOW_TIER_BOOST;
    const boosted = (before) => boost && m.finishedAt >= (boost.since || 0) && before < boost.below;
    const delta = W && boosted(winnerBefore) ? Math.max(1, Math.round(base * boost.gainMul)) : base; // 이긴 쪽이 얻는 점수
    const loss = L && boosted(loserBefore) ? Math.max(1, Math.round(base * boost.lossMul)) : base; // 진 쪽이 잃는 점수
    if (W) { W.rating += delta; W.w += 1; }
    if (L) { L.rating -= loss; L.l += 1; }
    perMatch.set(m.id, { winnerId: m.winnerId, loserId, delta, loss, winnerBefore, loserBefore, at: m.finishedAt, gap, bot: !(W && L) });

    const top = pickTop(stats, playerById, leader && leader.id);
    if (!top) leader = null;
    else if (!leader || leader.id !== top.id) leader = { id: top.id, since: m.finishedAt };
  }
  applyAdjustmentsUntil(now);

  const heldMs = leader ? Math.max(0, now - leader.since) : 0;
  const isChampion = !!leader && heldMs >= cfg.CHAMPION.holdMs;
  const champion = isChampion ? { playerId: leader.id, since: leader.since, heldMs } : null;
  const leaderProgress = leader && !isChampion
    ? { playerId: leader.id, since: leader.since, heldMs, remainingMs: cfg.CHAMPION.holdMs - heldMs }
    : null;

  const leaderId = leader ? leader.id : null;
  const ranking = players
    .filter((p) => p.active)
    .map((p) => {
      const s = stats.get(p.id);
      const games = s.w + s.l;
      const champ = isChampion && leader.id === p.id;
      return {
        playerId: p.id,
        name: p.name,
        rating: s.rating,
        w: s.w,
        l: s.l,
        games,
        rate: games ? s.w / games : 0,
        isChampion: champ,
        ratingTier: tierOf(s.rating, cfg.TIERS, cfg.TIER_DIVISIONS),
        tier: champ ? { id: cfg.CHAMPION.id, name: cfg.CHAMPION.name } : tierOf(s.rating, cfg.TIERS, cfg.TIER_DIVISIONS),
        rank: null,
      };
    })
    .sort((a, b) =>
      (b.games > 0) - (a.games > 0) ||
      b.rating - a.rating ||
      (b.playerId === leaderId) - (a.playerId === leaderId) ||
      b.w - a.w ||
      a.name.localeCompare(b.name, 'ko'));
  ranking.forEach((r, i) => { if (r.games > 0) r.rank = i + 1; });

  return { stats, perMatch, ranking, leader, champion, leaderProgress, adjustLog, cfg };
}

function playerProfile(league, players, matches, playerId) {
  const playerById = new Map(players.map((p) => [p.id, p]));
  const p = playerById.get(playerId);
  const s = league.stats.get(playerId);
  if (!p || !s) return null;
  const cfg = league.cfg;

  const mine = matches
    .filter((m) => m.status === 'done' && league.perMatch.has(m.id) && (m.a === playerId || m.b === playerId))
    .sort(chrono);

  const games = mine.map((m) => {
    const pm = league.perMatch.get(m.id);
    const won = pm.winnerId === playerId;
    const oppId = m.a === playerId ? m.b : m.a;
    const opp = playerById.get(oppId);
    const bot = bots.botOf(oppId);
    return {
      matchId: m.id,
      at: m.finishedAt,
      opponentId: oppId,
      opponentName: opp ? opp.name : bot ? bot.name : '(알 수 없음)',
      bot: !!bot,
      won,
      delta: won ? pm.delta : -pm.loss,
      ratingAfter: won ? pm.winnerBefore + pm.delta : pm.loserBefore - pm.loss,
    };
  });

  const h2hMap = new Map();
  for (const g of games) {
    if (g.bot) continue; // 가상 상대는 상대 전적에 넣지 않아요
    if (!h2hMap.has(g.opponentId)) h2hMap.set(g.opponentId, { opponentId: g.opponentId, name: g.opponentName, w: 0, l: 0 });
    const o = h2hMap.get(g.opponentId);
    if (g.won) o.w += 1; else o.l += 1;
  }
  const h2h = Array.from(h2hMap.values()).sort((x, y) => (y.w + y.l) - (x.w + x.l) || x.name.localeCompare(y.name, 'ko'));

  let streak = null;
  if (games.length) {
    const last = games[games.length - 1].won;
    let n = 0;
    for (let i = games.length - 1; i >= 0 && games[i].won === last; i--) n++;
    streak = { won: last, n };
  }

  const row = league.ranking.find((r) => r.playerId === playerId) || null;
  const total = s.w + s.l;
  const isChampion = !!(league.champion && league.champion.playerId === playerId);
  return {
    player: { id: p.id, name: p.name, active: p.active },
    rating: s.rating,
    w: s.w,
    l: s.l,
    games: total,
    rate: total ? s.w / total : 0,
    rank: row ? row.rank : null,
    tier: isChampion ? { id: cfg.CHAMPION.id, name: cfg.CHAMPION.name } : tierOf(s.rating, cfg.TIERS, cfg.TIER_DIVISIONS),
    ratingTier: tierOf(s.rating, cfg.TIERS, cfg.TIER_DIVISIONS),
    nextTier: nextTierOf(s.rating, cfg.TIERS, cfg.TIER_DIVISIONS),
    isChampion,
    streak,
    history: [{ at: p.createdAt || 0, rating: cfg.START_RATING }]
      .concat(games.map((g) => ({ at: g.at, rating: g.ratingAfter })))
      .concat((league.adjustLog || []).filter((x) => x.playerId === playerId).map((x) => ({ at: x.at, rating: x.after, adjust: x.delta })))
      .sort((x, y) => x.at - y.at),
    adjustments: (league.adjustLog || []).filter((x) => x.playerId === playerId).map((x) => ({ at: x.at, delta: x.delta, before: x.before, after: x.after })),
    matches: games.slice().reverse(),
    h2h,
  };
}

module.exports = { expectedScore, eloDelta, tierIndex, isTierGap, expandTiers, tierOf, nextTierOf, computeLeague, playerProfile };
