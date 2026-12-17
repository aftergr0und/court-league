'use strict';

// deepseaEngine(v28 심해 리그, 12/17 Song 요청)
//  ① 모래사장(sand_set, 세터 4스텝): 구간 중 토스한 공으로 때린 스파이크가 상대 코트에 닿으면 그 자리에 모래 바닥(반지름 sandRadius, sandMs 동안).
//     모래 위 상대 선수는 이동이 느려지고(sandMoveMul) 리시브 성공이 줄어요(sandReceivePenalty). 한 코트에 최대 2개.
//  ② 쓰나미(tsunami, 윙스파이커 4스텝): 준비된 상태로 서브하면 서브 쪽 엔드라인에서 파도가 천천히(tsunamiSpeed m/s) 반대편 끝까지 밀려가요.
//     지나가는 우리 팀원은 체력 회복(tsunamiHeal × 최대 체력), 상대는 데미지(tsunamiDamage). 랠리가 끝나도 파도는 계속 가요.
//  ③ 타이달 디그EX(tidal_ex): 타이달 디그와 같은 길(reception.js tdigOf) + 구간 중 리시브할 때마다 체력 회복(digHeal).
//  ④ 샤크(shark, S+ 리베로 5스텝): 리시브에 성공하면 fishChance 확률로 발동(발동 뒤 fishCdMs 쿨타임, 고래 포함).
//     피라냐·백상아리·거대 오징어는 공에 붙어요. 그 랠리에서 우리 팀이 스파이크하면, 그 공을 받은(리시브 시도한) 상대에게 출혈·리시브 감소(·오징어는 스파이크 약화).
//     향유고래는 즉시: 샤크가 받은 공을 고래가 상대 코트로 싣고 떨어져 득점(리시브·블로킹 없음).
// 시간 순서: 파도·출혈처럼 나중 시각에 일어나는 일은 큐(pending)에 넣고, 랠리 진행 시각이 지날 때 tick()으로 처리해요(체력 회복 계산 순서 보존).
// 심해 특성이 없는 경기는 ctx.deepsea = null이라 모든 훅이 아무것도 안 하고 난수도 쓰지 않아요(예전 경기와 결과가 같아요).
// 이벤트: { type:'deepsea', phase:'sand'|'tsunami'|'tsunami_hit'|'fish'|'fish_hit'|'fish_off'|'whale', ... } (public/ocean-fx.js가 그려요)

const stamina = require('./stamina');
const skills = require('./skills');
const phys = require('./physics');
const { DIR, findRole, who, whoGa } = require('./ctx');

const KEYS = ['sand_set', 'tsunami', 'tidal_ex', 'shark'];
const r2 = (n) => Math.round(n * 100) / 100;
const FISH = { piranha: '피라냐', whiteshark: '백상아리', squid: '거대 오징어', whale: '향유고래' };

function init(ctx) {
  ctx.deepsea = null;
  const T = ctx.cfg.traits || {};
  if (!ctx.players.some((p) => KEYS.includes(p.trait) && T[p.trait])) return;
  ctx.deepsea = { sand: [], fish: null, pending: [], seq: 0 };
  for (const p of ctx.players) if (p.trait === 'shark') p.sharkReadyAt = T.shark.firstMs || 0;
}

// 나중 시각의 일을 큐에 넣어요(같은 시각은 넣은 순서대로).
function later(ctx, at, fn, tag) { const D = ctx.deepsea; D.pending.push({ at, seq: D.seq++, fn, tag }); }
// t까지 밀린 일을 시간 순서로 처리해요.
function tick(ctx, t) {
  const D = ctx.deepsea;
  if (!D || !D.pending.length) return;
  for (;;) {
    let k = -1;
    for (let i = 0; i < D.pending.length; i++) {
      const q = D.pending[i];
      if (q.at <= t && (k < 0 || q.at < D.pending[k].at || (q.at === D.pending[k].at && q.seq < D.pending[k].seq))) k = i;
    }
    if (k < 0) return;
    const q = D.pending.splice(k, 1)[0];
    q.fn(q.at);
  }
}

/* ── ① 모래사장 ── */
// 스파이크가 정해진 뒤: 세터가 모래사장 구간 중이면 이 공에 모래를 실어요.
function markSpike(ctx, shot) {
  if (!ctx.deepsea || !shot || shot.kind !== 'spike') return;
  const setter = findRole(ctx, shot.team, 'canSet');
  if (setter && skills.active(ctx, setter, 'sand_set', shot.tMs)) shot.sandBy = setter;
}
// 모래를 실은 공이 상대 코트(x)에 닿은 순간 모래 바닥을 만들어요.
function landSpike(ctx, shot, x, t) {
  if (!ctx.deepsea || !shot || !shot.sandBy || shot.sandDone || !isFinite(x)) return;
  shot.sandDone = true;
  const T = ctx.cfg.traits.sand_set, D = ctx.deepsea, side = 1 - shot.team;
  const mine = D.sand.filter((s) => s.side === side && s.until > t);
  if (mine.length >= (T.sandMax || 2)) D.sand.splice(D.sand.indexOf(mine[0]), 1); // 가장 오래된 모래부터 사라져요
  const patch = { side, x, r: T.sandRadius, from: t, until: t + T.sandMs };
  D.sand.push(patch);
  ctx.emit({ type: 'deepsea', phase: 'sand', t: Math.round(t), team: shot.team, side, x: r2(x), r: T.sandRadius, until: Math.round(patch.until), pid: shot.sandBy.id });
}
function inSand(ctx, team, x, t) {
  const D = ctx.deepsea;
  if (!D || !D.sand.length) return false;
  return D.sand.some((s) => s.side === team && t >= s.from && t < s.until && Math.abs(x - s.x) <= s.r);
}
// 이동 배율: 출발 위치가 모래 위면 느려져요.
function moveMul(ctx, p, t) {
  if (!ctx.deepsea || !inSand(ctx, p.team, p.x, t)) return 1;
  return ctx.cfg.traits.sand_set.sandMoveMul;
}

/* ── ② 쓰나미 ── */
// 서브 순간(serveMs): 서브하는 선수가 쓰나미를 가졌고 준비됐으면 파도를 보내요.
function onServe(ctx, team, serveMs) {
  if (!ctx.deepsea) return;
  const owner = ctx.teams[team].list.find((p) => skills.canUse(ctx, p, 'tsunami', serveMs) && ctx.cfg.roles[p.pos].canServe);
  if (!owner) return;
  const T = ctx.cfg.traits.tsunami, L = ctx.cfg.court.length;
  const x0 = DIR[team] > 0 ? 0 : L, x1 = L - x0;
  const until = serveMs + (L / T.tsunamiSpeed) * 1000;
  skills.use(ctx, owner, serveMs);
  ctx.emit({ type: 'deepsea', phase: 'tsunami', t: Math.round(serveMs), team, pid: owner.id, x0, x1, speed: T.tsunamiSpeed, until: Math.round(until) });
  ctx.log(serveMs, `${who(ctx, owner)}의 서브와 함께 쓰나미가 밀려옵니다!`, 'trait');
  // 파도가 지나갈 때 그 선수가 있는 곳을 맞아요. 위치는 그 시각에 다시 봐요(파도 앞으로 움직인 선수는 나중에 맞음).
  const hitDone = new Set();
  const step = 250; // 파도 앞머리를 0.25초마다 확인
  for (let at = serveMs; at <= until + 1; at += step) {
    later(ctx, at, (tAt) => {
      const front = x0 + (x1 - x0) * Math.min(1, (tAt - serveMs) / (until - serveMs));
      const passed = ctx.players.filter((p) => !hitDone.has(p.id) && (x1 > x0 ? p.x <= front : p.x >= front))
        .sort((a, b) => Math.abs(a.x - x0) - Math.abs(b.x - x0) || String(a.id).localeCompare(String(b.id)));
      if (!passed.length) return;
      for (const p of passed) {
        hitDone.add(p.id);
        if (p.team === team) {
          stamina.sync(ctx, p, tAt);
          const before = p.hp;
          p.hp = Math.min(p.hpMax, p.hp + p.hpMax * T.tsunamiHeal);
          ctx.emit({ type: 'deepsea', phase: 'tsunami_hit', t: Math.round(tAt), pid: p.id, heal: Math.round((p.hp - before) * 10) / 10 });
        } else {
          const hit = stamina.applyDamage(ctx, p, T.tsunamiDamage, tAt);
          if (T.wetMs) p.deepseaWet = { from: tAt, until: tAt + T.wetMs, recv: T.wetRecv || 0 }; // 파도에 휩쓸려 잠시 리시브가 흔들려요
          ctx.emit({ type: 'deepsea', phase: 'tsunami_hit', t: Math.round(tAt), pid: p.id, dmg: Math.round(hit.dmg * 10) / 10 });
        }
      }
      ctx.emit({ type: 'hp_all', t: Math.round(tAt), hp: stamina.hpSnapshot(ctx), cause: 'tsunami' });
    }, 'tsunami');
  }
}

/* ── ③ 타이달 디그EX: 구간 중 리시브 회복 ── */
function onReceive(ctx, rec, shot, serveMs) {
  const D = ctx.deepsea;
  if (!D || !rec || !rec.p) return null;
  const p = rec.p;
  if (rec.status === 'ok' && skills.active(ctx, p, 'tidal_ex', rec.contactMs)) {
    stamina.sync(ctx, p, rec.contactMs);
    p.hp = Math.min(p.hpMax, p.hp + p.hpMax * ctx.cfg.traits.tidal_ex.digHeal);
    ctx.emit({ type: 'hp_all', t: Math.round(rec.contactMs), hp: stamina.hpSnapshot(ctx), cause: 'tidal_ex' });
  }
  // ④ 물고기가 붙은 공(우리 팀 스파이크)을 상대가 받으면(성공·실패 모두) 물고기가 그 선수에게 옮겨 붙어요.
  if (D.fish && shot && shot.kind === 'spike' && shot.team === D.fish.team && p.team !== D.fish.team && (rec.status === 'ok' || rec.status === 'failed')) {
    biteOn(ctx, p, D.fish.fish, rec.contactMs);
    D.fish = null;
  }
  // ④ 샤크가 리시브에 성공하면 발동(쿨타임 중이 아니면)
  if (rec.status === 'ok' && p.trait === 'shark' && rec.contactMs >= (p.sharkReadyAt || 0)) {
    const T = ctx.cfg.traits.shark;
    if (ctx.rng.chance(T.fishChance)) {
      p.sharkReadyAt = rec.contactMs + T.fishCdMs;
      // (12/17 Song) 강한 공을 받을수록 좋은 물고기: 받은 공의 구속(km/h)이 fishKmh[0]→[1]로 갈수록 fishWeights → fishWeightsStrong
      const W0 = T.fishWeights, WS = T.fishWeightsStrong || W0, KM = T.fishKmh || [60, 150];
      const kmh = shot && shot.launchSpeed ? shot.launchSpeed * 3.6 : 0, q = Math.max(0, Math.min(1, (kmh - KM[0]) / (KM[1] - KM[0])));
      const W = {}; for (const k of ['piranha', 'whiteshark', 'squid', 'whale']) W[k] = W0[k] + (WS[k] - W0[k]) * q;
      const r = ctx.rng.next() * (W.piranha + W.whiteshark + W.squid + W.whale);
      const fish = r < W.piranha ? 'piranha' : r < W.piranha + W.whiteshark ? 'whiteshark' : r < W.piranha + W.whiteshark + W.squid ? 'squid' : 'whale';
      // (12/17 Song) 발동한 리시브는 받는 데미지 -60%: 이미 깎인 체력을 그만큼 돌려주고, 화면에 뜨는 데미지 숫자도 줄여요(rng를 쓰지 않아 다른 판정은 그대로).
      if (T.procDmgCut && rec.hit && rec.hit.dmg > 0) {
        const back = rec.hit.dmg * T.procDmgCut;
        p.hp = Math.min(p.hpMax, p.hp + back);
        for (let i = ctx.events.length - 1; i >= 0; i--) { const ev = ctx.events[i]; if (ev.type === 'touch' && ev.p === p.id && ev.action === 'receive') { ev.dmg = Math.round((ev.dmg - back) * 10) / 10; ev.hp = Math.round(p.hp * 10) / 10; ev.sharkCut = true; break; } }
        ctx.emit({ type: 'hp_all', t: Math.round(rec.contactMs), hp: stamina.hpSnapshot(ctx), cause: 'shark' });
      }
      ctx.emit({ type: 'skill', t: Math.round(rec.contactMs), key: 'shark', team: p.team, pid: p.id, label: T.label, step: T.step, phase: 'use', fish });
      if (fish === 'whale') return whale(ctx, p, rec, serveMs);
      D.fish = { team: p.team, pid: p.id, fish, t: rec.contactMs };
      ctx.emit({ type: 'deepsea', phase: 'fish', t: Math.round(rec.contactMs), team: p.team, pid: p.id, fish });
      ctx.log(rec.contactMs, `${who(ctx, p)}가 받은 공에 ${FISH[fish]}가 달라붙었습니다!`, 'trait');
    }
  }
  return null;
}

// 물고기가 선수에게 붙어요: 출혈(초당 최대 체력 bleed), 리시브 감소, 오징어는 스파이크 약화. 다시 붙으면 시간만 새로(중첩 없음).
function biteOn(ctx, p, fish, t) {
  const F = ctx.cfg.traits.shark.fish[fish];
  if (!F) return;
  const until = t + F.ms;
  const prev = p.deepseaBite;
  stamina.sync(ctx, p, t); // (12/17 Song) 물고기가 붙는 순간까지의 회복은 평소대로 계산해요
  p.deepseaBite = { fish, from: t, until, recv: F.recv || 0, spikeSpeedMul: F.spikeSpeedMul || 1, spikeDmgMul: F.spikeDmgMul || 1, token: {} };
  if (prev) ctx.deepsea.pending = ctx.deepsea.pending.filter((q) => q.tag !== 'bite:' + p.id);
  const TS = ctx.cfg.traits.shark, BL_MS = Math.min(TS.bleedMs || 4000, F.ms), BL_TICK = TS.bleedTickMs || 800, BL_N = Math.max(1, Math.round(BL_MS / BL_TICK));
  ctx.emit({ type: 'deepsea', phase: 'fish_hit', t: Math.round(t), fish, target: p.id, until: Math.round(until), bleedUntil: Math.round(t + BL_N * BL_TICK), tickMs: BL_TICK });
  ctx.log(t, `${FISH[fish]}가 ${who(ctx, p)}에게 달라붙어 물어뜯습니다!`, 'trait');
  const tok = p.deepseaBite.token;
  // (12/17 Song) 출혈은 짧고 굵게: 총량(F.bleed × 최대 체력)을 처음 bleedMs 안에 bleedTickMs마다 묵직하게 나눠 넣어요. 물고기는 그 뒤에도 ms 동안 붙어 리시브·스파이크 약화를 이어가요.
  for (let k = 1; k <= BL_N; k++) {
    later(ctx, t + k * BL_TICK, (tAt) => {
      if (!p.deepseaBite || p.deepseaBite.token !== tok) return;
      stamina.applyDamage(ctx, p, p.hpMax * F.bleed / BL_N, tAt);
      ctx.emit({ type: 'hp_all', t: Math.round(tAt), hp: stamina.hpSnapshot(ctx), cause: 'bleed' });
    }, 'bite:' + p.id);
  }
  later(ctx, until, (tAt) => {
    if (!p.deepseaBite || p.deepseaBite.token !== tok) return;
    stamina.sync(ctx, p, tAt); // 붙어 있던 동안의 회복(×0.3)을 여기까지 정산해요
    p.deepseaBite = null;
    ctx.emit({ type: 'deepsea', phase: 'fish_off', t: Math.round(tAt), target: p.id });
  }, 'bite:' + p.id);
}
// 지금 공에 물고기가 붙어 있는 팀(그 팀 스파이크는 블로킹을 뚫어요, 12/17 Song)
function fishOn(ctx, team) { const D = ctx.deepsea; return D && D.fish && D.fish.team === team ? D.fish.fish : null; }
function bite(p, t) { const b = p && p.deepseaBite; return b && t >= b.from && t < b.until ? b : null; }

// 리시브 감점(모래 위 + 물고기): reception.attackPenalty에 더해요.
function recvPenalty(ctx, p, x, t) {
  if (!ctx.deepsea || !p) return 0;
  const b = bite(p, t);
  const wet = p.deepseaWet && t >= p.deepseaWet.from && t < p.deepseaWet.until ? p.deepseaWet.recv : 0;
  return wet + (b ? b.recv : 0) + (inSand(ctx, p.team, x, t) ? ctx.cfg.traits.sand_set.sandReceivePenalty : 0);
}
// 거대 오징어에 감긴 선수의 스파이크 구속·데미지 배율
function spikeSpeedMul(ctx, p, t) { if (!ctx.deepsea) return 1; const b = bite(p, t); return b ? b.spikeSpeedMul : 1; }
function spikeDmgMul(ctx, p, t) { if (!ctx.deepsea) return 1; const b = bite(p, t); return b ? b.spikeDmgMul : 1; }

// 향유고래: 샤크가 받은 순간 바닥에서 떠올라 공과 함께 상대 코트로 떨어져요(리시브·블로킹 없음). 득점 정보 반환.
function whale(ctx, p, rec, serveMs) {
  const T = ctx.cfg.traits.shark, cfg = ctx.cfg, g = cfg.gravity, dir = DIR[p.team];
  const W = T.whale;
  const x0 = rec.contactX;
  const x1 = dir > 0 ? cfg.court.netX + (cfg.court.length - cfg.court.netX) * W.depthF : cfg.court.netX * (1 - W.depthF);
  const flight = W.flightMs / 1000, y0 = rec.contactY != null ? rec.contactY : cfg.heights.receive;
  const seg = { t0: Math.round(rec.contactMs), x0, y0, vx: (x1 - x0) / flight, vy: (0.5 * g * flight * flight - y0) / flight };
  const landMs = seg.t0 + W.flightMs;
  ctx.emit({ type: 'deepsea', phase: 'whale', t: seg.t0, team: p.team, pid: p.id, x0: r2(x0), x1: r2(x1), landMs: W.flightMs });
  ctx.log(rec.contactMs, `${whoGa(ctx, p)} 받은 공과 함께 거대한 향유고래가 바닥에서 솟아올랐습니다!`, 'trait');
  return { seg, landMs, scorer: p.team };
}

module.exports = { init, tick, markSpike, landSpike, inSand, moveMul, onServe, onReceive, recvPenalty, fishOn, spikeSpeedMul, spikeDmgMul, KEYS };
