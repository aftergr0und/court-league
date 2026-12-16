/* (v27) 코스믹 리그 화면 연출: court.js(CourtReplay)가 그리는 경기 화면 위에 우주 연출을 더해요. 판정과 무관하고 이벤트만 읽어요.
 *  ① 코스믹 코트(5스텝, S+ 세터 코스모스): 단계가 오를 때마다 그 팀 코트에 우주가 깔려요.
 *     1단계 오로라·떠다니는 별 → 2단계 성운·은하·별똥별 + 별이 흩날리는 스파이크 → 3단계 거대한 은하·행성·별자리 + 강화 스파이크.
 *     단계가 오르는 순간 전용 컷신, 3단계로 경기를 이기면 마지막 공이 떠올라 떨리다 빅뱅.
 *  ② 코메트 스파이크EX: 4번째 스파이크마다 하늘에서 떨어지는 은빛 혜성(섬광·이온 꼬리·결정 파편·은빛 크레이터).
 *  ③ 그래비티 토스(중력 렌즈)·이벤트 호라이즌(사건의 지평선) 필드 연출.
 *  ④ 우주 기믹: 태양풍·감마선 폭발·블랙홀·유성우.
 * 원칙(court.js와 같음): 재생 시각과 시드(rnd)만으로 그려요(Math.random 없음) → 되감기·배속·탐색에도 같은 그림. */
(function (root) {
  'use strict';
  var CR = root.CourtReplay; if (!CR || !CR._fx) return;
  var F = CR._fx, glow = F.glow, taper = F.taper, spark4 = F.spark4, gRing = F.gRing, rnd = F.rnd, smooth = F.smooth, easeOut = F.easeOut, clamp = F.clamp, colorA = F.colorA, G = F.G;
  var TH = [260, 620, 1000]; // 게이지 단계 기준(balance.cosmic.gauge와 같은 값)
  var BANG_MS = 4600, BANG_HIDE = 350, BANG_BOOM = 3050;
  var LV_COL = [null,
    { a: '#4DFFD2', b: '#5B8CFF', c: '#B8F3FF', d: '#7A5CFF' }, // 1단계: 오로라(초록·청록·파랑)
    { a: '#A06BFF', b: '#FF6BD6', c: '#E6D9FF', d: '#4DB8FF' }, // 2단계: 은하(보라·분홍)
    { a: '#FFD36B', b: '#FF6BB5', c: '#7FE8FF', d: '#B98CFF' }]; // 3단계: 우주(금빛·분홍·하늘·보라)
  var CS_LEN = [0, 1900, 2300, 3100];
  var BH = { void: '#12030E', blood: '#4A0620', crim: '#C2153F', vio: '#7B2CFF' }; // (12/14) 블랙홀 색(검붉은·보라)
  var ENV_EN = { solar_wind: 'SOLAR WIND', gamma_burst: 'GAMMA-RAY BURST', black_hole: 'BLACK HOLE', meteor_shower: 'METEOR SHOWER' };
  var ENV_KO = { solar_wind: '태양풍', gamma_burst: '감마선 폭발', black_hole: '블랙홀', meteor_shower: '유성우' };
  var ENV_SUB = { solar_wind: function (n) { return n + ' 쪽으로 태양풍이 불어요 · 공격 강화'; }, gamma_burst: function (n) { return n + ' 코트에 감마선이 쏟아져요 · 체력 감소'; },
    black_hole: function (n) { return n + ' 코트에 블랙홀이 열려요 · 리시브 방해'; }, meteor_shower: function () { return '양쪽 코트에 유성우 · 모든 공격이 강해져요'; } };
  var ENV_COL = { solar_wind: '#FFB347', gamma_burst: '#7CFF9E', black_hole: '#B98CFF', meteor_shower: '#FF8A5C' };
  var ENV_BN = 2300; // 기믹 시작 알림 시간

  function lastLE(arr, t) { var lo = 0, hi = arr.length - 1, k = -1; while (lo <= hi) { var m = (lo + hi) >> 1; if (arr[m].t <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k; }
  function ease2(a) { a = clamp(a, 0, 1); return a < 0.5 ? 2 * a * a : 1 - Math.pow(-2 * a + 2, 2) / 2; }
  function landOf(b) {
    if (!b) return null;
    var tau = b.ms / 1000;
    return { t: b.t + b.ms, x: b.x0 + b.vx * tau, y: Math.max(0, b.y0 + b.vy * tau - 0.5 * G * tau * tau), ground: b.end === 'ground' };
  }
  function ballOf(rp, t, kind) { for (var i = 0; i < rp.balls.length; i++) { var b = rp.balls[i]; if (Math.abs(b.t - t) < 5 && (!kind || b.kind === kind)) return b; } return null; }

  /* ---------- 이벤트 정리(Replay 생성 끝에서 한 번) ---------- */
  function parse(rp, events) {
    var cz = { lv: [[], []], gauge: [[], []], has: [false, false], env: [], hits: [], spikes: [], ex: [], bang: null, side: [-1, 1] };
    var net = rp.court ? rp.court.netX : 9;
    rp.teams.forEach(function (tm, k) { var sx = 0, n = 0; tm.players.forEach(function (p) { sx += p.x; n++; if (p.trait && p.trait.key === 'cosmos') cz.has[k] = true; }); cz.side[k] = n && sx / n > net ? 1 : -1; });
    events.forEach(function (e) {
      if (e.type === 'cosmic') {
        if (e.team !== 0 && e.team !== 1) return;
        cz.has[e.team] = true;
        if (e.phase === 'gauge') cz.gauge[e.team].push({ t: e.t, g: e.gauge, lv: e.level });
        else if (e.phase === 'level') {
          cz.lv[e.team].push({ t: e.t, level: e.level, pid: e.pid });
          rp.cutscenes.push({ t: e.t, key: 'cosmos', level: e.level, team: e.team, pid: e.pid, label: '코스믹 코트', len: CS_LEN[e.level] || 2000 });
        } else if (e.phase === 'bigbang') cz.bang = { t: e.t, team: e.team, pid: e.pid };
      } else if (e.type === 'cosmic_env') {
        if (e.phase === 'on') cz.env.push({ kind: e.kind, team: e.team, t0: e.t, t1: e.until || e.t + 12000, label: e.label || ENV_KO[e.kind] });
        else if (e.phase === 'off') { for (var i = cz.env.length - 1; i >= 0; i--) if (cz.env[i].kind === e.kind && cz.env[i].t0 <= e.t) { cz.env[i].t1 = Math.min(cz.env[i].t1, e.t); break; } }
        else if (e.phase === 'hit') cz.hits.push({ t: e.t, team: e.team });
      }
    });
    rp.cutscenes.sort(function (p, q) { return p.t - q.t; });
    // 별빛 스파이크(코스믹 코트 2단계부터)·은빛 혜성(코메트 스파이크EX 4번째)
    rp.touches.forEach(function (e) {
      if (e.action !== 'spike') return;
      var P = rp.players[e.p]; if (!P) return;
      if (!(e.cosmic >= 2) && !e.cometEx) return;
      var b = ballOf(rp, e.t, 'spike'), L = landOf(b), o = { t: e.t, p: e.p, team: P.team, lv: e.cosmic || 0, landT: L ? L.t : e.t + 600, landX: L ? L.x : null, ground: !!(L && L.ground), seed: Math.round(e.t % 9973), b: b };
      if (e.cometEx) cz.ex.push(o); else cz.spikes.push(o);
    });
    // 빅뱅: 마지막 공 위치(득점 순간 조금 뒤)에서 공을 넘겨받아요
    if (cz.bang) {
      var p0 = rp.ballAt(cz.bang.t + BANG_HIDE - 1), lb = null;
      for (var j = rp.balls.length - 1; j >= 0; j--) if (rp.balls[j].t <= cz.bang.t) { lb = landOf(rp.balls[j]); break; }
      cz.bang.x0 = p0 && p0.vis ? p0.x : lb ? lb.x : net; cz.bang.y0 = p0 && p0.vis ? p0.y : 0.2;
      var CL = rp.court ? rp.court.length : 18; cz.bang.x0 = clamp(cz.bang.x0, -0.6, CL + 0.6); // 라인 밖 멀리 굴러간 공도 화면 안에서 떠올라요
      cz.bang.x1 = net + (cz.bang.x0 - net) * 0.3; cz.bang.y1 = 4.6;
      rp.ballHide = cz.bang.t + BANG_HIDE;
    }
    // (12/14 Song) 코메트 EX 전용 컷신: 바닥에 꽂히는 은빛 혜성만. 접촉 순간 슬로우·확대 → 별이 띵 → 확대가 풀리며 별과 함께 쏟아짐 → 대폭발
    cz.ex.forEach(function (o) {
      if (!o.ground || o.landX == null) return;
      var b0 = rp.ballAt(o.t + 1); if (!b0 || !b0.vis) return;
      o.cine = { x: b0.x, y: b0.y, landD: Math.max(EXC.out1 + 40, o.landT - o.t), stars: [] };
      for (var si = 0; si < EXC.n; si++) { var an = rnd(o.seed + si * 3.7) * 6.283, rr = 0.45 + 1.35 * Math.pow(rnd(o.seed + si * 7.3), 0.8); // (12/14) 사방으로 불규칙하게(가깝고 먼 별이 섞여요)
        o.cine.stars.push({ d: EXC.star0 + si * EXC.starGap + Math.round((rnd(o.seed + si * 2.1) - 0.5) * EXC.starGap * 0.9), dx: Math.cos(an) * rr * (P0side(rp, o) ) * (0.8 + 0.5 * rnd(si + 40)), dy: Math.sin(an) * rr * (0.6 + 0.5 * rnd(si + 50)), lx: (rnd(o.seed + si * 11) - 0.5) * 3.2, arr: (rnd(o.seed + si * 17) - 0.5) * 70, sz: 0.8 + 0.5 * rnd(o.seed + si * 23) }); }
    });
    if (cz.ex.some(function (o) { return !!o.cine; }) || cz.bang) {
      var oCamX = rp.camXAt;
      rp.camXAt = function (t) {
        var x0 = oCamX.call(this, t), fx = null, k = 0;
        for (var i = 0; i < cz.ex.length; i++) {
          var o = cz.ex[i], C = o.cine; if (!C) continue;
          var d = t - o.t;
          if (d < -EXC.pre || d > C.landD + 500) continue;
          if (d < 0) { k = smooth((d + EXC.pre) / EXC.pre); fx = C.x; }
          else if (d <= EXC.out0) { k = 1; fx = C.x; }
          else if (d <= C.landD) { k = 1; fx = C.x + (o.landX - C.x) * smooth((d - EXC.out0) / (C.landD - EXC.out0)); }
          else { k = 1 - smooth((d - C.landD) / 500); fx = o.landX; }
          return x0 + (fx - x0) * k;
        }
        if (cz.bang) {
          var B = cz.bang, u = t - B.t;
          if (u >= 0) {
            fx = u < BANG_HIDE ? B.x0 : B.x0 + (B.x1 - B.x0) * ease2((u - BANG_HIDE) / 1300);
            k = smooth(u / 600);
          }
        }
        return fx == null ? x0 : x0 + (fx - x0) * k;
      };
    }
    if (cz.ex.some(function (o) { return o.cine; })) {
      var oSlow = rp.slowAt, oRate = rp.rateAt, oCam = rp.cameraAt;
      rp.slowAt = function (t) { var v = oSlow.call(this, t), d = this.hitStops && this.hitStops.length ? t - this.lagAt(t) : t; return Math.min(v, exSlow(cz, d)); };
      rp.rateAt = function (e) { return Math.min(oRate.call(this, e), exSlow(cz, e)); }; // (12/14) 연출 시간표용(경기 시각 기준)
      rp.cineQuiet = function (t) { for (var i = 0; i < cz.ex.length; i++) { var o = cz.ex[i]; if (o.cine && t >= o.t - 20 && t < o.t + EXC.out1) return true; } return false; };
      rp.cameraAt = function (t) { var c0 = oCam.call(this, t), e = exCam(cz, t); return e && e.z > c0.z ? e : c0; };
    }
    var any = cz.has[0] || cz.has[1] || cz.env.length || cz.ex.length;
    rp.cosmic = any ? cz : null;
    // 효과음 큐(sfx.js가 읽어요)
    var Q = [];
    if (any) {
      cz.env.forEach(function (v) { Q.push({ t: v.t0, fn: 'cosEnv', e: v }); });
      cz.hits.forEach(function (v) { Q.push({ t: v.t, fn: 'cosGamma', e: v }); });
      cz.ex.forEach(function (v) { Q.push({ t: v.t - 420, fn: 'silverPre', e: v }); Q.push({ t: v.t, fn: 'silverHit', e: v }); });
      cz.spikes.forEach(function (v) { Q.push({ t: v.t, fn: 'starHit', e: v }); });
      cz.ex.forEach(function (v) { if (!v.cine) return; v.cine.stars.forEach(function (q, i) { Q.push({ t: v.t + q.d, fn: 'exTing', e: { i: i } }); }); Q.push({ t: v.t + EXC.out0 + 10, fn: 'exPour', e: v }); Q.push({ t: v.t + v.cine.landD, fn: 'exBoom', e: v }); });
      if (cz.bang) { Q.push({ t: cz.bang.t + 500, fn: 'bangRise', e: cz.bang }); Q.push({ t: cz.bang.t + BANG_BOOM, fn: 'bigBang', e: cz.bang }); }
    }
    rp.cosmicCues = Q;
  }

  /* ---------- 상태 ---------- */
  function levelAt(cz, k, t) { var L = cz.lv[k], i = lastLE(L, t); return i < 0 ? null : L[i]; }
  function gaugeAt(cz, k, t) { var L = cz.gauge[k], i = lastLE(L, t); return i < 0 ? 0 : L[i].g; }
  function envAt(cz, t) { for (var i = 0; i < cz.env.length; i++) { var v = cz.env[i]; if (t >= v.t0 && t < v.t1 + 900) return v; } return null; }
  function teamName(R, k) { var th = R.th && R.th[k]; return th ? th.label : (k ? 'RED' : 'BLUE'); }
  function halfX(R, k) { // 그 팀 코트(월드 m 단위) [왼쪽, 오른쪽]
    // (12/16 Song) 예전엔 '지금 화면에 보이는 범위'로 잘라서, 크게 보기(카메라가 공을 따라감)에서 카메라가 움직이면
    //   코스믹 코트 연출이 화면 안으로 쫓아와 모였고, 상대 코트로 넘어가면 폭이 음수가 되어 그리기 오류(선수 사라짐·화면 멈춤)가 났어요.
    //   이제 전체 코트 보기와 똑같은 실제 코트 위치에 고정해요. 카메라는 그 위를 지나가기만 해요.
    var net = R.replay.court.netX, L = R.L || R.replay.court.length || 18, full = R.fullSpan || (L + 2), pad = (full - L) / 2, side = R.replay.cosmic.side[k];
    return side < 0 ? [-pad, net] : [net, L + pad];
  }

  /* ================= ① 코스믹 코트: 팀 코트의 우주 ================= */
  function drawSpace(R, st, k, cur) {
    var c = R.ctx, s = R.s, t = st.t, lvl = cur.level, age = t - cur.t, P = LV_COL[lvl], i;
    var hx = halfX(R, k), x0 = R.X(hx[0]), x1 = R.X(hx[1]), W = x1 - x0, gy = R.ground, top = -R.h * 0.2, H = gy - top;
    var fin = smooth(age / 1400), side = R.replay.cosmic.side[k], cx = x0 + W * 0.5;
    // (단계가 바뀌는 순간은 이전 단계에서 부드럽게 이어져요: 바탕 세기만 lvl로 키우고 fin으로 들어와요)
    c.save();
    c.beginPath(); c.rect(x0, top, W, H + R.h); c.clip();
    // 바탕: 깊은 우주(남색~보라)가 위에서 내려와요
    var bg = c.createLinearGradient(0, top, 0, gy);
    var L3 = lvl >= 3; bg.addColorStop(0, 'rgba(' + (L3 ? '2,2,12,' + 0.95 * fin : '6,4,26,' + (0.5 + 0.12 * lvl) * fin) + ')'); bg.addColorStop(0.7, 'rgba(' + (L3 ? '5,4,22,' + 0.72 * fin : '14,8,48,' + (0.22 + 0.08 * lvl) * fin) + ')'); bg.addColorStop(1, 'rgba(14,8,48,0)');
    c.globalAlpha = 1; c.fillStyle = bg; c.fillRect(x0, top, W, H);
    // 코트 경계(네트 쪽)가 부드럽게 섞이게 가장자리 그라데이션
    if (L3) drawGiant(R, st, k, x0, W, top, H, gy, side, fin, P);
    c.globalCompositeOperation = 'lighter';
    var dim = L3 ? 0.45 : 1; // (12/14 Song) 3단계는 밝기를 낮추고 무게감 있게
    // 성운(2단계부터): 천천히 숨 쉬는 커다란 빛 구름
    if (lvl >= 2) {
      var nb = [P.a, P.b, P.d, P.c];
      for (i = 0; i < (lvl >= 3 ? 5 : 4); i++) {
        var nx = x0 + W * (0.12 + 0.76 * rnd(i * 7 + k * 31)) + Math.sin(t / (5200 + i * 900) + i) * s * 0.8, ny = top + H * (0.18 + 0.5 * rnd(i * 13 + k * 5)) + Math.cos(t / (6100 + i * 700) + i) * s * 0.5;
        glow(c, nx, ny, s * (2.4 + 2.2 * rnd(i + 40)) * (lvl >= 3 ? 1.35 : 1), nb[i % nb.length], (0.12 + 0.05 * Math.sin(t / 1300 + i)) * fin * dim);
      }
    }
    // 은하(2단계 작게 → 3단계 크게, 천천히 돌아요)
    if (lvl >= 2) {
      var gx = x0 + W * (side < 0 ? (L3 ? 0.18 : 0.3) : (L3 ? 0.82 : 0.7)), gyy = top + H * (lvl >= 3 ? 0.16 : 0.28), gr = s * (lvl >= 3 ? 1.9 : 1.5), rot = t / (lvl >= 3 ? 9000 : 14000);
      glow(c, gx, gyy, gr * 0.9, '#FFF2D6', 0.5 * fin * dim); glow(c, gx, gyy, gr * 0.35, '#FFFFFF', 0.7 * fin * dim);
      for (var arm = 0; arm < 2; arm++) for (i = 0; i < (lvl >= 3 ? 70 : 40); i++) {
        var u = i / (lvl >= 3 ? 70 : 40), an = rot + arm * Math.PI + u * 5.2, rr = gr * (0.12 + 1.15 * u) * (0.9 + 0.2 * rnd(i + arm * 97));
        var px = gx + Math.cos(an) * rr, py = gyy + Math.sin(an) * rr * 0.42;
        glow(c, px, py, s * (0.09 + 0.1 * (1 - u)) * (0.7 + 0.6 * rnd(i + 11)), u < 0.35 ? '#FFE9C4' : (i % 3 ? P.c : P.b), (0.75 - 0.5 * u) * fin * dim);
      }
    }
    // 행성(3단계): 고리를 두른 행성이 천천히 떠 있어요
    if (false) {
      var px3 = x0 + W * (side < 0 ? 0.78 : 0.22), py3 = top + H * 0.2 + Math.sin(t / 3000) * s * 0.15, pr = s * 0.75;
      c.globalCompositeOperation = 'source-over';
      var pg = c.createRadialGradient(px3 - pr * 0.35, py3 - pr * 0.35, pr * 0.1, px3, py3, pr);
      pg.addColorStop(0, colorA('#FFD9A8', 0.95 * fin)); pg.addColorStop(0.55, colorA('#B05CFF', 0.85 * fin)); pg.addColorStop(1, colorA('#2A1060', 0.9 * fin));
      c.fillStyle = pg; c.beginPath(); c.arc(px3, py3, pr, 0, 6.283); c.fill();
      c.globalCompositeOperation = 'lighter';
      c.save(); c.translate(px3, py3); c.rotate(-0.35);
      for (i = 0; i < 3; i++) { c.globalAlpha = (0.55 - i * 0.14) * fin; c.strokeStyle = i === 1 ? P.c : P.a; c.lineWidth = 2.2 - i * 0.5; c.beginPath(); c.ellipse(0, 0, pr * (1.6 + i * 0.22), pr * (0.36 + i * 0.05), 0, 0, 6.283); c.stroke(); }
      c.restore();
      glow(c, px3, py3, pr * 2.2, P.d, 0.18 * fin);
    }
    // 오로라 띠: 1단계 1줄, 2단계 2줄, 3단계 3줄. 위아래로 일렁이며 흘러요
    var nR = lvl, cols = [[P.a, P.b], [P.b, P.d], [P.c, P.a]];
    for (var r = 0; r < nR; r++) {
      var yb = top + H * (0.22 + r * 0.14), amp = s * (0.55 + 0.2 * r), bh = s * (1.5 + 0.5 * lvl), ph = t / (2200 + r * 500) + r * 2.1, steps = 18;
      var lg = c.createLinearGradient(0, yb - amp, 0, yb + bh + amp);
      lg.addColorStop(0, colorA(cols[r][0], 0)); lg.addColorStop(0.25, colorA(cols[r][0], (0.13 + 0.04 * lvl) * fin * (L3 ? 0.55 : 1))); lg.addColorStop(0.65, colorA(cols[r][1], 0.07 * fin * (L3 ? 0.55 : 1))); lg.addColorStop(1, colorA(cols[r][1], 0));
      c.fillStyle = lg; c.globalAlpha = 1; c.beginPath();
      for (i = 0; i <= steps; i++) { var xx = x0 + W * i / steps, yy = yb + Math.sin(i * 0.55 + ph) * amp + Math.sin(i * 1.3 - ph * 1.7) * amp * 0.35; if (i) c.lineTo(xx, yy); else c.moveTo(xx, yy); }
      for (i = steps; i >= 0; i--) { var xb = x0 + W * i / steps, yb2 = yb + bh + Math.sin(i * 0.55 + ph + 0.6) * amp * 0.8; c.lineTo(xb, yb2); }
      c.closePath(); c.fill();
      // 오로라 커튼 결(세로 빛줄)
      c.lineWidth = 1; c.strokeStyle = cols[r][0];
      for (i = 0; i < 14; i++) { var fx = x0 + W * ((i + 0.5) / 14 + 0.02 * Math.sin(t / 900 + i)), fy = yb + Math.sin(((fx - x0) / W) * steps * 0.55 + ph) * amp; c.globalAlpha = (0.05 + 0.05 * Math.sin(t / 500 + i * 1.7)) * fin; c.beginPath(); c.moveTo(fx, fy + bh * 0.1); c.lineTo(fx, fy + bh * 0.6); c.stroke(); }
    }
    // 떠다니는 별: 단계마다 늘어나고 반짝여요
    var nS = [0, 36, 64, 100][lvl];
    for (i = 0; i < nS; i++) {
      var sx = x0 + W * rnd(i * 3 + k * 101 + 1) + Math.sin(t / (4000 + 900 * rnd(i)) + i) * s * 0.25, sy = top + H * 0.92 * rnd(i * 5 + k * 77 + 2) - ((t / (60 + 90 * rnd(i + 9))) % (H * 0.15));
      var tw = 0.5 + 0.5 * Math.sin(t / (260 + 500 * rnd(i + 5)) + i * 2.3), sz = s * (0.04 + 0.07 * rnd(i + 17));
      glow(c, sx, sy, sz * 2.4, i % 4 ? '#FFFFFF' : P.c, (0.35 + 0.6 * tw) * fin * (L3 ? 0.6 : 1));
      if (i % 7 === 0) spark4(c, sx, sy, sz * 3.2 * tw, '#FFFFFF', 0.8 * tw * fin);
    }
    // 별똥별(2단계부터): 시각으로 정해진 주기마다 하나씩 사선으로 지나가요
    if (lvl >= 2) {
      var per = lvl >= 3 ? 1300 : 2400;
      for (var m = 0; m < (lvl >= 3 ? 2 : 1); m++) {
        var tm = t + m * per * 0.5, n = Math.floor(tm / per), q = (tm % per) / 700; if (q > 1) continue;
        var ax = x0 + W * (0.1 + 0.8 * rnd(n * 3 + k + m * 50)), ay = top + H * (0.05 + 0.25 * rnd(n * 7 + k)), dx = (rnd(n + 9) < 0.5 ? -1 : 1) * s * 4, dy = s * 2.2;
        var hx2 = ax + dx * easeOut(q), hy2 = ay + dy * easeOut(q);
        taper(c, hx2, hy2, hx2 - dx * 0.35, hy2 - dy * 0.35, s * 0.1, 0.5, '#FFFFFF', 0.85 * (1 - q) * fin); glow(c, hx2, hy2, s * 0.22, P.c, (1 - q) * fin);
      }
    }
    // 바닥: 은하수가 비친 듯한 빛 + 3단계는 별자리 원
    c.save(); c.translate(cx, gy); c.scale(1, 0.18); glow(c, 0, 0, W * 0.55, P.d, (L3 ? 0.18 : 0.16 + 0.08 * lvl) * fin); c.restore();
    if (lvl >= 3) { var rr3 = W * 0.36; gRing(c, cx, gy + 1, rr3, rr3 * 0.12, P.a, 0.35 * fin * (0.7 + 0.3 * Math.sin(t / 400)), 1.4); gRing(c, cx, gy + 1, rr3 * 0.72, rr3 * 0.09, P.c, 0.3 * fin, 1); }
    // 단계가 오르는 순간: 코트를 쓸고 지나가는 빛 고리 + 쏟아지는 별가루
    if (age >= 0 && age < 1600) {
      var ka = age / 1600, rw = W * (0.2 + 1.0 * easeOut(ka));
      gRing(c, cx, gy, rw, rw * 0.16, P.c, (1 - ka) * 0.9, 3); gRing(c, cx, gy, rw * 0.8, rw * 0.13, P.a, (1 - ka) * 0.7, 2);
      glow(c, cx, top + H * 0.5, W * 0.6 * (0.6 + 0.4 * easeOut(ka)), P.a, 0.35 * (1 - ka));
      for (i = 0; i < 26; i++) { var fq = (age / 1600 + rnd(i + 60)) % 1, fxs = x0 + W * rnd(i + 70), fys = top + H * fq; glow(c, fxs, fys, s * 0.1, i % 2 ? P.c : '#FFFFFF', (1 - ka) * (1 - fq)); }
    }
    c.restore();
    // 3단계: 팀 선수들을 잇는 별자리(머리 위 별 + 가는 선)
    if (lvl >= 3) {
      var ids = Object.keys(st.players).filter(function (id) { return st.players[id].team === k; }), pts = [];
      ids.forEach(function (id) { var p = st.players[id]; pts.push([R.X(p.x), R.ground - p.jump * s - s * 2.35]); });
      c.save(); c.globalCompositeOperation = 'lighter'; c.lineWidth = 1; c.strokeStyle = P.c; c.globalAlpha = 0.35 * fin;
      c.beginPath(); for (i = 0; i < pts.length; i++) { var nx2 = pts[(i + 1) % pts.length]; c.moveTo(pts[i][0], pts[i][1]); c.lineTo(nx2[0], nx2[1]); } c.stroke();
      for (i = 0; i < pts.length; i++) { var tw2 = 0.6 + 0.4 * Math.sin(t / 220 + i * 2); glow(c, pts[i][0], pts[i][1], s * 0.3, P.a, 0.7 * fin); spark4(c, pts[i][0], pts[i][1], s * 0.28 * tw2, '#FFFFFF', 0.9 * fin); }
      c.restore();
    }
  }
  // (12/14 Song) 3단계: 코트 뒤로 떠오른 거대한 고리 행성. 대부분 밤(어두운 면)이고 가장자리만 빛나서 위엄 있게 보여요.
  function drawGiant(R, st, k, x0, W, top, H, gy, side, fin, P) {
    var c = R.ctx, s = R.s, t = st.t, i;
    var Hv = gy - Math.max(top, 0), pr = Math.min(W * 0.36, Hv * 0.62), px = x0 + W * (side < 0 ? 0.42 : 0.58), py = gy - pr * 0.62 + Math.sin(t / 9000) * s * 0.06; // 바닥 너머로 3분의 2쯤 떠오른 모습
    var lx = side < 0 ? 1 : -1; // 빛은 네트(상대) 쪽에서 와요
    c.save(); c.globalCompositeOperation = 'source-over';
    // 뒤쪽 고리(행성 뒤로 지나가는 부분)
    c.save(); c.translate(px, py); c.rotate(-0.22 * lvlSign(side));
    for (i = 0; i < 4; i++) { c.globalAlpha = (0.10 + 0.05 * (i % 2)) * fin; c.strokeStyle = i % 2 ? '#8E7BD9' : '#C9B98F'; c.lineWidth = s * (0.22 - i * 0.03); c.beginPath(); c.ellipse(0, 0, pr * (1.55 + i * 0.13), pr * (0.2 + i * 0.017), 0, Math.PI, 6.283); c.stroke(); }
    c.restore();
    // 행성 몸체: 깊은 남보라, 빛 받는 쪽만 살짝 밝게
    var g = c.createRadialGradient(px + lx * pr * 0.55, py - pr * 0.45, pr * 0.05, px, py, pr);
    g.addColorStop(0, 'rgba(92,70,150,' + 0.95 * fin + ')'); g.addColorStop(0.35, 'rgba(40,28,88,' + 0.97 * fin + ')'); g.addColorStop(0.8, 'rgba(12,9,34,' + fin + ')'); g.addColorStop(1, 'rgba(6,5,20,' + fin + ')');
    c.globalAlpha = 1; c.fillStyle = g; c.beginPath(); c.arc(px, py, pr, 0, 6.283); c.fill();
    // 표면 띠무늬(천천히 흘러요)
    c.save(); c.beginPath(); c.arc(px, py, pr, 0, 6.283); c.clip();
    for (i = 0; i < 9; i++) { var by = py - pr + pr * 2 * (i + 0.5) / 9 + Math.sin(t / 7000 + i) * s * 0.08, bh = pr * (0.05 + 0.06 * rnd(i + 300));
      c.globalAlpha = (0.10 + 0.08 * rnd(i + 301)) * fin; c.fillStyle = i % 3 === 0 ? '#B79CFF' : i % 3 === 1 ? '#5A4AA8' : '#C9A77A'; c.fillRect(px - pr, by, pr * 2, bh); }
    // 밤의 면(그림자) + 대기 테두리
    var sh = c.createLinearGradient(px + lx * pr, py, px - lx * pr, py); sh.addColorStop(0, 'rgba(4,3,14,0)'); sh.addColorStop(0.45, 'rgba(4,3,14,0.45)'); sh.addColorStop(1, 'rgba(2,2,8,0.88)');
    c.globalAlpha = fin; c.fillStyle = sh; c.fillRect(px - pr, py - pr, pr * 2, pr * 2);
    c.restore();
    // 빛나는 가장자리(초승달 테두리) + 대기 산란
    c.globalCompositeOperation = 'lighter';
    var a0 = lx > 0 ? -1.35 : Math.PI + 1.35, a1 = lx > 0 ? 0.55 : Math.PI - 0.55, ccw = lx < 0;
    for (i = 0; i < 3; i++) { c.globalAlpha = (0.5 - i * 0.15) * fin; c.strokeStyle = i ? '#7FB2FF' : '#E6DDFF'; c.lineWidth = s * (0.06 + i * 0.12); c.beginPath(); c.arc(px, py, pr + i * s * 0.08, a0, a1, ccw); c.stroke(); }
    var hz = c.createRadialGradient(px, py, pr * 0.96, px, py, pr * 1.28); hz.addColorStop(0, 'rgba(120,140,255,' + 0.16 * fin + ')'); hz.addColorStop(1, 'rgba(120,140,255,0)');
    c.globalAlpha = 1; c.fillStyle = hz; c.beginPath(); c.arc(px, py, pr * 1.3, 0, 6.283); c.fill();
    // 앞쪽 고리(행성 앞을 지나는 부분, 은은한 금·보라 띠)
    c.globalCompositeOperation = 'source-over';
    c.save(); c.translate(px, py); c.rotate(-0.22 * lvlSign(side));
    for (i = 0; i < 4; i++) { c.globalAlpha = (0.22 + 0.08 * (i % 2)) * fin; c.strokeStyle = i % 2 ? '#8E7BD9' : '#D8C79A'; c.lineWidth = s * (0.22 - i * 0.03); c.beginPath(); c.ellipse(0, 0, pr * (1.55 + i * 0.13), pr * (0.2 + i * 0.017), 0, 0, Math.PI); c.stroke(); }
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.25 * fin; c.strokeStyle = '#FFF2D6'; c.lineWidth = 1; c.beginPath(); c.ellipse(0, 0, pr * 1.62, pr * 0.21, 0, 0.15, Math.PI - 0.15); c.stroke();
    c.restore();
    // 멀리 떠 있는 작은 위성
    var mx = x0 + W * (side < 0 ? 0.8 : 0.2), my = top + H * 0.3 + Math.sin(t / 5000) * s * 0.1, mr = s * 0.35;
    c.globalCompositeOperation = 'source-over'; var mg = c.createRadialGradient(mx + lx * mr * 0.4, my - mr * 0.4, mr * 0.1, mx, my, mr); mg.addColorStop(0, 'rgba(200,205,230,' + 0.8 * fin + ')'); mg.addColorStop(1, 'rgba(20,20,40,' + 0.9 * fin + ')');
    c.globalAlpha = 1; c.fillStyle = mg; c.beginPath(); c.arc(mx, my, mr, 0, 6.283); c.fill();
    c.restore();
  }
  function lvlSign(side) { return side < 0 ? 1 : -1; }
  // 코스믹 코트 팀 선수 발밑: 별빛 고리(단계마다 밝게)
  function drawAura(R, st, k, lvl) {
    var c = R.ctx, s = R.s, t = st.t, P = LV_COL[lvl];
    c.save(); c.globalCompositeOperation = 'lighter';
    Object.keys(st.players).forEach(function (id, j) {
      var p = st.players[id]; if (p.team !== k) return;
      var x = R.X(p.x), gy = R.ground + 1, cy = R.ground - p.jump * s - s * 0.95;
      gRing(c, x, gy, s * 0.7, s * 0.13, P.a, 0.35 + 0.12 * lvl, 1.2);
      for (var i = 0; i < 2 + lvl; i++) { var an = t / (900 - lvl * 120) + i * 6.283 / (2 + lvl) + j; glow(c, x + Math.cos(an) * s * 0.75, cy + Math.sin(an) * s * 0.28, s * 0.09, i % 2 ? P.c : '#FFFFFF', 0.4 + 0.2 * lvl); }
    });
    c.restore();
  }

  /* ================= 별빛 스파이크(2·3단계) ================= */
  function drawStarSpike(R, st, o) {
    var c = R.ctx, s = R.s, t = st.t, age = t - o.t, P = LV_COL[Math.min(3, o.lv)], big = o.lv >= 3, i;
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    // 타격: 별이 터지는 섬광(3단계는 초신성 고리 + 십자 플레어)
    if (age >= 0 && age < (big ? 600 : 420)) {
      var b0 = R.replay.ballAt(o.t + 2); if (b0 && b0.vis) {
        var hx = R.X(b0.x), hy = R.Y(b0.y) - s * 0.2, ka = age / (big ? 600 : 420);
        glow(c, hx, hy, s * (big ? 2.0 : 1.4) * (0.5 + 0.5 * easeOut(age / 140)), P.a, 0.55 * (1 - ka)); glow(c, hx, hy, s * 0.6, '#FFFFFF', 0.85 * (1 - ka));
        spark4(c, hx, hy, s * (big ? 1.5 : 1.0) * (1 - ka * 0.5), '#FFFFFF', 0.85 * (1 - ka));
        for (i = 0; i < (big ? 7 : 5); i++) { var an = i * 6.283 / (big ? 7 : 5) + rnd(o.seed + i) * 0.4, rr = s * (0.4 + (big ? 1.8 : 1.2) * easeOut(ka)) * (0.6 + 0.4 * rnd(o.seed + i + 5)); spark4(c, hx + Math.cos(an) * rr, hy + Math.sin(an) * rr, s * 0.16 * (1 - ka), i % 2 ? P.c : P.b, 0.8 * (1 - ka)); }
        if (big) { gRing(c, hx, hy, s * (0.4 + 1.8 * easeOut(ka)), s * (0.4 + 1.8 * easeOut(ka)), P.c, (1 - ka) * 0.6, 1.6); taper(c, hx, hy, hx - s * 2.4 * (1 - ka), hy, s * 0.1, 0.5, '#FFFFFF', 0.6 * (1 - ka)); taper(c, hx, hy, hx + s * 2.4 * (1 - ka), hy, s * 0.1, 0.5, '#FFFFFF', 0.6 * (1 - ka)); }
      }
    }
    // 비행: 공 뒤로 별이 흩날려요(흩어지며 천천히 떨어지고 반짝여요)
    var flight = o.landT - o.t;
    if (age >= 0 && age < flight + 900) {
      var n = big ? 18 : 12;
      for (i = 0; i < n; i++) {
        var te = o.t + flight * (i / n); if (te > t || te > o.landT) continue; // 그 순간 공이 있던 자리에서 별이 떨어져 나와요
        var bb = R.replay.ballAt(te); if (!bb || !bb.vis) continue;
        var life = (big ? 900 : 700) * (0.7 + 0.5 * rnd(o.seed + i)), d = t - te; if (d > life) continue;
        var f = d / life, dx = (rnd(o.seed + i * 3) - 0.5) * s * 1.6 * easeOut(f), dy = (rnd(o.seed + i * 7) - 0.7) * s * 1.0 * easeOut(f) + s * 0.6 * f * f;
        var px = R.X(bb.x) + dx, py = R.Y(bb.y) - s * 0.2 + dy, tw = 0.6 + 0.4 * Math.sin(t / 70 + i * 2.7);
        glow(c, px, py, s * 0.12 * (1 - f * 0.6), i % 4 === 0 ? BH.crim : i % 4 === 1 ? BH.vio : i % 4 === 2 ? P.c : P.a, (1 - f) * 0.7); // (12/14) 블랙홀빛 검붉은·보라 별가루 섞기
        if (i % 2 === 0) spark4(c, px, py, s * (big ? 0.22 : 0.16) * (1 - f) * tw, '#FFFFFF', 0.8 * (1 - f) * tw);
      }
      if (st.ball.vis && st.ball.kind === 'spike' && t < o.landT + 40) {
        var tp = R.trailPts(st, big ? 14 : 10, 14), m = tp.n;
        if (m >= 2) { // (12/14 Song) 블랙홀 같은 검붉은·보라 그림자 꼬리를 아래에 깔고, 그 위에 별빛 꼬리
          var ex2 = tp.x[m - 1] + (tp.x[m - 1] - tp.x[0]) * 0.6, ey2 = tp.y[m - 1] + (tp.y[m - 1] - tp.y[0]) * 0.6;
          c.globalCompositeOperation = 'source-over';
          taper(c, tp.x[0], tp.y[0], ex2, ey2, s * (big ? 1.1 : 0.8), s * 0.12, BH.void, 0.4); taper(c, tp.x[0], tp.y[0], ex2, ey2, s * (big ? 0.75 : 0.55), s * 0.06, BH.blood, 0.45);
          c.globalCompositeOperation = 'lighter';
          var wv = Math.sin(t / 60) * s * 0.15; taper(c, tp.x[0], tp.y[0], ex2 + wv, ey2 - wv, s * (big ? 0.5 : 0.35), s * 0.03, BH.crim, 0.4); taper(c, tp.x[0], tp.y[0], ex2 - wv, ey2 + wv, s * (big ? 0.45 : 0.32), s * 0.03, BH.vio, 0.4);
          taper(c, tp.x[0], tp.y[0], tp.x[m - 1], tp.y[m - 1], s * (big ? 0.7 : 0.5), s * 0.04, P.d, 0.35); taper(c, tp.x[0], tp.y[0], tp.x[m - 1], tp.y[m - 1], s * 0.28, s * 0.02, P.c, 0.7); taper(c, tp.x[0], tp.y[0], tp.x[m - 1], tp.y[m - 1], s * 0.11, 0.5, '#FFFFFF', 0.85); }
        if (m >= 1) {
          c.globalCompositeOperation = 'source-over'; glow(c, tp.x[0], tp.y[0], s * (big ? 0.7 : 0.5), BH.void, 0.35); c.globalCompositeOperation = 'lighter'; // 공 둘레 사건의 지평선
          gRing(c, tp.x[0], tp.y[0], s * (big ? 0.45 : 0.38), s * (big ? 0.45 : 0.38), BH.crim, 0.5, 1.1); glow(c, tp.x[0], tp.y[0], s * (big ? 0.75 : 0.55), P.a, 0.35); glow(c, tp.x[0], tp.y[0], s * 0.55, BH.vio, 0.25);
          if (false) for (i = 0; i < 4; i++) { var oa = t / 90 + i * 1.5708; spark4(c, tp.x[0] + Math.cos(oa) * s * 0.55, tp.y[0] + Math.sin(oa) * s * 0.55, s * 0.18, '#FFFFFF', 0.9); } // 공을 도는 작은 별
        }
      }
    }
    // 착지: 별 폭발 + 하늘로 튀었다 떠다니며 내려오는 별가루 + 바닥 별자리 고리
    if (o.ground && o.landX != null) {
      var ld = t - o.landT;
      if (ld >= 0 && ld < 1500) {
        var lx = R.X(o.landX), ly = R.ground, kl = ld / 1500;
        if (ld < 300) { glow(c, lx, ly - s * 0.4, s * (big ? 2.2 : 1.5) * (0.5 + 0.5 * easeOut(ld / 120)), P.a, 0.55 * (1 - ld / 300)); glow(c, lx, ly - s * 0.3, s * 0.7, '#FFFFFF', 0.8 * (1 - ld / 300)); }
        for (i = 0; i < (big ? 2 : 1); i++) { var rk = easeOut((ld - i * 120) / 900); if (rk > 0 && rk < 1) gRing(c, lx, ly + 1, s * (0.4 + (big ? 3.0 : 2.0) * rk), s * (0.4 + (big ? 3.0 : 2.0) * rk) * 0.18, i ? P.b : P.c, (1 - rk) * 0.7, 1.6 - i * 0.6); }
        var tt = ld / 1000;
        for (i = 0; i < (big ? 14 : 8); i++) {
          var a2 = -Math.PI * (0.08 + 0.84 * rnd(o.seed + i + 30)), sp = s * (3 + 5 * rnd(o.seed + i + 40)) * (big ? 1.3 : 1), drag = 1 - Math.exp(-tt * 2.2);
          var qx = lx + Math.cos(a2) * sp * drag / 2.2, qy = ly + Math.sin(a2) * sp * drag / 2.2 + s * 1.2 * tt * tt; if (qy > ly) qy = ly;
          var tw3 = 0.5 + 0.5 * Math.sin(t / 60 + i * 1.9);
          glow(c, qx, qy, s * 0.11, i % 2 ? P.c : P.a, (1 - kl) * 0.7); if (i % 3 === 0) spark4(c, qx, qy, s * 0.2 * tw3 * (1 - kl), '#FFFFFF', (1 - kl) * tw3);
        }
        if (big && ld < 900) { var pk = ld / 900; taper(c, lx, ly, lx, ly - s * 4 * easeOut(ld / 200), s * 0.5 * (1 - pk), s * 0.06, P.c, 0.5 * (1 - pk)); }
      }
    }
    c.restore();
  }

  /* ================= ② 코메트 스파이크EX: 은빛 혜성 ================= */
  var SV = { main: '#DCE8FF', hi: '#FFFFFF', blue: '#8FB4FF', ice: '#B8F0FF', vio: '#C9B6FF' };
  /* ---------- (12/14) 코메트 EX 전용 컷신 ----------
   * 시각은 모두 접촉 시각 기준 경기 시간(ms). pre0~0: 느려지며 확대, 0~hold: 거의 멈춤(별이 하나씩 띵), out0~out1: 확대가 풀리며 별이 쏟아짐, 착지: 대폭발 */
  var EXC = { pre: 240, zin: 90, hold: 90, out0: 90, out1: 190, n: 7, star0: 6, starGap: 11, slowHold: 0.03, slowPre: 0.22, slowFly: 0.28, boom: 260, boomEase: 520, z: 2.5 };
  function P0side(rp, o) { return o.team === 0 ? -1 : 1; } // 별은 공격수 뒤쪽 반원에 퍼져요
  function exSlow(cz, t) {
    var v = 1;
    for (var i = 0; i < cz.ex.length; i++) { var o = cz.ex[i], C = o.cine; if (!C) continue; var d = t - o.t;
      if (d < -EXC.pre || d > C.landD + EXC.boom + EXC.boomEase) continue;
      var f;
      if (d < 0) f = 1 + (EXC.slowPre - 1) * smooth((d + EXC.pre) / EXC.pre);
      else if (d < EXC.hold) f = EXC.slowHold;
      else if (d < EXC.out1) f = EXC.slowHold + (EXC.slowFly - EXC.slowHold) * smooth((d - EXC.hold) / (EXC.out1 - EXC.hold));
      else if (d < C.landD + EXC.boom) f = d < C.landD ? EXC.slowFly : 0.12;
      else f = 0.12 + 0.88 * smooth((d - C.landD - EXC.boom) / EXC.boomEase);
      v = Math.min(v, f); }
    return v;
  }
  function exCam(cz, t) {
    for (var i = 0; i < cz.ex.length; i++) { var o = cz.ex[i], C = o.cine; if (!C) continue; var d = t - o.t;
      if (d < -EXC.zin || d > EXC.out1) continue;
      var k = d < 0 ? smooth((d + EXC.zin) / EXC.zin) : d < EXC.out0 ? 1 : 1 - smooth((d - EXC.out0) / (EXC.out1 - EXC.out0));
      if (k > 0.001) return { z: 1 + (EXC.z - 1) * k, x: C.x, y: C.y, pin: true }; }
    return null;
  }
  // 별 하나(5각 별 + 빛). 별이 생기는 순간 띵 하고 커졌다가 반짝여요
  function star5(c, x, y, r, col, a, rot) {
    if (a <= 0.01 || r <= 0.3) return; c.globalAlpha = a > 1 ? 1 : a; c.fillStyle = col; c.beginPath();
    for (var i = 0; i < 10; i++) { var rr = i % 2 ? r * 0.45 : r, an = rot + i * 0.6283 - 1.5708; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(an) * rr, y + Math.sin(an) * rr); }
    c.closePath(); c.fill();
  }
  // (12/14 Song) 세련된 십자 섬광: 가로로 긴 가는 빛줄기 + 짧은 세로 빛줄기 + 아주 가는 대각선 + 작은 심지
  function crossFlare(c, x, y, r, col, a, rot) {
    if (a <= 0.01 || r <= 0.3) return;
    c.save(); c.translate(x, y); c.rotate(rot * 0.15);
    glow(c, 0, 0, r * 0.9, col, 0.55 * a); glow(c, 0, 0, r * 0.28, '#FFFFFF', a);
    taper(c, 0, 0, r * 2.6, 0, r * 0.16, 0.2, '#FFFFFF', 0.95 * a); taper(c, 0, 0, -r * 2.6, 0, r * 0.16, 0.2, '#FFFFFF', 0.95 * a);
    taper(c, 0, 0, 0, r * 1.5, r * 0.12, 0.2, col, 0.85 * a); taper(c, 0, 0, 0, -r * 1.5, r * 0.12, 0.2, col, 0.85 * a);
    for (var i = 0; i < 4; i++) { var an = 0.785 + i * 1.571; taper(c, 0, 0, Math.cos(an) * r * 0.75, Math.sin(an) * r * 0.75, r * 0.05, 0.1, col, 0.5 * a); }
    c.restore();
  }
  function drawExCine(R, st, o) {
    var C = o.cine, c = R.ctx, s = R.s, t = st.t, d = t - o.t, i, bx = R.X(C.x), by = R.Y(C.y), lx = R.X(o.landX), ly = R.ground;
    // 확대 중에는 공 주변만 남기고 화면을 우주처럼 어둡게(별이 또렷하게 보여요)
    var dk = d < -EXC.zin ? 0 : d < 0 ? smooth((d + EXC.zin) / EXC.zin) : d < EXC.out0 ? 1 : 1 - smooth((d - EXC.out0) / (EXC.out1 - EXC.out0));
    if (dk > 0.01 && R.cam) { var cm = R.cam, scx = cm.z * bx + cm.tx, scy = cm.z * by + cm.ty;
      c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0); var dg = c.createRadialGradient(scx, scy, R.s * 1.2, scx, scy, Math.max(R.w, R.h) * 0.7);
      dg.addColorStop(0, 'rgba(3,3,18,0)'); dg.addColorStop(0.35, 'rgba(3,3,18,0.55)'); dg.addColorStop(1, 'rgba(3,3,18,0.85)'); c.globalAlpha = dk; c.fillStyle = dg; c.fillRect(0, 0, R.w, R.h);
      for (var bi = 0; bi < 40; bi++) { var qx = rnd(o.seed + bi * 3) * R.w, qy = rnd(o.seed + bi * 5) * R.h; c.globalAlpha = dk * (0.4 + 0.6 * rnd(bi + Math.floor(t / 15))); c.fillStyle = '#FFFFFF'; c.fillRect(qx, qy, 1.5, 1.5); }
      c.restore(); }
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    // 접촉 순간: 손과 공 사이 은빛 구체 + 맥동 고리
    if (d >= 0 && d < EXC.out1) { var hk = d < EXC.out0 ? 1 : 1 - (d - EXC.out0) / (EXC.out1 - EXC.out0), pul = 0.8 + 0.2 * Math.sin(t * 0.9);
      glow(c, bx, by, s * 1.1 * hk * pul, SV.blue, 0.55 * hk); glow(c, bx, by, s * 0.35 * hk, '#FFFFFF', hk); spark4(c, bx, by, s * 0.9 * hk * pul, '#FFFFFF', 0.9 * hk);
      for (i = 0; i < 2; i++) { var rk = ((d * 0.03 + i * 0.5) % 1); gRing(c, bx, by, s * (0.3 + 1.3 * rk), s * (0.3 + 1.3 * rk), i ? SV.ice : '#FFFFFF', (1 - rk) * 0.6 * hk, 1); } }
    // 별: 하나씩 띵 → 반짝 → 상대 코트로 쏟아짐
    var fly0 = EXC.out0 + 15, fly1 = C.landD;
    for (i = 0; i < C.stars.length; i++) { var q = C.stars[i], a0 = d - q.d; if (a0 < 0) continue;
      var sx0 = bx + q.dx * s, sy0 = by + q.dy * s * -1, x, y, r, al = 1, tw = 0.85 + 0.15 * Math.sin(t * 0.7 + i);
      if (d < fly0) { var pop = Math.min(1, a0 / 6); r = s * 0.26 * q.sz * (pop < 1 ? 0.3 + 1.6 * easeOut(pop) - 0.9 * Math.max(0, pop - 0.6) : 1) * tw; x = sx0; y = sy0;
        if (a0 < 10) { var fk = a0 / 10; glow(c, x, y, s * 0.8 * q.sz * (1 - fk), '#FFFFFF', 0.8 * (1 - fk)); gRing(c, x, y, s * (0.15 + 0.7 * fk), s * (0.2 + 1.1 * fk), SV.ice, 1 - fk, 1.4); }
      } else { var tf = clamp((d - fly0 - q.arr * 0.15) / Math.max(30, fly1 - fly0), 0, 1), e = tf * tf; // 가속하며 떨어져요
        var tx = lx + q.lx * s * 0.9, ty = ly - s * 0.15, mx = (sx0 + tx) / 2, my = Math.min(sy0, ty) - s * 1.2;
        x = (1 - e) * (1 - e) * sx0 + 2 * (1 - e) * e * mx + e * e * tx; y = (1 - e) * (1 - e) * sy0 + 2 * (1 - e) * e * my + e * e * ty;
        r = s * 0.3 * q.sz * (1 - 0.2 * e); al = tf >= 1 ? 0 : 1;
        // 꼬리
        var px = (1 - e * 0.8) * (1 - e * 0.8) * sx0 + 2 * (1 - e * 0.8) * (e * 0.8) * mx + (e * 0.8) * (e * 0.8) * tx, py = (1 - e * 0.8) * (1 - e * 0.8) * sy0 + 2 * (1 - e * 0.8) * (e * 0.8) * my + (e * 0.8) * (e * 0.8) * ty;
        if (al) { taper(c, x, y, px + (px - x) * 2.5, py + (py - y) * 2.5, s * 0.35 * q.sz, 0.4, i % 2 ? SV.ice : SV.vio, 0.75); taper(c, x, y, px, py, s * 0.14, 0.3, '#FFFFFF', 0.9); } }
      if (al > 0) { glow(c, x, y, r * 1.6, i % 3 ? SV.blue : '#FFE7C2', 0.35 * al); crossFlare(c, x, y, r * 1.3, i % 3 ? SV.ice : '#FFE7C2', al, Math.sin(t * 0.003 + i)); }
    }
    // 착지: 대폭발(은하 소용돌이 + 충격 고리 + 별 파편 + 빛기둥)
    var ld = d - C.landD;
    if (ld >= 0 && ld < 1500) { var f = ld / 1500, k0 = Math.min(1, ld / 60);
      glow(c, lx, ly - s * 1.4, s * 11 * (0.5 + 0.5 * easeOut(ld / 160)), SV.blue, 0.85 * (1 - f)); glow(c, lx, ly - s * 1.2, s * 5 * (1 - f * 0.6), '#FFFFFF', (1 - f) * k0);
      for (i = 0; i < 5; i++) { var rk2 = easeOut((ld - i * 45) / 900); if (rk2 > 0 && rk2 < 1) gRing(c, lx, ly - s * 0.3, s * (0.8 + 13 * rk2), s * (0.8 + 13 * rk2) * (i % 2 ? 0.25 : 0.55), [SV.ice, '#FFFFFF', SV.vio, SV.blue, '#FFE7C2'][i], (1 - rk2) * 0.95, 4 - i * 0.6); }
      if (ld < 900) { var pk = ld / 900; taper(c, lx, ly, lx, ly - s * 18 * easeOut(ld / 120), s * 2.4 * (1 - pk), s * 0.3, SV.main, 0.85 * (1 - pk)); taper(c, lx, ly, lx, ly - s * 18 * easeOut(ld / 120), s * 0.8 * (1 - pk), 0.5, '#FFFFFF', 1 - pk); }
      var tt = ld / 1000;
      for (i = 0; i < 30; i++) { var an2 = -0.15 - 2.85 * rnd(o.seed + i * 31), v = s * (8 + 16 * rnd(o.seed + i * 37)), px2 = lx + Math.cos(an2) * v * tt, py2 = ly - s * 0.4 + Math.sin(an2) * v * tt + 0.5 * s * 20 * tt * tt, a2 = (1 - f) * (1 - f);
        if (py2 > ly) continue; crossFlare(c, px2, py2, s * 0.3 * (1 - f * 0.6), i % 3 ? SV.ice : '#FFE7C2', a2, i); glow(c, px2, py2, s * 0.35, i % 2 ? SV.ice : SV.vio, 0.6 * a2); }
      for (i = 0; i < 12; i++) { var an3 = i * 0.5236 + 0.2, L3 = s * (4 + 8 * easeOut(ld / 300)) * (0.7 + 0.5 * rnd(o.seed + i)); taper(c, lx, ly - s * 0.8, lx + Math.cos(an3) * L3, ly - s * 0.8 - Math.abs(Math.sin(an3)) * L3 * 0.8, s * 0.25, 0.3, i % 2 ? '#FFFFFF' : SV.ice, 0.7 * (1 - Math.min(1, ld / 500))); }
    }
    c.restore();
  }
  // 화면 위 연출: 시네마 바·비네트·글자·폭발 섬광·흔들림
  function drawExOverlay(R, st, o) {
    var C = o.cine, c = R.ctx, d = st.t - o.t, w = R.w, h = R.h;
    var kb = d < -EXC.zin ? 0 : d < 0 ? smooth((d + EXC.zin) / EXC.zin) : d < C.landD + 200 ? 1 : 1 - smooth((d - C.landD - 200) / 500);
    if (kb <= 0) return;
    c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    var bar = h * 0.09 * kb; c.globalAlpha = 0.92; c.fillStyle = '#03030C'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    var vg = c.createRadialGradient(w / 2, h / 2, h * 0.25, w / 2, h / 2, Math.max(w, h) * 0.75); vg.addColorStop(0, 'rgba(8,10,40,0)'); vg.addColorStop(1, 'rgba(8,10,40,' + (0.55 * kb) + ')'); c.globalAlpha = 1; c.fillStyle = vg; c.fillRect(0, 0, w, h);
    // 글자: 멈춘 동안 COMET SPIKE EX
    if (d > 10 && d < C.landD + 300) { var ta = smooth((d - 10) / 40) * (d > C.landD ? 1 - smooth((d - C.landD) / 300) : 1), fs = Math.max(15, Math.min(w * 0.045, 36));
      c.globalAlpha = ta; F.font(c, fs, 900); F.spaced(c, fs * 0.18); c.textAlign = 'center'; c.textBaseline = 'middle';
      var ty = h - bar - fs * 1.3; c.fillStyle = 'rgba(10,14,40,0.6)'; c.fillText('COMET SPIKE EX', w / 2 + 2, ty + 2);
      var tg = c.createLinearGradient(0, ty - fs / 2, 0, ty + fs / 2); tg.addColorStop(0, '#FFFFFF'); tg.addColorStop(0.55, '#CFE0FF'); tg.addColorStop(1, '#8FA8FF'); c.fillStyle = tg; c.fillText('COMET SPIKE EX', w / 2, ty);
      F.spaced(c, 0); c.textBaseline = 'alphabetic'; }
    // 착지 섬광
    var ld = d - C.landD; if (ld >= 0 && ld < 600) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.45 * (1 - ld / 600); c.fillStyle = '#DCE8FF'; c.fillRect(0, 0, w, h); }
    c.restore();
    if (ld >= 0 && ld < 500) { var sh = 12 * (1 - ld / 500), fq = Math.floor(ld / 20); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 0.8; c.drawImage(R.canvas, Math.round((rnd(fq + 70) * 2 - 1) * sh * R.dpr), Math.round((rnd(fq + 71) * 2 - 1) * sh * R.dpr)); c.restore(); }
  }
  function drawSilver(R, st, o) {
    var c = R.ctx, s = R.s, t = st.t, age = t - o.t, i, P = R.replay.players[o.p], pl = st.players[o.p];
    if (o.cine) { var ec = exCam(R.replay.cosmic, t); if (ec) s = s / Math.pow(ec.z, 0.85); } // 컷신 확대 중에는 크기를 줄여 화면을 덮지 않게
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    // 타격 전: 하늘 높은 곳에 별 하나가 반짝이고, 공격수 손에 은빛이 모여요
    if (age > -600 && age < 0 && pl) {
      var pa = (age + 600) / 600, hx0 = R.X(pl.x), hy0 = R.ground - pl.jump * s - s * 2.2, sy0 = Math.max(10, R.ground - s * 9.5);
      spark4(c, hx0 + (o.team === 0 ? 1 : -1) * s * 1.6, sy0, s * (0.4 + 1.2 * pa) * (0.7 + 0.3 * Math.sin(t / 40)), '#FFFFFF', 0.9 * pa);
      glow(c, hx0, hy0, s * (0.6 + 1.2 * pa), SV.blue, 0.6 * pa); glow(c, hx0, hy0, s * 0.4 * pa, '#FFFFFF', pa);
      for (i = 0; i < 12; i++) { var an = i * 0.5236 + t / 300, rr = s * 1.8 * (1 - pa) + s * 0.2; glow(c, hx0 + Math.cos(an) * rr, hy0 + Math.sin(an) * rr * 0.8, s * 0.08, i % 2 ? SV.ice : '#FFFFFF', pa); }
    }
    var b0 = R.replay.ballAt(o.t + 2), bx = b0 && b0.vis ? R.X(b0.x) : null, by = b0 && b0.vis ? R.Y(b0.y) - s * 0.2 : null;
    // 타격: 눈부신 은빛 섬광 + 길게 뻗는 십자 렌즈 플레어 + 충격 고리
    if (age >= 0 && age < 700 && bx != null && !(o.cine && age < EXC.out1)) { // 컷신 중(확대)에는 컷신이 섬광을 그려요
      var ka = age / 700, L = R.w * 0.5 * (1 - ka * 0.6);
      glow(c, bx, by, s * 5 * (0.6 + 0.4 * easeOut(age / 120)), SV.blue, 0.75 * (1 - ka)); glow(c, bx, by, s * 2, '#FFFFFF', 1 - ka * 0.8);
      taper(c, bx, by, bx - L, by, s * 0.3, 0.5, '#FFFFFF', 0.85 * (1 - ka)); taper(c, bx, by, bx + L, by, s * 0.3, 0.5, '#FFFFFF', 0.85 * (1 - ka));
      taper(c, bx, by, bx, by - L * 0.45, s * 0.2, 0.5, SV.ice, 0.7 * (1 - ka)); taper(c, bx, by, bx, by + L * 0.3, s * 0.2, 0.5, SV.ice, 0.7 * (1 - ka));
      for (i = 0; i < 3; i++) { var rk = easeOut((age - i * 70) / 520); if (rk > 0 && rk < 1) gRing(c, bx, by, s * (0.4 + 4.5 * rk), s * (0.4 + 4.5 * rk), i === 1 ? SV.blue : '#FFFFFF', (1 - rk) * 0.85, 3 - i); }
      spark4(c, bx, by, s * 2.4 * (1 - ka), '#FFFFFF', 1 - ka);
    }
    // 비행: 하늘에서 떨어지는 혜성 — 공 뒤로 하늘 끝까지 이어지는 은빛 꼬리(먼지 꼬리 + 곧은 이온 꼬리) + 떨어져 나오는 결정
    if (age >= 0 && age < o.landT - o.t + 60 && st.ball.vis && st.ball.kind === 'spike') {
      var tp = R.trailPts(st, 16, 12), m = tp.n, hx = tp.x[0], hy = tp.y[0];
      if (m >= 2) {
        var vx = tp.x[0] - tp.x[m - 1], vy = tp.y[0] - tp.y[m - 1], vl = Math.max(1, Math.hypot(vx, vy)), ux = vx / vl, uy = vy / vl, TL = s * 12;
        taper(c, hx, hy, hx - ux * TL, hy - uy * TL, s * 1.5, s * 0.3, SV.vio, 0.28); // 하늘로 길게 이어지는 꼬리
        taper(c, hx, hy, hx - ux * TL * 0.8, hy - uy * TL * 0.8 - s * 0.6, s * 1.0, s * 0.2, SV.blue, 0.35);
        taper(c, hx, hy, tp.x[m - 1], tp.y[m - 1], s * 1.1, s * 0.1, SV.main, 0.75); taper(c, hx, hy, tp.x[m - 1], tp.y[m - 1], s * 0.38, 0.6, '#FFFFFF', 1);
        taper(c, hx, hy, hx - ux * TL * 1.2, hy - uy * TL * 1.2, 2.2, 0.4, SV.ice, 0.8); // 곧은 이온 꼬리
        var fl = Math.floor(t / 40);
        for (i = 1; i < 18; i++) { var dd = i / 18, qx = hx - ux * TL * 0.7 * dd + (rnd(fl + i * 3) - 0.5) * s * 0.9 * dd, qy = hy - uy * TL * 0.7 * dd + (rnd(fl + i * 5) - 0.5) * s * 0.9 * dd; spark4(c, qx, qy, s * 0.3 * (1 - dd), '#FFFFFF', 0.9 * (1 - dd)); glow(c, qx, qy, s * 0.12, i % 2 ? SV.ice : SV.vio, 0.8 * (1 - dd)); }
      }
      glow(c, hx, hy, s * 2.2, SV.blue, 0.65); glow(c, hx, hy, s * 0.9, '#FFFFFF', 1); spark4(c, hx, hy, s * (1.2 + 0.3 * Math.sin(t / 30)), '#FFFFFF', 1);
      // 블로킹을 무시: 네트를 지나는 순간 은빛 파문
      var nx = R.X(R.replay.court.netX);
      if (Math.abs(hx - nx) < s * 2.5) { var kn = 1 - Math.abs(hx - nx) / (s * 2.5); for (i = 0; i < 3; i++) gRing(c, nx, R.Y(R.replay.court.netHeight) - s * 0.2, s * (0.3 + i * 0.5) * (2 - kn), s * (0.9 + i * 0.6) * (2 - kn), i ? SV.blue : '#FFFFFF', kn * 0.8, 2); }
    }
    // 착지 텍스트(은빛 COMET EX)
    if (o.ground && o.landX != null) {
      var ld = t - o.landT;
      if (ld >= 0 && ld < 1400) {
        var ta = smooth(ld / 120) * (1 - smooth((ld - 1000) / 400)), tx = R.X(o.landX), ty = R.ground - s * (3.2 + 0.4 * easeOut(ld / 600));
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; F.font(c, Math.max(12, s * 0.62), 800); F.spaced(c, s * 0.12); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = 'rgba(20,24,48,0.55)'; c.fillText('COMET EX', tx + 2, ty + 2);
        var tg = c.createLinearGradient(tx, ty - s * 0.4, tx, ty + s * 0.4); tg.addColorStop(0, '#FFFFFF'); tg.addColorStop(0.5, '#C9D8FF'); tg.addColorStop(1, '#8FA8FF');
        c.fillStyle = tg; c.fillText('COMET EX', tx, ty); F.spaced(c, 0); c.textBaseline = 'alphabetic';
      }
    }
    c.restore();
  }
  // 은빛 크레이터(court.js drawBoom → BM_FN.silver). g: { c, s, age, b, sd, lx, ly, big }
  function bmSilver(g) {
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i, big = g.big;
    if (age < 0) return;
    var f = age / 1100;
    if (age < 140) { var k0 = age / 140; glow(c, lx, ly - s * 0.6, s * 6 * big * (0.6 + 0.4 * easeOut(k0)), '#FFFFFF', 1 - k0 * 0.5); glow(c, lx, ly - s * 0.4, s * 3.5 * big, SV.blue, 0.9 * (1 - k0)); }
    if (f < 1) {
      c.save(); c.translate(lx, ly); c.scale(1, 0.22); glow(c, 0, 0, s * 3 * big, SV.blue, 0.7 * (1 - f)); glow(c, 0, 0, s * 1.4 * big, '#FFFFFF', 0.6 * (1 - f)); c.restore();
      for (i = 0; i < 4; i++) { var rk = easeOut((age - i * 60) / 800); if (rk > 0 && rk < 1) gRing(c, lx, ly + 1, s * (0.5 + 8 * big * rk), s * (0.5 + 8 * big * rk) * 0.2, i % 2 ? SV.blue : '#FFFFFF', (1 - rk) * 0.95, 3.4 - i * 0.6); }
      // 하늘로 솟는 빛기둥(가늘어지며 사라져요)
      if (age < 800) { var pk = age / 800; taper(c, lx, ly, lx, ly - s * 14 * easeOut(age / 160), s * 1.6 * big * (1 - pk), s * 0.2, SV.main, 0.8 * (1 - pk)); taper(c, lx, ly, lx, ly - s * 14 * easeOut(age / 160), s * 0.5 * (1 - pk), 0.5, '#FFFFFF', 1 - pk); }
      // 튀는 은빛 결정 파편(중력)
      var tt = age / 1000;
      for (i = 0; i < 26; i++) {
        var an = -Math.PI * (0.06 + 0.88 * rnd(sd + i + 3)), sp = s * (6 + 9 * rnd(sd + i + 7)) * big, px = lx + Math.cos(an) * sp * tt, py = ly + Math.sin(an) * sp * tt + 0.5 * s * 22 * tt * tt;
        if (py > ly) continue; var vx = Math.cos(an) * sp, vy = Math.sin(an) * sp + s * 22 * tt;
        taper(c, px, py, px - vx * 0.035, py - vy * 0.035, s * 0.12, 0.4, i % 3 ? SV.ice : '#FFFFFF', 1 - f);
        if (i % 3 === 0) spark4(c, px, py, s * 0.3 * (1 - f), '#FFFFFF', 1 - f);
      }
      // 천천히 내려오는 은빛 가루
      for (i = 0; i < 20; i++) { var qx = lx + (rnd(sd + i + 50) - 0.5) * s * 6 * big, qy = ly - s * (5 * rnd(sd + i + 60)) * big + s * 2 * tt, tw = 0.5 + 0.5 * Math.sin(age / 50 + i * 2); if (qy < ly) glow(c, qx, qy, s * 0.1, i % 2 ? SV.ice : '#FFFFFF', (1 - f) * tw); }
    }
  }

  /* ================= ③ 그래비티 토스·이벤트 호라이즌 ================= */
  // 세터 둘레: 중력 렌즈(휘어진 빛 고리 여러 겹) + 타원 궤도를 도는 작은 별들. g: court.js drawInfield
  function fxGravity(g) {
    var c = g.c, s = g.s, t = g.t, a = g.a, pal = g.pal, x = g.x, cy = g.cy, gy = g.gy, i;
    if (a > 0.01) {
      glow(c, x, cy - s * 0.3, s * 1.8, pal.main, 0.22 * a);
      for (i = 0; i < 4; i++) { var r = s * (0.9 + i * 0.32) * (1 + 0.05 * Math.sin(t / 300 + i)); c.save(); c.translate(x, cy - s * 0.2); c.rotate(t / (1600 + i * 400) * (i % 2 ? -1 : 1)); gRing(c, 0, 0, r, r * (0.35 + 0.1 * i), i % 2 ? pal.acc : pal.main, (0.5 - i * 0.08) * a, 1.4); c.restore(); }
      for (i = 0; i < 7; i++) { var an = t / (500 + i * 90) + i * 0.9, rx = s * (1.0 + 0.2 * (i % 3)), px = x + Math.cos(an) * rx, py = cy - s * 0.2 + Math.sin(an) * rx * 0.4; glow(c, px, py, s * 0.1, i % 2 ? pal.hi : pal.acc, 0.85 * a); if (i % 3 === 0) spark4(c, px, py, s * 0.2, '#FFFFFF', 0.8 * a); }
      gRing(c, x, gy, s * 1.1, s * 0.2, pal.main, 0.5 * a, 1.6);
    }
    if (g.age < 900) { var k = g.age / 900; for (i = 0; i < 3; i++) { var rk = 1 - easeOut((g.age - i * 90) / 700); if (rk > 0 && rk < 1) gRing(c, x, cy, s * (0.3 + 3.4 * rk), s * (0.3 + 3.4 * rk) * 0.5, i ? pal.acc : pal.hi, (1 - k) * 0.8, 2); } glow(c, x, cy, s * 2.5 * (1 - k), pal.main, 0.6 * (1 - k)); }
  }
  // 그래비티 토스를 받은 스파이크: 보라 줄기 + 공 둘레에서 휘는 빛, 네트에서는 공간이 휘어 블로킹을 지나가요
  function impGravity(g) {
    var c = g.c, s = g.s, age = g.age, pal = g.pal, f = g.f, st = g.st, R = g.R, i;
    if (age < 380) { var k = age / 380; glow(c, g.bx, g.by, s * 2.2 * (0.5 + 0.5 * easeOut(age / 140)), pal.main, 0.7 * (1 - k)); for (i = 0; i < 2; i++) gRing(c, g.bx, g.by, s * (0.3 + 1.6 * easeOut(k)) * (1 + i * 0.3), s * (0.3 + 1.6 * easeOut(k)) * 0.5, i ? pal.acc : pal.hi, (1 - k) * 0.8, 2); }
    var flight = f.landT != null ? f.landT - f.t + 100 : 700;
    if (age < flight && st.ball.vis && st.ball.kind === 'spike') {
      var tp = R.trailPts(st, 12, 14), n = tp.n;
      if (n >= 2) { taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.9, s * 0.06, pal.main, 0.5); taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.3, 0.5, pal.hi, 0.9); }
      if (n >= 1) { c.save(); c.translate(tp.x[0], tp.y[0]); c.rotate(g.t / 120); gRing(c, 0, 0, s * 0.7, s * 0.28, pal.acc, 0.8, 1.6); c.rotate(1.2); gRing(c, 0, 0, s * 0.6, s * 0.22, pal.hi, 0.7, 1.2); c.restore(); glow(c, tp.x[0], tp.y[0], s * 0.8, pal.main, 0.7); }
      var nx = R.X(R.replay.court.netX), ny = R.Y(R.replay.court.netHeight);
      if (n >= 1 && Math.abs(tp.x[0] - nx) < s * 2.2) { var kn = 1 - Math.abs(tp.x[0] - nx) / (s * 2.2); for (i = 0; i < 3; i++) gRing(c, nx, ny - s * 0.4, s * (0.4 + 0.4 * i) * (1.6 - kn * 0.6), s * (1.0 + 0.5 * i) * (1.6 - kn * 0.6), i % 2 ? pal.acc : pal.main, kn * 0.75, 1.6); }
    }
  }
  // 리베로 둘레: 강착원반(기울어진 주황·보라 고리가 돌아요) + 안쪽으로 빨려 드는 빛 알갱이
  function fxHorizon(g) {
    var c = g.c, s = g.s, t = g.t, a = g.a, pal = g.pal, x = g.x, cy = g.cy, gy = g.gy, i;
    if (a > 0.01) {
      c.save(); c.globalCompositeOperation = 'source-over'; var dg = c.createRadialGradient(x, cy, 0, x, cy, s * 1.3); dg.addColorStop(0, 'rgba(4,0,12,' + (0.45 * a) + ')'); dg.addColorStop(0.6, 'rgba(10,4,30,' + (0.25 * a) + ')'); dg.addColorStop(1, 'rgba(10,4,30,0)'); c.fillStyle = dg; c.beginPath(); c.arc(x, cy, s * 1.3, 0, 6.283); c.fill(); c.restore();
      c.save(); c.translate(x, cy - s * 0.1); c.rotate(-0.25);
      for (i = 0; i < 3; i++) { var rr = s * (1.15 + i * 0.18); c.lineWidth = 2.6 - i * 0.6; c.globalAlpha = (0.65 - i * 0.15) * a; c.strokeStyle = i === 1 ? pal.main : pal.acc; c.setLineDash([s * 0.5, s * 0.18]); c.lineDashOffset = -t / (12 + i * 6); c.beginPath(); c.ellipse(0, 0, rr, rr * 0.3, 0, 0, 6.283); c.stroke(); }
      c.setLineDash([]); c.restore();
      glow(c, x, cy - s * 0.1, s * 1.6, pal.main, 0.2 * a);
      for (i = 0; i < 12; i++) { var ph = (t / (900 + 120 * (i % 4)) + rnd(i)) % 1, an = rnd(i + 3) * 6.283 + ph * 3, rr2 = s * 2.2 * (1 - ph); glow(c, x + Math.cos(an) * rr2, cy + Math.sin(an) * rr2 * 0.5, s * 0.08, i % 2 ? pal.acc : pal.hi, a * ph); }
      gRing(c, x, gy, s * 1.2, s * 0.22, pal.acc, 0.45 * a, 1.4);
    }
    if (g.age < 800) { var k = g.age / 800, rr3 = s * 3.4 * (1 - easeOut(k)); gRing(c, x, cy, rr3, rr3 * 0.35, pal.hi, 0.9 * (1 - k), 2.4); glow(c, x, cy, s * 2.4 * (1 - k), pal.main, 0.7 * (1 - k)); }
  }
  // 이벤트 호라이즌 리시브: 받는 순간 공간이 안쪽으로 접혀 들어가요(수축 고리 + 어두운 섬광 + 주황 호)
  function impHorizon(g) {
    var c = g.c, s = g.s, age = g.age, pal = g.pal, i, bx = g.bx, by = g.by;
    if (age < 0 || age > 900) return;
    var k = age / 900;
    for (i = 0; i < 4; i++) { var rk = 1 - easeOut(clamp((age - i * 60) / 500, 0, 1)); if (rk > 0.01) gRing(c, bx, by, s * 2.8 * rk, s * 2.8 * rk * 0.6, i % 2 ? pal.acc : pal.hi, (1 - k) * 0.85, 2.2); }
    glow(c, bx, by, s * 1.8 * (1 - k), pal.main, 0.7 * (1 - k)); spark4(c, bx, by, s * 1.3 * (1 - k), '#FFFFFF', 1 - k);
    c.save(); c.translate(bx, by); c.rotate(age / 160); c.strokeStyle = pal.acc; c.lineWidth = 2.4; c.globalAlpha = 0.8 * (1 - k); c.beginPath(); c.arc(0, 0, s * (0.6 + 0.5 * k), 0, 2.2); c.stroke(); c.beginPath(); c.arc(0, 0, s * (0.6 + 0.5 * k), 3.14, 5.3); c.stroke(); c.restore();
  }

  /* ================= ④ 우주 기믹 ================= */
  function drawEnv(R, st, v, layer) {
    var c = R.ctx, s = R.s, t = st.t, age = t - v.t0, rem = v.t1 - t, a = smooth(age / 700) * (rem < 0 ? 1 - smooth(-rem / 900) : 1), i;
    if (a <= 0.01) return;
    var hx = halfX(R, v.team), x0 = R.X(hx[0]), x1 = R.X(hx[1]), W = x1 - x0, cx = (x0 + x1) / 2, gy = R.ground, top = -R.h * 0.1;
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    if (v.kind === 'solar_wind') {
      // 바람을 일으키는 쪽 끝에 태양, 반대쪽으로 흘러가는 플라스마 줄기
      var side = R.replay.cosmic.side[v.team], sunX = side < 0 ? R.X(R.vx0) - s * 0.5 : R.X(R.vx0 + R.w / s) + s * 0.5, sunY = gy - s * 5.5, dir = -side;
      if (layer === 'back') {
        glow(c, sunX, sunY, s * 7, '#FF7A1A', 0.35 * a); glow(c, sunX, sunY, s * 3.4, '#FFD36B', 0.6 * a); glow(c, sunX, sunY, s * 1.4, '#FFFFFF', 0.8 * a);
        for (i = 0; i < 10; i++) { var an = t / 4000 + i * 0.628; taper(c, sunX + Math.cos(an) * s * 1.2, sunY + Math.sin(an) * s * 1.2, sunX + Math.cos(an) * s * (3 + 1.2 * Math.sin(t / 300 + i)), sunY + Math.sin(an) * s * (3 + 1.2 * Math.sin(t / 300 + i)), s * 0.4, 0.5, '#FFB347', 0.35 * a); }
        // 맞바람을 맞는 코트는 붉게 달아올라요
        var oh = halfX(R, 1 - v.team), ox0 = R.X(oh[0]), ox1 = R.X(oh[1]), hg = c.createLinearGradient(0, gy, 0, gy - s * 5);
        hg.addColorStop(0, colorA('#FF5A2A', 0.2 * a)); hg.addColorStop(1, colorA('#FF5A2A', 0)); c.globalAlpha = 1; c.fillStyle = hg; c.fillRect(ox0, gy - s * 5, ox1 - ox0, s * 5);
      } else {
        var span = R.w + s * 6;
        for (i = 0; i < 46; i++) {
          var sp = 0.35 + 0.5 * rnd(i + 3), ph = ((t * sp / 1000) * s * 5 + rnd(i) * span) % span, px = sunX + dir * ph, py = gy - s * (0.4 + 6.2 * rnd(i + 11)) + Math.sin(t / 400 + i) * s * 0.3, L = s * (0.8 + 1.6 * rnd(i + 5));
          taper(c, px, py, px - dir * L, py, s * 0.07, 0.3, i % 3 ? '#FFB347' : '#FFF0C2', 0.55 * a * (0.5 + 0.5 * Math.sin(t / 200 + i)));
        }
      }
    } else if (v.kind === 'black_hole') {
      var bx = cx, by = gy - s * 3.6 + Math.sin(t / 1400) * s * 0.15, br = s * (0.8 + 0.06 * Math.sin(t / 500)) * (0.4 + 0.6 * smooth(age / 1200));
      if (layer === 'back') {
        // 빨려 드는 별(나선)
        for (i = 0; i < 40; i++) { var ph2 = (t / (2200 + 600 * rnd(i)) + rnd(i + 7)) % 1, an2 = rnd(i + 3) * 6.283 + ph2 * 5.5, rr = br * (1.2 + 6 * (1 - ph2) * (1 - ph2)); glow(c, bx + Math.cos(an2) * rr, by + Math.sin(an2) * rr * 0.55, s * 0.08 * (0.5 + ph2), i % 3 ? '#C9B6FF' : '#FFB46B', a * Math.min(1, ph2 * 2) * 0.9); }
        // 강착원반 뒤쪽 절반
        c.save(); c.translate(bx, by); c.rotate(-0.18);
        for (i = 0; i < 4; i++) { var rd = br * (1.6 + i * 0.35); c.globalAlpha = (0.6 - i * 0.12) * a; c.strokeStyle = i % 2 ? '#FF9A3D' : '#FFD9A8'; c.lineWidth = s * (0.16 - i * 0.025); c.setLineDash([s * 0.4, s * 0.12]); c.lineDashOffset = -t / (8 + i * 4); c.beginPath(); c.ellipse(0, 0, rd, rd * 0.26, 0, Math.PI, 2 * Math.PI); c.stroke(); }
        c.setLineDash([]); c.restore();
        glow(c, bx, by, br * 4, '#7A4DFF', 0.3 * a);
        // 검은 구멍(사건의 지평선) + 광자 고리
        c.globalCompositeOperation = 'source-over';
        var hg2 = c.createRadialGradient(bx, by, br * 0.2, bx, by, br * 1.15); hg2.addColorStop(0, 'rgba(0,0,0,' + a + ')'); hg2.addColorStop(0.82, 'rgba(0,0,0,' + a + ')'); hg2.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = hg2; c.beginPath(); c.arc(bx, by, br * 1.15, 0, 6.283); c.fill();
        c.globalCompositeOperation = 'lighter';
        gRing(c, bx, by, br * 1.02, br * 1.02, '#FFE6C2', 0.85 * a, 2); gRing(c, bx, by, br * 1.12, br * 1.12, '#FF9A3D', 0.5 * a, 3);
        // 그 코트가 살짝 어두워지고 보랏빛으로 물들어요
        c.globalCompositeOperation = 'source-over'; var dk = c.createRadialGradient(bx, by, br, bx, by, W * 0.8); dk.addColorStop(0, 'rgba(12,4,30,' + 0.35 * a + ')'); dk.addColorStop(1, 'rgba(12,4,30,0)'); c.fillStyle = dk; c.fillRect(x0, top, W, gy - top);
      } else {
        // 강착원반 앞쪽 절반(공·선수 위로 지나가요)
        c.save(); c.translate(bx, by); c.rotate(-0.18);
        for (i = 0; i < 4; i++) { var rf = br * (1.6 + i * 0.35); c.globalAlpha = (0.75 - i * 0.14) * a; c.strokeStyle = i % 2 ? '#FF9A3D' : '#FFE6C2'; c.lineWidth = s * (0.18 - i * 0.03); c.setLineDash([s * 0.4, s * 0.12]); c.lineDashOffset = -t / (8 + i * 4); c.beginPath(); c.ellipse(0, 0, rf, rf * 0.26, 0, 0, Math.PI); c.stroke(); }
        c.setLineDash([]); c.restore();
        // 그 코트 위를 날아가는 공은 블랙홀 쪽으로 빛이 휘어 보여요
        var b = st.ball; if (b.vis && b.x >= hx[0] && b.x <= hx[1]) { var qx = R.X(b.x), qy = R.Y(b.y) - s * 0.2, dd = Math.hypot(qx - bx, qy - by); if (dd < s * 6) { var kk = 1 - dd / (s * 6); taper(c, qx, qy, qx + (bx - qx) * 0.35, qy + (by - qy) * 0.35, s * 0.3 * kk, 0.5, '#C9B6FF', 0.7 * kk * a); } }
      }
    } else if (v.kind === 'meteor_shower') {
      if (layer === 'front') {
        var per = 260;
        for (i = 0; i < 9; i++) {
          var tm = t + i * per * 0.37, n = Math.floor(tm / per), q = (tm % per) / per * 0.55 + ((n * 7 + i) % 3) * 0.15; if (q > 1) continue;
          var sx = R.X(R.vx0) + R.w * rnd(n * 13 + i * 7), sy = -s * 1, dx = s * (2 + 3 * rnd(n + i)) * (rnd(n * 3 + i) < 0.5 ? -1 : 1), dy = (gy + s) * (0.9 + 0.2 * rnd(n + 5));
          var hx2 = sx + dx * q, hy2 = sy + dy * q;
          if (hy2 < gy) { taper(c, hx2, hy2, hx2 - dx * 0.22, hy2 - dy * 0.22, s * 0.32, 0.5, '#FF8A3D', 0.7 * a); taper(c, hx2, hy2, hx2 - dx * 0.14, hy2 - dy * 0.14, s * 0.12, 0.3, '#FFF0C2', 0.9 * a); glow(c, hx2, hy2, s * 0.5, '#FFB347', 0.8 * a); }
          else { var kl = clamp((hy2 - gy) / (s * 3), 0, 1); glow(c, sx + dx * (gy - sy) / dy, gy - s * 0.2, s * 1.2 * (1 - kl), '#FF8A3D', 0.6 * a * (1 - kl)); }
        }
      } else {
        var mg = c.createLinearGradient(0, top, 0, gy); mg.addColorStop(0, colorA('#FF6A2A', 0.16 * a)); mg.addColorStop(1, colorA('#FF6A2A', 0)); c.globalAlpha = 1; c.fillStyle = mg; c.fillRect(R.X(R.vx0), top, R.w, gy - top);
      }
    } else if (v.kind === 'gamma_burst') {
      var hitT = null; for (i = 0; i < R.replay.cosmic.hits.length; i++) if (Math.abs(R.replay.cosmic.hits[i].t - v.t0) < 2000) { hitT = R.replay.cosmic.hits[i].t; break; }
      var dh = hitT != null ? t - hitT : age;
      if (layer === 'back') {
        if (dh < 0) { // 충전: 하늘에 녹색 빛이 모여요
          var kc = 1 - (-dh) / 800;
          glow(c, cx, gy - s * 8, s * (1 + 4 * kc), '#7CFF9E', 0.6 * kc); glow(c, cx, gy - s * 8, s * 1.2 * kc, '#FFFFFF', kc);
          for (i = 0; i < 16; i++) { var an3 = i * 0.3927, rr3 = s * 6 * (1 - kc) + s * 0.5; taper(c, cx + Math.cos(an3) * rr3, gy - s * 8 + Math.sin(an3) * rr3 * 0.6, cx, gy - s * 8, 2, 0.5, '#B8FFC8', 0.6 * kc); }
        } else {
          // 남은 방사능: 초록빛 일렁임 + 떠오르는 입자
          var lg = c.createLinearGradient(0, gy, 0, gy - s * 6); lg.addColorStop(0, colorA('#3DFF7A', 0.22 * a)); lg.addColorStop(1, colorA('#3DFF7A', 0)); c.globalAlpha = 1; c.fillStyle = lg; c.fillRect(x0, gy - s * 6, W, s * 6);
          for (i = 0; i < 24; i++) { var ph4 = (t / (1600 + 400 * rnd(i)) + rnd(i + 4)) % 1; glow(c, x0 + W * rnd(i + 8) + Math.sin(t / 300 + i) * s * 0.2, gy - s * 5 * ph4, s * 0.09, i % 2 ? '#7CFF9E' : '#E6FFE9', a * (1 - ph4) * 0.8); }
        }
      } else if (dh >= 0 && dh < 900) { // 내리꽂히는 감마선 기둥
        var kh = dh / 900, bw = W * 0.5 * (1 - kh * 0.6);
        var bg = c.createLinearGradient(cx - bw, 0, cx + bw, 0); bg.addColorStop(0, colorA('#7CFF9E', 0)); bg.addColorStop(0.35, colorA('#7CFF9E', 0.5 * (1 - kh))); bg.addColorStop(0.5, colorA('#FFFFFF', 0.9 * (1 - kh))); bg.addColorStop(0.65, colorA('#7CFF9E', 0.5 * (1 - kh))); bg.addColorStop(1, colorA('#7CFF9E', 0));
        c.globalAlpha = 1; c.fillStyle = bg; c.fillRect(cx - bw, top, bw * 2, gy - top);
        for (i = 0; i < 3; i++) { var rk = easeOut((dh - i * 80) / 700); if (rk > 0 && rk < 1) gRing(c, cx, gy, W * 0.7 * rk, W * 0.7 * rk * 0.16, i % 2 ? '#7CFF9E' : '#FFFFFF', (1 - rk) * 0.9, 3); }
        Object.keys(st.players).forEach(function (id) { var p = st.players[id]; if (p.team !== v.team) return; var px = R.X(p.x), py = R.ground - p.jump * s - s * 1.0; glow(c, px, py, s * 1.4 * (1 - kh), '#7CFF9E', 0.8 * (1 - kh)); });
      }
    }
    c.restore();
  }

  /* ================= 빅뱅 ================= */
  function bangState(R, t) {
    var cz = R.replay.cosmic, B = cz && cz.bang; if (!B) return null;
    var u = t - B.t; if (u < BANG_HIDE || u > BANG_MS + 600) return null;
    return { B: B, u: u };
  }
  function drawBang(R, st, bs) {
    var c = R.ctx, s = R.s, B = bs.B, u = bs.u, P = LV_COL[3], i, t = st.t;
    var ru = ease2((u - BANG_HIDE) / 1300), x = B.x0 + (B.x1 - B.x0) * ru, y = B.y0 + (B.y1 - B.y0) * ru;
    var trem = smooth((u - 1500) / 1400), jit = s * 0.12 * trem * (u < BANG_BOOM ? 1 : 0), fq = Math.floor(u / 24);
    var bx = R.X(x) + (rnd(fq) - 0.5) * 2 * jit, by = R.Y(y) - s * 0.2 + (rnd(fq + 9) - 0.5) * 2 * jit;
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    if (u < BANG_BOOM) {
      var pw = smooth((u - BANG_HIDE) / 2600);
      // 빨려 드는 별빛(공 쪽으로 모여요)
      for (i = 0; i < 48; i++) { var ph = ((u / (900 + 500 * rnd(i))) + rnd(i + 3)) % 1, an = rnd(i + 11) * 6.283, rr = s * (1 + 9 * (1 - ph)) * (1 - 0.4 * trem); var px = bx + Math.cos(an) * rr, py = by + Math.sin(an) * rr * 0.7; taper(c, px, py, px + (bx - px) * 0.12, py + (by - py) * 0.12, s * 0.08, 0.4, i % 3 ? P.c : P.a, pw * ph * 0.9); }
      // 렌즈 고리(수축) + 맥동하는 빛
      for (i = 0; i < 3; i++) { var rk = 1 - ((u / 600 + i / 3) % 1); gRing(c, bx, by, s * (0.4 + 3.6 * rk), s * (0.4 + 3.6 * rk), i % 2 ? P.d : P.c, pw * (1 - rk) * 0.8, 1.6); }
      // (12/14 Song) 강착 원반: 기울어진 빛 고리가 점점 빠르게 돌며 공을 감싸요(금·분홍·검붉은·보라)
      var dc = ['#FFD36B', '#FF6BB5', BH.crim, BH.vio, '#7FE8FF'];
      c.save(); c.translate(bx, by); c.rotate(-0.28);
      for (i = 0; i < 5; i++) { var drr = s * (0.9 + 0.55 * i) * (1.15 - 0.3 * trem), spn = u / (420 - 60 * i - 150 * trem);
        c.globalAlpha = pw * (0.75 - i * 0.1); c.strokeStyle = dc[i]; c.lineWidth = s * (0.16 - i * 0.02) * (1 + trem); c.beginPath(); c.ellipse(0, 0, drr, drr * 0.28, 0, spn % 6.283, spn % 6.283 + 4.2); c.stroke(); }
      for (i = 0; i < 40; i++) { var ua = u / (300 + 200 * rnd(i + 500)) + rnd(i + 501) * 6.283, ur = s * (0.8 + 2.6 * rnd(i + 502)) * (1.1 - 0.3 * trem); glow(c, Math.cos(ua) * ur, Math.sin(ua) * ur * 0.28, s * 0.07, dc[i % 5], pw * 0.9); }
      c.restore();
      // 위아래로 뿜어져 나오는 가는 제트
      if (pw > 0.3) { var jk = (pw - 0.3) / 0.7 * (0.7 + 0.3 * Math.sin(u / 50)); taper(c, bx, by, bx + s * 1.2, by - s * 7 * jk, s * 0.3 * jk, 0.3, '#B8F3FF', 0.7 * jk); taper(c, bx, by, bx - s * 1.2, by + s * 7 * jk, s * 0.3 * jk, 0.3, '#B8F3FF', 0.7 * jk); }
      var pulse = 0.6 + 0.4 * Math.sin(u / (120 - 70 * trem));
      glow(c, bx, by, s * (1.4 + 2.6 * pw) * (0.85 + 0.25 * pulse), P.d, 0.55 * pw); glow(c, bx, by, s * (0.8 + 1.2 * pw), P.a, 0.7 * pw * pulse); glow(c, bx, by, s * 0.6, '#FFFFFF', 0.6 + 0.4 * pw);
      // 떨림이 커지면 빛 균열(번개처럼 갈라지는 빛줄)
      if (trem > 0.05) { c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; for (i = 0; i < 8; i++) { if (rnd(fq * 3 + i) > trem) continue; var a2 = rnd(fq + i * 7) * 6.283, L = s * (1 + 3 * trem * rnd(fq + i)); c.globalAlpha = 0.8 * trem; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + Math.cos(a2) * L * 0.5 + (rnd(fq + i) - 0.5) * s * 0.4, by + Math.sin(a2) * L * 0.5); c.lineTo(bx + Math.cos(a2) * L, by + Math.sin(a2) * L); c.stroke(); } }
      // 공
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
      var br = s * 0.24 * (1 + 0.15 * trem * pulse); c.fillStyle = '#FFF6E0'; c.beginPath(); c.arc(bx, by, br, 0, 6.283); c.fill();
      c.globalCompositeOperation = 'lighter'; glow(c, bx, by, br * 2.4, '#FFFFFF', 0.5 + 0.5 * trem);
      if (u > BANG_BOOM - 220) { var kf = (u - (BANG_BOOM - 220)) / 220; glow(c, bx, by, s * 2 * kf, '#FFFFFF', kf); }
    } else {
      // 폭발: 새하얀 핵 → 퍼지는 충격 구 → 무지갯빛 성운 → 사방으로 날아가는 별 → 새로 생긴 별밭
      var d = u - BANG_BOOM, k = clamp(d / (BANG_MS - BANG_BOOM + 600), 0, 1), fade = 1 - smooth((d - 1100) / 500);
      var maxR = Math.max(R.w, R.h) * 1.1;
      glow(c, bx, by, s * 6 * (0.6 + 0.4 * easeOut(d / 200)) * (1 - k * 0.5), '#FFFFFF', (1 - smooth(d / 500)));
      var neb = [P.a, P.b, P.c, P.d, '#FFFFFF'];
      for (i = 0; i < 10; i++) { var an = i * 0.628 + 0.3, rr = maxR * 0.35 * easeOut(d / 1200) * (0.5 + 0.6 * rnd(i + 70)); glow(c, bx + Math.cos(an) * rr, by + Math.sin(an) * rr * 0.7, s * (3 + 4 * easeOut(d / 900)), neb[i % neb.length], 0.4 * fade); }
      for (i = 0; i < 4; i++) { var rk2 = easeOut((d - i * 90) / 1200); if (rk2 > 0 && rk2 < 1) { c.lineWidth = (8 - i * 1.5) * (1 - rk2) + 1; gRing(c, bx, by, maxR * rk2, maxR * rk2 * (i % 2 ? 0.55 : 1), i === 0 ? '#FFFFFF' : neb[i], (1 - rk2) * 0.95, c.lineWidth); } }
      // (12/14 Song) 초신성 껍질: 두꺼운 무지갯빛 구가 화면 끝까지 퍼져요(색이 조금씩 어긋나 보여요)
      var sk = easeOut(d / 1500);
      if (sk < 1) { var shells = ['#FF3D7A', '#FFD36B', '#7FE8FF', '#9B6BFF'];
        for (i = 0; i < 4; i++) { var sr = maxR * 1.2 * sk * (1 - i * 0.035); if (sr < 2) continue; var sg = c.createRadialGradient(bx, by, sr * 0.82, bx, by, sr); sg.addColorStop(0, colorA(shells[i], 0)); sg.addColorStop(0.75, colorA(shells[i], 0.32 * (1 - sk))); sg.addColorStop(1, colorA(shells[i], 0));
          c.globalAlpha = 1; c.fillStyle = sg; c.beginPath(); c.arc(bx, by, sr, 0, 6.283); c.fill(); } }
      // 가로로 길게 뻗는 아나모픽 렌즈 플레어
      if (d < 1400) { var lf = 1 - smooth(d / 1400); taper(c, bx, by, bx - R.w * 1.2, by, s * 0.5 * lf, 0.5, '#9FD8FF', 0.8 * lf); taper(c, bx, by, bx + R.w * 1.2, by, s * 0.5 * lf, 0.5, '#9FD8FF', 0.8 * lf); taper(c, bx, by, bx - R.w * 0.8, by, s * 0.14, 0.3, '#FFFFFF', lf); taper(c, bx, by, bx + R.w * 0.8, by, s * 0.14, 0.3, '#FFFFFF', lf);
        for (i = 0; i < 5; i++) { var gx2 = bx + (R.w / 2 - bx) * (0.4 + i * 0.35), gy2 = by + (R.h / 2 - by) * (0.4 + i * 0.35); gRing(c, gx2, gy2, s * (0.4 + 0.5 * i), s * (0.4 + 0.5 * i), ['#FFD36B', '#7FE8FF', '#FF6BB5', '#B98CFF', '#FFFFFF'][i], 0.45 * lf, 1.5); } }
      // 위아래로 뿜어지는 거대한 쌍극 제트
      if (d < 1800) { var jf = easeOut(d / 260) * (1 - smooth((d - 900) / 900)); for (i = 0; i < 2; i++) { var sg2 = i ? 1 : -1; taper(c, bx, by, bx + sg2 * s * 3, by + sg2 * maxR, s * 2.2 * jf, s * 0.3, '#7FE8FF', 0.55 * jf); taper(c, bx, by, bx + sg2 * s * 3, by + sg2 * maxR, s * 0.7 * jf, 0.5, '#FFFFFF', 0.9 * jf); } }
      // 플라즈마 번개: 사방으로 갈라지는 빛줄기(주기적으로 다시 갈라져요)
      if (d < 1600) { var pf = 1 - d / 1600, fq3 = Math.floor(d / 70); c.lineCap = 'round';
        for (i = 0; i < 12; i++) { var a6 = rnd(i * 5 + 900) * 6.283 + d / 3000, L6 = maxR * (0.25 + 0.45 * rnd(i + fq3 * 13)) * easeOut(d / 300), px6 = bx, py6 = by;
          c.globalAlpha = 0.85 * pf; c.strokeStyle = i % 3 === 0 ? BH.vio : i % 3 === 1 ? '#B8F3FF' : '#FFFFFF'; c.lineWidth = 2.2 * pf + 0.5; c.beginPath(); c.moveTo(px6, py6);
          for (var sgm = 1; sgm <= 7; sgm++) { var q6 = sgm / 7, j6 = (rnd(i * 31 + sgm + fq3 * 7) - 0.5) * s * 1.6 * (1 - q6 * 0.3); c.lineTo(bx + Math.cos(a6) * L6 * q6 - Math.sin(a6) * j6, by + Math.sin(a6) * L6 * q6 * 0.8 + Math.cos(a6) * j6); }
          c.stroke(); } }
      // 연쇄 폭발: 주변 곳곳에서 작은 초신성이 시간차로 터져요
      for (i = 0; i < 7; i++) { var dd7 = d - (150 + i * 140); if (dd7 < 0 || dd7 > 900) continue; var a7 = rnd(i + 700) * 6.283, r7 = maxR * (0.18 + 0.3 * rnd(i + 701)), x7 = bx + Math.cos(a7) * r7, y7 = by + Math.sin(a7) * r7 * 0.6, f7 = dd7 / 900;
        glow(c, x7, y7, s * (1.2 + 3 * easeOut(f7)), neb[i % 4], 0.8 * (1 - f7)); glow(c, x7, y7, s * 0.7, '#FFFFFF', 1 - smooth(f7 * 2)); gRing(c, x7, y7, s * (0.3 + 3.5 * easeOut(f7)), s * (0.3 + 3.5 * easeOut(f7)), neb[(i + 1) % 4], (1 - f7) * 0.9, 2);
        spark4(c, x7, y7, s * 1.6 * (1 - f7), '#FFFFFF', 1 - f7); }
      // 회전하는 빛살
      if (d < 1300) { var ra = (1 - d / 1300); for (i = 0; i < 16; i++) { var a3 = d / 2000 + i * 0.3927; taper(c, bx, by, bx + Math.cos(a3) * maxR * 0.8, by + Math.sin(a3) * maxR * 0.8, s * (0.5 + 0.4 * (i % 2)), 2, i % 2 ? P.c : '#FFFFFF', 0.4 * ra); } }
      // 별 파편
      var tt = d / 1000;
      for (i = 0; i < 160; i++) {
        var a4 = rnd(i + 200) * 6.283, sp = s * (6 + 22 * rnd(i + 300)), drag = (1 - Math.exp(-tt * 1.6)) / 1.6, px2 = bx + Math.cos(a4) * sp * drag, py2 = by + Math.sin(a4) * sp * drag * 0.8;
        var tw = 0.5 + 0.5 * Math.sin(t / 70 + i * 1.3), al = fade * (0.5 + 0.5 * tw);
        glow(c, px2, py2, s * 0.14, i % 7 === 0 ? BH.crim : neb[i % 4], al); if (i % 3 === 0) spark4(c, px2, py2, s * 0.32 * tw, '#FFFFFF', al);
        if (d < 600) taper(c, px2, py2, px2 - Math.cos(a4) * s * 1.2 * (1 - d / 600), py2 - Math.sin(a4) * s * (1 - d / 600), s * 0.08, 0.3, '#FFFFFF', 0.7 * (1 - d / 600));
      }
      // 가운데에 남는 아기 은하
      if (d > 500) { var gA = smooth((d - 500) / 500) * fade; for (i = 0; i < 120; i++) { var uu = i / 120, a5 = d / 700 + (i % 2) * Math.PI + uu * 5, r5 = s * 4.2 * uu; glow(c, bx + Math.cos(a5) * r5, by + Math.sin(a5) * r5 * 0.45, s * 0.1 * (1.2 - uu), uu < 0.3 ? '#FFF2D6' : neb[i % 4], gA * (1 - uu * 0.6)); } glow(c, bx, by, s * 1.2, '#FFF2D6', gA * 0.8); }
    }
    c.restore();
  }
  function drawBangOverlay(R, st, bs) {
    var c = R.ctx, w = R.w, h = R.h, u = bs.u, i;
    c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    // 떨리는 동안 화면이 어두워지고 흔들려요
    var trem = smooth((u - 1400) / 1500) * (u < BANG_BOOM ? 1 : 0), dark = smooth((u - 600) / 1500) * (1 - smooth((u - BANG_BOOM - 1400) / 600));
    if (trem > 0.02) { var fq = Math.floor(u / 26), sh = 7 * trem; c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(R.canvas, Math.round((rnd(fq) * 2 - 1) * sh * R.dpr), Math.round((rnd(fq + 3) * 2 - 1) * sh * R.dpr)); c.restore(); }
    if (dark > 0.01) { var vg = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75); vg.addColorStop(0, 'rgba(4,2,16,0)'); vg.addColorStop(1, 'rgba(4,2,16,' + (0.75 * dark) + ')'); c.fillStyle = vg; c.fillRect(0, 0, w, h); }
    var d = u - BANG_BOOM;
    if (d >= 0) {
      if (d < 700) { c.fillStyle = 'rgba(255,255,255,' + (0.95 * (1 - smooth(d / 700))) + ')'; c.fillRect(0, 0, w, h); }
      if (d > 300 && d < 1800) { var tk = Math.sin((d - 300) / 1500 * Math.PI); c.globalCompositeOperation = 'lighter'; var cg = c.createLinearGradient(0, 0, w, h); cg.addColorStop(0, 'rgba(155,107,255,' + 0.22 * tk + ')'); cg.addColorStop(0.5, 'rgba(255,107,181,' + 0.12 * tk + ')'); cg.addColorStop(1, 'rgba(127,232,255,' + 0.2 * tk + ')'); c.fillStyle = cg; c.fillRect(0, 0, w, h);
        for (i = 0; i < 60; i++) { var sx9 = rnd(i + 950) * w, sy9 = ((rnd(i + 951) * h) + d * (0.05 + 0.1 * rnd(i + 952))) % h, tw9 = 0.5 + 0.5 * Math.sin(d / 60 + i); c.globalAlpha = tk * tw9; c.fillStyle = '#FFFFFF'; c.fillRect(sx9, sy9, 2, 2); } c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; } // (12/14) 폭발 뒤 화면에 번지는 우주빛과 쏟아지는 별
      if (d < 520) { var sh2 = 16 * (1 - d / 520), fq2 = Math.floor(d / 22); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 0.85; c.drawImage(R.canvas, Math.round((rnd(fq2 + 40) * 2 - 1) * sh2 * R.dpr), Math.round((rnd(fq2 + 41) * 2 - 1) * sh2 * R.dpr)); c.restore(); }
      // BIG BANG 글자: 무지갯빛 테두리 + 퍼지는 자간
      var ta = smooth((d - 200) / 300) * (1 - smooth((d - 1500) / 450));
      if (ta > 0.01) {
        var fs = Math.min(w * 0.11, h * 0.2), y = h * 0.42, sp = fs * (0.12 + 0.1 * easeOut(d / 1400));
        F.font(c, fs, 900); F.spaced(c, sp); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.globalCompositeOperation = 'lighter';
        var cols = ['#FF6BB5', '#7FE8FF', '#FFD36B'];
        for (i = 0; i < 3; i++) { c.globalAlpha = 0.5 * ta; c.fillStyle = cols[i]; c.fillText('BIG BANG', w / 2 + (i - 1) * fs * 0.04, y + (i - 1) * fs * 0.02); }
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; c.fillStyle = '#FFFFFF'; c.fillText('BIG BANG', w / 2, y);
        F.font(c, Math.max(11, fs * 0.2), 700); F.spaced(c, fs * 0.05); c.globalAlpha = ta * 0.9; c.fillStyle = '#E6D9FF'; c.fillText('새로운 우주가 태어났습니다', w / 2, y + fs * 0.75);
        F.spaced(c, 0); c.textBaseline = 'alphabetic';
      }
    }
    c.restore();
  }

  /* ================= 화면 오버레이: 게이지 HUD·기믹 알림 ================= */
  function drawHud(R, st) {
    var cz = R.replay.cosmic, c = R.ctx, w = R.w, h = R.h, t = st.t;
    c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    for (var k = 0; k < 2; k++) {
      if (!cz.has[k]) continue;
      var g = gaugeAt(cz, k, t), cur = levelAt(cz, k, t), lvl = cur ? cur.level : 0, P = LV_COL[Math.max(1, lvl)], left = cz.side[k] < 0;
      var bw = Math.min(170, w * 0.26), bh = 6, x = left ? 12 : w - 12 - bw, y = h - 16;
      F.font(c, 10, 800); F.spaced(c, 2); c.textAlign = left ? 'left' : 'right'; c.textBaseline = 'alphabetic';
      c.globalAlpha = 0.9; c.fillStyle = P.c; c.fillText('COSMIC COURT ' + ['', 'Ⅰ', 'Ⅱ', 'Ⅲ'][lvl], left ? x : x + bw, y - 6); F.spaced(c, 0);
      for (var j = 0; j < 3; j++) {
        var sx = x + j * (bw / 3) + (j ? 2 : 0), sw = bw / 3 - 2, lo = j ? TH[j - 1] : 0, fr = clamp((g - lo) / (TH[j] - lo), 0, 1);
        c.globalAlpha = 0.5; c.fillStyle = 'rgba(20,16,48,0.9)'; c.fillRect(sx, y, sw, bh);
        if (fr > 0) { var lg = c.createLinearGradient(sx, 0, sx + sw, 0); lg.addColorStop(0, LV_COL[j + 1].a); lg.addColorStop(1, LV_COL[j + 1].b); c.globalAlpha = fr >= 1 ? 1 : 0.85; c.fillStyle = lg; c.fillRect(sx, y, sw * fr, bh); }
        if (fr >= 1) { c.globalCompositeOperation = 'lighter'; glow(c, sx + sw, y + bh / 2, 8, LV_COL[j + 1].c, 0.6 + 0.3 * Math.sin(t / 200 + j)); c.globalCompositeOperation = 'source-over'; }
      }
    }
    // 기믹 알림: 시작 순간 크게, 그 뒤엔 위쪽 가운데 작은 칩(남은 시간)
    var v = envAt(cz, t);
    if (v && t < v.t1) {
      var age = t - v.t0, col = ENV_COL[v.kind] || '#FFFFFF', rem = Math.max(0, Math.ceil((v.t1 - t) / 1000));
      if (age < ENV_BN) {
        var a = smooth(age / 220) * (1 - smooth((age - (ENV_BN - 400)) / 400)), fs = Math.min(w * 0.07, h * 0.12), y0 = h * 0.3;
        var bg = c.createLinearGradient(0, y0 - fs, 0, y0 + fs * 1.3); bg.addColorStop(0, 'rgba(6,4,20,0)'); bg.addColorStop(0.5, 'rgba(6,4,20,' + 0.55 * a + ')'); bg.addColorStop(1, 'rgba(6,4,20,0)'); c.fillStyle = bg; c.fillRect(0, y0 - fs, w, fs * 2.3);
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = a; var ln = w * 0.3 * easeOut(age / 500);
        taper(c, w / 2, y0 + fs * 0.62, w / 2 - ln, y0 + fs * 0.62, 2, 0.5, col, a); taper(c, w / 2, y0 + fs * 0.62, w / 2 + ln, y0 + fs * 0.62, 2, 0.5, col, a);
        c.globalCompositeOperation = 'source-over';
        F.font(c, fs, 900); F.spaced(c, fs * 0.12 * (1 - 0.4 * easeOut(age / 600))); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.globalAlpha = a; c.fillStyle = col; c.fillText(ENV_EN[v.kind] || '', w / 2 + 2, y0 + 2); c.fillStyle = '#FFFFFF'; c.fillText(ENV_EN[v.kind] || '', w / 2, y0);
        F.font(c, Math.max(11, fs * 0.3), 700); F.spaced(c, 1); c.fillStyle = '#FFFFFF'; c.globalAlpha = 0.95 * a;
        c.fillText((v.label || ENV_KO[v.kind]) + '  ·  ' + (ENV_SUB[v.kind] ? ENV_SUB[v.kind](teamName(R, v.team)) : ''), w / 2, y0 + fs * 0.95);
        F.spaced(c, 0); c.textBaseline = 'alphabetic';
      } else {
        var txt = (v.label || ENV_KO[v.kind]) + ' ' + rem + 's', fz = 11; F.font(c, fz, 700);
        var tw = c.measureText(txt).width + 22, cx = w / 2, cy = Math.max(46, h * 0.16);
        c.globalAlpha = 0.85; c.fillStyle = 'rgba(8,6,24,0.75)'; c.beginPath(); if (c.roundRect) c.roundRect(cx - tw / 2, cy - 10, tw, 20, 10); else c.rect(cx - tw / 2, cy - 10, tw, 20); c.fill();
        c.strokeStyle = col; c.lineWidth = 1; c.stroke();
        c.globalAlpha = 1; c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, cx, cy + 0.5); c.textBaseline = 'alphabetic';
      }
    }
    // 감마선이 꽂히는 순간 초록빛 섬광
    for (var hI = 0; hI < cz.hits.length; hI++) { var dh = t - cz.hits[hI].t; if (dh >= 0 && dh < 450) { c.globalAlpha = 1; c.fillStyle = 'rgba(160,255,190,' + (0.45 * (1 - dh / 450)) + ')'; c.fillRect(0, 0, w, h); } }
    // 은빛 혜성 타격 순간 하얀 섬광
    for (var eI = 0; eI < cz.ex.length; eI++) { var de = t - cz.ex[eI].t; if (de >= 0 && de < 260) { c.globalAlpha = 1; c.fillStyle = 'rgba(230,238,255,' + (0.5 * (1 - de / 260)) + ')'; c.fillRect(0, 0, w, h); } }
    c.restore();
  }

  /* ================= 단계 상승 컷신 ================= */
  function cutscene(R, cs) {
    var c = R.ctx, w = R.w, h = R.h, u = cs.u, k = cs.c, lvl = k.level || 1, L = k.len || CS_LEN[lvl], P = LV_COL[lvl], i;
    var env = smooth(u / 260) * (1 - smooth((u - (L - 420)) / 420)); if (env <= 0.002) return;
    var PEAK = L * 0.42, pk = u - PEAK, S = Math.min(w, h), cx = w / 2, cy = h * 0.46;
    c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
    if (lvl >= 2 && pk >= 0 && pk < 420) { var shA = (lvl >= 3 ? 12 : 6) * Math.pow(1 - pk / 420, 2), fq = Math.floor(u / 28); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(R.canvas, Math.round((rnd(fq) * 2 - 1) * shA * R.dpr), Math.round((rnd(fq + 7) * 2 - 1) * shA * R.dpr)); c.restore(); }
    // ① 깊은 우주로 암전
    c.fillStyle = 'rgba(3,3,14,' + (0.9 * env) + ')'; c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'lighter';
    // ② 성운 배경
    var neb = [P.a, P.b, P.d, P.c];
    for (i = 0; i < 3 + lvl * 2; i++) glow(c, w * (0.1 + 0.8 * rnd(i + lvl * 10)), h * (0.15 + 0.7 * rnd(i + 30)), S * (0.25 + 0.2 * rnd(i + 50)) * (0.8 + 0.2 * Math.sin(u / 600 + i)), neb[i % 4], 0.22 * env);
    // ③ 워프 별빛: 가운데에서 사방으로 길게 늘어나요(피크에 가장 빠르게)
    var spd = 0.3 + 1.6 * smooth(u / PEAK) * (1 - 0.7 * smooth(pk / 700));
    for (i = 0; i < 70 + lvl * 20; i++) {
      var an = rnd(i + 7) * 6.283, z = ((u * spd * (0.35 + 0.65 * rnd(i + 9)) / 900) + rnd(i)) % 1, r0 = S * 0.04 + z * z * S * 0.9, len = S * 0.05 * spd * (0.4 + z);
      var x0 = cx + Math.cos(an) * r0, y0 = cy + Math.sin(an) * r0;
      taper(c, x0, y0, x0 - Math.cos(an) * len, y0 - Math.sin(an) * len, 1.2 + 1.8 * z, 0.4, i % 5 ? '#FFFFFF' : P.c, env * z * 0.9);
    }
    // ④ 우주의 문장: 궤도(단계+1겹)와 도는 행성, 가운데 별. 3단계는 뒤에 은하 소용돌이
    var em = easeOut(u / 600) * env, R0 = S * 0.16 * (0.8 + 0.2 * easeOut(u / 900));
    if (lvl >= 3) { for (i = 0; i < 120; i++) { var uu = i / 120, a5 = u / 900 + (i % 2) * Math.PI + uu * 6, r5 = R0 * 2.6 * uu; glow(c, cx + Math.cos(a5) * r5, cy + Math.sin(a5) * r5 * 0.42, S * 0.008 * (1.4 - uu), uu < 0.25 ? '#FFF2D6' : neb[i % 4], em * (1 - uu * 0.5)); } }
    for (i = 0; i <= lvl; i++) {
      var orx = R0 * (0.7 + i * 0.42), ory = orx * 0.36, rot = -0.3 + i * 0.25;
      c.save(); c.translate(cx, cy); c.rotate(rot); c.globalAlpha = 0.7 * em; c.strokeStyle = i % 2 ? P.a : P.c; c.lineWidth = 1.4; c.beginPath(); c.ellipse(0, 0, orx, ory, 0, 0, 6.283); c.stroke();
      var pa = u / (700 + i * 260) * (i % 2 ? -1 : 1) + i * 1.7; glow(c, Math.cos(pa) * orx, Math.sin(pa) * ory, S * 0.02, neb[i % 4], em); spark4(c, Math.cos(pa) * orx, Math.sin(pa) * ory, S * 0.018, '#FFFFFF', em);
      c.restore();
    }
    var cg = 0.7 + 0.3 * Math.sin(u / 90);
    glow(c, cx, cy, R0 * (0.8 + 0.5 * smooth(pk / 200)), P.a, 0.7 * em); glow(c, cx, cy, R0 * 0.35, '#FFFFFF', em); spark4(c, cx, cy, R0 * (0.5 + 0.25 * cg) * (1 + 0.6 * smooth(pk / 150) * (1 - smooth((pk - 150) / 500))), '#FFFFFF', em);
    // ⑤ 피크: 섬광 + 퍼지는 고리(3단계는 초신성)
    if (pk > -30 && pk < 900) {
      var kk = clamp((pk + 30) / 930, 0, 1);
      for (i = 0; i < (lvl >= 3 ? 4 : 2); i++) { var rk = easeOut(kk * 1.2 - i * 0.12); if (rk > 0 && rk < 1) gRing(c, cx, cy, S * 0.9 * rk, S * 0.9 * rk * (i % 2 ? 0.4 : 1), i ? neb[i % 4] : '#FFFFFF', (1 - rk) * 0.9 * env, 3 - i * 0.5); }
      if (pk < 160) { c.globalCompositeOperation = 'source-over'; c.fillStyle = 'rgba(255,255,255,' + (0.6 * (1 - clamp((pk + 30) / 190, 0, 1))) + ')'; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'lighter'; }
      if (lvl >= 3) for (i = 0; i < 12; i++) { var a6 = i * 0.5236 + pk / 1500; taper(c, cx, cy, cx + Math.cos(a6) * S * 0.8 * easeOut(kk * 2), cy + Math.sin(a6) * S * 0.8 * easeOut(kk * 2), S * 0.03, 1, i % 2 ? P.b : P.c, 0.6 * (1 - kk) * env); }
    }
    c.globalCompositeOperation = 'source-over';
    // ⑥ 글자: COSMIC COURT + 단계 + 한 줄
    var ta = smooth((u - PEAK + 120) / 260) * env, fs = Math.min(w * 0.075, h * 0.12);
    if (ta > 0.01) {
      c.textAlign = 'center'; c.textBaseline = 'middle';
      F.font(c, fs * 0.42, 800); F.spaced(c, fs * 0.16 * (1 + 0.3 * (1 - easeOut((u - PEAK) / 800)))); c.globalAlpha = ta; c.fillStyle = P.c; c.fillText('COSMIC COURT', cx, cy + R0 * 1.55);
      F.font(c, fs * 1.25, 900); F.spaced(c, fs * 0.05);
      var lg = c.createLinearGradient(cx, cy - fs, cx, cy + fs); lg.addColorStop(0, '#FFFFFF'); lg.addColorStop(0.55, P.c); lg.addColorStop(1, P.a);
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = 0.6 * ta; c.fillStyle = P.b; c.fillText('LEVEL ' + lvl, cx + 3, cy + R0 * 1.55 + fs * 0.95 + 2);
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; c.fillStyle = lg; c.fillText('LEVEL ' + lvl, cx, cy + R0 * 1.55 + fs * 0.95);
      F.font(c, Math.max(11, fs * 0.3), 700); F.spaced(c, 2); c.globalAlpha = 0.95 * ta; c.fillStyle = '#FFFFFF';
      c.fillText(['', '별빛이 내려앉습니다', '은하가 소용돌이칩니다', '우주가 열립니다'][lvl], cx, cy + R0 * 1.55 + fs * 1.75);
      F.spaced(c, 0); c.textBaseline = 'alphabetic';
    }
    c.restore();
  }

  /* ---------- court.js가 부르는 입구 ---------- */
  function world(R, st, layer) {
    var cz = R.replay.cosmic; if (!cz) return;
    var t = st.t, i;
    var v = envAt(cz, t); if (v) drawEnv(R, st, v, layer);
    if (layer === 'back') {
      for (var k = 0; k < 2; k++) { if (!cz.has[k]) continue; var cur = levelAt(cz, k, t); if (cur) { drawSpace(R, st, k, cur); drawAura(R, st, k, cur.level); } }
    } else {
      for (i = 0; i < cz.spikes.length; i++) { var o = cz.spikes[i]; if (t >= o.t - 20 && t < o.landT + 1600) drawStarSpike(R, st, o); }
      for (i = 0; i < cz.ex.length; i++) { var x = cz.ex[i]; if (t >= x.t - 620 && t < x.landT + 1500) drawSilver(R, st, x); if (x.cine && t >= x.t - 10 && t < x.t + x.cine.landD + 1500) drawExCine(R, st, x); }
      var bs = bangState(R, t); if (bs) drawBang(R, st, bs);
    }
  }
  function overlay(R, st) {
    var cz = R.replay.cosmic; if (!cz) return;
    drawHud(R, st);
    for (var i = 0; i < cz.ex.length; i++) { var x = cz.ex[i]; if (x.cine && st.t >= x.t - EXC.zin && st.t < x.t + x.cine.landD + 800) drawExOverlay(R, st, x); }
    var bs = bangState(R, st.t); if (bs) drawBangOverlay(R, st, bs);
  }

  root.CourtCosmic = { parse: parse, world: world, overlay: overlay, cutscene: cutscene, fxGravity: fxGravity, impGravity: impGravity, fxHorizon: fxHorizon, impHorizon: impHorizon, bmSilver: bmSilver, LV_COL: LV_COL };
})(typeof window !== 'undefined' ? window : this);
