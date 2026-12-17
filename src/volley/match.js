'use strict';

// matchEngine: 세트 규칙(10점 선취, 9:9 이후 2점 차 듀스)과 경기 전체를 진행합니다.
// 같은 (시드, 로스터)면 이벤트 목록이 항상 똑같아서 서버에서 한 번 계산해 모두에게 같은 경기를 보여 줄 수 있어요.

const balance = require('./balance');
const { normalizeRoster } = require('./players');
const { createCtx, deepMerge, depthX, teamGa } = require('./ctx');
const stamina = require('./stamina');
const { runRally, resetMomentum } = require('./rally');
const cosmic = require('./cosmic');
const deepsea = require('./deepsea');

// 세트가 끝났는지. 끝났으면 승리 팀(0/1), 아니면 null
function setWinner(score, rules) {
  const [a, b] = score;
  const top = Math.max(a, b);
  const lead = Math.abs(a - b);
  if (top >= rules.setPoints && lead >= rules.winBy) return a > b ? 0 : 1;
  return null;
}

// match_start에 실리는 특성 정보. 쿨타임 표시용 값(cdMs·firstMs·durationMs)은 있는 것만 덧붙여요.
function traitInfo(T, key) {
  const o = { key, label: T.label, step: T.step, kind: T.kind };
  if (T.cdMs != null) o.cdMs = T.cdMs;
  else if (T.fishCdMs != null) o.cdMs = T.fishCdMs; // (12/17) 샤크: 물고기 쿨타임도 HUD 칩에 보여요
  if (T.firstMs != null) o.firstMs = T.firstMs;
  if (T.durationMs != null) o.durationMs = T.durationMs;
  return o;
}

function resetSet(ctx) {
  const cfg = ctx.cfg;
  for (const p of ctx.players) {
    p.hp = p.hpMax;
    p.x = depthX(cfg, p.team, cfg.depths[p.pos]);
    p.freeAtMs = ctx.t;
    p.regen = { lastMs: ctx.t, lockUntilMs: 0, lockPending: false };
    if (p.skill) { p.skill.until = 0; p.skill.charges = 0; } // 세트가 바뀌면 최후의 저항 버프는 끝나요(쿨타임은 이어짐)
  }
}

/**
 * @param {object} opts
 * @param {number} opts.seed     서버가 정한 난수 시드
 * @param {Array}  opts.rosters  [팀0 로스터, 팀1 로스터] — { S, L, WS: {defense, speed, attack, penetration} }
 * @param {object} [opts.cfg]    밸런스 덮어쓰기(테스트용)
 * @param {Array}  [opts.tactics] [팀0 전술, 팀1 전술] — balance.teamTactics의 키('balanced', 'attack', 'defense', 'trick'). 없으면 균형
 */
function simulateMatch({ seed, rosters, cfg: override, tactics, traits, styles }) {
  const cfg = deepMerge(balance, override);
  const clean = rosters.map((r, i) => {
    const res = normalizeRoster(r, cfg);
    if (res.error) throw new Error(`팀 ${i} 로스터 오류: ${res.error}`);
    return res.roster;
  });
  const ctx = createCtx({ seed, rosters: clean, cfg, tactics, traits, styles });
  cosmic.init(ctx); // v27 코스믹 코트·우주 기믹 상태
  deepsea.init(ctx); // v28 심해 특성 상태(없으면 null)

  ctx.emit({
    type: 'match_start', t: 0,
    court: Object.assign({}, cfg.court), // length, netX, netHeight(v17: 2.9m)
    heights: Object.assign({}, cfg.heights), // v17: 공이 닿는 높이(m) — serve, serveSpike, serveStand, spike, set, setLow, receive. 렌더러가 네트·점프 높이를 맞출 때 써요.
    block: { reach: cfg.block.reach.slice(), maxDist: cfg.block.maxDist }, // 블로킹 손 높이 = court.netHeight + reach[0..1](스피드 0~200)
    skyJumpMul: cfg.traits && cfg.traits.sky_spike ? cfg.traits.sky_spike.jumpMul : null,
    rules: { setPoints: cfg.rules.setPoints, setsToWin: cfg.rules.setsToWin },
    ...(cfg.rules.theme ? { theme: cfg.rules.theme } : {}),
    tactics: ctx.tacticKeys.map((k) => ({ key: k, label: (cfg.teamTactics && cfg.teamTactics[k] && cfg.teamTactics[k].label) || k })),
    teams: ctx.teams.map((tm) => ({
      label: tm.label,
      players: tm.list.map((p) => Object.assign({ id: p.id, pos: p.pos, x: Math.round(p.x * 100) / 100, hpMax: Math.round(p.hpMax * 10) / 10, stats: p.stats, trait: p.trait ? traitInfo(cfg.traits[p.trait], p.trait) : null, style: p.style ? { key: p.style, label: cfg.wsStyles[p.style].label } : null }, p.extra ? { extraTrait: traitInfo(cfg.traits[p.extra], p.extra) } : {})),
    })),
  });
  ctx.t = 1500;

  const sets = [];
  let winner = null;
  while (winner == null) {
    ctx.setNo += 1;
    ctx.score = [0, 0];
    resetSet(ctx);
    resetMomentum(ctx);
    ctx.emit({ type: 'set_start', t: ctx.t, set: ctx.setNo, score: [0, 0], sets: ctx.setsWon.slice() });
    ctx.emit({ type: 'hp_all', t: ctx.t, hp: stamina.hpSnapshot(ctx), cause: 'set' });

    let serving = ctx.setNo % 2 === 1 ? 0 : 1;
    let setWin = null;
    let points = 0;
    while (setWin == null) {
      const res = runRally(ctx, serving);
      serving = res.scorer;
      points += 1;
      setWin = setWinner(ctx.score, cfg.rules);
      if (setWin == null && points >= cfg.rules.maxPointsPerSet) {
        setWin = ctx.score[0] === ctx.score[1] ? (ctx.rng.chance(0.5) ? 0 : 1) : (ctx.score[0] > ctx.score[1] ? 0 : 1);
      }
    }
    // v27 코스믹 코트 3단계로 경기를 끝내면 빅뱅: 마지막 득점 뒤 연출 시간만큼 경기 끝을 늦춰요.
    if (ctx.setsWon[setWin] + 1 >= cfg.rules.setsToWin) {
      const lastPt = ctx.events.slice().reverse().find((e) => e.type === 'point');
      const bb = cosmic.finisher(ctx, setWin, lastPt ? lastPt.t : ctx.t);
      if (bb) ctx.t = Math.max(ctx.t, (lastPt ? lastPt.t : ctx.t) + bb);
    }
    ctx.setsWon[setWin] += 1;
    sets.push({ score: ctx.score.slice(), winner: setWin });
    ctx.emit({ type: 'set_end', t: ctx.t, set: ctx.setNo, score: ctx.score.slice(), winner: setWin, sets: ctx.setsWon.slice() });
    ctx.log(ctx.t, `${teamGa(ctx, setWin)} ${ctx.setNo}세트를 가져갔습니다. (${ctx.score[0]}:${ctx.score[1]})`, 'set_end');
    if (ctx.setsWon[setWin] >= cfg.rules.setsToWin) winner = setWin;
    else ctx.t += 2000;
  }

  const durationMs = Math.round(ctx.t + 1500);
  // 최후의 저항의 끝(off) 이벤트는 발동 때 미리 남겨 둬서, 경기가 먼저 끝났으면 경기 종료 시각으로 당겨요.
  for (const e of ctx.events) if (e.type === 'skill' && e.t > durationMs) e.t = durationMs;
  const mvp = pickMvp(ctx, winner);
  const highlights = pickHighlights(ctx);
  ctx.emit({ type: 'match_end', t: durationMs, winner, sets: ctx.setsWon.slice(), setScores: sets.map((s) => s.score), mvp, highlights });
  if (mvp) ctx.log(durationMs, `경기 MVP: ${mvp.team === 0 ? ctx.teams[0].label : ctx.teams[1].label}의 ${mvp.pos} (기여도 ${mvp.contrib})`, 'mvp');
  ctx.log(durationMs, `${teamGa(ctx, winner)} 경기에서 승리했습니다.`, 'match_end');

  const events = ctx.events.slice().sort((x, y) => x.t - y.t || x.seq - y.seq);
  return { winner, sets, durationMs, events, seed: ctx.seed, version: cfg.version, contrib: ctx.contrib, mvp, highlights, tactics: ctx.tacticKeys.slice() };
}

// 경기 하이라이트(중계 화면 마지막에 보여 줌): 최고 구속 스파이크, 리시브왕(성공한 리시브 수), 세터 페인트 득점 수
function pickHighlights(ctx) {
  let fastest = null;
  const recv = {};
  for (const e of ctx.events) {
    if (e.type !== 'touch') continue;
    if (e.action === 'spike' && e.kmh != null && (!fastest || e.kmh > fastest.kmh)) fastest = { p: e.p, kmh: e.kmh };
    if (e.action === 'receive' && e.grade && e.grade !== 'bad') recv[e.p] = (recv[e.p] || 0) + 1;
  }
  let topReceiver = null;
  for (const id of Object.keys(recv)) if (!topReceiver || recv[id] > topReceiver.count) topReceiver = { p: id, count: recv[id] };
  const dumpPoints = [0, 0];
  const evs = ctx.events;
  for (let i = 0; i < evs.length; i++) {
    if (evs[i].type !== 'point' || (evs[i].reason !== 'kill' && evs[i].reason !== 'penetration')) continue;
    // 득점 직전 마지막 공격 동작이 페인트였는지
    for (let j = i - 1; j >= 0; j--) {
      const e = evs[j];
      if (e.type === 'touch' && (e.action === 'dump' || e.action === 'spike' || e.action === 'serve' || e.action === 'free')) { if (e.action === 'dump') dumpPoints[evs[i].team] += 1; break; }
    }
  }
  return { fastestSpike: fastest, topReceiver, dumpPoints };
}
// 경기 MVP: 기여도가 가장 높은 선수. 같으면 이긴 팀 선수, 그래도 같으면 포지션 순서(S, L, WS)가 앞선 선수.
function pickMvp(ctx, winner) {
  let best = null;
  for (const p of ctx.players) {
    const c = ctx.contrib[p.id] || 0;
    if (!best || c > best.contrib || (c === best.contrib && p.team === winner && best.team !== winner)) best = { p: p.id, team: p.team, pos: p.pos, contrib: c };
  }
  return best && best.contrib > 0 ? best : null;
}

module.exports = { simulateMatch, setWinner, pickMvp, pickHighlights };