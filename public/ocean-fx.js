/* (v28.2, 12/17 Song) 심해 리그 경기 연출. court.js(CourtReplay)가 그리는 경기 화면 위에 바다 연출을 더해요. 판정과 무관하고 이벤트만 읽어요.
 *  ① 심해 코트 배경: 깊은 바다 그라데이션 · 흔들리는 빛줄기 · 물결 무늬 · 기포 · 먼 해초와 물고기 떼.
 *  ② 샤크(S+ 리베로): 발동 컷신(종류마다 경기 첫 발동 1번) → 공에 물고기 한 마리가 물고 늘어져요 → 그 공으로 때린 스파이크는 블로킹을 뚫고(네트 위 관통 섬광)
 *     → 받은 상대에게 옮겨 붙어 몸부림치며 물어뜯어요(출혈 피) / 거대 오징어는 촉수로 몸을 칭칭 감아요.
 *     향유고래: 짧게 멈춘 사이 샤크 앞 바닥에서 고래가 솟구쳐 공을 머리에 얹고, 공과 함께 날아 상대 코트에 처박히며 거대한 물기둥 폭발.
 *  ③ 모래사장: 공이 떨어진 자리에 결이 살아 있는 모래 바닥(물기 테두리·조개·반짝임, 생길 때 모래 분수).
 *  ④ 쓰나미: 말려 오는 거대한 파도(투명한 물 몸통·하얀 거품 마루·물보라·바닥 거품). 지나간 자리에 물이 얕게 남아요.
 *  ⑤ 타이달 디그EX: 리베로를 감싸 도는 물 소용돌이(몸 앞뒤로 감기는 물줄기)·발밑 소용돌이 원반.
 *  ⑥ 4스텝 컷신(court.js 공통 컷신)에 모래사장·쓰나미·타이달 디그EX 전용 배경 연출(csFlair).
 * 원칙(court.js와 같음): 재생 시각과 시드(rnd)만으로 그려요(Math.random 없음) → 되감기·배속·탐색에도 같은 그림. */
(function (root) {
  'use strict';
  var CR = root.CourtReplay; if (!CR || !CR._fx) return;
  var F = CR._fx, glow = F.glow, taper = F.taper, spark4 = F.spark4, gRing = F.gRing, rnd = F.rnd, smooth = F.smooth, easeOut = F.easeOut, clamp = F.clamp, colorA = F.colorA;
  var SEA = { foam: '#EFFFFF', aqua: '#5BE3E6', cyan: '#2FC4D2', teal: '#14869A', deep: '#0A3E55', abyss: '#06202E', sand: '#E2C485', sandLo: '#A9854A', blood: '#D8323E', bloodLo: '#7E1220' };
  var WHALE_PRE = 1500;     // 향유고래: 멈춘 채 바닥이 열리고 고래가 솟아오르는 시간(cine pause)
  var PIERCE_HOLD = 300;    // 블로킹 관통 히트스탑(ms)
  var BOOM_MS = 2800;
  var SLAP_UP = 650, SLAP_HIT = 1250; // (12/17) 착수 뒤 꼬리가 다시 솟아(SLAP_UP~) 물을 내려쳐요(SLAP_HIT)       // 착수 폭발이 이어지는 시간(물안개·물비 포함)
  var SHARK_CS = 1750;      // 샤크 발동 컷신 길이
  var FISH_KO = { piranha: '피라냐', whiteshark: '백상아리', squid: '거대 오징어', whale: '향유고래' };
  var FISH_EN = { piranha: 'PIRANHA', whiteshark: 'GREAT WHITE', squid: 'GIANT SQUID', whale: 'SPERM WHALE' };
  var FISH_SUB = { piranha: '스파이크를 받은 상대에게 출혈', whiteshark: '출혈 + 리시브 크게 감소', squid: '출혈 + 리시브 감소 + 스파이크 약화', whale: '공과 함께 상대 코트로' };
  var FISH_COL = { piranha: '#FF6A4D', whiteshark: '#B9E4EE', squid: '#E07AC8', whale: '#7FD8F0' };

  function ease(a) { a = clamp(a, 0, 1); return a * a * (3 - 2 * a); }
  function lastLE(arr, t) { var lo = 0, hi = arr.length - 1, k = -1; while (lo <= hi) { var m = (lo + hi) >> 1; if (arr[m].t <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k; }
  function lerp(a, b, k) { return a + (b - a) * k; }

  /* ================= 이벤트 정리(Replay 생성 끝에서 한 번) ================= */
  function parse(rp, events) {
    if (!rp.start) return;
    var O = { arena: rp.start.theme === 'deepsea', procs: [], hits: [], whales: [], sand: [], waves: [], tidal: [], splashes: [], clears: [], pierce: [] };
    var net = rp.court.netX, L = rp.court.length, seen = {}, lastFish = null;
    events.forEach(function (e) {
      if (e.type === 'deepsea') {
        if (e.phase === 'fish') O.procs.push({ t: e.t, team: e.team, pid: e.pid, fish: e.fish, seed: (e.t | 0) % 9973 });
        else if (e.phase === 'fish_hit') { O.hits.push({ t: e.t, fish: e.fish, target: e.target, until: e.until, bleedUntil: e.bleedUntil != null ? e.bleedUntil : e.until, tickMs: e.tickMs || 800, seed: (e.t | 0) % 7919 }); O.clears.push(e.t); }
        else if (e.phase === 'fish_off') { for (var i = O.hits.length - 1; i >= 0; i--) if (O.hits[i].target === e.target && O.hits[i].t <= e.t) { O.hits[i].until = Math.min(O.hits[i].until, e.t); O.hits[i].bleedUntil = Math.min(O.hits[i].bleedUntil, e.t); break; } }
        else if (e.phase === 'whale') O.whales.push({ t: e.t, team: e.team, pid: e.pid, x0: e.x0, x1: e.x1, landMs: e.landMs || 2400, seed: (e.t | 0) % 6151 });
        else if (e.phase === 'sand') O.sand.push({ t: e.t, side: e.side, x: e.x, r: e.r || 2, until: e.until, seed: (e.t | 0) % 5113 });
        else if (e.phase === 'tsunami') O.waves.push({ t: e.t, team: e.team, x0: e.x0, x1: e.x1, speed: e.speed || 2.6, until: e.until, seed: (e.t | 0) % 4027 });
        else if (e.phase === 'pierce') { if (lastFish === 'whiteshark') { O.pierce.push({ t: e.t, tc: e.t, y: e.y, fish: 'whiteshark', p: e.p }); O.clears.push(e.t + 1); } } // (12/17 Song) 블로커가 실제로 막으러 뛰었을 때만
        else if (e.phase === 'tsunami_hit') O.splashes.push({ t: e.t, pid: e.pid, heal: e.heal != null, seed: (e.t | 0) % 3001 });
      } else if (e.type === 'skill' && e.key === 'tidal_ex') {
        if (e.phase === 'use') O.tidal.push({ t: e.t, pid: e.pid, until: e.t + 10000 });
        else if (e.phase === 'off') { for (var j = O.tidal.length - 1; j >= 0; j--) if (O.tidal[j].pid === e.pid && O.tidal[j].t <= e.t) { O.tidal[j].until = e.t; break; } }
      } else if (e.type === 'point' || e.type === 'rally_start') O.clears.push(e.t);
      else if (e.type === 'touch' && e.action === 'spike') lastFish = e.fish || null;
    });
    if (!O.arena && !O.procs.length && !O.hits.length && !O.whales.length && !O.sand.length &&
        !O.waves.length && !O.tidal.length && !O.splashes.length && !O.pierce.length) return;
    O.clears.sort(function (a, b) { return a - b; });
    // 샤크 발동 컷신: 물고기 종류마다 경기 첫 발동만(멈춤이 너무 잦지 않게). 향유고래는 따로(cine pause)
    O.procs.forEach(function (v) { if (seen[v.fish] || !rp.players[v.pid]) return; seen[v.fish] = true; rp.cutscenes.push({ t: v.t, key: 'shark_fish', fish: v.fish, team: v.team, pid: v.pid, label: FISH_KO[v.fish], len: SHARK_CS }); });
    rp.cutscenes.sort(function (p, q) { return p.t - q.t; });
    // 블로킹 관통: 물고기 공이 네트를 지나는 순간
    O.pierce.forEach(function (o) { var a = rp.ballAt(o.tc - 10), b = rp.ballAt(o.tc + 10); o.dir = a && b && b.x < a.x ? -1 : 1; o.seed = Math.round(o.t * 0.37) % 997; o.pause = { t: o.tc, len: PIERCE_HOLD, o: o }; });
    var pz = O.pierce.filter(function (o) { return o.pause; }).map(function (o) { return o.pause; });
    if (pz.length) rp.cinePauses = (rp.cinePauses || []).concat(pz);
    // 향유고래: 받은 순간 짧게 멈추고(솟아오름) → 엔진 공(머리 위)과 함께 날아가요
    O.whales.forEach(function (w) {
      w.x0 = isFinite(w.x0) ? w.x0 : (rp.players[w.pid] ? rp.players[w.pid].x : net);
      w.x1 = isFinite(w.x1) ? w.x1 : (w.team === 0 ? L - 3 : 3);
      w.dir = w.x1 > w.x0 ? 1 : -1;
      var b0 = rp.ballAt(w.t + 1); w.by0 = b0 && b0.vis ? b0.y : 0.9; w.bx0 = b0 && b0.vis ? b0.x : w.x0;
      w.pause = { t: w.t, len: WHALE_PRE, o: w, oceanWhale: { key: 'whale', team: w.team, pid: w.pid, label: '향유고래' } };
    });
    if (O.whales.length) rp.cinePauses = (rp.cinePauses || []).concat(O.whales.map(function (w) { return w.pause; }));
    // (12/17) 고래가 솟는 동안(멈춘 화면) 리시브 순간의 충격 섬광·스파이크 잔광이 그대로 멈춰 고래를 가렸어요: 멈춘 동안에도 그 연출만 시간이 흐르게 해요
    if (O.whales.length) { var oState = rp.stateAt; rp.stateAt = function (e) { var st = oState.apply(this, arguments), cp = this.cpNow; if (st && cp && cp.o && cp.o.oceanWhale) { var u = cp.u || 0; if (st.impact && st.impact.age != null) st.impact = Object.assign({}, st.impact, { age: st.impact.age + u }); if (u > 140) { st.spike = null; if (st.ball && st.ball.kind === 'spike') st.ball = Object.assign({}, st.ball, { kind: 'pass' }); } /* 스파이크 잔광(공 뒤 가로 빛줄기)은 고래가 솟기 전에 걷어요 */ for (var k in st.players) { var pl = st.players[k]; if (pl && pl.flash && pl.flash.age != null) pl.flash = Object.assign({}, pl.flash, { age: pl.flash.age + u }); } } return st; }; }
    // (12/17) 고래가 솟는 동안 멈춘 화면에 SUPER DIG 섬광이 그대로 남아 고래를 가렸어요: 고래를 부른 리시브의 섬광은 빼요
    if (O.whales.length && rp.powerRecvs) rp.powerRecvs = rp.powerRecvs.filter(function (d) { return !O.whales.some(function (w) { return d.p === w.pid && Math.abs(d.t - w.t) < 80; }); });
    if (O.whales.length) { var oQuiet = rp.cineQuiet; rp.cineQuiet = function (t) { var cp = this.cpNow; if (cp && cp.o && cp.o.oceanWhale && cp.u > 140) return true; return oQuiet ? oQuiet.call(this, t) : false; }; }
    if (O.whales.length && rp.superDigs) rp.superDigs = rp.superDigs.filter(function (d) { return !O.whales.some(function (w) { return d.p === w.pid && Math.abs(d.t - w.t) < 80; }); });
    // 카메라: 향유고래만 직접 잡아요(나머지는 평소처럼 공을 따라가요)
    var oldCam = rp.camXAt, oldCamera = rp.cameraAt;
    function whaleFocus(t) {
      for (var i = 0; i < O.whales.length; i++) {
        var w = O.whales[i], pre = rp.cpNow && rp.cpNow.o === w.pause, d = t - w.t;
        if (pre || (d >= 0 && d < w.landMs + 2400) || (d < 0 && d > -200)) {
          if (pre || d <= 0) return { x: w.bx0 + w.dir * 0.8, y: 2.3, z: 1.2, k: pre ? smooth(rp.cpNow.u / 250) : 1 };
          if (d < w.landMs) { var b = rp.ballAt(t); return { x: b && b.vis ? b.x - w.dir * 1.6 : w.x1, y: 2.4, z: 1, k: 1 }; }
          var dl = d - w.landMs; return { x: w.x1, y: 2.2, z: 1 + 0.35 * Math.exp(-dl / 260) + 0.08 * (1 - smooth(dl / 1400)), k: 1 - smooth((dl - 1800) / 600) };
        }
      }
      for (var j = 0; j < O.pierce.length; j++) { // 블로킹 관통: 네트의 관통 지점으로 확 당겼다가 풀려요
        var o = O.pierce[j]; if (!o.pause) continue; var hp = rp.cpNow && rp.cpNow.o === o.pause, dp = t - o.tc;
        if (hp) return { x: rp.court.netX, y: o.y, z: 1 + 0.55 * easeOut(rp.cpNow.u / 70), k: easeOut(rp.cpNow.u / 70), zk: true };
        if (dp >= 0 && dp < 650) { var rk = 1 - smooth(dp / 650); return { x: rp.court.netX, y: o.y, z: 1 + 0.55 * rk, k: rk, zk: true }; }
      }
      return null;
    }
    rp.camXAt = function (t) { var base = oldCam.call(this, t), f = whaleFocus(t); return f ? base + (f.x - base) * f.k : base; };
    rp.cameraAt = function (t) { var c = oldCamera.call(this, t), f = whaleFocus(t); if (f && f.zk) { if (f.k < 0.02) return c; var cz = c.z || 1; return f.z > cz ? { z: f.z, x: f.x, y: f.y, pin: true } : c; } return f && f.k > 0.5 && f.z > 1.001 ? { z: Math.max(c.z || 1, f.z), x: f.x, y: f.y, pin: true } : c; };
    if (O.whales.length) { // 슬로모션(화면·연출 시간표 둘 다)
      var oRate = rp.rateAt, oSlow = rp.slowAt;
      rp.rateAt = function (e) { return Math.min(oRate.call(this, e), whaleRate(O.whales, e)); };
      rp.slowAt = function (t) { var v = oSlow.call(this, t), d = this.hitStops && this.hitStops.length ? t - this.lagAt(t) : t; return Math.min(v, whaleRate(O.whales, d)); };
    }
    // (12/17) 효과음 신호: sfx.js가 rp.cosmicCues를 읽어 경기 시각에 맞춰 소리를 내요
    var Q = (rp.cosmicCues || []).slice();
    var csFish = {}; rp.cutscenes.forEach(function (c) { if (c.key === 'shark_fish') csFish[c.t] = 1; });
    O.procs.forEach(function (v) { if (!csFish[v.t]) Q.push({ t: v.t, fn: 'dsFish', e: { fish: v.fish } }); }); // 컷신이 있는 발동은 컷신 소리가 대신해요
    O.hits.forEach(function (v) { Q.push({ t: v.t, fn: 'dsBite', e: { fish: v.fish } }); });
    O.hits.forEach(function (v) { for (var k = 1; v.t + k * v.tickMs <= v.bleedUntil + 1; k++) Q.push({ t: v.t + k * v.tickMs, fn: 'dsBleedTick', e: {} }); }); // (12/17) 출혈 한 틱마다 묵직한 '퍽'
    O.pierce.forEach(function (o) { if (o.tc != null) { Q.push({ t: o.tc, fn: 'dsPierce', e: {} }); Q.push({ t: o.tc + 1, fn: 'dsPierceGo', e: {} }); } });
    O.whales.forEach(function (w) { Q.push({ t: w.t, fn: 'dsWhaleRise', e: {} }); Q.push({ t: w.t + w.landMs, fn: 'dsWhaleBoom', e: {} }); Q.push({ t: w.t + w.landMs + SLAP_HIT, fn: 'dsWaveHit', e: {} }); });
    O.waves.forEach(function (v) { Q.push({ t: v.t, fn: 'dsTsunami', e: {} }); });
    O.splashes.forEach(function (v) { Q.push({ t: v.t, fn: 'dsTsuHit', e: { heal: v.heal } }); });
    O.sand.forEach(function (v) { Q.push({ t: v.t, fn: 'dsSand', e: {} }); });
    O.tidal.forEach(function (v) { Q.push({ t: v.t + 1, fn: 'dsTidal', e: {} }); });
    Q.sort(function (a, b) { return a.t - b.t; }); rp.cosmicCues = Q;
    rp.ocean = O;
  }
  // 지금 공에 붙어 있는 물고기(발동 뒤 ~ 상대가 받기·득점·다음 랠리 전까지)
  function carried(O, t) {
    var k = lastLE(O.procs, t); if (k < 0) return null;
    var v = O.procs[k];
    for (var i = 0; i < O.clears.length; i++) { if (O.clears[i] > t) break; if (O.clears[i] > v.t) return null; }
    return v;
  }

  /* ================= 물고기 그림(머리가 +x, 길이 1 = sz) ================= */
  // flap: 꼬리·지느러미 흔들림(라디안), bend: 몸 휘어짐
  function drawPiranha(c, sz, flap, bend, open) {
    var L = sz, H = sz * 0.62;
    c.save();
    // 꼬리(갈라진 지느러미)
    c.save(); c.translate(-L * 0.42, 0); c.rotate(flap);
    var tg = c.createLinearGradient(-L * 0.3, 0, 0, 0); tg.addColorStop(0, '#5E1A12'); tg.addColorStop(1, '#2B3B44');
    c.fillStyle = tg; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(-L * 0.14, -H * 0.2, -L * 0.3, -H * 0.5); c.quadraticCurveTo(-L * 0.2, -H * 0.05, -L * 0.24, 0); c.quadraticCurveTo(-L * 0.2, H * 0.05, -L * 0.3, H * 0.5); c.quadraticCurveTo(-L * 0.14, H * 0.2, 0, 0); c.fill();
    c.restore();
    c.rotate(bend * 0.3);
    // 등지느러미·뒷지느러미
    c.fillStyle = '#22323A'; c.beginPath(); c.moveTo(-L * 0.12, -H * 0.4); c.quadraticCurveTo(-L * 0.02, -H * 0.78, L * 0.1, -H * 0.44); c.closePath(); c.fill();
    c.fillStyle = '#8E2416'; c.beginPath(); c.moveTo(-L * 0.22, H * 0.3); c.quadraticCurveTo(-L * 0.18, H * 0.58, -L * 0.02, H * 0.36); c.closePath(); c.fill();
    // 몸통: 짙은 청회색 등 → 붉은 배
    var bg = c.createLinearGradient(0, -H * 0.5, 0, H * 0.5); bg.addColorStop(0, '#2E4550'); bg.addColorStop(0.45, '#4D6670'); bg.addColorStop(0.62, '#E4502F'); bg.addColorStop(1, '#9E2814');
    c.fillStyle = bg; c.beginPath();
    c.moveTo(-L * 0.44, 0); c.bezierCurveTo(-L * 0.3, -H * 0.55, L * 0.2, -H * 0.62, L * 0.42, -H * 0.12);
    c.lineTo(L * 0.46, H * 0.02); c.bezierCurveTo(L * 0.3, H * 0.6, -L * 0.25, H * 0.55, -L * 0.44, 0); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(10,18,22,0.85)'; c.lineWidth = Math.max(1, sz * 0.03); c.stroke();
    // 비늘 반짝임
    c.strokeStyle = 'rgba(190,225,235,0.28)'; c.lineWidth = Math.max(0.6, sz * 0.012);
    for (var i = 0; i < 4; i++) { c.beginPath(); c.arc(-L * 0.18 + i * L * 0.1, -H * 0.05, H * 0.14, -0.9, 0.9); c.stroke(); }
    // 아래턱(튀어나온 주걱턱)과 이빨
    var jaw = open || 0;
    c.fillStyle = '#B83A22'; c.beginPath(); c.moveTo(L * 0.2, H * 0.12); c.quadraticCurveTo(L * 0.42, H * (0.36 + jaw * 0.2), L * 0.5, H * (0.08 + jaw * 0.2)); c.lineTo(L * 0.3, H * 0.06); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#FFF8EC';
    for (i = 0; i < 4; i++) { var tx = L * (0.29 + i * 0.05); c.beginPath(); c.moveTo(tx, H * (0.06 + jaw * 0.1)); c.lineTo(tx + L * 0.022, H * (-0.08 + jaw * 0.1)); c.lineTo(tx + L * 0.045, H * (0.06 + jaw * 0.1)); c.closePath(); c.fill(); }
    // 성난 눈
    c.fillStyle = '#FFE1A8'; c.beginPath(); c.arc(L * 0.26, -H * 0.16, H * 0.13, 0, 6.283); c.fill();
    c.fillStyle = '#C8161E'; c.beginPath(); c.arc(L * 0.275, -H * 0.16, H * 0.085, 0, 6.283); c.fill();
    c.fillStyle = '#08090B'; c.beginPath(); c.arc(L * 0.28, -H * 0.16, H * 0.045, 0, 6.283); c.fill();
    c.strokeStyle = '#0C1418'; c.lineWidth = Math.max(1, sz * 0.035); c.beginPath(); c.moveTo(L * 0.15, -H * 0.36); c.lineTo(L * 0.36, -H * 0.24); c.stroke();
    c.restore();
  }
  function drawWhiteShark(c, sz, flap, bend, open) {
    var L = sz, H = sz * 0.36, jaw = open || 0;
    c.save();
    c.save(); c.translate(-L * 0.4, 0); c.rotate(flap); // 초승달 꼬리
    c.fillStyle = '#5F7884'; c.beginPath(); c.moveTo(L * 0.04, 0); c.quadraticCurveTo(-L * 0.1, -H * 0.5, -L * 0.2, -H * 1.35); c.quadraticCurveTo(-L * 0.08, -H * 0.55, -L * 0.06, 0); c.quadraticCurveTo(-L * 0.08, H * 0.4, -L * 0.16, H * 0.95); c.quadraticCurveTo(-L * 0.05, H * 0.35, L * 0.04, 0); c.fill();
    c.restore();
    c.rotate(bend * 0.25);
    c.fillStyle = '#566F7B'; c.beginPath(); c.moveTo(-L * 0.08, -H * 0.62); c.quadraticCurveTo(-L * 0.02, -H * 1.55, L * 0.1, -H * 1.5); c.quadraticCurveTo(L * 0.05, -H * 1.0, L * 0.12, -H * 0.66); c.closePath(); c.fill(); // 높은 등지느러미
    var bg = c.createLinearGradient(0, -H, 0, H); bg.addColorStop(0, '#4F6875'); bg.addColorStop(0.5, '#7D96A1'); bg.addColorStop(0.56, '#EDF4F5'); bg.addColorStop(1, '#C9D7DA');
    c.fillStyle = bg; c.beginPath();
    c.moveTo(-L * 0.42, 0); c.bezierCurveTo(-L * 0.2, -H * 0.85, L * 0.25, -H * 0.95, L * 0.5, -H * 0.12);
    c.quadraticCurveTo(L * 0.54, H * 0.05, L * 0.44, H * 0.2);
    c.bezierCurveTo(L * 0.2, H * 0.85, -L * 0.2, H * 0.7, -L * 0.42, 0); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(14,26,32,0.85)'; c.lineWidth = Math.max(1, sz * 0.02); c.stroke();
    c.fillStyle = '#5F7884'; c.beginPath(); c.moveTo(L * 0.06, H * 0.35); c.quadraticCurveTo(-L * 0.02, H * 1.15, -L * 0.14, H * 1.1); c.quadraticCurveTo(-L * 0.02, H * 0.7, -L * 0.04, H * 0.3); c.closePath(); c.fill(); // 가슴지느러미
    c.strokeStyle = 'rgba(30,44,52,0.7)'; c.lineWidth = Math.max(0.8, sz * 0.012); // 아가미
    for (var i = 0; i < 4; i++) { c.beginPath(); c.moveTo(L * (0.18 - i * 0.035), -H * 0.3); c.quadraticCurveTo(L * (0.15 - i * 0.035), 0, L * (0.17 - i * 0.035), H * 0.28); c.stroke(); }
    // 벌린 입: 분홍 잇몸 + 삼각 이빨 두 줄
    c.fillStyle = '#5A1420'; c.beginPath(); c.moveTo(L * 0.26, H * 0.18); c.quadraticCurveTo(L * 0.4, H * (0.15 + jaw * 0.35), L * 0.47, H * (0.15 + jaw * 0.1)); c.quadraticCurveTo(L * 0.4, H * (0.5 + jaw * 0.5), L * 0.24, H * 0.32); c.closePath(); c.fill();
    c.fillStyle = '#FFFFFF';
    for (i = 0; i < 6; i++) { var tx = L * (0.27 + i * 0.033); c.beginPath(); c.moveTo(tx, H * 0.19); c.lineTo(tx + L * 0.016, H * (0.3 + jaw * 0.08)); c.lineTo(tx + L * 0.032, H * 0.19); c.closePath(); c.fill(); }
    for (i = 0; i < 5; i++) { tx = L * (0.27 + i * 0.033); c.beginPath(); c.moveTo(tx, H * (0.42 + jaw * 0.35)); c.lineTo(tx + L * 0.016, H * (0.32 + jaw * 0.3)); c.lineTo(tx + L * 0.032, H * (0.42 + jaw * 0.35)); c.closePath(); c.fill(); }
    c.fillStyle = '#050608'; c.beginPath(); c.arc(L * 0.34, -H * 0.14, H * 0.1, 0, 6.283); c.fill(); // 검은 눈
    c.fillStyle = 'rgba(255,255,255,0.8)'; c.beginPath(); c.arc(L * 0.35, -H * 0.17, H * 0.03, 0, 6.283); c.fill();
    c.restore();
  }
  // 오징어: 몸통(외투막)이 -x, 팔이 +x 쪽(먹잇감 쪽)으로 뻗어요. t = 꿈틀거림 위상
  function drawSquidBody(c, sz, t, alpha) {
    var L = sz, pulse = 1 + 0.04 * Math.sin((t || 0) / 140), i;
    c.save(); c.globalAlpha *= alpha == null ? 1 : alpha;
    // 끝의 마름모 지느러미(물결치듯)
    var fw = L * 0.24 * (1 + 0.12 * Math.sin((t || 0) / 110));
    c.fillStyle = '#9E3A86'; c.beginPath(); c.moveTo(-L * 0.62, 0); c.quadraticCurveTo(-L * 0.74, -fw, -L * 0.98, -fw * 0.15); c.lineTo(-L * 1.0, 0); c.lineTo(-L * 0.98, fw * 0.15); c.quadraticCurveTo(-L * 0.74, fw, -L * 0.62, 0); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(40,6,32,0.8)'; c.lineWidth = Math.max(1, sz * 0.015); c.stroke();
    // 길쭉한 외투막(머리 쪽이 굵고 끝으로 가늘어져요)
    var mg = c.createLinearGradient(0, -L * 0.14, 0, L * 0.14); mg.addColorStop(0, '#E98ACB'); mg.addColorStop(0.45, '#C24C9E'); mg.addColorStop(1, '#6E1F5E');
    c.fillStyle = mg; c.beginPath(); c.moveTo(L * 0.02, -L * 0.13 * pulse); c.bezierCurveTo(-L * 0.3, -L * 0.16 * pulse, -L * 0.7, -L * 0.1, -L * 0.96, 0); c.bezierCurveTo(-L * 0.7, L * 0.1, -L * 0.3, L * 0.16 * pulse, L * 0.02, L * 0.13 * pulse); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = 'rgba(255,200,240,0.55)'; // 색소 점
    for (i = 0; i < 12; i++) { c.beginPath(); c.arc(-L * (0.08 + rnd(i * 3 + 1) * 0.7), (rnd(i * 5 + 2) - 0.5) * L * 0.16 * (1 - rnd(i * 3 + 1) * 0.6), L * (0.01 + rnd(i + 4) * 0.014), 0, 6.283); c.fill(); }
    c.strokeStyle = 'rgba(255,220,245,0.45)'; c.lineWidth = Math.max(1, sz * 0.012); c.beginPath(); c.moveTo(-L * 0.05, -L * 0.08); c.quadraticCurveTo(-L * 0.45, -L * 0.1, -L * 0.85, -L * 0.02); c.stroke(); // 윗면 광택
    // 머리(팔 뿌리) + 큰 눈
    c.fillStyle = '#B5448F'; c.beginPath(); c.ellipse(L * 0.08, 0, L * 0.1, L * 0.11, 0, 0, 6.283); c.fill();
    c.fillStyle = '#FFE08A'; c.beginPath(); c.arc(L * 0.07, -L * 0.03, L * 0.055, 0, 6.283); c.fill();
    c.fillStyle = '#12040C'; c.beginPath(); c.ellipse(L * 0.075, -L * 0.03, L * 0.018, L * 0.045, 0, 0, 6.283); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.85)'; c.beginPath(); c.arc(L * 0.06, -L * 0.05, L * 0.012, 0, 6.283); c.fill();
    c.restore();
  }
  // 굵기가 가늘어지는 촉수(점 목록을 따라) + 빨판
  function tentacle(c, pts, w0, w1, col, colHi, suck) {
    var n = pts.length, i;
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (i = 0; i < n - 1; i++) {
      var k = i / (n - 1), w = lerp(w0, w1, k);
      c.strokeStyle = col; c.lineWidth = w + 1.6; c.beginPath(); c.moveTo(pts[i][0], pts[i][1]); c.lineTo(pts[i + 1][0], pts[i + 1][1]); c.stroke();
    }
    for (i = 0; i < n - 1; i++) {
      var k2 = i / (n - 1), w2 = lerp(w0, w1, k2);
      c.strokeStyle = colHi; c.lineWidth = w2 * 0.45; c.beginPath(); c.moveTo(pts[i][0], pts[i][1] - w2 * 0.18); c.lineTo(pts[i + 1][0], pts[i + 1][1] - w2 * 0.18); c.stroke();
    }
    if (suck) { c.fillStyle = '#FCE3F2'; for (i = 1; i < n - 1; i += 2) { var w3 = lerp(w0, w1, i / (n - 1)); c.beginPath(); c.arc(pts[i][0], pts[i][1] + w3 * 0.22, Math.max(0.8, w3 * 0.16), 0, 6.283); c.fill(); } }
  }
  function fishDraw(c, kind, sz, flap, bend, open, t) {
    if (kind === 'piranha') drawPiranha(c, sz, flap, bend, open);
    else if (kind === 'whiteshark') drawWhiteShark(c, sz, flap, bend, open);
    else { drawSquidBody(c, sz * 0.9, t); }
  }

  /* ================= ① 배경 ================= */
  function arena(R) {
    var c = R.ctx, w = R.w, h = R.h, t = R._oceanTime || 0, i;
    var g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0C4058'); g.addColorStop(0.42, '#0A2C40'); g.addColorStop(1, '#05131D');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    c.save(); c.globalCompositeOperation = 'lighter';
    glow(c, w * 0.5, -h * 0.15, Math.max(w, h) * 0.6, '#3FB9C9', 0.22); // 수면 쪽 빛
    for (i = 0; i < 7; i++) { // 흔들리는 빛줄기
      var x = w * (0.05 + i * 0.15) + Math.sin(t / 4300 + i * 1.7) * w * 0.03, sw = w * (0.04 + 0.03 * rnd(i)), al = 0.07 + 0.05 * (0.5 + 0.5 * Math.sin(t / 2100 + i * 2.3));
      var rg = c.createLinearGradient(0, 0, 0, h * 0.85); rg.addColorStop(0, colorA('#BFF6F3', al)); rg.addColorStop(1, colorA('#5FD8DA', 0));
      c.fillStyle = rg; c.beginPath(); c.moveTo(x - sw * 0.4, 0); c.lineTo(x + sw * 0.4, 0); c.lineTo(x + sw * 2.4 + w * 0.08, h * 0.85); c.lineTo(x + sw * 0.6 + w * 0.08, h * 0.85); c.closePath(); c.fill();
    }
    c.restore();
    // 먼 해초 숲과 물고기 떼(실루엣)
    c.save(); c.fillStyle = 'rgba(3,16,22,0.55)';
    for (i = 0; i < 11; i++) {
      var kx = (i * 97 + 23) % w, kh = h * (0.18 + 0.14 * rnd(i + 4)), sway = Math.sin(t / 1500 + i) * 10;
      c.beginPath(); c.moveTo(kx - 5, h * 0.8); c.bezierCurveTo(kx - 8 + sway * 0.4, h * 0.8 - kh * 0.4, kx + sway, h * 0.8 - kh * 0.7, kx + sway * 1.3, h * 0.8 - kh); c.bezierCurveTo(kx + 5 + sway, h * 0.8 - kh * 0.6, kx + 7 + sway * 0.3, h * 0.8 - kh * 0.3, kx + 5, h * 0.8); c.closePath(); c.fill();
    }
    c.fillStyle = 'rgba(4,22,30,0.5)';
    for (i = 0; i < 14; i++) {
      var fx = ((i * 53 + t * 0.016 * (1 + (i % 3) * 0.2)) % (w + 80)) - 40, fy = h * (0.25 + 0.06 * Math.sin(i * 1.3)) + Math.sin(t / 900 + i) * 4;
      c.beginPath(); c.ellipse(fx, fy, 7, 2.6, 0, 0, 6.283); c.fill(); c.beginPath(); c.moveTo(fx - 6, fy); c.lineTo(fx - 11, fy - 3); c.lineTo(fx - 11, fy + 3); c.closePath(); c.fill();
    }
    c.restore();
    // 물결 무늬(코트 아래쪽)
    c.save(); c.strokeStyle = 'rgba(120,226,228,0.10)'; c.lineWidth = 1;
    for (i = 0; i < 14; i++) { var yy = h * (0.58 + (i % 7) * 0.05) + Math.sin(t / 1700 + i) * 3; c.beginPath(); for (var xx = 0; xx <= w; xx += 18) { var cy = yy + Math.sin(xx / 41 + t / 1200 + i) * 3 + Math.sin(xx / 17 - t / 1900) * 1.4; if (xx === 0) c.moveTo(xx, cy); else c.lineTo(xx, cy); } c.stroke(); }
    c.restore();
    // 떠오르는 기포
    c.save(); c.strokeStyle = 'rgba(200,250,250,0.35)'; c.lineWidth = 1;
    for (i = 0; i < 18; i++) { var u = ((t / (5200 + (i % 4) * 900)) + rnd(i)) % 1, bx = w * rnd(i + 30) + Math.sin(t / 700 + i) * 6, by = h * (1 - u * 0.9); c.globalAlpha = Math.sin(Math.PI * u) * 0.9; c.beginPath(); c.arc(bx, by, 1.2 + (i % 3) * 1.1, 0, 6.283); c.stroke(); }
    c.restore(); c.globalAlpha = 1;
  }

  /* ================= ③ 모래사장 ================= */
  function sandPatch(R, v, t) {
    var age = t - v.t, fade = t > v.until ? 1 - clamp((t - v.until) / 900, 0, 1) : 1; if (age < 0 || fade <= 0) return;
    var c = R.ctx, s = R.s, x = R.X(v.x), g = R.ground, rx = Math.abs(R.X(v.x + v.r) - x), ry = s * 0.2, grow = easeOut(age / 380), i;
    rx *= 0.3 + 0.7 * grow;
    c.save(); c.globalAlpha = fade;
    var wg = c.createRadialGradient(x, g, rx * 0.5, x, g, rx * 1.12); wg.addColorStop(0, 'rgba(120,92,48,0.0)'); wg.addColorStop(0.75, 'rgba(96,70,34,0.55)'); wg.addColorStop(1, 'rgba(60,44,22,0)');
    c.save(); c.translate(x, g); c.scale(1, ry / rx); c.fillStyle = wg; c.beginPath(); c.arc(0, 0, rx * 1.12, 0, 6.283); c.fill(); c.restore(); // 젖은 테두리
    c.save(); c.translate(x, g - ry * 0.1); c.scale(1, ry / rx);
    var sg = c.createRadialGradient(-rx * 0.25, -rx * 0.35, rx * 0.1, 0, 0, rx); sg.addColorStop(0, '#F6DFA4'); sg.addColorStop(0.55, SEA.sand); sg.addColorStop(1, SEA.sandLo);
    c.fillStyle = sg; c.beginPath(); c.arc(0, 0, rx, 0, 6.283); c.fill();
    c.clip();
    c.strokeStyle = 'rgba(150,112,58,0.55)'; c.lineWidth = Math.max(1, s * 0.03) * rx / ry * 0.25; // 바람 결
    for (i = 0; i < 6; i++) { var yy = -rx * 0.75 + i * rx * 0.3; c.beginPath(); for (var k = 0; k <= 12; k++) { var xx = -rx + k * rx / 6, yv = yy + Math.sin(k * 0.9 + i + v.seed) * rx * 0.05; if (!k) c.moveTo(xx, yv); else c.lineTo(xx, yv); } c.stroke(); }
    c.restore();
    for (i = 0; i < 46; i++) { // 모래알
      var a = rnd(v.seed + i * 3.1) * 6.283, rr = Math.sqrt(rnd(v.seed + i * 7.7)) * 0.95;
      c.fillStyle = i % 4 === 0 ? '#FFF2C8' : i % 4 === 1 ? '#9A7942' : '#C9A764';
      c.beginPath(); c.arc(x + Math.cos(a) * rx * rr, g - ry * 0.1 + Math.sin(a) * ry * rr, Math.max(0.6, s * 0.011), 0, 6.283); c.fill();
    }
    // 조개·불가사리
    var shx = x - rx * 0.45, shy = g - ry * 0.05;
    c.fillStyle = '#F4E3C6'; c.strokeStyle = 'rgba(120,84,50,0.8)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(shx - s * 0.1, shy); c.quadraticCurveTo(shx, shy - s * 0.17, shx + s * 0.1, shy); c.closePath(); c.fill(); c.stroke();
    for (i = -2; i <= 2; i++) { c.beginPath(); c.moveTo(shx, shy); c.lineTo(shx + i * s * 0.04, shy - s * 0.1); c.stroke(); }
    var stx = x + rx * 0.5, sty = g - ry * 0.12; c.fillStyle = '#F2895C'; c.beginPath();
    for (i = 0; i < 10; i++) { var aa = -Math.PI / 2 + i * Math.PI / 5, r0 = i % 2 ? s * 0.045 : s * 0.11; c.lineTo(stx + Math.cos(aa) * r0, sty + Math.sin(aa) * r0 * 0.5); }
    c.closePath(); c.fill();
    c.save(); c.globalCompositeOperation = 'lighter'; // 반짝임
    for (i = 0; i < 6; i++) { var tw = Math.sin(t / 260 + i * 1.9); if (tw > 0.55) spark4(c, x + (rnd(v.seed + i) - 0.5) * rx * 1.5, g - ry * 0.1 + (rnd(v.seed + i + 9) - 0.5) * ry * 1.2, s * 0.06, '#FFF4D0', (tw - 0.55) * 2 * fade); }
    c.restore();
    if (age < 700) { // 생길 때 솟는 모래 분수
      for (i = 0; i < 26; i++) {
        var an = Math.PI * (0.12 + 0.76 * rnd(v.seed + i * 2.3)), sp = s * (1.6 + 2.2 * rnd(v.seed + i * 5.9)), tt = age / 1000;
        var px = x + Math.cos(an) * sp * tt * 0.9, py = g - (Math.sin(an) * sp * tt - 0.5 * s * 9.8 * tt * tt);
        if (py > g) continue; c.globalAlpha = fade * (1 - age / 700); c.fillStyle = i % 3 ? '#E8CC8E' : '#FFF0C4';
        c.beginPath(); c.arc(px, py, Math.max(1, s * (0.025 + 0.02 * rnd(i))), 0, 6.283); c.fill();
      }
    }
    c.restore();
  }

  /* ================= ④ 쓰나미 ================= */
  function waveFront(v, t) { return v.x0 + (v.x1 - v.x0) * clamp((t - v.t) * v.speed / (1000 * Math.max(0.1, Math.abs(v.x1 - v.x0))), 0, 1); }
  // 화면 좌표의 거대한 파도: fx = 파도 앞(바닥), g = 바닥, H = 높이(px), Lb = 뒤로 이어지는 길이(px), dir = 진행 방향, ph = 위상(ms), a = 투명도
  function bigWave(c, fx, g, H, Lb, dir, ph, a, seed, s) {
    if (a <= 0.01 || H < 2) return;
    var i, k, d = dir, cr = fx - d * H * 0.12, lipX = fx + d * H * 0.32, lipY = g - H * 0.66, tipX = fx + d * H * 0.2, tipY = g - H * 0.4;
    c.save(); c.globalAlpha = a;
    // 물 몸통
    var bg = c.createLinearGradient(0, g - H, 0, g); bg.addColorStop(0, 'rgba(190,248,246,0.92)'); bg.addColorStop(0.25, 'rgba(70,206,216,0.86)'); bg.addColorStop(0.7, 'rgba(18,120,148,0.86)'); bg.addColorStop(1, 'rgba(8,70,96,0.9)');
    c.fillStyle = bg; c.beginPath(); c.moveTo(fx - d * Lb, g);
    for (k = 0; k <= 16; k++) { var u = k / 16, xb = fx - d * Lb * (1 - u) - d * H * 0.12 * u, yb = g - H * (0.08 + 0.92 * Math.pow(u, 1.7)) + Math.sin(u * 9 + ph / 230) * H * 0.02 * (1 - u); c.lineTo(xb, yb); }
    c.quadraticCurveTo(cr + d * H * 0.32, g - H * 1.04, lipX, lipY); // 마루에서 앞으로 말림
    c.quadraticCurveTo(lipX + d * H * 0.02, tipY + H * 0.05, tipX, tipY); // 입술 끝(아래로)
    c.quadraticCurveTo(fx - d * H * 0.06, g - H * 0.5, fx - d * H * 0.02, g - H * 0.22); // 안쪽 면(배럴)
    c.quadraticCurveTo(fx + d * H * 0.02, g - H * 0.06, fx + d * H * 0.1, g);
    c.closePath(); c.fill();
    // 배럴 안쪽 그늘 + 빛 띠
    c.save(); c.clip();
    var shg = c.createRadialGradient(fx - d * H * 0.05, g - H * 0.42, H * 0.04, fx - d * H * 0.05, g - H * 0.42, H * 0.4); shg.addColorStop(0, 'rgba(4,40,58,0.55)'); shg.addColorStop(1, 'rgba(4,40,58,0)');
    c.fillStyle = shg; c.fillRect(fx - H, g - H * 1.1, H * 2, H * 1.2);
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < 6; i++) { var ly = g - H * (0.2 + i * 0.12) + Math.sin(ph / 300 + i) * H * 0.02; c.strokeStyle = 'rgba(160,250,248,' + (0.16 - i * 0.015) + ')'; c.lineWidth = Math.max(1, H * 0.012); c.beginPath(); c.moveTo(fx - d * Lb * (0.9 - i * 0.1), g - H * 0.05); c.quadraticCurveTo(fx - d * H * (0.6 + i * 0.1), ly, fx - d * H * 0.05, ly - H * 0.08); c.stroke(); }
    c.restore();
    // 마루 거품(두꺼운 흰 띠 + 몽글몽글)
    c.strokeStyle = SEA.foam; c.lineCap = 'round'; c.lineWidth = Math.max(2, H * 0.05);
    c.beginPath(); c.moveTo(cr - d * H * 0.55, g - H * 0.86); c.quadraticCurveTo(cr + d * H * 0.2, g - H * 1.06, lipX, lipY); c.quadraticCurveTo(lipX + d * H * 0.02, tipY + H * 0.05, tipX, tipY); c.stroke();
    c.fillStyle = SEA.foam;
    for (i = 0; i < 16; i++) { var uu = i / 15, qx = lerp(cr - d * H * 0.5, lipX, uu) + Math.sin(ph / 120 + i * 2.1) * H * 0.012, qy = lerp(g - H * 0.88, lipY, uu) - Math.sin(Math.PI * uu) * H * 0.13; c.beginPath(); c.arc(qx, qy, H * (0.025 + 0.02 * rnd(seed + i)), 0, 6.283); c.fill(); }
    // 바닥 거품(앞쪽에서 들끓음)
    for (i = 0; i < 22; i++) { var bx = fx + d * H * (0.15 - rnd(seed + i * 3) * 0.9), by = g - H * (0.02 + 0.07 * rnd(seed + i * 5)) - Math.abs(Math.sin(ph / 140 + i)) * H * 0.04; c.globalAlpha = a * (0.6 + 0.4 * rnd(i)); c.beginPath(); c.arc(bx, by, H * (0.02 + 0.03 * rnd(seed + i * 7)), 0, 6.283); c.fill(); }
    // 물보라: 마루에서 뒤로 흩날려요
    for (i = 0; i < 30; i++) {
      var life = 700, ag = (ph + rnd(seed + i) * life) % life, f = ag / life, sx0 = lerp(cr - d * H * 0.4, lipX, rnd(seed + i * 11)), sy0 = g - H * (0.9 + 0.1 * rnd(i));
      var px = sx0 - d * H * (0.1 + 0.5 * rnd(seed + i * 13)) * f, py = sy0 - H * 0.35 * f + H * 0.7 * f * f;
      c.globalAlpha = a * (1 - f) * 0.9; c.fillStyle = i % 4 ? SEA.foam : SEA.aqua; c.beginPath(); c.arc(px, py, Math.max(1, H * 0.014 * (1 - f * 0.5)), 0, 6.283); c.fill();
    }
    c.restore();
  }
  function tsunamiBack(R, v, t) {
    if (t < v.t || t > v.until + 900) return;
    var s = R.s, g = R.ground, fxm = waveFront(v, t), fx = R.X(fxm), dir = v.x1 > v.x0 ? 1 : -1, sd = R.X(1) - R.X(0);
    var grow = easeOut((t - v.t) / 650), end = 1 - smooth((t - v.until + 600) / 1500), H = s * 4.6 * grow * Math.max(0.15, end);
    // 지나간 자리에 남는 얕은 물
    var back = Math.abs(fx - R.X(v.x0));
    if (back > 4) { var c = R.ctx; c.save(); var wg = c.createLinearGradient(fx, 0, fx - dir * back, 0); wg.addColorStop(0, 'rgba(70,206,216,0.45)'); wg.addColorStop(1, 'rgba(70,206,216,0)'); c.fillStyle = wg; c.fillRect(Math.min(fx, fx - dir * back), g - s * 0.12, back, s * 0.14); c.restore(); }
    bigWave(R.ctx, fx, g, H, Math.abs(sd) * 4.2, dir, t - v.t, 1, v.seed, s);
  }
  function tsunamiFront(R, v, t, st) {
    if (t < v.t || t > v.until + 900) return;
    var c = R.ctx, s = R.s, g = R.ground, fx = R.X(waveFront(v, t)), dir = v.x1 > v.x0 ? 1 : -1, grow = easeOut((t - v.t) / 650), H = s * 4.6 * grow, i;
    // 파도 속에 있는 선수 위로 물 막(얇게) → 휩쓸리는 느낌
    c.save(); var vg = c.createLinearGradient(fx, 0, fx - dir * s * 2.4, 0); vg.addColorStop(0, 'rgba(90,220,228,0.32)'); vg.addColorStop(1, 'rgba(90,220,228,0)');
    c.fillStyle = vg; c.beginPath(); c.moveTo(fx + dir * s * 0.1, g); c.quadraticCurveTo(fx, g - H * 0.5, fx - dir * s * 0.3, g - H * 0.75); c.lineTo(fx - dir * s * 2.4, g - H * 0.6); c.lineTo(fx - dir * s * 2.4, g); c.closePath(); c.fill();
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < 10; i++) { var ag = (t - v.t + i * 97) % 600, f = ag / 600; glow(c, fx + dir * s * (0.1 + f * 0.5) - dir * rnd(v.seed + i) * s * 0.6, g - H * (0.1 + 0.5 * rnd(i + 3)) - f * s * 0.4, s * 0.12 * (1 - f), SEA.aqua, 0.5 * (1 - f) * grow); }
    c.restore();
  }
  function splashHit(R, v, t, st) {
    var age = t - v.t, p = st.players[v.pid]; if (!p || age < 0 || age > 900) return;
    var c = R.ctx, s = R.s, x = R.X(p.x), y = R.ground - s * (1.1 + (p.jump || 0)), k = age / 900, i;
    c.save(); c.globalCompositeOperation = 'lighter';
    if (v.heal) { // 초록빛 물방울이 감싸며 회복
      glow(c, x, y, s * (0.6 + 0.6 * k), '#5CF2B4', 0.5 * (1 - k));
      for (i = 0; i < 10; i++) { var a = rnd(v.seed + i) * 6.283, r = s * (0.5 - 0.3 * k); glow(c, x + Math.cos(a + k * 3) * r, y + s * 0.4 - k * s * 1.1 + Math.sin(a) * s * 0.2, s * 0.07, i % 2 ? '#A8FFD8' : '#5CF2B4', 0.9 * (1 - k)); }
      c.globalCompositeOperation = 'source-over'; c.fillStyle = 'rgba(168,255,216,' + (1 - k) + ')'; F.font(c, Math.max(10, s * 0.32), 900); c.textAlign = 'center'; c.fillText('+', x + s * 0.4, y - s * (0.6 + 0.5 * k));
    } else { // 하얀 물보라가 터지며 데미지 (+ 선수를 덮치는 물기둥)
      if (age < 600) { c.globalCompositeOperation = 'source-over'; var ph2 = age < 160 ? easeOut(age / 160) : 1 - smooth((age - 160) / 440), H2 = s * 2.6 * ph2, w2 = s * 0.7; var pg2 = c.createLinearGradient(0, R.ground - H2, 0, R.ground); pg2.addColorStop(0, 'rgba(240,255,255,' + 0.9 * ph2 + ')'); pg2.addColorStop(1, 'rgba(70,206,216,' + 0.6 * ph2 + ')'); c.fillStyle = pg2; c.beginPath(); c.moveTo(x - w2, R.ground); c.quadraticCurveTo(x - w2 * 0.4, R.ground - H2 * 0.7, x, R.ground - H2); c.quadraticCurveTo(x + w2 * 0.4, R.ground - H2 * 0.7, x + w2, R.ground); c.closePath(); c.fill(); c.globalCompositeOperation = 'lighter'; }
      for (i = 0; i < 3; i++) { var q = clamp(k * 1.3 - i * 0.15, 0, 1); gRing(c, x, R.ground, s * (0.3 + q * (1.2 + i * 0.4)), s * (0.08 + q * 0.15), SEA.foam, 0.8 * (1 - q), Math.max(1.5, s * 0.05)); }
      c.globalCompositeOperation = 'source-over';
      for (i = 0; i < 18; i++) { var an = Math.PI * (0.1 + 0.8 * rnd(v.seed + i * 3)), sp = s * (1.8 + 2.2 * rnd(v.seed + i * 7)), tt = age / 1000, px = x + Math.cos(an) * sp * tt, py = y + s * 0.4 - (Math.sin(an) * sp * tt - 4.9 * s * tt * tt); c.globalAlpha = 1 - k; c.fillStyle = i % 3 ? SEA.foam : SEA.aqua; c.beginPath(); c.arc(px, py, Math.max(1, s * 0.04 * (1 - k * 0.5)), 0, 6.283); c.fill(); }
    }
    c.restore();
  }

  /* ================= ⑤ 타이달 디그EX 소용돌이 ================= */
  function tidalAura(R, v, t, st, layer) {
    if (t < v.t || t > v.until + 500) return;
    var p = st.players[v.pid]; if (!p || p.slide) return;
    var c = R.ctx, s = R.s, x = R.X(p.x), g = R.ground, base = g - (p.jump || 0) * s, age = t - v.t, a = smooth(age / 300) * (1 - smooth((t - v.until) / 500)), i, k;
    c.save(); c.globalCompositeOperation = 'lighter';
    if (layer === 'back') {
      glow(c, x, base - s * 1.0, s * 1.5, SEA.cyan, 0.28 * a);
      gRing(c, x, g, s * (0.7 + 0.08 * Math.sin(t / 200)), s * 0.14, SEA.aqua, 0.6 * a, Math.max(1.5, s * 0.05)); // 발밑 소용돌이 원반
      gRing(c, x, g, s * (1.05 + 0.1 * Math.sin(t / 260 + 1)), s * 0.2, SEA.foam, 0.3 * a, 1);
    }
    for (k = 0; k < 3; k++) { // 몸을 감는 물줄기 3가닥: 앞(sin>0)은 front, 뒤는 back
      for (i = 0; i < 26; i++) {
        var u = i / 26, ang = t / 260 + k * 2.094 + u * 4.2, front = Math.sin(ang) > 0;
        if ((layer === 'front') !== front) continue;
        var rx = s * (0.55 + 0.15 * k), yy = base - s * (0.15 + u * 1.9), px = x + Math.cos(ang) * rx, py = yy + Math.sin(ang) * s * 0.12;
        var nang = ang + 0.16, nx = x + Math.cos(nang) * rx, ny = base - s * (0.15 + (u + 1 / 26) * 1.9) + Math.sin(nang) * s * 0.12;
        taper(c, px, py, nx, ny, s * 0.07 * (1 - u * 0.6), s * 0.05 * (1 - u * 0.6), k === 1 ? SEA.foam : SEA.aqua, 0.65 * a * (front ? 1 : 0.5) * Math.sin(Math.PI * u));
      }
    }
    if (layer === 'front') for (i = 0; i < 8; i++) { var bu = ((age / 900) + i / 8) % 1; glow(c, x + Math.sin(i * 2.3 + age / 300) * s * 0.5, base - bu * s * 2.3, s * 0.05, SEA.foam, 0.8 * a * Math.sin(Math.PI * bu)); }
    c.restore();
  }

  /* ================= ② 샤크: 공에 붙은 물고기 ================= */
  function ballVel(R, t) { var a = R.replay.ballAt(t - 20), b = R.replay.ballAt(t + 20); if (!a || !b || !a.vis || !b.vis) return null; return { vx: (b.x - a.x) / 0.04, vy: (b.y - a.y) / 0.04 }; }
  function fishOnBall(R, v, t, st) {
    var b = st.ball; if (!b || !b.vis) return;
    var c = R.ctx, s = R.s, bx = R.X(b.x), by = R.Y(b.y), age = t - v.t, vel = ballVel(R, t), i;
    var dirW = v.team === 0 ? 1 : -1, ang;
    if (vel && Math.abs(vel.vx) + Math.abs(vel.vy) > 1.2) ang = Math.atan2(-(vel.vy) * (R.Y(1) - R.Y(0) < 0 ? 1 : -1), vel.vx * (R.X(1) - R.X(0) > 0 ? 1 : -1)); else ang = dirW > 0 ? 0 : Math.PI;
    var pop = age < 420 ? easeOut(age / 260) * (1 + 0.25 * Math.sin(clamp(age / 420, 0, 1) * Math.PI)) : 1;
    var sz = s * (v.fish === 'whiteshark' ? 1.25 : v.fish === 'squid' ? 1.05 : 0.85) * pop, br = s * 0.2;
    c.save(); c.globalCompositeOperation = 'lighter';
    glow(c, bx, by, s * 0.9, FISH_COL[v.fish], 0.32 + 0.1 * Math.sin(t / 90)); // 물고기 빛
    for (i = 0; i < 10; i++) { var bu = ((t / 520) + i / 10) % 1; glow(c, bx - Math.cos(ang) * (br + sz * (0.4 + bu * 1.2)) + Math.sin(i * 3.1 + t / 150) * s * 0.12, by + Math.sin(ang) * (br + sz * (0.4 + bu * 1.2)) - bu * s * 0.2, s * 0.05 * (1 - bu * 0.5), SEA.foam, 0.7 * (1 - bu)); } // 기포 꼬리
    c.restore();
    c.save(); c.translate(bx, by); c.rotate(-ang);
    var flap = Math.sin(t / 55) * 0.55, bend = Math.sin(t / 55 + 1) * 0.4;
    if (v.fish === 'squid') { // 오징어: 몸통은 뒤, 팔 8개가 공을 감싸 쥐어요
      c.save(); c.translate(-br - sz * 0.35, 0); drawSquidBody(c, sz * 0.75, t); c.restore();
      for (i = 0; i < 8; i++) {
        var side = i % 2 ? 1 : -1, sp = (i >> 1) / 3, pts = [], wig = Math.sin(t / 110 + i) * 0.25;
        for (var k = 0; k <= 6; k++) { var u = k / 6, ax = lerp(-br - sz * 0.22, br * 0.9, u), ay = side * (sz * 0.08 * (1 - u) + Math.sin(u * Math.PI) * br * (1.1 + sp * 0.4)) + Math.sin(u * 5 + t / 90 + i) * s * 0.03 * u + wig * u * s * 0.1; pts.push([ax, ay]); }
        tentacle(c, pts, s * 0.07, s * 0.025, '#8E2F78', '#E795CF', true);
      }
    } else {
      c.translate(-br - sz * 0.44, 0); // 입이 공 가장자리에 닿게
      fishDraw(c, v.fish, sz, flap, bend, 0.6 + 0.3 * Math.sin(t / 70), t);
    }
    c.restore();
  }
  // 블로킹 관통: 네트 위에서 물빛 충격 + 파편
  // (12/17 Song) 블로킹 관통: 공이 네트를 지나는 순간 PIERCE_HOLD만큼 멈추고(히트스탑) 카메라가 당겨진 채 임팩트 프레임 → 풀리면 블록 벽이 산산이 부서져 날아가요
  function pierceAge(R, o, t) { var cp = R.replay.cpNow; if (cp && cp.o === o.pause) return { hold: true, a: cp.u }; return { hold: false, a: t < o.tc ? t - o.tc - 1000 : PIERCE_HOLD + (t - o.tc) }; }
  function pierceFx(R, o, t) {
    if (o.tc == null) return; var A = pierceAge(R, o, t), a = A.a; if (a < -40 || a > PIERCE_HOLD + 900) return;
    var c = R.ctx, s = R.s, x = R.X(R.replay.court.netX), y = R.Y(o.y), g = R.ground, col = FISH_COL[o.fish] || SEA.aqua, i;
    var sx = R.X(1) - R.X(0) > 0 ? 1 : -1, dx = o.dir * sx, nh = R.Y(0) - R.Y(R.replay.court.netHeight || 2.43);
    if (A.hold || a < PIERCE_HOLD) { // ① 멈춘 순간: 임팩트 프레임(어둡게 + 방사 집중선 + 균열 + 섬광)
      var hu = clamp(a / PIERCE_HOLD, 0, 1), pop = easeOut(clamp(a / 90, 0, 1));
      c.save();
      c.fillStyle = 'rgba(2,16,26,' + (0.5 * pop) + ')'; c.fillRect(x - s * 30, g - s * 30, s * 60, s * 34);
      c.globalCompositeOperation = 'lighter';
      for (i = 0; i < 40; i++) { var an = rnd(o.seed + i * 5) * 6.283, r0 = s * (0.7 + 0.5 * rnd(i + 3)), r1 = s * (4 + 6 * rnd(o.seed + i)); taper(c, x + Math.cos(an) * r1, y + Math.sin(an) * r1, x + Math.cos(an) * r0, y + Math.sin(an) * r0, s * (0.03 + 0.05 * rnd(i + 9)), 0.5, i % 3 ? '#E9FFFF' : col, 0.75 * pop); }
      glow(c, x, y, s * (1.6 + 0.6 * hu), col, 0.85 * pop);
      glow(c, x, y, s * 0.9, '#FFFFFF', 0.9 * pop);
      spark4(c, x, y, s * (1.2 + 0.8 * pop) * (1 + 0.12 * Math.sin(a / 25)), '#FFFFFF', pop);
      c.restore();
      // 블록 벽에 번지는 균열(네트 위 빛 벽)
      c.save(); c.globalAlpha = pop; c.strokeStyle = '#E9FFFF'; c.lineCap = 'round';
      var wg = c.createLinearGradient(0, g - nh - s * 1.2, 0, g - nh * 0.6); wg.addColorStop(0, 'rgba(160,240,255,0.05)'); wg.addColorStop(1, 'rgba(160,240,255,0.32)');
      c.fillStyle = wg; c.fillRect(x - s * 0.08, g - nh - s * 1.4, s * 0.16, nh * 0.45 + s * 1.4);
      for (i = 0; i < 9; i++) { var ca = rnd(o.seed + i * 13) * 6.283, len = s * (0.5 + 1.1 * rnd(i + 21)) * easeOut(hu * 1.5), px = x, py = y; c.lineWidth = Math.max(1, s * 0.035); c.beginPath(); c.moveTo(px, py);
        for (var j = 1; j <= 4; j++) { px = x + Math.cos(ca + (rnd(i * 7 + j) - 0.5) * 0.6) * len * j / 4 * 0.35; py = y + Math.sin(ca + (rnd(i * 5 + j) - 0.5) * 0.6) * len * j / 4; c.lineTo(px, py); } c.stroke(); }
      c.restore();
      // 공을 문 물고기 지느러미가 벽을 가르는 빛
      // (12/17 Song) 백상아리가 이빨로 블로킹을 물어뜯어요: 거대 턱이 크게 벌어졌다가 블록 손 위에서 콰직 닫혀요
      var snap = easeOut(clamp((a - 40) / 200, 0, 1)), jx = x - dx * s * 0.75 + dx * s * 0.55 * snap, shk = a > 240 ? Math.sin(a / 14) * s * 0.03 : 0;
      jaws(c, jx + shk, y, s * 1.5, 1 - snap, dx > 0 ? 0 : Math.PI, '#E9FFFF', pop);
      if (snap > 0.9) { c.save(); c.globalCompositeOperation = 'lighter'; for (i = 0; i < 12; i++) { var ta = rnd(o.seed + i * 9) * 6.283, tl = s * (0.5 + 1.4 * rnd(i + 5)) * clamp((a - 200) / 80, 0, 1); taper(c, x + Math.cos(ta) * s * 0.3, y + Math.sin(ta) * s * 0.3, x + Math.cos(ta) * tl, y + Math.sin(ta) * tl, s * 0.05, 0.5, i % 2 ? '#FF5A5A' : '#FFFFFF', 0.9); } glow(c, x, y, s * 1.0, '#FF4655', 0.45 * clamp((a - 200) / 80, 0, 1)); c.restore(); }
      if (A.hold) return;
    }
    // ② 풀린 뒤: 블록 벽 파편·물 충격파·관통 궤적·글자
    var d = a - PIERCE_HOLD, k = clamp(d / 900, 0, 1);
    c.save(); c.globalCompositeOperation = 'lighter';
    glow(c, x, y, s * (1.2 + 2 * easeOut(k)), col, 0.75 * (1 - smooth(d / 500)));
    for (i = 0; i < 3; i++) { var q = clamp(d / 520 - i * 0.14, 0, 1); if (q > 0 && q < 1) gRing(c, x + dx * s * 0.6 * q, y, s * (0.3 + q * (1.6 + i * 0.7)) * 0.45, s * (0.3 + q * (1.6 + i * 0.7)), i % 2 ? SEA.aqua : SEA.foam, 0.95 * (1 - q), Math.max(1.5, s * 0.08 * (1 - q))); }
    if (d < 360) spark4(c, x, y, s * 1.6 * (1 - d / 360), '#FFFFFF', 1 - d / 360);
    for (i = 0; i < 16; i++) { var la = (rnd(o.seed + i) - 0.5) * 0.7, ll = s * (1.5 + 3 * rnd(i + 2)) * easeOut(clamp(d / 260, 0, 1)), ly = y + (rnd(i + 7) - 0.5) * s * 0.8; taper(c, x + dx * ll * Math.cos(la), ly + ll * Math.sin(la) * 0.3, x, ly, s * 0.05, 0.5, '#E9FFFF', 0.7 * (1 - smooth(d / 420))); }
    c.restore();
    // 백상아리 소멸: 닫힌 턱이 부서져 물방울·거품으로 흩어져요(상대에게 옮겨 붙지 않고 여기서 끝)
    if (d < 700) {
      var jf = 1 - smooth((d - 120) / 220); if (jf > 0.01) jaws(c, x - dx * s * 0.2, y, s * 1.5 * (1 + 0.25 * easeOut(clamp(d / 200, 0, 1))), 0, dx > 0 ? 0 : Math.PI, '#E9FFFF', jf);
      c.save(); for (i = 0; i < 46; i++) { var dsp = s * (2.5 + 5 * rnd(o.seed + i * 5)), dan = (rnd(o.seed + i * 3) - 0.5) * Math.PI * 1.6; drop(c, x, y, dan + (dx > 0 ? 0 : Math.PI), dsp, Math.max(0, d - 80) / 1000, s, g, Math.max(1, s * (0.04 + 0.06 * rnd(i + 8))), i % 3 ? SEA.foam : '#B9E4EE', 1 - smooth((d - 120) / 580)); } c.restore();
      c.save(); c.globalCompositeOperation = 'lighter'; for (i = 0; i < 10; i++) { var bq = clamp((d - 60 - i * 25) / 500, 0, 1); if (bq > 0 && bq < 1) { c.strokeStyle = colorA('#E9FFFF', 0.8 * (1 - bq)); c.lineWidth = Math.max(1, s * 0.03); c.beginPath(); c.arc(x + (rnd(i + o.seed) - 0.5) * s * 2.2 * bq + dx * s * 0.6 * bq, y - bq * s * 1.6 + (rnd(i + 4) - 0.5) * s * 0.8, s * (0.1 + 0.16 * rnd(i + 9)), 0, 6.283); c.stroke(); } } c.restore();
    }
    // 부서진 블록 벽 조각(유리처럼 반짝이며 공 방향으로 날아가 떨어져요)
    c.save();
    for (i = 0; i < 22; i++) {
      var sp = s * (3 + 5 * rnd(o.seed + i * 7)), an2 = (rnd(o.seed + i * 3) - 0.35) * 1.4, tt = d / 1000, ox = x + (rnd(i + 40) - 0.5) * s * 0.3, oy = y + (rnd(i + 41) - 0.5) * s * 1.2;
      var px2 = ox + dx * Math.cos(an2) * sp * tt, py2 = oy - Math.sin(an2) * sp * tt + 4.9 * s * tt * tt * 1.4; if (py2 > g) continue;
      var sz = s * (0.1 + 0.18 * rnd(i + 50)), al = 1 - k;
      c.save(); c.translate(px2, py2); c.rotate(rnd(i) * 6 + d / (90 + 60 * rnd(i + 2)) * (i % 2 ? 1 : -1));
      c.globalAlpha = al * 0.85; c.fillStyle = i % 3 ? 'rgba(190,245,255,0.8)' : col; c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(1, s * 0.02);
      c.beginPath(); c.moveTo(-sz, -sz * 0.6); c.lineTo(sz * 0.8, -sz * 0.9); c.lineTo(sz * 0.5, sz * 0.7); c.lineTo(-sz * 0.6, sz * 0.4); c.closePath(); c.fill(); c.stroke();
      c.restore();
    }
    c.restore();
    // 글자: 크게 튀어나왔다가 사라져요
    var ta = smooth(d / 60) * (1 - smooth((d - 650) / 250));
    if (ta > 0.01) {
      var sc = 1 + 0.6 * (1 - easeOut(clamp(d / 220, 0, 1))), fs = Math.max(13, s * 0.5) * sc, tx = x + dx * s * 1.2, ty = y - s * 1.1 - s * 0.25 * easeOut(k);
      c.save(); c.globalAlpha = ta; c.textAlign = 'center'; c.textBaseline = 'middle'; F.font(c, fs, 900);
      
      var tg = c.createLinearGradient(0, ty - fs / 2, 0, ty + fs / 2); tg.addColorStop(0, '#FFFFFF'); tg.addColorStop(1, col); c.fillStyle = tg; c.fillText('블로킹 관통!', tx, ty);
      F.font(c, fs * 0.32, 800); c.globalAlpha = ta * 0.9; c.fillStyle = '#BFF6F6'; c.fillText('BLOCK PIERCE', tx, ty + fs * 0.62);
      c.restore();
    }
  }

  // 발동 알림(매번): 샤크 발밑에서 물기둥 고리가 터지고, 공 위로 물고기 이름이 크게 떠올라요 → 무엇이 붙었는지 바로 알 수 있게
  function procFx(R, v, t, st) {
    var age = t - v.t; if (age < 0 || age > 1300) return;
    var c = R.ctx, s = R.s, p = st.players[v.pid], k = age / 1300, col = FISH_COL[v.fish] || SEA.aqua, i;
    if (p) {
      var x = R.X(p.x), g = R.ground;
      c.save(); c.globalCompositeOperation = 'lighter';
      for (i = 0; i < 3; i++) { var q = clamp(age / 700 - i * 0.12, 0, 1); if (q > 0 && q < 1) gRing(c, x, g, s * (0.3 + q * (1.4 + i * 0.5)), s * (0.08 + q * 0.22), i ? SEA.aqua : SEA.foam, 0.9 * (1 - q), Math.max(1.5, s * 0.06 * (1 - q))); }
      glow(c, x, g - s * 0.9, s * 1.3, col, 0.45 * (1 - smooth(age / 600)));
      c.restore();
      if (age < 650) { c.save(); for (i = 0; i < 18; i++) { var an = Math.PI * (0.15 + 0.7 * rnd(v.seed + i * 3)), sp = s * (2 + 2.5 * rnd(v.seed + i * 7)), tt = age / 1000, px = x + Math.cos(an) * sp * tt * (i % 2 ? 1 : -1), py = g - (Math.sin(an) * sp * tt - 4.9 * s * tt * tt); if (py > g) continue; c.globalAlpha = 1 - age / 650; c.fillStyle = i % 3 ? SEA.foam : SEA.aqua; c.beginPath(); c.arc(px, py, Math.max(1, s * 0.045), 0, 6.283); c.fill(); } c.restore(); }
    }
    var b = st.ball; if (!b || !b.vis) return;
    var bx = R.X(b.x) + (v.team === 0 ? 1 : -1) * (R.X(1) - R.X(0)) * 1.6, by = R.Y(b.y) + s * 0.15 - s * 0.3 * easeOut(age / 500), a = smooth(age / 140) * (1 - smooth((age - 950) / 350)), fs = Math.max(12, s * 0.42) * (1 + 0.35 * (1 - easeOut(age / 260)));
    if (a <= 0.01) return;
    c.save(); c.globalAlpha = a; c.textAlign = 'center'; c.textBaseline = 'middle'; F.font(c, fs, 900);
    var txt = (FISH_KO[v.fish] || '') + '!';
    c.fillStyle = col; c.fillText(txt, bx, by);
    c.globalCompositeOperation = 'lighter'; glow(c, bx, by, fs * 1.6, col, 0.35 * a);
    c.restore(); c.textBaseline = 'alphabetic';
  }
  // 물렸을 때: 받은 선수 머리 위로 '출혈!'(오징어는 '휘감김!')이 터져요
  function biteTag(R, v, t, st) {
    var age = t - v.t; if (age < 0 || age > 1200) return;
    var p = st.players[v.target]; if (!p) return;
    var c = R.ctx, s = R.s, x = R.X(p.x), y = R.ground - (p.jump || 0) * s - s * 2.75 - easeOut(age / 600) * s * 0.3, a = smooth(age / 120) * (1 - smooth((age - 850) / 350)), fs = Math.max(11, s * 0.36) * (1 + 0.3 * (1 - easeOut(age / 220)));
    c.save(); c.globalAlpha = a; c.textAlign = 'center'; c.textBaseline = 'middle'; F.font(c, fs, 900);
    var txt = v.fish === 'squid' ? '휘감김 · 출혈!' : '출혈!';
    c.fillStyle = '#FF5A64'; c.fillText(txt, x, y); // (12/17 Song) 검정 테두리 없이
    c.restore(); c.textBaseline = 'alphabetic';
  }

  /* ================= ② 샤크: 물린 선수 ================= */
  function bodyOf(R, p) { var s = R.s, g = R.ground - (p.jump || 0) * s, hip = g - s * 0.7; return { x: R.X(p.x), foot: g, hip: hip, chest: hip - s * 0.58, sh: hip - s * 0.82, head: hip - s * 1.15, f: p.team === 0 ? 1 : -1 }; }
  function biteFx(R, v, t, st, layer) {
    if (t < v.t || t > v.until + 300) return;
    var p = st.players[v.target]; if (!p) return;
    var c = R.ctx, s = R.s, B = bodyOf(R, p), age = t - v.t, out = 1 - smooth((t - v.until) / 300), pin = easeOut(age / 160), i, k;
    if (p.slide) B.chest = R.ground - s * 0.35;
    var bo = out * (1 - smooth((t - v.bleedUntil) / 350)); // (12/17 Song) 출혈은 처음 몇 초만 짧고 굵게, 그 뒤에도 물고기는 붙어 있어요
    if (layer === 'front') bleedTicks(R, v, t, B, p);
    if (v.fish === 'squid') { squidWrap(R, v, t, B, layer, out, age); if (layer === 'front' && bo > 0.01) bleed(R, v, t, B.x, B.chest, bo, age); return; }
    if (layer !== 'front') return;
    var side = -B.f, bx = B.x + side * s * 0.18, byy = v.fish === 'whiteshark' ? B.sh + s * 0.08 : B.chest;
    // 몸부림: 빠른 비틀기 + 떨림 + 몸을 흔들며 물어뜯기
    var thr = Math.sin(age / 38) * 0.5 + Math.sin(age / 23) * 0.18, jit = (rnd(Math.floor(age / 40)) - 0.5) * s * 0.06;
    var sz = s * (v.fish === 'whiteshark' ? 1.55 : 1.0) * (0.4 + 0.6 * pin) * out;
    c.save(); c.translate(bx + jit, byy + jit * 0.5);
    c.scale(-side, 1); c.rotate(-0.4 + thr * 0.6); // 머리(+x)가 선수 쪽, 몸은 바깥으로 비스듬히 아래로 늘어져 몸부림쳐요
    c.translate(-sz * 0.44, 0);
    fishDraw(c, v.fish, sz, Math.sin(age / 30) * 0.9, Math.sin(age / 30 + 1.2) * 0.8, 0.15 + 0.15 * Math.sin(age / 45), t);
    c.restore();
    if (bo > 0.01) bleed(R, v, t, bx, byy, bo, age);
  }
  // 출혈 한 틱: 물린 자리에서 붉은 섬광과 핏방울이 확 튀어요
  function bleedTicks(R, v, t, B, p) {
    var step = v.tickMs || 800, k = Math.floor((t - v.t) / step), ag = (t - v.t) - k * step, tk = v.t + k * step;
    if (k < 1 || tk > v.bleedUntil + 1 || ag > 300) return;
    var c = R.ctx, s = R.s, g = R.ground, y = p.slide ? g - s * 0.35 : B.chest, q = ag / 300, i, sd = v.seed + k * 31;
    c.save(); c.globalCompositeOperation = 'lighter';
    glow(c, B.x, y, s * (0.9 + 1.3 * easeOut(q)), '#FF2B3E', 0.7 * (1 - q));
    if (ag < 110) spark4(c, B.x, y, s * 1.4 * (1 - ag / 110), '#FFE3E6', 1 - ag / 110);
    c.restore();
    c.save(); for (i = 0; i < 18; i++) drop(c, B.x, y, Math.PI * (0.1 + 0.8 * rnd(sd + i * 3)), s * (2.5 + 4 * rnd(sd + i * 7)) * (rnd(sd + i) > 0.5 ? 1 : -1), ag / 1000, s, g, Math.max(1, s * (0.04 + 0.04 * rnd(sd + i + 5))), '#E3192F', 1 - q); c.restore();
  }
  // 출혈: 물린 자리에서 뿜어 나오는 피 방울(중력) + 붉은 맥동 + 바닥 핏자국
  function bleed(R, v, t, x, y, a, age) {
    var c = R.ctx, s = R.s, g = R.ground, i, life = 650;
    c.save(); c.globalCompositeOperation = 'lighter';
    glow(c, x, y, s * (0.55 + 0.15 * Math.sin(age / 90)), '#FF3344', (0.28 + 0.14 * Math.sin(age / 110)) * a);
    c.restore();
    c.save();
    for (i = 0; i < 26; i++) {
      var period = life + 200, born = Math.floor((age - i * 37) / period), ag = (age - i * 37) - born * period; if (ag < 0 || ag > life) continue;
      var sd = v.seed + i * 13 + born * 101, an = -Math.PI * (0.15 + 0.7 * rnd(sd)), sp = s * (1.4 + 2.4 * rnd(sd + 3)), tt = ag / 1000;
      var px = x + Math.cos(an) * sp * tt * (rnd(sd + 5) > 0.5 ? 1 : -1), py = y + Math.sin(an) * sp * tt + 4.9 * s * tt * tt;
      if (py > g) continue;
      var f = ag / life, r = Math.max(1, s * (0.035 + 0.03 * rnd(sd + 7)) * (1 - f * 0.4));
      c.globalAlpha = a * (1 - f * 0.6); c.fillStyle = i % 3 ? SEA.blood : SEA.bloodLo;
      c.beginPath(); c.ellipse(px, py, r * 0.8, r * 1.25, 0, 0, 6.283); c.fill();
    }
    // 바닥 핏자국(떨어진 만큼 번져요)
    c.globalAlpha = 0.45 * a * clamp(age / 800, 0, 1); c.fillStyle = SEA.bloodLo;
    c.beginPath(); c.ellipse(x, g + 1, s * (0.25 + 0.25 * clamp(age / 3000, 0, 1)), s * 0.05, 0, 0, 6.283); c.fill();
    c.restore();
  }
  // 거대 오징어: 어깨 뒤에 몸통, 촉수가 몸통·다리를 칭칭(뒤 반은 back, 앞 반은 front)
  function squidWrap(R, v, t, B, layer, a, age) {
    var c = R.ctx, s = R.s, i, k, grip = easeOut(age / 380) * a, sq = 1 + 0.06 * Math.sin(age / 70); // 조이는 맥동
    if (layer === 'back') { // 몸통은 등 뒤에서 머리 위로 솟아요
      c.save(); c.translate(B.x - B.f * s * 0.25, B.sh - s * 0.15); c.rotate(-B.f * 0.5 - Math.PI / 2 + Math.sin(age / 200) * 0.08); c.scale(1, B.f);
      drawSquidBody(c, s * 1.3 * grip, t); c.restore();
      c.save(); c.globalCompositeOperation = 'lighter'; glow(c, B.x, B.chest, s * 1.2, '#C04F9E', 0.25 * a); c.restore();
      for (i = 0; i < 5; i++) { var ip = ((age / 1400) + i / 5) % 1; c.save(); c.globalAlpha = 0.35 * a * (1 - ip); c.fillStyle = '#1A0A1E'; c.beginPath(); c.arc(B.x - B.f * s * (0.3 + ip * 0.8) + Math.sin(i * 2) * s * 0.2, B.sh - s * 0.1 - ip * s * 0.5, s * (0.12 + ip * 0.3), 0, 6.283); c.fill(); c.restore(); } // 먹물
    }
    var rows = [B.sh + s * 0.08, B.chest + s * 0.12, B.hip - s * 0.05, B.hip + s * 0.3, B.foot - s * 0.18];
    for (k = 0; k < rows.length; k++) {
      var pts = [], rx = s * (k < 3 ? 0.36 : 0.26) * sq, yc = rows[k], tilt = (k % 2 ? 1 : -1) * s * 0.08, frontHalf = layer === 'front';
      for (i = 0; i <= 10; i++) {
        var u = i / 10, ang = frontHalf ? lerp(0, Math.PI, u) : lerp(Math.PI, 2 * Math.PI, u);
        if (u > grip + 0.05 && grip < 1) break;
        pts.push([B.x + Math.cos(ang) * rx, yc + Math.sin(ang) * s * 0.1 + Math.cos(ang) * tilt]);
      }
      if (pts.length > 1) tentacle(c, pts, s * (k < 3 ? 0.13 : 0.1), s * 0.07, frontHalf ? '#9C3486' : '#5E1C52', frontHalf ? '#F0A2D6' : '#9C5590', frontHalf);
    }
    if (layer === 'front') { // 끝이 꿈틀거리며 늘어진 촉수 두 가닥
      for (i = 0; i < 2; i++) { var pts2 = [], sd = i ? 1 : -1; for (var j = 0; j <= 8; j++) { var u2 = j / 8; pts2.push([B.x + sd * s * (0.35 + u2 * 0.5), B.chest + s * (0.1 + u2 * 0.6) + Math.sin(u2 * 6 + age / 120 + i) * s * 0.08]); } tentacle(c, pts2, s * 0.08 * grip, s * 0.02, '#9C3486', '#F0A2D6', true); }
    }
  }

  /* ================= ② 향유고래 ================= */
  // 몸길이 Lw(px), 머리가 +x. 하이라이트는 위쪽.
  function drawSpermWhale(c, Lw, t, flap) {
    var H = Lw * 0.24, i;
    c.save();
    c.save(); c.translate(-Lw * 0.47, 0); c.rotate(flap); // 꼬리지느러미
    var fg = c.createLinearGradient(0, -H, 0, H); fg.addColorStop(0, '#5D7F92'); fg.addColorStop(1, '#2B4352');
    c.fillStyle = fg; c.beginPath(); c.moveTo(Lw * 0.02, 0); c.quadraticCurveTo(-Lw * 0.06, -H * 0.3, -Lw * 0.15, -H * 1.05); c.quadraticCurveTo(-Lw * 0.06, -H * 0.85, -Lw * 0.03, -H * 0.1); c.lineTo(-Lw * 0.05, 0); c.lineTo(-Lw * 0.03, H * 0.1); c.quadraticCurveTo(-Lw * 0.06, H * 0.85, -Lw * 0.15, H * 1.05); c.quadraticCurveTo(-Lw * 0.06, H * 0.3, Lw * 0.02, 0); c.fill();
    c.strokeStyle = 'rgba(8,20,28,0.8)'; c.lineWidth = Math.max(1, Lw * 0.004); c.stroke();
    c.restore();
    // 몸통: 뒤로 갈수록 가늘고, 머리는 크고 네모져요(몸의 1/3)
    var bg = c.createLinearGradient(0, -H, 0, H); bg.addColorStop(0, '#7FA2B4'); bg.addColorStop(0.3, '#4F7183'); bg.addColorStop(0.75, '#2C4857'); bg.addColorStop(1, '#1C303C');
    c.fillStyle = bg; c.beginPath();
    c.moveTo(-Lw * 0.48, 0);
    c.bezierCurveTo(-Lw * 0.36, -H * 0.4, -Lw * 0.18, -H * 0.78, Lw * 0.02, -H * 0.86); // 등
    c.lineTo(Lw * 0.4, -H * 0.92); c.quadraticCurveTo(Lw * 0.52, -H * 0.9, Lw * 0.53, -H * 0.5); // 네모난 이마
    c.lineTo(Lw * 0.53, H * 0.25); c.quadraticCurveTo(Lw * 0.5, H * 0.5, Lw * 0.38, H * 0.5);
    c.lineTo(Lw * 0.1, H * 0.62); c.bezierCurveTo(-Lw * 0.15, H * 0.7, -Lw * 0.35, H * 0.4, -Lw * 0.48, 0); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(6,16,22,0.85)'; c.lineWidth = Math.max(1.2, Lw * 0.005); c.stroke();
    c.save(); c.clip();
    var rim = c.createLinearGradient(0, -H, 0, -H * 0.55); rim.addColorStop(0, 'rgba(190,246,250,0.75)'); rim.addColorStop(1, 'rgba(190,246,250,0)'); // 윗면 물빛 림 라이트
    c.fillStyle = rim; c.fillRect(-Lw, -H, Lw * 2, H * 0.45);
    c.strokeStyle = 'rgba(200,230,236,0.22)'; c.lineWidth = Math.max(1, Lw * 0.004); // 뒤쪽 주름
    for (i = 0; i < 9; i++) { var rx = -Lw * 0.34 + i * Lw * 0.045; c.beginPath(); c.moveTo(rx, H * 0.4); c.quadraticCurveTo(rx + Lw * 0.02, 0, rx + Lw * 0.005, -H * 0.55); c.stroke(); }
    c.fillStyle = 'rgba(220,236,238,0.22)'; // 따개비·흉터
    for (i = 0; i < 14; i++) { c.beginPath(); c.ellipse(Lw * (0.1 + rnd(i * 3) * 0.4), -H * (0.2 + rnd(i * 7) * 0.6), Lw * 0.008, Lw * 0.004, rnd(i) * 3, 0, 6.283); c.fill(); }
    c.restore();
    // 등 혹과 마디
    c.fillStyle = '#3F6072'; c.beginPath(); c.moveTo(-Lw * 0.2, -H * 0.72); c.quadraticCurveTo(-Lw * 0.15, -H * 1.0, -Lw * 0.08, -H * 0.8); c.quadraticCurveTo(-Lw * 0.03, -H * 0.92, Lw * 0.0, -H * 0.84); c.closePath(); c.fill();
    // 가슴지느러미
    c.fillStyle = '#2F4C5C'; c.beginPath(); c.moveTo(Lw * 0.18, H * 0.4); c.quadraticCurveTo(Lw * 0.12, H * 0.95, Lw * 0.02, H * 1.0); c.quadraticCurveTo(Lw * 0.1, H * 0.6, Lw * 0.08, H * 0.42); c.closePath(); c.fill();
    // 가는 아래턱 + 작은 이빨, 입 선
    c.fillStyle = '#D7E3E4'; c.beginPath(); c.moveTo(Lw * 0.14, H * 0.55); c.lineTo(Lw * 0.46, H * 0.42); c.quadraticCurveTo(Lw * 0.48, H * 0.52, Lw * 0.42, H * 0.56); c.lineTo(Lw * 0.14, H * 0.66); c.closePath(); c.fill();
    c.fillStyle = '#FFFFFF'; for (i = 0; i < 7; i++) { var tx = Lw * (0.2 + i * 0.035); c.beginPath(); c.moveTo(tx, H * (0.53 - i * 0.012)); c.lineTo(tx + Lw * 0.008, H * (0.45 - i * 0.012)); c.lineTo(tx + Lw * 0.016, H * (0.52 - i * 0.012)); c.closePath(); c.fill(); }
    c.strokeStyle = '#12222B'; c.lineWidth = Math.max(1, Lw * 0.004); c.beginPath(); c.moveTo(Lw * 0.1, H * 0.5); c.lineTo(Lw * 0.47, H * 0.38); c.stroke();
    // 눈(입 끝 근처, 작고 빛나는)
    c.fillStyle = '#071820'; c.beginPath(); c.ellipse(Lw * 0.15, H * 0.3, Lw * 0.016, Lw * 0.011, 0, 0, 6.283); c.fill();
    c.fillStyle = '#BFF6F6'; c.beginPath(); c.arc(Lw * 0.155, H * 0.29, Lw * 0.004, 0, 6.283); c.fill();
    c.restore();
  }
  // wave: 몸 물결 세기(0~1), ph: 물결 위상, roll: 몸 비틀기 각도(라디안, cos로 납작해졌다 배가 보였다 해요)
  function drawWhaleMove(c, Lw, t, flap, wave, ph, roll) {
    var rs = roll ? Math.cos(roll) : 1; if (Math.abs(rs) < 0.22) rs = rs < 0 ? -0.22 : 0.22;
    c.save(); c.save(); c.globalCompositeOperation = 'lighter'; glow(c, Lw * 0.05, 0, Lw * 0.62, SEA.cyan, 0.28); c.restore(); if (rs !== 1) c.scale(1, rs);
    if (!wave) { drawSpermWhale(c, Lw, t, flap); c.restore(); return; }
    var N = 22, X0 = -Lw * 0.64, X1 = Lw * 0.56, W = (X1 - X0) / N;
    function off(x) { var xn = (x - X0) / (X1 - X0), am = wave * Lw * 0.06 * Math.pow(1 - xn, 1.8); return am * Math.sin(ph - xn * 2.6); }
    for (var i = 0; i < N; i++) {
      var xa = X0 + i * W, xb = xa + W, xm = (xa + xb) / 2, yo = off(xm), sl = (off(xb) - off(xa)) / W;
      c.save(); c.beginPath(); c.rect(xa - (i ? 0.8 : Lw), -Lw, W + (i ? 1.6 : Lw) + (i === N - 1 ? Lw : 0), Lw * 2); c.clip();
      c.translate(xm, yo); c.rotate(Math.atan(sl) * 0.85); c.translate(-xm, 0);
      drawSpermWhale(c, Lw, t, i === 0 ? flap + Math.atan(sl) * 0.6 : flap);
      c.restore();
    }
    // 몸 비틀 때 배 쪽 반짝임
    if (rs < 0.6) { c.globalCompositeOperation = 'lighter'; glow(c, Lw * 0.15, 0, Lw * 0.35, '#BFF6F6', 0.25 * (1 - Math.max(0, rs) / 0.6)); }
    c.restore();
  }
  // 꼬리 줄기 + 꼬리지느러미만(착수 뒤 물 밖으로 솟는 꼬리)
  function drawFluke(c, Lw, flap) {
    var H = Lw * 0.24;
    var sg = c.createLinearGradient(0, -H * 0.4, 0, H * 0.4); sg.addColorStop(0, '#6F93A6'); sg.addColorStop(1, '#22394A');
    c.fillStyle = sg; c.beginPath(); c.moveTo(0, -H * 0.42); c.quadraticCurveTo(-Lw * 0.18, -H * 0.3, -Lw * 0.34, -H * 0.12); c.lineTo(-Lw * 0.34, H * 0.12); c.quadraticCurveTo(-Lw * 0.18, H * 0.3, 0, H * 0.42); c.closePath(); c.fill();
    c.strokeStyle = 'rgba(6,16,22,0.85)'; c.lineWidth = Math.max(1, Lw * 0.005); c.stroke();
    c.save(); c.translate(-Lw * 0.33, 0); c.rotate(flap);
    var fg = c.createLinearGradient(0, -H, 0, H); fg.addColorStop(0, '#6E92A4'); fg.addColorStop(1, '#2B4352');
    c.fillStyle = fg; c.beginPath(); c.moveTo(Lw * 0.02, 0); c.quadraticCurveTo(-Lw * 0.07, -H * 0.4, -Lw * 0.17, -H * 1.25); c.quadraticCurveTo(-Lw * 0.07, -H * 1.0, -Lw * 0.035, -H * 0.12); c.lineTo(-Lw * 0.06, 0); c.lineTo(-Lw * 0.035, H * 0.12); c.quadraticCurveTo(-Lw * 0.07, H * 1.0, -Lw * 0.17, H * 1.25); c.quadraticCurveTo(-Lw * 0.07, H * 0.4, Lw * 0.02, 0); c.fill();
    c.strokeStyle = 'rgba(8,20,28,0.8)'; c.lineWidth = Math.max(1, Lw * 0.004); c.stroke();
    var rim = c.createLinearGradient(0, -H * 1.25, 0, 0); rim.addColorStop(0, 'rgba(200,250,252,0.55)'); rim.addColorStop(1, 'rgba(200,250,252,0)'); c.fillStyle = rim; c.fill();
    c.restore();
  }
  // (12/17 Song) 고래 진행 각도: 솟구친 자세 → 공의 진행 방향(앞뒤로 넓게 평균 내서 부드럽게) → 착수 자세. 고래가 갑자기 뒤집히거나 꺾이지 않아요.
  function angLerp(a, b, k) { var d = ((b - a + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI; return a + d * k; }
  function whaleAng(R, w, d, t, d2) {
    var A = R.replay.ballAt(t - 90), B = R.replay.ballAt(t + 130), vel = -Math.PI / 2;
    if (A && B && A.vis && B.vis) { var dx = R.X(B.x) - R.X(A.x), dy = R.Y(B.y) - R.Y(A.y); if (Math.hypot(dx, dy) > 2) vel = Math.atan2(dy, dx); }
    var pre = -Math.PI / 2 + d2 * 1.0, land = Math.PI / 2 - d2 * 0.45;
    var a1 = angLerp(pre, vel, smooth(d / 500));
    return angLerp(a1, land, smooth((d - (w.landMs - 320)) / 320));
  }
  function whaleState(R, w, t) {
    var rp = R.replay, pre = rp.cpNow && rp.cpNow.o === w.pause;
    if (pre) return { ph: 'pre', u: rp.cpNow.u };
    var d = t - w.t;
    if (d < 0) return null;
    if (d <= w.landMs) return { ph: 'fly', d: d };
    if (d <= w.landMs + BOOM_MS) return { ph: 'boom', d: d - w.landMs };
    return null;
  }
  function backOut(a) { a = clamp(a, 0, 1); var s1 = 1.9; a -= 1; return 1 + a * a * ((s1 + 1) * a + s1); }
  // 중력으로 떨어지는 물방울 한 개(화면 좌표). sp: 초속(px), an: 각도(위가 +), tt: 초
  function drop(c, x0, y0, an, sp, tt, s, g, r, col, a) {
    var px = x0 + Math.cos(an) * sp * tt, py = y0 - (Math.sin(an) * sp * tt - 4.9 * s * tt * tt * 1.25);
    if (py > g || a <= 0.01) return;
    c.globalAlpha = a; c.fillStyle = col;
    var vy = -(Math.sin(an) * sp - 9.8 * s * tt * 1.25), vx = Math.cos(an) * sp, st = Math.max(1, Math.min(3, Math.hypot(vx, vy) / (s * 6)));
    c.save(); c.translate(px, py); c.rotate(Math.atan2(vy, vx)); c.beginPath(); c.ellipse(0, 0, r * st, r, 0, 0, 6.283); c.fill(); c.restore();
  }
  // 바닥을 뚫고 나오는 자리의 물보라 치마(고래 몸이 바닥을 지나는 곳)
  function breachSkirt(R, x, k, ph, seed) {
    if (k <= 0.01) return;
    var c = R.ctx, s = R.s, g = R.ground, i;
    c.save();
    var sg = c.createRadialGradient(x, g, 0, x, g, s * 2.2); sg.addColorStop(0, 'rgba(235,255,255,' + 0.85 * k + ')'); sg.addColorStop(0.6, 'rgba(91,227,230,' + 0.4 * k + ')'); sg.addColorStop(1, 'rgba(91,227,230,0)');
    c.fillStyle = sg; c.beginPath(); c.ellipse(x, g, s * 2.2, s * 1.1, 0, Math.PI, 2 * Math.PI); c.fill();
    c.lineCap = 'round';
    for (i = 0; i < 10; i++) { // 위로 갈라지며 튀는 물 커튼
      var side = (i / 9) * 2 - 1, hh = s * (1.1 + 1.3 * rnd(seed + i)) * k * (0.8 + 0.2 * Math.sin(ph / 70 + i)), bx = x + side * s * 0.55, tx = x + side * s * (1.3 + 0.6 * rnd(i + 3));
      c.strokeStyle = 'rgba(235,255,255,' + 0.75 * k + ')'; c.lineWidth = s * (0.12 - Math.abs(side) * 0.05);
      c.beginPath(); c.moveTo(bx, g); c.quadraticCurveTo((bx + tx) / 2, g - hh, tx, g - hh * 0.55); c.stroke();
    }
    for (i = 0; i < 28; i++) { var life = 520, ag = (ph + rnd(seed + i * 7) * life) % life; drop(c, x + (rnd(seed + i) - 0.5) * s * 0.9, g - s * 0.1, Math.PI * (0.2 + 0.6 * rnd(seed + i * 3)), s * (4 + 4 * rnd(seed + i * 5)), ag / 1000, s, g, Math.max(1, s * 0.045), i % 3 ? SEA.foam : SEA.aqua, k * (1 - ag / life)); }
    c.restore();
  }
  function whaleWorld(R, w, t, layer) {
    var S = whaleState(R, w, t); if (!S) return;
    var c = R.ctx, s = R.s, g = R.ground, Lw = s * 5.6, i, j, dir = w.dir;
    var sx = R.X(1) - R.X(0) > 0 ? 1 : -1, d2 = dir * sx;
    if (S.ph === 'pre') {
      var u = S.u, x0 = R.X(w.bx0 + w.dir * 0.35), ballY = R.Y(w.by0), open = easeOut(u / 500);
      var ru = clamp((u - 480) / 640, 0, 1), rise = backOut(ru), headTop = lerp(g + s * 0.6, g - s * 3.6, rise), tilt = smooth((u - 1080) / 420); // 선수 뒤로 거대한 몸이 솟구쳤다가 공 쪽으로 몸을 기울여요
      if (layer === 'back') { // ① 바닥이 갈라지며 소용돌이가 열리고 빛기둥이 솟아요
        c.save(); c.globalCompositeOperation = 'lighter';
        glow(c, x0, g - s * 1.2, s * (2.2 + 1.2 * open), SEA.cyan, 0.32 * smooth(u / 300) * (1 - 0.5 * smooth((u - 450) / 300)));
        var pg = c.createLinearGradient(0, g - s * 9, 0, g); pg.addColorStop(0, 'rgba(160,250,250,0)'); pg.addColorStop(1, 'rgba(160,250,250,' + 0.22 * smooth(u / 400) + ')');
        c.fillStyle = pg; c.fillRect(x0 - s * 1.1 * open, g - s * 9, s * 2.2 * open, s * 9);
        for (j = 0; j < 4; j++) for (i = 0; i < 22; i++) { // 소용돌이 팔
          var uu = i / 22, an = -u / 160 + j * 1.571 + uu * 3.2, rr = s * (0.25 + 2.3 * uu) * open, an2 = an + 0.15, rr2 = s * (0.25 + 2.3 * (uu + 1 / 22)) * open;
          taper(c, x0 + Math.cos(an) * rr, g + Math.sin(an) * rr * 0.22, x0 + Math.cos(an2) * rr2, g + Math.sin(an2) * rr2 * 0.22, s * 0.09 * (1 - uu * 0.7), s * 0.06 * (1 - uu * 0.7), j % 2 ? SEA.foam : SEA.aqua, 0.8 * (1 - uu));
        }
        for (i = 0; i < 9; i++) { var ca = rnd(w.seed + i * 5) * 6.283, cl = s * (1.2 + 2.2 * rnd(i + 9)) * open; taper(c, x0, g, x0 + Math.cos(ca) * cl, g + Math.sin(ca) * cl * 0.2, s * 0.06, 1, '#DFFFFF', 0.7 * open); } // 빛나는 균열
        c.restore();
        if (u > 440) { // 고래 몸은 선수들 뒤에서 솟아요
        c.save(); c.beginPath(); c.rect(-1e4, -1e4, 2e4, g + 1e4 - 2); c.clip();
        var spin = 0; // (12/17 Song) 솟구칠 때 뒤집지 않아요(자연스럽게)
        c.translate(x0, headTop + Lw * 0.53); c.rotate(-Math.PI / 2 + d2 * (0.5 * (1 - tilt) + 1.0 * tilt) + Math.sin(u / 260) * 0.04 * (1 - tilt)); c.scale(1, d2);
        drawWhaleMove(c, Lw, t, Math.sin(u / 160) * 0.25, 0.55 - 0.15 * tilt, u / 160, spin);
        c.restore();
        // 솟구친 몸에서 쏟아지는 물(몸 축을 따라 떨어지는 물줄기)
        c.save();
        var ax = Math.cos(-Math.PI / 2 + d2 * (0.5 + 0.5 * tilt)), ay = Math.sin(-Math.PI / 2 + d2 * (0.5 + 0.5 * tilt));
        for (i = 0; i < 40; i++) { var life2 = 560, ag2 = (u - 470 + rnd(w.seed + i * 3) * life2) % life2; if (u < 470 + ag2) continue; var kk2 = rnd(w.seed + i * 11), bxp = x0 + ax * Lw * (0.53 - kk2) * 0 + ax * Lw * 0.0, byp = headTop + Lw * 0.53; var px2 = bxp + ax * Lw * (0.45 - kk2 * 0.9) + (rnd(i + 5) - 0.5) * s * 0.9 * (1 + tilt), py2 = byp + ay * Lw * (0.45 - kk2 * 0.9); drop(c, px2, py2, Math.PI * (rnd(i) > 0.5 ? 0.1 : 0.9), s * (0.6 + 1.6 * rnd(i + 7)), ag2 / 1000, s, g, Math.max(1, s * (0.035 + 0.04 * rnd(i + 2))), i % 3 ? SEA.foam : SEA.aqua, 0.85 * (1 - ag2 / life2)); }
        c.restore();
        // 솟구친 순간 바닥을 따라 퍼지는 충격파
        c.save(); c.globalCompositeOperation = 'lighter';
        for (i = 0; i < 3; i++) { var q2 = clamp((u - 470) / 650 - i * 0.12, 0, 1); if (q2 > 0 && q2 < 1) gRing(c, x0, g, s * (0.8 + easeOut(q2) * (6 + i * 2.5)), s * (0.2 + easeOut(q2) * 0.5), i % 2 ? SEA.aqua : SEA.foam, 0.9 * (1 - q2), Math.max(1.5, s * 0.09 * (1 - q2))); }
        c.restore();
        }
        return;
      }
      // ② 물기둥이 터지며 고래 머리가 솟구쳐 공을 머리 위에 얹어요(살짝 지나쳤다 내려앉는 반동)
      for (i = 0; i < 16; i++) { var bu = ((u / 700) + rnd(w.seed + i)) % 1; c.save(); c.globalCompositeOperation = 'lighter'; glow(c, x0 + (rnd(i + 2) - 0.5) * s * 2.6, g - bu * s * 3, s * 0.07, SEA.foam, 0.8 * Math.sin(Math.PI * bu) * (1 - smooth((u - 600) / 300))); c.restore(); }
      if (u > 440) {
        breachSkirt(R, x0, smooth((u - 440) / 120), u, w.seed);
        c.save(); var ea = u - 460; // 솟구칠 때 한 번 크게 터지는 물보라
        if (ea > 0 && ea < 900) for (i = 0; i < 60; i++) drop(c, x0 + (rnd(w.seed + i) - 0.5) * s * 1.4, g - s * 0.2, Math.PI * (0.18 + 0.64 * rnd(w.seed + i * 3)), s * (5 + 7 * rnd(w.seed + i * 7)), ea / 1000, s, g, Math.max(1, s * (0.04 + 0.04 * rnd(i))), i % 4 ? SEA.foam : SEA.aqua, 1 - ea / 900);
        c.restore();
        if (ea > 0 && ea < 260) { c.save(); c.globalCompositeOperation = 'lighter'; spark4(c, x0, g - s * 0.5, s * 2.4 * (1 - ea / 260), '#FFFFFF', 1 - ea / 260); c.restore(); }
      }
      return;
    }
    if (S.ph === 'fly') {
      var b = R.replay.ballAt(t), b2 = R.replay.ballAt(t + 30); if (!b || !b.vis) return;
      var hx = R.X(b.x), hy = R.Y(b.y), ang = whaleAng(R, w, S.d, t, d2);
      // (12/17) 공이 화면 위로 넘어갈 만큼 높이 뜨면 고래 몸이 통째로 화면 밖으로 나가요: 몸은 화면 안쪽에 붙잡아 둬요(공은 화면 위)
      var topW = R.cam ? -R.cam.ty / (R.cam.z || 1) : 0, sA = Math.sin(ang), minY = Math.min(hy, hy - sA * Lw * 0.9) - s * 0.5; hy += Math.max(0, topW + s * 0.4 - minY);
      var ca2 = Math.cos(ang), sa2 = Math.sin(ang), px = hx - ca2 * Lw * 0.45, py = hy - sa2 * Lw * 0.45 + s * 0.3;
      var tailX = hx - ca2 * Lw, tailY = hy - sa2 * Lw + s * 0.3;
      if (layer === 'back') { // 몸 뒤로 휘날리는 물 리본(지나온 길)
        c.save(); c.lineCap = 'round';
        for (j = 0; j < 2; j++) {
          c.beginPath(); var first = true;
          for (i = 0; i <= 14; i++) { var tb = t - i * 45 - 120; if (tb < w.t) break; var bb = R.replay.ballAt(tb); if (!bb || !bb.vis) break; var qx = R.X(bb.x) - ca2 * Lw * 0.6, qy = R.Y(bb.y) - sa2 * Lw * 0.6 + Math.sin(i * 0.9 + t / 90 + j * 3) * s * 0.25 * (j ? 1 : -1); if (first) { c.moveTo(qx, qy); first = false; } else c.lineTo(qx, qy); }
          c.strokeStyle = j ? 'rgba(91,227,230,0.35)' : 'rgba(235,255,255,0.35)'; c.lineWidth = s * (0.55 - j * 0.2); c.stroke();
        }
        c.globalCompositeOperation = 'lighter'; glow(c, px, py, Lw * 0.6, SEA.cyan, 0.3);
        c.restore();
        return;
      }
      c.save(); c.beginPath(); c.rect(-1e4, -1e4, 2e4, g + 1e4 - 2); c.clip();
      c.translate(px, py); c.rotate(ang); if (d2 < 0) c.scale(1, -1);
      drawWhaleMove(c, Lw, t, Math.sin(S.d / 170) * 0.28, 0.5, S.d / 150, 0);
      c.restore();
      // 지나온 자리에 남는 물 고리(몸을 감싸며 뒤로 퍼져요)
      c.save(); c.globalCompositeOperation = 'lighter';
      for (i = 0; i < 6; i++) { var rt = Math.floor(S.d / 230) * 230 - i * 230, ra2 = S.d - rt; if (rt < 0 || ra2 > 900) continue; var rb = R.replay.ballAt(w.t + rt); if (!rb || !rb.vis) continue; var rx2 = R.X(rb.x) - ca2 * Lw * 0.5, ry2 = R.Y(rb.y) - sa2 * Lw * 0.5 + s * 0.3, qq = ra2 / 900;
        c.save(); c.translate(rx2, ry2); c.rotate(ang); c.strokeStyle = colorA(i % 2 ? SEA.aqua : '#E9FFFF', 0.8 * (1 - qq)); c.lineWidth = Math.max(1.2, s * 0.1 * (1 - qq)); c.beginPath(); c.ellipse(0, 0, s * (0.35 + 0.5 * qq), s * (1.1 + 1.6 * easeOut(qq)), 0, 0, 6.283); c.stroke(); c.restore(); }
      c.restore();
      // 몸을 감고 도는 두 줄기 물 나선
      c.save(); c.globalCompositeOperation = 'lighter';
      for (j = 0; j < 2; j++) for (i = 0; i < 26; i++) {
        var uu2 = i / 26, ph2 = S.d / 70 + uu2 * 9 + j * Math.PI, rad = s * (0.75 + 0.35 * uu2), along = Lw * (0.05 + 0.95 * uu2);
        var qx2 = hx - ca2 * along - sa2 * Math.sin(ph2) * rad, qy2 = hy - sa2 * along + ca2 * Math.sin(ph2) * rad + s * 0.3;
        if (qy2 > g) continue;
        glow(c, qx2, qy2, s * 0.09 * (1 - uu2 * 0.5), Math.cos(ph2) > 0 ? SEA.foam : SEA.aqua, (Math.cos(ph2) > 0 ? 0.9 : 0.35) * (1 - uu2 * 0.6));
      }
      // 속도선
      for (i = 0; i < 12; i++) { var off = (rnd(w.seed + i) - 0.5) * s * 2.2, lx = hx - ca2 * (Lw * (0.3 + rnd(i + 4) * 0.9)) - sa2 * off, ly = hy - sa2 * (Lw * (0.3 + rnd(i + 4) * 0.9)) + ca2 * off; taper(c, lx, ly, lx - ca2 * s * 2.2, ly - sa2 * s * 2.2, s * 0.05, 0.5, '#E9FFFF', 0.5); }
      c.restore();
      // 몸에서 떨어지는 물줄기
      c.save();
      for (i = 0; i < 46; i++) {
        var life = 700, born = Math.floor((S.d - i * 23) / 800), ag = S.d - i * 23 - born * 800; if (ag < 0 || ag > life) continue;
        var tb2 = t - ag, bb2 = R.replay.ballAt(tb2); if (!bb2 || !bb2.vis) continue;
        var kk = 0.15 + 0.8 * rnd(i + born * 7);
        drop(c, R.X(bb2.x) - ca2 * Lw * kk + (rnd(i) - 0.5) * s * 0.4, R.Y(bb2.y) - sa2 * Lw * kk + s * 0.5, -Math.PI / 2 + (rnd(i + 3) - 0.5) * 0.6, s * 0.6, ag / 1000, s, g, Math.max(1, s * 0.04), i % 4 ? SEA.foam : SEA.aqua, 0.9 * (1 - ag / life));
      }
      c.restore();
      // 몸이 바닥을 지나는 자리: 솟구칠 때(꼬리가 아직 바닥 아래)와 처박힐 때(머리가 바닥 아래)
      if (tailY > g && hy < g) { var fx = hx + (tailX - hx) * ((g - hy) / (tailY - hy)); breachSkirt(R, fx, 1 - smooth((S.d - 900) / 400), S.d + 1000, w.seed); }
      if (hy + s * 0.3 > g - s * 0.2 && S.d > w.landMs * 0.6) breachSkirt(R, hx, 1, S.d, w.seed + 31);
      return;
    }
    if (S.ph === 'boom') seaBoom(R, w, S.d, layer);
  }
  // 착수 대폭발: 섬광 → 거대한 물기둥(최대 9m)·쌍둥이 기둥·왕관 물줄기·물 돔 → 충격파·바닥 범람 → 물안개·물비가 내려요
  function seaBoom(R, w, d, layer) {
    var c = R.ctx, s = R.s, g = R.ground, x = R.X(w.x1), i, k, Lw = s * 5.6;
    if (layer === 'back') {
      c.save(); c.globalCompositeOperation = 'lighter';
      glow(c, x, g - s * 2, s * (3 + 5 * easeOut(d / 500)), SEA.cyan, 0.75 * (1 - smooth(d / 1800)));
      for (i = 0; i < 6; i++) { var q = clamp(d / 1100 - i * 0.1, 0, 1); if (q > 0 && q < 1) gRing(c, x, g, s * (0.6 + easeOut(q) * (9 + i * 2)), s * (0.15 + easeOut(q) * 0.6), i % 2 ? SEA.aqua : SEA.foam, 0.95 * (1 - q), Math.max(1.5, s * 0.1 * (1 - q))); }
      c.restore();
      // 바닥 범람: 양쪽으로 밀려가는 얕은 물과 거품 끝
      var fl = easeOut(d / 900) * s * 8, fa = 1 - smooth((d - 1200) / 1300);
      if (fa > 0.01) {
        c.save(); var wg = c.createLinearGradient(x - fl, 0, x + fl, 0); wg.addColorStop(0, 'rgba(91,227,230,0)'); wg.addColorStop(0.15, 'rgba(91,227,230,' + 0.5 * fa + ')'); wg.addColorStop(0.5, 'rgba(160,245,245,' + 0.6 * fa + ')'); wg.addColorStop(0.85, 'rgba(91,227,230,' + 0.5 * fa + ')'); wg.addColorStop(1, 'rgba(91,227,230,0)');
        c.fillStyle = wg; c.fillRect(x - fl, g - s * 0.22, fl * 2, s * 0.26);
        c.fillStyle = 'rgba(240,255,255,' + 0.9 * fa + ')';
        for (i = 0; i < 2; i++) { var ex = x + (i ? 1 : -1) * fl * 0.92; for (k = 0; k < 6; k++) { c.beginPath(); c.arc(ex + (rnd(k + i * 9) - 0.5) * s * 0.4, g - s * (0.05 + 0.15 * rnd(k)), s * (0.08 + 0.07 * rnd(k + 3)), 0, 6.283); c.fill(); } }
        c.restore();
      }
      return;
    }
    // 임팩트 프레임: 착수 순간 화면이 어두워지고 하얀 방사선이 튀어요
    if (d < 170) {
      var ia = 1 - d / 170;
      c.save(); c.fillStyle = 'rgba(2,12,20,' + 0.5 * ia + ')'; c.fillRect(x - s * 30, g - s * 30, s * 60, s * 31);
      c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      for (i = 0; i < 26; i++) { var ra3 = rnd(w.seed + i * 7) * Math.PI + Math.PI, r0 = s * (1.2 + rnd(i + 3)), r1 = s * (7 + 6 * rnd(i + 9)); taper(c, x + Math.cos(ra3) * r0, g - s + Math.sin(ra3) * r0, x + Math.cos(ra3) * r1, g - s + Math.sin(ra3) * r1, s * (0.12 + 0.1 * rnd(i)), 0.5, '#FFFFFF', 0.9 * ia); }
      c.restore();
    }
    // 처박히는 고래 꼬리(꼬리지느러미가 마지막으로 물을 때려요)
    if (d < 520) {
      var ang = Math.PI / 2 - w.dir * 0.45 * ((R.X(1) - R.X(0)) > 0 ? 1 : -1), sink = Lw * 0.5 + easeOut(d / 520) * Lw * 0.55;
      c.save(); c.beginPath(); c.rect(-1e4, -1e4, 2e4, g + 1e4 - 2); c.clip();
      c.translate(x + Math.cos(ang) * (sink - Lw), g + Math.sin(ang) * (sink - Lw)); c.rotate(ang); if (Math.cos(ang) < 0) c.scale(1, -1);
      drawWhaleMove(c, Lw, d, Math.sin(d / 130) * 0.3, 0.35 * (1 - d / 520), d / 130, 0); c.restore();
    }
    // 거대한 물기둥: 솟구쳤다가(0~450ms) 꼭대기부터 무너져요
    var colH = d < 450 ? s * 9 * easeOut(d / 450) : s * 9 - 0.5 * 9.8 * s * Math.pow((d - 450) / 1000, 2) * 1.6, colA = 1 - smooth((d - 900) / 900);
    function pillar(cx, hh, wd, a) {
      if (hh < s * 0.2 || a <= 0.01) return;
      var cg = c.createLinearGradient(0, g - hh, 0, g); cg.addColorStop(0, 'rgba(245,255,255,' + 0.95 * a + ')'); cg.addColorStop(0.35, 'rgba(150,240,242,' + 0.8 * a + ')'); cg.addColorStop(1, 'rgba(40,170,190,' + 0.7 * a + ')');
      c.fillStyle = cg; c.beginPath(); c.moveTo(cx - wd, g);
      c.bezierCurveTo(cx - wd * 0.55, g - hh * 0.35, cx - wd * 0.35, g - hh * 0.8, cx - wd * 0.5, g - hh * 0.95);
      c.quadraticCurveTo(cx, g - hh * 1.06, cx + wd * 0.5, g - hh * 0.95);
      c.bezierCurveTo(cx + wd * 0.35, g - hh * 0.8, cx + wd * 0.55, g - hh * 0.35, cx + wd, g); c.closePath(); c.fill();
      c.fillStyle = 'rgba(255,255,255,' + 0.9 * a + ')'; for (var m = 0; m < 9; m++) { c.beginPath(); c.arc(cx + (rnd(m * 3 + hh | 0) - 0.5) * wd * 1.1, g - hh * (0.95 + 0.06 * rnd(m)), wd * (0.12 + 0.1 * rnd(m + 5)), 0, 6.283); c.fill(); }
    }
    c.save();
    pillar(x, colH, s * 1.25, colA);
    var d3 = d - 90; if (d3 > 0) { var h2 = d3 < 420 ? s * 5 * easeOut(d3 / 420) : s * 5 - 4.9 * s * Math.pow((d3 - 420) / 1000, 2) * 1.6; pillar(x - s * 2.6, h2, s * 0.7, colA); pillar(x + s * 2.6, h2 * 0.92, s * 0.7, colA); }
    // 물 돔
    var dm = easeOut(d / 380), da = 1 - smooth((d - 250) / 800);
    if (da > 0.01) { var dg = c.createRadialGradient(x, g, 0, x, g, s * 4 * dm); dg.addColorStop(0, 'rgba(240,255,255,' + 0.75 * da + ')'); dg.addColorStop(0.7, 'rgba(91,227,230,' + 0.5 * da + ')'); dg.addColorStop(1, 'rgba(91,227,230,0)'); c.fillStyle = dg; c.beginPath(); c.ellipse(x, g, s * 4 * dm, s * 2.8 * dm, 0, Math.PI, 2 * Math.PI); c.fill(); }
    // 왕관 물줄기
    c.lineCap = 'round';
    for (k = 0; k < 14; k++) {
      var side = (k / 13) * 2 - 1, hgt = s * (3 + 3 * (1 - Math.abs(side))) * easeOut(d / 500) * (1 - smooth((d - 650) / 900)), bx0 = x + side * s * 1.2, tipX = x + side * s * (2.4 + 2.2 * Math.abs(side)) * easeOut(d / 650);
      if (hgt < 2) continue;
      var jg = c.createLinearGradient(0, g - hgt, 0, g); jg.addColorStop(0, 'rgba(245,255,255,0.95)'); jg.addColorStop(1, 'rgba(70,206,216,0.5)');
      c.strokeStyle = jg; c.lineWidth = s * (0.28 - Math.abs(side) * 0.1); c.beginPath(); c.moveTo(bx0, g); c.quadraticCurveTo((bx0 + tipX) / 2, g - hgt * 1.08, tipX, g - hgt * 0.7); c.stroke();
      c.fillStyle = SEA.foam; c.beginPath(); c.arc(tipX, g - hgt * 0.7, s * 0.15, 0, 6.283); c.fill();
    }
    // 물보라(중력): 크고 작은 물방울 170개
    if (d < 2200) for (i = 0; i < 170; i++) { var side2 = rnd(i + 2) > 0.5 ? 1 : -1, an = Math.PI * (0.06 + 0.42 * rnd(w.seed + i * 3)), an3 = side2 > 0 ? an : Math.PI - an; drop(c, x + (rnd(i * 7) - 0.5) * s * 1.6, g - s * 0.3, an3, s * (4 + 10 * rnd(w.seed + i * 7)), d / 1000, s, g, Math.max(1, s * (0.035 + 0.07 * rnd(w.seed + i * 11))), i % 5 === 0 ? SEA.aqua : SEA.foam, (1 - d / 2200) * (0.6 + 0.4 * rnd(i))); }
    // 물안개: 퍼지며 천천히 옅어지는 하얀 구름
    var ma = smooth(d / 300) * (1 - smooth((d - 1200) / 1400));
    if (ma > 0.01) { c.globalCompositeOperation = 'source-over'; for (i = 0; i < 14; i++) { var mx = x + (rnd(w.seed + i * 13) - 0.5) * s * (3 + 6 * easeOut(d / 1800)), my = g - s * (0.5 + 3.5 * rnd(i + 21)) - d / 1000 * s * 0.4, mr = s * (1 + 1.4 * rnd(i + 30)) * (0.6 + 0.6 * easeOut(d / 1500)); var mg2 = c.createRadialGradient(mx, my, 0, mx, my, mr); mg2.addColorStop(0, 'rgba(230,252,252,' + 0.32 * ma + ')'); mg2.addColorStop(1, 'rgba(230,252,252,0)'); c.fillStyle = mg2; c.fillRect(mx - mr, my - mr, mr * 2, mr * 2); } }
    // 물비: 하늘에서 쏟아지는 빗줄기
    if (d > 450) { var ra = smooth((d - 450) / 300) * (1 - smooth((d - BOOM_MS + 700) / 700)); c.strokeStyle = 'rgba(220,250,252,' + 0.7 * ra + ')'; c.lineWidth = Math.max(1, s * 0.03); for (i = 0; i < 70; i++) { var rx = x + (rnd(w.seed + i * 17) - 0.5) * s * 13, cyc = 520 + 300 * rnd(i + 40), ry = g - s * 9 + (((d + rnd(i + 50) * cyc) % cyc) / cyc) * s * 9; c.beginPath(); c.moveTo(rx, ry); c.lineTo(rx - s * 0.05, ry + s * 0.35); c.stroke(); if (ry > g - s * 0.45) { c.globalAlpha = 0.6 * ra; gRing(c, rx, g, s * 0.15, s * 0.04, SEA.foam, 0.7 * ra, 1); c.globalAlpha = 1; } } }
    c.restore();
    // 꼬리 내려치기: 몸이 잠긴 뒤 꼬리가 물 밖으로 솟았다가 바닥을 내려쳐요
    var sd = d - SLAP_UP;
    if (sd > 0 && d < SLAP_HIT + 260) {
      var sx2 = R.X(w.x1) - w.dir * s * 1.6 * ((R.X(1) - R.X(0)) > 0 ? 1 : -1), dd2 = w.dir * ((R.X(1) - R.X(0)) > 0 ? 1 : -1);
      var up = d < SLAP_HIT - 180 ? backOut(sd / (SLAP_HIT - 180 - SLAP_UP)) : 1, fall = smooth((d - (SLAP_HIT - 180)) / 180), sink2 = smooth((d - SLAP_HIT) / 260);
      var baseAng = -Math.PI / 2 - dd2 * (0.25 + 1.15 * fall); // 위로 솟은 꼬리가 앞으로 넘어지며 내려쳐요
      c.save(); c.beginPath(); c.rect(-1e4, -1e4, 2e4, g + 1e4 - 2); c.clip();
      c.translate(sx2, g + s * 0.4 + sink2 * s * 2.6); c.rotate(baseAng + Math.PI); c.scale(1, dd2);
      var LwT = Lw * (0.8 + 0.55 * up); c.save(); c.globalCompositeOperation = 'lighter'; glow(c, -LwT * 0.3, 0, LwT * 0.45, SEA.cyan, 0.35 * (1 - sink2)); c.restore(); drawFluke(c, LwT, Math.sin(d / 50) * 0.35 * (1 - fall) + 0.5 * fall);
      c.restore();
      breachSkirt(R, sx2, smooth(sd / 160) * (1 - sink2), d, w.seed + 77);
      // 꼬리에서 흘러내리는 물
      c.save(); for (i = 0; i < 18; i++) { var la = (sd + rnd(i + 40) * 400) % 400, tip = (0.3 + 0.7 * rnd(i + 41)) * LwT * 0.5 * up; drop(c, sx2 + Math.cos(baseAng) * tip + (rnd(i) - 0.5) * s * 0.5, g + s * 0.4 + Math.sin(baseAng) * tip, -Math.PI / 2, s * 0.3, la / 1000, s, g, Math.max(1, s * 0.04), i % 3 ? SEA.foam : SEA.aqua, 0.85 * (1 - la / 400) * (1 - sink2)); } c.restore();
    }
    var hd = d - SLAP_HIT;
    if (hd > 0 && hd < 1300) { // 꼬리가 때린 자리: 넓게 퍼지는 물 부채와 물보라
      var hx2 = R.X(w.x1) - w.dir * s * 1.6 * ((R.X(1) - R.X(0)) > 0 ? 1 : -1) + w.dir * s * 2.4 * ((R.X(1) - R.X(0)) > 0 ? 1 : -1);
      c.save(); c.lineCap = 'round';
      for (k = 0; k < 11; k++) { var sd3 = (k / 10) * 2 - 1, hg = s * (2.2 + 1.6 * (1 - Math.abs(sd3))) * easeOut(hd / 320) * (1 - smooth((hd - 380) / 700)); if (hg < 2) continue; var b0 = hx2 + sd3 * s * 0.9, tp = hx2 + sd3 * s * (2 + 1.6 * Math.abs(sd3)) * easeOut(hd / 500); c.strokeStyle = 'rgba(240,255,255,0.9)'; c.lineWidth = s * (0.22 - Math.abs(sd3) * 0.08); c.beginPath(); c.moveTo(b0, g); c.quadraticCurveTo((b0 + tp) / 2, g - hg * 1.05, tp, g - hg * 0.65); c.stroke(); }
      if (hd < 1100) for (i = 0; i < 70; i++) { var an4 = Math.PI * (0.1 + 0.8 * rnd(w.seed + i * 13)); drop(c, hx2 + (rnd(i * 5) - 0.5) * s * 1.2, g - s * 0.2, an4, s * (3.5 + 6 * rnd(w.seed + i * 17)), hd / 1000, s, g, Math.max(1, s * (0.035 + 0.05 * rnd(i + 8))), i % 4 ? SEA.foam : SEA.aqua, 1 - hd / 1100); }
      c.globalCompositeOperation = 'lighter'; if (hd < 220) { spark4(c, hx2, g - s * 0.6, s * 2.8 * (1 - hd / 220), '#FFFFFF', 1 - hd / 220); }
      for (i = 0; i < 2; i++) { var q4 = clamp(hd / 800 - i * 0.15, 0, 1); if (q4 > 0 && q4 < 1) gRing(c, hx2, g, s * (0.5 + easeOut(q4) * 6), s * (0.15 + easeOut(q4) * 0.4), i ? SEA.aqua : SEA.foam, 0.9 * (1 - q4), Math.max(1.5, s * 0.09 * (1 - q4))); }
      c.restore();
    }
    // 섬광
    c.save(); c.globalCompositeOperation = 'lighter';
    if (d < 320) { spark4(c, x, g - s * 1, s * 4 * (1 - d / 320), '#FFFFFF', 1 - d / 320); glow(c, x, g - s * 1.5, s * 6, '#FFFFFF', 0.8 * (1 - d / 320)); }
    c.restore();
  }
  // 슬로모션: 솟구칠 때·처박히기 직전·폭발 직후를 느리게(서버 연출 시간표도 같이 늘어나요)
  function whaleRate(list, e) {
    var f = 1;
    for (var i = 0; i < list.length; i++) {
      var w = list[i], d = e - w.t, ld = d - w.landMs;
      if (d >= 0 && d < 520) f = Math.min(f, 0.5 + 0.5 * smooth((d - 260) / 260));
      else if (ld >= -380 && ld < 0) f = Math.min(f, 1 - 0.6 * smooth((ld + 380) / 200));
      else if (ld >= 0 && ld < 500) f = Math.min(f, 0.35);
      else if (ld >= 500 && ld < 1100) f = Math.min(f, 0.35 + 0.65 * smooth((ld - 500) / 600));
    }
    return f;
  }
  // 고래 솟아오름(cine pause) 화면 연출: 바다빛 어둠 + 빛살 + 제목
  function whaleCut(R, cs) {
    var c = R.ctx, w = R.w, h = R.h, u = cs.u, k = clamp(u / WHALE_PRE, 0, 1), env = smooth(u / 180) * (1 - smooth((u - WHALE_PRE + 260) / 260)), i;
    if (env <= 0.01) return;
    c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    var vg = c.createRadialGradient(w / 2, h * 0.55, Math.min(w, h) * 0.2, w / 2, h * 0.55, Math.max(w, h) * 0.75); vg.addColorStop(0, 'rgba(4,30,44,0)'); vg.addColorStop(1, 'rgba(2,14,24,' + (0.75 * env) + ')');
    c.fillStyle = vg; c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < 6; i++) { var px = w * (0.15 + i * 0.14), rg = c.createLinearGradient(0, 0, 0, h); rg.addColorStop(0, colorA('#AEF6F4', 0.16 * env)); rg.addColorStop(1, colorA('#AEF6F4', 0)); c.fillStyle = rg; c.beginPath(); c.moveTo(px - 8, 0); c.lineTo(px + 8, 0); c.lineTo(px + 50 + i * 4, h); c.lineTo(px - 30, h); c.closePath(); c.fill(); }
    for (i = 0; i < 26; i++) { var bu = ((u / 900) + rnd(i)) % 1; glow(c, w * rnd(i + 4), h * (1 - bu), 3 + (i % 3) * 2, '#DFFFFF', 0.7 * env * Math.sin(Math.PI * bu)); }
    c.globalCompositeOperation = 'source-over';
    var ta = smooth((u - 120) / 220) * env, fs = Math.min(w * 0.06, h * 0.1);
    if (ta > 0.01) {
      c.textAlign = 'center'; c.textBaseline = 'middle';
      F.font(c, fs * 0.36, 800); F.spaced(c, fs * 0.2 * (1 + 0.4 * (1 - easeOut(u / 700)))); c.globalAlpha = ta; c.fillStyle = '#9CEFF2'; c.fillText('SPERM WHALE', w / 2, h * 0.16);
      F.font(c, fs, 900); F.spaced(c, fs * 0.06);
      var lg = c.createLinearGradient(0, h * 0.16, 0, h * 0.32); lg.addColorStop(0, '#FFFFFF'); lg.addColorStop(1, '#5BE3E6');
      c.globalAlpha = 0.5 * ta; c.fillStyle = '#0A3E55'; c.fillText('향유고래', w / 2 + 3, h * 0.25 + 3);
      c.globalAlpha = ta; c.fillStyle = lg; c.fillText('향유고래', w / 2, h * 0.25);
      F.spaced(c, 0); c.textBaseline = 'alphabetic';
    }
    c.restore();
  }

  /* ================= 샤크 발동 컷신(화면 전체) ================= */
  function sharkCut(R, cs) {
    var c = R.ctx, w = R.w, h = R.h, u = cs.u, k = cs.c, kind = k.fish, Lc = k.len || SHARK_CS, i;
    var env = smooth(u / 220) * (1 - smooth((u - (Lc - 380)) / 380)); if (env <= 0.01) return;
    var S = Math.min(w, h), dir = k.team === 0 ? 1 : -1, col = FISH_COL[kind] || SEA.aqua;
    c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    // 깊은 바다로 암전
    var bg = c.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, 'rgba(6,46,66,' + 0.9 * env + ')'); bg.addColorStop(1, 'rgba(2,10,18,' + 0.94 * env + ')');
    c.fillStyle = bg; c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < 7; i++) { var px = w * (0.08 + i * 0.14) + Math.sin(u / 700 + i) * 10, rg = c.createLinearGradient(0, 0, 0, h * 0.9); rg.addColorStop(0, colorA('#AEF6F4', 0.13 * env)); rg.addColorStop(1, colorA('#AEF6F4', 0)); c.fillStyle = rg; c.beginPath(); c.moveTo(px - 10, 0); c.lineTo(px + 10, 0); c.lineTo(px + 60, h * 0.9); c.lineTo(px - 30, h * 0.9); c.closePath(); c.fill(); }
    for (i = 0; i < 40; i++) { var bu = ((u / 1100) * (0.6 + rnd(i + 3)) + rnd(i)) % 1; glow(c, w * rnd(i + 9) + Math.sin(u / 200 + i) * 6, h * (1.05 - bu * 1.1), 2 + (i % 4), '#DFFFFF', 0.6 * env * Math.sin(Math.PI * bu)); }
    for (i = 0; i < 30; i++) { var sy2 = h * (0.12 + 0.76 * rnd(i + 70)), sl = w * (0.15 + 0.25 * rnd(i + 71)), sp2 = ((u * (1.2 + rnd(i + 72)) / 600 + rnd(i + 73)) % 1), sx2 = dir > 0 ? w * (1.2 - sp2 * 1.6) : w * (-0.2 + sp2 * 1.6); taper(c, sx2, sy2, sx2 + dir * sl, sy2, 1.5 + 2 * rnd(i), 0.3, i % 4 ? '#BFF6F6' : col, 0.35 * env * (1 - smooth((u - 700) / 400))); } // 돌진하는 물살 집중선
    c.globalCompositeOperation = 'source-over';
    // ① 거대한 상어 그림자가 화면을 가로질러요(0~900ms)
    var sw = clamp(u / 1000, 0, 1), shx = lerp(-dir * w * 0.55, dir * w * 0.25, easeOut(sw)) + w / 2, shy = h * 0.4 + Math.sin(u / 260) * h * 0.02, ssz = S * 1.05;
    c.save(); c.globalAlpha = 0.85 * env * (1 - smooth((u - 900) / 400)); c.translate(shx, shy); c.scale(dir, 1);
    c.filter && (c.filter = 'none'); var sil = c.createLinearGradient(0, -ssz * 0.2, 0, ssz * 0.2); sil.addColorStop(0, '#0E2A36'); sil.addColorStop(1, '#04121A');
    c.save(); drawWhiteShark(c, ssz, Math.sin(u / 120) * 0.3, Math.sin(u / 120 + 1) * 0.2, 0.2 + 0.6 * smooth((u - 500) / 300)); c.restore();
    c.globalCompositeOperation = 'source-atop'; c.fillStyle = 'rgba(4,18,26,0.82)'; c.fillRect(-ssz, -ssz, ssz * 2, ssz * 2);
    c.restore();
    // ② 종류 물고기가 앞으로 튀어나와요 + 물보라 고리
    var pop = clamp((u - 650) / 420, 0, 1), pe = pop < 1 ? easeOut(pop) * (1 + 0.18 * Math.sin(pop * Math.PI)) : 1;
    if (pop > 0) {
      var fx = w / 2, fy = h * 0.46, fsz = S * 0.62 * pe;
      c.save(); c.globalCompositeOperation = 'lighter';
      glow(c, fx, fy, S * 0.55 * pe, col, 0.55 * env); glow(c, fx, fy, S * 0.22 * pe, '#FFFFFF', 0.35 * env);
      for (i = 0; i < 3; i++) { var rk = easeOut(clamp((u - 650 - i * 90) / 700, 0, 1)); if (rk > 0 && rk < 1) gRing(c, fx, fy, S * 0.7 * rk, S * 0.36 * rk, i ? SEA.aqua : SEA.foam, (1 - rk) * env, 3 - i); }
      for (i = 0; i < 28; i++) { var ba2 = rnd(i * 7 + 3) * 6.283, b0 = S * (0.18 + 0.6 * easeOut(pop)), b1 = b0 + S * (0.25 + 0.3 * rnd(i + 1)) * (1 - pop); taper(c, fx + Math.cos(ba2) * b1, fy + Math.sin(ba2) * b1 * 0.75, fx + Math.cos(ba2) * b0, fy + Math.sin(ba2) * b0 * 0.75, S * 0.012 * (1 - pop), 0.5, i % 2 ? col : '#FFFFFF', env * (1 - pop)); } // 튀어나오는 순간 방사선
      for (i = 0; i < 20; i++) { var an = rnd(i * 5 + 1) * 6.283, rr = S * (0.2 + 0.5 * easeOut(pop)) * (0.6 + 0.4 * rnd(i)); glow(c, fx + Math.cos(an) * rr, fy + Math.sin(an) * rr * 0.7, S * 0.012, SEA.foam, (1 - pop * 0.6) * env); }
      c.restore();
      c.save(); c.globalAlpha = env; c.translate(fx, fy); c.scale(dir, 1); c.rotate(-0.08 + Math.sin(u / 160) * 0.05);
      if (kind === 'squid') { c.translate(-fsz * 0.05, 0); drawSquidBody(c, fsz * 0.85, u); for (i = 0; i < 8; i++) { var pts = [], sd = i % 2 ? 1 : -1; for (var j = 0; j <= 8; j++) { var uu = j / 8; pts.push([fsz * 0.14 + uu * fsz * 0.75, sd * (fsz * 0.04 + uu * fsz * (0.05 + (i >> 1) * 0.04)) + Math.sin(uu * 6 + u / 90 + i) * fsz * 0.04 * uu]); } tentacle(c, pts, fsz * 0.05, fsz * 0.012, '#8E2F78', '#E795CF', true); } }
      else { c.translate(-fsz * 0.05, 0); fishDraw(c, kind, fsz, Math.sin(u / 70) * 0.4, Math.sin(u / 70 + 1) * 0.3, 0.4 + 0.4 * Math.sin(u / 110), u); }
      c.restore();
    }
    // ③ 글자: SHARK + 물고기 이름 + 효과
    var ta = smooth((u - 760) / 240) * env, fs = Math.min(w * 0.065, h * 0.11);
    if (ta > 0.01) {
      c.textAlign = 'center'; c.textBaseline = 'middle';
      F.font(c, fs * 0.34, 800); F.spaced(c, fs * 0.12 * (1 + 0.4 * (1 - easeOut((u - 760) / 700)))); c.globalAlpha = ta; c.fillStyle = '#9CEFF2'; c.fillText(FISH_EN[kind] || '', w / 2, h * 0.68);
      F.font(c, fs, 900); F.spaced(c, fs * 0.05);
      var lg = c.createLinearGradient(0, h * 0.71, 0, h * 0.83); lg.addColorStop(0, '#FFFFFF'); lg.addColorStop(1, col);
      var slam = 1 + 0.7 * (1 - easeOut(clamp((u - 760) / 220, 0, 1))); c.save(); c.translate(w / 2, h * 0.77); c.scale(slam, slam); c.translate(-w / 2, -h * 0.77); // 이름이 쾅 박혀요
      c.save(); c.globalCompositeOperation = 'lighter'; glow(c, w / 2, h * 0.77, fs * 2.2, col, 0.4 * ta); c.restore();
      c.globalAlpha = 0.55 * ta; c.fillStyle = '#04202C'; c.fillText(FISH_KO[kind] || '', w / 2 + 3, h * 0.77 + 3);
      c.globalAlpha = ta; c.fillStyle = lg; c.fillText(FISH_KO[kind] || '', w / 2, h * 0.77); c.restore();
      F.font(c, Math.max(11, fs * 0.28), 700); F.spaced(c, 1); c.globalAlpha = 0.95 * ta; c.fillStyle = '#E9FFFF'; c.fillText(FISH_SUB[kind] || '', w / 2, h * 0.86);
      F.spaced(c, 0); c.textBaseline = 'alphabetic';
    }
    if (u > 650 && u < 880) { c.globalAlpha = 0.6 * (1 - (u - 650) / 230) * env; c.fillStyle = '#E9FFFF'; c.fillRect(0, 0, w, h); c.globalAlpha = 1; } // 물고기가 튀어나오는 순간 섬광
    // 레터박스
    var bar = h * 0.07 * smooth(u / 300) * (1 - smooth((u - Lc + 400) / 400));
    c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    if (bar > 2) { c.fillStyle = colorA(col, 0.8 * env); c.fillRect(0, bar - 1.5, w, 1.5); c.fillRect(0, h - bar, w, 1.5); }
    c.restore();
  }

  /* ================= 4스텝 공통 컷신 배경(court.js csFlair에서 불러요) ================= */
  function csFlair(R, c, key, layer, u, cx, cy, S, dir, fa, pal) {
    if (key !== 'sand_set' && key !== 'tsunami' && key !== 'tidal_ex') return false;
    var w = R.w, h = R.h, v = u - 480, i, a;
    if (key === 'tsunami') {
      var wp = easeOut((u - 300) / 900);
      if (layer === 0 && wp > 0.01) { // 실루엣 뒤로 거대한 파도가 말려 들어와요
        var fx = dir > 0 ? lerp(-w * 0.2, w * 0.95, wp) : lerp(w * 1.2, w * 0.05, wp);
        c.save(); c.globalCompositeOperation = 'source-over'; bigWave(c, fx, h * 1.02, h * 0.95 * (0.5 + 0.5 * wp), w * 1.3, dir, u, 0.75 * fa, 77, S * 0.1); c.restore();
      }
      if (layer === 1 && v > 0) for (i = 0; i < 40; i++) { var dt = (v - rnd(i + 3) * 300) / 1000; if (dt < 0) continue; glow(c, w * rnd(i) , h * (0.3 + 0.5 * rnd(i + 5)) + (260 * dt * dt - 160 * dt) * h * 0.004 * 60, S * 0.012 * (1 + rnd(i + 2)), i % 3 ? '#FFFFFF' : SEA.aqua, fa * Math.max(0, 1 - dt * 1.2)); }
      return true;
    }
    if (key === 'sand_set') {
      if (layer === 0) { // 바닥에서 차오르는 모래 언덕 + 실루엣을 감아 도는 모래 바람
        var dh = h * 0.2 * easeOut((u - 200) / 600);
        var sg = c.createLinearGradient(0, h - dh, 0, h); sg.addColorStop(0, colorA('#F3D79A', 0.65 * fa)); sg.addColorStop(1, colorA('#A9854A', 0.85 * fa));
        c.save(); c.globalCompositeOperation = 'source-over'; c.fillStyle = sg; c.beginPath(); c.moveTo(0, h);
        for (i = 0; i <= 24; i++) { var x = w * i / 24; c.lineTo(x, h - dh * (0.7 + 0.3 * Math.sin(i * 0.8 + u / 400))); }
        c.lineTo(w, h); c.closePath(); c.fill(); c.restore();
        for (i = 0; i < 90; i++) { var t0 = rnd(i), ang = u / 380 * (1 + t0) + i * 0.7, rad = S * (0.25 + 0.55 * rnd(i + 4)), yy = cy + S * 0.3 - ((u / 1500 + t0) % 1) * S * 0.9; glow(c, cx + Math.cos(ang) * rad, yy + Math.sin(ang) * rad * 0.25, S * 0.008 * (1 + rnd(i + 7) * 2), i % 3 ? '#F6DCA0' : '#FFF6DA', 0.8 * fa * smooth((u - 150) / 300)); }
      } else if (v > 0 && v < 900) { // 피크: 모래가 사방으로 터져요
        var bk = easeOut(v / 600);
        for (i = 0; i < 50; i++) { a = rnd(i * 3 + 1) * 6.283; var r = S * (0.15 + 1.1 * bk) * (0.5 + 0.5 * rnd(i + 2)); glow(c, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.6 + bk * bk * S * 0.3, S * 0.014, i % 2 ? '#F3D79A' : '#FFFFFF', fa * (1 - v / 900)); }
      }
      return true;
    }
    // tidal_ex: 실루엣을 감는 물 소용돌이
    if (layer === 0) {
      for (var kk = 0; kk < 4; kk++) for (i = 0; i < 30; i++) { var uu = i / 30, an = u / 240 + kk * 1.57 + uu * 5, rx = S * (0.35 + 0.12 * kk) * (0.4 + 0.6 * easeOut((u - 200) / 500)), px = cx + Math.cos(an) * rx, py = cy + S * 0.45 - uu * S * 1.1 + Math.sin(an) * S * 0.08, nx = cx + Math.cos(an + 0.17) * rx, ny = cy + S * 0.45 - (uu + 0.033) * S * 1.1 + Math.sin(an + 0.17) * S * 0.08; taper(c, px, py, nx, ny, S * 0.03 * (1 - uu * 0.5), S * 0.02, kk % 2 ? SEA.foam : SEA.aqua, 0.6 * fa * Math.sin(Math.PI * uu)); }
    } else if (v > -100) { for (i = 0; i < 24; i++) { var bu = ((u / 1200) + rnd(i)) % 1; glow(c, cx + (rnd(i + 3) - 0.5) * S * 1.2, h * (1 - bu), S * 0.01 * (1 + i % 3), SEA.foam, 0.8 * fa * Math.sin(Math.PI * bu)); } }
    return true;
  }

  /* ================= (12/17 Song) 더 화려하게: 샤크 발동·물어뜯기·모래사장·쓰나미 추가 연출 ================= */
  // 이빨 달린 거대한 턱 한 쌍(입을 벌렸다 닫아요). open 0~1, sz = 턱 반지름(px), 머리(+x) 방향 기준
  function jaws(c, x, y, sz, open, ang, col, a) {
    if (a <= 0.01) return;
    c.save(); c.translate(x, y); c.rotate(ang); c.globalAlpha = a;
    for (var j = 0; j < 2; j++) {
      var sd = j ? 1 : -1, op = open * 0.5 + 0.03;
      c.save(); c.rotate(sd * op);
      var jg = c.createLinearGradient(0, 0, 0, sd * sz * 0.5); jg.addColorStop(0, 'rgba(20,50,62,0.95)'); jg.addColorStop(1, 'rgba(6,22,30,0.95)');
      c.fillStyle = jg; c.beginPath(); c.moveTo(-sz * 0.9, sd * sz * 0.05); c.quadraticCurveTo(-sz * 0.2, sd * sz * 0.62, sz * 1.0, sd * sz * 0.02); c.lineTo(sz * 1.0, 0); c.lineTo(-sz * 0.9, 0); c.closePath(); c.fill();
      c.strokeStyle = colorA(col, 0.9); c.lineWidth = Math.max(1.5, sz * 0.04); c.beginPath(); c.moveTo(-sz * 0.9, sd * sz * 0.05); c.quadraticCurveTo(-sz * 0.2, sd * sz * 0.62, sz * 1.0, sd * sz * 0.02); c.stroke();
      c.fillStyle = '#F6FBFF';
      for (var k = 0; k < 9; k++) { var tx = lerp(-sz * 0.7, sz * 0.9, k / 8), tw = sz * 0.085, th = sz * (0.14 + 0.06 * (k % 2)); c.beginPath(); c.moveTo(tx - tw, 0); c.lineTo(tx, -sd * th); c.lineTo(tx + tw, 0); c.closePath(); c.fill(); }
      c.restore();
    }
    c.restore();
  }
  // 바닥을 가르며 도는 상어 지느러미(front: 앞 반 바퀴만, 아니면 뒤 반 바퀴)
  function finRing(R, x, g, r, t, a, front, n, col) {
    var c = R.ctx, s = R.s, i, j;
    for (i = 0; i < n; i++) {
      var an = t / 170 + i * 6.283 / n, sn = Math.sin(an); if ((sn > 0) !== front) continue;
      var fx = x + Math.cos(an) * r, fy = g + sn * r * 0.22, dirx = -Math.sin(an) > 0 ? 1 : -1, fh = s * 0.55 * (0.85 + 0.15 * sn);
      c.save(); c.globalAlpha = a * (front ? 1 : 0.6);
      for (j = 1; j <= 6; j++) { var wa = an - j * 0.09; c.globalAlpha = a * 0.5 * (1 - j / 7); c.fillStyle = SEA.foam; c.beginPath(); c.ellipse(x + Math.cos(wa) * r, g + Math.sin(wa) * r * 0.22, s * 0.12 * (1 - j / 8), s * 0.035, 0, 0, 6.283); c.fill(); }
      c.globalAlpha = a * (front ? 1 : 0.7);
      var fg = c.createLinearGradient(fx, fy - fh, fx, fy); fg.addColorStop(0, '#3E6F82'); fg.addColorStop(1, '#0E2A36');
      c.fillStyle = fg; c.beginPath(); c.moveTo(fx - dirx * s * 0.24, fy); c.quadraticCurveTo(fx - dirx * s * 0.05, fy - fh * 0.6, fx + dirx * s * 0.1, fy - fh); c.quadraticCurveTo(fx + dirx * s * 0.08, fy - fh * 0.4, fx + dirx * s * 0.2, fy); c.closePath(); c.fill();
      c.strokeStyle = colorA(col, 0.8); c.lineWidth = Math.max(1, s * 0.025); c.stroke();
      c.fillStyle = SEA.foam; c.beginPath(); c.ellipse(fx, fy, s * 0.26, s * 0.05, 0, 0, 6.283); c.fill();
      c.restore();
    }
  }
  // 샤크 발동: 발밑 물기둥 + 돌아가는 지느러미(back/front) + 공을 무는 거대한 턱 + 색 충격파
  function procBurst(R, v, t, st, layer) {
    var age = t - v.t; if (age < 0 || age > 1500 || v.fish === 'whale') return;
    var c = R.ctx, s = R.s, g = R.ground, p = st.players[v.pid], col = FISH_COL[v.fish] || SEA.aqua, i;
    var fa = smooth(age / 120) * (1 - smooth((age - 1100) / 400));
    if (p) {
      var x = R.X(p.x);
      if (layer === 'back') {
        var ch = age < 220 ? easeOut(age / 220) : 1 - smooth((age - 220) / 520), cw = s * (0.55 + 0.25 * easeOut(age / 300));
        if (ch > 0.01) { // 물기둥
          var H = s * 3.4 * ch, cg = c.createLinearGradient(0, g - H, 0, g); cg.addColorStop(0, 'rgba(240,255,255,0)'); cg.addColorStop(0.25, 'rgba(200,250,250,' + 0.75 * ch + ')'); cg.addColorStop(1, 'rgba(60,200,214,' + 0.7 * ch + ')');
          c.save(); c.fillStyle = cg; c.beginPath(); c.moveTo(x - cw, g); c.quadraticCurveTo(x - cw * 0.3, g - H * 0.6, x, g - H); c.quadraticCurveTo(x + cw * 0.3, g - H * 0.6, x + cw, g); c.closePath(); c.fill(); c.restore();
        }
        c.save(); c.globalCompositeOperation = 'lighter'; glow(c, x, g - s * 1.2, s * 2.2, col, 0.5 * fa); c.restore();
        finRing(R, x, g, s * 1.15, t, fa, false, 3, col);
        return;
      }
      finRing(R, x, g, s * 1.15, t, fa, true, 3, col);
      c.save(); for (i = 0; i < 34; i++) { if (age > 1000) break; drop(c, x + (rnd(v.seed + i) - 0.5) * s * 0.6, g - s * 0.2, Math.PI * (0.2 + 0.6 * rnd(v.seed + i * 3)), s * (4 + 6 * rnd(v.seed + i * 7)), age / 1000, s, g, Math.max(1, s * (0.035 + 0.04 * rnd(i))), i % 3 ? SEA.foam : col, 1 - age / 1000); } c.restore();
    }
    if (layer !== 'front') return;
    var b = st.ball; if (!b || !b.vis || age > 700) return;
    var bx = R.X(b.x), by = R.Y(b.y), dirx = (v.team === 0 ? 1 : -1) * (R.X(1) - R.X(0) > 0 ? 1 : -1);
    var sn = clamp(age / 230, 0, 1), open = 1 - sn * sn, ja = smooth(age / 80) * (1 - smooth((age - 330) / 160));
    jaws(c, bx - dirx * s * 0.2, by, s * (v.fish === 'whiteshark' ? 1.5 : v.fish === 'squid' ? 1.3 : 1.15), open, dirx > 0 ? 0 : Math.PI, col, ja); // 거대한 턱이 공을 덥석
    if (age >= 220) { // 닫히는 순간: 섬광 + 방사선 + 충격파
      var d = age - 220, q = clamp(d / 480, 0, 1);
      c.save(); c.globalCompositeOperation = 'lighter';
      if (d < 200) { spark4(c, bx, by, s * 1.8 * (1 - d / 200), '#FFFFFF', 1 - d / 200); glow(c, bx, by, s * 1.4, '#FFFFFF', 0.7 * (1 - d / 200)); }
      for (i = 0; i < 3; i++) { var rq = clamp(q * 1.3 - i * 0.15, 0, 1); if (rq > 0 && rq < 1) gRing(c, bx, by, s * (0.4 + rq * (2.2 + i * 0.6)), s * (0.4 + rq * (2.2 + i * 0.6)), i % 2 ? col : SEA.foam, 0.9 * (1 - rq), Math.max(1.5, s * 0.08 * (1 - rq))); }
      for (i = 0; i < 18; i++) { var an = rnd(v.seed + i * 11) * 6.283, r0 = s * (0.3 + 1.4 * easeOut(q)), r1 = r0 + s * (0.6 + 0.9 * rnd(i + 2)) * (1 - q); taper(c, bx + Math.cos(an) * r1, by + Math.sin(an) * r1, bx + Math.cos(an) * r0, by + Math.sin(an) * r0, s * 0.06 * (1 - q), 0.5, i % 2 ? col : '#E9FFFF', 0.9 * (1 - q)); }
      c.restore();
    }
  }
  // 물고기가 붙은 공: 물고기 색 꼬리(지나온 길)
  function fishTrail(R, v, t) {
    var c = R.ctx, s = R.s, col = FISH_COL[v.fish] || SEA.aqua, prev = null, i;
    c.save(); c.globalCompositeOperation = 'lighter';
    for (i = 0; i <= 16; i++) {
      var tb = t - i * 14; if (tb < v.t) break; var b = R.replay.ballAt(tb); if (!b || !b.vis) break;
      var px = R.X(b.x), py = R.Y(b.y);
      if (prev) { var u = i / 16; taper(c, prev[0], prev[1], px, py, s * 0.26 * (1 - u * 0.7), s * 0.26 * (1 - (u + 1 / 16) * 0.7), i % 2 ? col : SEA.foam, 0.55 * (1 - u)); }
      prev = [px, py];
    }
    c.restore();
  }
  // 물어뜯기(상대에게 옮겨 붙는 순간): 거대한 턱이 덥석 + 붉은 섬광 + 피 분수 + 할퀸 자국
  function chompFx(R, v, t, st) {
    var age = t - v.t; if (age < 0 || age > 800) return;
    var p = st.players[v.target]; if (!p) return;
    var c = R.ctx, s = R.s, g = R.ground, B = bodyOf(R, p), y = p.slide ? g - s * 0.35 : B.chest, col = v.fish === 'squid' ? '#E07AC8' : '#FF3344', i;
    var sn = clamp(age / 180, 0, 1), ja = smooth(age / 60) * (1 - smooth((age - 280) / 140));
    if (v.fish !== 'squid') jaws(c, B.x - B.f * s * 0.1, y, s * 1.35, 1 - sn * sn, B.f > 0 ? Math.PI : 0, col, ja);
    if (age < 180) return;
    var d = age - 180, q = clamp(d / 620, 0, 1);
    c.save(); c.globalCompositeOperation = 'lighter';
    glow(c, B.x, y, s * (1 + 1.6 * easeOut(q)), col, 0.75 * (1 - q));
    if (d < 180) spark4(c, B.x, y, s * 1.5 * (1 - d / 180), '#FFE3E6', 1 - d / 180);
    gRing(c, B.x, y, s * (0.4 + 2 * easeOut(q)), s * (0.4 + 2 * easeOut(q)), col, 0.85 * (1 - q), Math.max(1.5, s * 0.08 * (1 - q)));
    c.restore();
    c.save(); c.lineCap = 'round'; // 할퀸 자국 3줄
    for (i = 0; i < 3; i++) { var la = clamp(d / 90, 0, 1), off = (i - 1) * s * 0.22; c.globalAlpha = 1 - smooth((d - 250) / 300); c.strokeStyle = i === 1 ? '#FFFFFF' : col; c.lineWidth = s * (0.09 - Math.abs(i - 1) * 0.02); c.beginPath(); c.moveTo(B.x - s * 0.6 + off, y - s * 0.6); c.lineTo(B.x - s * 0.6 + off + s * 1.2 * la, y - s * 0.6 + s * 1.2 * la); c.stroke(); }
    for (i = 0; i < 40; i++) drop(c, B.x, y, Math.PI * (0.1 + 0.8 * rnd(v.seed + i * 3)) * (rnd(i) > 0.5 ? 1 : 1), s * (3 + 5 * rnd(v.seed + i * 7)) * (rnd(v.seed + i) > 0.5 ? 1 : -1), d / 1000, s, g, Math.max(1, s * (0.035 + 0.04 * rnd(i + 5))), i % 3 ? SEA.blood : SEA.bloodLo, 1 - q);
    c.restore();
  }
  // 모래사장: 생길 때 황금 모래 회오리 + 햇빛 기둥 + 모래 충격파, 깔려 있는 동안 반짝이는 테두리·날리는 모래
  function sandFx(R, v, t, layer) {
    var age = t - v.t, fade = t > v.until ? 1 - clamp((t - v.until) / 900, 0, 1) : 1; if (age < 0 || fade <= 0) return;
    var c = R.ctx, s = R.s, x = R.X(v.x), g = R.ground, rx = Math.abs(R.X(v.x + v.r) - x), i;
    if (age < 1700) {
      var ba = smooth(age / 150) * (1 - smooth((age - 1100) / 600));
      if (layer === 'back') {
        c.save(); c.globalCompositeOperation = 'lighter';
        var lg = c.createLinearGradient(0, g - s * 9, 0, g); lg.addColorStop(0, 'rgba(255,226,150,0)'); lg.addColorStop(1, 'rgba(255,226,150,' + 0.45 * ba + ')');
        c.fillStyle = lg; c.beginPath(); c.moveTo(x - rx * 0.3, g - s * 9); c.lineTo(x + rx * 0.3, g - s * 9); c.lineTo(x + rx * 1.05, g); c.lineTo(x - rx * 1.05, g); c.closePath(); c.fill();
        glow(c, x, g - s * 0.8, rx * 1.4, '#FFD27A', 0.45 * ba);
        for (i = 0; i < 4; i++) { var q = clamp(age / 900 - i * 0.12, 0, 1); if (q > 0 && q < 1) gRing(c, x, g, rx * (0.3 + q * 1.4), s * (0.1 + q * 0.3), i % 2 ? '#FFE3A0' : '#FFF6D8', 0.9 * (1 - q), Math.max(1.5, s * 0.08 * (1 - q))); }
        c.restore();
      }
      // 회오리: 모래알이 나선으로 감아 오르며 위로 갈수록 넓어져요(앞 반 front, 뒤 반 back)
      c.save();
      for (i = 0; i < 110; i++) {
        var u = ((age / 1300) * (0.8 + 0.4 * rnd(v.seed + i)) + rnd(i + 3)) % 1, an = age / 120 + i * 2.39 + u * 6, rr = s * (0.25 + 1.3 * u) * (0.85 + 0.3 * rnd(i + 9)), sn = Math.sin(an);
        if ((sn > 0) !== (layer === 'front')) continue;
        var px = x + Math.cos(an) * rr, py = g - u * s * 4.2 + sn * rr * 0.18;
        c.globalAlpha = ba * Math.sin(Math.PI * u) * (layer === 'front' ? 1 : 0.6); c.fillStyle = i % 5 === 0 ? '#FFF6D8' : i % 2 ? '#F0CF86' : '#C9A35A';
        c.beginPath(); c.arc(px, py, Math.max(0.8, s * (0.025 + 0.03 * rnd(i + 21))), 0, 6.283); c.fill();
      }
      if (layer === 'front') { c.globalCompositeOperation = 'lighter'; for (i = 0; i < 10; i++) { var tw = Math.sin(age / 90 + i * 2.1); if (tw > 0.4) spark4(c, x + (rnd(v.seed + i * 5) - 0.5) * rx * 1.6, g - s * (0.3 + 3 * rnd(i + 31)), s * 0.12, '#FFF4D0', (tw - 0.4) * 1.6 * ba); } }
      c.restore();
    }
    if (layer !== 'front') return;
    // 깔려 있는 동안: 테두리가 금빛으로 맥동 + 모래알이 바람에 흩날려요
    c.save(); c.globalCompositeOperation = 'lighter';
    gRing(c, x, g - s * 0.02, rx * 1.02, s * 0.2, '#FFD98A', (0.25 + 0.15 * Math.sin(t / 300)) * fade * smooth(age / 400), Math.max(1.5, s * 0.04));
    c.restore();
    c.save();
    for (i = 0; i < 16; i++) { var cyc = 1400 + 600 * rnd(v.seed + i), ph = ((t + rnd(i) * cyc) % cyc) / cyc, gx = x - rx + ph * rx * 2, gy = g - s * (0.05 + 0.4 * Math.sin(Math.PI * ph) * rnd(i + 7)); c.globalAlpha = fade * Math.sin(Math.PI * ph) * 0.8; c.fillStyle = i % 3 ? '#F0CF86' : '#FFF6D8'; c.beginPath(); c.ellipse(gx, gy, Math.max(1, s * 0.05), Math.max(0.7, s * 0.018), 0, 0, 6.283); c.fill(); }
    c.restore();
  }
  // 쓰나미: 바다가 어두워지고, 파도 뒤로 바다 벽이 솟고, 마루에서 물안개·물줄기가 뿜어져요(back) / 앞에서 물보라가 튀어요(front)
  function tsunamiFx(R, v, t, layer) {
    if (t < v.t || t > v.until + 900) return;
    var c = R.ctx, s = R.s, g = R.ground, fx = R.X(waveFront(v, t)), dir = (v.x1 > v.x0 ? 1 : -1) * (R.X(1) - R.X(0) > 0 ? 1 : -1), age = t - v.t, i;
    var grow = easeOut(age / 650), end = 1 - smooth((t - v.until + 600) / 1500), H = s * 4.6 * grow * Math.max(0.15, end), a = smooth(age / 300) * end;
    if (layer === 'back') {
      c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0); c.fillStyle = 'rgba(2,20,34,' + 0.32 * a + ')'; c.fillRect(0, 0, R.w, R.h); c.restore(); // 바다가 어두워져요
      var sw = c.createLinearGradient(0, g - H * 1.6, 0, g); sw.addColorStop(0, 'rgba(20,110,140,0)'); sw.addColorStop(0.5, 'rgba(14,90,120,' + 0.45 * a + ')'); sw.addColorStop(1, 'rgba(8,60,86,' + 0.6 * a + ')');
      c.save(); c.fillStyle = sw; c.beginPath(); c.moveTo(fx - dir * s * 30, g);
      for (i = 0; i <= 30; i++) { var xx = fx - dir * s * (30 - i), u = i / 30; c.lineTo(xx, g - H * (0.5 + 0.6 * Math.pow(u, 2)) + Math.sin(i * 0.8 + age / 300) * s * 0.12); } // 파도 뒤에 이어지는 바다 벽
      c.lineTo(fx, g); c.closePath(); c.fill(); c.restore();
      c.save(); // 마루에서 뿜는 물안개
      for (i = 0; i < 10; i++) { var mx = fx - dir * s * (0.2 + 2.6 * rnd(v.seed + i)), my = g - H * (1 + 0.25 * rnd(i + 4)) - ((age / 900 + rnd(i)) % 1) * s * 0.8, mr = s * (0.6 + 0.8 * rnd(i + 8)); var mg = c.createRadialGradient(mx, my, 0, mx, my, mr); mg.addColorStop(0, 'rgba(230,252,252,' + 0.35 * a + ')'); mg.addColorStop(1, 'rgba(230,252,252,0)'); c.fillStyle = mg; c.fillRect(mx - mr, my - mr, mr * 2, mr * 2); }
      c.restore();
      c.save(); c.lineCap = 'round'; // 마루 위로 솟는 물줄기
      for (i = 0; i < 7; i++) { var cyc = 700 + 300 * rnd(i), ph = ((age + rnd(v.seed + i * 3) * cyc) % cyc) / cyc, jx = fx - dir * s * (0.1 + 1.8 * rnd(v.seed + i * 5)), jh = s * (0.8 + 1.2 * rnd(i + 2)) * Math.sin(Math.PI * ph); c.strokeStyle = 'rgba(235,255,255,' + 0.8 * a * (1 - ph) + ')'; c.lineWidth = s * 0.09; c.beginPath(); c.moveTo(jx, g - H * 0.95); c.quadraticCurveTo(jx - dir * s * 0.2, g - H * 0.95 - jh, jx - dir * s * 0.6, g - H * 0.95 - jh * 0.6); c.stroke(); }
      c.restore();
      return;
    }
    // 앞: 파도 발치에서 앞으로 튀는 물보라 + 파도에 휩쓸린 조개·물고기
    c.save();
    for (i = 0; i < 40; i++) { var cyc2 = 600, ag = (age + rnd(v.seed + i) * cyc2) % cyc2; drop(c, fx - dir * s * 0.2 * rnd(i), g - s * 0.15, dir > 0 ? Math.PI * (0.12 + 0.3 * rnd(v.seed + i * 3)) : Math.PI * (0.88 - 0.3 * rnd(v.seed + i * 3)), s * (3 + 4 * rnd(v.seed + i * 7)), ag / 1000, s, g, Math.max(1, s * (0.03 + 0.035 * rnd(i + 5))), i % 3 ? SEA.foam : SEA.aqua, a * (1 - ag / cyc2)); }
    for (i = 0; i < 5; i++) { var dx2 = fx - dir * s * (0.5 + 2 * rnd(v.seed + i * 9)), dy2 = g - H * (0.25 + 0.5 * rnd(i + 13)) + Math.sin(age / 200 + i) * s * 0.15; c.save(); c.globalAlpha = 0.75 * a; c.translate(dx2, dy2); c.rotate(age / (150 + 80 * i) + i); if (i % 2) { c.fillStyle = '#F4E3C6'; c.beginPath(); c.moveTo(-s * 0.12, 0); c.quadraticCurveTo(0, -s * 0.2, s * 0.12, 0); c.closePath(); c.fill(); } else { c.fillStyle = '#0B3242'; c.beginPath(); c.ellipse(0, 0, s * 0.16, s * 0.06, 0, 0, 6.283); c.fill(); c.beginPath(); c.moveTo(-s * 0.14, 0); c.lineTo(-s * 0.24, -s * 0.07); c.lineTo(-s * 0.24, s * 0.07); c.closePath(); c.fill(); } c.restore(); }
    c.restore();
  }

  /* ================= court.js가 부르는 입구 ================= */
  function world(R, st, layer) {
    var O = R.replay.ocean; if (!O) return;
    var t = st.t, i;
    if (layer === 'back') {
      O.pierce.forEach(function (o) { var pl = st.players[o.p], d = t - o.tc; if (pl && d > -380 && d < 260) pl.jump = Math.max(pl.jump || 0, (R.replay.jumps ? R.replay.jumps.block : 0.6) * Math.sin(Math.PI * clamp((d + 380) / 640, 0, 1))); }); // 막으러 뛴 블로커(선수보다 먼저 그려져요)
      O.sand.forEach(function (v) { sandPatch(R, v, t); sandFx(R, v, t, 'back'); });
      O.waves.forEach(function (v) { tsunamiFx(R, v, t, 'back'); tsunamiBack(R, v, t); });
      O.procs.forEach(function (v) { procBurst(R, v, t, st, 'back'); });
      O.tidal.forEach(function (v) { tidalAura(R, v, t, st, 'back'); });
      O.hits.forEach(function (v) { biteFx(R, v, t, st, 'back'); });
      O.whales.forEach(function (w) { whaleWorld(R, w, t, 'back'); });
      return;
    }
    if (layer !== 'front') return;
    O.sand.forEach(function (v) { sandFx(R, v, t, 'front'); });
    O.waves.forEach(function (v) { tsunamiFront(R, v, t, st); tsunamiFx(R, v, t, 'front'); });
    O.splashes.forEach(function (v) { splashHit(R, v, t, st); });
    O.tidal.forEach(function (v) { tidalAura(R, v, t, st, 'front'); });
    O.hits.forEach(function (v) { biteFx(R, v, t, st, 'front'); });
    for (i = 0; i < O.hits.length; i++) chompFx(R, O.hits[i], t, st);
    var cf = carried(O, t); if (cf) { fishTrail(R, cf, t); fishOnBall(R, cf, t, st); }
    for (i = 0; i < O.procs.length; i++) { procBurst(R, O.procs[i], t, st, 'front'); procFx(R, O.procs[i], t, st); }
    for (i = 0; i < O.hits.length; i++) biteTag(R, O.hits[i], t, st);
    for (i = 0; i < O.pierce.length; i++) pierceFx(R, O.pierce[i], t);
    O.whales.forEach(function (w) { whaleWorld(R, w, t, 'front'); });
  }
  function cutscene(R, cs) {
    if (cs.c.key === 'shark_fish') sharkCut(R, cs);
    else if (cs.c.key === 'whale') whaleCut(R, cs);
  }
  function shake(R, st) {
    var O = R.replay.ocean; if (!O) return null; var best = 0;
    O.whales.forEach(function (w) {
      var cp = R.replay.cpNow && R.replay.cpNow.o === w.pause, d = st.t - w.t - w.landMs;
      if (cp) { var u = R.replay.cpNow.u; best = Math.max(best, u < 460 ? 2.5 * smooth(u / 460) : 9 * Math.exp(-(u - 460) / 260)); return; } // 바닥이 울리다 솟구칠 때 크게
      if (d >= 0 && d < 1300) best = Math.max(best, 16 * Math.pow(1 - d / 1300, 2.2));
      var sh = d - SLAP_HIT; if (sh >= 0 && sh < 450) best = Math.max(best, 10 * Math.pow(1 - sh / 450, 2));
    });
    O.procs.forEach(function (v) { var d = st.t - v.t; if (v.fish !== 'whale' && d >= 220 && d < 520) best = Math.max(best, 6 * Math.pow(1 - (d - 220) / 300, 2)); });
    O.hits.forEach(function (v) { var d = st.t - v.t; if (d >= 180 && d < 450) best = Math.max(best, 5 * Math.pow(1 - (d - 180) / 270, 2)); if (d > 0 && st.t <= v.bleedUntil + 1) { var st2 = v.tickMs || 800, ag2 = d - Math.floor(d / st2) * st2; if (d >= st2 && ag2 < 160) best = Math.max(best, 2.5 * Math.pow(1 - ag2 / 160, 2)); } });
    O.waves.forEach(function (v) { var d = st.t - v.t; if (d >= 0 && st.t < v.until) best = Math.max(best, d < 500 ? 6 * (1 - d / 500) + 1.5 : 1.5); });
    O.sand.forEach(function (v) { var d = st.t - v.t; if (d >= 0 && d < 400) best = Math.max(best, 4 * Math.pow(1 - d / 400, 2)); });
    O.pierce.forEach(function (o) { if (!o.pause) return; if (R.replay.cpNow && R.replay.cpNow.o === o.pause) { best = Math.max(best, 3); return; } var d = st.t - o.tc; if (d >= 0 && d < 380) best = Math.max(best, 9 * Math.pow(1 - d / 380, 2)); });
    if (!best) return null; return { x: Math.sin(st.t / 6.5) * best, y: Math.cos(st.t / 8.3) * best * 0.7 };
  }
  root.CourtOcean = { parse: parse, arena: arena, world: world, cutscene: cutscene, shake: shake, csFlair: csFlair, whalePause: WHALE_PRE };
})(typeof window !== 'undefined' ? window : globalThis);
