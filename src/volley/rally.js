'use strict';

// rallyEngine: 서브 → 리시브 → 토스 → 스파이크 → 상대 수비 ... 득점이 날 때까지 한 랠리를 진행합니다.
// 각 단계는 독립 모듈(serve, reception, setting, attack)이 맡고, 여기서는 순서와 득점 처리만 합니다.

const phys = require('./physics');
const stamina = require('./stamina');
const serveEngine = require('./serve');
const reception = require('./reception');
const setting = require('./setting');
const attack = require('./attack');
const block = require('./block');
const cosmic = require('./cosmic');
const deepsea = require('./deepsea');
const { DIR, depthX, findRole, whoGa, who, teamGa } = require('./ctx');
const { planMove, commitMove } = require('./movement');

const r3 = (n) => Math.round(n * 1000) / 1000;

// 경기 기여도 적립: 모두 "성공한 동작"에만 호출해야 합니다(실패 분기에서는 호출하지 않음 = 기록되지 않음).
// 자유 공격(free)에는 기여도를 주지 않습니다(지시서의 기여도 표에 없는 항목).
function creditDirectScore(ctx, shot) {
  const C = ctx.cfg.contribution;
  if (!C) return;
  if (shot.kind === 'serve') ctx.addContrib(shot.by, C.serveAce);
  else if (shot.kind === 'spike') ctx.addContrib(shot.by, C.spikeDirectScore);
  else if (shot.kind === 'dump' && C.dumpScore) ctx.addContrib(shot.by, C.dumpScore);
}

// 기세(연속 득점): 득점한 팀의 연속 득점을 올리고, 상대의 연속 득점은 끊습니다.
// streak점째에 기세가 붙고, 기세 팀이 실점하면 "흐름이 끊겼다"는 이벤트를 남겨요.
function updateMomentum(ctx, scorer, atMs) {
  const M = ctx.cfg.momentum;
  if (!M) return;
  const other = 1 - scorer;
  ctx.streak[scorer] += 1;
  if (ctx.momentum[other]) {
    ctx.momentum[other] = false;
    ctx.emit({ type: 'momentum', t: atMs, team: other, on: false, streak: ctx.streak[other], by: scorer });
    ctx.log(atMs, `${teamGa(ctx, scorer)} ${ctx.teams[other].label}의 기세를 끊었습니다!`, 'momentum');
  }
  ctx.streak[other] = 0;
  if (ctx.streak[scorer] >= M.streak) {
    const fresh = !ctx.momentum[scorer];
    ctx.momentum[scorer] = true;
    ctx.emit({ type: 'momentum', t: atMs, team: scorer, on: true, streak: ctx.streak[scorer], fresh });
    if (fresh) ctx.log(atMs, `${ctx.teams[scorer].label} ${ctx.streak[scorer]}연속 득점! 기세가 올랐습니다.${M.dmgMul !== 1 ? ` (공격 데미지 ×${M.dmgMul})` : ''}`, 'momentum');
  }
}

// 작전 타임(v8): 상대가 timeout.streak점을 연속으로 내고 우리 팀이 지고 있으면, 감독이 세트당 perSet번 작전 타임을 불러요.
// 상대의 기세를 끊고(연속 득점 0), 우리 선수들 체력을 최대 체력의 hpRecover만큼 회복하고, ms만큼 경기가 잠깐 멈춰요.
// 세트를 끝내는 점수에서는 부르지 않아요.
function maybeTimeout(ctx, scorer, atMs) {
  const T = ctx.cfg.timeout, R = ctx.cfg.rules;
  if (!T) return null;
  const team = 1 - scorer;
  if (!ctx.timeoutsLeft) ctx.timeoutsLeft = [T.perSet, T.perSet];
  const [a, b] = ctx.score;
  if (Math.max(a, b) >= R.setPoints && Math.abs(a - b) >= R.winBy) return null;
  if (ctx.timeoutsLeft[team] <= 0 || ctx.streak[scorer] < T.streak || ctx.score[team] >= ctx.score[scorer]) return null;
  ctx.timeoutsLeft[team] -= 1;
  const t = ctx.t;
  ctx.emit({ type: 'timeout', t, team, ms: T.ms, left: ctx.timeoutsLeft[team] });
  ctx.log(t, `${ctx.teams[team].label} 감독이 작전 타임을 불렀습니다. 흐름을 끊고 숨을 고릅니다.`, 'momentum');
  if (ctx.momentum[scorer]) {
    ctx.momentum[scorer] = false;
    ctx.emit({ type: 'momentum', t, team: scorer, on: false, streak: ctx.streak[scorer], by: team, timeout: true });
  }
  ctx.streak[scorer] = 0;
  for (const p of ctx.teams[team].list) {
    stamina.sync(ctx, p, t);
    p.hp = Math.min(p.hpMax, p.hp + p.hpMax * T.hpRecover);
  }
  ctx.emit({ type: 'hp_all', t, hp: stamina.hpSnapshot(ctx), cause: 'timeout' });
  ctx.t = t + T.ms;
  return team;
}

// 세트가 바뀌면 기세도 초기화합니다.
function resetMomentum(ctx) {
  ctx.streak = [0, 0];
  ctx.momentum = [false, false];
  ctx.comeback = [0, 0];
  ctx.killShot = null;
  if (ctx.cfg.timeout) ctx.timeoutsLeft = [ctx.cfg.timeout.perSet, ctx.cfg.timeout.perSet];
}

// 역전의 흐름: 크게 지고 있던 팀이 세터 페인트나 SMASH(초고속 스파이크)로 득점하면 몇 랠리 동안 데미지가 커집니다.
// deficit은 이번 득점 전의 점수 차(상대 점수 - 득점 팀 점수)예요. 남은 랠리는 득점이 날 때마다 1씩 줄어요.
function updateComeback(ctx, scorer, atMs, deficit) {
  const C = ctx.cfg.comeback;
  if (!C) return;
  if (!ctx.comeback) ctx.comeback = [0, 0];
  for (const tm of [0, 1]) {
    if (ctx.comeback[tm] > 0) {
      ctx.comeback[tm] -= 1;
      if (ctx.comeback[tm] === 0) ctx.emit({ type: 'comeback', t: atMs, team: tm, on: false });
    }
  }
  const shot = ctx.killShot;
  ctx.killShot = null;
  if (!shot || shot.team !== scorer || deficit < C.minDeficit) return;
  const smash = shot.kind === 'spike' && shot.launchSpeed * 3.6 >= C.smashKmh;
  if (shot.kind !== 'dump' && !smash) return;
  ctx.comeback[scorer] = C.rallies;
  ctx.emit({ type: 'comeback', t: atMs, team: scorer, on: true, trigger: shot.kind === 'dump' ? 'dump' : 'smash', deficit, rallies: C.rallies, dmgMul: C.dmgMul });
  ctx.log(atMs, `역전의 흐름! ${ctx.teams[scorer].label}가 ${shot.kind === 'dump' ? '페인트' : 'SMASH'}로 반격했습니다. (${C.rallies}랠리 동안 공격 데미지 ×${C.dmgMul})`, 'momentum');
}
// 액티브 스킬 기여도(+skillPoint): 스킬 공격이 직접 득점(킬·에이스·관통·리시브 실패)으로 이어졌으면 발동한 선수에게,
// 절대 방어를 쓴 랠리를 그 팀이 득점으로 마무리했으면 리베로에게 줘요. 득점 처리(endRally) 때 한 번 부르고 상태를 비워요.
const SKILL_DIRECT = ['kill', 'ace', 'penetration', 'reception_fail'];
function creditSkill(ctx, scorer, reason) {
  const C = ctx.cfg.contribution;
  const s = ctx.rallySkillShot, g = ctx.rallyGuard;
  ctx.rallySkillShot = null;
  ctx.rallyGuard = null;
  if (!C || !C.skillPoint) return;
  if (s && s.skill && s.team === scorer && SKILL_DIRECT.includes(reason)) ctx.addContrib(s.skillBy || s.by, C.skillPoint);
  if (g && g.team === scorer) ctx.addContrib(g, C.skillPoint);
}
function creditReceive(ctx, rec) {
  const C = ctx.cfg.contribution;
  if (!C || rec.status !== 'ok') return;
  ctx.addContrib(rec.p, C.receive);
  if (rec.quality === 'perfect') ctx.addContrib(rec.p, C.receivePerfectBonus);
}
function creditSet(ctx, set) {
  const C = ctx.cfg.contribution;
  if (!C || set.status !== 'ok') return;
  ctx.addContrib(set.setter, C.set);
  if (set.quality === 'perfect') ctx.addContrib(set.setter, C.setPerfectBonus);
}
function creditSpikeAttempt(ctx, atk) {
  const C = ctx.cfg.contribution;
  if (!C || atk.status !== 'ok' || atk.shot.kind !== 'spike') return;
  ctx.addContrib(atk.shot.by, C.spikeAttempt);
}

// 공 한 구간을 이벤트로 남깁니다. 클라이언트는 이 식으로 공 위치를 시간에 따라 그립니다.
function emitBall(ctx, seg, endMs, kind, end) {
  ctx.emit({
    type: 'ball', t: seg.t0, x0: r3(seg.x0), y0: r3(seg.y0), vx: r3(seg.vx), vy: r3(seg.vy),
    ms: Math.max(0, Math.round(endMs - seg.t0)), kind, end,
  });
}

// 랠리 시작 전 선수들을 기본 위치로 되돌립니다(서버는 엔드라인 뒤).
function setFormation(ctx, serving) {
  const cfg = ctx.cfg;
  let end = ctx.t;
  for (const team of ctx.teams) {
    const server = team.idx === serving ? findRole(ctx, team.idx, 'canServe') : null;
    // 서브 종류를 미리 정해서 종류마다 다른 자리에 서요(v10: 스파이크 서브는 도움닫기를 위해 더 뒤에서).
    ctx.nextServe = server ? serveEngine.pickServe(ctx, team.idx, server) : ctx.nextServe;
    for (const p of team.list) {
      const byType = cfg.depths.serveByType && ctx.nextServe ? cfg.depths.serveByType[ctx.nextServe.kind] : null;
      const depth = p === server ? (byType || cfg.depths.serve) : cfg.depths[p.pos];
      const plan = planMove(p, depthX(cfg, team.idx, depth), ctx.t, 0);
      commitMove(ctx, p, plan);
      end = Math.max(end, plan.arriveMs);
    }
  }
  return end;
}

// 득점 처리: 점수, 로그, 양 팀 체력 회복
function endRally(ctx, scorer, reason, atMs, serveMs) {
  if (ctx.deepsea) deepsea.tick(ctx, atMs); // v28 심해: 득점 시각까지 밀린 파도·출혈 처리
  const rallyMs = Math.max(0, atMs - serveMs);
  creditSkill(ctx, scorer, reason);
  const deficit = ctx.score[1 - scorer] - ctx.score[scorer];
  ctx.score[scorer] += 1;
  ctx.emit({ type: 'point', t: atMs, team: scorer, score: ctx.score.slice(), reason, rallyMs: Math.round(rallyMs) });
  ctx.log(atMs, `${teamGa(ctx, scorer)} 득점했습니다. (${ctx.score[0]}:${ctx.score[1]})`, 'point');
  updateMomentum(ctx, scorer, atMs);
  updateComeback(ctx, scorer, atMs, deficit);
  const rec = stamina.recoverOnPoint(ctx, scorer, rallyMs, atMs);
  ctx.emit({ type: 'hp_all', t: atMs, hp: stamina.hpSnapshot(ctx), cause: 'point' });
  ctx.t = atMs + ctx.cfg.timing.settleMs;
  maybeTimeout(ctx, scorer, atMs);
  return { scorer, reason, atMs, rallyMs, recovery: rec };
}

// 리시브된 공(pass.seg)이 세터가 받는 높이에 내려오기 전에(그런 높이가 없으면 바닥에 닿기 전에) 네트를 지나는지 봅니다.
// 지난다면 상대 코트로 넘어가는 자유 공(kind 'free')으로 만들어 돌려주고, 아니면 null.
function overpassShot(ctx, team, rec) {
  const cfg = ctx.cfg, g = cfg.gravity, seg = rec.pass.seg, dir = DIR[team];
  if (!((cfg.court.netX - seg.x0) * dir > 0) || !(seg.vx * dir > 0)) return null;
  const tauNet = (cfg.court.netX - seg.x0) / seg.vx;
  let tauSet = phys.timeAtHeight(seg, cfg.heights.set, g);
  if (tauSet == null) tauSet = phys.timeAtHeight(seg, cfg.heights.setLow, g);
  if (tauSet == null) tauSet = phys.landingTime(seg, g);
  if (!(tauNet < tauSet)) return null;
  const flight = phys.judgeFlight(seg, dir, cfg.court, g);
  const dmg = stamina.damageOf(cfg, 0, 'free'); // 리시브가 넘어간 공이라 공격력은 싣지 않아요.
  return {
    by: rec.p, team, kind: 'free', typeKey: 'free', seg, overpass: true,
    tMs: seg.t0, fault: flight.fault, flightMs: flight.tauMs, landingX: flight.landingX,
    launchSpeed: Math.hypot(seg.vx, seg.vy), speedStat: 0, baseDmg: dmg, dmg, dmgBonus: 0, penetration: 0,
  };
}

function runRally(ctx, serving) {
  const cfg = ctx.cfg;
  const g = cfg.gravity;

  ctx.rallySkillShot = null;
  ctx.rallyGuard = null;
  if (ctx.deepsea) ctx.deepsea.fish = null; // v28 샤크: 공에 붙은 물고기는 랠리가 끝나면 떨어져요
  for (const p of ctx.players) p.chain = 0; // v26 랠리 러너: 랠리마다 초기화
  ctx.emit({ type: 'rally_start', t: ctx.t, server: serving, score: ctx.score.slice() });
  const arrive = setFormation(ctx, serving);
  ctx.t = Math.max(ctx.t + cfg.timing.gapMs, arrive + cfg.rallyGapPad);
  stamina.syncAll(ctx, ctx.t);
  ctx.emit({ type: 'hp_all', t: ctx.t, hp: stamina.hpSnapshot(ctx), cause: 'rally' });
  if (ctx.cosmic) cosmic.rallyTick(ctx, ctx.t); // v27 우주 기믹(코스믹 리그 경기만)
  if (ctx.deepsea) deepsea.tick(ctx, ctx.t);

  const serveMs = ctx.t + cfg.timing.serveTossMs;
  let att = serving;
  let shot = serveEngine.serve(ctx, att, serveMs);
  if (ctx.deepsea) deepsea.onServe(ctx, att, serveMs); // v28 쓰나미: 서브와 함께 파도
  let exchanges = 0;

  for (;;) {
    const def = 1 - att;
    ctx.rallySkillShot = shot.skill ? shot : null; // 이번 공이 액티브 스킬 공격이면 기억(득점 시 기여도)

    // 네트에 걸리거나 코트 밖으로 나간 공격
    if (shot.fault) {
      const endMs = shot.tMs + shot.flightMs;
      emitBall(ctx, shot.seg, endMs, shot.kind, shot.fault);
      ctx.log(endMs, shot.fault === 'net' ? `${who(ctx, shot.by)}의 공이 네트에 걸렸습니다.` : `${who(ctx, shot.by)}의 공이 코트 밖으로 나갔습니다.`, 'fault');
      return endRally(ctx, def, shot.fault, endMs, serveMs);
    }

    // 블로킹: 스파이크가 네트를 넘는 순간 상대 세터가 막을 수 있어요.
    let preRec = null;
    if (shot.kind === 'spike') {
      const blk = block.tryBlock(ctx, def, shot);
      if (blk) {
        emitBall(ctx, shot.seg, blk.tMs, shot.kind, 'contact');
        const res = block.applyBlock(ctx, def, att, shot, blk);
        const C = ctx.cfg.contribution;
        // (12/14 블로킹 개편) 블록 아웃: 블로킹 팀 리베로가 쫓아가 살릴 수 있어요. 살리면 그대로 블로킹 팀의 공격으로 이어져요.
        const bo = res.end && res.reason === 'block_out' ? reception.blockOutSave(ctx, def, res.seg) : null;
        if (bo && bo.status === 'ok') {
          emitBall(ctx, res.seg, bo.contactMs, 'pass', 'contact');
          preRec = bo;
        } else if (res.end) {
          emitBall(ctx, res.seg, res.landMs, 'pass', 'ground');
          if (C && res.reason === 'block' && C.blockPoint) ctx.addContrib(blk.blocker, C.blockPoint);
          return endRally(ctx, res.scorer, res.reason, res.landMs, serveMs);
        }
        if (!preRec) {
          if (C && C.softBlock) ctx.addContrib(blk.blocker, C.softBlock);
          shot = res.shot;
        }
        ctx.rallySkillShot = null; // 유효 블록으로 힘이 빠진 공은 스킬 공격으로 치지 않아요
      }
    }

    // 리시브
    if (ctx.deepsea) deepsea.tick(ctx, shot.tMs);
    let rec = preRec || reception.resolve(ctx, def, shot);
    if (ctx.deepsea && !preRec) {
      // v28 모래사장: 모래를 실은 스파이크가 닿은 자리에 모래 바닥
      if (rec.status === 'unreached') deepsea.landSpike(ctx, shot, shot.landingX, rec.landMs);
      else deepsea.landSpike(ctx, shot, rec.contactX, rec.contactMs);
      // v28 타이달 디그EX 회복, 샤크 물고기·향유고래
      const wh = deepsea.onReceive(ctx, rec, shot, serveMs);
      if (wh) {
        emitBall(ctx, shot.seg, rec.contactMs, shot.kind, 'contact');
        creditReceive(ctx, rec);
        emitBall(ctx, wh.seg, wh.landMs, 'pass', 'ground');
        return endRally(ctx, wh.scorer, 'whale', wh.landMs, serveMs);
      }
    }
    if (rec.guard) ctx.rallyGuard = rec.p; // 절대 방어를 쓴 랠리
    if (rec.status === 'unreached') {
      emitBall(ctx, shot.seg, rec.landMs, shot.kind, 'ground');
      ctx.log(rec.landMs, `${teamGa(ctx, def)} 공을 받지 못했습니다.`, 'fault');
      creditDirectScore(ctx, shot);
      ctx.killShot = shot;
      if (ctx.cosmic && shot.kind === 'spike') cosmic.onSpikeFloor(ctx, att, rec.landMs); // 12/17 코스믹 코트: 스파이크가 바닥에 닿으면 충전
      return endRally(ctx, att, shot.kind === 'serve' ? 'ace' : 'kill', rec.landMs, serveMs);
    }
    if (!preRec) emitBall(ctx, shot.seg, rec.contactMs, shot.kind, 'contact'); // 블록 아웃을 살린 공은 위에서 이미 그렸어요

    if (rec.status === 'passthrough') {
      // 관통력 4단계: 공이 리시브를 지나쳐 그대로 날아갑니다.
      const seg = { t0: Math.round(rec.contactMs), x0: rec.contactX, y0: cfg.heights.receive, vx: rec.incoming.vx, vy: rec.incoming.vy };
      const land = seg.t0 + phys.landingTime(seg, g) * 1000;
      emitBall(ctx, seg, land, 'pass', 'ground');
      creditDirectScore(ctx, shot);
      ctx.killShot = shot;
      if (ctx.cosmic && shot.kind === 'spike') cosmic.onSpikeFloor(ctx, att, land);
      return endRally(ctx, att, 'penetration', land, serveMs);
    }
    if (rec.status === 'failed') {
      const seg = { t0: Math.round(rec.contactMs), x0: rec.contactX, y0: rec.contactY != null ? rec.contactY : cfg.heights.receive, vx: DIR[att] * 2, vy: 3.5 };
      const land = seg.t0 + phys.landingTime(seg, g) * 1000;
      ctx.log(rec.contactMs, `${whoGa(ctx, rec.p)} 리시브에 실패했습니다.`, 'fault');
      // 팀원의 리시브 실패로 튄 공: 리베로가 가끔 슬라이딩으로 살려 냅니다.
      const save = rec.slide ? null : reception.slideSave(ctx, def, seg, rec);
      if (!save || save.status !== 'ok') {
        emitBall(ctx, seg, land, 'pass', 'ground');
        if (ctx.cosmic && shot.kind === 'spike') cosmic.onSpikeFloor(ctx, att, land);
        return endRally(ctx, att, 'reception_fail', land, serveMs);
      }
      emitBall(ctx, seg, save.contactMs, 'pass', 'contact');
      rec = save;
    }
    // 리시브 성공: 실패한 동작에는 기여도를 주지 않으므로, 여기(성공 분기)에서만 적립합니다.
    creditReceive(ctx, rec);

    // v26 4스텝 역습 디그: 구간 중 리베로가 스파이크를 완벽하게 받으면 토스 없이 그대로 되받아쳐요.
    const rip = rec.blockOut ? null : attack.riposte(ctx, def, rec, shot);
    if (rip) {
      shot = rip;
      att = def;
      exchanges += 1;
      if (exchanges > cfg.maxExchanges) {
        return endRally(ctx, ctx.rng.chance(0.5) ? 0 : 1, 'rally_cap', shot.tMs, serveMs);
      }
      continue;
    }

    // 리시브한 공이 세터에게 닿기 전에 네트를 넘어가면(오버패스), 세터는 네트를 넘어가 토스할 수 없어요.
    // 그 공은 상대 코트로 넘어가는 "넘긴 공"이 되어 평소 공격처럼 네트·아웃 판정을 받고, 상대가 리시브합니다.
    const over = overpassShot(ctx, def, rec);
    if (over) {
      ctx.log(rec.contactMs, `${who(ctx, rec.p)}의 리시브가 네트를 넘어갔습니다.`, 'receive');
      shot = over;
      att = def;
      exchanges += 1;
      if (exchanges > cfg.maxExchanges) {
        return endRally(ctx, ctx.rng.chance(0.5) ? 0 : 1, 'rally_cap', shot.tMs, serveMs);
      }
      continue;
    }

    // 세터의 토스
    // 팀원의 리시브 실패를 리베로가 살렸다면(rec.save) 이미 두 번 닿았으니, 세터는 세 번째 터치로 넘겨야 해요.
    const set = setting.resolve(ctx, def, rec.pass, { third: !!rec.save, incoming: shot });
    if (set.status === 'dropped') {
      emitBall(ctx, rec.pass.seg, set.landMs, 'pass', 'ground');
      return endRally(ctx, att, 'set_miss', set.landMs, serveMs);
    }
    emitBall(ctx, rec.pass.seg, set.setMs, 'pass', 'contact');
    if (set.status === 'dump' || set.status === 'over') {
      // 세터 페인트, 또는 세 번째 터치로 넘기는 공: 토스 없이 바로 상대 코트로 넘어갑니다.
      shot = set.shot;
      att = def;
      exchanges += 1;
      if (exchanges > cfg.maxExchanges) {
        return endRally(ctx, ctx.rng.chance(0.5) ? 0 : 1, 'rally_cap', shot.tMs, serveMs);
      }
      continue;
    }
    creditSet(ctx, set);

    // 윙스파이커의 공격
    const atk = attack.spike(ctx, def, set, shot.tMs);
    if (atk.status === 'miss') {
      emitBall(ctx, set.tossSeg, set.landMs, 'set', 'ground');
      return endRally(ctx, att, 'attack_miss', set.landMs, serveMs);
    }
    emitBall(ctx, set.tossSeg, set.contactMs, 'set', 'contact');
    // 스파이크 시도(실제로 때린 경우만. 가볍게 넘기는 자유 공격은 제외): 득점 여부와 무관하게 "시도" 자체로 적립.
    creditSpikeAttempt(ctx, atk);

    shot = atk.shot;
    if (ctx.deepsea) deepsea.markSpike(ctx, shot); // v28 모래사장 구간의 토스로 때린 스파이크
    att = def;
    exchanges += 1;
    if (exchanges > cfg.maxExchanges) {
      return endRally(ctx, ctx.rng.chance(0.5) ? 0 : 1, 'rally_cap', shot.tMs, serveMs);
    }
  }
}

module.exports = { runRally, resetMomentum, updateMomentum, updateComeback, maybeTimeout, emitBall, creditDirectScore, creditReceive, creditSet, creditSpikeAttempt };
