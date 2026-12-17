'use strict';
// 재미 요소 패치(v6): 세터 페인트, 기세(연속 득점), 팀 전술, 경기 MVP·하이라이트
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const volley = require('../src/volley');
const { createApp } = require('../src/server');

const R = volley.defaultRoster();
const sim = (seed, tactics) => volley.simulateMatch({ seed, rosters: [R, R], tactics });

test('세터 페인트: 세터가 토스 대신 네트 너머로 넘기는 공이 가끔 나오고, 변칙형 전술이면 더 자주 나온다', () => {
  let normal = 0, trick = 0;
  for (let s = 1; s <= 60; s++) {
    const a = sim(s * 101, ['balanced', 'balanced']);
    const b = sim(s * 101, ['trick', 'trick']);
    normal += a.events.filter((e) => e.type === 'touch' && e.action === 'dump').length;
    trick += b.events.filter((e) => e.type === 'touch' && e.action === 'dump').length;
    for (const e of b.events.filter((x) => x.type === 'touch' && x.action === 'dump')) assert.equal(e.p.slice(1), 'S', '페인트는 세터만');
    // 페인트 공은 상대 코트 쪽으로 날아간다
    for (const ball of b.events.filter((x) => x.type === 'ball' && x.kind === 'dump')) {
      const team = b.events.find((x) => x.type === 'touch' && x.action === 'dump' && x.t === ball.t).p[0] === '0' ? 0 : 1;
      assert.ok(team === 0 ? ball.vx > 0 : ball.vx < 0);
    }
  }
  assert.ok(normal > 0, '기본 전술에서도 페인트가 나온다');
  assert.ok(trick > normal * 1.5, `변칙형이 더 자주(${trick} vs ${normal})`);
});

test('기세: 3연속 득점이면 기세가 붙고, 상대가 득점하면 끊기며, 세트마다 초기화된다', () => {
  let seen = 0;
  for (let s = 1; s <= 20; s++) {
    const r = sim(s * 7, null);
    const streak = [0, 0];
    const on = [false, false];
    for (const e of r.events) {
      if (e.type === 'set_start') { streak[0] = streak[1] = 0; on[0] = on[1] = false; }
      if (e.type === 'timeout') streak[1 - e.team] = 0; // 작전 타임은 상대의 연속 득점을 끊어요
      if (e.type === 'point') { streak[e.team] += 1; streak[1 - e.team] = 0; }
      if (e.type === 'momentum') {
        seen += 1;
        if (e.on) { assert.ok(streak[e.team] >= 3); assert.equal(e.streak, streak[e.team]); on[e.team] = true; }
        else { assert.equal(on[e.team], true, '기세가 있던 팀만 끊김'); assert.equal(e.by, 1 - e.team); on[e.team] = false; }
      }
    }
  }
  assert.ok(seen > 0);
});

test('기세(연속 득점)는 연출만 남고 데미지는 그대로다', () => {
  assert.equal(volley.balance.momentum.dmgMul, 1);
  // 기세가 붙어도, 역전의 흐름이 없으면 공격 정보에 데미지 보정이 없어요.
  for (let s = 1; s <= 10; s++) {
    const r = volley.simulateMatch({ seed: s * 37, rosters: [R, R], cfg: { comeback: { minDeficit: 999 } } });
    const flat = volley.simulateMatch({ seed: s * 37, rosters: [R, R], cfg: { comeback: { minDeficit: 999 }, momentum: { streak: 999 } } });
    const dm = (ev) => ev.filter((e) => e.type === 'touch' && e.action === 'receive').map((e) => e.dmg);
    assert.deepEqual(dm(r.events), dm(flat.events));
  }
});

test('역전의 흐름: 3점 이상 지던 팀이 페인트나 SMASH로 득점하면 생기고, 몇 랠리 동안 데미지가 커진다', () => {
  const C = volley.balance.comeback;
  let seen = 0, boosted = 0;
  for (let s = 1; s <= 120; s++) {
    const r = sim(s * 17 + 3, ['trick', 'trick']);
    const flat = volley.simulateMatch({ seed: s * 17 + 3, rosters: [R, R], tactics: ['trick', 'trick'], cfg: { comeback: { dmgMul: 1 } } });
    const ev = r.events;
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'comeback' || !e.on) continue;
      seen += 1;
      assert.ok(e.deficit >= C.minDeficit);
      assert.ok(e.trigger === 'dump' || e.trigger === 'smash');
      // 바로 앞의 득점은 이 팀의 것이고, 마지막 공격 동작이 페인트 또는 110km/h 이상 스파이크
      const pt = ev.slice(0, i).reverse().find((x) => x.type === 'point');
      assert.equal(pt.team, e.team);
      const atk = ev.slice(0, i).reverse().find((x) => x.type === 'touch' && ['dump', 'spike', 'serve', 'free'].includes(x.action));
      if (e.trigger === 'dump') assert.equal(atk.action, 'dump');
      else assert.ok(atk.action === 'spike' && atk.kmh >= C.smashKmh - 1);
      // 흐름이 생긴 뒤 이 팀의 공격을 받은 첫 리시브 데미지는 dmgMul배(배율 1인 같은 경기와 비교)
      const a = ev.find((x) => x.t > e.t && x.type === 'touch' && x.action === 'receive' && x.dmg > 0 && x.p[0] !== String(e.team));
      const b = a && flat.events.find((x) => x.t === a.t && x.type === 'touch' && x.action === 'receive' && x.p === a.p);
      if (a && b && b.dmg > 0 && a.hp > 0 && a.dmg !== b.dmg) { /* v16: 체력이 바닥나 데미지가 잘린 경우, 흐름이 생기기 전에 발사된 공(데미지 동일)은 비교에서 뺌 */ assert.ok(Math.abs(a.dmg / b.dmg - C.dmgMul) < 0.03, a.dmg + ' / ' + b.dmg); boosted += 1; }
      break; // 같은 경기의 두 번째 흐름부터는 이후 진행이 달라져 비교하지 않아요
    }
  }
  assert.ok(seen > 0, '역전의 흐름이 한 번 이상 나온다');
  assert.ok(boosted > 0);
});

test('팀 전술: 모르는 값은 균형으로, 같은 시드·전술이면 같은 경기, match_start에 전술이 실린다', () => {
  const a = sim(99, ['attack', 'nope']);
  assert.deepEqual(a.tactics, ['attack', 'balanced']);
  const st = a.events.find((e) => e.type === 'match_start');
  assert.deepEqual(st.tactics.map((t) => t.key), ['attack', 'balanced']);
  const b = sim(99, ['attack', 'nope']);
  assert.deepEqual(a.events, b.events);
  assert.deepEqual(volley.TACTICS, ['balanced', 'attack', 'defense', 'trick']);
});

test('팀 전술끼리 승률이 한쪽으로 크게 치우치지 않는다', () => {
  const T = volley.TACTICS;
  for (const x of T) {
    let w = 0;
    const n = 160;
    for (let s = 1; s <= n; s++) if (sim(s * 13 + 5, [x, 'balanced']).winner === 0) w++;
    const rate = w / n;
    assert.ok(rate > 0.38 && rate < 0.66, `${x} vs 균형 승률 ${rate}`);
  }
});

test('경기 MVP와 하이라이트가 match_end에 실린다', () => {
  const r = sim(77, null);
  const end = r.events.find((e) => e.type === 'match_end');
  assert.ok(end.mvp && end.mvp.contrib > 0);
  assert.equal(end.mvp.contrib, Math.max(...Object.values(r.contrib)));
  assert.ok(end.highlights.fastestSpike.kmh > 0);
  assert.ok(end.highlights.topReceiver.count > 0);
  assert.equal(end.highlights.dumpPoints.length, 2);
});

test('API: 전술 목록·저장·경기 반영, 결과 화면에 MVP', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'court-fun-'));
  const clock = { t: Date.UTC(2026, 11, 1, 3, 0, 0) };
  const app = createApp({ dataFile: path.join(dir, 'league.json'), adminPassword: 'pw', now: () => clock.t });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const call = async (method, url, { body, token, admin } = {}) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers['x-token'] = token;
    if (admin) headers['x-admin-token'] = admin;
    const res = await fetch(base + url, { method, headers, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, json: await res.json().catch(() => ({})) };
  };
  try {
    const admin = (await call('POST', '/api/admin/login', { body: { password: 'pw' } })).json.adminToken;
    const addUser = async (name) => {
      const r = (await call('POST', '/api/admin/players', { admin, body: { name } })).json;
      const token = (await call('POST', '/api/login', { body: { playerId: r.player.id, pin: r.tempPin } })).json.token;
      return { id: r.player.id, token };
    };
    const A = await addUser('에이'), B = await addUser('비');
    assert.equal((await call('GET', '/api/tactics')).json.tactics.length, 4);
    const me0 = (await call('GET', '/api/me', { token: A.token })).json;
    assert.equal(me0.me.tactic, 'balanced');
    assert.equal(me0.tactics.length, 4);
    assert.equal((await call('PUT', '/api/me/tactic', { token: A.token, body: { tactic: 'hack' } })).status, 400);
    assert.equal((await call('PUT', '/api/me/tactic', { body: { tactic: 'attack' } })).status, 401);
    const ok = await call('PUT', '/api/me/tactic', { token: A.token, body: { tactic: 'attack' } });
    assert.equal(ok.status, 200);
    assert.equal((await call('GET', '/api/me', { token: A.token })).json.me.tactic, 'attack');

    await call('PATCH', `/api/admin/players/${B.id}`, { admin, body: { autoAccept: true } });
    const m = (await call('POST', '/api/matches', { token: A.token, body: { opponentId: B.id } })).json.match;
    assert.equal((await call('POST', `/api/matches/${m.id}/start`, { token: A.token })).status, 200);
    const rp = (await call('GET', `/api/matches/${m.id}/replay`)).json;
    assert.deepEqual(rp.events.find((e) => e.type === 'match_start').tactics.map((t) => t.key), ['attack', 'balanced']);
    // 경기가 끝난 뒤 결과 화면
    clock.t += 30 * 60 * 1000;
    await call('GET', '/api/state');
    const sm = (await call('GET', `/api/matches/${m.id}/summary`, { token: A.token })).json;
    assert.equal(sm.finished, true);
    assert.equal(sm.tactic, 'attack');
    assert.ok(sm.mvp && sm.mvp.pos && sm.mvp.contrib > 0);
  } finally {
    await new Promise((r) => app.server.close(r));
  }
});

// ── v8: 블로킹, 작전 타임, 선수 특성 ──
const athletesLib = require('../src/athletes');

test('블로킹: 세터만 블로킹하고, 킬 블록은 블로킹 팀 득점·블록 아웃은 공격 팀 득점이다', () => {
  const seen = { stuff: 0, soft: 0, out: 0 };
  for (let s = 1; s <= 40; s++) {
    const ev = sim(s * 11 + 1, null).events;
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'touch' || e.action !== 'block') continue;
      seen[e.result] += 1;
      assert.equal(e.p.slice(1), 'S');
      const team = Number(e.p[0]);
      const next = ev.slice(i + 1).find((x) => x.type === 'point' || (x.type === 'touch' && x.action !== 'block'));
      if (e.result === 'stuff') { assert.equal(next.type, 'point'); assert.equal(next.team, team); assert.equal(next.reason, 'block'); }
      // (12/14) 블록 아웃: 블로킹 팀 리베로가 쫓아가 살리거나(blockOut 터치), 못 살리면 공격 팀 득점
      if (e.result === 'out' && next.type === 'touch') { assert.equal(next.p, team + 'L'); assert.ok(next.blockOut); seen.outSave = (seen.outSave || 0) + 1; }
      else if (e.result === 'out') { assert.equal(next.type, 'point'); assert.equal(next.team, 1 - team); assert.equal(next.reason, 'block_out'); }
      if (e.result === 'soft') assert.ok(next.type === 'point' || (next.type === 'touch' && next.p[0] === String(team)), '유효 블록 뒤 공은 블로킹 팀이 받는다');
    }
  }
  assert.ok(seen.stuff > 0 && seen.soft > 0 && seen.out > 0 && seen.outSave > 0, JSON.stringify(seen));
});

test('작전 타임: 상대 3연속 득점 + 지고 있을 때 세트당 한 번, 체력을 회복하고 상대 연속 득점을 끊는다', () => {
  let n = 0;
  for (let s = 1; s <= 40; s++) {
    const ev = sim(s * 3 + 2, null).events;
    const used = {};
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type === 'set_start') { used[0] = used[1] = 0; }
      if (e.type !== 'timeout') continue;
      n += 1;
      used[e.team] += 1;
      assert.ok(used[e.team] <= volley.balance.timeout.perSet);
      const pt = ev.slice(0, i).reverse().find((x) => x.type === 'point');
      assert.equal(pt.team, 1 - e.team, '방금 상대가 득점');
      assert.ok(pt.score[e.team] < pt.score[1 - e.team], '지고 있을 때만');
      const hp = ev.slice(i).find((x) => x.type === 'hp_all' && x.cause === 'timeout');
      assert.ok(hp && hp.t === e.t);
    }
  }
  assert.ok(n > 0);
});

test('선수 특성: 선수 ID로 정해지고 포지션에 맞는 특성만 나오며, 엔진·중계 정보에 실린다', () => {
  const T = volley.balance.traits;
  for (let i = 0; i < 200; i++) {
    for (const pos of ['S', 'L', 'WS']) {
      const a = { id: 'ath_' + i, position: pos };
      const k = athletesLib.traitKeyOf(a);
      assert.ok(T[k].pos.includes(pos));
      assert.equal(athletesLib.traitKeyOf(a), k, '같은 선수는 항상 같은 특성');
    }
  }
  // 시장에서 산 선수는 매물의 특성을 그대로 이어받아요.
  assert.equal(athletesLib.traitKeyOf({ id: 'new_1', traitSeed: 'lst_9', position: 'WS' }), athletesLib.traitKeyOf({ id: 'lst_9', position: 'WS' }));
  const r = sim(5, null);
  const traits = [{ S: 'wall', L: 'digger', WS: 'cannon' }, { S: 'iron', L: null, WS: null }]; // S에 iron은 나올 수 없어서 무시돼요
  const st = volley.simulateMatch({ seed: 5, rosters: [R, R], traits }).events.find((e) => e.type === 'match_start');
  assert.equal(st.teams[0].players.find((p) => p.pos === 'S').trait.key, 'wall');
  assert.equal(st.teams[1].players.find((p) => p.pos === 'S').trait, null);
  assert.ok(r.events.find((e) => e.type === 'match_start').teams[0].players.every((p) => p.trait === null));
});

test('선수 특성: 캐논 EX는 같은 상황에서 스파이크 구속을 올린다', () => {
  const plain = sim(21, null).events.filter((e) => e.type === 'touch' && e.action === 'spike' && e.p === '0WS');
  const fast = volley.simulateMatch({ seed: 21, rosters: [R, R], traits: [{ WS: 'cannon' }, {}] }).events.filter((e) => e.type === 'touch' && e.action === 'spike' && e.p === '0WS');
  assert.ok(fast[0].kmh >= plain[0].kmh);
});

// ── v10: 관통력 너프, 서브 구속·서는 자리 ──
test('관통력 너프: 2단계 이하는 강타가 아니면 관통 효과가 없고, 3단계 이상은 극적인 세이브가 나온다', () => {
  const P = volley.balance.penetration;
  const strong = P.strongKinds;
  let saves = 0;
  for (const stage of [2, 3, 4]) {
    const A = JSON.parse(JSON.stringify(R)); A.WS.penetration = stage;
    for (let s = 1; s <= 25; s++) {
      const ev = volley.simulateMatch({ seed: s * 13 + stage, rosters: [A, R] }).events;
      for (let i = 0; i < ev.length; i++) {
        const e = ev[i];
        if (e.type === 'effect' && e.kind === 'save') { saves++; assert.ok(e.stage >= 3); }
        if (e.type !== 'effect' || e.kind !== 'penetration' || e.stage > 2) continue;
        const atk = ev.slice(0, i).reverse().find((x) => x.type === 'touch' && (x.action === 'spike' || x.action === 'serve'));
        assert.ok(atk.strong, '2단계 이하 관통은 강타에서만');
      }
    }
  }
  assert.ok(saves > 0);
  assert.ok(strong.includes('spike_strong'));
});

test('서브 종류별로 서는 자리가 다르고, 스파이크 서브가 평균적으로 가장 빠르다', () => {
  const D = volley.balance.depths.serveByType, netX = volley.balance.court.netX;
  const sum = {}, cnt = {};
  for (let s = 1; s <= 10; s++) {
    const r = volley.simulateMatch({ seed: s, rosters: [R, R] });
    const st = {};
    for (const e of r.events) {
      if (e.type === 'move') st[e.p] = e;
      if (e.type !== 'touch' || e.action !== 'serve') continue;
      const kind = e.serveType === 'standing' ? 'stand' : e.serveType;
      const mv = st[e.p];
      assert.ok(Math.abs(Math.abs(mv.x1 - netX) - D[kind]) < 0.05, `${kind} 서브 위치 ${mv.x1}`);
      sum[kind] = (sum[kind] || 0) + e.kmh; cnt[kind] = (cnt[kind] || 0) + 1;
    }
  }
  const avg = (k) => sum[k] / cnt[k];
  assert.ok(avg('spike') > avg('float') && avg('float') > avg('stand'), JSON.stringify({ s: avg('spike'), f: avg('float'), t: avg('stand') }));
});

// ── v11: 윙스파이커 성격, 4터치 방지 ──
const marketLib = require('../src/market');

test('4터치 방지: 리베로가 팀원 실수를 살리면 세 번째 터치로 바로 넘기고, 한 팀이 연속 4번 닿는 일이 없다', () => {
  let thirds = 0;
  for (let s = 1; s <= 60; s++) {
    const ev = volley.simulateMatch({ seed: s, rosters: [R, R] }).events;
    let side = null, cnt = 0;
    for (const e of ev) {
      if (e.type === 'rally_start') { side = null; cnt = 0; }
      if (e.type !== 'touch' || e.action === 'block') continue;
      if (e.p[0] !== side) { side = e.p[0]; cnt = 0; }
      cnt += 1;
      assert.ok(cnt <= 3, `seed ${s} t=${e.t}: ${cnt}번째 터치`);
      if (e.third) { thirds += 1; assert.equal(cnt, 3); assert.equal(e.action, 'free'); }
    }
  }
  assert.ok(thirds > 0);
});

test('윙스파이커 성격: 성격별 속공 비율이 90:10, 60:40, 30:70 근처이고 match_start에 실린다', () => {
  const S = volley.balance.wsStyles;
  for (const k of Object.keys(S)) {
    let q = 0, n = 0;
    for (let s = 1; s <= 30; s++) {
      for (const e of volley.simulateMatch({ seed: s, rosters: [R, R], styles: [k, null] }).events) {
        if (e.type === 'touch' && e.action === 'spike' && e.p === '0WS') { n += 1; if (e.quick) q += 1; }
      }
    }
    assert.ok(Math.abs(q / n - S[k].share) < 0.07, `${k}: ${(q / n).toFixed(2)}`);
  }
  const st = volley.simulateMatch({ seed: 3, rosters: [R, R], styles: ['tempo', 'nope'] }).events[0];
  assert.equal(st.teams[0].players.find((p) => p.pos === 'WS').style.key, 'tempo');
  assert.equal(st.teams[1].players.find((p) => p.pos === 'WS').style, null);
});

test('윙스파이커 성격: 선수 고유 값이고, 시장 등록·수정 때 관리자가 고를 수 있으며 산 선수에게 그대로 이어진다', () => {
  const ws = { id: 'ath_x1', position: 'WS' };
  const k = athletesLib.styleKeyOf(ws);
  assert.ok(volley.balance.wsStyles[k]);
  assert.equal(athletesLib.styleKeyOf(ws), k);
  assert.equal(athletesLib.styleKeyOf({ id: 'ath_x1', position: 'S' }), null);
  const base = { id: 'mk_1', name: '테스트', story: '', position: 'WS', price: 100, level: 1, potentialStats: { defense: 100, speed: 100, attack: 100, penetration: 0 }, createdAt: 1 };
  assert.ok(marketLib.makeListing(Object.assign({}, base, { wsStyle: 'zzz' })).error);
  const made = marketLib.makeListing(Object.assign({}, base, { wsStyle: 'tempo' })).listing;
  assert.equal(made.wsStyle, 'tempo');
  assert.equal(marketLib.publicView(made).style.key, 'tempo');
  const up = marketLib.updateListing(made, { wsStyle: 'power' }, 2).listing;
  assert.equal(athletesLib.styleKeyOf(up), 'power');
  const auto = marketLib.updateListing(up, { wsStyle: 'auto' }, 3).listing;
  assert.equal(auto.wsStyle, undefined);
  const bought = marketLib.athleteFromListing(up, { id: 'ath_new', ownerId: 'u1', createdAt: 4 }).athlete;
  assert.equal(athletesLib.styleKeyOf(bought), 'power');
  const boughtAuto = marketLib.athleteFromListing(auto, { id: 'ath_new2', ownerId: 'u1', createdAt: 4 }).athlete;
  assert.equal(athletesLib.styleKeyOf(boughtAuto), athletesLib.styleKeyOf(auto), '자동 성격도 매물에서 본 그대로');
});

// ── v12: 관리자가 고르는 선수 특성 ──
test('선수 특성: 관리자가 시장 등록·수정 때 포지션에 맞는 특성을 고를 수 있고, 산 선수에게 그대로 이어진다', () => {
  const base = { id: 'mk_t1', name: '특성이', story: '', position: 'S', price: 100, level: 1, potentialStats: { defense: 100, speed: 100, attack: 100, penetration: 0 }, createdAt: 1 };
  assert.ok(marketLib.makeListing(Object.assign({}, base, { traitKey: 'cannon' })).error, 'S는 캐논 EX를 가질 수 없음');
  assert.ok(marketLib.makeListing(Object.assign({}, base, { traitKey: 'nope' })).error);
  const made = marketLib.makeListing(Object.assign({}, base, { traitKey: 'wall' })).listing;
  assert.equal(marketLib.publicView(made).trait.key, 'wall');
  const up = marketLib.updateListing(made, { traitKey: 'trickster' }, 2).listing;
  assert.equal(athletesLib.traitKeyOf(up), 'trickster');
  assert.ok(marketLib.updateListing(made, { traitKey: 'digger' }, 2).error);
  const bought = marketLib.athleteFromListing(up, { id: 'ath_t9', ownerId: 'u1', createdAt: 3 }).athlete;
  assert.equal(athletesLib.traitKeyOf(bought), 'trickster');
  const auto = marketLib.updateListing(up, { traitKey: 'auto' }, 4).listing;
  assert.equal(auto.traitKey, undefined);
  assert.equal(athletesLib.traitKeyOf(auto), athletesLib.traitKeyOf({ id: 'mk_t1', position: 'S' }));
});

// ── 팀 종합 능력치(OVR) ──
test('팀 종합 능력치: 윙스파이커는 방어·스피드·공격, 세터는 스피드·토스, 리베로는 방어·스피드·민첩 평균, 팀은 세 명 평균이다', () => {
  // (12/14 능력치 개편) 토스가 없는 세터는 예전 방어·공격 평균(75)을 토스로 봐요
  assert.equal(athletesLib.ovrOfStats({ defense: 90, speed: 120, attack: 60 }, 'S'), 98);
  assert.equal(athletesLib.ovrOfStats({ speed: 120, toss: 140 }, 'S'), 130);
  assert.equal(athletesLib.ovrOfStats({ defense: 100, speed: 100, attack: 60, agility: 140 }, 'L'), 113);
  const o = athletesLib.teamOvr({ S: { defense: 90, speed: 120, attack: 60 }, L: { defense: 100, speed: 100, attack: 60, agility: 140 }, WS: { defense: 50, speed: 50, attack: 50 } });
  assert.deepEqual(o, { S: 98, L: 113, WS: 50, team: 87 });
});

test('특성 v13·v15: 모든 특성에 포지션·스텝·종류가 있고, 3스텝 24종·4스텝 11종(v22: 3스텝 5종 승격), 새 특성이 경기에 영향을 준다', () => {
  const T = Object.fromEntries(Object.entries(volley.balance.traits).filter(([, t]) => !t.exclusive)); // v25: 도깨비 리그 전용(exclusive)은 따로 검사(dokkaebi.test.js)
  assert.equal(Object.keys(T).length, 61); // v28: 4스텝 3종(sand_set·tsunami·tidal_ex) 추가, v27: 4스텝 3종(comet_ex·gravity_set·event_horizon) 추가, v20: 3스텝 새 12종 추가, v26: 3스텝 6종·4스텝 4종 추가
  assert.equal(Object.values(T).filter((t) => t.step === 3).length, 30);
  assert.equal(Object.values(T).filter((t) => t.step === 4).length, 21)
  for (const pos of ['S', 'L', 'WS']) assert.ok(Object.values(T).filter((t) => t.step === 4 && t.pos.includes(pos)).length >= 3, `${pos} 4스텝 3종 이상`);
  // v22: 계열(family) — 모든 특성이 계열 id를 갖고, 이름은 8자 이하
  for (const k of Object.keys(T)) { assert.ok(/^[a-z_]+$/.test(T[k].family || ''), `${k} family`); assert.ok([...T[k].label].length <= 8, `${k} 이름 길이`); }
  assert.deepEqual(['hunter', 'hunt_exec'].map((k) => [T[k].family, T[k].label]), [['hunt', '헌터'], ['hunt', '헌터 EX']]);;
  for (const k of Object.keys(T)) {
    assert.ok(T[k].label && T[k].pos.length, k);
    assert.ok([1, 2, 3, 4].includes(T[k].step) && ['stat', 'passive', 'active'].includes(T[k].kind), k);
  }
  const R = volley.defaultRoster();
  const a = volley.simulateMatch({ seed: 5, rosters: [R, R] });
  const b = volley.simulateMatch({ seed: 5, rosters: [R, R], traits: [{ WS: 'blaster', L: 'stamina', S: 'precision' }, {}] });
  assert.notDeepEqual(a.events.length, b.events.length);
});

test('스나이퍼(리워크): 체력이 가장 낮은 선수가 받으면 리시브 무시 이벤트(effect sniper, touch.sniper)가 나온다', () => {
  const R = volley.defaultRoster();
  let found = 0;
  for (let i = 1; i <= 20 && !found; i++) {
    const ev = volley.simulateMatch({ seed: i * 31, rosters: [R, R], traits: [{ WS: 'sniper' }, {}] }).events;
    const e = ev.find((x) => x.type === 'effect' && x.kind === 'sniper');
    if (!e) continue;
    assert.equal(e.by, '0WS');
    assert.ok(ev.some((x) => x.type === 'touch' && x.action === 'receive' && x.sniper && x.p === e.p && x.t === e.t));
    const pt = ev.find((x) => x.type === 'point' && x.t >= e.t);
    assert.equal(pt.team, 0);
    found++;
  }
  assert.ok(found, '스나이퍼 발동이 한 번은 있어야 해요');
});
