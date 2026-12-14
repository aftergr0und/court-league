/* (12/15 Song) 캐논 EX 바주카 컷신: 캐논 EX 스파이크가 300km/h 넘게 상대 코트 바닥에 꽂힐 때 일정 확률(경기 기록으로 정해져 모두 같은 장면)로 발동.
 *   ① 스파이크 순간 화면이 멈추고 공 뒤에 바주카포가 조립돼요 → ② 포구에 힘을 모아요(차징) → ③ 발사! 공이 포탄처럼 함께 날아가요 → ④ 착지하며 대폭발.
 *   멈춤(①~③)은 연출 시간표(Replay.cinePauses)에 들어가 서버도 그만큼 경기 시간을 늘려요. 비행·폭발의 슬로우는 rateAt으로 넣어요.
 *   계산·판정은 전혀 바꾸지 않아요(화면 연출 전용). */
(function (root) {
  'use strict';
  var CR = root.CourtReplay; if (!CR) return;
  var FX = CR._fx, glow = FX.glow, taper = FX.taper, spark4 = FX.spark4, gRing = FX.gRing, bolt = FX.bolt, rnd = FX.rnd, smooth = FX.smooth, easeOut = FX.easeOut, clamp = FX.clamp, colorA = FX.colorA;
  var CN = {
    kmh: 300, chance: 0.45, // 발동 조건: 캐논 EX 스파이크 300km/h 이상 + 확률 45%
    len: 2100, // 멈춤 길이(ms): 조립 0~700 · 차징 700~1800 · 발사 1800~2100
    build: 700, fire: 1800,
    flyRate: 0.3, landRate: 0.12, landHold: 170, landEase: 700, preMs: 160, // 비행 슬로우·착지 슬로우
    z: 1.5
  };
  var COL = { main: '#FF5A1F', hot: '#FFB23D', core: '#FFF4D6', metal: '#2B2F38', metal2: '#4A505E', edge: '#8B93A6', dark: '#0C0D11', red: '#FF2E2E' };

  function parse(rp) {
    var list = [];
    (rp.booms || []).forEach(function (bm) {
      if (bm.key !== 'cannon' || !(bm.kmh >= CN.kmh)) return;
      var b = null;
      for (var i = 0; i < rp.balls.length; i++) { var q = rp.balls[i]; if (q.kind === 'spike' && q.end === 'ground' && Math.abs(q.t + q.ms - bm.t) < 3) { b = q; break; } }
      if (!b) return;
      var seed = Math.round(b.t * 0.731 + bm.x * 97 + bm.kmh);
      if (rnd(seed) >= CN.chance) return;
      var tau = b.ms / 1000;
      list.push({ t: b.t, tl: b.t + b.ms, fly: b.ms, x0: b.x0, y0: b.y0, lx: b.x0 + b.vx * tau, dir: b.vx >= 0 ? 1 : -1, kmh: bm.kmh, seed: seed, len: CN.len });
    });
    rp.cannonEx = list;
    if (!list.length) return;
    // 같은 순간의 스매시 히트스탑은 컷신 멈춤이 대신해요
    (rp.hitStops || []).forEach(function (h) { for (var i = 0; i < list.length; i++) if (Math.abs(h.t - list[i].t) < 30) h.hold = 0; });
    rp.cinePauses = (rp.cinePauses || []).concat(list);
    var oRate = rp.rateAt, oCam = rp.cameraAt, oQuiet = rp.cineQuiet;
    // (12/15) 크게 보기(따라가기 카메라)에서도 바주카가 화면에 담기게: 컷신 동안 카메라 가로 위치를 공·바주카 가운데로 옮겨요
    var oCamX = rp.camXAt;
    if (oCamX) rp.camXAt = function (t) { var x0 = oCamX.call(this, t), e = cnCam(this, list, t); if (!e) return x0; var k = clamp((e.z - 1) / ((CN.z - 1) * 0.3), 0, 1); return x0 + (e.x - x0) * k; };
    rp.rateAt = function (e) { return Math.min(oRate.call(this, e), cnRate(list, e)); };
    rp.cameraAt = function (t) { var c0 = oCam.call(this, t), e = cnCam(this, list, t); return e && e.z > c0.z ? e : c0; };
    rp.cineQuiet = function (t) { for (var i = 0; i < list.length; i++) if (t >= list[i].t - 20 && t < list[i].t + 40) return true; return oQuiet ? oQuiet.call(this, t) : false; };
    rp.cosmicCues = (rp.cosmicCues || []).slice();
    list.forEach(function (o) {
      rp.cosmicCues.push({ t: o.t, fn: 'cnCharge', e: o });
      rp.cosmicCues.push({ t: o.t + 1, fn: 'cnFire', e: o });
      rp.cosmicCues.push({ t: o.tl, fn: 'cnBoom', e: o });
    });
    rp.cosmicCues.sort(function (a, b) { return a.t - b.t; });
  }
  function cnRate(list, e) {
    var f = 1;
    for (var i = 0; i < list.length; i++) {
      var o = list[i], d = e - o.t, ld = e - o.tl;
      if (d >= -CN.preMs && d < 0) f = Math.min(f, 1 - 0.5 * smooth((d + CN.preMs) / CN.preMs));
      else if (d >= 0 && ld < 0) f = Math.min(f, CN.flyRate);
      else if (ld >= 0 && ld < CN.landHold) f = Math.min(f, CN.landRate);
      else if (ld >= CN.landHold && ld < CN.landHold + CN.landEase) f = Math.min(f, CN.landRate + (1 - CN.landRate) * smooth((ld - CN.landHold) / CN.landEase));
    }
    return f;
  }
  // 멈춘 동안의 경과(ms): 실시간 중계는 시간표(cpNow)에서, 그 밖(멈춤 없는 재생)은 다 모인 상태로 봐요
  function pauseU(rp, o, t) { var cp = rp.cpNow; if (cp && cp.o === o) return cp.u; return t > o.t ? CN.len : t === o.t ? CN.fire - 1 : -1; }
  function cnCam(rp, list, t) {
    for (var i = 0; i < list.length; i++) {
      var o = list[i], d = t - o.t, vx = o.lx - o.x0, vy = -o.y0, vl = Math.hypot(vx, vy) || 1, cx = o.x0 - vx / vl * 1.3, cy = Math.max(1.4, o.y0 - vy / vl * 1.3 - 0.4); // 공과 바주카 가운데
      if (d < -CN.preMs || t > o.tl + 1600) continue;
      if (d <= 0) { var u = pauseU(rp, o, t); if (u < 0) { var k0 = smooth((d + CN.preMs) / CN.preMs) * 0.25; return { z: 1 + (CN.z - 1) * k0, x: cx, y: cy }; }
        var kz = 0.25 + 0.75 * smooth(Math.min(1, u / 500)); if (u > CN.fire) kz = 1 - 0.15 * smooth((u - CN.fire) / (CN.len - CN.fire));
        return { z: 1 + (CN.z - 1) * kz, x: cx, y: cy }; }
      var ld = t - o.tl;
      if (ld < 0) { var p = smooth(d / Math.max(1, o.fly)); return { z: 1 + (CN.z - 1) * 0.85 * (1 - 0.6 * p), x: cx + (o.lx - cx) * p, y: cy + (1.4 - cy) * p }; }
      var kl = ld < 500 ? 1 : 1 - smooth((ld - 500) / 1100);
      return { z: 1 + (CN.z - 1) * 0.34 * (1 + 0.8 * kl) * kl, x: o.lx, y: 1.6 };
    }
    return null;
  }

  // ---- 그리기 ----
  function plate(c, x0, x1, hw, col0, col1) { // 로컬 좌표(오른쪽이 포구)의 금속판
    var g = c.createLinearGradient(0, -hw, 0, hw); g.addColorStop(0, col1); g.addColorStop(0.35, col0); g.addColorStop(1, COL.dark);
    c.fillStyle = g; c.beginPath(); c.rect(x0, -hw, x1 - x0, hw * 2); c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 1; c.stroke();
  }
  function drawBazooka(R, o, bx, by, ang, u, recoil, alpha) {
    var c = R.ctx, s = R.s, L = s * 2.3, hw = s * 0.26, i;
    c.save(); c.translate(bx, by); c.rotate(ang); c.translate(-s * 0.45 - recoil, 0);
    c.globalAlpha = alpha;
    // 조립 전: 주황 설계선(홀로그램)
    if (u < 520) { var hk = u < 120 ? u / 120 : 1 - smooth((u - 360) / 160); c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = colorA(COL.hot, 0.8 * hk * alpha); c.lineWidth = 1.2; c.setLineDash([s * 0.12, s * 0.08]); c.lineDashOffset = -u * 0.05;
      c.strokeRect(-L, -hw * 1.35, L * 0.32, hw * 2.7); c.strokeRect(-L * 0.72, -hw, L * 0.62, hw * 2); c.strokeRect(-L * 0.12, -hw * 1.25, L * 0.12, hw * 2.5); c.setLineDash([]); c.restore(); }
    // 부품: 뒤쪽 배기통(200ms) → 몸통(340ms) → 포구(480ms) → 조준경(600ms)이 옆에서 날아와 철컥 맞물려요
    var parts = [[200, -1], [340, 1], [480, -1], [600, 1]];
    function slide(k, side) { var a = clamp((u - parts[k][0] + 160) / 160, 0, 1), e = easeOut(a); c.translate(0, side * (1 - e) * s * 2.4); c.globalAlpha = alpha * a; return a; }
    // 배기통(뒤로 벌어진 나팔)
    c.save(); if (slide(0, parts[0][1]) > 0) { var g0 = c.createLinearGradient(0, -hw * 1.4, 0, hw * 1.4); g0.addColorStop(0, COL.edge); g0.addColorStop(0.4, COL.metal2); g0.addColorStop(1, COL.dark);
      c.fillStyle = g0; c.beginPath(); c.moveTo(-L, -hw * 1.4); c.lineTo(-L * 0.7, -hw * 0.9); c.lineTo(-L * 0.7, hw * 0.9); c.lineTo(-L, hw * 1.4); c.closePath(); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.6)'; c.stroke();
      c.fillStyle = COL.dark; c.beginPath(); c.ellipse(-L, 0, hw * 0.3, hw * 1.3, 0, 0, 6.283); c.fill(); } c.restore();
    // 몸통 + 경고 줄무늬 + 에너지 코일 3개
    c.save(); if (slide(1, parts[1][1]) > 0) { plate(c, -L * 0.72, -L * 0.1, hw, COL.metal, COL.metal2);
      c.save(); c.beginPath(); c.rect(-L * 0.68, -hw, L * 0.12, hw * 2); c.clip(); c.fillStyle = '#F2B01E'; c.fillRect(-L * 0.68, -hw, L * 0.12, hw * 2); c.fillStyle = '#111'; for (i = -4; i < 6; i++) { c.beginPath(); c.moveTo(-L * 0.68 + i * s * 0.16, hw); c.lineTo(-L * 0.68 + i * s * 0.16 + s * 0.08, hw); c.lineTo(-L * 0.68 + i * s * 0.16 + s * 0.08 + hw * 0.9, -hw); c.lineTo(-L * 0.68 + i * s * 0.16 + hw * 0.9, -hw); c.fill(); } c.restore();
      var ck = clamp((u - CN.build) / (CN.fire - CN.build), 0, 1);
      for (i = 0; i < 3; i++) { var cx = -L * (0.48 - i * 0.12), lit = clamp(ck * 3 - i, 0, 1), pul = 0.75 + 0.25 * Math.sin(u * (0.02 + 0.03 * ck) + i);
        c.fillStyle = '#1A1C22'; c.fillRect(cx - s * 0.06, -hw * 1.12, s * 0.12, hw * 2.24);
        if (lit > 0) { c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = colorA(COL.hot, lit * pul); c.fillRect(cx - s * 0.04, -hw * 1.08, s * 0.08, hw * 2.16); glow(c, cx, 0, s * 0.7 * lit, COL.main, 0.45 * lit * pul); c.restore(); } }
      c.fillStyle = '#15171C'; c.fillRect(-L * 0.62, hw * 0.75, s * 0.32, hw * 0.9); } c.restore(); // 손잡이
    // 포구(구멍 뚫린 제동기)
    c.save(); if (slide(2, parts[2][1]) > 0) { plate(c, -L * 0.12, 0, hw * 1.22, COL.metal2, COL.edge); c.fillStyle = COL.dark; for (i = 0; i < 3; i++) { c.fillRect(-L * 0.1 + i * L * 0.035, -hw * 1.1, L * 0.018, hw * 0.5); c.fillRect(-L * 0.1 + i * L * 0.035, hw * 0.6, L * 0.018, hw * 0.5); } } c.restore();
    // 조준경
    c.save(); if (slide(3, parts[3][1]) > 0) { c.fillStyle = '#1D2027'; c.fillRect(-L * 0.42, -hw * 1.75, L * 0.2, hw * 0.6); c.fillStyle = COL.red; c.beginPath(); c.arc(-L * 0.23, -hw * 1.45, s * 0.05, 0, 6.283); c.fill(); c.save(); c.globalCompositeOperation = 'lighter'; glow(c, -L * 0.23, -hw * 1.45, s * 0.3, COL.red, 0.6); c.restore(); } c.restore();
    // 철컥: 부품이 맞물리는 순간 불꽃
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = alpha;
    for (i = 0; i < parts.length; i++) { var a0 = u - parts[i][0]; if (a0 >= 0 && a0 < 140) { var px = [-L * 0.75, -L * 0.4, -L * 0.06, -L * 0.32][i], fk = a0 / 140; spark4(c, px, i === 3 ? -hw * 1.5 : 0, s * (0.5 + 0.6 * fk), '#FFFFFF', 1 - fk); glow(c, px, 0, s * 0.8, COL.hot, 0.5 * (1 - fk)); } }
    c.restore();
    c.restore();
  }
  function world(R, st) {
    var rp = R.replay, list = rp.cannonEx; if (!list || !list.length) return;
    var t = st.t, c = R.ctx, s = R.s;
    for (var n = 0; n < list.length; n++) {
      var o = list[n], d = t - o.t, ld = t - o.tl;
      if (d < 0 || ld > 2400) continue;
      var u = pauseU(rp, o, t), bx = R.X(o.x0), by = R.Y(o.y0), lx = R.X(o.lx), ly = R.ground, ang = Math.atan2(ly - by, lx - bx), ca = Math.cos(ang), sa = Math.sin(ang);
      var flying = d > 0 && ld < 0, fk = flying ? d / Math.max(1, o.fly) : ld >= 0 ? 1 : 0, i;
      c.save();
      // 바주카(멈춤 동안 조립·차징·발사, 날아가는 동안 반동 후 사라짐)
      if (ld < 900) {
        var recoil = 0, al = 1, uu = u;
        if (u >= CN.fire) recoil = s * 0.7 * easeOut(clamp((u - CN.fire) / 160, 0, 1));
        if (d > 0) { uu = CN.len; recoil = s * 0.7 + s * 0.3 * fk; al = 1 - smooth(clamp((d + Math.max(0, ld)) / (o.fly + 700), 0, 1)); }
        if (al > 0.01) drawBazooka(R, o, bx, by, ang, uu, recoil, al);
      }
      var mx = bx - ca * s * 0.45, my = by - sa * s * 0.45; // 포구
      c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      // 차징: 빛 알갱이가 소용돌이치며 포구로 빨려 들어가요 + 포구 빛이 커져요 + 번개
      if (d === 0 && u >= CN.build && u < CN.fire + 60) {
        var k = clamp((u - CN.build) / (CN.fire - CN.build), 0, 1), pul = 0.8 + 0.2 * Math.sin(u * (0.02 + 0.05 * k));
        for (i = 0; i < 26; i++) { var ph = ((u / (520 - 300 * k)) + rnd(o.seed + i)) % 1, an = rnd(o.seed + i * 3) * 6.283 + ph * 2.4, rr = s * (3.2 * (1 - ph) + 0.15);
          var qx = mx + Math.cos(an) * rr, qy = my + Math.sin(an) * rr * 0.8; c.globalAlpha = (0.3 + 0.7 * ph) * (0.4 + 0.6 * k);
          taper(c, qx, qy, qx + (qx - mx) * 0.18, qy + (qy - my) * 0.18, s * 0.08, 0.2, i % 3 ? COL.hot : COL.core, 0.9); }
        glow(c, mx, my, s * (0.4 + 1.8 * k) * pul, COL.main, 0.65); glow(c, mx, my, s * (0.15 + 0.7 * k) * pul, COL.core, 0.95);
        for (i = 0; i < 3; i++) { var gk = ((u * (0.002 + 0.004 * k)) + i / 3) % 1; gRing(c, mx, my, s * (1.8 - 1.6 * gk), s * (1.8 - 1.6 * gk), i % 2 ? COL.hot : COL.core, gk * 0.8 * k, 2); }
        if (k > 0.4) { c.globalAlpha = 1; for (i = 0; i < 3; i++) { var sd = o.seed + i * 7 + Math.floor(u / 60); c.strokeStyle = colorA(i % 2 ? '#FFE3A0' : '#FFFFFF', 0.8 * (k - 0.4) / 0.6); c.lineWidth = 1.4;
          var bA = ang + Math.PI + (rnd(sd) - 0.5) * 0.6, bL = s * (1.2 + 1.6 * rnd(sd + 1)); bolt(c, mx, my, mx + Math.cos(bA) * bL, my + Math.sin(bA) * bL + (rnd(sd + 2) - 0.5) * s, sd, s * 0.25, 6); } }
        // 발밑 먼지가 들썩여요
        c.globalCompositeOperation = 'source-over';
        for (i = 0; i < 10; i++) { var dx = (rnd(o.seed + i * 5) - 0.5) * s * 5, hop = Math.abs(Math.sin(u * 0.03 + i)) * s * 0.25 * k; c.globalAlpha = 0.35 * k; c.fillStyle = '#8C7B66'; c.beginPath(); c.arc(bx + dx, R.ground - hop - s * 0.05, s * 0.07, 0, 6.283); c.fill(); }
        c.globalCompositeOperation = 'lighter';
      }
      // 발사: 포구 섬광 + 충격 원뿔 + 고리
      if (d === 0 && u >= CN.fire) { var fk2 = clamp((u - CN.fire) / (CN.len - CN.fire), 0, 1);
        glow(c, mx, my, s * (3 + 3 * fk2), COL.main, 0.85 * (1 - fk2 * 0.5)); glow(c, mx, my, s * 1.8, COL.core, 1 - fk2 * 0.4);
        taper(c, mx, my, mx + ca * s * (4 + 6 * easeOut(fk2)), my + sa * s * (4 + 6 * easeOut(fk2)), s * 1.6, s * 0.2, COL.hot, 0.7 * (1 - fk2 * 0.5));
        for (i = 0; i < 3; i++) { var rk = easeOut(clamp(fk2 * 1.4 - i * 0.2, 0, 1)); if (rk > 0 && rk < 1) { c.save(); c.translate(mx + ca * s * rk * 2.5, my + sa * s * rk * 2.5); c.rotate(ang); gRing(c, 0, 0, s * (0.3 + 0.5 * rk), s * (0.8 + 2.2 * rk), i ? COL.hot : '#FFFFFF', (1 - rk) * 0.9, 3); c.restore(); } }
        for (i = 0; i < 6; i++) { var ba = ang + Math.PI + (rnd(o.seed + i * 13) - 0.5) * 1.2, bl = s * (1 + 2.5 * fk2); c.globalAlpha = 0.6 * (1 - fk2); c.fillStyle = '#5A4A3C'; c.beginPath(); c.arc(mx - ca * s * 3.1 + Math.cos(ba) * bl, my - sa * s * 3.1 + Math.sin(ba) * bl, s * (0.25 + 0.35 * fk2), 0, 6.283); c.fill(); } // 뒤로 뿜는 연기
      }
      // 비행: 포구에서 공까지 굵은 포탄 줄기 + 공을 감싼 불덩이
      if (flying || (ld >= 0 && ld < 220)) {
        var cb = R.replay.ballAt ? R.replay.ballAt(t) : null, cx2 = cb ? R.X(cb.x) : lx, cy2 = cb ? R.Y(cb.y) : ly, fade = ld >= 0 ? 1 - ld / 220 : 1;
        taper(c, cx2, cy2, mx, my, s * 1.25, s * 0.5, COL.main, 0.55 * fade); taper(c, cx2, cy2, mx, my, s * 0.6, s * 0.15, COL.hot, 0.8 * fade); taper(c, cx2, cy2, mx, my, s * 0.22, 0.5, COL.core, fade);
        for (i = 0; i < 4; i++) { var rp2 = ((d * 0.012) + i / 4) % 1, rx = mx + (cx2 - mx) * rp2, ry = my + (cy2 - my) * rp2; c.save(); c.translate(rx, ry); c.rotate(ang); gRing(c, 0, 0, s * 0.2, s * (0.6 + 0.4 * rp2), COL.hot, 0.6 * fade * (1 - rp2 * 0.5), 2); c.restore(); }
        if (flying) { glow(c, cx2, cy2, s * 1.6, COL.main, 0.8); glow(c, cx2, cy2, s * 0.7, COL.core, 1); spark4(c, cx2, cy2, s * 1.1, '#FFFFFF', 0.8); }
      }
      // 착지: 대폭발(섬광 → 불덩이 → 버섯구름, 충격 고리, 파편, 그을린 자국)
      if (ld >= 0 && ld < 2400) drawBlast(R, o, lx, ly, ld);
      c.restore();
    }
  }
  function drawBlast(R, o, lx, ly, ld) {
    var c = R.ctx, s = R.s, i, f = ld / 2400, k0 = Math.min(1, ld / 50);
    c.save();
    // 그을린 땅
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 0.7 * (1 - Math.max(0, (ld - 1600) / 800)); var sg = c.createRadialGradient(lx, ly, 0, lx, ly, s * 4); sg.addColorStop(0, 'rgba(10,6,4,0.95)'); sg.addColorStop(0.6, 'rgba(30,14,6,0.5)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = sg; c.beginPath(); c.ellipse(lx, ly + 1, s * 4, s * 0.6, 0, 0, 6.283); c.fill();
    c.globalCompositeOperation = 'lighter';
    // 섬광 + 불덩이
    glow(c, lx, ly - s * 0.8, s * 7 * (0.4 + 0.6 * easeOut(ld / 180)), COL.main, 0.55 * (1 - f) * k0);
    glow(c, lx, ly - s * 0.6, s * 2.6 * (1 - f * 0.7), COL.core, 0.8 * (1 - Math.min(1, ld / 500)) * k0);
    for (i = 0; i < 7; i++) { var a = rnd(o.seed + i * 9) * 3.14, rr = s * (1 + 2.6 * easeOut(ld / 500)) * (0.6 + 0.5 * rnd(o.seed + i)); glow(c, lx + Math.cos(a) * rr * (rnd(i + 3) - 0.5) * 2, ly - s * 0.5 - Math.sin(a) * rr * 0.7, s * (1.5 + 1.5 * rnd(i + 9)), i % 2 ? COL.hot : '#FF3B10', 0.4 * (1 - f) * (1 - f)); }
    // 빛기둥
    if (ld < 700) { var pk = ld / 700; taper(c, lx, ly, lx, ly - s * 16 * easeOut(ld / 120), s * 2.6 * (1 - pk), s * 0.4, COL.main, 0.8 * (1 - pk)); taper(c, lx, ly, lx, ly - s * 16 * easeOut(ld / 120), s * 0.9 * (1 - pk), 0.5, COL.core, 1 - pk); }
    // 충격 고리(땅을 따라 납작하게)
    for (i = 0; i < 4; i++) { var rk = easeOut((ld - i * 70) / 1000); if (rk > 0 && rk < 1) gRing(c, lx, ly - s * 0.1, s * (0.8 + 14 * rk), s * (0.8 + 14 * rk) * 0.22, [COL.core, COL.hot, COL.main, '#FFFFFF'][i], (1 - rk) * 0.95, 5 - i); }
    // 파편: 불씨와 돌조각이 포물선으로
    var tt = ld / 1000;
    for (i = 0; i < 34; i++) { var an = -0.2 - 2.74 * rnd(o.seed + i * 31), v = s * (7 + 15 * rnd(o.seed + i * 37)), px = lx + Math.cos(an) * v * tt, py = ly - s * 0.3 + Math.sin(an) * v * tt + 0.5 * s * 22 * tt * tt, a2 = (1 - f) * (1 - f);
      if (py > ly) continue;
      if (i % 3) { glow(c, px, py, s * 0.3, COL.hot, 0.8 * a2); c.globalAlpha = a2; c.fillStyle = COL.core; c.fillRect(px - 1.5, py - 1.5, 3, 3); }
      else { c.globalCompositeOperation = 'source-over'; c.globalAlpha = a2; c.fillStyle = '#2A2420'; c.beginPath(); c.moveTo(px, py - s * 0.12); c.lineTo(px + s * 0.12, py); c.lineTo(px, py + s * 0.1); c.lineTo(px - s * 0.1, py); c.fill(); c.globalCompositeOperation = 'lighter'; } }
    // 버섯구름: 피어오르는 연기 기둥 + 머리
    c.globalCompositeOperation = 'source-over';
    if (ld > 150) { var mk = clamp((ld - 150) / 1400, 0, 1), top = ly - s * (2 + 7 * easeOut(mk)), sa2 = 0.55 * (1 - Math.max(0, (ld - 1500) / 900));
      for (i = 0; i < 8; i++) { var yy = ly - (ly - top) * (i / 8), wdt = s * (0.7 + 0.25 * i * mk); c.globalAlpha = sa2 * 0.7; c.fillStyle = i < 3 ? '#4A2C1C' : '#3A3633'; c.beginPath(); c.arc(lx + Math.sin(i * 1.7 + ld * 0.002) * s * 0.2, yy, wdt, 0, 6.283); c.fill(); }
      for (i = 0; i < 9; i++) { var ca = i / 8 * 3.14, cr = s * (1.6 + 2.2 * easeOut(mk)); c.globalAlpha = sa2; c.fillStyle = i % 2 ? '#47403B' : '#5A4F47'; c.beginPath(); c.arc(lx + Math.cos(ca) * cr, top - Math.sin(ca) * cr * 0.45, s * (0.9 + 0.9 * mk), 0, 6.283); c.fill(); }
      c.globalCompositeOperation = 'lighter'; glow(c, lx, top + s * 0.3, s * 3.2 * (1 - mk * 0.6), COL.main, 0.45 * (1 - mk)); }
    c.restore();
  }
  // 화면 위: 시네마 바, 어두운 비네트, 글자·차징 게이지, 발사·착지 섬광과 흔들림
  function overlay(R, st) {
    var rp = R.replay, list = rp.cannonEx; if (!list || !list.length) return;
    var c = R.ctx, w = R.w, h = R.h, t = st.t;
    for (var n = 0; n < list.length; n++) {
      var o = list[n], d = t - o.t, ld = t - o.tl; if (d < -CN.preMs || ld > 1600) continue;
      var u = pauseU(rp, o, t), kb = d < 0 ? smooth((d + CN.preMs) / CN.preMs) : ld < 300 ? 1 : 1 - smooth((ld - 300) / 900);
      if (kb <= 0) continue;
      c.save(); c.setTransform(R.dpr, 0, 0, R.dpr, 0, 0);
      var bar = h * 0.1 * kb; c.globalAlpha = 0.94; c.fillStyle = '#060504'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
      var vg = c.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, Math.max(w, h) * 0.75); vg.addColorStop(0, 'rgba(20,8,2,0)'); vg.addColorStop(1, 'rgba(20,8,2,' + (0.6 * kb) + ')'); c.globalAlpha = 1; c.fillStyle = vg; c.fillRect(0, 0, w, h);
      if (d === 0 && u >= 0) { // 글자 + 차징 게이지
        var ta = smooth(u / 200), fs = Math.max(13, Math.min(w * 0.032, h * 0.075, 30)), ty = bar + fs * 0.9, ck = clamp((u - CN.build) / (CN.fire - CN.build), 0, 1), jit = u > CN.build ? (rnd(Math.floor(u / 40)) - 0.5) * 3 * ck : 0;
        c.globalAlpha = ta; FX.font(c, fs, 900); FX.spaced(c, fs * 0.2); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillText('CANNON EX', w / 2 + 3 + jit, ty + 3);
        var tg = c.createLinearGradient(0, ty - fs / 2, 0, ty + fs / 2); tg.addColorStop(0, '#FFF4D6'); tg.addColorStop(0.5, '#FFB23D'); tg.addColorStop(1, '#FF5A1F'); c.fillStyle = tg; c.fillText('CANNON EX', w / 2 + jit, ty);
        FX.spaced(c, 0);
        var gw = Math.min(w * 0.26, 240), gh = 4, gx = w / 2 - gw / 2, gy = h - bar - fs * 0.9;
        c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(gx, gy, gw, gh);
        var gg = c.createLinearGradient(gx, 0, gx + gw, 0); gg.addColorStop(0, '#FF5A1F'); gg.addColorStop(1, '#FFF4D6'); c.fillStyle = gg; c.fillRect(gx, gy, gw * (u >= CN.fire ? 1 : ck), gh);
        FX.font(c, Math.max(10, fs * 0.32), 800); c.fillStyle = u >= CN.fire ? '#FFFFFF' : '#FFB23D'; c.fillText(u >= CN.fire ? 'FIRE!' : u < CN.build ? 'ASSEMBLE' : 'CHARGE ' + Math.round(ck * 100) + '%', w / 2, gy - fs * 0.45);
        c.textBaseline = 'alphabetic';
      }
      c.globalCompositeOperation = 'lighter';
      if (d === 0 && u >= CN.fire) { var fk = (u - CN.fire) / (CN.len - CN.fire); c.globalAlpha = 0.35 * (1 - fk); c.fillStyle = '#FFE2B0'; c.fillRect(0, 0, w, h); }
      if (ld >= 0 && ld < 450) { c.globalAlpha = 0.3 * (1 - ld / 450); c.fillStyle = '#FFD7A0'; c.fillRect(0, 0, w, h); }
      c.restore();
    }
  }
  // (12/15) 화면 흔들림(px): 차징 땐 점점 커지는 웅웅거림, 발사 순간 가장 세게, 착지 폭발에서 한 번 더
  function shake(R, st) {
    var rp = R.replay, list = rp.cannonEx; if (!list || !list.length) return null;
    var t = st.t, s = R.s, x = 0, y = 0;
    for (var n = 0; n < list.length; n++) {
      var o = list[n], d = t - o.t, ld = t - o.tl, a = 0, ph = 0;
      if (d === 0) { var u = pauseU(rp, o, t); if (u < 0) continue;
        if (u >= CN.build && u < CN.fire) { var k = (u - CN.build) / (CN.fire - CN.build); a = s * 0.07 * k * k; ph = u / 18; }
        else if (u >= CN.fire) { var fk = (u - CN.fire) / (CN.len - CN.fire); a = s * 1.1 * Math.pow(1 - fk, 1.6); ph = u / 6; } }
      else if (d > 0 && ld < 0) { a = s * 0.35; ph = d / 3; }
      else if (ld >= 0 && ld < 900) { var lk = ld / 900; a = s * 0.9 * (1 - lk) * (1 - lk); ph = ld / 5; }
      if (a > 0) { x += Math.sin(ph * 2.7 + 1.3) * a; y += Math.cos(ph * 3.4) * a * 0.75; }
    }
    return x || y ? { x: x, y: y } : null;
  }
  root.CourtCannon = { parse: parse, world: world, overlay: overlay, shake: shake, CN: CN };
})(typeof window !== 'undefined' ? window : this);
