'use strict';

// v15 밸런스 측정 스크립트. 사용법: node scripts/sim-balance.js [traits|grades|level|skills|all] [시드수] [특성키...]
//   traits: 특성 하나만 한쪽에 줬을 때 단독 승률(기본 로스터 미러전, 좌우 번갈아)
//   grades: 등급 범위 중앙값으로 만든 3인 팀끼리의 승률
//   skills: 액티브 사용 횟수·득점률·경기 시간
// data/ 는 건드리지 않아요(순수 시뮬레이션).

const V = require('../src/volley');
const bal = V.balance;

if (process.env.AMP) Object.assign(bal.amp, JSON.parse(process.env.AMP)); // 튜닝용: AMP='{"attack":1.8}'
if (process.env.BALX) { const x = JSON.parse(process.env.BALX); for (const k of Object.keys(x)) bal[k] = Object.assign(bal[k] || {}, x[k]); } // 튜닝용: BALX='{"speed":{"minMul":0.5}}'
const mode = process.argv[2] || 'all';
const N = Number(process.argv[3]) || 600;
const only = process.argv.slice(4);

const clone = (o) => JSON.parse(JSON.stringify(o));
const cap = (v) => Math.min(bal.stats.max, v);

// 스텝 1·2 능력치 특성의 statBonus를 로스터에 반영(상한 200, 민첩성은 리베로만)
function applyStat(roster, traits) {
  const r = clone(roster);
  for (const pos of Object.keys(traits || {})) {
    const T = bal.traits[traits[pos]];
    if (!T || T.kind !== 'stat') continue;
    for (const [k, v] of Object.entries(T.statBonus)) {
      if (k === 'agility' && pos !== 'L') continue;
      r[pos][k] = cap((r[pos][k] || 0) + v);
    }
  }
  return r;
}
const engineTraits = (traits) => {
  const out = {};
  for (const pos of Object.keys(traits || {})) if (bal.traits[traits[pos]] && bal.traits[traits[pos]].kind !== 'stat') out[pos] = traits[pos];
  return out;
};

// A팀 vs B팀을 n판(좌우 번갈아) 돌려서 A의 승률과 부가 통계를 돌려줘요.
function duel(A, B, n, seedBase = 1000) {
  let wins = 0, dur = 0, uses = {}, pointsA = 0, pointsB = 0;
  const useCount = {};
  for (let i = 0; i < n; i++) {
    const aSide = i % 2;
    const k = Math.floor(i / 2) % 2; // 관통력 .5 중앙값은 절반씩 내림·올림
    const ra = applyStat(typeof A.roster === 'function' ? A.roster(k) : A.roster, A.traits), rb = applyStat(typeof B.roster === 'function' ? B.roster(k) : B.roster, B.traits);
    const rosters = aSide === 0 ? [ra, rb] : [rb, ra];
    const traits = aSide === 0 ? [engineTraits(A.traits), engineTraits(B.traits)] : [engineTraits(B.traits), engineTraits(A.traits)];
    const r = V.simulateMatch({ seed: seedBase + i * 7919 + 13, rosters, traits });
    if (r.winner === aSide) wins++;
    dur += r.durationMs;
    for (const e of r.events) {
      if (e.type === 'skill' && e.phase !== 'off' && e.team === aSide) useCount[e.key] = (useCount[e.key] || 0) + 1;
    }
    const last = r.sets[r.sets.length - 1].score;
    pointsA += last[aSide]; pointsB += last[1 - aSide];
  }
  return { win: wins / n, dur: dur / n / 1000, uses: Object.fromEntries(Object.entries(useCount).map(([k, v]) => [k, v / n])), pa: pointsA / n, pb: pointsB / n };
}

const pct = (x) => (x * 100).toFixed(1);
const base = V.defaultRoster();

function traitRows() {
  const rows = [];
  for (const [key, T] of Object.entries(bal.traits)) {
    if (only.length && !only.includes(key)) continue;
    for (const pos of T.pos) {
      const r = duel({ roster: base, traits: { [pos]: key } }, { roster: base, traits: {} }, N);
      rows.push({ key, step: T.step, kind: T.kind, pos, win: r.win, uses: r.uses[key] || 0, dur: r.dur });
    }
  }
  return rows;
}

const TARGET = { 1: [51, 53], 2: [54, 56], 3: [57, 61], 4: [63, 68] };

// 등급 범위 중앙값 팀
const mid = (r) => (r[0] + r[1]) / 2;
function gradeTeam(g, k = 0) {
  const G = bal.grades[g];
  const pen = k ? Math.ceil(mid(G.pen)) : Math.floor(mid(G.pen));
  return {
    S: { defense: Math.round(mid(G.sub)), speed: Math.round(mid(G.main)), attack: Math.round(mid(G.sub)), penetration: 0 },
    L: { defense: Math.round(mid(G.main)), speed: Math.round(mid(G.sub)), attack: Math.round(mid(bal.lowAttack)), penetration: 0, agility: Math.round(mid(G.main)) },
    WS: { defense: Math.round(mid(G.sub)), speed: Math.round(mid(G.sub)), attack: Math.round(mid(G.main)), penetration: pen },
  };
}

function gradeRows() {
  const out = [];
  const T = (g) => ({ roster: (k) => gradeTeam(g, k), traits: {} });
  out.push(['C vs C', duel(T('C'), T('C'), N)]);
  out.push(['B vs C', duel(T('B'), T('C'), N)]);
  out.push(['A vs B', duel(T('A'), T('B'), N)]);
  out.push(['S vs A', duel(T('S'), T('A'), N)]);
  out.push(['D vs C', duel(T('D'), T('C'), N)]);
  const S4 = { roster: (k) => gradeTeam('S', k), traits: { S: 'zero_tempo', L: 'absolute_guard', WS: 'sky_spike' } };
  const A2 = { roster: (k) => gradeTeam('A', k), traits: { S: 's2_tempo', L: 's2_acrobat', WS: 's2_slugger' } };
  out.push(['S(4스텝) vs A(2스텝)', duel(S4, A2, N)]);
  out.push(['S(4스텝) vs A', duel(S4, T('A'), N)]);
  // 현실적인 혼합 팀: A 둘 + S 한 명(그 포지션의 4스텝 특성) vs A 셋(2스텝 능력치 특성)
  for (const [pos, key] of [['S', 'zero_tempo'], ['L', 'absolute_guard'], ['WS', 'sky_spike']]) {
    const mix = { roster: (k) => Object.assign({}, gradeTeam('A', k), { [pos]: gradeTeam('S', k)[pos] }), traits: { [pos]: key } };
    out.push([`S ${pos} 한 명(${key}) + A 둘 vs A(2스텝)`, duel(mix, A2, N)]);
  }
  return out;
}

// 같은 기본 로스터의 레벨 대결: 현재 능력치 = 잠재 × (0.5 + 0.5 × (L-1)/29) (progression.currentStatValue)
function levelTeam(L) {
  const f = 0.5 + 0.5 * (L - 1) / 29;
  const r = clone(base);
  for (const pos of Object.keys(r)) for (const k of ['defense', 'speed', 'attack', 'agility']) if (r[pos][k] != null) r[pos][k] = Math.round(r[pos][k] * f);
  return r;
}
if (mode === 'level' || mode === 'all') {
  const r = duel({ roster: levelTeam(20), traits: {} }, { roster: levelTeam(10), traits: {} }, N);
  console.log(`\n## 레벨 대결 (기본 로스터, Lv20 vs Lv10, ${N}판): Lv20 승률 ${pct(r.win)}% / 평균 시간 ${r.dur.toFixed(0)}초`);
}
if (mode === 'traits' || mode === 'all') {
  console.log(`## 특성 단독 승률 (기본 로스터 미러전, ${N}판, 좌우 번갈아)`);
  console.log('| 특성 | 스텝 | 종류 | 포지션 | 승률% | 목표 | 판정 | 판당 발동 |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const r of traitRows()) {
    const [lo, hi] = TARGET[r.step];
    const w = r.win * 100;
    console.log(`| ${r.key} | ${r.step} | ${r.kind} | ${r.pos} | ${pct(r.win)} | ${lo}~${hi} | ${w >= lo - 0.8 && w <= hi + 0.8 ? 'OK' : 'X'} | ${r.uses ? r.uses.toFixed(2) : '-'} |`);
  }
}
if (mode === 'grades' || mode === 'all') {
  console.log(`\n## 등급 팀 대결 (범위 중앙값, 특성 없음 별도 표기, ${N}판)`);
  console.log('| 대결 | 앞쪽 승률% | 평균 점수 | 평균 시간(초) |');
  console.log('|---|---|---|---|');
  for (const [name, r] of gradeRows()) console.log(`| ${name} | ${pct(r.win)} | ${r.pa.toFixed(1)} : ${r.pb.toFixed(1)} | ${r.dur.toFixed(0)} |`);
  console.log('\n팀 능력치:', JSON.stringify(['C', 'B', 'A', 'S'].map((g) => [g, gradeTeam(g)])));
}
if (mode === 'skills' || mode === 'all') {
  console.log(`\n## 액티브·최후의 저항 발동 횟수와 경기 시간 (${N}판)`);
  console.log('| 특성 | 포지션 | 판당 발동(그 팀) | 승률% | 평균 시간(초) |');
  console.log('|---|---|---|---|---|');
  for (const [key, pos] of [['hunter', 'WS'], ['sky_spike', 'WS'], ['zero_tempo', 'S'], ['absolute_guard', 'L'], ['last_stand', 'L'], ['last_stand', 'WS']]) {
    const r = duel({ roster: base, traits: { [pos]: key } }, { roster: base, traits: {} }, N);
    console.log(`| ${key} | ${pos} | ${(r.uses[key] || 0).toFixed(2)} | ${pct(r.win)} | ${r.dur.toFixed(0)} |`);
  }
  const none = duel({ roster: base, traits: {} }, { roster: base, traits: {} }, N);
  console.log(`\n특성 없음 미러 평균 경기 시간: ${none.dur.toFixed(0)}초`);
}
