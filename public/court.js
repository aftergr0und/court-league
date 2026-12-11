/* 경기 영상 재생기: 서버가 계산해 보내 준 이벤트 목록을 시간에 맞춰 2D 코트(옆에서 본 모습)로 그립니다.
 * 계산은 전혀 하지 않고 이벤트를 읽기만 해요. 공은 서버와 같은 포물선 식으로 위치를 구합니다. */
(function (root) {
  'use strict';

  var G = 9.8;
  var SHIELD_LEAD = 400; // 관통 접촉 몇 ms 전부터 방어막을 보여 줄지
  var SPEED_SHOW_MS = 1800; // 스파이크 구속 표시 시간
  var SPIKE_FX_MS = 520; // 타격 섬광·충격파·속도선 지속 시간
  var GRADE_MS = 1200; // 리시브 정확도 표시 시간
  var SLIDE_PRE = 330, SLIDE_POST = 800; // 슬라이딩 동작: 접촉 전 몸 던지기 ~ 접촉 후 일어나기(ms)
  // 초강력 스파이크(110km/h 이상이 상대 코트 바닥에 꽂힘) 연출: 확대 + 슬로우 모션 + 큰 착지 이펙트
  var MEGA_KMH = 110;
  var MEGA_ZOOM = 2.1;
  var MEGA_CAM = { inStart: -480, inEnd: -160, outStart: 520, outEnd: 900 }; // 착지 시각 기준(ms)
  var MEGA_SLOW = { from: -300, to: 450, factor: 0.22, ease: 120 }; // 이 구간을 factor배 속도로 재생
  var FINAL_SLOW = { from: -700, to: 250, factor: 0.3, ease: 160 }; // 경기 마지막 득점 직전 슬로우 모션
  var CUE_MS = 1500, LONG_RALLY = 18, HOT_RALLY = 12, NET_FX_MS = 750, DOWN_FX_MS = 1300;
  var MEGA_IMPACT_MS = 1100;
  // SUPER DIG: 95km/h 이상 스파이크를 PERFECT로 받아낸 순간(연출만, 판정과 무관)
  var DIG_KMH = 95, DIG_MS = 1400, DIG_PRE = 320;
  // SMASH 착지: 새 디자인이 기본(주소 뒤에 ?smash=old 를 붙이면 예전 버전으로 볼 수 있어요)
  var SMASH_V2 = !(typeof location !== 'undefined' && /[?&]smash=old/.test(location.search));
  var MEGA_SHAKE_MS = 420;
  // 새 스파이크 모션(긴 팔다리·온몸 동작) + 킬 블록 히트스탑: 기본으로 켜져 있어요(주소 뒤에 ?fx=old 를 붙이면 예전 버전)
  var FX_V3 = !(typeof location !== 'undefined' && /[?&]fx=old/.test(location.search));
  var KB_MS = 1300, KB_ZOOM = 1.3;
  var KB_STOP = { hold: 9, ease: 70, factor: 0.05 };   // 킬 블록: 재생 시간 9ms를 0.05배로(실제 약 0.18초 멈칫) → 70ms 동안 원래 속도로
  var HIT_STOP = { hold: 4, ease: 40, factor: 0.12, kmh: 80 };
  // 캐논 스파이크 컷신('캐논 스파이크' 특성의 능력): 특성 보유 WS의 강스파이크(85km/h 이상) 득점 중 약 45%에서,
  // 때리기 직전 90ms(경기 시간)를 0.045배로 늘려 약 2초 동안 컷인 연출. 경기 결과와 무관한 화면 연출이에요.
  var CANNON = { kmh: 85, p: 0.45, pre: 90, slow: 0.045, after: 650 }; // 강한 스파이크 타격: 아주 짧은 멈칫
  var CHARGE_MS = 420; // 스파이크 직전 기 모으기 연출 시간
  var IMPACT_MS = 700; // 착지 충격파·접촉 스파크 지속 시간
  var SHAKE_MS = 240; // 화면 흔들림 지속 시간
  var MO_BANNER_MS = 1600; // 기세가 붙거나 끊긴 순간 큰 문구 표시 시간
  var CB_BANNER_MS = 2000; // 역전의 흐름이 생긴 순간 큰 문구 표시 시간
  var DUMP_MS = 1300; // 세터 페인트 문구 표시 시간
  var TIMEOUT_MS = 2600; // 작전 타임 배너 표시 시간(v8)

  // v15·v16 액티브 스킬 연출: 발동 이름표(작은 알약) 표시 시간(3스텝/4스텝), 스카이 스파이크 점프(보통 스파이크 점프 1.8의 약 2배)
  var TAG_MS3 = 1000, TAG_MS4 = 1200;
  // 쿨타임 표시용 기본값(match_start의 trait에 cdMs·firstMs·durationMs가 없는 예전 기록용). balance.js traits와 같은 값이에요.
  var SKILL_CAT = { hunter: { first: 10000, cd: 30000 }, sky_spike: { first: 30000, cd: 100000 }, zero_tempo: { first: 15000, cd: 60000 }, absolute_guard: { first: 15000, cd: 45000 }, last_stand: { first: 0, cd: 30000, dur: 10000 } };
  var SKY_JUMP = 3.7, SKY_PRE = 480, SKY_POST = 520;
  var SKILL_ICON = ['①', '②', '③', '④'];
  var SKILL_EN = { sky_spike: 'SKY SPIKE', hunter: 'HUNTER', zero_tempo: 'ZERO TEMPO', absolute_guard: 'ABSOLUTE GUARD', last_stand: 'LAST STAND' };

  var POINT_FX_MS = 900; // 득점 섬광
  var SET_FX_MS = 1400; // 세트 종료 띠

  // 팀 색 조합(경기마다 하나를 고름). 화면 연출만 바꾸고 판정·기록과는 무관해요.
  // c: 밝은 화면에서 쓰는 팀 색(칩 배경), glow: 어두운 경기장에서 쓰는 글자·빛 색, body/rim: 선수 몸통·테두리, ink: 몸통·칩 위 글자색
  var TEAM_THEMES = [
    [{ key: 'blue', label: 'BLUE', batchim: false, c: '#3D7BFF', glow: '#5B93FF', body: '#1C3D8F', rim: '#5B93FF', ink: '#FFFFFF', card: '#2B5BFF' },
     { key: 'red', label: 'RED', batchim: false, c: '#FF4D5E', glow: '#FF5D6C', body: '#7A1C2A', rim: '#FF5D6C', ink: '#FFFFFF', card: '#E5384A' }],
    [{ key: 'black', label: 'BLACK', batchim: true, c: '#17191E', glow: '#B4BCCA', body: '#111317', rim: '#8E97A8', ink: '#FFFFFF', card: '#3A4150' },
     { key: 'white', label: 'WHITE', batchim: false, c: '#F2F4F7', glow: '#FFFFFF', body: '#EEF1F5', rim: '#FFFFFF', ink: '#0B1220', card: '#8E9AB0' }],
    [{ key: 'mint', label: 'MINT', batchim: false, c: '#0FA595', glow: '#2DD4BF', body: '#0B5A52', rim: '#2DD4BF', ink: '#FFFFFF', card: '#0FA595' },
     { key: 'orange', label: 'ORANGE', batchim: false, c: '#F2701C', glow: '#FB923C', body: '#87380B', rim: '#FB923C', ink: '#FFFFFF', card: '#F2701C' }]
  ];
  // 경기 id로 색 조합을 고릅니다. 같은 경기는 누가 언제 봐도 같은 색이에요.
  function teamTheme(seed) {
    var h = 2166136261, str = String(seed || '');
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var pair = TEAM_THEMES[h % TEAM_THEMES.length];
    return (h >>> 4) & 1 ? [pair[1], pair[0]] : [pair[0], pair[1]];
  }
  // 서버 기록의 'BLUE가', 'RED의' 같은 팀 이름을 이 경기 색 이름으로 바꿔요(받침에 맞춰 조사도).
  function relabel(text, th) {
    if (!th) return text;
    return String(text).replace(/\b(BLUE|RED)\b(가)?/g, function (m, lab, ga) {
      var t = th[lab === 'BLUE' ? 0 : 1];
      return t.label + (ga ? (t.batchim ? '이' : '가') : '');
    });
  }

  function lastIdx(arr, t) { // t 이하인 마지막 항목의 인덱스(없으면 -1)
    var lo = 0, hi = arr.length - 1, ans = -1;
    while (lo <= hi) {
      var mid = (lo + hi) >> 1;
      if (arr[mid].t <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return ans;
  }
  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  /* ---------- 이벤트를 시간으로 찾기 쉽게 정리 ---------- */
  function Replay(events) {
    var self = this;
    this.events = events;
    this.start = events[0];
    this.end = events[events.length - 1];
    this.court = this.start.court;
    this.teams = this.start.teams;
    this.players = {};
    this.moves = {};
    this.hpRecs = {};
    this.balls = [];
    this.scoreRecs = [{ t: 0, score: [0, 0], set: 1, server: 0 }];
    this.setEnds = [];
    this.logs = [];
    this.touches = [];
    this.effects = []; this.saves = []; this.snipes = [];
    this.points = [];
    this.momentum = []; // 기세(연속 득점) 이벤트
    this.comebacks = []; // 역전의 흐름 이벤트
    this.timeouts = []; // 작전 타임(v8)
    this.tactics = this.start.tactics || null; // 팀 전술 [{key,label}, ...] (예전 경기엔 없음)
    this.durationMs = 0;

    this.teams.forEach(function (tm, ti) {
      tm.players.forEach(function (p) {
        self.players[p.id] = { id: p.id, pos: p.pos, team: ti, x0: p.x, hpMax: p.hpMax, stats: p.stats, trait: p.trait || null };
        self.moves[p.id] = [];
        self.hpRecs[p.id] = [{ t: 0, hp: p.hpMax }];
      });
    });

    events.forEach(function (e) {
      switch (e.type) {
        case 'move': self.moves[e.p].push(e); break;
        case 'hp_all':
          Object.keys(e.hp).forEach(function (id) { self.hpRecs[id].push({ t: e.t, hp: e.hp[id] }); });
          break;
        case 'touch':
          self.touches.push(e);
          if (e.action === 'receive' && e.hp != null) self.hpRecs[e.p].push({ t: e.t, hp: e.hp });
          break;
        case 'ball': self.balls.push(e); break;
        case 'set_start': self.scoreRecs.push({ t: e.t, score: [0, 0], set: e.set, server: null }); break;
        case 'rally_start': self.scoreRecs.push({ t: e.t, score: e.score, set: null, server: e.server }); break;
        case 'point': self.scoreRecs.push({ t: e.t, score: e.score, set: null, server: null }); self.points.push(e); break;
        case 'set_end': self.setEnds.push(e); break;
        case 'log': self.logs.push(e); break;
        case 'effect': if (e.kind === 'save') self.saves.push(e); else if (e.kind === 'sniper') self.snipes.push(e); else self.effects.push(e); break; // save(v10): 관통 3~4단계 극적 세이브는 따로 연출
        case 'momentum': self.momentum.push(e); break;
        case 'comeback': self.comebacks.push(e); break;
        case 'timeout': self.timeouts.push(e); break;
        case 'match_end': self.durationMs = e.t; self.winner = e.winner; self.finalSets = e.sets; self.setScores = e.setScores; self.mvp = e.mvp || null; self.highlights = e.highlights || null; break;
        default:
      }
    });
    if (!this.durationMs) this.durationMs = this.end.t;

    // 스파이크 공이 끝나는 지점(바닥 착지 또는 수비 접촉): 착지 충격파·접촉 스파크 연출용
    var kmhAt = {};
    this.touches.forEach(function (e) { if (e.action === 'spike' && e.kmh != null) kmhAt[e.t] = e.kmh; });
    this.spikeImpacts = [];
    this.balls.forEach(function (b) {
      if (b.kind !== 'spike' || (b.end !== 'ground' && b.end !== 'contact')) return;
      var tau = b.ms / 1000;
      self.spikeImpacts.push({
        t: b.t + b.ms, x: b.x0 + b.vx * tau, y: Math.max(0, b.y0 + b.vy * tau - 0.5 * G * tau * tau),
        ground: b.end === 'ground', kmh: kmhAt[b.t] != null ? kmhAt[b.t] : 60, dir: b.vx >= 0 ? 1 : -1
      });
    });
    // 슬라이딩 방향: 그 리시브 직전의 이동 방향(없으면 네트 쪽)
    this.touches.forEach(function (e) {
      if (!e.slide) return;
      var mv = self.moves[e.p] || [], mi = lastIdx(mv, e.t);
      if (mi >= 0 && Math.abs(mv[mi].x1 - mv[mi].x0) > 0.05) e.slideDir = mv[mi].x1 > mv[mi].x0 ? 1 : -1;
    });
    // 초강력 스파이크: 110km/h 이상, 상대 코트 안 바닥에 떨어진 경우
    var court = this.court;
    this.megaImpacts = this.spikeImpacts.filter(function (im) {
      var inOpp = im.dir > 0 ? (im.x > court.netX && im.x <= court.length) : (im.x < court.netX && im.x >= 0);
      im.mega = im.ground && im.kmh >= MEGA_KMH && inOpp;
      return im.mega;
    });

    // ---- 상황별 연출 신호(경기 기록에서 계산만 할 뿐, 판정과 무관) ----
    // ace: 서브로 바로 득점 / rally: 18번 이상 주고받은 끝의 득점 / saved: 상대 세트·매치 포인트를 막아냄 / deuce: 9:9 이후 동점
    var R1 = this.start.rules || {}, need1 = R1.setPoints || 10, stw1 = R1.setsToWin || 1;
    this.cues = []; var nT = 0, sc1 = [0, 0], setsW = [0, 0];
    events.forEach(function (e) {
      if (e.type === 'set_start') sc1 = [0, 0];
      else if (e.type === 'set_end') setsW = e.sets || setsW;
      else if (e.type === 'rally_start') {
        nT = 0; sc1 = e.score || sc1;
        if (sc1[0] === sc1[1] && sc1[0] >= need1 - 1) {
          var lc = self.cues[self.cues.length - 1];
          if (lc && e.t - lc.t < CUE_MS + 500) lc.deuce = true; // 바로 앞 배너(위기 탈출 등)에 '듀스'를 붙여 겹치지 않게
          else self.cues.push({ t: e.t, kind: 'deuce', score: sc1.slice() });
        }
      } else if (e.type === 'touch') nT++;
      else if (e.type === 'point') {
        var gp = null;
        [0, 1].forEach(function (k) { var a = sc1[k] + 1, b = sc1[1 - k]; if (a >= need1 && a - b >= 2) gp = { team: k, match: setsW[k] + 1 >= stw1 }; });
        if (gp && gp.team !== e.team) self.cues.push({ t: e.t, kind: 'saved', team: e.team, match: gp.match });
        else if (e.reason === 'reception_fail' && nT <= 2) self.cues.push({ t: e.t, kind: 'ace', team: e.team });
        else if (nT >= LONG_RALLY) self.cues.push({ t: e.t, kind: 'rally', team: e.team, n: nT });
        sc1 = e.score || sc1;
      }
    });
    // 네트에 걸린 공(그물 흔들림), 체력이 바닥난 순간(DOWN), 경기를 끝내는 마지막 득점(슬로우 모션)
    this.netHits = this.balls.filter(function (b) { return b.end === 'net'; }).map(function (b) {
      var tau = b.ms / 1000; return { t: b.t + b.ms, y: Math.max(0.2, b.y0 + b.vy * tau - 0.5 * G * tau * tau), dir: b.vx >= 0 ? 1 : -1 };
    });
    this.downs = [];
    Object.keys(this.hpRecs).forEach(function (id) {
      var hr = self.hpRecs[id];
      for (var i = 1; i < hr.length; i++) if (hr[i - 1].hp > 0.05 && hr[i].hp <= 0.05) self.downs.push({ t: hr[i].t, p: id });
    });
    this.downs.sort(function (a, b) { return a.t - b.t; });
    // 초강력 스파이크(SMASH)와 같은 순간이면 배너는 SMASH가 끝난 뒤에 띄워요
    this.cues.forEach(function (q) { self.megaImpacts.forEach(function (m) { if (q.t >= m.t - 200 && q.t < m.t + MEGA_IMPACT_MS) q.t = m.t + MEGA_IMPACT_MS - 150; }); });
    this.cues.sort(function (a, b) { return a.t - b.t; });
    // SUPER DIG 찾기: 바로 앞 스파이크가 95km/h 이상이고 리시브 등급이 perfect
    this.superDigs = [];
    var lastSp = null;
    this.touches.forEach(function (e) {
      if (e.action === 'spike') { lastSp = e; return; }
      if (e.action === 'receive' && lastSp && e.t - lastSp.t < 1500 && lastSp.kmh >= DIG_KMH && e.grade === 'perfect' && self.players[e.p]) {
        self.superDigs.push({ t: e.t, p: e.p, kmh: lastSp.kmh, team: self.players[e.p].team, x: self.playerX(e.p, e.t), dig: true });
      }
      lastSp = null;
    });
    // 극적인 세이브(관통 3~4단계 공을 받아 냄): SUPER DIG와 같은 자리에서 더 강하게. 같은 리시브면 세이브가 우선
    this.saves.forEach(function (e) {
      if (!self.players[e.p]) return;
      self.superDigs = self.superDigs.filter(function (d) { return !(d.p === e.p && Math.abs(d.t - e.t) < 50); });
      self.superDigs.push({ t: e.t, p: e.p, team: self.players[e.p].team, x: self.playerX(e.p, e.t), dig: true, save: true, stage: e.stage });
    });
    this.superDigs.sort(function (a, b) { return a.t - b.t; });
    this.spots = this.megaImpacts.slice(); // 슬로우 모션·확대가 걸리는 순간들(SUPER DIG·SAVE는 슬로우 대신 히트스탑)
    // 킬 블록·강타 순간(히트스탑 연출용)
    this.killBlocks = []; this.hardHits = [];
    this.touches.forEach(function (e) {
      if (e.action === 'block' && e.result === 'stuff' && self.players[e.p]) self.killBlocks.push({ t: e.t, p: e.p, team: self.players[e.p].team });
      if (e.action === 'spike' && e.kmh >= HIT_STOP.kmh) self.hardHits.push(e.t);
    });
    this.finalPoint = this.winner != null && this.points.length ? this.points[this.points.length - 1] : null;
    // 캐논 스파이크 컷신이 나오는 스파이크(누가 봐도 같도록 시각으로 정한 고정 난수)
    this.cannons = [];
    this.touches.forEach(function (e) {
      var P = self.players[e.p];
      if (e.action !== 'spike' || e.quick || !P || !P.trait || P.trait.key !== 'cannon' || !(e.kmh >= CANNON.kmh)) return; // 오픈 강스파이크만
      var b = null; for (var i = 0; i < self.balls.length; i++) if (self.balls[i].kind === 'spike' && Math.abs(self.balls[i].t - e.t) < 5) { b = self.balls[i]; break; }
      if (!b || b.end !== 'ground') return; // 득점으로 꽂힌 공만
      var r = Math.sin(e.t * 12.9898 + (e.seq || 0) * 78.233) * 43758.5453; r -= Math.floor(r);
      var cpt = null; for (var ci = 0; ci < self.points.length; ci++) if (self.points[ci].t > e.t) { cpt = self.points[ci]; break; }
      if (r < CANNON.p) self.cannons.push({ t: e.t, p: e.p, team: P.team, kmh: e.kmh, pos: P.pos, kind: 'cannon', finT: cpt ? cpt.t : null, landX: b.x0 + b.vx * b.ms / 1000 });
    });
    // 서브 마스터 컷신: '서브 마스터' 특성 선수가 스파이크 서브로 서브 에이스(받기 실패로 바로 득점)를 하면 항상
    this.touches.forEach(function (e, idx) {
      var P = self.players[e.p];
      if (e.action !== 'serve' || e.serveType !== 'spike' || !P || !P.trait || P.trait.key !== 'server') return;
      var pt = null; for (var i = 0; i < self.points.length; i++) if (self.points[i].t > e.t) { pt = self.points[i]; break; }
      if (!pt || pt.team !== P.team || pt.reason !== 'reception_fail') return;
      var between = 0; for (var j = idx + 1; j < self.touches.length && self.touches[j].t <= pt.t; j++) between++;
      if (between > 1) return;
      self.cannons.push({ t: e.t, p: e.p, team: P.team, kmh: e.kmh, pos: P.pos, kind: 'ace', finT: pt.t });
    });
    // 윙스파이커 특성 컷신: 파괴자(강타 득점)·스나이퍼(오픈 득점)·클러치(세트 막판 득점)
    function ptAfter(t) { for (var i = 0; i < self.points.length; i++) if (self.points[i].t > t) return self.points[i]; return null; }
    function spikeBall(e) { for (var i = 0; i < self.balls.length; i++) if (self.balls[i].kind === 'spike' && Math.abs(self.balls[i].t - e.t) < 5) return self.balls[i]; return null; }
    function roll(e, salt) { var r = Math.sin(e.t * 12.9898 + (e.seq || 0) * 78.233 + salt * 3.17) * 43758.5453; return r - Math.floor(r); }
    function scoreBefore(t) {
      var last = null; for (var i = 0; i < self.points.length && self.points[i].t < t; i++) last = self.points[i];
      if (!last) return [0, 0];
      for (var j = 0; j < self.setEnds.length; j++) if (self.setEnds[j].t >= last.t && self.setEnds[j].t < t) return [0, 0];
      return last.score || [0, 0];
    }
    this.touches.forEach(function (e, idx) {
      var P = self.players[e.p], key = P && P.trait && P.trait.key; if (!key) return;
      var base = { t: e.t, p: e.p, team: P.team, kmh: e.kmh, pos: P.pos };
      function add(kind, extra) { var o = { kind: kind }; for (var a in base) o[a] = base[a]; for (var b2 in extra) o[b2] = extra[b2]; self.cannons.push(o); }
      if (e.action === 'spike' && (key === 'blaster' || key === 'clutch')) {
        var b = spikeBall(e), pt = ptAfter(e.t); if (!b || b.end !== 'ground' || !pt || pt.team !== P.team) return;
        var land = { finT: pt.t, landX: b.x0 + b.vx * b.ms / 1000 };
        if (key === 'blaster' && e.strong && roll(e, 1) < 0.5) add('blaster', land);
        if (key === 'clutch') { var sc = scoreBefore(e.t); if (Math.max(sc[0], sc[1]) >= 7 && roll(e, 3) < 0.5) add('clutch', land); }
      }
    });
    // 스나이퍼(v14 리워크): 체력이 가장 낮은 상대가 받을 때 리시브 무시가 발동하면(엔진 effect 'sniper') 항상 컷신.
    //   스파이크 직전에 조준경이 그 선수에게 좁혀지며 LOCK ON → 받는 순간 BULLSEYE!
    this.snipes.forEach(function (ev) {
      var P = self.players[ev.by]; if (!P) return;
      var sp = null; for (var i = self.touches.length - 1; i >= 0; i--) { var e = self.touches[i]; if (e.t <= ev.t && e.p === ev.by && e.action === 'spike') { sp = e; break; } }
      if (!sp || ev.t - sp.t > 3000) return;
      self.cannons.push({ t: sp.t, p: ev.by, team: P.team, kmh: sp.kmh, pos: P.pos, kind: 'sniper', target: ev.p, finT: ev.t, landX: self.playerX(ev.p, ev.t), must: true });
    });
    this.cannons.sort(function (a, b) { return a.t - b.t; });
    // 컷신이 너무 잦지 않게: 앞 컷신이 끝나고 3초 안의 것은 빼요
    var lastEnd = -1e9; this.cannons = this.cannons.filter(function (c) { if (!c.must && c.kind !== 'ace' && c.t - CANNON.pre < lastEnd + 3000) return false; lastEnd = Math.max(c.t + CANNON.after, (c.finT || 0) + 1500); return true; });

    // ---- v15 신규 3·4스텝 특성 연출(skill 이벤트 + 접촉의 skill 표시) ----
    // 전부 이벤트 시각에서만 계산해요. 그래서 배속·되감기·탐색을 해도 같은 시각엔 같은 그림이에요.
    var skEvs = events.filter(function (e) { return e.type === 'skill'; }).sort(function (a, b) { return a.t - b.t; });
    this.cutins = skEvs.filter(function (e) { return e.phase === 'use' || (e.key === 'last_stand' && e.phase === 'on'); }); // 발동 이름표용(이름은 예전 컷인에서 그대로)
    this.lastStands = [];
    this.skUse = {}; // 선수별 발동 기록(HUD 쿨타임용): [{ t, off }] (off는 최후의 저항이 끝나는 시각)
    this._hud = {};
    var openLs = {};
    skEvs.forEach(function (e) {
      if (e.phase === 'use' || (e.key === 'last_stand' && e.phase === 'on')) (self.skUse[e.pid] = self.skUse[e.pid] || []).push({ t: e.t, off: e.phase === 'on' ? Infinity : e.t });
      if (e.key !== 'last_stand') return;
      if (e.phase === 'on') { var w = { p: e.pid, team: e.team, t0: e.t, t1: Infinity }; openLs[e.pid] = w; self.lastStands.push(w); }
      else if (openLs[e.pid]) { openLs[e.pid].t1 = e.t; openLs[e.pid] = null; var ul = self.skUse[e.pid]; if (ul && ul.length) ul[ul.length - 1].off = e.t; }
    });
    this.skies = []; this.guards = []; this.hunts = []; this.zeroTempos = [];
    skEvs.forEach(function (e) {
      if (e.key !== 'hunter' || e.phase !== 'use' || !self.players[e.pid]) return;
      var hit = null;
      for (var i = 0; i < self.touches.length; i++) { var tc = self.touches[i]; if (tc.t >= e.t && tc.t - e.t < 2500 && tc.p === e.pid && tc.action === 'spike') { hit = tc; break; } }
      var hb = hit ? spikeBall(hit) : null;
      self.hunts.push({ t0: e.t, hitT: hit ? hit.t : null, p: e.pid, team: self.players[e.pid].team, target: e.target, t1: hb ? hb.t + hb.ms + 250 : hit ? hit.t + 1200 : e.t + 2500 });
    });
    this.touches.forEach(function (e, idx) {
      var P = self.players[e.p]; if (!e.skill || !P) return;
      if (e.skill === 'sky_spike' && e.action === 'spike') {
        var sb = spikeBall(e);
        self.skies.push({ t: e.t, p: e.p, team: P.team, h: e.jump || 7.4, landT: sb ? sb.t + sb.ms : e.t + 300, landX: sb ? sb.x0 + sb.vx * sb.ms / 1000 : null, ground: !!(sb && sb.end === 'ground') });
      } else if (e.skill === 'absolute_guard' && e.action === 'receive') {
        var lb = '절대 방어';
        for (var i = 0; i < skEvs.length; i++) if (skEvs[i].key === 'absolute_guard' && skEvs[i].pid === e.p && skEvs[i].t <= e.t && e.t - skEvs[i].t < 1500) lb = skEvs[i].label || lb;
        self.guards.push({ t: e.t, p: e.p, team: P.team, label: lb });
      } else if (e.skill === 'zero_tempo' && e.action === 'set') {
        var zh = null; for (var j = idx + 1; j < self.touches.length && j < idx + 4; j++) if (self.touches[j].action === 'spike') { zh = self.touches[j]; break; }
        var zb = zh ? spikeBall(zh) : null;
        self.zeroTempos.push({ setT: e.t, hitT: zh ? zh.t : e.t + 500, endT: zb ? zb.t + zb.ms : (zh ? zh.t : e.t) + 500, setter: e.p, p: zh ? zh.p : null, team: P.team });
      }
    });
  }
  // 신규 특성 연출 상태(그 시각에 해당하는 것만 담아요. 없으면 null)
  Replay.prototype.skillFx = function (t) {
    var o = null, i, n;
    var ci = lastIdx(this.cutins, t); // 발동 이름표(작은 알약): 최근 몇 개만
    for (i = ci; i >= 0 && i > ci - 3; i--) { var cu = this.cutins[i], dur = cu.step >= 4 ? TAG_MS4 : TAG_MS3; if (t - cu.t < dur) { o = o || {}; (o.tags = o.tags || []).push({ key: cu.key, team: cu.team, pid: cu.pid, label: cu.label, step: cu.step, age: t - cu.t, dur: dur }); } }
    for (i = 0, n = this.skies.length; i < n; i++) { var a = this.skies[i]; if (t >= a.t - 800 && t < a.landT + 900) { o = o || {}; o.sky = { a: a, d: t - a.t }; break; } }
    for (i = 0, n = this.zeroTempos.length; i < n; i++) { var z = this.zeroTempos[i]; if (t >= z.setT - 80 && t < z.endT + 500) { o = o || {}; o.zt = { z: z, d: t - z.setT }; break; } }
    for (i = 0, n = this.guards.length; i < n; i++) { var g = this.guards[i]; if (t >= g.t - 350 && t < g.t + 1100) { o = o || {}; o.guard = { g: g, d: t - g.t }; break; } }
    for (i = 0, n = this.hunts.length; i < n; i++) { var h = this.hunts[i]; if (t >= h.t0 && t < h.t1) { o = o || {}; (o.hunts = o.hunts || []).push({ h: h, age: t - h.t0 }); } }
    for (i = 0, n = this.lastStands.length; i < n; i++) { var w = this.lastStands[i]; if (t >= w.t0 && t < w.t1) { o = o || {}; (o.ls = o.ls || []).push({ p: w.p, team: w.team, age: t - w.t0, rem: w.t1 - t }); } }
    return o;
  };
  // 쿨타임·상태 정보(HUD 칩용). 재생 시각 t만으로 정해져서 되감기·배속·탐색에도 같은 값이에요.
  //   반환(선수마다 같은 객체를 재사용): { key, step, state: 'cd'|'ready'|'on', rem(남은 ms), frac(쿨타임 진행 0→1, 발동 중엔 남은 비율 1→0), flash(0~1, 발동 직후 1→0), cd, first, dur }
  Replay.prototype.skillInfo = function (pid) {
    var P = this.players[pid], T = P && P.trait; if (!T) return null;
    var cat = SKILL_CAT[T.key] || {}, cd = T.cdMs != null ? T.cdMs : cat.cd;
    if (!(cd > 0)) return null;
    return { key: T.key, label: T.label, step: T.step, kind: T.kind, cd: cd, first: T.firstMs != null ? T.firstMs : (cat.first || 0), dur: T.durationMs != null ? T.durationMs : (cat.dur || 0) };
  };
  Replay.prototype.skillHud = function (pid, t) {
    var o = this._hud[pid];
    if (o === undefined) { var inf = this.skillInfo(pid); o = this._hud[pid] = inf ? { key: inf.key, label: inf.label, step: inf.step, cd: inf.cd, first: inf.first, dur: inf.dur, state: 'cd', rem: 0, frac: 0, flash: 0 } : null; }
    if (!o) return null;
    var ev = this.skUse[pid] || [], i = lastIdx(ev, t), start = 0, readyAt = o.first, age = Infinity, u = null;
    if (i >= 0) { u = ev[i]; start = u.t; readyAt = u.t + o.cd; age = t - u.t; }
    o.flash = age < 700 ? 1 - age / 700 : 0;
    if (u && o.dur > 0 && t < u.off) { o.state = 'on'; o.rem = u.off - t; o.frac = clamp(o.rem / o.dur, 0, 1); return o; }
    var tt = t < 0 ? 0 : t, rem = readyAt - tt;
    if (rem > 0) { o.state = 'cd'; o.rem = rem; o.frac = clamp(1 - rem / Math.max(1, readyAt - start), 0, 1); } else { o.state = 'ready'; o.rem = 0; o.frac = 1; }
    return o;
  };
  Replay.prototype.cannonAt = function (t) {
    for (var i = 0; i < this.cannons.length; i++) { var c = this.cannons[i]; if (t >= c.t - CANNON.pre && t < Math.max(c.t + CANNON.after, c.finT != null ? c.finT + 1500 : 0)) return c; }
    return null;
  };

  function smooth(a) { a = clamp(a, 0, 1); return a * a * (3 - 2 * a); }
  // 가장 가까운 초강력 스파이크 착지(앞뒤 1.5초 안)
  Replay.prototype.megaNear = function (t) {
    var best = null;
    for (var i = 0; i < this.spots.length; i++) {
      var m = this.spots[i];
      if (Math.abs(t - m.t) < 1500 && (!best || Math.abs(t - m.t) < Math.abs(t - best.t))) best = m;
    }
    return best;
  };
  // 재생 속도 배율(1 = 보통). 초강력 스파이크 착지 전후에 슬로우 모션.
  // 히트스탑(?fx=new): 킬 블록·강한 스파이크 순간 화면이 '멈칫'
  function stopK(d, S) { if (d < 0 || d > S.hold + S.ease) return 1; return d < S.hold ? S.factor : S.factor + (1 - S.factor) * smooth((d - S.hold) / S.ease); }
  Replay.prototype.killBlockAt = function (t) {
    for (var i = 0; i < this.killBlocks.length; i++) { var k = this.killBlocks[i]; if (t - k.t >= -60 && t - k.t < KB_MS) return k; }
    return null;
  };
  Replay.prototype.slowAt = function (t) {
    var base = this.slowBase(t);
    if (!FX_V3) return base;
    var kb = this.killBlockAt(t), hs = kb ? stopK(t - kb.t, KB_STOP) : 1;
    for (var di = 0; di < this.superDigs.length; di++) { var dd = t - this.superDigs[di].t; if (dd >= 0 && dd < 100) hs = Math.min(hs, stopK(dd, KB_STOP)); } // SUPER DIG·SAVE: 받는 순간 멈칫
    for (var i = 0; i < this.hardHits.length; i++) { var d = t - this.hardHits[i]; if (d >= 0 && d < 60) hs = Math.min(hs, stopK(d, HIT_STOP)); }
    var cn = this.cannonAt(t); if (cn) { var dc = t - cn.t; if (dc < 0) hs = Math.min(hs, dc < -CANNON.pre + 6 ? 0.25 : CANNON.slow); } // 캐논 컷신: 때리기 직전 시간을 늘림
    return Math.min(base, hs);
  };
  Replay.prototype.slowBase = function (t) {
    var fp = this.finalPoint, fs = 1;
    if (fp) { // 경기를 끝내는 마지막 공: 떨어지기 직전부터 느리게
      var dF = t - fp.t, F = FINAL_SLOW;
      if (dF >= F.from && dF <= F.to) fs = 1 + (F.factor - 1) * Math.min(smooth((dF - F.from) / F.ease), smooth((F.to - dF) / F.ease));
    }
    var m = this.megaNear(t);
    if (!m) return fs;
    var d = t - m.t, S = MEGA_SLOW;
    if (d < S.from || d > S.to) return fs;
    var k = Math.min(smooth((d - S.from) / S.ease), smooth((S.to - d) / S.ease));
    return Math.min(fs, 1 + (S.factor - 1) * k);
  };
  // 카메라(배율 z, 초점 x·y는 m 단위). 착지 직전에 공 쪽으로 확대했다가 잠시 뒤 원래대로.
  Replay.prototype.cameraAt = function (t) {
    var m = this.megaNear(t), none = { z: 1, x: 0, y: 0 };
    if (!m && FX_V3) { // 킬 블록: 네트 위 막은 자리로 짧게 '펀치' 확대
      var kb = this.killBlockAt(t);
      if (kb) {
        var dk = t - kb.t, kk = dk < 30 ? smooth((dk + 60) / 90) : 1 - smooth((dk - 380) / 420);
        if (kk > 0) return { z: 1 + (KB_ZOOM - 1) * kk, x: this.court.netX, y: this.court.netHeight * 0.75 };
      }
    }
    if (!m) return none;
    var d = t - m.t, Cm = MEGA_CAM, k;
    if (d < Cm.inStart || d > Cm.outEnd) return none;
    if (d < Cm.inEnd) k = smooth((d - Cm.inStart) / (Cm.inEnd - Cm.inStart));
    else if (d <= Cm.outStart) k = 1;
    else k = 1 - smooth((d - Cm.outStart) / (Cm.outEnd - Cm.outStart));
    // 초점: 확대 중엔 날아오는 공을 따라가다가 착지 지점에 멈춥니다.
    var b = d < 0 ? this.ballAt(t) : null, fx = m.x, fy = 0.9;
    if (b && b.vis) { var f = smooth((d - Cm.inStart) / (-Cm.inStart)); fx = b.x + (m.x - b.x) * f; fy = Math.max(0.9, b.y * (1 - f) + 0.9 * f); }
    return { z: 1 + (MEGA_ZOOM - 1) * k, x: fx, y: fy };
  };

  Replay.prototype.playerX = function (id, t) {
    var mv = this.moves[id], i = lastIdx(mv, t);
    if (i < 0) return this.players[id].x0;
    var m = mv[i];
    if (t >= m.t + m.ms || m.ms <= 0) return m.x1;
    return m.x0 + (m.x1 - m.x0) * ((t - m.t) / m.ms);
  };

  // 속공 묶음(빠른 토스 → 같은 공격의 스파이크). 연출 전용으로 처음 한 번만 만들어 둡니다.
  Replay.prototype.quickAt = function (t) {
    if (!this._quicks) {
      var q = [], T = this.touches;
      for (var i = 0; i < T.length; i++) if (T[i].action === 'set' && T[i].quick) {
        for (var j = i + 1; j < T.length && j < i + 4; j++) if (T[j].action === 'spike') { q.push({ setT: T[i].t, hitT: T[j].t, setter: T[i].p, p: T[j].p }); break; }
      }
      this._quicks = q;
    }
    for (var k = 0; k < this._quicks.length; k++) {
      var e = this._quicks[k];
      if (t >= e.setT - 40 && t < e.hitT + 700) return { p: e.p, setter: e.setter, setAge: t - e.setT, hitAge: t - e.hitT, dur: e.hitT - e.setT };
    }
    return null;
  };

  Replay.prototype.serveTypeAt = function (t) {
    if (!this._serveTypes) { var m = {}; this.touches.forEach(function (e) { if (e.action === 'serve') m[e.t] = e.serveType || ''; }); this._serveTypes = m; }
    return this._serveTypes[t];
  };
  // 서버가 엔드라인 뒤로 물러서는 거리(m, 화면 연출). 스파이크 서브: 멀리 물러났다가 도움닫기 → 점프,
  // 플로터: 조금 물러났다가 한 걸음 내딛기, 스탠딩: 제자리.
  function serveBack(type, d) {
    // v10부터 엔진이 서브 종류별 서는 자리를 정해요(스탠딩 0.6m·플로터 1.8m·스파이크 3m 뒤). 화면은 스파이크 서브의 짧은 도움닫기만 더해요.
    var B = type === 'spike' ? (FX_V3 ? 0.8 : 0.55) : 0;
    if (!B || d < -1600 || d >= 0) return 0;
    var runFrom = type === 'spike' ? (FX_V3 ? -640 : -620) : -380, runMs = type === 'spike' ? (FX_V3 ? 250 : 500) : 300;
    if (d < -1300) return B * smooth((d + 1600) / 300);
    if (d < runFrom) return B;
    return B * (1 - smooth(Math.min(1, (d - runFrom) / runMs)));
  }

  Replay.prototype.ballAt = function (t) {
    var balls = this.balls, i = lastIdx(balls, t), next = balls[i + 1];
    // 서브 직전 공 올리기
    if (next && next.kind === 'serve' && t >= next.t - 650) {
      var f = clamp((t - (next.t - 650)) / 650, 0, 1);
      // 서브 종류별 토스: 스파이크 서브는 뒤에서 높고 길게 앞으로, 플로터는 낮게 살짝 앞으로, 스탠딩은 제자리에서 짧게
      var sty = this.serveTypeAt(next.t), sdir = next.vx >= 0 ? 1 : -1, y1 = next.y0 || 3.1;
      var tb = sty === 'spike' ? 0.45 : sty === 'float' ? 0.25 : 0, tH = sty === 'spike' ? 2.4 : sty === 'float' ? 1.0 : 0.7;
      return { x: next.x0 - sdir * tb * (1 - f), y: 2.0 + (y1 - 2.0) * f + tH * Math.sin(Math.PI * f), vis: true, kind: 'toss' };
    }
    if (i < 0) return { vis: false };
    var s = balls[i], tau = (t - s.t) / 1000, endTau = s.ms / 1000;
    if (tau <= endTau) {
      return { x: s.x0 + s.vx * tau, y: Math.max(0, s.y0 + s.vy * tau - 0.5 * G * tau * tau), vis: true, kind: s.kind, speed: Math.hypot(s.vx, s.vy - G * tau) };
    }
    var ex = s.x0 + s.vx * endTau, ey = Math.max(0, s.y0 + s.vy * endTau - 0.5 * G * endTau * endTau), over = t - (s.t + s.ms);
    if (s.end === 'ground') return over < 900 ? { x: ex, y: 0, vis: true, kind: s.kind } : { vis: false };
    if (s.end === 'net') {
      var fall = (over / 1000), y = Math.max(0, ey - 0.5 * G * fall * fall);
      return over < 1400 ? { x: ex, y: y, vis: true, kind: s.kind } : { vis: false };
    }
    return over < 600 ? { x: ex, y: ey, vis: true, kind: s.kind } : { vis: false };
  };

  // 체력 막대 표시값(연출용, 실제 체력 기록은 그대로). 맞으면 앞 막대가 0.14초 만에 툭 떨어지고,
  // 뒤에 남은 밝은 '잔상' 막대가 잠깐 버티다가(0.38초) 부드럽게 따라 내려와요. 회복은 천천히 차올라요.
  var HP_DROP_MS = 140, HP_HOLD_MS = 380, HP_DRAIN_MS = 520, HP_HIT_MS = 260, DMG_SHOW_MS = 800;
  Replay.prototype.hpView = function (id, t) {
    var hr = this.hpRecs[id], i = lastIdx(hr, t);
    if (i < 0) { var mx = this.players[id].hpMax; return { front: mx, ghost: mx, hit: 0, loss: 0, dt: Infinity }; }
    var cur = hr[i].hp, j = i;
    while (j > 0 && Math.abs(hr[j - 1].hp - cur) < 0.01) j--; // 값이 바뀐 마지막 순간
    if (j === 0) return { front: cur, ghost: cur, hit: 0, loss: 0, dt: Infinity };
    var prev = hr[j - 1].hp, dt = t - hr[j].t;
    if (cur >= prev) { var v = prev + (cur - prev) * smooth(dt / 300); return { front: v, ghost: v, hit: 0, loss: 0, dt: dt }; }
    var kf = 1 - Math.pow(1 - clamp(dt / HP_DROP_MS, 0, 1), 3);
    var kg = dt < HP_HOLD_MS ? 0 : smooth((dt - HP_HOLD_MS) / HP_DRAIN_MS);
    return { front: prev + (cur - prev) * kf, ghost: prev + (cur - prev) * kg, hit: dt < HP_HIT_MS ? 1 - dt / HP_HIT_MS : 0, loss: prev - cur, dt: dt, before: prev };
  };

  // 어떤 시각의 화면 상태를 한꺼번에 계산합니다.
  Replay.prototype.stateAt = function (t) {
    var self = this, st = { t: t, players: {}, ball: this.ballAt(t) };
    Object.keys(this.players).forEach(function (id) {
      var P = self.players[id], hr = self.hpRecs[id], hi = lastIdx(hr, t);
      st.players[id] = { id: id, pos: P.pos, team: P.team, x: self.playerX(id, t), hp: hi >= 0 ? hr[hi].hp : P.hpMax, hpMax: P.hpMax, jump: 0, flash: null };
      st.players[id].hv = self.hpView(id, t);
      st.players[id].vx = (self.playerX(id, t + 40) - self.playerX(id, t - 40)) / 0.08; // 달리기 애니메이션용(m/s)
    });
    // 점프·움찔 모션: 서브/스파이크/토스/리시브 접촉 시각을 기준으로 잠깐 움직입니다.
    var ti = lastIdx(this.touches, t + 700); // 속공 도약(0.65초 전부터)까지 미리 보도록 0.7초 앞까지
    for (var k = ti; k >= 0 && k > ti - 10; k--) {
      var e = this.touches[k], d = t - e.t, pl = st.players[e.p];
      if (!pl) continue;
      // 점프 길이: 속공은 세터가 토스하기 전부터 뛰어올라 있어요(도약 시작을 더 앞당김). 스파이크 점프는 더 높게(v7).
      var jPre = e.quick ? 650 : FX_V3 && e.action === 'serve' && e.serveType === 'spike' ? 410 : 520;
      if (e.skill === 'sky_spike' && e.action === 'spike') { // 스카이 스파이크: 점프 높이 약 2배, 정점이 타격 순간(토스가 올라간 높은 공에 손이 닿게)
        if (d > -SKY_PRE && d < SKY_POST) pl.jump = Math.max(pl.jump, SKY_JUMP * (d < 0 ? Math.sin(Math.PI / 2 * (d + SKY_PRE) / SKY_PRE) : Math.cos(Math.PI / 2 * d / SKY_POST)));
      } else if (e.action === 'block' && d > -380 && d < 260) { // 블로킹: 네트 앞에서 두 손을 뻗고 수직 점프(v8)
        pl.jump = Math.max(pl.jump, 1.2 * Math.sin(Math.PI * clamp((d + 380) / 640, 0, 1)));
      } else if ((e.action === 'spike' || e.action === 'serve' || e.action === 'free' || e.action === 'dump') && d > -jPre && d < 250) {
        // 서브 종류가 기록돼 있으면(게임플레이 업데이트) 스파이크 서브만 높이 뛰고, 플로터는 살짝, 스탠딩은 제자리
        var jk = e.action === 'serve' ? (e.serveType === 'standing' ? 0 : e.serveType === 'float' ? 0.35 : FX_V3 ? 1.45 : 1.1) : e.action === 'free' ? 0.5 : e.action === 'dump' ? 0.6 : 1.8; // (v9: 스파이크 점프 1.45 → 1.8)
        pl.jump = Math.max(pl.jump, jk * Math.sin(Math.PI * clamp((d + jPre) / (jPre + 250), 0, 1)));
      } else if (e.action === 'set' && d > -300 && d < 200) {
        pl.jump = Math.max(pl.jump, 0.5 * Math.sin(Math.PI * clamp((d + 300) / 500, 0, 1))); // (v9: 세터 점프 토스 0.35 → 0.5)
      }
      // 몸 동작 애니메이션: 가장 가까운 접촉(앞뒤 0.6초) 하나
      if (d > -700 && d < 600 && (!pl.act || Math.abs(d) < Math.abs(pl.act.d))) pl.act = { action: e.action, d: d, serveType: e.serveType, quick: !!e.quick, grade: e.grade };
      if (d >= 0 && d < 500) pl.flash = pl.flash || { action: e.action, age: d, dmg: e.dmg, strong: e.strong, grade: e.grade, slide: !!e.slide };
      // 슬라이딩(리베로): 접촉 직전부터 몸을 던져 바닥에 미끄러졌다가 일어납니다.
      if (e.action === 'receive' && e.slide && d > -SLIDE_PRE && d < SLIDE_POST && !pl.slide) pl.slide = { age: d, dir: e.slideDir || (pl.team === 0 ? 1 : -1) };
    }
    // 서브 동작: 종류별로 서버가 엔드라인 뒤로 물러섰다가 도움닫기(화면 연출, 판정 위치는 그대로)
    var sIdx = lastIdx(this.touches, t + 1700);
    for (var q2 = sIdx; q2 >= 0 && q2 > sIdx - 4; q2--) {
      var se = this.touches[q2]; if (se.action !== 'serve') continue;
      var sd = t - se.t, spl = st.players[se.p];
      if (sd < 0 && spl) {
        var bk0 = serveBack(se.serveType, sd), fd = spl.team === 0 ? 1 : -1;
        if (bk0) { spl.x -= fd * bk0; spl.vx -= fd * (serveBack(se.serveType, sd + 40) - serveBack(se.serveType, sd - 40)) / 0.08; }
      }
      break;
    }
    // 서브 구속 표시(서브 순간부터 SPEED_SHOW_MS 동안). 엔진에 kmh가 없으면 공 출발 속도로 계산
    st.serveFx = null;
    var svI = lastIdx(this.touches, t);
    for (var q3 = svI; q3 >= 0 && q3 > svI - 3; q3--) {
      var sv = this.touches[q3];
      if (sv.action !== 'serve') continue;
      if (t - sv.t < SPEED_SHOW_MS) {
        var sb = this.balls[lastIdx(this.balls, sv.t)], skm = sv.kmh != null ? sv.kmh : sb && sb.t === sv.t ? Math.round(Math.hypot(sb.vx, sb.vy) * 3.6) : null;
        if (skm != null) st.serveFx = { kmh: skm, type: sv.serveType || '', age: t - sv.t, p: sv.p, strong: sv.strong, power: clamp((skm - 35) / 85, 0, 1) };
      }
      break;
    }
    // 리시브 정확도 표시(bad/ok/good/perfect): 리시브 순간부터 잠깐 선수 머리 위에 떠 있습니다.
    st.grades = [];
    for (var gi = lastIdx(this.touches, t); gi >= 0 && gi > lastIdx(this.touches, t) - 8; gi--) {
      var ge = this.touches[gi];
      if (t - ge.t >= GRADE_MS) break;
      if (ge.action === 'receive' && ge.grade && st.players[ge.p]) st.grades.push({ p: ge.p, grade: ge.grade, age: t - ge.t });
    }
    // 점수
    var si = lastIdx(this.scoreRecs, t), cur = this.scoreRecs[Math.max(0, si)];
    var setNo = 1, server = 0, score = [0, 0];
    for (var j = Math.max(0, si); j >= 0; j--) {
      var r = this.scoreRecs[j];
      if (r.set != null) { setNo = r.set; break; }
    }
    var rallyT = 0;
    for (var q = Math.max(0, si); q >= 0; q--) { if (this.scoreRecs[q].server != null) { server = this.scoreRecs[q].server; rallyT = this.scoreRecs[q].t; break; } }
    // 랠리 카운터: 이번 랠리에서 공을 몇 번 건드렸는지(연출용)
    st.rally = rallyT > 0 ? Math.max(0, lastIdx(this.touches, t) - lastIdx(this.touches, rallyT - 0.001)) : 0;
    score = cur.score;
    var sets = [0, 0];
    this.setEnds.forEach(function (e) { if (e.t <= t) sets = e.sets; });
    st.score = score; st.sets = sets; st.setNo = setNo; st.server = server;
    // 로그(최근 것부터)
    var li = lastIdx(this.logs, t), logs = [];
    for (var n = li; n >= 0 && logs.length < 7; n--) logs.push(this.logs[n]);
    st.logs = logs;
    // 관통 효과 (방어막 연출을 위해 접촉 0.4초 전부터 미리 봅니다)
    st.effects = [];
    var fe = lastIdx(this.effects, t + SHIELD_LEAD);
    for (var f = fe; f >= 0 && f > fe - 3; f--) {
      var ef = this.effects[f];
      if (t - ef.t < 1800 && t - ef.t >= -SHIELD_LEAD) st.effects.push({ p: ef.p, stage: ef.stage, t: ef.t, age: t - ef.t, team: this.players[ef.p] ? this.players[ef.p].team : 0 });
    }
    // 스파이크 구속 표시와 타격 이펙트(가장 최근 스파이크 한 개)
    st.spike = null;
    var sTop = lastIdx(this.touches, t + CHARGE_MS); // 도약 중 기 모으기 연출을 위해 조금 앞까지 봅니다
    for (var si2 = sTop; si2 >= 0 && si2 > sTop - 6; si2--) {
      var tc = this.touches[si2];
      if (tc.action === 'spike' && tc.kmh != null) {
        if (t - tc.t < SPEED_SHOW_MS) st.spike = { kmh: tc.kmh, age: t - tc.t, p: tc.p, vx: tc.vx, vy: tc.vy, strong: tc.strong, quick: !!tc.quick, power: clamp((tc.kmh - 35) / 85, 0, 1) };
        break;
      }
    }
    st.quick = this.quickAt(t); // 속공 연출(토스 순간 ~ 타격 직후)
    st.impact = null;
    var ii = lastIdx(this.spikeImpacts, t);
    if (ii >= 0 && t - this.spikeImpacts[ii].t < (this.spikeImpacts[ii].mega ? MEGA_IMPACT_MS : IMPACT_MS)) {
      var im = this.spikeImpacts[ii];
      st.impact = { x: im.x, y: im.y, ground: im.ground, dir: im.dir, age: t - im.t, power: clamp((im.kmh - 35) / 85, 0, 1), mega: !!im.mega, kmh: im.kmh };
    }
    st.phase = t < 0 ? 'pre' : t >= this.durationMs ? 'end' : 'play';
    // 마지막 득점(결과 표시용)
    var pi = lastIdx(this.points, t);
    st.lastPoint = pi >= 0 ? this.points[pi] : null;
    st.pointFx = st.lastPoint && t - st.lastPoint.t < POINT_FX_MS ? { team: st.lastPoint.team, age: t - st.lastPoint.t } : null;
    // 세트 종료 띠(마지막 세트면 경기 승리)
    st.setFx = null;
    for (var se = this.setEnds.length - 1; se >= 0; se--) {
      var sev = this.setEnds[se];
      if (sev.t > t) continue;
      if (t - sev.t < SET_FX_MS) st.setFx = { team: sev.winner, age: t - sev.t, set: sev.set, final: !!(this.start.rules && sev.sets[sev.winner] >= this.start.rules.setsToWin) };
      break;
    }
    // 세트·매치 포인트: 다음 한 점이면 세트를 가져가는 팀(연출용 계산, 서버 규칙과 같은 10점·2점 차 기준)
    st.gamePoint = null;
    var R0 = this.start.rules || {}, need = R0.setPoints || 10;
    var setOver = Math.max(score[0], score[1]) >= need && Math.abs(score[0] - score[1]) >= 2;
    if (st.phase === 'play' && !setOver) {
      [0, 1].forEach(function (k) {
        var a = score[k] + 1, b = score[1 - k];
        if (a >= need && a - b >= 2) st.gamePoint = { team: k, match: (sets[k] + 1) >= (R0.setsToWin || 1) };
      });
    }
    // 기세: 팀별 현재 상태와, 기세가 붙거나 끊긴 순간의 큰 문구
    st.momentum = [null, null]; st.moBanner = null;
    for (var mi = lastIdx(this.momentum, t); mi >= 0; mi--) {
      var me = this.momentum[mi];
      if (!st.momentum[me.team]) st.momentum[me.team] = { on: me.on, streak: me.streak };
      if (!st.moBanner && t - me.t < MO_BANNER_MS && (me.fresh || !me.on)) st.moBanner = { team: me.team, on: me.on, streak: me.streak, by: me.by, age: t - me.t };
      if (st.momentum[0] && st.momentum[1]) break;
    }
    // 세트가 바뀌면 기세는 초기화돼요.
    var lastSet = this.scoreRecs[Math.max(0, si)];
    for (var sj = Math.max(0, si); sj >= 0; sj--) { if (this.scoreRecs[sj].set != null) { lastSet = this.scoreRecs[sj]; break; } }
    [0, 1].forEach(function (k) { if (st.momentum[k] && lastSet && lastSet.set != null) { var lm = lastIdx(self.momentum, t); for (var q2 = lm; q2 >= 0; q2--) { if (self.momentum[q2].team === k) { if (self.momentum[q2].t < lastSet.t) st.momentum[k] = null; break; } } } });
    // 역전의 흐름: 팀별로 마지막 이벤트가 켜짐이고 이번 세트 안이면 진행 중. 켜진 순간엔 큰 배너.
    st.comeback = [null, null]; st.cbBanner = null;
    for (var ci = lastIdx(this.comebacks, t); ci >= 0; ci--) {
      var ce = this.comebacks[ci];
      if (st.comeback[ce.team] === null) st.comeback[ce.team] = ce.on && !(lastSet && lastSet.set != null && ce.t < lastSet.t) ? ce : false;
      if (!st.cbBanner && ce.on && t - ce.t < CB_BANNER_MS) st.cbBanner = ce;
      if (st.comeback[0] !== null && st.comeback[1] !== null) break;
    }
    // 작전 타임 배너(v8)
    st.timeout = null;
    for (var tq = lastIdx(this.timeouts, t); tq >= 0; tq--) { if (t - this.timeouts[tq].t < TIMEOUT_MS) st.timeout = this.timeouts[tq]; break; }
    var cnn = this.cannonAt(t); st.cannon = cnn ? { p: cnn.p, team: cnn.team, kmh: cnn.kmh, pos: cnn.pos, kind: cnn.kind, finD: cnn.finT != null ? t - cnn.finT : null, landX: cnn.landX, target: cnn.target, d: t - cnn.t, k: clamp((t - cnn.t + CANNON.pre) / CANNON.pre, 0, 1) } : null;
    st.sk = this.skillFx(t);
    st.killBlock = null;
    if (FX_V3) { var kbs = this.killBlockAt(t); if (kbs) st.killBlock = { p: kbs.p, team: kbs.team, age: t - kbs.t, t0: kbs.t }; }
    st.dig = null;
    for (var dg = 0; dg < this.superDigs.length; dg++) { var D = this.superDigs[dg]; if (t - D.t >= -DIG_PRE && t - D.t < DIG_MS) { st.dig = { p: D.p, kmh: D.kmh, team: D.team, age: t - D.t, save: !!D.save, stage: D.stage }; break; } }
    // 상황별 연출
    st.rallyOn = rallyT > 0 && (!st.lastPoint || st.lastPoint.t < rallyT);
    st.cue = null;
    var ci = lastIdx(this.cues, t);
    if (ci >= 0 && t - this.cues[ci].t < CUE_MS) { var cu = this.cues[ci]; st.cue = { kind: cu.kind, team: cu.team, n: cu.n, match: cu.match, score: cu.score, deuce: cu.deuce, age: t - cu.t }; }
    var ni = lastIdx(this.netHits, t);
    st.netHit = ni >= 0 && t - this.netHits[ni].t < NET_FX_MS ? { y: this.netHits[ni].y, dir: this.netHits[ni].dir, age: t - this.netHits[ni].t } : null;
    st.downs = [];
    for (var dn = lastIdx(this.downs, t); dn >= 0 && t - this.downs[dn].t < DOWN_FX_MS; dn--) st.downs.push({ p: this.downs[dn].p, age: t - this.downs[dn].t });    // 세터 페인트 문구
    st.dumps = [];
    for (var di = lastIdx(this.touches, t); di >= 0 && di > lastIdx(this.touches, t) - 8; di--) {
      var de = this.touches[di];
      if (t - de.t >= DUMP_MS) break;
      if (de.action === 'dump' && st.players[de.p]) st.dumps.push({ p: de.p, age: t - de.t });
      if (de.action === 'block' && st.players[de.p]) st.dumps.push({ p: de.p, age: t - de.t, block: de.result });
    }
    return st;
  };

  /* ---------- 그리기 ---------- */
  // 보이는 범위(m): 코트 양 끝에서 1.7m씩 더(서브 위치·아웃 표시). 코트 길이는 경기마다 match_start에서 읽어요(예전 18m 경기도 그대로).
  var VIEW_PAD = 3.8, // 엔드라인 밖 서브 공간(v10 엔진: 스파이크 서브는 엔드라인 3m 뒤에서 침 → 도움닫기까지 보이도록 1.7 → 3.8)
    VIEW_TOP = 6.4, VIEW_BELOW = 0.9,
    FOLLOW_SPAN = 13; // 확대 보기에서 한 화면에 보이는 가로 폭(m). 세로 휴대폰에서 선수가 약 2.4배 커져요.

  // 경기장은 밝은/어두운 테마와 상관없이 항상 어두운 아레나로 그립니다.
  function colors() {
    return {
      bg: '#0A1120', fg: '#E9EEF7', muted: '#7E8BA3', line: 'rgba(255,255,255,0.14)', accent: '#FFFFFF',
      floor: '#121B2D', win: '#4ADE80', loss: '#FF6B81', mid: '#FACC15'
    };
  }

  function Renderer(canvas, replay, theme) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.replay = replay;
    this.th = theme || TEAM_THEMES[0];
    this.col = colors(); this.frames = 0; this.size();
  }
  Renderer.prototype.label = function (k) { return this.th[k].label; };
  // 가운데 배너 높이: 넓은 화면은 위에 겹친 스코어바 아래로, 좁은 화면(스코어바가 캔버스 밖)은 가운데
  // 휴대폰(좁은 화면): 안내 팝업(구속·TIME OUT·기세 등)은 화면 가운데를 가리지 않게 위쪽 가운데에 작은 알약으로
  Renderer.prototype.compact = function () { return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches; };
  // 작은 안내 알약. slot 0 = 맨 위(구속), slot 1 = 그 아래(TIME OUT·기세 배너)
  Renderer.prototype.miniPill = function (text, col, alpha, pop, slot, solid) {
    var c = this.ctx, fs = 10;
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = Math.max(0, Math.min(1, alpha));
    c.translate(this.w / 2, 13 + slot * 22); c.scale(pop, pop);
    pill(c, 0, 0, text, { fs: fs, color: col, dot: solid ? null : col, solid: !!solid, ink: '#0B1220', glow: 0.6 });
    c.restore();
  };
  Renderer.prototype.bannerY = function (f, min) {
    var narrow = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches;
    return narrow ? this.h * 0.5 : Math.min(Math.max(this.h * f, min), this.h * 0.7);
  };

  // ---- 아레나 공통 그리기 도구: 스코어바와 같은 반투명 남색 알약 + Space Grotesk 대문자 ----
  var FONT = '"Space Grotesk", "Noto Sans KR", system-ui, sans-serif';
  function font(c, px, w) { c.font = (w || 700) + ' ' + px + 'px ' + FONT; }
  function rrect(c, x, y, w, h, r) { c.beginPath(); if (c.roundRect) c.roundRect(x, y, w, h, r); else c.rect(x, y, w, h); }
  function spaced(c, px) { if (c.letterSpacing !== undefined) c.letterSpacing = Math.round(px) + 'px'; }
  // 알약 배지. o: { fs, color(글자·테두리 빛), dot(왼쪽 점 색), solid(배경을 color로 채움), ink, glow(0~1) }
  function pill(c, x, y, text, o) {
    o = o || {};
    var fs = o.fs || 11, padX = fs * 0.8, h = fs * 1.9, dotW = o.dot ? fs * 0.9 : 0;
    font(c, fs, 700); spaced(c, fs * 0.12); c.textAlign = 'left'; c.textBaseline = 'middle';
    var tw = c.measureText(text).width, w = tw + padX * 2 + dotW, x0 = x - w / 2, y0 = y - h / 2;
    c.save();
    if (o.glow) { c.shadowColor = o.color; c.shadowBlur = 14 * o.glow; }
    c.fillStyle = o.solid ? o.color : 'rgba(10,15,28,0.82)';
    rrect(c, x0, y0, w, h, h / 2); c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 1; c.strokeStyle = o.solid ? 'rgba(255,255,255,0.25)' : (o.color ? colorA(o.color, 0.55) : 'rgba(255,255,255,0.12)');
    rrect(c, x0 + 0.5, y0 + 0.5, w - 1, h - 1, h / 2); c.stroke();
    if (o.dot) { c.fillStyle = o.dot; c.beginPath(); c.arc(x0 + padX + fs * 0.25, y, fs * 0.25, 0, 6.3); c.fill(); }
    c.fillStyle = o.solid ? (o.ink || '#fff') : (o.color || '#fff');
    c.fillText(text, x0 + padX + dotW, y + 0.5);
    c.restore();
    spaced(c, 0);
    return { w: w, h: h };
  }
  // '#RRGGBB' → rgba 문자열
  function colorA(hex, a) {
    var m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return hex;
    var n = parseInt(m[1], 16);
    return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }

  // 배경(화면 기준): 위에서 내려오는 조명, 좌우 스포트라이트, 아주 흐린 관중석 줄
  Renderer.prototype.drawArena = function () {
    var c = this.ctx, w = this.w, h = this.h;
    var g = c.createRadialGradient(w / 2, 0, 0, w / 2, 0, Math.max(w, h) * 0.95);
    g.addColorStop(0, '#1B2A4A'); g.addColorStop(0.6, '#0C1426'); g.addColorStop(1, '#070B14');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    [0.25, 0.75].forEach(function (fx) {
      var sg = c.createRadialGradient(w * fx, h * 0.1, 0, w * fx, h * 0.1, w * 0.24);
      sg.addColorStop(0, 'rgba(157,184,255,0.14)'); sg.addColorStop(1, 'rgba(157,184,255,0)');
      c.fillStyle = sg; c.fillRect(0, 0, w, h);
    });
    c.fillStyle = 'rgba(255,255,255,0.03)';
    for (var i = 0; i < 3; i++) c.fillRect(0, h * (0.3 + i * 0.055), w, Math.max(2, h * 0.02));
  };

  // 득점 섬광(득점 팀 쪽 화면 가장자리)과 세트 종료 띠
  Renderer.prototype.drawPointFx = function (fx) {
    var c = this.ctx, w = this.w, h = this.h, col = this.th[fx.team].glow, a = 1 - fx.age / POINT_FX_MS;
    var right = fx.team === 1, bw = w * 0.22;
    var g = c.createLinearGradient(right ? w : 0, 0, right ? w - bw : bw, 0);
    g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.save(); c.globalAlpha = 0.55 * a * a; c.fillStyle = g;
    c.fillRect(right ? w - bw : 0, 0, bw, h);
    c.restore();
  };
  Renderer.prototype.drawSetFx = function (fx) {
    var c = this.ctx, w = this.w, h = this.h, t = this.th[fx.team], age = fx.age;
    var inT = 260, outT = SET_FX_MS - 320;
    var k = age < inT ? smooth(age / inT) : age > outT ? 1 - smooth((age - outT) / 320) : 1;
    var bh = h * 0.2, y = h * 0.42 - bh / 2;
    var slide = age < inT ? (1 - smooth(age / inT)) * w : age > outT ? -smooth((age - outT) / 320) * w : 0;
    c.save();
    c.globalAlpha = 0.25 * k; c.fillStyle = t.glow; c.fillRect(0, 0, w, h);
    c.globalAlpha = 1; c.fillStyle = t.c; c.fillRect(slide, y, w, bh);
    c.fillStyle = t.ink; c.font = '700 ' + Math.max(16, bh * 0.42) + 'px "Space Grotesk", system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    var txt = fx.final ? t.label + ' WIN' : 'SET ' + fx.set + ' · ' + t.label;
    if (c.letterSpacing !== undefined) c.letterSpacing = Math.round(bh * 0.08) + 'px';
    c.fillText(txt, slide + w / 2, y + bh / 2 + 1);
    c.restore();
  };
  Renderer.prototype.size = function () {
    var w = this.canvas.clientWidth || 640, dpr = Math.min(2, window.devicePixelRatio || 1);
    var L = (this.replay.court && this.replay.court.length) || 18;
    this.vx0 = -VIEW_PAD;
    // 확대(따라가기) 보기: 휴대폰 세로처럼 좁은 화면에서는 코트 전체(약 32m)를 다 넣으면 선수가 너무 작아요.
    // 이때는 FOLLOW_SPAN m만 보여 주고 카메라가 공을 따라 좌우로 움직여요. view: 'auto' | 'zoom' | 'full'
    var full = L + 2 * VIEW_PAD;
    var portrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
    this.follow = this.view === 'zoom' || (this.view !== 'full' && w < 700 && portrait);
    var span = this.follow ? Math.min(full, FOLLOW_SPAN) : full;
    var s = w / span, h = Math.round((VIEW_TOP + VIEW_BELOW) * s);
    this.span = span; this.fullSpan = full; this.L = L;
    if (this.follow && this.camX == null) this.camX = L / 2;
    if (this.follow) this.vx0 = this.camVx0(this.camX);
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.canvas.style.height = h + 'px';
    this.dpr = dpr; this.w = w; this.h = h; this.s = s; this.ground = VIEW_TOP * s;
    this.sizedPortrait = portrait;
  };
  Renderer.prototype.camVx0 = function (cx) {
    return clamp(cx - this.span / 2, -VIEW_PAD, this.L + VIEW_PAD - this.span);
  };
  // 보기 방식 바꾸기('auto'·'zoom'·'full'). 바뀐 뒤 실제로 확대 중인지 돌려줘요.
  Renderer.prototype.setView = function (v) { this.view = v; this.size(); return this.follow; };
  // 따라가기 카메라: 공(없으면 네트)을 향해 부드럽게 이동. 서브 도움닫기처럼 공이 코트 밖이어도 따라가요.
  Renderer.prototype.followCam = function (st) {
    if (!this.follow) return;
    var b = st.ball, target = b && b.vis && isFinite(b.x) ? b.x : this.serveCamX(st);
    var now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    var dt = this.camT ? Math.min(0.25, (now - this.camT) / 1000) : 1;
    this.camT = now;
    // 되감기·탐색처럼 경기 시각이 크게 건너뛸 때만 바로 맞추고, 평소에는 거리가 멀어도 부드럽게 미끄러져 가요.
    var jump = this.camST == null || Math.abs(st.t - this.camST) > 1500;
    this.camST = st.t;
    if (this.camX == null || jump) this.camX = target;
    else {
      var step = (target - this.camX) * (1 - Math.exp(-dt * 3.2)), cap = 22 * dt; // 최고 22m/s(빠른 공도 따라가되 순간이동은 없게)
      this.camX += Math.max(-cap, Math.min(cap, step));
    }
    this.vx0 = this.camVx0(this.camX);
  };
  // 공이 안 보일 때(득점 뒤~서브 전) 카메라 목표: 곧 서브할 선수 쪽(없으면 네트). 서버가 걸어가는 동안 미리 따라가요.
  Renderer.prototype.serveCamX = function (st) {
    var R = this.replay, T = R.touches || [], net = R.court.netX;
    for (var i = 0; i < T.length; i++) {
      var e = T[i]; if (e.t < st.t) continue; if (e.t - st.t > 6000) break;
      if (e.action !== 'serve') continue;
      var p = st.players && st.players[e.p]; if (!p || !isFinite(p.x)) break;
      // 서브 4초 전부터 네트 → 서버로 서서히(먼저 득점 장면을 잠깐 보여 준 뒤 이동)
      var k = smooth(clamp(1 - (e.t - st.t - 600) / 3400, 0, 1));
      return lerp(net, p.x + (p.team === 0 ? 2.5 : -2.5), k);
    }
    return net;
  };
  Renderer.prototype.X = function (x) { return (x - this.vx0) * this.s; };
  Renderer.prototype.Y = function (y) { return this.ground - y * this.s; };

  Renderer.prototype.draw = function (st) {
    if (this.canvas.clientWidth && Math.abs(this.canvas.clientWidth - this.w) > 1) this.size();
    else if (typeof window !== 'undefined' && (window.innerHeight > window.innerWidth) !== this.sizedPortrait) this.size(); // 화면 회전
    this.followCam(st);
    if ((this.frames++ % 90) === 0) this.col = colors();
    var c = this.ctx, C = this.col, s = this.s, self = this, court = this.replay.court;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.drawArena();
    // 강한 스파이크·착지 순간 화면 흔들림(빠를수록 강하게, 짧게)
    var shake = 0, cS = st.cannon;
    if (cS && cS.d >= 0 && cS.d < 320) shake = Math.max(shake, 2.4 * (1 - cS.d / 320)); // 컷신 타격 순간 화면 흔들림
    if (cS && cS.landX != null && cS.finD >= 0 && cS.finD < 280) shake = Math.max(shake, 2 * (1 - cS.finD / 280));
    if (st.spike && st.spike.age >= 0 && st.spike.age < SHAKE_MS) shake = Math.max(shake, (0.25 + st.spike.power) * (1 - st.spike.age / SHAKE_MS));
    if (st.impact && st.impact.ground && st.impact.age < SHAKE_MS) shake = Math.max(shake, (0.2 + st.impact.power * 0.8) * (1 - st.impact.age / SHAKE_MS));
    if (st.impact && st.impact.mega && st.impact.age < MEGA_SHAKE_MS) shake = Math.max(shake, 1.6 * (1 - st.impact.age / MEGA_SHAKE_MS));
    // 슬라이딩 착지 순간 살짝 흔들림
    Object.keys(st.players).forEach(function (id) { var sl = st.players[id].slide; if (sl && sl.age >= 0 && sl.age < 200) shake = Math.max(shake, 0.7 * (1 - sl.age / 200)); });
    if (st.dig && st.dig.age >= 0 && st.dig.age < 420) shake = Math.max(shake, 1.2 * (1 - st.dig.age / 420));
    if (st.killBlock && st.killBlock.age >= 0 && st.killBlock.age < 380) shake = Math.max(shake, 1.5 * (1 - st.killBlock.age / 380));
    if (st.sk && st.sk.sky) { // 스카이 스파이크: 타격과 착지에서 더 크게
      var skS = st.sk.sky, skLd = st.t - skS.a.landT;
      if (skS.d >= 0 && skS.d < 340) shake = Math.max(shake, 2.2 * (1 - skS.d / 340));
      if (skS.a.ground && skLd >= 0 && skLd < 460) shake = Math.max(shake, 2.8 * (1 - skLd / 460));
    }
    var sx = 0, sy = 0;
    if (shake > 0) {
      var amp = s * 0.16 * shake, ph = st.t / (st.impact && st.impact.mega ? 6 : 16);
      sx = Math.sin(ph * 2.3) * amp; sy = Math.cos(ph * 3.1) * amp * 0.6;
    }
    // 카메라: 110km/h 이상 스파이크가 상대 코트 바닥에 꽂히는 순간 공 쪽으로 확대합니다.
    var cam = this.replay.cameraAt(st.t), z = cam.z, tx = 0, ty = 0;
    if (z > 1.001) {
      tx = clamp(this.w / 2 - z * this.X(cam.x), this.w - z * this.w, 0);
      ty = clamp(this.h * 0.58 - z * this.Y(cam.y), this.h - z * this.h, 0);
    }
    this.cam = { z: z, tx: tx, ty: ty };
    c.setTransform(this.dpr * z, 0, 0, this.dpr * z, (tx + sx) * this.dpr, (ty + sy) * this.dpr);

    // 코트 바닥과 팀별 영역(바닥에서 위로 옅어지는 팀 색 빛)
    var zTop = this.Y(4.2), th = this.th;
    [[0, court.netX], [court.netX, court.length]].forEach(function (zr, k) {
      var zg = c.createLinearGradient(0, self.ground, 0, zTop);
      zg.addColorStop(0, th[k].glow); zg.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = th[k].key === 'white' ? 0.16 : 0.26; c.fillStyle = zg;
      c.fillRect(self.X(zr[0]), zTop, self.X(zr[1]) - self.X(zr[0]), self.ground - zTop);
    });
    c.globalAlpha = 1;
    var fg = c.createLinearGradient(0, this.ground, 0, this.h);
    fg.addColorStop(0, '#1A2438'); fg.addColorStop(1, '#0B111E');
    c.fillStyle = fg; c.fillRect(-this.w, this.ground, this.w * 3, this.h);
    c.save();
    c.strokeStyle = C.fg; c.lineWidth = 2.5; c.shadowColor = 'rgba(233,238,247,0.8)'; c.shadowBlur = 10;
    c.beginPath(); c.moveTo(this.X(0), this.ground); c.lineTo(this.X(court.length), this.ground); c.stroke();
    c.shadowBlur = 0;
    [0, court.length].forEach(function (x) { c.beginPath(); c.moveTo(self.X(x), self.ground - 7); c.lineTo(self.X(x), self.ground + 9); c.stroke(); });
    c.restore();
    c.fillStyle = '#4A5772'; c.font = '700 ' + Math.max(9, s * 0.34) + 'px "Space Grotesk", system-ui, sans-serif'; c.textAlign = 'center';
    c.fillText('OUT', this.X(-1), this.ground + s * 0.6);
    c.fillText('OUT', this.X(court.length + 1), this.ground + s * 0.6);

    // 네트: 기둥 + 그물 + 빛나는 흰 테이프
    var nx = this.X(court.netX), ny = this.Y(court.netHeight);
    // 공이 네트에 걸리면 그물이 출렁(맞은 높이 쪽이 가장 크게 밀렸다가 잦아듦)
    var nh = st.netHit, wob = function () { return 0; };
    if (nh) {
      var na = nh.age / NET_FX_MS, amp0 = s * 0.45 * Math.pow(1 - na, 2) * nh.dir;
      wob = function (y) { return amp0 * Math.exp(-Math.abs(y - nh.y) * 1.2) * Math.cos(nh.age * 0.028); };
    }
    c.fillStyle = '#8FA0C2'; c.fillRect(nx - 1, ny, 2, this.ground - ny);
    c.globalAlpha = 0.35; c.strokeStyle = '#8FA0C2'; c.lineWidth = 1;
    for (var yy = 0.3; yy < court.netHeight; yy += 0.3) { var wo = wob(yy); c.beginPath(); c.moveTo(nx - 5 + wo, this.Y(yy)); c.lineTo(nx + 5 + wo, this.Y(yy)); c.stroke(); }
    c.globalAlpha = 1;
    var two = wob(court.netHeight);
    c.save(); c.shadowColor = '#fff'; c.shadowBlur = 12; c.fillStyle = '#fff';
    c.fillRect(nx - 6 + two, ny - 3, 12, 5); c.restore();
    if (nh) {
      var nk = nh.age / NET_FX_MS, hx = nx + wob(nh.y), hy = this.Y(nh.y) - s * 0.2;
      c.save(); c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.max(0, 1 - nk * 2.2);
      var ng = c.createRadialGradient(hx, hy, 0, hx, hy, s * 0.9); ng.addColorStop(0, '#FFFFFF'); ng.addColorStop(0.4, 'rgba(255,107,129,0.6)'); ng.addColorStop(1, 'rgba(255,107,129,0)');
      c.fillStyle = ng; c.fillRect(hx - s, hy - s, s * 2, s * 2);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = (1 - nk) * 0.9; c.strokeStyle = '#FF6B81'; c.lineWidth = 1.5; c.shadowColor = '#FF6B81'; c.shadowBlur = 8;
      c.beginPath(); c.ellipse(hx, hy, s * (0.2 + 0.4 * nk), s * (0.4 + 1.0 * nk), 0, 0, 6.3); c.stroke();
      c.restore();
      if (nh.age > 60) { c.save(); c.globalAlpha = nk < 0.75 ? 1 : (1 - nk) / 0.25; pill(c, nx, ny - s * 0.75 - Math.min(nh.age, 400) / 400 * s * 0.3, 'NET', { fs: Math.max(9, Math.min(12, s * 0.3)), color: '#FF6B81', dot: '#FF6B81', glow: 0.7 }); c.restore(); }
    }

    // 최후의 저항: 선수 뒤에 깔리는 붉은 오라
    if (st.sk && st.sk.ls) this.drawLastStand(st);
    // 선수
    Object.keys(st.players).forEach(function (id) {
      var p = st.players[id], a = p.act;
      if (st.sk && st.sk.sky && st.sk.sky.a.p === id && st.sk.sky.d > -430 && st.sk.sky.d < 380) self.drawSkyGhosts(p, st, st.sk.sky.d, GH_SKY);
      else if (st.sk && st.sk.zt && st.sk.zt.z.p === id && st.t > st.sk.zt.z.hitT - 160 && st.t < st.sk.zt.z.hitT + 380) self.drawSkyGhosts(p, st, st.t - st.sk.zt.z.hitT, GH_ZT);
      if (FX_V3 && a && a.action === 'serve' && a.serveType === 'spike' && a.d > -330 && a.d < 200) self.drawServeGhosts(p, st);
      self.drawPlayer(p, st);
    });
    st.downs.forEach(function (d) { var p = st.players[d.p]; if (p) self.drawDown(p, d); });

    // 관통 방어막: 생성 → 공 충돌 → 균열 → 파괴 (순수 시각 효과, 판정과 무관)
    st.effects.forEach(function (ef) { var p = st.players[ef.p]; if (p) self.drawShield(p, ef); });

    if (st.killBlock) this.drawKillBlock(st.killBlock, st);
    // 속공 연출(시안 번개: 세터→공격수 연결, 공중 대기, QUICK 표시)
    if (st.quick) this.drawQuick(st);
    // 스파이크 직전 기 모으기(공격수 손 주변으로 빛 입자가 모임)
    if (st.spike && st.spike.age < 0) this.drawCharge(st);
    // 스파이크 공: 불꽃 꼬리(혜성)
    var b = st.ball;
    if (b.vis && b.kind === 'spike') this.drawSpikeTrail(st);
    // 착지 충격파 / 수비 접촉 스파크
    if (st.impact && st.impact.age < IMPACT_MS) this.drawImpact(st.impact);
    if (st.sk) this.drawSkillWorld(st); // 제로 템포 번개·스카이 스파이크 잔상/충격파·절대 방어 방벽·헌터 조준

    // 공(꼬리 포함)
    if (b.vis && b.kind === 'set' && !st.quick) this.drawOpenToss(st);
    var serveFly = b.vis && b.kind === 'serve' && st.serveFx && st.serveFx.type;
    if (serveFly) this.drawServeTrail(st);
    if (FX_V3 && st.phase !== 'pre') this.drawSpikeServeCharge(st);
    if (b.vis) {
      if (b.speed > 12 && b.kind !== 'spike' && !serveFly) {
        for (var i = 1; i <= 5; i++) {
          var pb = this.replay.ballAt(st.t - i * 35);
          if (pb.vis) { c.globalAlpha = 0.4 - i * 0.06; c.fillStyle = C.fg; c.beginPath(); c.arc(this.X(pb.x), this.Y(pb.y) - s * 0.2, s * 0.17, 0, 6.3); c.fill(); }
        }
        c.globalAlpha = 1;
      }
      var bx = this.X(b.x), by = this.Y(b.y) - s * 0.2;
      if (serveFly && st.serveFx.type === 'float') { var wq = this.floatWobble(st.t, st.serveFx.age); bx += wq.x; by += wq.y; } // 플로터: 공이 흔들리며 날아감(화면 연출)
      c.save(); c.shadowColor = 'rgba(255,246,224,0.9)'; c.shadowBlur = 12;
      c.fillStyle = '#FFF6E0'; c.beginPath(); c.arc(bx, by, s * 0.24, 0, 6.3); c.fill(); c.restore();
      c.strokeStyle = 'rgba(11,18,32,0.45)'; c.lineWidth = 1;
      c.beginPath(); c.moveTo(bx - s * 0.24, by); c.lineTo(bx + s * 0.24, by); c.stroke();
    }

    // 스파이크 타격 이펙트(섬광·충격파·속도선)와 상단 중앙 구속 표시
    if (st.spike && st.spike.age >= 0) this.drawSpike(st);
    else if (st.serveFx) this.drawServeSpeed(st);

    // 리시브 정확도 배지
    if (st.dig) this.drawDig(st.dig, st);
    st.grades.forEach(function (g) { var p = st.players[g.p]; if (p && !(st.dig && st.dig.p === g.p)) self.drawGrade(p, g); });

    // 관통 표시: 단계 색 알약 'PIERCE' + 4칸 단계 표시
    st.effects.forEach(function (ef) {
      var p = st.players[ef.p]; if (!p || ef.age < 0) return;
      var stg = Math.max(1, Math.min(4, ef.stage)), col = SHIELD_COL[stg].main;
      var a = ef.age < 1400 ? 1 : Math.max(0, 1 - (ef.age - 1400) / 400), pop = ef.age < 120 ? 0.75 + 0.25 * (ef.age / 120) : 1;
      var fs = Math.max(9, Math.min(13, s * 0.32)), back = p.team === 0 ? -1 : 1; // 선수 뒤쪽(방어막 반대편)에 띄워 리시브 배지와 겹치지 않게
      var x = self.X(p.x + back * 1.5), y = self.Y(1.9 + Math.min(ef.age, 900) / 1800);
      c.save(); c.globalAlpha = a; c.translate(x, y); c.scale(pop, pop);
      var r = pill(c, 0, 0, stg >= 4 ? 'PIERCE · MAX' : 'PIERCE ' + stg, { fs: fs, color: col, solid: stg >= 4, ink: '#0B1220', dot: stg >= 4 ? null : col, glow: 0.6 + 0.1 * stg });
      var pw = fs * 0.8, gap = fs * 0.25, tot = 4 * pw + 3 * gap;
      for (var i = 0; i < 4; i++) { c.fillStyle = i < stg ? col : 'rgba(255,255,255,0.15)'; rrect(c, -tot / 2 + i * (pw + gap), r.h / 2 + fs * 0.45, pw, 3, 1.5); c.fill(); }
      c.restore();
    });

    // 세터 페인트·기세 표시(판정과 무관한 연출)
    st.dumps.forEach(function (d) { var p = st.players[d.p]; if (p) self.drawDump(p, d); });
    this.drawMomentum(st);

    // 초강력 스파이크 착지 이펙트(공·선수 위에 그림)
    if (st.impact && st.impact.mega) { if (SMASH_V2) this.drawMegaImpact2(st.impact); else this.drawMegaImpact(st.impact); }

    // 슬로우 모션 중: 화면 위아래 검은 띠(시네마 느낌) + 가장자리 어둡게 + SLOW MOTION 표시. 확대와 무관하게 화면 기준.
    var slow = this.replay.slowBase(st.t); // 히트스탑은 너무 짧아서 시네마 띠는 안 씌워요
    if (slow < 0.999) {
      var k = (1 - slow) / (1 - MEGA_SLOW.factor);
      c.save();
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      var vg = c.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      c.globalAlpha = k; c.fillStyle = vg; c.fillRect(0, 0, this.w, this.h);
      var bar = this.h * 0.085 * k;
      c.globalAlpha = 1; c.fillStyle = '#000';
      c.fillRect(0, 0, this.w, bar); c.fillRect(0, this.h - bar, this.w, bar);
      c.globalAlpha = k; c.fillStyle = '#fff'; font(c, Math.max(9, Math.min(12, s * 0.3)), 700); spaced(c, 3); c.textAlign = 'left'; c.textBaseline = 'middle';
      var fpt = this.replay.finalPoint;
      c.fillText(fpt && Math.abs(st.t - fpt.t) < 1000 ? 'FINAL POINT' : 'SLOW MOTION', 14, this.h - bar / 2); spaced(c, 0); c.textBaseline = 'alphabetic';
      c.restore();
    }
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.drawTension(st); c.restore();
    if (st.impact && st.impact.mega) this.drawMegaText(st.impact);
    if (st.dig && st.dig.age > 40) this.drawDigText(st.dig, st);
    if (st.killBlock && st.killBlock.age > 0) this.drawKillBlockText(st.killBlock, st);
    if (st.cannon) this.drawCannon(st);
    var cueOn = st.cue && !st.setFx;
    if (cueOn) { c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.drawCue(st.cue); c.restore(); }
    if (st.cbBanner && !st.setFx && !cueOn) {
      var cbAge = st.t - st.cbBanner.t;
      this.drawMomentumBanner({ team: st.cbBanner.team, on: true, age: cbAge * (MO_BANNER_MS / CB_BANNER_MS), eyebrow: 'COMEBACK' });
    } else if (st.timeout && !st.setFx && !cueOn) {
      this.drawMomentumBanner({ team: st.timeout.team, on: true, age: (st.t - st.timeout.t) * (MO_BANNER_MS / TIMEOUT_MS), eyebrow: 'TIME OUT' });
    } else if (st.moBanner && !st.setFx && !cueOn) this.drawMomentumBanner(st.moBanner);
    // 득점 섬광·세트 종료 띠(화면 기준, 흔들림·확대와 무관)
    if (st.pointFx || st.setFx) {
      c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (st.pointFx) this.drawPointFx(st.pointFx);
      if (st.setFx) this.drawSetFx(st.setFx);
      c.restore();
    }
    if (st.phase === 'end') this.drawHighlights();
  };

  /* ================= v16 액티브 스킬 연출 =================
   * 판정과 무관한 화면 효과예요. 모두 st.sk(= Replay.skillFx(t))만 보고 그려서 되감기·배속·탐색에도 같은 시각엔 같은 그림이에요.
   * 원칙: 가산 합성('lighter') 겹겹이 빛 + 가는 선, 부드러운 가감속, 파티클은 시간식으로 계산(물리·페이드), 무작위 호출 없음(rnd 시드).
   * 성능: shadowBlur 대신 미리 그려 둔 빛 스프라이트(drawImage)를 쓰고, 프레임마다 새 배열·객체를 만들지 않아요.
   * 3스텝보다 4스텝이 더 크고 화려해요(g 배율). */
  var SK_PAL = {
    sky_spike: { main: '#FFD25A', hi: '#FFFFFF', acc: '#8E6BFF' },
    zero_tempo: { main: '#FFE46B', hi: '#FFFFFF', acc: '#49D8FF' },
    absolute_guard: { main: '#7FE6FF', hi: '#E8FBFF', acc: '#FFE08A' },
    hunter: { main: '#FF4D5E', hi: '#FFE3E6', acc: '#FF9AA5' },
    last_stand: { main: '#FF6A3D', hi: '#FFE0C2', acc: '#FFB347' }
  };
  var GH_SKY = { cols: ['#FFE28A', '#B07CFF', '#6D3DFF'], d0: -430, inn: 100, d1: 380, out: 120 };
  var GH_ZT = { cols: ['#FFF0A0', '#5BD8FF', '#FFB020'], d0: -160, inn: 80, d1: 380, out: 140 };
  var GLOW_SPR = {};
  // 부드러운 원형 빛 스프라이트(색별로 한 번만 만들어요). 가산 합성 상태에서 glow()로 찍어요.
  function glowSprite(col) {
    var g = GLOW_SPR[col]; if (g !== undefined) return g;
    if (typeof document === 'undefined') return (GLOW_SPR[col] = null);
    var cv = document.createElement('canvas'); cv.width = cv.height = 64;
    var x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.16, colorA(col, 0.9)); gr.addColorStop(0.5, colorA(col, 0.24)); gr.addColorStop(1, colorA(col, 0));
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return (GLOW_SPR[col] = cv);
  }
  function glow(c, x, y, r, col, a) {
    if (a <= 0.01 || r <= 0.5) return;
    var g = glowSprite(col); if (!g) return;
    c.globalAlpha = a > 1 ? 1 : a; c.drawImage(g, x - r, y - r, r * 2, r * 2);
  }
  function easeOut(a) { a = clamp(a, 0, 1); return 1 - (1 - a) * (1 - a) * (1 - a); }
  // 머리(x0,y0)에서 꼬리(x1,y1)로 가늘어지며 투명해지는 빛 줄기(모션 블러)
  function taper(c, x0, y0, x1, y1, w0, w1, col, a) {
    var dx = x1 - x0, dy = y1 - y0, L = Math.sqrt(dx * dx + dy * dy); if (L < 1 || a <= 0.01) return;
    var nx = -dy / L, ny = dx / L, g = c.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, colorA(col, a)); g.addColorStop(1, colorA(col, 0));
    c.fillStyle = g; c.globalAlpha = 1; c.beginPath();
    c.moveTo(x0 + nx * w0 / 2, y0 + ny * w0 / 2); c.lineTo(x1 + nx * w1 / 2, y1 + ny * w1 / 2);
    c.lineTo(x1 - nx * w1 / 2, y1 - ny * w1 / 2); c.lineTo(x0 - nx * w0 / 2, y0 - ny * w0 / 2); c.closePath(); c.fill();
  }
  // 중심에서 방사되는 가는 빛살(각도 ang, r0→r1)
  function ray(c, x, y, ang, r0, r1) { var ca = Math.cos(ang), sa = Math.sin(ang); c.moveTo(x + ca * r0, y + sa * r0); c.lineTo(x + ca * r1, y + sa * r1); }
  // 스파이크 공의 최근 궤적 점(재사용 배열). 공이 스파이크가 아니면 n = 0
  Renderer.prototype.trailPts = function (st, n, dt) {
    var R = this.replay, s = this.s, tp = this._tp || (this._tp = { x: [], y: [], n: 0 }), k = 0, b;
    for (var i = 0; i < n; i++) { b = i === 0 ? st.ball : R.ballAt(st.t - i * dt); if (!b.vis || b.kind !== 'spike') break; tp.x[k] = this.X(b.x); tp.y[k] = this.Y(b.y) - s * 0.2; k++; }
    tp.n = k; return tp;
  };

  // 발동 이름표: 선수 머리 위에 뜨는 가는 알약(약 1초). 큰 배너 대신이에요. 4스텝은 양옆으로 빛줄이 번져요.
  Renderer.prototype.drawSkillTag = function (st, tg) {
    var p = st.players[tg.pid]; if (!p) return;
    var c = this.ctx, s = this.s, age = tg.age, dur = tg.dur, pal = SK_PAL[tg.key] || SK_PAL.hunter, step4 = tg.step >= 4;
    var inK = smooth(age / 170), outK = age > dur - 380 ? smooth((age - (dur - 380)) / 380) : 0, a = inK * (1 - outK);
    if (a <= 0.01) return;
    var fs = Math.max(9, Math.min(12, s * 0.3)), text = tg.label || SKILL_EN[tg.key] || '';
    var x = this.X(p.x), y = Math.max(16, this.ground - p.jump * s - s * 4.5 - easeOut(age / 500) * s * 0.28);
    c.save(); c.globalAlpha = a; font(c, fs, 700); spaced(c, fs * 0.1); c.textAlign = 'left'; c.textBaseline = 'middle';
    var tw = c.measureText(text).width, h = fs * 1.85, w = tw + fs * 2.1, x0 = x - w / 2, y0 = y - h / 2;
    if (step4) { // 양옆으로 번지는 가는 빛줄
      var ex = w * 0.5 + s * (0.5 + 1.1 * easeOut(age / 420)), lg = c.createLinearGradient(x - ex, y, x + ex, y);
      lg.addColorStop(0, colorA(pal.main, 0)); lg.addColorStop(0.3, colorA(pal.main, 0.55)); lg.addColorStop(0.7, colorA(pal.main, 0.55)); lg.addColorStop(1, colorA(pal.main, 0));
      c.fillStyle = lg; c.fillRect(x - ex, y + h / 2 + 2, ex * 2, 1);
    }
    c.fillStyle = 'rgba(8,12,24,0.66)'; rrect(c, x0, y0, w, h, h / 2); c.fill();
    c.lineWidth = 1; c.strokeStyle = colorA(pal.main, 0.8); rrect(c, x0 + 0.5, y0 + 0.5, w - 1, h - 1, h / 2); c.stroke();
    c.fillStyle = pal.main; c.beginPath(); c.moveTo(x0 + fs * 0.85, y - fs * 0.32); c.lineTo(x0 + fs * 1.17, y); c.lineTo(x0 + fs * 0.85, y + fs * 0.32); c.lineTo(x0 + fs * 0.53, y); c.closePath(); c.fill(); // 작은 마름모
    c.fillStyle = '#FFFFFF'; c.fillText(text, x0 + fs * 1.5, y + 0.5);
    c.restore(); spaced(c, 0);
  };

  // 최후의 저항: 선수 몸을 감싸는 은은한 불씨 오라(느리게 숨 쉬듯) + 위로 오르는 불씨 + 아지랑이. 끝날 때 서서히 꺼져요.
  Renderer.prototype.drawLastStand = function (st) {
    var c = this.ctx, s = this.s, arr = st.sk.ls, t = st.t, i, j;
    for (i = 0; i < arr.length; i++) {
      var w = arr[i], p = st.players[w.p]; if (!p) continue;
      var x = this.X(p.x), feet = this.ground - p.jump * s, cy = feet - s * 0.95, age = w.age;
      var a = smooth(age / 340) * (w.rem < 600 ? smooth(w.rem / 600) : 1); if (a <= 0.01) continue;
      var br = 0.5 + 0.5 * Math.sin(t / 430 + i * 1.7);
      // 아지랑이: 머리 위로 일렁이는 가는 선 3줄(가산 아님)
      c.save(); c.lineWidth = 1.4; c.lineCap = 'round'; c.strokeStyle = 'rgba(255,214,170,1)';
      for (j = 0; j < 3; j++) {
        var bx = x + (j - 1) * s * 0.42, y1 = feet - s * 1.7, y2 = feet - s * 3.5;
        c.globalAlpha = 0.07 * a * (0.6 + 0.4 * Math.sin(t / 300 + j)); c.beginPath(); c.moveTo(bx, y1);
        for (var q = 1; q <= 7; q++) { var f = q / 7; c.lineTo(bx + Math.sin(f * 7 + t / 210 + j * 2.3) * s * 0.07 * (0.3 + f), y1 + (y2 - y1) * f); }
        c.stroke();
      }
      c.restore();
      c.save(); c.globalCompositeOperation = 'lighter';
      glow(c, x, cy, s * (1.55 + 0.18 * br), '#FF4A2A', (0.4 + 0.14 * br) * a);
      glow(c, x, cy + s * 0.1, s * 0.85, '#FFA24A', 0.2 * a);
      // 발밑 달아오른 바닥
      c.save(); c.translate(x, this.ground + 1); c.scale(1, 0.2); glow(c, 0, 0, s * (1.2 + 0.2 * br), '#FF5A2E', 0.55 * a); c.restore();
      c.globalAlpha = a * (0.3 + 0.3 * br); c.lineWidth = 1; c.strokeStyle = '#FFB347';
      c.beginPath(); c.ellipse(x, this.ground + 1, s * (0.6 + 0.35 * br), s * (0.1 + 0.04 * br), 0, 0, 6.3); c.stroke();
      // 불씨(위로 솟다 느려지며 사라져요)
      for (j = 0; j < 14; j++) {
        var per = 1250 + rnd(j + 40) * 1000, ph = (t / per + rnd(j * 3.1 + i)) % 1, rise = ph * (1.25 - 0.25 * ph);
        var ex = x + (rnd(j + 9 + i) - 0.5) * s * 0.95 + Math.sin(t / 260 + j * 2.1) * s * 0.1 * ph, ey = feet - s * (0.08 + 2.5 * rise);
        var ea = a * Math.pow(1 - ph, 1.2) * Math.min(1, ph * 9) * (0.72 + 0.28 * Math.sin(t / 55 + j * 5));
        glow(c, ex, ey, s * (0.05 + 0.07 * rnd(j + 70)) * (1 - ph * 0.5) * 3, ph < 0.3 ? '#FFE08A' : ph < 0.65 ? '#FF8A3D' : '#FF3B2E', ea);
      }
      // 발동 순간: 몸 주위로 번지는 얇은 고리와 불똥
      if (age < 520) {
        var k = age / 520; c.globalAlpha = (1 - k) * 0.85; c.lineWidth = 1.3; c.strokeStyle = '#FFD7A0';
        c.beginPath(); c.ellipse(x, cy, s * (0.5 + 1.5 * easeOut(k)), s * (0.8 + 1.7 * easeOut(k)), 0, 0, 6.3); c.stroke();
        c.beginPath(); for (j = 0; j < 9; j++) ray(c, x, cy, rnd(j + 5) * 6.283, s * (0.8 + 0.9 * easeOut(k)), s * (1.0 + 1.5 * easeOut(k) + 0.4 * rnd(j))); c.stroke();
      }
      c.restore();
    }
  };

  // 월드(코트) 좌표계 효과들을 한곳에서 호출
  Renderer.prototype.drawSkillWorld = function (st) {
    var k = st.sk, i;
    if (k.zt) this.drawZeroTempo(st);
    if (k.sky) this.drawSky(st);
    if (k.guard) this.drawGuard(st);
    if (k.hunts) for (i = 0; i < k.hunts.length; i++) this.drawHunt(st, k.hunts[i]);
    if (k.tags) for (i = 0; i < k.tags.length; i++) this.drawSkillTag(st, k.tags[i]);
  };

  // 제로 템포: 토스 궤적을 따라 날카로운 전기 아크(금·백색, 시안 색수차), 속공 공에 번개와 불꽃, 공격수 잔상
  var ZT_COL = { core: '#FFFFFF', mid: '#FFE46B', edge: '#FFB020', cy: '#49D8FF' };
  // 점 배열을 따라 흔들리는 아크를 한 줄 그려요(양 끝은 흔들림이 줄어요)
  function arcLine(c, xs, ys, n, amp, seed, ox) {
    c.beginPath(); c.moveTo(xs[0] + ox, ys[0]);
    for (var i = 1; i < n; i++) { var e = Math.sin(Math.PI * i / (n - 1)), jt = (rnd(seed + i * 5.1) - 0.5) * 2 * amp * e; c.lineTo(xs[i] + jt * 0.5 + ox, ys[i] + jt); }
    c.stroke();
  }
  Renderer.prototype.drawZeroTempo = function (st) {
    var c = this.ctx, s = this.s, t = st.t, z = st.sk.zt.z, fl = Math.floor(t / 40), R = this.replay, i, n, b;
    var zp = this._zp || (this._zp = { x: [], y: [] }), g = 1.3;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.globalCompositeOperation = 'lighter';
    // 1) 토스 궤적: 세터 손 → 공이 날아간 자리까지 날카로운 아크
    if (t >= z.setT && t < z.hitT + 180) {
      var te = Math.min(t, z.hitT), fa = t > z.hitT ? 1 - (t - z.hitT) / 180 : 1; n = 0;
      for (i = 0; i <= 8; i++) { b = R.ballAt(z.setT + (te - z.setT) * i / 8 + (i === 0 ? 1 : 0)); if (!b.vis || b.kind === 'toss') continue; zp.x[n] = this.X(b.x); zp.y[n] = this.Y(b.y) - s * 0.2; n++; }
      if (n >= 2) {
        c.globalAlpha = 0.16 * fa; c.strokeStyle = ZT_COL.mid; c.lineWidth = s * 0.34; arcLine(c, zp.x, zp.y, n, s * 0.22, fl, 0);
        c.globalAlpha = 0.55 * fa; c.strokeStyle = ZT_COL.cy; c.lineWidth = 1; arcLine(c, zp.x, zp.y, n, s * 0.42, fl + 7, 1.5);
        c.globalAlpha = 0.9 * fa; c.strokeStyle = ZT_COL.mid; c.lineWidth = 1.8; arcLine(c, zp.x, zp.y, n, s * 0.42, fl, 0);
        c.globalAlpha = fa; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; arcLine(c, zp.x, zp.y, n, s * 0.26, fl + 3, 0);
        var mi = Math.max(1, n >> 1); c.globalAlpha = 0.85 * fa; c.strokeStyle = ZT_COL.mid; c.lineWidth = 1;
        for (i = 0; i < 2; i++) bolt(c, zp.x[mi], zp.y[mi], zp.x[mi] + (rnd(fl + i * 9) - 0.5) * s * 1.7, zp.y[mi] - s * (0.3 + 0.8 * rnd(fl + 4 + i)), fl + 3 + i, s * 0.1, 4);
      }
    }
    // 2) 세터 손 섬광 + 가는 빛살
    var sp = z.setter && st.players[z.setter];
    if (sp && t - z.setT >= 0 && t - z.setT < 300) {
      var sk = 1 - (t - z.setT) / 300, sx = this.X(sp.x), sy = this.ground - sp.jump * s - s * 2.2;
      glow(c, sx, sy, s * 1.5 * g, ZT_COL.mid, 0.9 * sk); glow(c, sx, sy, s * 0.5, '#FFFFFF', sk);
      c.globalAlpha = sk * 0.9; c.lineWidth = 1; c.strokeStyle = '#FFFFFF'; c.beginPath();
      for (i = 0; i < 6; i++) ray(c, sx, sy, i * 1.047 + 0.4, s * 0.3, s * (0.8 + 1.1 * easeOut(1 - sk) + 0.3 * rnd(i)));
      c.stroke();
    }
    // 3) 때린 공: 궤적을 따라 번개 + 머리 쪽 섬광 + 불꽃 스파크
    if (t >= z.hitT && t < z.endT + 220 && st.ball.vis && st.ball.kind === 'spike') {
      var tp = this.trailPts(st, 11, 14); n = tp.n;
      if (n >= 2) {
        var ha = Math.min(1, (z.endT + 220 - t) / 220);
        taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.7, s * 0.05, ZT_COL.edge, 0.35 * ha);
        for (var q = 0; q < 4; q++) {
          c.globalAlpha = ha * (q === 3 ? 1 : 0.6); c.strokeStyle = q === 0 ? ZT_COL.edge : q === 1 ? ZT_COL.cy : q === 2 ? ZT_COL.mid : '#FFFFFF'; c.lineWidth = q === 0 ? 4.5 : q === 3 ? 1 : 1.6;
          bolt(c, tp.x[0] + (q === 1 ? 1.5 : 0), tp.y[0], tp.x[n - 1], tp.y[n - 1], fl * 3 + q * 11, s * (q === 3 ? 0.18 : 0.28), 9);
        }
        glow(c, tp.x[0], tp.y[0], s * 1.5, ZT_COL.mid, 0.8 * ha); glow(c, tp.x[0], tp.y[0], s * 0.55, '#FFFFFF', ha);
        c.globalAlpha = 0.9 * ha; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1;
        for (i = 0; i < 4; i++) { var an = rnd(fl * 5 + i) * 6.283, rr = s * (0.35 + 0.55 * rnd(fl + i * 3)); bolt(c, tp.x[0], tp.y[0], tp.x[0] + Math.cos(an) * rr, tp.y[0] + Math.sin(an) * rr, fl + i, s * 0.06, 3); }
        for (i = 1; i < n; i += 2) glow(c, tp.x[i] + (rnd(fl + i) - 0.5) * s * 0.5, tp.y[i] + (rnd(fl + i * 2) - 0.5) * s * 0.5, s * 0.16, ZT_COL.mid, 0.8 * ha * (1 - i / n));
      }
    }
    c.restore();
  };

  // 선수 잔상(몸 실루엣을 팔레트 색으로 가산 합성). pal: GH_SKY / GH_ZT
  Renderer.prototype.drawSkyGhosts = function (p, st, d, pal) {
    if (typeof document === 'undefined') return;
    var R = this.replay, main = this.ctx, cv = this.canvas, g = this._gh || (this._gh = document.createElement('canvas'));
    if (g.width !== cv.width || g.height !== cv.height) { g.width = cv.width; g.height = cv.height; }
    var gc = g.getContext('2d'), tf = main.getTransform(), env = clamp(Math.min((d - pal.d0) / pal.inn, (pal.d1 - d) / pal.out), 0, 1);
    if (env <= 0) return;
    for (var i = 3; i >= 1; i--) {
      var s2 = R.stateAt(st.t - i * 55), q = s2.players[p.id]; if (!q) continue;
      gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalCompositeOperation = 'source-over'; gc.clearRect(0, 0, g.width, g.height); gc.setTransform(tf);
      this.ctx = gc; this._ghosting = true; try { this.drawPlayer(q, s2); } catch (e) {} this._ghosting = false; this.ctx = main;
      gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalAlpha = 1; gc.globalCompositeOperation = 'source-atop'; gc.fillStyle = pal.cols[i - 1]; gc.fillRect(0, 0, g.width, g.height);
      main.save(); main.setTransform(1, 0, 0, 1, 0, 0); main.globalCompositeOperation = 'lighter'; main.globalAlpha = env * (0.6 - 0.14 * i); main.drawImage(g, 0, 0); main.restore();
    }
  };

  // 스카이 스파이크: 도약 빛줄기 → 타격 점화 → 모션 블러 줄기 → 착지 충격(섬광·고리·파편)
  var SKY_COL = { core: '#FFFFFF', gold: '#FFD25A', mid: '#B07CFF', edge: '#6D3DFF' };
  Renderer.prototype.drawSky = function (st) {
    var c = this.ctx, s = this.s, t = st.t, sk = st.sk.sky, a = sk.a, d = sk.d, p = st.players[a.p], i, g = 1.35;
    if (p) {
      var x = this.X(p.x), feet = this.ground - p.jump * s, body = feet - s * 1.0;
      // 1) 도약: 발밑에서 몸까지 솟는 빛 기둥(가는 선 + 부드러운 빛) + 오르는 입자 + 발밑 고리
      if (d > -560 && d < 380) {
        var u = clamp((d + 560) / 520, 0, 1), fa = d < 0 ? 1 : 1 - d / 380, hgt = Math.max(0, this.ground - body);
        c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
        if (hgt > 4) {
          var cg = c.createLinearGradient(0, this.ground, 0, body);
          cg.addColorStop(0, colorA(SKY_COL.mid, 0)); cg.addColorStop(0.55, colorA(SKY_COL.gold, 0.2)); cg.addColorStop(1, colorA('#FFFFFF', 0.5));
          c.globalAlpha = fa; c.fillStyle = cg; c.fillRect(x - s * 0.3, body, s * 0.6, hgt);
          c.lineWidth = 1; c.strokeStyle = '#FFFFFF';
          for (i = -1; i <= 1; i++) { c.globalAlpha = fa * (i ? 0.45 : 0.85); c.beginPath(); c.moveTo(x + i * s * 0.2, this.ground); c.lineTo(x + i * s * 0.2, body + Math.abs(i) * s * 0.5); c.stroke(); }
          for (i = 0; i < 12; i++) {
            var fr = clamp(u * (1.2 + 0.5 * rnd(i + 3)) - rnd(i + 11) * 0.5, 0, 1), my = this.ground - hgt * fr, mx = x + (rnd(i) - 0.5) * s * 0.8;
            glow(c, mx, my, s * 0.13 * (0.6 + rnd(i + 5)), i % 3 ? SKY_COL.gold : SKY_COL.mid, fa * (0.35 + 0.65 * rnd(i + 8)) * (fr > 0 ? 1 : 0));
            c.globalAlpha = fa * 0.35; c.beginPath(); c.moveTo(mx, my); c.lineTo(mx, my + s * (0.3 + 0.5 * rnd(i + 2))); c.stroke();
          }
        }
        if (d < -180) { var rk = clamp((d + 560) / 380, 0, 1); glow(c, x, this.ground, s * 2.2 * g, SKY_COL.gold, 0.3 * (1 - rk)); }
        for (i = 0; i < 2; i++) { var rr = clamp(u * 1.4 - i * 0.25, 0, 1); if (rr <= 0) continue; c.globalAlpha = (1 - rr) * 0.9 * fa; c.lineWidth = 1.2; c.strokeStyle = i ? SKY_COL.mid : '#FFFFFF'; c.beginPath(); c.ellipse(x, this.ground + 1, s * (0.4 + 1.9 * easeOut(rr)), s * (0.07 + 0.14 * easeOut(rr)), 0, 0, 6.3); c.stroke(); }
        c.restore();
      }
      // 2) 타격 순간 점화: 손에서 터지는 섬광, 가는 빛살, 고리(전체 화면을 하얗게 덮지 않아요)
      if (d >= 0 && d < 240) {
        var hd = this.handAt(st, a.p), fk = 1 - d / 240;
        if (hd) {
          c.save(); c.globalCompositeOperation = 'lighter';
          glow(c, hd.x, hd.y, s * 3 * g * (0.6 + 0.4 * easeOut(d / 120)), SKY_COL.gold, fk); glow(c, hd.x, hd.y, s * 1.1, '#FFFFFF', fk);
          c.lineWidth = 1.2; c.strokeStyle = '#FFFFFF'; c.globalAlpha = fk; c.beginPath();
          for (i = 0; i < 8; i++) ray(c, hd.x, hd.y, i * 0.785 + 0.2, s * 0.4, s * (0.9 + 2.4 * easeOut(d / 240) * (i % 2 ? 0.6 : 1)));
          c.stroke();
          c.globalAlpha = fk * 0.8; c.strokeStyle = SKY_COL.mid; c.beginPath(); c.arc(hd.x, hd.y, s * (0.3 + 1.7 * easeOut(d / 240)), 0, 6.3); c.stroke();
          c.restore();
        }
      }
    }
    // 화면 위로 올라간 토스 공 표시(최고 7m대라 화면 윗선을 넘어요): 가는 화살표와 높이
    var b = st.ball;
    if (d < 0 && b.vis && b.kind === 'set' && b.y > VIEW_TOP - 0.15) {
      var mx2 = clamp(this.X(b.x), 16, this.w - 16);
      c.save(); c.fillStyle = SKY_COL.gold; c.globalAlpha = 0.9;
      c.beginPath(); c.moveTo(mx2, 6); c.lineTo(mx2 - 6, 16); c.lineTo(mx2 + 6, 16); c.closePath(); c.fill();
      pill(c, mx2, 52, a.h + ' m', { fs: Math.max(9, Math.min(12, s * 0.3)), color: SKY_COL.gold, dot: SKY_COL.gold });
      c.restore();
    }
    // 3) 때린 공: 모션 블러 줄기(보라→금→백) + 입자 + 머리 점화
    if (d >= 0 && b.vis && b.kind === 'spike') {
      var tp = this.trailPts(st, 10, 16), n = tp.n;
      c.save(); c.globalCompositeOperation = 'lighter';
      if (n >= 2) {
        var ha = Math.min(1, d / 60);
        taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 1.0 * g, s * 0.1, SKY_COL.edge, 0.38 * ha);
        taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.62, s * 0.06, SKY_COL.gold, 0.6 * ha);
        taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.2, s * 0.02, '#FFFFFF', 0.95 * ha);
        for (i = 1; i < n; i++) { var fl2 = Math.floor(t / 50) + i; glow(c, tp.x[i] + (rnd(fl2) - 0.5) * s * 0.7, tp.y[i] + (rnd(fl2 + 9) - 0.5) * s * 0.7, s * 0.15 * (1 - i / n), i % 2 ? SKY_COL.gold : SKY_COL.mid, 0.9 * (1 - i / n) * ha); }
      }
      if (n >= 1) { glow(c, tp.x[0], tp.y[0], s * 1.15 * g, SKY_COL.gold, 0.75); glow(c, tp.x[0], tp.y[0], s * 0.5, '#FFFFFF', 1); }
      c.restore();
    }
    // 4) 착지: 섬광 → 얇은 고리 3겹 → 가는 빛기둥 → 균열 → 중력 받는 파편
    var ld = t - a.landT;
    if (a.ground && a.landX != null && ld >= 0 && ld < 1000) {
      var lx = this.X(a.landX), ly = this.ground, f = ld / 1000, cols = [SKY_COL.core, SKY_COL.gold, SKY_COL.mid];
      c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      if (ld < 260) { var ik = 1 - ld / 260; glow(c, lx, ly - s * 0.2, s * 3 * g * (0.5 + 0.5 * easeOut(ld / 140)), SKY_COL.gold, 0.55 * ik); glow(c, lx, ly - s * 0.2, s * 0.9, '#FFFFFF', 0.7 * ik); }
      for (i = 0; i < 3; i++) {
        var ff = clamp(ld / 800 * 1.3 - i * 0.12, 0, 1); if (ff <= 0) continue;
        c.globalAlpha = (1 - ff) * 0.95; c.strokeStyle = cols[i]; c.lineWidth = 0.8 + 2.2 * (1 - ff);
        c.beginPath(); c.ellipse(lx, ly, s * (0.5 + (4.4 + i * 1.4) * easeOut(ff)), s * (0.1 + 0.55 * easeOut(ff)), 0, 0, 6.3); c.stroke();
      }
      if (ld < 300) { var pg = c.createLinearGradient(lx, ly, lx, ly - s * 6.5); pg.addColorStop(0, colorA('#FFFFFF', 0.9)); pg.addColorStop(0.4, colorA(SKY_COL.gold, 0.45)); pg.addColorStop(1, colorA(SKY_COL.mid, 0)); c.globalAlpha = 1 - ld / 300; c.fillStyle = pg; var pw = s * 0.22 * (1 - ld / 400); c.fillRect(lx - pw, ly - s * 6.5, pw * 2, s * 6.5); }
      c.lineWidth = 1; c.strokeStyle = SKY_COL.gold; var ck = easeOut(ld / 220);
      for (i = 0; i < 8; i++) { var sd = i % 2 ? 1 : -1; c.globalAlpha = (1 - f) * 0.85; bolt(c, lx, ly, lx + sd * s * (1.2 + 3.4 * rnd(i)) * ck, ly + s * (0.04 + 0.18 * rnd(i + 4)), i, s * 0.08, 4); }
      var tt = ld / 1000, G = s * 22, vi, qx, qy, vx, vy;
      c.lineWidth = 1.4;
      for (i = 0; i < 24; i++) {
        var spd = s * (4 + 9 * rnd(i + 31)), an2 = -Math.PI * (0.08 + 0.84 * rnd(i + 20));
        vx = Math.cos(an2) * spd; vy = Math.sin(an2) * spd; qx = lx + vx * tt; qy = ly + vy * tt + 0.5 * G * tt * tt;
        var rest = qy > ly; if (rest) qy = ly;
        var pa = (1 - f) * (rest ? 0.4 : 0.95); if (pa <= 0.01) continue;
        c.globalAlpha = pa; c.strokeStyle = i % 3 ? SKY_COL.gold : '#FFFFFF';
        vi = rest ? 0 : vy + G * tt; c.beginPath(); c.moveTo(qx, qy); c.lineTo(qx - vx * 0.022, qy - vi * 0.022); c.stroke();
      }
      c.restore();
    }
  };

  // 절대 방어: 결정(육각 셀)으로 이뤄진 반구 방벽. 가장자리부터 하나씩 맺히고, 공을 받아 내는 순간 파편으로 깨져 흩어져요.
  var HEXC = (function () {
    var cells = [], hr = 0.2, dx = Math.sqrt(3) * hr, dy = 1.5 * hr;
    for (var row = 0; row * dy + hr <= 1.02; row++) for (var col = -6; col <= 6; col++) {
      var u = col * dx + (row % 2 ? dx / 2 : 0), v = row * dy + hr, rr = Math.sqrt(u * u + v * v);
      if (rr <= 0.97) cells.push({ u: u, v: v, r: rr });
    }
    return { cells: cells, hr: hr };
  })();
  var HX = [], HY = [];
  (function () { for (var k = 0; k < 6; k++) { HX[k] = Math.cos(-Math.PI / 2 + k * Math.PI / 3); HY[k] = Math.sin(-Math.PI / 2 + k * Math.PI / 3); } })();
  var GD_COL = { main: '#7FE6FF', pale: '#E8FBFF', gold: '#FFE08A' };
  Renderer.prototype.drawGuard = function (st) {
    var c = this.ctx, s = this.s, t = st.t, gd = st.sk.guard, g = gd.g, d = gd.d, p = st.players[g.p]; if (!p) return;
    var x = this.X(p.x), face = p.team === 0 ? 1 : -1, ground = this.ground, R = s * 1.75, RY = R * 1.1, i, cells = HEXC.cells, n = cells.length;
    var ex = HEXC.hr * R * 0.92, ey = HEXC.hr * RY * 0.92, hx = x + face * 0.82 * R, hy = ground - 0.5 * RY;
    c.save(); c.lineJoin = 'round'; c.lineCap = 'round'; c.globalCompositeOperation = 'lighter';
    var cell, cx, cy, k, v, vx, vy;
    if (d < 70) {
      var env = d < -120 ? smooth((d + 350) / 230) : 1;
      if (env > 0.01) {
        // 안쪽 은은한 빛 + 바닥 가는 호
        var bg = c.createRadialGradient(x, ground - RY * 0.45, RY * 0.1, x, ground - RY * 0.3, R * 1.1);
        bg.addColorStop(0, colorA(GD_COL.main, 0)); bg.addColorStop(0.75, colorA(GD_COL.main, 0.1)); bg.addColorStop(1, colorA(GD_COL.gold, 0.32));
        c.globalAlpha = env; c.fillStyle = bg; c.beginPath(); c.ellipse(x, ground, R, RY, 0, Math.PI, 2 * Math.PI); c.closePath(); c.fill();
        var band = ((t / 760) % 1.7) - 0.35;
        c.fillStyle = GD_COL.main; c.strokeStyle = GD_COL.pale; c.lineWidth = 1;
        for (i = 0; i < n; i++) {
          cell = cells[i]; k = clamp((d + 350) / 190 * 1.35 - cell.r * 0.8, 0, 1); if (k <= 0) continue;
          var hl = Math.max(0, 1 - Math.abs((cell.u + 1) / 2 - band) * 5), near = d >= 0 ? Math.max(0, 1 - Math.hypot(cell.u - face * 0.82, cell.v - 0.5) * 1.6) : 0;
          var sc = 0.65 + 0.35 * easeOut(k), pop = k < 1 ? 1 - k : 0;
          cx = x + cell.u * R; cy = ground - cell.v * RY;
          c.beginPath(); for (v = 0; v < 6; v++) { vx = cx + HX[v] * ex * sc; vy = cy + HY[v] * ey * sc; if (v) c.lineTo(vx, vy); else c.moveTo(vx, vy); } c.closePath();
          c.globalAlpha = env * k * (0.06 + 0.2 * hl + 0.3 * pop + 0.35 * near); c.fill();
          c.globalAlpha = env * k * (0.4 + 0.4 * hl + 0.5 * pop + 0.5 * near); c.stroke();
        }
        // 테두리: 아래 넓은 빛 + 가는 선, 훑고 지나가는 빛
        c.lineWidth = 4; c.strokeStyle = GD_COL.main; c.globalAlpha = env * 0.14; c.beginPath(); c.ellipse(x, ground, R, RY, 0, Math.PI, 2 * Math.PI); c.stroke();
        c.lineWidth = 1.2; c.strokeStyle = GD_COL.gold; c.globalAlpha = env * 0.85; c.beginPath(); c.ellipse(x, ground, R, RY, 0, Math.PI, 2 * Math.PI); c.stroke();
        var sw = Math.PI + ((t / 700) % 1) * Math.PI; c.strokeStyle = '#FFFFFF'; c.lineWidth = 2; c.globalAlpha = env;
        c.beginPath(); c.ellipse(x, ground, R, RY, 0, Math.max(Math.PI, sw - 0.3), Math.min(2 * Math.PI, sw + 0.04)); c.stroke();
      }
    } else {
      // 산산이 깨진 조각: 충돌 지점에서 멀어지며 회전·낙하·페이드
      var ds = d - 70, tt = ds / 1000, kk = clamp(ds / 780, 0, 1), fadeA = Math.pow(1 - kk, 1.3);
      if (fadeA > 0.01) {
        c.fillStyle = GD_COL.main; c.strokeStyle = GD_COL.pale; c.lineWidth = 1;
        for (i = 0; i < n; i++) {
          cell = cells[i]; cx = x + cell.u * R; cy = ground - cell.v * RY;
          var dxx = cx - hx, dyy = cy - hy, L = Math.sqrt(dxx * dxx + dyy * dyy) || 1, spd = s * (2.2 + 3.6 * rnd(i * 1.7 + 3)) * (1.5 - 0.9 * Math.min(1, L / (R * 1.7)));
          var ox = dxx / L * spd * tt, oy = dyy / L * spd * tt - s * 1.3 * tt + 0.5 * s * 15 * tt * tt;
          var bx = cx + ox, by = cy + oy, grounded = by > ground; if (grounded) by = ground - 1;
          var rot = (rnd(i + 4) - 0.5) * 10 * tt, cr = Math.cos(rot), sr = Math.sin(rot), j0 = Math.floor(rnd(i + 8) * 6), tri = rnd(i + 12) < 0.55, sc2 = 1 - 0.4 * kk;
          c.beginPath();
          if (tri) { for (v = 0; v < 3; v++) { var hv = (j0 + v * 2) % 6, px = HX[hv] * ex * sc2, py = HY[hv] * ey * sc2; vx = bx + px * cr - py * sr; vy = by + px * sr + py * cr; if (v) c.lineTo(vx, vy); else c.moveTo(vx, vy); } }
          else { for (v = 0; v < 4; v++) { var hv2 = (j0 + v) % 6, px2 = (v === 3 ? 0 : HX[hv2]) * ex * sc2, py2 = (v === 3 ? 0 : HY[hv2]) * ey * sc2; vx = bx + px2 * cr - py2 * sr; vy = by + px2 * sr + py2 * cr; if (v) c.lineTo(vx, vy); else c.moveTo(vx, vy); } }
          c.closePath(); c.globalAlpha = fadeA * (grounded ? 0.5 : 1) * 0.22; c.fill(); c.globalAlpha = fadeA * (grounded ? 0.5 : 1) * 0.9; c.stroke();
        }
        // 바닥에 남는 희미한 호
        c.globalAlpha = fadeA * 0.35; c.strokeStyle = GD_COL.main; c.beginPath(); c.ellipse(x, ground, R, RY * 0.12, 0, 0, 6.3); c.stroke();
      }
    }
    // 충돌: 파문 두 겹 + 섬광 + 불똥
    if (d >= 0 && d < 560) {
      var fk = d / 560;
      if (d < 200) { glow(c, hx, hy, s * 1.9 * (0.6 + 0.4 * easeOut(d / 120)), GD_COL.main, 1 - d / 200); glow(c, hx, hy, s * 0.7, '#FFFFFF', 1 - d / 200); }
      c.lineWidth = 1.2; c.strokeStyle = '#FFFFFF';
      for (i = 0; i < 2; i++) { var rk = clamp(fk * 1.4 - i * 0.2, 0, 1); if (rk <= 0) continue; c.globalAlpha = (1 - rk) * 0.9; c.beginPath(); c.arc(hx, hy, s * (0.2 + 1.5 * easeOut(rk)), 0, 6.3); c.stroke(); }
      c.strokeStyle = GD_COL.gold; c.globalAlpha = (1 - fk) * 0.9; c.lineWidth = 1; c.beginPath();
      for (i = 0; i < 10; i++) { var ang = -Math.PI * (0.5 - 0.5 * face) + (rnd(i + 2) - 0.5) * 2.6, r0 = s * (0.2 + 0.5 * easeOut(fk)), r1 = r0 + s * (0.3 + 0.9 * rnd(i + 6)) * (1 - fk * 0.5); ray(c, hx, hy, ang, r0, r1 + s * 1.4 * easeOut(fk) * rnd(i + 9)); }
      c.stroke();
    }
    c.restore();
  };

  // 헌터: 목표 선수 몸에 조여 드는 조준경 → 헌터 손에서 목표로 뻗는 가는 레이저 → 스파이크 때 붉은 줄기
  Renderer.prototype.drawHunt = function (st, hh) {
    var p = st.players[hh.h.target]; if (!p) return;
    var c = this.ctx, s = this.s, t = st.t, age = hh.age, h = hh.h, a = smooth(age / 140) * Math.min(1, (h.t1 - t) / 260), i;
    if (a <= 0.01) return;
    var conv = easeOut(age / 520), lock = age >= 520, pulse = lock ? 0.5 + 0.5 * Math.sin(t / 110) : 0;
    var Rf = s * 0.95, Rr = Rf * (1 + 1.7 * (1 - conv)), rot = (1 - conv) * 1.9;
    var cx = this.X(p.x), cy = this.ground - p.jump * s - s * 1.2, RED = '#FF4D5E', PALE = '#FFE3E6';
    c.save(); c.lineCap = 'round'; c.globalCompositeOperation = 'lighter';
    // 레이저 가이드(헌터 손 → 목표): 점점 뻗고, 스파이크가 맞으면 사라져요
    var hd = this.handAt(st, h.p);
    if (hd) {
      var lp = easeOut(age / 360), la = a * (h.hitT != null && t > h.hitT ? Math.max(0, 1 - (t - h.hitT) / 140) : 1), lx = hd.x + (cx - hd.x) * lp, ly = hd.y + (cy - hd.y) * lp;
      if (la > 0.01) {
        c.globalAlpha = la * 0.16; c.strokeStyle = RED; c.lineWidth = 3.5; c.beginPath(); c.moveTo(hd.x, hd.y); c.lineTo(lx, ly); c.stroke();
        c.globalAlpha = la * 0.8; c.strokeStyle = '#FF8A96'; c.lineWidth = 1; c.beginPath(); c.moveTo(hd.x, hd.y); c.lineTo(lx, ly); c.stroke();
        if (lp > 0.2) { var pf = (t % 650) / 650; glow(c, hd.x + (lx - hd.x) * pf, hd.y + (ly - hd.y) * pf, s * 0.22, RED, la * 0.9 * Math.sin(Math.PI * pf)); }
        glow(c, hd.x, hd.y, s * 0.4, RED, la * 0.7);
      }
    }
    // 조준경
    c.translate(cx, cy);
    glow(c, 0, 0, Rf * (1.5 + 0.2 * pulse), RED, a * (0.12 + 0.2 * conv));
    c.strokeStyle = RED; c.lineWidth = Math.max(1, s * 0.04);
    c.globalAlpha = a * (0.55 + 0.35 * conv); c.beginPath(); c.arc(0, 0, Rf * 0.62, 0, 6.283); c.stroke(); // 안쪽 얇은 고리
    c.strokeStyle = lock ? PALE : '#FF8A96'; c.globalAlpha = a; c.beginPath();
    for (i = 0; i < 4; i++) { var a0 = rot + i * Math.PI / 2 + 0.16; c.moveTo(Math.cos(a0) * Rr, Math.sin(a0) * Rr); c.arc(0, 0, Rr, a0, a0 + Math.PI / 2 - 0.32); } // 끊어진 바깥 고리
    c.stroke();
    c.strokeStyle = RED; c.lineWidth = 1; c.globalAlpha = a * 0.9; c.beginPath();
    for (i = 0; i < 4; i++) ray(c, 0, 0, rot + i * Math.PI / 2 + Math.PI / 4, Rr * 0.9, Rr * 1.2 + s * 0.12 * pulse); // 바깥 눈금
    for (i = 0; i < 4; i++) ray(c, 0, 0, i * Math.PI / 2, Rf * 0.16, Rf * 0.4); // 십자선
    c.stroke();
    glow(c, 0, 0, s * (0.14 + 0.05 * pulse), RED, a);
    if (lock) {
      var lk = age - 520;
      if (lk < 360) { c.globalAlpha = a * (1 - lk / 360); c.strokeStyle = PALE; c.lineWidth = 1.2; c.beginPath(); c.arc(0, 0, Rf * (1 + 1.1 * easeOut(lk / 360)), 0, 6.283); c.stroke(); glow(c, 0, 0, Rf * 1.4, '#FFFFFF', (1 - lk / 200 > 0 ? 1 - lk / 200 : 0) * 0.5 * a); }
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = a * (0.65 + 0.3 * pulse); c.fillStyle = PALE; font(c, Math.max(8, Math.min(10, s * 0.25)), 700); spaced(c, 2); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('LOCK', 0, -Rf * 1.55); spaced(c, 0);
    }
    c.restore();
    // 스파이크 때 붉은 줄기(모션 블러)
    if (st.ball.vis && st.ball.kind === 'spike' && h.hitT != null && t >= h.hitT - 20 && t < h.t1) {
      var tp = this.trailPts(st, 9, 15), n = tp.n;
      if (n >= 1) {
        c.save(); c.globalCompositeOperation = 'lighter';
        if (n >= 2) {
          taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.85, s * 0.05, '#FF2D4A', 0.34);
          taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.4, s * 0.04, RED, 0.7);
          taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.13, s * 0.02, PALE, 0.95);
          for (i = 2; i < n; i += 2) glow(c, tp.x[i] + (rnd(Math.floor(t / 50) + i) - 0.5) * s * 0.5, tp.y[i] + (rnd(i + 13) - 0.5) * s * 0.5, s * 0.12, '#FF6B7A', 0.8 * (1 - i / n));
        }
        glow(c, tp.x[0], tp.y[0], s * 0.95, RED, 0.7); glow(c, tp.x[0], tp.y[0], s * 0.4, '#FFFFFF', 0.95);
        c.restore();
      }
    }
  };

  // 긴장감(화면 가장자리): 세트·매치 포인트 랠리엔 그 팀 색이 심장 박동처럼 두 번씩 뛰고,
  // 오래 이어지는 랠리(12번 이상)는 주고받을수록 가장자리가 금빛으로 달아올라요.
  Renderer.prototype.drawTension = function (st) {
    if (st.phase !== 'play' || !st.rallyOn) return;
    var c = this.ctx, w = this.w, h = this.h, col = null, a = 0;
    if (st.gamePoint) {
      var ph = (st.t % 1100) / 1100, beat = Math.max(Math.exp(-ph * 14), 0.7 * Math.exp(-Math.max(0, ph - 0.22) * 14) * (ph > 0.22 ? 1 : 0));
      col = this.th[st.gamePoint.team].glow; a = (st.gamePoint.match ? 0.5 : 0.36) * (0.3 + 0.7 * beat);
    } else if (st.rally >= HOT_RALLY) {
      col = '#FFD25A'; a = Math.min(0.26, 0.06 + (st.rally - HOT_RALLY) * 0.025) * (0.8 + 0.2 * Math.sin(st.t / 180));
    }
    if (!col) return;
    var g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.62);
    g.addColorStop(0, colorA(col, 0)); g.addColorStop(1, colorA(col, 1));
    c.globalAlpha = a; c.fillStyle = g; c.fillRect(0, 0, w, h); c.globalAlpha = 1;
  };

  // 상황 배너(화면 가운데): 작은 머리말 + 넓게 벌린 큰 단어(빛) + 양옆으로 뻗는 빛줄 + 알약 설명
  var CUE_STYLE = {
    ace: function (th, q) { return { eye: 'SERVICE', word: 'ACE', col: th[q.team].glow, sub: th[q.team].label + ' 서브 득점' + (q.deuce ? ' · 듀스' : '') }; },
    rally: function (th, q) { return { eye: q.n + ' TOUCHES', word: 'WHAT A RALLY', col: '#FFD25A', sub: th[q.team].label + ' 긴 랠리 끝 득점' + (q.deuce ? ' · 듀스' : '') }; },
    saved: function (th, q) { return { eye: q.match ? 'MATCH POINT' : 'SET POINT', word: 'SAVED', col: th[q.team].glow, sub: th[q.team].label + ' 위기 탈출' + (q.deuce ? ' · 듀스' : '') }; },
    deuce: function (th, q) { return { eye: q.score[0] + ' : ' + q.score[1], word: 'DEUCE', col: '#FFFFFF', sub: '2점 앞서야 세트 획득', two: [th[0].glow, th[1].glow] }; }
  };
  Renderer.prototype.drawCue = function (q) {
    var mk = CUE_STYLE[q.kind]; if (!mk) return;
    var c = this.ctx, w = this.w, h = this.h, s = this.s, sty = mk(this.th, q), age = q.age;
    var k = age < 180 ? smooth(age / 180) : age > CUE_MS - 300 ? 1 - smooth((age - (CUE_MS - 300)) / 300) : 1;
    var cy = this.bannerY(0.44, 110), fs = Math.max(20, Math.min(46, s * (sty.word.length > 6 ? 0.95 : 1.3)));
    var pop = age < 140 ? 1.35 - 0.35 * smooth(age / 140) : 1;
    c.save(); c.globalAlpha = k;
    // 뒤를 살짝 어둡게 깔아 글자가 잘 보이게
    var bg = c.createLinearGradient(0, cy - fs * 1.6, 0, cy + fs * 1.4);
    bg.addColorStop(0, 'rgba(5,8,16,0)'); bg.addColorStop(0.5, 'rgba(5,8,16,0.55)'); bg.addColorStop(1, 'rgba(5,8,16,0)');
    c.fillStyle = bg; c.fillRect(0, cy - fs * 1.6, w, fs * 3);
    // 양옆 빛줄(가운데에서 바깥으로 뻗음)
    var lw = w * 0.42 * smooth((age - 40) / 320);
    [-1, 1].forEach(function (sd, i) {
      var lc = sty.two ? sty.two[i] : sty.col, lg = c.createLinearGradient(w / 2, 0, w / 2 + sd * lw, 0);
      lg.addColorStop(0, colorA(lc, 0.9)); lg.addColorStop(1, colorA(lc, 0));
      c.fillStyle = lg; c.fillRect(sd > 0 ? w / 2 : w / 2 - lw, cy + fs * 0.32, lw, 2);
    });
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    var eyeF = Math.max(8, Math.min(11, s * 0.28));
    c.translate(w / 2, cy); c.scale(pop, pop);
    font(c, fs, 700); spaced(c, fs * 0.16);
    c.shadowColor = sty.col; c.shadowBlur = 22; c.fillStyle = age < 100 ? '#FFFFFF' : sty.col === '#FFFFFF' ? '#FFFFFF' : sty.col;
    c.fillText(sty.word, 0, 0); c.shadowBlur = 0; spaced(c, 0);
    c.restore();
  };

  // 체력이 바닥난 순간: 몸에서 잿빛 고리가 퍼지고 작은 조각이 떨어지며, 머리 위에 'DOWN' 배지
  Renderer.prototype.drawDown = function (p, d) {
    var c = this.ctx, s = this.s, x = this.X(p.x), k = d.age / DOWN_FX_MS, top = this.ground - s * 1.6;
    c.save();
    if (d.age < 500) {
      var e = 1 - Math.pow(1 - d.age / 500, 3);
      c.globalAlpha = 1 - d.age / 500; c.strokeStyle = '#AAB3C5'; c.lineWidth = 2; c.shadowColor = '#FF6B81'; c.shadowBlur = 10;
      c.beginPath(); c.ellipse(x, top + s * 0.8, s * (0.6 + 1.2 * e), s * (0.9 + 0.9 * e), 0, 0, 6.3); c.stroke(); c.shadowBlur = 0;
      c.fillStyle = '#8FA0C2';
      for (var i = 0; i < 8; i++) {
        var tt = d.age / 1000, vx = (rnd(i + 3) - 0.5) * s * 3, vy = -s * (1 + 2 * rnd(i + 9));
        var px = x + vx * tt, py = top + s * 0.6 + vy * tt + 0.5 * 18 * s * tt * tt;
        c.globalAlpha = 1 - d.age / 500; c.fillRect(px, py, s * 0.07, s * 0.07);
      }
    }
    var a = k < 0.8 ? 1 : (1 - k) / 0.2, pop = d.age < 120 ? 0.7 + 0.3 * d.age / 120 : 1;
    c.globalAlpha = Math.max(0, a); c.translate(x + (p.team === 0 ? -1 : 1) * s * 1.15, this.ground - s * 0.45); c.scale(pop, pop); // 선수 뒤쪽 옆(배지·체력 막대와 안 겹치게)
    pill(c, 0, 0, 'DOWN', { fs: Math.max(9, Math.min(12, s * 0.3)), color: '#FF6B81', solid: true, ink: '#0B1220', glow: 0.8 });
    c.restore();
  };
  // 세터 페인트: 세터 머리 위로 "페인트!" 문구가 떠오릅니다.
  Renderer.prototype.drawDump = function (p, d) {
    var c = this.ctx, s = this.s, a = 1 - d.age / DUMP_MS, pop = Math.min(1, d.age / 140);
    c.save();
    c.globalAlpha = Math.max(0, a);
    var y = this.Y(3.4 + d.age / 1100), col = this.th[p.team].glow;
    c.translate(this.X(p.x), y); c.scale(0.8 + 0.2 * pop, 0.8 + 0.2 * pop);
    if (FX_V3 && d.block === 'stuff') { c.restore(); return; } // 새 연출에선 큰 글자로 대신
    var label = d.block === 'stuff' ? 'KILL BLOCK' : d.block === 'soft' ? 'BLOCK · 유효' : d.block === 'out' ? 'BLOCK OUT' : 'DUMP · 페인트';
    if (d.block === 'out') col = this.th[1 - p.team].glow;
    pill(c, 0, 0, label, { fs: Math.max(9, Math.min(13, s * 0.32)), color: col, dot: col, glow: 0.7 });
    c.restore();
  };

  // 팀 전술(코트 위쪽, 흐린 글씨)과 기세 배지(팀 색 알약 + 연속 득점 칸)
  Renderer.prototype.drawMomentum = function (st) {
    var c = this.ctx, s = this.s, court = this.replay.court, tac = this.replay.tactics, self = this;
    [0, 1].forEach(function (k) {
      var x = k === 0 ? self.X(court.netX * 0.5) : self.X(court.netX + (court.length - court.netX) * 0.5), y = Math.max(self.Y(VIEW_TOP - 1.7), 84);
      var fs = Math.max(9, Math.min(12, s * 0.3));
      c.save();
      if (tac && tac[k] && tac[k].key !== 'balanced') {
        font(c, fs, 700); spaced(c, fs * 0.14); c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = '#7E8BA3'; c.fillText('TACTIC · ' + tac[k].label, x, y);
        spaced(c, 0);
      }
      var m = st.momentum[k];
      // 역전의 흐름 배지(기세 배지 아래쪽에 같은 알약 모양)
      var cb = st.comeback && st.comeback[k];
      if (cb && !(st.cbBanner && !st.setFx)) {
        var cpulse = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(st.t / 110));
        pill(c, x, y + fs * (m && m.on ? 6.2 : 2.3), 'COMEBACK ×' + cb.dmgMul, { fs: fs, color: self.th[k].glow, dot: '#FF7A45', glow: cpulse });
      }
      if (m && m.on && !(st.moBanner && !st.setFx)) { // 큰 배너가 떠 있는 동안엔 숨겨서 겹치지 않게
        var col = self.th[k].glow, pulse = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(st.t / 140));
        var r = pill(c, x, y + fs * 2.3, 'STREAK ×' + m.streak, { fs: fs, color: col, dot: '#FFD25A', glow: pulse });
        // 연속 득점 칸(최대 6칸)
        var n = Math.min(6, m.streak), pw = fs * 0.9, gap = fs * 0.3, tot = n * pw + (n - 1) * gap, px = x - tot / 2, py = y + fs * 2.3 + r.h / 2 + fs * 0.6;
        c.fillStyle = col;
        for (var i = 0; i < n; i++) { c.globalAlpha = 0.45 + 0.55 * ((i + 1) / n); rrect(c, px + i * (pw + gap), py, pw, 3, 1.5); c.fill(); }
      }
      c.restore();
    });
  };

  // 기세가 붙거나 끊긴 순간: 화면을 가로지르는 팀 색 빛줄기 + 가운데 알약 배너
  Renderer.prototype.drawMomentumBanner = function (b) {
    var c = this.ctx, s = this.s;
    var a = b.age < 180 ? b.age / 180 : 1 - Math.max(0, b.age - 1100) / (MO_BANNER_MS - 1100);
    a = Math.max(0, Math.min(1, a));
    var byTeam = b.by != null ? b.by : 1 - b.team, team = b.on ? b.team : byTeam, col = this.th[team].glow;
    var eyebrow = b.eyebrow || (b.on ? 'MOMENTUM' : 'BREAK');
    var main = eyebrow; // 설명 문구 없이 한 단어만(팀은 색과 빛줄기 방향으로 보여요)
    if (this.compact()) return this.miniPill(main, col, a, b.age < 180 ? 0.85 + 0.15 * smooth(b.age / 180) : 1, 1, eyebrow === 'TIME OUT');
    var cy = this.bannerY(0.42, 104), fs = Math.max(12, Math.min(20, s * 0.55)); // 스코어바 아래
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // 빛줄기: 득점 팀 쪽에서 반대쪽으로 쓸고 지나감
    var sweep = smooth(Math.min(1, b.age / 420)), dir = team === 0 ? 1 : -1;
    var sx = dir > 0 ? -this.w * 0.3 + sweep * this.w * 1.3 : this.w * 1.3 - sweep * this.w * 1.3;
    var lg = c.createLinearGradient(sx - this.w * 0.35, 0, sx + this.w * 0.35, 0);
    lg.addColorStop(0, colorA(col, 0)); lg.addColorStop(0.5, colorA(col, 0.55)); lg.addColorStop(1, colorA(col, 0));
    c.globalAlpha = a * (1 - sweep * 0.6); c.fillStyle = lg; c.fillRect(0, cy - 1, this.w, 2);
    c.globalAlpha = a * 0.18; c.fillRect(0, cy - fs * 1.4, this.w, fs * 2.8);
    // 알약 배너(살짝 커졌다 자리 잡음)
    var pop = b.age < 180 ? 0.85 + 0.15 * smooth(b.age / 180) : 1;
    c.globalAlpha = a; c.translate(this.w / 2, cy); c.scale(pop, pop);
    pill(c, 0, 0, main, { fs: fs * 1.15, color: col, dot: b.on ? '#FFD25A' : col, glow: 0.9 });
    c.restore();
  };

  // 경기가 끝나면 MVP와 하이라이트 기록: 스코어바와 같은 반투명 패널, 항목 이름은 작은 대문자, 값은 오른쪽 정렬
  Renderer.prototype.drawHighlights = function () {
    var R = this.replay, h = R.highlights, mvp = R.mvp;
    if (!h && !mvp) return;
    var c = this.ctx, s = this.s, th = this.th, self = this;
    var who = function (id) { var p = R.players[id]; return p ? { text: th[p.team].label + ' ' + p.pos, col: th[p.team].glow } : { text: String(id), col: '#fff' }; };
    var rows = [];
    if (mvp) { var mw = who(mvp.p); rows.push({ k: 'MVP', v: mw.text, sub: '기여도 ' + mvp.contrib, col: mw.col, mvp: true }); }
    if (h && h.fastestSpike) { var fw = who(h.fastestSpike.p); rows.push({ k: 'TOP SPEED', v: fw.text, sub: h.fastestSpike.kmh + ' km/h', col: fw.col }); }
    if (h && h.topReceiver) { var rw = who(h.topReceiver.p); rows.push({ k: 'TOP RECEIVE', v: rw.text, sub: h.topReceiver.count + '회', col: rw.col }); }
    if (h && h.dumpPoints && (h.dumpPoints[0] || h.dumpPoints[1])) rows.push({ k: 'DUMP POINTS', v: th[0].label + ' ' + h.dumpPoints[0] + ' : ' + h.dumpPoints[1] + ' ' + th[1].label, sub: '', col: null });
    if (!rows.length) return;
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    var fs = Math.max(10, Math.min(15, s * 0.36)), lh = fs * 2.1, pad = fs * 1.1, head = fs * 2;
    var bw = Math.min(this.w - 20, Math.max(fs * 22, 260)), bh = head + rows.length * lh + pad * 0.6;
    var bx = (this.w - bw) / 2, by = Math.max(76, Math.min(this.h * 0.22, this.h - bh - 8));
    c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 24;
    c.fillStyle = 'rgba(10,15,28,0.88)'; rrect(c, bx, by, bw, bh, 14); c.fill();
    c.shadowBlur = 0; c.strokeStyle = 'rgba(255,255,255,0.09)'; c.lineWidth = 1; rrect(c, bx + 0.5, by + 0.5, bw - 1, bh - 1, 14); c.stroke();
    font(c, fs * 0.72, 700); spaced(c, fs * 0.16); c.textBaseline = 'middle'; c.textAlign = 'left';
    c.fillStyle = '#7E8BA3'; c.fillText('MATCH HIGHLIGHTS', bx + pad, by + head * 0.62);
    spaced(c, 0);
    rows.forEach(function (r, i) {
      var y = by + head + lh * (i + 0.5);
      if (i) { c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(bx + pad, y - lh / 2, bw - pad * 2, 1); }
      font(c, fs * 0.68, 700); spaced(c, fs * 0.12); c.textAlign = 'left';
      c.fillStyle = r.mvp ? '#FFD25A' : '#7E8BA3';
      if (r.mvp) { c.save(); c.shadowColor = '#FFD25A'; c.shadowBlur = 10; c.fillText(r.k, bx + pad, y); c.restore(); } else c.fillText(r.k, bx + pad, y);
      spaced(c, 0);
      c.textAlign = 'right';
      var xr = bx + bw - pad;
      if (r.sub) { font(c, fs * 0.8, 500); c.fillStyle = '#7E8BA3'; c.fillText(r.sub, xr, y); xr -= c.measureText(r.sub).width + fs * 0.7; }
      font(c, r.mvp ? fs * 1.05 : fs, 700); c.fillStyle = '#fff'; c.fillText(r.v, xr, y);
      if (r.col) { var vw = c.measureText(r.v).width; c.fillStyle = r.col; c.beginPath(); c.arc(xr - vw - fs * 0.55, y, fs * 0.22, 0, 6.3); c.fill(); }
    });
    c.restore();
    self = null;
  };
  // 리시브 정확도: 선수 머리 위 알약 배지(등급 색 글자 + 점) + 접촉 순간 몸을 감싸는 등급 색 고리. (판정과 무관한 표시)
  var GRADE_STYLE = {
    perfect: { text: 'PERFECT', col: '#FFD25A' },
    good: { text: 'GOOD', col: '#4ADE80' },
    ok: { text: 'OK', col: '#C9D3E6' },
    bad: { text: 'BAD', col: '#FF6B81' }
  };
  Renderer.prototype.drawGrade = function (p, g) {
    var c = this.ctx, s = this.s, sty = GRADE_STYLE[g.grade];
    if (!sty) return;
    var x = this.X(p.x), top = this.ground - p.jump * s - s * 1.6;
    var by = top - s * 0.6 - s * 0.28; // 체력 막대 높이
    var pop = g.age < 110 ? 0.7 + 0.45 * (g.age / 110) : g.age < 220 ? 1.15 - 0.15 * ((g.age - 110) / 110) : 1;
    var fade = g.age < GRADE_MS - 300 ? 1 : Math.max(0, (GRADE_MS - g.age) / 300);
    var y = by - s * 1.0 - Math.min(g.age, 600) / 70;
    var fs = Math.max(9, Math.min(13, s * 0.32));
    c.save();
    // 받는 순간 몸 앞(네트 쪽) 접촉 이펙트: 짧은 빛점 → 반달 충격파 두 겹 → 튀는 빛 조각 + 발밑 물결
    if (g.age < 420) {
      var k = g.age / 420, e = 1 - Math.pow(1 - k, 3), face = p.team === 0 ? 1 : -1;
      var cx = x + face * s * 0.5, cy = top + s * 0.75;
      c.globalCompositeOperation = 'lighter';
      if (g.age < 120) { // 접촉 빛점
        var gl = c.createRadialGradient(cx, cy, 0, cx, cy, s * 0.7);
        gl.addColorStop(0, colorA('#FFFFFF', 0.9 * (1 - g.age / 120))); gl.addColorStop(0.4, colorA(sty.col, 0.6 * (1 - g.age / 120))); gl.addColorStop(1, colorA(sty.col, 0));
        c.fillStyle = gl; c.fillRect(cx - s * 0.7, cy - s * 0.7, s * 1.4, s * 1.4);
      }
      c.globalCompositeOperation = 'source-over'; // 흰 몸 위에서도 보이게 일반 합성
      c.lineCap = 'round'; c.shadowColor = sty.col; c.shadowBlur = 10; c.strokeStyle = sty.col;
      for (var w = 0; w < 2; w++) { // 반달 충격파(네트 쪽으로 열림)
        var kk = clamp(e - w * 0.18, 0, 1); if (kk <= 0) continue;
        c.globalAlpha = (1 - kk) * 0.95; c.lineWidth = (s * 0.16 - w * s * 0.06) * (1 - kk) + 1;
        var R = s * (0.45 + 1.0 * kk), a0 = face > 0 ? -1.0 : Math.PI - 1.0;
        c.beginPath(); c.ellipse(cx, cy, R * 0.75, R, 0, a0, a0 + 2.0); c.stroke();
      }
      for (var j = 0; j < 6; j++) { // 빛 조각(짧은 선)
        var ang = (face > 0 ? 0 : Math.PI) + (rnd(j + String(g.p).length * 7) - 0.5) * 2.0, r0 = s * (0.3 + 0.9 * e), r1 = r0 + s * 0.35 * (1 - k);
        c.globalAlpha = 1 - k; c.lineWidth = Math.max(1.5, s * 0.07);
        c.beginPath(); c.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0); c.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1); c.stroke();
      }
      c.globalAlpha = (1 - k) * 0.6; c.lineWidth = 1.2; c.shadowBlur = 6; // 발밑 물결
      c.beginPath(); c.ellipse(x, this.ground + 1, s * (0.5 + 1.2 * e), s * (0.08 + 0.12 * e), 0, 0, 6.3); c.stroke();
      c.shadowBlur = 0; c.lineCap = 'butt'; c.globalCompositeOperation = 'source-over';
    }
    c.globalAlpha = fade;
    c.translate(x, y); c.scale(pop, pop);
    if (g.grade === 'perfect') pill(c, 0, 0, sty.text, { fs: fs, color: sty.col, solid: true, ink: '#0B1220', glow: 1 });
    else pill(c, 0, 0, sty.text, { fs: fs, color: sty.col, dot: sty.col });
    c.restore();
  };
  // ---- 스파이크 연출(모두 시각 효과일 뿐 판정·물리와 무관). power: 0(느림)~1(130km/h 안팎) ----

  // 색(아레나 톤): 느리면 차가운 흰빛·파랑 → 빠르면 금색 → 최고 구간은 코랄·보라
  function heat(power) {
    if (power < 0.4) return { core: '#FFFFFF', mid: '#BFD3FF', edge: '#6E8CFF' };
    if (power < 0.75) return { core: '#FFF8E6', mid: '#FFD25A', edge: '#FF9F43' };
    return { core: '#FFFFFF', mid: '#FF6B81', edge: '#C084FC' };
  }
  function rnd(i) { var x = Math.sin(i * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); }
  // 속공 전용 색: 전기 같은 시안·파랑(오픈 스파이크의 불꽃 금색·코랄과 한눈에 구분)
  var QUICK_COL = { core: '#FFFFFF', mid: '#5BC8FF', edge: '#3D7BFF' };
  // 속공도 구속에 따라 색이 달라져요(파란 번개 계열 유지): 느림 = 옅은 하늘색 → 보통 = 시안·파랑 → 빠름 = 강한 파랑·보라 전기
  function quickHeat(power) {
    if (power < 0.4) return { core: '#FFFFFF', mid: '#A8E6FF', edge: '#5BC8FF' };
    if (power < 0.75) return QUICK_COL;
    return { core: '#FFFFFF', mid: '#6F9CFF', edge: '#9B5CFF' };
  }
  // 지그재그 번개 한 줄
  function bolt(c, x0, y0, x1, y1, seed, amp, segs) {
    var dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, px = -dy / L, py = dx / L;
    c.beginPath(); c.moveTo(x0, y0);
    for (var i = 1; i < segs; i++) { var f = i / segs, o = (rnd(seed + i * 7.3) - 0.5) * 2 * amp; c.lineTo(x0 + dx * f + px * o, y0 + dy * f + py * o); }
    c.lineTo(x1, y1); c.stroke();
  }

  // 특성 컷신 v2(윙스파이커 7종 공통 틀): 시네마 레터박스 + 회전 햇살 + 집중선 → 3겹 대각선 컷인 띠(하프톤·속도선·크게 확대한 선수·특성 문양)
  //   → 글자가 한 자씩 쾅쾅 박히는 색수차 타이틀 → 손으로 빨려드는 기 모으기 → 타격 섬광·화면 흔들림·방사 섬광·충격파·파편 → 결정 순간 마무리 글자.
  var CANNON_COL = { core: '#FFFFFF', mid: '#FFB347', edge: '#FF5A36' };
  var CUT_STYLE = {
    cannon: { col: CANNON_COL, dark: '#2A0F08', rim: '#FFE2A8', t1: 'CANNON', t2: 'SPIKE', sub: '캐논 스파이크', fin: 'BOOM!', icon: 'cannon' },
    ace: { col: { core: '#FFFFFF', mid: '#FFD27A', edge: '#FF2E63' }, dark: '#1E0820', rim: '#B45CFF', t1: 'SERVE', t2: 'MASTER', sub: '서브 마스터', fin: 'SERVICE ACE!', icon: 'star' },
    blaster: { col: { core: '#FFFFFF', mid: '#FF4040', edge: '#9A0010' }, dark: '#14020A', rim: '#FFD000', t1: 'DESTROYER', t2: '', sub: '파괴자', fin: 'CRUSH!', icon: 'burst' },
    sniper: { col: { core: '#FFFFFF', mid: '#5BFFB0', edge: '#00A86B' }, dark: '#03140E', rim: '#E6FFF4', t1: 'SNIPER', t2: 'SHOT', sub: '스나이퍼', fin: 'BULLSEYE!', icon: 'scope' },
    clutch: { col: { core: '#FFFFFF', mid: '#FFE066', edge: '#C98A00' }, dark: '#1A1300', rim: '#FFFFFF', t1: 'CLUTCH', t2: 'TIME', sub: '클러치', fin: 'CLUTCH!', icon: 'crown' },
    quickstep: { col: { core: '#FFFFFF', mid: '#6FE7FF', edge: '#2B6BFF' }, dark: '#04102A', rim: '#E8FBFF', t1: 'QUICK', t2: 'STEP', sub: '순발력', fin: 'SUPER REACTION!', icon: 'bolt', def: true },
    safehands: { col: { core: '#FFFFFF', mid: '#9CF5C8', edge: '#1FA36A' }, dark: '#06180F', rim: '#FFFFFF', t1: 'SAFE', t2: 'HANDS', sub: '안정감', fin: 'PERFECT!', icon: 'shield', def: true }
  };
  function nowMs() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  // 특성 문양(띠 안 큰 워터마크·마무리 글자 뒤)
  function drawEmblem(c, icon, x, y, r, col, rot) {
    c.save(); c.translate(x, y); c.rotate(rot || 0); c.strokeStyle = col; c.fillStyle = colorA(col, 0.18); c.lineWidth = Math.max(2, r * 0.09); c.lineJoin = 'round';
    c.beginPath();
    if (icon === 'star' || icon === 'burst') {
      var n = icon === 'star' ? 5 : 12, ri = icon === 'star' ? 0.45 : 0.62;
      for (var i = 0; i < n * 2; i++) { var a = i / (n * 2) * 6.283 - 1.5708, rr = r * (i % 2 ? ri : 1); if (i) c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); }
      c.closePath(); c.fill(); c.stroke();
    } else if (icon === 'scope') {
      c.arc(0, 0, r, 0, 6.283); c.moveTo(r * 0.45, 0); c.arc(0, 0, r * 0.45, 0, 6.283);
      c.moveTo(-r * 1.25, 0); c.lineTo(-r * 0.2, 0); c.moveTo(r * 0.2, 0); c.lineTo(r * 1.25, 0); c.moveTo(0, -r * 1.25); c.lineTo(0, -r * 0.2); c.moveTo(0, r * 0.2); c.lineTo(0, r * 1.25);
      c.stroke(); c.beginPath(); c.arc(0, 0, r * 0.08, 0, 6.283); c.fillStyle = col; c.fill();
    } else if (icon === 'crown') {
      c.moveTo(-r, r * 0.55); c.lineTo(-r, -r * 0.35); c.lineTo(-r * 0.5, r * 0.1); c.lineTo(0, -r * 0.7); c.lineTo(r * 0.5, r * 0.1); c.lineTo(r, -r * 0.35); c.lineTo(r, r * 0.55); c.closePath(); c.fill(); c.stroke();
    } else if (icon === 'bolt') {
      c.moveTo(r * 0.15, -r); c.lineTo(-r * 0.55, r * 0.12); c.lineTo(-r * 0.05, r * 0.12); c.lineTo(-r * 0.2, r); c.lineTo(r * 0.6, -r * 0.18); c.lineTo(r * 0.08, -r * 0.18); c.closePath(); c.fill(); c.stroke();
    } else if (icon === 'shield') {
      c.moveTo(0, -r); c.lineTo(r * 0.85, -r * 0.65); c.quadraticCurveTo(r * 0.85, r * 0.55, 0, r); c.quadraticCurveTo(-r * 0.85, r * 0.55, -r * 0.85, -r * 0.65); c.closePath(); c.fill(); c.stroke();
    } else { // cannon: 포구 + 폭발 고리
      c.arc(0, 0, r * 0.55, 0, 6.283); c.fill(); c.stroke(); c.beginPath();
      for (var j = 0; j < 10; j++) { var aj = j / 10 * 6.283; c.moveTo(Math.cos(aj) * r * 0.72, Math.sin(aj) * r * 0.72); c.lineTo(Math.cos(aj) * r * 1.1, Math.sin(aj) * r * 1.1); }
      c.stroke();
    }
    c.restore();
  }
  Renderer.prototype.drawCannon = function (st) {
    var cn = st.cannon, CS = CUT_STYLE[cn.kind] || CUT_STYLE.cannon, c = this.ctx, s = this.s, p = st.players[cn.p];
    if (!p) return;
    var dir = cn.team === 0 ? 1 : -1;
    var h = CS.def ? { x: this.X(p.x) + dir * s * 0.45, y: this.ground - p.jump * s - s * 0.95 } : this.handAt(st, cn.p);
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (cn.d < 0) this.drawCutIn(cn, CS, p, st, h, dir);
    else this.drawCutHit(cn, CS, st, h);
    if (cn.finD != null && cn.finD >= 0) this.drawFinisher(cn, CS);
    c.restore();
  };
  Renderer.prototype.drawCutIn = function (cn, CS, p, st, h, dir) {
    var c = this.ctx, s = this.s, W = this.w, H = this.h, CC = CS.col, tg = this.th[cn.team], now = nowMs(), k = cn.k;
    var inK = smooth(k / 0.12), outK = k > 0.9 ? smooth((k - 0.9) / 0.1) : 0, a = inK * (1 - outK * 0.7);
    var cx0 = h ? h.x : W / 2, cy0 = h ? h.y : H / 2, RR = Math.hypot(W, H);
    // 1) 어둡게 + 회전하는 햇살 + 집중선
    c.globalAlpha = 0.7 * a; c.fillStyle = '#03050B'; c.fillRect(0, 0, W, H);
    c.save(); c.translate(cx0, cy0); c.rotate(now / 2400 * dir); c.globalCompositeOperation = 'lighter';
    for (var r = 0; r < 18; r++) { var a0 = r / 18 * 6.283; c.globalAlpha = a * 0.11; c.fillStyle = r % 2 ? CC.mid : CC.edge; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, RR, a0, a0 + 6.283 / 36); c.closePath(); c.fill(); }
    c.restore();
    c.globalAlpha = 0.55 * a; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.beginPath();
    for (var i = 0; i < 64; i++) {
      var an = rnd(i * 7.1 + Math.floor(now / 50)) * 6.283, r0 = Math.max(W, H) * (0.16 + 0.12 * rnd(i + 3));
      c.moveTo(cx0 + Math.cos(an) * r0, cy0 + Math.sin(an) * r0); c.lineTo(cx0 + Math.cos(an) * RR, cy0 + Math.sin(an) * RR);
    }
    c.stroke();
    // 2) 시네마 레터박스
    var lb = H * 0.11 * inK * (1 - outK);
    c.globalAlpha = 1; c.fillStyle = '#000'; c.fillRect(0, 0, W, lb); c.fillRect(0, H - lb, W, lb);
    c.globalAlpha = a; c.fillStyle = CC.mid; c.fillRect(0, lb - 2, W, 2); c.fillRect(0, H - lb, W, 2);
    // 3) 띠 3겹(앞뒤 얇은 띠는 더 빨리 미끄러져요)
    var bandH = Math.min(H * 0.46, 230), slide = (1 - inK) * W * 1.15 * -dir + outK * W * 1.15 * dir, cy = H * 0.5, sk = bandH * 0.35;
    function band(off, hh) { c.beginPath(); c.moveTo(-40, cy + off - hh / 2 + sk); c.lineTo(W + 40, cy + off - hh / 2 - sk); c.lineTo(W + 40, cy + off + hh / 2 - sk); c.lineTo(-40, cy + off + hh / 2 + sk); c.closePath(); }
    c.save(); c.translate(slide * 1.35, 0); c.globalAlpha = a * 0.95;
    band(-bandH * 0.64, bandH * 0.1); c.fillStyle = CC.mid; c.fill(); band(bandH * 0.64, bandH * 0.1); c.fillStyle = CC.edge; c.fill();
    c.restore();
    c.save(); c.translate(slide, 0);
    var gr = c.createLinearGradient(0, cy - bandH / 2, 0, cy + bandH / 2);
    gr.addColorStop(0, colorA(CC.edge, 0.97)); gr.addColorStop(0.5, colorA(CS.dark, 0.97)); gr.addColorStop(1, colorA(CC.edge, 0.97));
    band(0, bandH); c.globalAlpha = a; c.fillStyle = gr; c.fill(); c.save(); c.clip();
    // 하프톤 점(선수 쪽이 크고 반대쪽으로 작아짐)
    c.globalAlpha = 0.2 * a; c.fillStyle = CC.mid; c.beginPath();
    for (var gx = 0; gx < W; gx += 14) { var dr = 3.4 * (1 - Math.abs(gx / W - (dir > 0 ? 0.12 : 0.88))); if (dr < 0.5) continue; for (var gy = cy - bandH / 2 - sk; gy < cy + bandH / 2 + sk; gy += 14) { c.moveTo(gx + dr, gy); c.arc(gx, gy, dr, 0, 6.283); } }
    c.fill();
    // 흐르는 속도선
    c.globalAlpha = 0.4; c.fillStyle = CC.mid;
    for (var j = 0; j < 34; j++) { var ly = cy - bandH / 2 - sk + rnd(j * 3.3) * (bandH + sk * 2), lw = W * (0.12 + 0.3 * rnd(j + 11)), lx = ((rnd(j * 1.7) * W * 2 - now * (0.9 + rnd(j)) * 1.6 * dir) % (W * 2) + W * 2) % (W * 2) - W * 0.5; c.fillRect(lx, ly, lw, j % 4 ? 2 : 4); }
    // 큰 특성 문양(워터마크)
    var tx = W * (dir > 0 ? 0.66 : 0.34), ty = cy - sk * (tx / W - 0.5) * 2;
    c.globalAlpha = 0.35 * a; drawEmblem(c, CS.icon, tx, ty, bandH * 0.42, CC.mid, now / 3000 * (CS.icon === 'scope' || CS.icon === 'burst' || CS.icon === 'cannon' ? 1 : 0));
    // 크게 확대한 선수(특성 색 후광)
    var Z = Math.max(1.5, bandH * 0.9 / (s * 2.5)), px = W * (dir > 0 ? 0.22 : 0.78), py = cy + (dir > 0 ? 1 : -1) * sk * 0.55;
    var aura = c.createRadialGradient(px, py, 0, px, py, bandH * 0.6); aura.addColorStop(0, colorA(CC.mid, 0.55)); aura.addColorStop(1, colorA(CC.mid, 0));
    c.globalAlpha = a; c.fillStyle = aura; c.fillRect(px - bandH, py - bandH, bandH * 2, bandH * 2);
    var o = { s: this.s, vx0: this.vx0, ground: this.ground };
    c.globalAlpha = 1; c.save(); c.translate(px, py); c.scale(Z, Z); c.translate(-this.X(p.x), -(this.ground - p.jump * s - s * (CS.def ? 1.2 : 1.7)));
    this._ghosting = true; try { this.drawPlayer(p, st); } catch (e) {} this._ghosting = false;
    c.restore(); this.s = o.s; this.vx0 = o.vx0; this.ground = o.ground;
    c.restore();
    // 띠 테두리(굵은 테 + 흰 실선)
    c.beginPath(); c.moveTo(-40, cy - bandH / 2 + sk); c.lineTo(W + 40, cy - bandH / 2 - sk); c.moveTo(-40, cy + bandH / 2 + sk); c.lineTo(W + 40, cy + bandH / 2 - sk);
    c.globalAlpha = a; c.lineWidth = 6; c.strokeStyle = CS.rim; c.stroke(); c.lineWidth = 1.5; c.strokeStyle = '#FFFFFF'; c.stroke();
    // 4) 타이틀: 한 글자씩 크게 박히며 자리 잡음(빨강·하늘 색수차 + 진한 테두리 + 빛)
    var fs = Math.max(24, Math.min(70, W * 0.08)) * (CS.t2 ? 1 : 1.15);
    var lines = CS.t2 ? [[CS.t1, -fs * 0.45], [CS.t2, fs * 0.55]] : [[CS.t1, 0]];
    c.save(); c.translate(tx, ty + fs * 0.1); c.transform(1, 0, -0.18, 1, 0, 0); font(c, fs, 800); c.textAlign = 'left'; c.textBaseline = 'middle';
    var li = 0;
    for (var L = 0; L < lines.length; L++) {
      var str = lines[L][0], x = -c.measureText(str).width / 2;
      for (var ch = 0; ch < str.length; ch++) {
        var cw = c.measureText(str[ch]).width, ap = clamp((k - 0.04 - li * 0.028) / 0.05, 0, 1); li++;
        if (ap > 0) {
          var sc = 1 + 1.8 * (1 - smooth(ap));
          c.save(); c.translate(x + cw / 2, lines[L][1]); c.scale(sc, sc); c.globalAlpha = a * ap;
          c.globalCompositeOperation = 'lighter'; c.fillStyle = '#FF2E4D'; c.fillText(str[ch], -cw / 2 - 3, 1); c.fillStyle = '#2EE6FF'; c.fillText(str[ch], -cw / 2 + 3, -1); c.globalCompositeOperation = 'source-over';
          c.lineWidth = Math.max(3, fs * 0.1); c.strokeStyle = CS.dark; c.strokeText(str[ch], -cw / 2, 0);
          c.fillStyle = '#FFFFFF'; c.shadowColor = CC.mid; c.shadowBlur = 22; c.fillText(str[ch], -cw / 2, 0);
          c.restore();
        }
        x += cw;
      }
    }
    var sub = tg.label + ' ' + cn.pos + ' · ' + CS.sub + (cn.kmh ? ' · ' + cn.kmh + ' km/h' : ''), sf = Math.max(10, fs * 0.25), sy = CS.t2 ? fs * 1.4 : fs * 0.95, sa = clamp((k - 0.35) / 0.08, 0, 1);
    font(c, sf, 700); var sw = c.measureText(sub).width + sf * 1.8;
    c.globalAlpha = a * sa; c.fillStyle = colorA(CS.dark, 0.92); rrect(c, -sw / 2, sy - sf * 0.9, sw, sf * 1.8, sf * 0.9); c.fill(); c.strokeStyle = CC.mid; c.lineWidth = 1.5; c.stroke();
    c.fillStyle = '#FFFFFF'; c.textAlign = 'center'; c.fillText(sub, 0, sy);
    c.restore(); c.restore();
    // 5) 기 모으기: 빨려드는 고리 5겹 + 소용돌이 불씨 + 화면 가장자리에서 모여드는 빛 줄기 + 커지는 핵
    if (h) {
      c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      for (var q = 0; q < 5; q++) { var ph = ((now / 480 + q / 5) % 1), rq = s * (3.2 * (1 - ph) + 0.2); c.globalAlpha = a * ph * 0.85; c.strokeStyle = q % 2 ? CC.mid : '#FFFFFF'; c.lineWidth = 1.5 + 3 * ph; c.beginPath(); c.arc(h.x, h.y, rq, 0, 6.283); c.stroke(); }
      for (var e2 = 0; e2 < 16; e2++) { var pe = ((now / 700 + e2 / 16) % 1), ae = e2 / 16 * 6.283 + pe * 4 * dir, re = s * 3.4 * (1 - pe); c.globalAlpha = a * pe; c.fillStyle = e2 % 2 ? CC.mid : CC.core; c.beginPath(); c.arc(h.x + Math.cos(ae) * re, h.y + Math.sin(ae) * re, 1.5 + 2.5 * pe, 0, 6.283); c.fill(); }
      for (var e3 = 0; e3 < 10; e3++) { var pf = ((now / 600 + rnd(e3 * 2.1)) % 1), af = rnd(e3 * 9.7) * 6.283, d0 = RR * 0.6 * (1 - pf), d1 = d0 + s * 2.5; c.globalAlpha = a * pf * 0.7; c.strokeStyle = CC.mid; c.lineWidth = 2; c.beginPath(); c.moveTo(h.x + Math.cos(af) * d1, h.y + Math.sin(af) * d1); c.lineTo(h.x + Math.cos(af) * d0, h.y + Math.sin(af) * d0); c.stroke(); }
      var gl = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, s * (0.8 + 1.6 * k)); gl.addColorStop(0, colorA('#FFFFFF', 0.95 * a)); gl.addColorStop(0.4, colorA(CC.mid, 0.65 * a)); gl.addColorStop(1, colorA(CC.edge, 0));
      c.globalAlpha = 1; c.fillStyle = gl; c.beginPath(); c.arc(h.x, h.y, s * (0.8 + 1.6 * k), 0, 6.283); c.fill();
      c.restore();
    }
    // 6) 스나이퍼: 떨어질 자리에 조준경이 좁혀지며 고정 + 조준 레이저
    if (cn.kind === 'sniper' && cn.landX != null) {
      var tgP = cn.target && st.players[cn.target];
      var lx2 = tgP ? this.X(tgP.x) : this.X(cn.landX), ly2 = tgP ? this.ground - tgP.jump * s - s * 1.15 : this.ground - s * 0.1, lock = smooth(clamp(k / 0.8, 0, 1)), rs = s * (3.2 - 2.3 * lock);
      c.save(); c.globalAlpha = a; c.setLineDash([6, 5]); c.strokeStyle = colorA(CC.mid, 0.8); c.lineWidth = 1.5;
      if (h) { c.beginPath(); c.moveTo(h.x, h.y); c.lineTo(lx2, ly2); c.stroke(); }
      c.setLineDash([]); drawEmblem(c, 'scope', lx2, ly2, rs, lock > 0.98 ? '#FF3355' : CC.mid, (1 - lock) * 3);
      if (lock > 0.98) { font(c, Math.max(10, s * 0.4), 800); c.fillStyle = '#FF3355'; c.textAlign = 'center'; c.fillText('LOCK ON', lx2, ly2 - rs - s * 0.4); }
      if (tgP && lock > 0.5) { font(c, Math.max(9, s * 0.3), 700); c.fillStyle = '#FFD0D8'; c.textAlign = 'center'; c.fillText('LOWEST HP · ' + tgP.pos, lx2, ly2 + rs + s * 0.5); }
      c.restore();
    }
  };
  Renderer.prototype.drawCutHit = function (cn, CS, st, h) {
    var c = this.ctx, s = this.s, W = this.w, H = this.h, CC = CS.col, ag = cn.d, fa = Math.max(0, 1 - ag / CANNON.after);
    // 섬광: 하얀 화면 → 특성 색으로 번짐
    if (ag < 70) { c.globalAlpha = 0.95; c.fillStyle = '#FFFFFF'; c.fillRect(0, 0, W, H); }
    else if (ag < 240) { c.globalAlpha = 0.5 * (1 - (ag - 70) / 170); c.fillStyle = CC.mid; c.fillRect(0, 0, W, H); }
    if (!h) return;
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    // 방사 섬광
    if (ag < 450) { var bk = ag / 450; for (var i = 0; i < 28; i++) { var an = i / 28 * 6.283 + rnd(i) * 0.2, r0 = s * (0.6 + 6 * bk), r1 = r0 + s * (2 + 4 * rnd(i + 5)) * (1 - bk); c.globalAlpha = 1 - bk; c.strokeStyle = i % 3 ? CC.mid : '#FFFFFF'; c.lineWidth = (1 - bk) * 4 + 1; c.beginPath(); c.moveTo(h.x + Math.cos(an) * r0, h.y + Math.sin(an) * r0); c.lineTo(h.x + Math.cos(an) * r1, h.y + Math.sin(an) * r1); c.stroke(); } }
    // 충격파 3겹
    for (var w2 = 0; w2 < 3; w2++) { var rk = clamp(ag / 520 - w2 * 0.15, 0, 1); if (rk <= 0 || rk >= 1) continue; c.globalAlpha = (1 - rk) * 0.9; c.strokeStyle = w2 === 1 ? '#FFFFFF' : CC.mid; c.lineWidth = 5 * (1 - rk) + 1; c.beginPath(); c.ellipse(h.x, h.y, s * (0.5 + 7 * rk), s * (0.5 + 7 * rk) * 0.7, 0, 0, 6.283); c.stroke(); }
    // 파편(중력)
    if (ag < 750) { var tt = ag / 1000; for (var j = 0; j < 26; j++) { var aj = rnd(j * 3.3) * 6.283, sp = s * (5 + 8 * rnd(j + 1)); c.globalAlpha = 1 - ag / 750; c.fillStyle = j % 3 ? CC.mid : '#FFFFFF'; c.beginPath(); c.arc(h.x + Math.cos(aj) * sp * tt, h.y + Math.sin(aj) * sp * tt + 6 * s * tt * tt, Math.max(1, 3 * (1 - ag / 750)), 0, 6.283); c.fill(); } }
    // 공을 따라가는 포탄 빛줄기(공격 컷신만, 서브 마스터는 혜성 꼬리가 대신)
    var b = st.ball;
    if (!CS.def && cn.kind !== 'ace' && b && b.vis && fa > 0) {
      var bx = this.X(b.x), by = this.Y(b.y);
      [[s * 1.3, CC.edge, 0.45], [s * 0.7, CC.mid, 0.75], [s * 0.25, '#FFFFFF', 1]].forEach(function (L) { c.globalAlpha = fa * L[2]; c.strokeStyle = L[1]; c.lineWidth = L[0] * (0.6 + 0.4 * fa); c.beginPath(); c.moveTo(h.x, h.y); c.lineTo(bx, by); c.stroke(); });
      c.globalAlpha = fa; var bg = c.createRadialGradient(bx, by, 0, bx, by, s * 1.6); bg.addColorStop(0, '#FFFFFF'); bg.addColorStop(0.35, colorA(CC.mid, 0.8)); bg.addColorStop(1, colorA(CC.edge, 0));
      c.fillStyle = bg; c.beginPath(); c.arc(bx, by, s * 1.6, 0, 6.283); c.fill();
    }
    // 수비 컷신: 받는 순간 몸을 감싸는 방패/잔상 고리
    if (CS.def && ag < 600) { var dk = ag / 600; c.globalAlpha = 1 - dk; c.strokeStyle = CC.mid; c.lineWidth = 3; drawEmblem(c, CS.icon, h.x, h.y - s * 0.3, s * (1.2 + 1.5 * dk), CC.mid, 0); }
    c.restore();
  };
  // 결정 순간 마무리 글자(공이 꽂힌 순간·받아낸 순간): 문양 + 햇살 + 색수차 글자가 번쩍 커졌다 자리 잡고, 공이 떨어진 자리엔 빛기둥
  Renderer.prototype.drawFinisher = function (cn, CS) {
    var c = this.ctx, s = this.s, W = this.w, H = this.h, a = cn.finD, CC = CS.col, txt = CS.fin;
    var fade = a < 1100 ? 1 : Math.max(0, 1 - (a - 1100) / 400), pop = a < 160 ? 1.7 - 0.7 * smooth(a / 160) : 1 + 0.03 * Math.sin(a / 90);
    if (a < 90 && !CS.def) { c.globalAlpha = 0.55 * (1 - a / 90); c.fillStyle = CC.mid; c.fillRect(0, 0, W, H); }
    // 공이 꽂힌 자리: 빛기둥 + 바닥 고리
    if (cn.landX != null && a < 700) {
      var gx = this.X(cn.landX), gy = this.ground, lk = a / 700;
      c.save(); c.globalCompositeOperation = 'lighter';
      var pg = c.createLinearGradient(0, gy - H * 0.7, 0, gy); pg.addColorStop(0, colorA(CC.mid, 0)); pg.addColorStop(1, colorA('#FFFFFF', 0.85 * (1 - lk)));
      c.fillStyle = pg; c.fillRect(gx - s * (0.9 - 0.6 * lk), gy - H * 0.7, s * (1.8 - 1.2 * lk), H * 0.7);
      for (var g2 = 0; g2 < 2; g2++) { var gk = clamp(lk * 1.4 - g2 * 0.25, 0, 1); if (gk <= 0 || gk >= 1) continue; c.globalAlpha = 1 - gk; c.strokeStyle = g2 ? '#FFFFFF' : CC.mid; c.lineWidth = 4 * (1 - gk) + 1; c.beginPath(); c.ellipse(gx, gy, s * (0.6 + 6 * gk), s * (0.2 + 1.2 * gk), 0, 0, 6.283); c.stroke(); }
      c.restore();
    }
    var cx = W / 2, cy = this.bannerY(0.42, 110), fs = Math.max(24, Math.min(72, W * 0.085)) * (txt.length > 10 ? 0.8 : 1), now = nowMs();
    c.save(); c.globalAlpha = fade;
    // 뒤 햇살 + 문양
    c.save(); c.translate(cx, cy); c.rotate(now / 1800); c.globalCompositeOperation = 'lighter';
    for (var r = 0; r < 12; r++) { var a0 = r / 12 * 6.283; c.globalAlpha = fade * 0.18; c.fillStyle = r % 2 ? CC.mid : CC.edge; c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, fs * 3 * Math.min(1, a / 200 + 0.3), a0, a0 + 6.283 / 24); c.closePath(); c.fill(); }
    c.restore();
    c.globalAlpha = fade * 0.5; drawEmblem(c, CS.icon, cx, cy, fs * 1.1 * pop, CC.mid, 0);
    c.globalAlpha = fade;
    c.translate(cx, cy); c.scale(pop, pop); c.transform(1, 0, -0.15, 1, 0, 0);
    c.textAlign = 'center'; c.textBaseline = 'middle'; font(c, fs, 800);
    c.lineWidth = Math.max(4, fs * 0.14); c.strokeStyle = CS.dark; c.strokeText(txt, 0, 0);
    c.globalCompositeOperation = 'lighter'; c.fillStyle = '#FF2E4D'; c.fillText(txt, -4, 2); c.fillStyle = '#2EE6FF'; c.fillText(txt, 4, -2); c.globalCompositeOperation = 'source-over';
    c.fillStyle = CS.rim || CC.edge; c.fillText(txt, 3, 3);
    c.shadowColor = CC.mid; c.shadowBlur = 24; c.fillStyle = '#FFFFFF'; c.fillText(txt, 0, 0);
    c.restore();
    if (a < 800) {
      var kk = a / 800; c.save(); c.globalCompositeOperation = 'lighter';
      for (var i = 0; i < 20; i++) { var an = i / 20 * 6.283, rr = fs * (0.8 + 4.5 * kk) * (0.7 + 0.5 * rnd(i)); c.globalAlpha = (1 - kk) * 0.9; c.fillStyle = i % 2 ? CC.mid : '#FFFFFF'; c.beginPath(); c.arc(cx + Math.cos(an) * rr * 1.6, cy + Math.sin(an) * rr * 0.6, Math.max(1.5, 4.5 * (1 - kk)), 0, 6.283); c.fill(); }
      c.restore();
    }
  };
  // 공격수 손 위치(점프 반영): 팀 방향으로 조금 앞, 머리 위
  Renderer.prototype.handAt = function (st, pid) {
    var p = st.players[pid]; if (!p) return null;
    var face = p.team === 0 ? 1 : -1, s = this.s;
    var feet = this.ground - p.jump * s, top = feet - s * 1.6;
    return { x: this.X(p.x) + face * s * 0.45, y: top - s * 0.7, face: face };
  };

  // 속공(빠른 토스 → 이미 떠 있는 공격수가 바로 때림): 시안 번개로 '빠름'을 보여 줘요.
  //   토스 순간 세터 손에서 공격수 손으로 번개가 이어지고, 낮고 빠른 토스 공에 전기 꼬리,
  //   공중에서 기다리는 공격수 주위로 스파크, 머리 위에 QUICK 표시.
  Renderer.prototype.drawQuick = function (st) {
    var c = this.ctx, s = this.s, q = st.quick, atk = st.players[q.p], setr = st.players[q.setter];
    if (!atk) return;
    var h = this.handAt(st, q.p), fl = Math.floor(st.t / 50);
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    // 1) 세터 → 공격수 연결 번개(토스 순간 0.3초)
    if (setr && h && q.setAge >= 0 && q.setAge < 300) {
      var sx = this.X(setr.x), sy = this.ground - setr.jump * s - s * 2.2, la = 1 - q.setAge / 300;
      c.shadowColor = QUICK_COL.mid; c.shadowBlur = 14;
      c.globalAlpha = 0.6 * la; c.strokeStyle = QUICK_COL.mid; c.lineWidth = 4; bolt(c, sx, sy, h.x, h.y, fl, s * 0.35, 8);
      c.globalAlpha = la; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.5; bolt(c, sx, sy, h.x, h.y, fl, s * 0.35, 8);
      c.shadowBlur = 0;
    }
    // 2) 토스 공의 전기 꼬리(낮고 빠르게 날아가는 느낌)
    var b = st.ball;
    if (b.vis && b.kind === 'set' && q.hitAge < 0) {
      var bx = this.X(b.x), by = this.Y(b.y) - s * 0.2;
      for (var i = 1; i <= 6; i++) {
        var pb = this.replay.ballAt(st.t - i * 22); if (!pb.vis || pb.kind !== 'set') break;
        c.globalAlpha = 0.55 * (1 - i / 7); c.fillStyle = QUICK_COL.mid;
        c.beginPath(); c.arc(this.X(pb.x), this.Y(pb.y) - s * 0.2, s * 0.2 * (1 - i / 9), 0, 6.3); c.fill();
      }
      c.globalAlpha = 0.8; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2;
      for (var k = 0; k < 3; k++) { var an = rnd(fl * 5 + k) * 6.283, r0 = s * 0.28, r1 = s * (0.5 + 0.3 * rnd(fl + k * 3)); bolt(c, bx + Math.cos(an) * r0, by + Math.sin(an) * r0, bx + Math.cos(an) * r1, by + Math.sin(an) * r1, fl + k, s * 0.06, 3); }
    }
    // 3) 공중에서 기다리는 공격수: 발밑 상승 잔선 + 손 주위 스파크
    if (h && q.hitAge < 120) {
      var ax = this.X(atk.x), feet = this.ground - atk.jump * s, wa = q.hitAge < 0 ? 1 : 1 - q.hitAge / 120;
      c.strokeStyle = QUICK_COL.mid; c.lineWidth = Math.max(1.5, s * 0.06);
      for (var j = 0; j < 4; j++) {
        var ox = (j - 1.5) * s * 0.22, ln = s * (0.5 + 0.5 * rnd(j + fl));
        c.globalAlpha = 0.5 * wa * Math.min(1, atk.jump); c.beginPath(); c.moveTo(ax + ox, feet + s * 0.1); c.lineTo(ax + ox, feet + s * 0.1 + ln); c.stroke();
      }
      c.shadowColor = QUICK_COL.mid; c.shadowBlur = 10; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.3;
      for (var m = 0; m < 3; m++) { var a2 = rnd(fl * 2 + m + 40) * 6.283, rr = s * (0.35 + 0.25 * rnd(fl + m)); c.globalAlpha = 0.85 * wa; bolt(c, h.x, h.y, h.x + Math.cos(a2) * rr, h.y + Math.sin(a2) * rr, fl + m * 9, s * 0.08, 3); }
      c.shadowBlur = 0;
    }
    c.restore();
    // 4) QUICK 표시: 토스 순간 튀어나와 타격 직후까지
    if (q.setAge >= 0 && q.hitAge < 450) {
      var pop = q.setAge < 140 ? 0.6 + 0.6 * Math.sin(Math.PI * q.setAge / 280) : 1, ta = q.hitAge < 250 ? 1 : 1 - (q.hitAge - 250) / 200;
      var px = this.X(atk.x), py = this.ground - atk.jump * s - s * 3.05;
      c.save(); c.globalAlpha = Math.max(0, ta); c.translate(px, py); c.scale(pop, pop);
      pill(c, 0, 0, 'QUICK', { fs: Math.max(10, Math.min(14, s * 0.36)), color: QUICK_COL.mid, solid: true, ink: '#06121F', glow: 1 });
      c.restore();
    }
  };
  // 오픈 토스(보통 공격): 높이 올라가는 공 뒤로 금빛 포물선 자국을 남겨 '높고 강한 공격' 준비를 보여 줘요.
  Renderer.prototype.drawOpenToss = function (st) {
    var c = this.ctx, s = this.s;
    c.save();
    for (var i = 1; i <= 16; i++) {
      var pb = this.replay.ballAt(st.t - i * 40); if (!pb.vis || pb.kind !== 'set') break;
      c.globalAlpha = 0.45 * (1 - i / 17); c.fillStyle = '#FFD25A';
      c.beginPath(); c.arc(this.X(pb.x), this.Y(pb.y) - s * 0.2, s * 0.1 * (1 - i / 20), 0, 6.3); c.fill();
    }
    c.restore();
  };

  // ---- 서브 연출: 종류별 색·꼬리·구속 표시 ----
  var SERVE_STYLE = {
    spike: { label: '스파이크 서브', col: '#FF6B81' },   // 강하고 빠름: 코랄 불꽃 꼬리
    float: { label: '플로터 서브', col: '#C084FC' },     // 흔들림: 보라 지그재그 꼬리
    standing: { label: '스탠딩 서브', col: '#5BE3B0' }, // 안정: 민트 점선 꼬리
  };
  Renderer.prototype.floatWobble = function (t, age) {
    var k = Math.min(1, age / 200) * this.s;
    return { x: Math.cos(t / 70) * k * 0.05, y: Math.sin(t / 42) * k * 0.13 };
  };
  Renderer.prototype.drawServeTrail = function (st) {
    var c = this.ctx, s = this.s, fx = st.serveFx, sty = SERVE_STYLE[fx.type]; if (!sty) return;
    var pts = [];
    for (var i = 0; i <= 12; i++) {
      var tt = st.t - i * 20, pb = this.replay.ballAt(tt);
      if (!pb.vis || pb.kind !== 'serve') break;
      var x = this.X(pb.x), y = this.Y(pb.y) - s * 0.2;
      if (fx.type === 'float') { var w = this.floatWobble(tt, fx.age - i * 20); x += w.x; y += w.y; }
      pts.push({ x: x, y: y });
    }
    if (pts.length < 2) return;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    if (fx.type === 'spike') { c.restore(); return this.drawSpikeServeComet(st, pts); } else if (fx.type === 'float') { // 흔들린 궤적이 그대로 남는 가는 지그재그
      c.shadowColor = sty.col; c.shadowBlur = 8; c.strokeStyle = sty.col; c.lineWidth = Math.max(1.5, s * 0.07);
      c.globalAlpha = 0.8; c.beginPath(); c.moveTo(pts[0].x, pts[0].y);
      for (var j = 1; j < pts.length; j++) c.lineTo(pts[j].x, pts[j].y);
      c.stroke();
    } else { // 스탠딩: 차분한 점선
      c.fillStyle = sty.col;
      for (var m = 1; m < pts.length; m += 2) { c.globalAlpha = 0.6 * (1 - m / pts.length); c.beginPath(); c.arc(pts[m].x, pts[m].y, s * 0.08, 0, 6.3); c.fill(); }
    }
    c.restore();
  };
  // 스파이크 서브 v2: 불타는 혜성 — 3겹 불꽃 꼬리(흔들리는 굵기) + 날리는 불씨 + 지나간 자리에 남는 음속 고리 + 빛나는 머리.
  //   구속(power)이 빠를수록 꼬리가 길고 굵고, 고리·불씨가 많아요. 서브 순간엔 손에서 별빛 폭발.
  var SS_COL = { core: '#FFFFFF', hot: '#FFD27A', mid: '#FF6B81', edge: '#FF2E63' };
  Renderer.prototype.drawSpikeServeComet = function (st, pts0) {
    var c = this.ctx, s = this.s, fx = st.serveFx, pw = fx.power || 0.5, R = this.replay, t0 = st.t - fx.age;
    var pts = [], n = 10 + Math.round(10 * pw);
    for (var i = 0; i <= n; i++) {
      var tt = st.t - i * 14, pb = R.ballAt(tt);
      if (!pb.vis || pb.kind !== 'serve') break;
      pts.push({ x: this.X(pb.x), y: this.Y(pb.y) - s * 0.2 });
    }
    if (pts.length < 2) pts = pts0;
    var head = pts[0], fl = Math.floor(st.t / 30);
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    // 음속 고리: 110ms마다 지나간 자리에 남아 퍼지며 사라짐
    for (var r = 1; r < 9; r++) {
      var tr = t0 + r * 110, ar = st.t - tr; if (ar < 0) break; if (ar > 420) continue;
      var rb = R.ballAt(tr); if (!rb.vis || rb.kind !== 'serve') continue;
      var rx = this.X(rb.x), ry = this.Y(rb.y) - s * 0.2, rk = ar / 420, ang = Math.atan2(-rb.vy || 0, rb.vx || 1);
      c.save(); c.translate(rx, ry); c.rotate(ang); c.globalAlpha = (1 - rk) * (0.35 + 0.4 * pw); c.strokeStyle = r % 2 ? SS_COL.hot : '#FFFFFF'; c.lineWidth = 1 + 2.5 * (1 - rk);
      c.beginPath(); c.ellipse(0, 0, s * (0.15 + 0.35 * rk), s * (0.5 + 1.6 * rk) * (0.7 + 0.5 * pw), 0, 0, 6.283); c.stroke(); c.restore();
    }
    // 3겹 불꽃 꼬리
    c.globalCompositeOperation = 'lighter';
    [[0.62, SS_COL.edge, 0.55], [0.38, SS_COL.mid, 0.75], [0.2, SS_COL.hot, 0.9], [0.08, SS_COL.core, 1]].forEach(function (L) {
      for (var k = 0; k < pts.length - 1; k++) {
        var f = 1 - k / (pts.length - 1), wob = 1 + 0.25 * Math.sin((fl + k) * 1.9);
        c.globalAlpha = L[2] * Math.pow(f, 0.8); c.strokeStyle = L[1]; c.lineWidth = s * L[0] * (0.5 + 0.7 * pw) * f * wob + 1;
        c.beginPath(); c.moveTo(pts[k].x, pts[k].y); c.lineTo(pts[k + 1].x, pts[k + 1].y); c.stroke();
      }
    });
    // 불씨
    var ne = 6 + Math.round(14 * pw);
    for (var e = 0; e < ne; e++) {
      var pi = Math.min(pts.length - 1, Math.floor(rnd(e * 3.1 + fl) * pts.length)), P = pts[pi], life = pi / pts.length;
      var ox = (rnd(e * 5.3 + fl) - 0.5) * s * (0.6 + 1.2 * life), oy = (rnd(e * 7.7 + fl) - 0.5) * s * (0.6 + 1.2 * life) - life * s * 0.4;
      c.globalAlpha = 0.9 * (1 - life); c.fillStyle = e % 3 ? SS_COL.hot : SS_COL.mid; c.beginPath(); c.arc(P.x + ox, P.y + oy, Math.max(1, s * 0.06 * (1 - life) + 0.6), 0, 6.283); c.fill();
    }
    // 빛나는 머리
    var hg = c.createRadialGradient(head.x, head.y, 0, head.x, head.y, s * (0.6 + 0.6 * pw));
    hg.addColorStop(0, 'rgba(255,255,255,0.95)'); hg.addColorStop(0.3, colorA(SS_COL.hot, 0.7)); hg.addColorStop(1, colorA(SS_COL.edge, 0));
    c.globalAlpha = 1; c.fillStyle = hg; c.beginPath(); c.arc(head.x, head.y, s * (0.6 + 0.6 * pw), 0, 6.283); c.fill();
    // 서브 순간: 손(출발점)에서 별빛 폭발 + 고리
    if (fx.age < 260) {
      var b0 = R.ballAt(t0 + 1), sx = this.X(b0.x), sy = this.Y(b0.y) - s * 0.2, ak = fx.age / 260;
      c.globalAlpha = (1 - ak); c.strokeStyle = '#FFFFFF'; c.lineWidth = 2 + 3 * (1 - ak);
      c.beginPath(); c.arc(sx, sy, s * (0.3 + 2.2 * ak) * (0.7 + 0.5 * pw), 0, 6.283); c.stroke();
      for (var ray = 0; ray < 10; ray++) {
        var an = ray / 10 * 6.283 + 0.3, L1 = s * (0.3 + 0.4 * ak), L2 = s * (0.8 + 2.4 * ak) * (0.6 + 0.6 * pw) * (ray % 2 ? 0.6 : 1);
        c.globalAlpha = (1 - ak) * 0.9; c.strokeStyle = ray % 2 ? SS_COL.hot : '#FFFFFF'; c.lineWidth = ray % 2 ? 1.5 : 2.5;
        c.beginPath(); c.moveTo(sx + Math.cos(an) * L1, sy + Math.sin(an) * L1); c.lineTo(sx + Math.cos(an) * L2, sy + Math.sin(an) * L2); c.stroke();
      }
      var fg = c.createRadialGradient(sx, sy, 0, sx, sy, s * 1.6); fg.addColorStop(0, colorA('#FFFFFF', 0.9 * (1 - ak))); fg.addColorStop(1, colorA(SS_COL.mid, 0));
      c.globalAlpha = 1; c.fillStyle = fg; c.beginPath(); c.arc(sx, sy, s * 1.6, 0, 6.283); c.fill();
    }
    c.restore();
  };
  // 스파이크 서브 잔상: 45ms 전·90ms 전·135ms 전 자세를 따로 그려 코랄·황금 실루엣으로 겹쳐요(도약~타격 순간만)
  Renderer.prototype.drawServeGhosts = function (p, st) {
    if (typeof document === 'undefined') return;
    var R = this.replay, main = this.ctx, cv = this.canvas, g = this._gh || (this._gh = document.createElement('canvas'));
    if (g.width !== cv.width || g.height !== cv.height) { g.width = cv.width; g.height = cv.height; }
    var gc = g.getContext('2d'), tf = main.getTransform(), d = p.act.d, env = d < -250 ? (d + 330) / 80 : d > 120 ? (200 - d) / 80 : 1;
    for (var i = 3; i >= 1; i--) {
      var s2 = R.stateAt(st.t - i * 45), q = s2.players[p.id]; if (!q || !q.act) continue;
      gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalCompositeOperation = 'source-over'; gc.clearRect(0, 0, g.width, g.height); gc.setTransform(tf);
      this.ctx = gc; this._ghosting = true; try { this.drawPlayer(q, s2); } catch (e) {} this._ghosting = false; this.ctx = main;
      gc.setTransform(1, 0, 0, 1, 0, 0); gc.globalAlpha = 1; gc.globalCompositeOperation = 'source-atop'; gc.fillStyle = i === 1 ? SS_COL.hot : i === 2 ? SS_COL.mid : SS_COL.edge; gc.fillRect(0, 0, g.width, g.height);
      main.save(); main.setTransform(1, 0, 0, 1, 0, 0); main.globalCompositeOperation = 'lighter'; main.globalAlpha = clamp(env, 0, 1) * (0.5 - 0.12 * i); main.drawImage(g, 0, 0); main.restore();
    }
  };
  // 스파이크 서브 직전(토스가 떠 있는 동안): 서버 손 주위로 불꽃 기운이 모여요
  Renderer.prototype.drawSpikeServeCharge = function (st) {
    var R = this.replay, T = R.touches, i = lastIdx(T, st.t) + 1, sv = T[i];
    if (!sv || sv.action !== 'serve' || sv.serveType !== 'spike') return;
    var d = sv.t - st.t; if (d > 650 || d < 0) return;
    var h = this.handAt(st, sv.p); if (!h) return;
    var c = this.ctx, s = this.s, k = 1 - d / 650, now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    c.save(); c.globalCompositeOperation = 'lighter';
    for (var q = 0; q < 8; q++) {
      var ph = ((now / 400 + q / 8) % 1), an = q / 8 * 6.283 + now / 300, rr = s * (1.8 * (1 - ph) + 0.15);
      c.globalAlpha = k * ph * 0.8; c.fillStyle = q % 2 ? SS_COL.hot : SS_COL.mid;
      c.beginPath(); c.arc(h.x + Math.cos(an) * rr, h.y + Math.sin(an) * rr, Math.max(1, s * 0.08 * ph), 0, 6.283); c.fill();
    }
    var g = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, s * (0.4 + 0.8 * k)); g.addColorStop(0, colorA('#FFFFFF', 0.7 * k)); g.addColorStop(0.5, colorA(SS_COL.mid, 0.4 * k)); g.addColorStop(1, colorA(SS_COL.edge, 0));
    c.globalAlpha = 1; c.fillStyle = g; c.beginPath(); c.arc(h.x, h.y, s * (0.4 + 0.8 * k), 0, 6.283); c.fill();
    c.restore();
  };
  // 서브 구속(스파이크 구속과 같은 자리·형식) + 아래에 서브 종류 알약
  Renderer.prototype.drawServeSpeed = function (st) {
    if ((st.cue && !st.setFx) || (st.dig && st.dig.age > 0) || (st.impact && st.impact.mega) || (st.cannon && (st.cannon.d < 0 || st.cannon.finD >= 0))) return; // 컷신·ACE 글자와 겹치지 않게
    var c = this.ctx, s = this.s, sp = st.serveFx, sty = SERVE_STYLE[sp.type] || { label: '서브', col: '#E9EEF7' };
    var fade = sp.age < 1000 ? 1 : Math.max(0, 1 - (sp.age - 1000) / (SPEED_SHOW_MS - 1000));
    if (this.compact()) return this.miniPill(sty.label + ' ' + sp.kmh + ' km/h', sty.col, fade, sp.age < 160 ? 1 + 0.25 * (1 - sp.age / 160) : 1, 0, sp.type === 'spike');
    var pop = sp.age < 160 ? 1 + 0.5 * (1 - sp.age / 160) : 1;
    var cx = this.w / 2, ty = Math.max(98, this.h * 0.3), big = Math.max(13, s * 0.7), lab = Math.max(8, Math.min(11, s * 0.28));
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = fade;
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    font(c, lab, 700); spaced(c, lab * 0.2); c.fillStyle = '#7E8BA3'; c.fillText('SERVE SPEED', cx, ty); spaced(c, 0);
    c.translate(cx, ty + big * 1.05); c.scale(pop, pop);
    var num = String(sp.kmh), unit = ' km/h';
    font(c, big * 1.15, 700); var nw = c.measureText(num).width;
    font(c, big * 0.45, 700); var uw = c.measureText(unit).width;
    var x0 = -(nw + uw) / 2; c.textAlign = 'left';
    font(c, big * 1.15, 700); c.shadowColor = sty.col; c.shadowBlur = 10; c.fillStyle = '#FFFFFF'; c.fillText(num, x0, 0); c.shadowBlur = 0;
    font(c, big * 0.45, 700); c.fillStyle = sty.col; c.fillText(unit, x0 + nw, 0);
    var bw = Math.max(60, big * 4), bx = -bw / 2, byy = big * 0.42;
    c.fillStyle = 'rgba(255,255,255,0.1)'; rrect(c, bx, byy, bw, 3, 1.5); c.fill();
    c.fillStyle = sty.col; rrect(c, bx, byy, Math.max(4, bw * clamp(0.15 + sp.power * 0.85, 0, 1)), 3, 1.5); c.fill();
    pill(c, 0, byy + lab * 2.4, sty.label, { fs: lab * 1.1, color: sty.col, solid: sp.type === 'spike', ink: '#0B1220', dot: sp.type === 'spike' ? null : sty.col, glow: 0.8 });
    c.restore();
  };

  // 1) 도약 중 기 모으기: 빛 입자가 손으로 빨려 들어가고 빛무리가 커집니다.
  Renderer.prototype.drawCharge = function (st) {
    var c = this.ctx, s = this.s, sp = st.spike, h = this.handAt(st, sp.p);
    if (!h) return;
    var prog = clamp((sp.age + CHARGE_MS) / CHARGE_MS, 0, 1), col = sp.quick ? quickHeat(sp.power) : heat(sp.power);
    c.save();
    c.globalCompositeOperation = 'source-over';
    var R = s * (0.25 + 0.55 * prog) * (0.6 + 0.6 * sp.power);
    var g = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, R);
    g.addColorStop(0, col.core); g.addColorStop(0.45, col.mid); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = 0.35 + 0.5 * prog; c.fillStyle = g;
    c.beginPath(); c.arc(h.x, h.y, R, 0, 6.3); c.fill();
    var n = 8 + Math.round(sp.power * 10);
    c.fillStyle = col.mid;
    for (var i = 0; i < n; i++) {
      var ang = rnd(i + sp.p.length) * 6.283 + prog * 2.5, r = s * (2.2 - 2.0 * ((prog + rnd(i + 9) * 0.5) % 1));
      c.globalAlpha = 0.25 + 0.6 * prog;
      c.beginPath(); c.arc(h.x + Math.cos(ang) * r, h.y + Math.sin(ang) * r, s * 0.06 * (0.6 + rnd(i + 3)), 0, 6.3); c.fill();
    }
    c.restore();
  };

  // 2) 공에 붙는 불꽃 꼬리: 지난 궤적을 따라 굵기가 줄어드는 빛줄기 + 흩날리는 불티
  Renderer.prototype.drawSpikeTrail = function (st) {
    var quick = !!(st.spike && st.spike.quick), c = this.ctx, s = this.s, power = st.spike ? st.spike.power : 0.5, col = quick ? quickHeat(power) : heat(power);
    var pts = [], steps = 10 + Math.round(power * 8);
    for (var i = 0; i <= steps; i++) {
      var pb = this.replay.ballAt(st.t - i * 14);
      if (!pb.vis || pb.kind !== 'spike') break;
      pts.push({ x: this.X(pb.x), y: this.Y(pb.y) - s * 0.2 });
    }
    if (pts.length < 2) return;
    c.save();
    c.globalCompositeOperation = 'source-over';
    c.lineCap = 'round';
    for (var layer = 0; layer < 3; layer++) {
      var wMul = [1.0, 0.6, 0.28][layer], color = [col.edge, col.mid, col.core][layer], alpha = [0.35, 0.6, 0.9][layer];
      for (var k = 0; k < pts.length - 1; k++) {
        var f = 1 - k / (pts.length - 1);
        c.globalAlpha = alpha * f; c.strokeStyle = color;
        c.lineWidth = s * (0.25 + 0.45 * power) * wMul * (0.25 + 0.75 * f) * 2;
        c.beginPath(); c.moveTo(pts[k].x, pts[k].y); c.lineTo(pts[k + 1].x, pts[k + 1].y); c.stroke();
      }
    }
    // 속공: 궤적을 따라 번쩍이는 번개 두 줄(오픈 스파이크는 불꽃 꼬리만)
    if (quick) {
      var tail = pts[pts.length - 1], fl = Math.floor(st.t / 45);
      // 번개 줄 수·굵기·흔들림이 구속에 비례(느림 1줄 → 빠름 4줄)
      c.shadowColor = col.mid; c.shadowBlur = 8 + 10 * power;
      var nb = 1 + Math.round(power * 3);
      for (var bq = 0; bq < nb; bq++) for (var bl = 0; bl < 2; bl++) { c.globalAlpha = bl ? 0.9 : 0.55; c.strokeStyle = bl ? '#FFFFFF' : (bq % 2 ? col.edge : col.mid); c.lineWidth = bl ? 1 + power : 2 + 3 * power; bolt(c, pts[0].x, pts[0].y, tail.x, tail.y, fl * 3 + bl + bq * 17, s * (0.2 + 0.35 * power), 7); }
      c.shadowBlur = 0;
    }
    // 불티
    c.fillStyle = col.mid;
    var sparks = 4 + Math.round(power * 8);
    for (var j = 0; j < sparks; j++) {
      var idx = Math.min(pts.length - 1, Math.floor(rnd(j + Math.floor(st.t / 40)) * pts.length));
      var p = pts[idx], off = s * 0.35 * (rnd(j * 3 + Math.floor(st.t / 30)) - 0.5);
      c.globalAlpha = 0.8 * (1 - idx / pts.length);
      c.beginPath(); c.arc(p.x + off, p.y - off * 0.7, s * 0.05 + s * 0.04 * rnd(j), 0, 6.3); c.fill();
    }
    // 공 주위 빛무리
    var head = pts[0], R = s * (0.45 + 0.5 * power);
    var g = c.createRadialGradient(head.x, head.y, 0, head.x, head.y, R);
    g.addColorStop(0, col.core); g.addColorStop(0.4, col.mid); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = 0.75; c.fillStyle = g;
    c.beginPath(); c.arc(head.x, head.y, R, 0, 6.3); c.fill();
    c.restore();
  };

  // 3) 착지 충격파(바닥에 꽂히면 납작한 충격 고리 + 흙먼지 + 파편) / 수비 접촉 스파크
  Renderer.prototype.drawImpact = function (im) {
    var c = this.ctx, s = this.s, f = im.age / IMPACT_MS, a = 1 - f, col = heat(im.power);
    var x = this.X(im.x), y = im.ground ? this.ground : this.Y(im.y) - s * 0.2;
    c.save();
    if (im.ground) {
      // 납작한 충격 고리 두 겹
      for (var r = 0; r < 2; r++) {
        var ff = clamp(f * 1.4 - r * 0.15, 0, 1);
        if (ff <= 0) continue;
        c.globalAlpha = (1 - ff) * 0.9; c.strokeStyle = r ? col.mid : col.edge; c.lineWidth = 2 + 3 * im.power * (1 - ff);
        c.beginPath(); c.ellipse(x, y, s * (0.4 + (1.8 + 1.6 * im.power) * ff), s * (0.1 + 0.35 * ff), 0, 0, 6.3); c.stroke();
      }
      // 흙먼지
      c.fillStyle = this.col.muted;
      for (var d = 0; d < 10; d++) {
        var side = d % 2 ? 1 : -1, dist = s * (0.3 + 1.6 * f * (0.5 + rnd(d)));
        c.globalAlpha = 0.35 * a;
        c.beginPath(); c.arc(x + side * dist, y - s * 0.25 * f * (0.5 + rnd(d + 5)) - s * 0.1, s * (0.12 + 0.25 * f) * (0.6 + rnd(d + 2)), 0, 6.3); c.fill();
      }
      // 튀는 파편
      c.globalCompositeOperation = 'source-over'; c.fillStyle = col.mid;
      var n = 8 + Math.round(im.power * 10), tt = im.age / 1000;
      for (var i = 0; i < n; i++) {
        var vx = (rnd(i) - 0.5) * s * 8, vy = -s * (3 + 5 * rnd(i + 11)) * (0.6 + im.power);
        var px = x + vx * tt, py = y + vy * tt + 0.5 * 9.8 * s * tt * tt;
        if (py > y) continue;
        c.globalAlpha = a; c.fillRect(px, py, s * 0.08, s * 0.08);
      }
      // 섬광 기둥
      if (im.age < 160) {
        var gg = c.createLinearGradient(x, y, x, y - s * 3);
        gg.addColorStop(0, col.core); gg.addColorStop(1, 'rgba(0,0,0,0)');
        c.globalAlpha = (1 - im.age / 160) * (0.5 + 0.5 * im.power); c.fillStyle = gg;
        c.fillRect(x - s * 0.25, y - s * 3, s * 0.5, s * 3);
      }
    } else {
      // 수비 접촉: 공이 닿은 점에서 작은 빛 번짐 + 가는 X자 반짝임(스파이크 플레어와 같은 결)
      var e2 = 1 - Math.pow(1 - clamp(f * 1.6, 0, 1), 2), R2 = s * (0.35 + 0.45 * im.power);
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = a * a;
      var gl2 = c.createRadialGradient(x, y, 0, x, y, R2 * (0.6 + 0.6 * e2));
      gl2.addColorStop(0, '#FFFFFF'); gl2.addColorStop(0.35, colorA(col.mid, 0.8)); gl2.addColorStop(1, colorA(col.mid, 0));
      c.fillStyle = gl2; c.beginPath(); c.arc(x, y, R2 * (0.6 + 0.6 * e2), 0, 6.3); c.fill();
      c.globalCompositeOperation = 'source-over';
      c.strokeStyle = '#FFFFFF'; c.lineCap = 'round'; c.shadowColor = col.mid; c.shadowBlur = 8;
      var L2 = R2 * (0.8 + 1.4 * e2) * (1 - f * 0.5);
      for (var q = 0; q < 4; q++) {
        var ang = 0.785 + q * 1.571, r0 = R2 * 0.35 * e2;
        c.globalAlpha = a * 0.9; c.lineWidth = Math.max(1, s * 0.05) * (1 - f) + 0.5;
        c.beginPath(); c.moveTo(x + Math.cos(ang) * r0, y + Math.sin(ang) * r0); c.lineTo(x + Math.cos(ang) * L2, y + Math.sin(ang) * L2); c.stroke();
      }
      c.shadowBlur = 0; c.lineCap = 'butt';
    }
    c.restore();
  };

  // 3-1) 초강력 스파이크 착지(110km/h 이상, 상대 코트): 섬광 폭발, 바닥 균열·크레이터, 3겹 충격파, 빛기둥, 큰 파편, SMASH 문구
  Renderer.prototype.drawMegaImpact = function (im) {
    var c = this.ctx, s = this.s, t = im.age, f = t / MEGA_IMPACT_MS, a = 1 - f, col = heat(1);
    var x = this.X(im.x), y = this.ground, seed = Math.round(im.x * 100);
    c.save();
    // 섬광 폭발
    if (t < 260) {
      var R = s * (1.5 + 5 * (t / 260)), gb = c.createRadialGradient(x, y - s * 0.4, 0, x, y - s * 0.4, R);
      gb.addColorStop(0, 'rgba(255,255,255,0.95)'); gb.addColorStop(0.3, col.mid); gb.addColorStop(1, 'rgba(255,255,255,0)');
      c.globalAlpha = 1 - t / 260; c.fillStyle = gb;
      c.beginPath(); c.arc(x, y - s * 0.4, R, 0, 6.3); c.fill();
    }
    // 크레이터
    c.globalAlpha = 0.55 * Math.min(1, t / 60) * (f < 0.7 ? 1 : (1 - f) / 0.3);
    c.fillStyle = '#03060C';
    c.beginPath(); c.ellipse(x, y + 1, s * 0.9, s * 0.16, 0, 0, 6.3); c.fill();
    // 바닥 균열(지그재그로 양옆으로 뻗음)
    c.strokeStyle = col.edge; c.lineCap = 'round'; c.lineJoin = 'round';
    var grow = smooth(t / 180);
    for (var k = 0; k < 6; k++) {
      var side = k % 2 ? 1 : -1, len = s * (1.6 + 2.6 * rnd(seed + k)) * grow, px = x, py = y + 1;
      c.globalAlpha = (f < 0.6 ? 1 : (1 - f) / 0.4) * 0.9; c.lineWidth = 2.5 - k * 0.25;
      c.beginPath(); c.moveTo(px, py);
      for (var j = 1; j <= 5; j++) {
        px = x + side * len * (j / 5); py = y + 1 + (rnd(seed + k * 7 + j) - 0.5) * s * 0.22 * (j / 5);
        c.lineTo(px, py);
      }
      c.stroke();
    }
    // 3겹 충격파(바닥을 따라 퍼지는 납작한 고리)
    for (var r = 0; r < 3; r++) {
      var ff = clamp(f * 1.6 - r * 0.18, 0, 1);
      if (ff <= 0 || ff >= 1) continue;
      c.globalAlpha = (1 - ff) * 0.9; c.strokeStyle = [col.core, col.mid, col.edge][r]; c.lineWidth = (6 - r) * (1 - ff) + 1;
      c.beginPath(); c.ellipse(x, y, s * (0.6 + 6.5 * ff), s * (0.15 + 0.9 * ff), 0, 0, 6.3); c.stroke();
    }
    // 빛기둥(하늘 끝까지)
    if (t < 520) {
      var ph = (1 - t / 520), pw = s * (0.9 * ph + 0.15);
      var gp = c.createLinearGradient(x, y, x, 0);
      gp.addColorStop(0, col.core); gp.addColorStop(0.4, col.mid); gp.addColorStop(1, 'rgba(255,255,255,0)');
      c.globalAlpha = ph * 0.85; c.fillStyle = gp;
      c.fillRect(x - pw / 2, 0, pw, y);
    }
    // 큰 파편(회전하며 높이 튐)
    var tt = t / 1000;
    for (var i = 0; i < 22; i++) {
      var vx = (rnd(seed + i) - 0.5) * s * 12, vy = -s * (6 + 8 * rnd(seed + i + 50));
      var qx = x + vx * tt, qy = y + vy * tt + 0.5 * 14 * s * tt * tt;
      if (qy > y) continue;
      var sz = s * (0.08 + 0.12 * rnd(seed + i + 9));
      c.save(); c.translate(qx, qy); c.rotate(tt * 12 * (rnd(seed + i + 3) - 0.5));
      c.globalAlpha = a; c.fillStyle = i % 3 ? col.mid : '#C9D3E6';
      c.fillRect(-sz / 2, -sz / 2, sz, sz); c.restore();
    }
    // 불티(방사형)
    c.strokeStyle = col.core; c.lineWidth = 2;
    for (var q = 0; q < 16; q++) {
      var ang = Math.PI + (q / 15) * Math.PI, d0 = s * (0.3 + 4 * smooth(t / 400)), d1 = d0 + s * 0.6 * a;
      c.globalAlpha = a * 0.9;
      c.beginPath(); c.moveTo(x + Math.cos(ang) * d0, y + Math.sin(ang) * d0 * 0.8); c.lineTo(x + Math.cos(ang) * d1, y + Math.sin(ang) * d1 * 0.8); c.stroke();
    }
    c.restore();
  };

  // SMASH 착지 새 버전(미리보기): 화면이 한 번 하얗게 → 바닥이 달궈진 빛 웅덩이, 네온 균열, 바닥선을 따라 달리는 빛,
  // 반구 모양 충격파, 가늘고 날카로운 빛기둥, 빛 꼬리를 단 불씨가 튀었다가 떨어짐
  Renderer.prototype.drawMegaImpact2 = function (im) {
    var c = this.ctx, s = this.s, t = im.age, f = t / MEGA_IMPACT_MS, a = 1 - f, col = heat(1);
    var x = this.X(im.x), y = this.ground, seed = Math.round(im.x * 100), court = this.replay.court;
    c.save();
    // 1) 임팩트 프레임: 아주 짧게 화면 전체가 하얗게, 곧 코랄빛으로 빠짐
    if (t < 140) {
      c.globalAlpha = t < 50 ? 0.85 : 0.85 * (1 - (t - 50) / 90);
      c.fillStyle = t < 50 ? '#FFFFFF' : '#FF6B81'; c.fillRect(-this.w, -this.h, this.w * 3, this.h * 3);
    }
    c.globalCompositeOperation = 'lighter';
    // 2) 달궈진 빛 웅덩이(흰 → 금 → 코랄 → 보라로 식어감)
    var cool = smooth(t / 900), pr = s * (1.4 + 0.6 * smooth(t / 200));
    var pg = c.createRadialGradient(x, y, 0, x, y, pr);
    pg.addColorStop(0, colorA(cool < 0.3 ? '#FFFFFF' : '#FFD25A', 0.95 * a)); pg.addColorStop(0.35, colorA('#FF6B81', 0.7 * a)); pg.addColorStop(1, colorA('#C084FC', 0));
    c.fillStyle = pg; c.save(); c.translate(x, y); c.scale(1, 0.22); c.translate(-x, -y); c.beginPath(); c.arc(x, y, pr, 0, 6.3); c.fill(); c.restore();
    // 3) 네온 균열(빛나며 맥동)
    var grow = smooth(t / 160), pulse = 0.75 + 0.25 * Math.sin(t / 45);
    c.lineCap = 'round'; c.lineJoin = 'round'; c.shadowColor = '#FF6B81'; c.shadowBlur = 12;
    for (var k = 0; k < 8; k++) {
      var side = k % 2 ? 1 : -1, len = s * (1.4 + 3.2 * rnd(seed + k)) * grow, px = x, py = y + 1;
      c.globalAlpha = (f < 0.55 ? 1 : (1 - f) / 0.45) * pulse; c.strokeStyle = k < 2 ? '#FFFFFF' : k < 5 ? '#FFD25A' : '#FF6B81'; c.lineWidth = Math.max(1, 2.6 - k * 0.22);
      c.beginPath(); c.moveTo(px, py);
      for (var j = 1; j <= 6; j++) { px = x + side * len * (j / 6); py = y + 1.5 + (rnd(seed + k * 7 + j) - 0.3) * s * 0.18 * (j / 6); c.lineTo(px, py); }
      c.stroke();
    }
    c.shadowBlur = 0;
    // 4) 바닥선을 따라 양 끝까지 달리는 빛(코트 라인 서지)
    var run = smooth(t / 520), L0 = this.X(0), L1 = this.X(court.length);
    [-1, 1].forEach(function (sd) {
      var hx = x + sd * (sd > 0 ? L1 - x : x - L0) * run, tail = s * 3;
      var lg = c.createLinearGradient(hx - sd * tail, 0, hx, 0);
      lg.addColorStop(0, 'rgba(255,210,90,0)'); lg.addColorStop(1, 'rgba(255,255,255,0.95)');
      c.globalAlpha = a; c.fillStyle = lg; c.fillRect(Math.min(hx, hx - sd * tail), y - 2, tail, 4);
    });
    // 5) 반구 충격파(땅 위로 둥글게 부풀며 퍼짐) 두 겹
    for (var r = 0; r < 2; r++) {
      var ff = clamp(f * 1.5 - r * 0.15, 0, 1); if (ff <= 0 || ff >= 1) continue;
      var R = s * (0.8 + 7 * ff);
      c.globalAlpha = (1 - ff) * (r ? 0.5 : 0.9); c.strokeStyle = r ? '#C084FC' : '#FFFFFF'; c.lineWidth = (r ? 2 : 4) * (1 - ff) + 1;
      c.shadowColor = '#FF6B81'; c.shadowBlur = 16;
      c.beginPath(); c.ellipse(x, y, R, R * 0.55, 0, Math.PI, 2 * Math.PI); c.stroke();
      c.beginPath(); c.ellipse(x, y, R, R * 0.12, 0, 0, Math.PI); c.stroke();
    }
    c.shadowBlur = 0;
    // 6) 가늘고 날카로운 빛기둥 + 착지점 가로 플레어
    if (t < 420) {
      var ph = 1 - t / 420, pw = s * (0.35 * ph + 0.06);
      var gp = c.createLinearGradient(x, y, x, 0); gp.addColorStop(0, '#FFFFFF'); gp.addColorStop(0.5, colorA('#FF6B81', 0.6)); gp.addColorStop(1, 'rgba(255,107,129,0)');
      c.globalAlpha = ph; c.fillStyle = gp; c.fillRect(x - pw / 2, 0, pw, y);
      var fw = s * 6 * ph + s, fg2 = c.createLinearGradient(x - fw, 0, x + fw, 0);
      fg2.addColorStop(0, 'rgba(255,255,255,0)'); fg2.addColorStop(0.5, '#FFFFFF'); fg2.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = fg2; c.fillRect(x - fw, y - 2, fw * 2, 4);
    }
    // 6-1) 방사형 빛살(착지점에서 하늘로 부채꼴로 퍼지며 천천히 회전)
    if (t < 700) {
      var rk = 1 - t / 700, rl = s * 9;
      for (var ry = 0; ry < 14; ry++) {
        var ra = Math.PI + (ry + 0.5) / 14 * Math.PI + t / 2600, rwid = 0.05 + 0.05 * rnd(seed + ry * 3);
        var rg = c.createRadialGradient(x, y, 0, x, y, rl);
        rg.addColorStop(0, colorA(ry % 2 ? '#FFD25A' : '#FF6B81', 0.55 * rk)); rg.addColorStop(1, 'rgba(255,107,129,0)');
        c.fillStyle = rg; c.beginPath(); c.moveTo(x, y); c.arc(x, y, rl, ra - rwid, ra + rwid); c.closePath(); c.fill();
      }
    }
    // 6-2) 양옆 비스듬한 보조 빛기둥 두 줄기
    if (t > 40 && t < 520) {
      var sk2 = 1 - (t - 40) / 480;
      [-1, 1].forEach(function (sd) {
        c.save(); c.translate(x, y); c.rotate(sd * 0.32);
        var bg2 = c.createLinearGradient(0, 0, 0, -s * 8); bg2.addColorStop(0, colorA('#C084FC', 0.8 * sk2)); bg2.addColorStop(1, 'rgba(192,132,252,0)');
        c.fillStyle = bg2; c.fillRect(-s * 0.08, -s * 8, s * 0.16, s * 8); c.restore();
      });
    }
    // 6-3) 여진: 0.3초 뒤 한 번 더 작게 번쩍 + 두 번째 반구
    if (t > 300 && t < 900) {
      var af = (t - 300) / 600, AR = s * (0.6 + 5 * af);
      if (t < 380) { var ag = c.createRadialGradient(x, y, 0, x, y, s * 2.5); ag.addColorStop(0, colorA('#FFFFFF', 0.8 * (1 - (t - 300) / 80))); ag.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = ag; c.fillRect(x - s * 2.5, y - s * 2.5, s * 5, s * 5); }
      c.globalAlpha = (1 - af) * 0.8; c.strokeStyle = '#FFD25A'; c.lineWidth = 3 * (1 - af) + 1; c.shadowColor = '#FFD25A'; c.shadowBlur = 14;
      c.beginPath(); c.ellipse(x, y, AR, AR * 0.5, 0, Math.PI, 2 * Math.PI); c.stroke(); c.shadowBlur = 0;
    }
    // 6-4) 바닥 파동(바닥면을 따라 퍼지는 납작한 고리 세 겹, 색이 번갈아)
    for (var fw2 = 0; fw2 < 3; fw2++) {
      var fq = clamp(f * 1.3 - fw2 * 0.12, 0, 1); if (fq <= 0 || fq >= 1) continue;
      c.globalAlpha = (1 - fq) * 0.8; c.strokeStyle = ['#FFFFFF', '#FF6B81', '#C084FC'][fw2]; c.lineWidth = 2;
      c.beginPath(); c.ellipse(x, y + 1, s * (0.5 + 8 * fq), s * (0.1 + 0.5 * fq), 0, 0, 6.3); c.stroke();
    }
    // 6-5) 맞은 쪽 코트 바닥 전체가 코랄빛으로 한 번 번쩍
    if (t < 450) {
      var cz = im.x > court.netX ? [court.netX, court.length] : [0, court.netX];
      c.globalAlpha = 0.35 * (1 - t / 450); var zg2 = c.createLinearGradient(0, y, 0, y - s * 3);
      zg2.addColorStop(0, '#FF6B81'); zg2.addColorStop(1, 'rgba(255,107,129,0)');
      c.fillStyle = zg2; c.fillRect(this.X(cz[0]), y - s * 3, this.X(cz[1]) - this.X(cz[0]), s * 3);
    }
    // 6-6) 오래 남는 반짝이(천천히 떠오르며 깜빡이는 작은 별빛)
    for (var gl = 0; gl < 18; gl++) {
      var st0 = 120 + rnd(seed + gl * 11) * 300; if (t < st0) continue;
      var gt = (t - st0) / 1000, gx = x + (rnd(seed + gl) - 0.5) * s * 7, gy = y - s * (0.3 + 2.5 * rnd(seed + gl + 40)) - gt * s * 1.2;
      var tw = Math.max(0, Math.sin(t / 60 + gl * 1.7)), gs = s * 0.12 * tw;
      c.globalAlpha = a * (0.4 + 0.6 * tw); c.strokeStyle = gl % 3 ? '#FFD25A' : '#FFFFFF'; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(gx - gs, gy); c.lineTo(gx + gs, gy); c.moveTo(gx, gy - gs * 1.4); c.lineTo(gx, gy + gs * 1.4); c.stroke();
    }
    c.globalAlpha = 1;    // 7) 빛 꼬리 불씨(속도 방향으로 늘어난 선)
    var tt = t / 1000;
    for (var i = 0; i < 40; i++) {
      var vx = (rnd(seed + i) - 0.5) * s * 13, vy = -s * (5 + 9 * rnd(seed + i + 50)), gq = 16 * s;
      var qx = x + vx * tt, qy = y + vy * tt + 0.5 * gq * tt * tt;
      if (qy > y) continue;
      var vyy = vy + gq * tt, sp = Math.hypot(vx, vyy) || 1, tl = s * 0.35;
      c.globalAlpha = a; c.strokeStyle = i % 4 === 0 ? '#FFFFFF' : i % 2 ? '#FFD25A' : '#FF6B81'; c.lineWidth = Math.max(1, s * 0.05);
      c.beginPath(); c.moveTo(qx, qy); c.lineTo(qx - vx / sp * tl, qy - vyy / sp * tl); c.stroke();
    }
    c.restore();
  };

  // SUPER DIG(받는 쪽의 강렬한 연출): 공이 오기 직전 빛 고리가 리시버 쪽으로 빨려 들어가고,
  // 받는 순간 팀 색 육각 방패가 펼쳐지며 세로 충격파가 네트 쪽으로 터지고, 바닥에 물결이 번져요.
  Renderer.prototype.drawDig = function (dg, st) {
    var p = st.players[dg.p]; if (!p) return;
    var c = this.ctx, s = this.s, age = dg.age, tm = this.th[dg.team], col = dg.save ? SHIELD_COL[dg.stage >= 4 ? 4 : 3].main : tm.glow, face = p.team === 0 ? 1 : -1;
    var cx = this.X(p.x) + face * s * 0.75, cy = this.ground - s * 0.9;
    c.save();
    if (age < 0) { // 빨려 들어가는 고리와 빛 입자
      var k0 = (age + DIG_PRE) / DIG_PRE;
      c.globalCompositeOperation = 'lighter'; c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 10;
      for (var r = 0; r < 3; r++) {
        var kk = (k0 + r / 3) % 1, R = s * (2.6 * (1 - kk) + 0.3);
        c.globalAlpha = kk * 0.8; c.lineWidth = 1.5;
        c.beginPath(); c.ellipse(cx, cy, R * 0.55, R, 0, 0, 6.3); c.stroke();
      }
      for (var q = 0; q < 12; q++) {
        var an = q / 12 * 6.283 + rnd(q) * 0.5, d = s * (0.4 + 2.4 * (1 - k0) * (0.6 + 0.4 * rnd(q + 3)));
        c.globalAlpha = k0; c.fillStyle = q % 3 ? col : '#FFFFFF';
        c.fillRect(cx + Math.cos(an) * d * 0.6, cy + Math.sin(an) * d, 2, 2);
      }
      c.restore(); return;
    }
    var f = age / DIG_MS, a = 1 - f;
    c.globalCompositeOperation = 'lighter';
    // 접촉 섬광
    if (age < 200) {
      var gl = c.createRadialGradient(cx, cy, 0, cx, cy, s * 2.2);
      gl.addColorStop(0, colorA('#FFFFFF', 1 - age / 200)); gl.addColorStop(0.3, colorA(col, 0.8 * (1 - age / 200))); gl.addColorStop(1, colorA(col, 0));
      c.fillStyle = gl; c.fillRect(cx - s * 2.2, cy - s * 2.2, s * 4.4, s * 4.4);
    }
    c.globalCompositeOperation = 'source-over';
    // 육각 방패(세로로 선 육각 격자, 펼쳐졌다가 조각나며 사라짐)
    var open = smooth(age / 150), hr = s * 0.32, fadeS = age < 700 ? 1 : Math.max(0, 1 - (age - 700) / 500);
    c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 10; c.lineWidth = 1.4;
    for (var row = -3; row <= 3; row++) {
      for (var cl = -1; cl <= 1; cl++) {
        var hx = cx + face * s * 0.15 + cl * hr * 1.5, hy = cy + row * hr * 1.73 + (cl % 2 ? hr * 0.87 : 0);
        var dist = Math.hypot((hx - cx) / (s * 0.8), (hy - cy) / (s * 2));
        if (dist > open) continue;
        var drift = age > 700 ? (age - 700) / 1000 : 0;
        c.globalAlpha = fadeS * (0.9 - dist * 0.5);
        c.beginPath();
        for (var v = 0; v <= 6; v++) { var va = v / 6 * 6.283, vx2 = hx + face * drift * s * (1 + rnd(row * 5 + cl)) + Math.cos(va) * hr * 0.92, vy2 = hy + drift * s * 2 * rnd(row + cl * 3) + Math.sin(va) * hr * 0.92; if (v) c.lineTo(vx2, vy2); else c.moveTo(vx2, vy2); }
        c.stroke();
        if (age < 260) { c.globalAlpha = fadeS * 0.25 * (1 - age / 260); c.fillStyle = col; c.fill(); }
      }
    }
    c.shadowBlur = 0;
    // 세로 충격파(네트 쪽으로 열린 반달) 세 겹
    for (var w2 = 0; w2 < 3; w2++) {
      var ff = clamp(f * 1.8 - w2 * 0.14, 0, 1); if (ff <= 0 || ff >= 1) continue;
      var RR = s * (0.8 + 5 * ff);
      c.globalAlpha = (1 - ff) * 0.9; c.strokeStyle = w2 === 0 ? '#FFFFFF' : col; c.lineWidth = (4 - w2) * (1 - ff) + 1;
      c.shadowColor = col; c.shadowBlur = 14;
      var a0 = face > 0 ? -1.2 : Math.PI - 1.2;
      c.beginPath(); c.ellipse(cx, cy, RR * 0.45, RR, 0, a0, a0 + 2.4); c.stroke();
    }
    if (dg.save) this.drawSaveBurst(dg, cx, cy, col, face);
    // 바닥 물결
    c.globalAlpha = a * 0.7; c.strokeStyle = col; c.lineWidth = 1.5;
    for (var g2 = 0; g2 < 2; g2++) { var e2 = clamp(f * 1.4 - g2 * 0.2, 0, 1); c.beginPath(); c.ellipse(this.X(p.x), this.ground + 1, s * (0.5 + 4 * e2), s * (0.08 + 0.3 * e2), 0, 0, 6.3); c.stroke(); }
    c.restore();
  };
  // 극적인 세이브 추가 연출: 관통력 공의 에너지가 리시버에게 막혀 산산이 흩어짐.
  //   화면 가장자리 단계 색 번쩍임 + 사방으로 뻗는 빛줄기 + 날아가는 파편(뚫으려던 힘이 부서짐) + 두꺼운 링
  Renderer.prototype.drawSaveBurst = function (dg, cx, cy, col, face) {
    var c = this.ctx, s = this.s, age = dg.age, f = age / DIG_MS;
    c.save();
    if (age < 380) { // 화면 가장자리 번쩍임(카메라와 무관하게 화면 기준)
      c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      var va = (1 - age / 380) * 0.55, vg = c.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
      vg.addColorStop(0, colorA(col, 0)); vg.addColorStop(1, colorA(col, va));
      c.fillStyle = vg; c.fillRect(0, 0, this.w, this.h); c.restore();
    }
    c.globalCompositeOperation = 'lighter';
    if (age < 520) { // 사방으로 뻗는 빛줄기(천천히 회전)
      var ra = 1 - age / 520, n = 14;
      for (var i = 0; i < n; i++) {
        var an = i / n * 6.283 + age * 0.0012 + rnd(i) * 0.3, L = s * (2.5 + 3 * rnd(i + 7)) * (0.4 + 0.6 * smooth(age / 160));
        var lg = c.createLinearGradient(cx, cy, cx + Math.cos(an) * L, cy + Math.sin(an) * L);
        lg.addColorStop(0, colorA('#FFFFFF', 0.9 * ra)); lg.addColorStop(0.3, colorA(col, 0.7 * ra)); lg.addColorStop(1, colorA(col, 0));
        c.strokeStyle = lg; c.lineWidth = s * (0.06 + 0.1 * rnd(i + 3)); c.lineCap = 'round';
        c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(an) * L, cy + Math.sin(an) * L); c.stroke();
      }
    }
    c.globalCompositeOperation = 'source-over';
    // 두꺼운 링 두 겹(빠르게 퍼짐)
    for (var k = 0; k < 2; k++) {
      var e = clamp(f * 2.4 - k * 0.15, 0, 1); if (e <= 0 || e >= 1) continue;
      c.globalAlpha = (1 - e); c.strokeStyle = k ? col : '#FFFFFF'; c.lineWidth = s * 0.16 * (1 - e) + 1; c.shadowColor = col; c.shadowBlur = 18;
      c.beginPath(); c.arc(cx, cy, s * (0.6 + 4.2 * e), 0, 6.3); c.stroke();
    }
    c.shadowBlur = 0;
    // 부서진 에너지 파편(삼각 조각이 공이 오던 쪽=네트 쪽으로 튕겨 나가며 회전)
    if (age < 1100) {
      var tt = age / 1000;
      for (var j = 0; j < 22; j++) {
        var dirx = face * (0.4 + rnd(j + 11)), diry = -0.6 + 1.2 * rnd(j + 23), sp = s * (4 + 6 * rnd(j + 5));
        var px = cx + dirx * sp * tt, py = cy + diry * sp * tt + 0.5 * 9.8 * s * 0.5 * tt * tt, rot = age * 0.012 * (rnd(j) - 0.5) * 4, sz = s * (0.08 + 0.12 * rnd(j + 2));
        c.save(); c.translate(px, py); c.rotate(rot); c.globalAlpha = Math.max(0, 1 - age / 1100);
        c.fillStyle = j % 3 ? col : '#FFFFFF'; c.beginPath(); c.moveTo(0, -sz); c.lineTo(sz * 0.8, sz * 0.6); c.lineTo(-sz * 0.7, sz * 0.5); c.closePath(); c.fill();
        c.restore();
      }
    }
    c.restore();
  };
  // SUPER DIG 문구(화면 기준): 작은 머리말 + 팀 색 큰 글자 + 받아낸 구속 알약
  Renderer.prototype.drawDigText = function (dg, st) {
    var c = this.ctx, s = this.s, t = dg.age, col = dg.save ? SHIELD_COL[dg.stage >= 4 ? 4 : 3].main : this.th[dg.team].glow, fs = Math.max(18, s * (dg.save ? 1.15 : 0.95));
    // 리시버를 가리지 않게 화면에서 리시버 반대쪽에 띄워요
    var cam = this.cam || { z: 1, tx: 0 }, pl = st.players[dg.p], px = pl ? cam.tx + cam.z * this.X(pl.x) : this.w / 2;
    var x = px < this.w / 2 ? this.w * 0.66 : this.w * 0.34, y = this.bannerY(0.4, 108);
    var pop = t < 180 ? 0.5 + 0.8 * smooth((t - 40) / 140) : 1.3 - 0.3 * smooth((t - 180) / 200);
    var al = t < DIG_MS - 300 ? 1 : Math.max(0, (DIG_MS - t) / 300);
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = al;
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    var ef = Math.max(8, Math.min(11, s * 0.28)); font(c, ef, 700); spaced(c, ef * 0.35); c.fillStyle = '#7E8BA3';
    c.translate(x, y); c.scale(pop, pop);
    font(c, fs, 700); spaced(c, fs * 0.16); c.shadowColor = col; c.shadowBlur = 24;
    c.fillStyle = t < 100 ? '#FFFFFF' : col; c.fillText(dg.save ? 'SAVE' : 'SUPER DIG', 0, 0); c.shadowBlur = 0; spaced(c, 0);
    var lw = fs * 4 * smooth((t - 40) / 260), lg = c.createLinearGradient(-lw / 2, 0, lw / 2, 0);
    lg.addColorStop(0, colorA(col, 0)); lg.addColorStop(0.5, col); lg.addColorStop(1, colorA(col, 0));
    c.fillStyle = lg; c.fillRect(-lw / 2, fs * 0.22, lw, 2);
    c.restore();
  };
  // SMASH 문구: 확대·흔들림과 상관없이 화면 기준으로, 착지 지점 위에 화면 밖으로 나가지 않게 그립니다.
  Renderer.prototype.drawMegaText = function (im) {
    var c = this.ctx, s = this.s, t = im.age, f = t / MEGA_IMPACT_MS, col = heat(1);
    if (t <= 40) return;
    var cam = this.cam || { z: 1, tx: 0, ty: 0 }, fs = Math.max(18, s * 1.1);
    var x = clamp(cam.tx + cam.z * this.X(im.x), fs * 2.2, this.w - fs * 2.2);
    var y = clamp(cam.ty + cam.z * this.ground - fs * 2.2, fs * 1.6, this.h - fs * 1.2);
    var pop = t < 180 ? 0.5 + 0.8 * smooth((t - 40) / 140) : 1.3 - 0.3 * smooth((t - 180) / 200);
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalAlpha = f < 0.75 ? 1 : Math.max(0, (1 - f) / 0.25);
    c.translate(x, y); c.scale(pop, pop);
    // 넓게 벌린 대문자 SMASH(빛) + 아래 가는 선 + 구속 알약
    font(c, fs, 700); spaced(c, fs * 0.18); c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    if (SMASH_V2 && t < 420) { // 처음엔 코랄·하늘색으로 어긋난 잔상이 흔들리다 하나로 모여요
      var ofs = fs * 0.08 * (1 - t / 420) * (1 + Math.sin(t / 25));
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = 'rgba(255,107,129,0.8)'; c.fillText('SMASH', -ofs, 0);
      c.fillStyle = 'rgba(91,200,255,0.8)'; c.fillText('SMASH', ofs, 0);
      c.globalCompositeOperation = 'source-over';
    }
    c.shadowColor = col.mid; c.shadowBlur = 24; c.fillStyle = '#FFFFFF'; c.fillText('SMASH', 0, 0);
    c.shadowBlur = 0; spaced(c, 0);
    var lw = fs * 3.2 * smooth((t - 40) / 260);
    var lg = c.createLinearGradient(-lw / 2, 0, lw / 2, 0);
    lg.addColorStop(0, colorA(col.mid, 0)); lg.addColorStop(0.5, col.mid); lg.addColorStop(1, colorA(col.mid, 0));
    c.fillStyle = lg; c.fillRect(-lw / 2, fs * 0.22, lw, 2);
    c.restore();
  };
  // 4) 타격 순간: 화면 전체가 살짝 번쩍, 손에서 별 모양 섬광, 충격 고리 두 겹, 진행 방향의 만화식 집중 속도선
  Renderer.prototype.drawSpike = function (st) {
    var c = this.ctx, C = this.col, s = this.s, sp = st.spike, power = sp.power, col = sp.quick ? quickHeat(power) : heat(power);
    var h = this.handAt(st, sp.p);
    if (h && sp.age < SPIKE_FX_MS) {
      var f = sp.age / SPIKE_FX_MS, a = 1 - f;
      c.save();
      // 속공: 때린 손에서 사방으로 튀는 번개(구속이 빠를수록 많고 길게)
      if (sp.quick && sp.age < 260) {
        var qa = 1 - sp.age / 260, nq = 3 + Math.round(power * 6), qL = s * (0.9 + 2.6 * power) * (0.5 + 0.5 * smooth(sp.age / 80)), qf = Math.floor(st.t / 40);
        c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.shadowColor = col.mid; c.shadowBlur = 10 + 12 * power;
        for (var qi = 0; qi < nq; qi++) {
          var qan = rnd(qi * 3.7 + 1) * 6.283, ex = h.x + Math.cos(qan) * qL * (0.6 + 0.4 * rnd(qi + 9)), ey = h.y + Math.sin(qan) * qL * (0.6 + 0.4 * rnd(qi + 9));
          c.globalAlpha = qa * 0.6; c.strokeStyle = qi % 2 ? col.edge : col.mid; c.lineWidth = 2 + 2.5 * power; bolt(c, h.x, h.y, ex, ey, qf + qi * 5, s * (0.1 + 0.15 * power), 5);
          c.globalAlpha = qa; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1 + 0.6 * power; bolt(c, h.x, h.y, ex, ey, qf + qi * 5, s * (0.1 + 0.15 * power), 5);
        }
        c.restore();
      }
      // 화면 번쩍임(아주 짧게)
      if (sp.age < 90) {
        c.globalAlpha = (1 - sp.age / 90) * (0.10 + 0.22 * power);
        c.fillStyle = col.core; c.fillRect(-20, -20, this.w + 40, this.h + 40);
      }
      c.globalCompositeOperation = 'source-over';
      // 렌즈 플레어: 둥근 빛무리 + 가로로 긴 빛줄기 + 짧은 세로 빛줄기
      var R1 = s * (0.7 + 1.1 * power) * (f < 0.2 ? 0.5 + 2.5 * f : 1 - 0.3 * (f - 0.2));
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.pow(a, 1.4) * (0.7 + 0.3 * power);
      var g = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, R1);
      g.addColorStop(0, col.core); g.addColorStop(0.3, col.mid); g.addColorStop(1, colorA(col.edge, 0));
      c.fillStyle = g; c.beginPath(); c.arc(h.x, h.y, R1, 0, 6.3); c.fill();
      [[R1 * (2.4 + 1.6 * power), s * 0.07], [s * 0.07, R1 * 1.2]].forEach(function (d) {
        var lg = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, Math.max(d[0], d[1]));
        lg.addColorStop(0, col.core); lg.addColorStop(0.4, colorA(col.mid, 0.8)); lg.addColorStop(1, colorA(col.mid, 0));
        c.fillStyle = lg; c.fillRect(h.x - d[0], h.y - d[1], d[0] * 2, d[1] * 2);
      });
      c.globalCompositeOperation = 'source-over';
      // 충격 고리 두 겹
      for (var k = 0; k < 2; k++) {
        var ff = clamp(f * 1.3 - k * 0.18, 0, 1);
        if (ff <= 0) continue;
        c.globalAlpha = (1 - ff) * 0.9; c.strokeStyle = k ? col.mid : col.edge; c.lineWidth = (3 + 4 * power) * (1 - ff) + 0.5;
        c.beginPath(); c.arc(h.x, h.y, s * (0.5 + (1.8 + 2.2 * power) * ff), 0, 6.3); c.stroke();
      }
      // 진행 방향 속도선(공을 따라 밀려 나가는 굵은 선들)
      var len = Math.hypot(sp.vx || 0, sp.vy || 0) || 1, ux = (sp.vx || 0) / len, uy = -(sp.vy || 0) / len;
      var nxv = -uy, nyv = ux, lines = 5 + Math.round(power * 7), L0 = s * (2 + power * 4);
      c.lineCap = 'round'; c.strokeStyle = col.edge;
      for (var j = 0; j < lines; j++) {
        var off = (rnd(j + 31) - 0.5) * s * (1.0 + power * 1.2), st0 = s * 0.4 + f * L0 * (0.6 + 0.6 * rnd(j + 7));
        var ln = L0 * (0.35 + 0.5 * rnd(j + 17)) * a;
        c.globalAlpha = a * (0.4 + 0.5 * power); c.lineWidth = 1 + power * 2.5 * rnd(j + 4);
        c.beginPath();
        c.moveTo(h.x + ux * st0 + nxv * off, h.y + uy * st0 + nyv * off);
        c.lineTo(h.x + ux * (st0 + ln) + nxv * off, h.y + uy * (st0 + ln) + nyv * off);
        c.stroke();
      }
      c.restore();
    }
    if ((st.cue && !st.setFx) || (st.dig && st.dig.age > 0) || (st.impact && st.impact.mega) || (st.killBlock && st.killBlock.age > 0)) return; // 상황 배너·SUPER DIG·KILL BLOCK이 떠 있으면 구속 숫자는 숨겨 겹치지 않게
    // 구속 표시(상단 중앙, 흔들림 없이): 크게 튀어나왔다가 자리 잡고, 1초쯤 머문 뒤 사라집니다.
    var fade = sp.age < 1000 ? 1 : Math.max(0, 1 - (sp.age - 1000) / (SPEED_SHOW_MS - 1000));
    if (this.compact()) return this.miniPill((sp.quick ? 'QUICK ' : 'SPIKE ') + sp.kmh + ' km/h', col.mid, fade, sp.age < 160 ? 1 + 0.25 * (1 - sp.age / 160) : 1, 0, power >= 0.75);
    var pop = sp.age < 160 ? 1 + 0.6 * (1 - sp.age / 160) : sp.age < 280 ? 1 - 0.08 * Math.sin(Math.PI * (sp.age - 160) / 120) : 1;
    var cx = this.w / 2, ty = Math.max(98, this.h * 0.3), big = Math.max(13, s * 0.7); // 위쪽 스코어바 아래
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalAlpha = fade;
    // 스코어바처럼: 작은 대문자 라벨 + 큰 숫자(빛) + 작은 단위, 빠르면 POWER SPIKE 알약
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    var lab = Math.max(8, Math.min(11, s * 0.28));
    font(c, lab, 700); spaced(c, lab * 0.2); c.fillStyle = '#7E8BA3';
    c.fillText('SPIKE SPEED', cx, ty);
    spaced(c, 0);
    c.translate(cx, ty + big * 1.05); c.scale(pop, pop);
    var num = String(sp.kmh), unit = ' km/h';
    font(c, big * 1.15, 700); var nw = c.measureText(num).width;
    font(c, big * 0.45, 700); var uw = c.measureText(unit).width;
    var x0 = -(nw + uw) / 2;
    c.textAlign = 'left';
    font(c, big * 1.15, 700);
    c.shadowColor = col.mid; c.shadowBlur = 8 + 16 * power;
    c.fillStyle = power > 0.25 ? col.core : '#E9EEF7'; c.fillText(num, x0, 0);
    c.shadowBlur = 0;
    font(c, big * 0.45, 700); c.fillStyle = power > 0.25 ? col.mid : '#7E8BA3'; c.fillText(unit, x0 + nw, 0);
    // 속도 막대(빠를수록 길게)
    var bw = Math.max(60, big * 4), bx = -bw / 2, byy = big * 0.42;
    c.fillStyle = 'rgba(255,255,255,0.1)'; rrect(c, bx, byy, bw, 3, 1.5); c.fill();
    var bg2 = c.createLinearGradient(bx, 0, bx + bw, 0); bg2.addColorStop(0, col.edge); bg2.addColorStop(1, col.mid);
    c.fillStyle = bg2; rrect(c, bx, byy, Math.max(4, bw * clamp(0.15 + power * 0.85, 0, 1)), 3, 1.5); c.fill();
    if (power >= 0.75 && sp.age < 1400) pill(c, 0, byy + lab * 2.4, 'POWER SPIKE', { fs: lab, color: col.mid, glow: 1 });
    c.restore();
  };

  // 관통 방어막(순수 시각 효과, 판정과 무관). 육각 격자 에너지 방어막이 리시브하는 선수 앞(네트 쪽)에 펼쳐지고,
  // 공이 부딪히면 파문 → 거미줄 균열 → 유리처럼 산산조각(조각이 회전하며 뒤로 날아감) 순서로 깨집니다.
  // 단계가 높을수록 균열이 빨리·많이 생기고 더 크게 부서지며, 4단계(리시브 무시)는 보라색으로 한 번에 뚫려 구멍이 납니다.
  var SHIELD_COL = {
    1: { main: '#5BC8FF', glow: '#D6F1FF', dark: '#1D5E8C' },
    2: { main: '#FFD25A', glow: '#FFF1C2', dark: '#8A6510' },
    3: { main: '#FF6B81', glow: '#FFD1D8', dark: '#8C2436' },
    4: { main: '#C084FC', glow: '#F0DDFF', dark: '#5B2A8C' }
  };
  function hexPath(c, x, y, r) {
    c.moveTo(x + r, y);
    for (var i = 1; i < 6; i++) c.lineTo(x + r * Math.cos(i * Math.PI / 3), y + r * Math.sin(i * Math.PI / 3));
    c.closePath();
  }
  Renderer.prototype.drawShield = function (p, ef) {
    var c = this.ctx, s = this.s, stage = Math.max(1, Math.min(4, ef.stage)), t = ef.age;
    var face = p.team === 0 ? 1 : -1; // 네트 쪽(공이 오는 쪽)
    var col = SHIELD_COL[stage];
    var cx = this.X(p.x + face * 0.5), cy = this.Y(1.15), R = s * 1.4; // 선수 몸 앞면에서 네트 쪽으로 펼쳐짐
    var a0 = face > 0 ? -Math.PI / 2 : Math.PI / 2, a1 = face > 0 ? Math.PI / 2 : Math.PI * 1.5;
    var seedBase = 0; for (var q = 0; q < String(ef.p).length; q++) seedBase += String(ef.p).charCodeAt(q);
    var seed = seedBase + Math.round(ef.t || 0);
    function r1(i) { return rnd(seed * 0.013 + i * 1.7 + stage * 5.3); }
    var ix = cx + face * R * 0.62 * 0.92, iy = cy - R * 0.18; // 공이 부딪히는 지점(방어막 앞면)
    var breakAt = stage >= 4 ? 40 : [0, 330, 250, 170][stage]; // 이 시각(접촉 후 ms)에 산산조각
    var RX = R * 0.62; // 옆에서 본 곡면 방어막(세로로 긴 반타원)
    function domePath() { c.beginPath(); c.moveTo(cx, cy - R); c.ellipse(cx, cy, RX, R, 0, a0, a1, false); c.closePath(); }
    c.save();

    // 금 간 조각들(균열 단계에서 선, 파괴 단계에서 날아가는 조각): 충돌 지점 기준 방사선 × 동심원으로 나눈 칸
    var rays = 8 + stage * 2, rings = [0.15, 0.35, 0.6, 0.9, 1.3, 1.8, 2.4];
    var angs = [];
    for (var k = 0; k < rays; k++) angs.push((k + 0.5 * r1(k)) / rays * Math.PI * 2);

    if (t < breakAt) {
      var appear = clamp((t + SHIELD_LEAD) / 260, 0, 1);
      var hit = t >= 0;
      var flicker = hit ? 0.75 + 0.25 * Math.sin(t * 0.25 * stage) : 1;
      // 방어막 몸체(반투명 + 가장자리 발광)
      c.save();
      domePath(); c.clip();
      var g = c.createRadialGradient(cx, cy, R * 0.2, cx, cy, R);
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(1, col.main);
      c.globalAlpha = 0.38 * appear * flicker; c.fillStyle = g; c.fillRect(cx - R, cy - R, R * 2, R * 2);
      // 육각 격자
      var hr = s * 0.22, hw = hr * Math.sqrt(3);
      c.strokeStyle = col.glow; c.lineWidth = 1;
      for (var gy = -R; gy <= R + hr; gy += hr * 1.5) {
        var row = Math.round((gy + R) / (hr * 1.5));
        for (var gx = -R; gx <= R + hw; gx += hw) {
          var hx = cx + gx + (row % 2 ? hw / 2 : 0), hy = cy + gy;
          var dHit = Math.hypot(hx - ix, hy - iy);
          // 생성: 아래에서 위로 격자가 켜지는 스캔라인 / 충돌 후: 충돌 지점에서 퍼지는 파문이 지나간 칸이 번쩍
          var scan = clamp((appear * 1.3 - (1 - (hy - (cy - R)) / (2 * R)) * 0.9) * 3, 0, 1);
          var wave = hit ? Math.max(0, 1 - Math.abs(dHit - t * s * 0.02) / (s * 0.35)) : 0;
          c.globalAlpha = (0.45 * scan + 0.7 * wave) * flicker; c.lineWidth = 1.2;
          c.beginPath(); hexPath(c, hx, hy, hr * 0.92); c.stroke();
          if (wave > 0.3) { c.globalAlpha = 0.25 * wave; c.fillStyle = col.glow; c.fill(); }
        }
      }
      c.restore();
      // 가장자리 테두리(이중선)
      c.globalAlpha = 0.9 * appear * flicker; c.strokeStyle = col.main; c.lineWidth = 2.5; c.shadowColor = col.main; c.shadowBlur = 14;
      c.beginPath(); c.ellipse(cx, cy, RX, R, 0, a0, a1, false); c.stroke(); c.shadowBlur = 0;
      c.globalAlpha = 0.6 * appear * flicker; c.strokeStyle = col.glow; c.lineWidth = 1.2;
      c.beginPath(); c.ellipse(cx, cy, RX * 0.9, R * 0.95, 0, a0, a1, false); c.stroke();
      if (hit) {
        // 충돌 섬광
        var hf = Math.max(0, 1 - t / 180);
        if (hf > 0) {
          var hg = c.createRadialGradient(ix, iy, 0, ix, iy, s * (0.4 + 0.5 * stage * 0.25) * (1 + t / 120));
          hg.addColorStop(0, '#FFFFFF'); hg.addColorStop(0.4, col.glow); hg.addColorStop(1, 'rgba(255,255,255,0)');
          c.globalAlpha = hf; c.fillStyle = hg;
          c.beginPath(); c.arc(ix, iy, s * 1.2, 0, 6.3); c.fill();
        }
        // 거미줄 균열(방사선 + 동심 연결선), 시간에 따라 바깥으로 자라남
        var grow = smooth(t / breakAt);
        c.save(); domePath(); c.clip();
        c.strokeStyle = '#FFFFFF'; c.lineCap = 'round'; c.lineJoin = 'round';
        c.globalAlpha = 1; c.lineWidth = 1.6 + stage * 0.45;
        for (var k2 = 0; k2 < rays; k2++) {
          var L = R * 2.2 * grow * (0.6 + 0.4 * r1(k2 + 30));
          c.beginPath(); c.moveTo(ix, iy);
          for (var j = 1; j <= 4; j++) {
            var rr = L * j / 4, aj = angs[k2] + (r1(k2 * 5 + j) - 0.5) * 0.25;
            c.lineTo(ix + Math.cos(aj) * rr, iy + Math.sin(aj) * rr);
          }
          c.stroke();
        }
        c.lineWidth = 0.8 + stage * 0.2; c.globalAlpha = 0.8;
        for (var ri = 0; ri < rings.length - 1; ri++) {
          var rad = R * rings[ri];
          if (rad > R * 2.2 * grow) break;
          c.beginPath();
          for (var k3 = 0; k3 <= rays; k3++) {
            var ak = angs[k3 % rays], jr = rad * (0.85 + 0.3 * r1(ri * 31 + k3));
            var px = ix + Math.cos(ak) * jr, py = iy + Math.sin(ak) * jr;
            if (k3) c.lineTo(px, py); else c.moveTo(px, py);
          }
          c.stroke();
        }
        c.restore();
      }
    } else {
      // 파괴: 조각들이 회전하며 뒤쪽(공이 가는 방향)으로 흩어지고, 반짝이 가루와 충격 고리
      var bt = t - breakAt, life = 900, fa = Math.max(0, 1 - bt / life), tt = bt / 1000;
      if (fa > 0) {
        // 충격 고리
        if (bt < 300) {
          c.globalAlpha = (1 - bt / 300) * 0.9; c.strokeStyle = col.glow; c.lineWidth = 3 * (1 - bt / 300) + 1;
          c.beginPath(); c.arc(ix, iy, R * (0.3 + 1.6 * smooth(bt / 300)), 0, 6.3); c.stroke();
          c.globalAlpha = (1 - bt / 300) * 0.6; c.strokeStyle = col.main;
          c.beginPath(); c.arc(ix, iy, R * (0.2 + 1.1 * smooth(bt / 300)), 0, 6.3); c.stroke();
        }
        // 유리 조각(칸마다 하나): 돔 안에 있는 칸만
        var power = 0.7 + stage * 0.35;
        for (var ri2 = 0; ri2 < rings.length - 1; ri2++) {
          for (var k4 = 0; k4 < rays; k4++) {
            var aA = angs[k4], aB = angs[(k4 + 1) % rays] + (k4 + 1 === rays ? Math.PI * 2 : 0);
            var rA = R * rings[ri2], rB = R * rings[ri2 + 1];
            var am = (aA + aB) / 2, rm = (rA + rB) / 2;
            var mx = ix + Math.cos(am) * rm, my = iy + Math.sin(am) * rm;
            if (Math.pow((mx - cx) / RX, 2) + Math.pow((my - cy) / R, 2) > 1.05 || (mx - cx) * face < -RX * 0.1) continue; // 방어막 밖
            // 칸 하나를 대각선으로 갈라 삼각형 조각 두 개로(유리 파편 느낌). 조각마다 속도·회전이 달라요.
            var tris = [[[aA, rA], [aB, rA], [aB, rB]], [[aA, rA], [aB, rB], [aA, rB]]];
            for (var h2 = 0; h2 < 2; h2++) {
              var id = (ri2 * 50 + k4) * 2 + h2, tri = tris[h2], tx3 = 0, ty3 = 0, vxs = [];
              for (var v3 = 0; v3 < 3; v3++) {
                var jx = ix + Math.cos(tri[v3][0]) * tri[v3][1], jy = iy + Math.sin(tri[v3][0]) * tri[v3][1];
                vxs.push([jx, jy]); tx3 += jx / 3; ty3 += jy / 3;
              }
              // 이동: 충돌 지점에서 바깥 + 뒤쪽(-face)으로 튕겨 나가고, 중력으로 떨어짐
              var ddx = tx3 - ix, ddy = ty3 - iy, dl = Math.hypot(ddx, ddy) || 1;
              var dx = ddx / dl - face * 0.9, dy = ddy / dl - 0.5;
              var spd = s * (2 + 4.5 * r1(id + 7)) * power * (1.2 - 0.5 * Math.min(1, dl / (R * 1.5)));
              var ox = dx * spd * tt, oy = dy * spd * tt + 0.5 * 9.8 * s * tt * tt;
              var rot = (r1(id + 11) - 0.5) * 16 * tt;
              c.save();
              c.translate(tx3 + ox, ty3 + oy); c.rotate(rot);
              c.beginPath();
              for (var v4 = 0; v4 < 3; v4++) {
                var qx = (vxs[v4][0] - tx3) * 0.88, qy = (vxs[v4][1] - ty3) * 0.88; // 틈이 보이도록 살짝 작게
                if (v4) c.lineTo(qx, qy); else c.moveTo(qx, qy);
              }
              c.closePath();
              var shine = 0.5 + 0.5 * Math.sin(bt * 0.03 + id * 1.3);
              c.globalAlpha = fa * (0.16 + 0.22 * shine); c.fillStyle = col.main; c.fill();
              c.globalAlpha = fa; c.strokeStyle = col.glow; c.lineWidth = 1.2; c.stroke();
              // 반사광(반짝임)
              c.globalAlpha = fa * shine; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1;
              c.beginPath(); c.moveTo((vxs[0][0] - tx3) * 0.5, (vxs[0][1] - ty3) * 0.5); c.lineTo((vxs[1][0] - tx3) * 0.5, (vxs[1][1] - ty3) * 0.5); c.stroke();
              c.restore();
            }
          }
        }
        // 반짝이 가루
        c.fillStyle = col.glow;
        for (var d = 0; d < 26 + stage * 8; d++) {
          var an = r1(d + 200) * Math.PI * 2, sp2 = s * (3 + 6 * r1(d + 300)) * power;
          var gx2 = ix + (Math.cos(an) - face * 0.6) * sp2 * tt, gy2 = iy + Math.sin(an) * sp2 * tt + 0.5 * 9.8 * s * tt * tt;
          c.globalAlpha = fa * (0.5 + 0.5 * Math.sin(bt * 0.05 + d));
          c.fillRect(gx2, gy2, s * 0.05, s * 0.05);
        }
        // 4단계: 공이 뚫고 지나간 관통선과 구멍 테두리
        if (stage >= 4 && bt < 420) {
          var pf = 1 - bt / 420;
          c.globalAlpha = pf * 0.9; c.strokeStyle = col.main; c.lineWidth = 4 * pf + 1; c.lineCap = 'round';
          c.beginPath(); c.moveTo(ix + face * R * 0.6, iy - R * 0.15); c.lineTo(ix - face * R * 2.4, iy + R * 0.55); c.stroke();
          c.globalAlpha = pf; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.5;
          c.beginPath(); c.moveTo(ix + face * R * 0.6, iy - R * 0.15); c.lineTo(ix - face * R * 2.4, iy + R * 0.55); c.stroke();
        }
      }
    }
    c.restore();
  };

  // 슬라이딩 리시브(역동 버전). 접촉 시각 기준 age(ms):
  //   -SLIDE_PRE ~ -170: 낮게 웅크리며 도약 준비(몸이 진행 방향으로 기울고 잔상)
  //   -170 ~ 0:         공을 향해 몸을 날림(공중 다이브, 몸이 거의 수평, 잔상·속도선)
  //   0 ~ 420:           배로 착지해 바닥을 길게 미끄러짐(먼지 분사·스키드 자국·충격 링)
  //   420 ~ SLIDE_POST:  굴러 일어나며 제자리로
  var SLIDE_DIVE = 170, SLIDE_GLIDE = 420, SLIDE_DIST = 1.1; // 미끄러지는 거리(m, 화면 연출)
  // 자세값: ang(몸통 기울기), lift(공중 높이), off(미끄러진 거리), arm(앞으로 뻗기 0~1), crouch(무릎 굽힘),
  //         heel(누운 채 발뒤꿈치 들기), push(일어날 때 손으로 바닥 짚기), wind(도약 전 팔 뒤로 젖히기)
  function slidePose(age, dir) {
    var ang, lift = 0, off = 0, arm = 0, crouch = 0, heel = 0, push = 0, wind = 0;
    if (age < -SLIDE_DIVE) { // 웅크림: 무릎을 깊게 굽히고 팔을 뒤로 젖혀 반동 준비
      var a = smooth((age + SLIDE_PRE) / (SLIDE_PRE - SLIDE_DIVE));
      ang = dir * 0.5 * a; off = -dir * 0.15 * a; crouch = 0.18 + 0.6 * a; wind = a;
    } else if (age < 0) { // 다이브: 다리로 바닥을 차고 두 팔을 공 쪽으로 쭉
      var d = (age + SLIDE_DIVE) / SLIDE_DIVE;
      ang = dir * (0.5 + 1.05 * smooth(d)); lift = Math.sin(Math.PI * d) * 0.5; off = -dir * 0.15 * (1 - d);
      crouch = 0.78 * (1 - d); arm = smooth(Math.min(1, d * 1.6)); wind = 1 - arm; heel = 0.15 * d;
    } else if (age < SLIDE_GLIDE) { // 배로 미끄러짐: 팔은 앞으로, 감속하면서 무릎을 굽혀 발뒤꿈치가 올라감
      var g = age / SLIDE_GLIDE, e = 1 - (1 - g) * (1 - g);
      ang = dir * 1.55; off = dir * SLIDE_DIST * e; arm = 1; heel = 0.15 + 0.65 * smooth(g);
    } else { // 일어나기: 손으로 바닥을 짚고 → 무릎을 당겨 → 몸을 세움
      var u = (age - SLIDE_GLIDE) / (SLIDE_POST - SLIDE_GLIDE);
      ang = dir * 1.55 * (1 - smooth(u)); off = dir * SLIDE_DIST * (1 - u);
      arm = 1 - smooth(Math.min(1, u * 1.8)); push = Math.sin(Math.PI * clamp(u * 1.3, 0, 1));
      crouch = 0.75 * smooth(Math.min(1, u * 1.5)) * (1 - 0.75 * smooth(clamp((u - 0.6) / 0.4, 0, 1)));
      heel = 0.8 * (1 - smooth(Math.min(1, u * 2))); lift = Math.sin(Math.PI * u) * 0.06;
    }
    return { ang: ang, lift: lift, off: off, arm: arm, crouch: crouch, heel: heel, push: push, wind: wind, dir: dir };
  }
  // 슬라이딩 몸: 서 있는 몸과 같은 얇은 캡슐 몸통 + 관절 팔다리. 기울기(tilt)에 따라 서 있는 자세 ↔ 엎드린 자세를 섞어요.
  Renderer.prototype.slideBody = function (x, pose, team, alpha, p) {
    var c = this.ctx, s = this.s, g = this.ground, dir = pose.dir;
    var LK = limbK(), legLen = s * 0.72 * LK, torsoL = s * 0.92, bodyW = s * 0.5, headR = s * 0.27, reach = s * 0.68 * LK;
    var tilt = Math.min(1, Math.abs(pose.ang) / 1.55);
    var hipX = x, hipY = g - pose.lift * s - lerp(legLen * (0.97 - 0.42 * pose.crouch), s * 0.3, tilt);
    var ux = Math.sin(pose.ang), uy = -Math.cos(pose.ang), nx = uy * dir, ny = -ux * dir; // u = 몸통 방향(머리 쪽), n = 등 쪽
    var shX = hipX + ux * torsoL * 0.84, shY = hipY + uy * torsoL * 0.84;
    var hdX = hipX + ux * (torsoL + headR * 1.15), hdY = hipY + uy * (torsoL + headR * 1.15);
    var dep = p.hp <= 0.05, bodyCol = dep ? '#3A4150' : team.body, rimCol = dep ? '#56607A' : team.rim, self = this;
    function leg(front, far) {
      var sx = hipX + dir * (front ? 0.26 : -0.3) * s, sy = g - pose.lift * s;
      var hl = pose.heel * (front ? 1 : 0.65), lx = hipX - ux * legLen * 0.78 + nx * s * 0.55 * hl, ly = hipY - uy * legLen * 0.78 + ny * s * 0.55 * hl;
      self.limbLeg(hipX, hipY, lerp(sx, lx, tilt), Math.min(g, lerp(sy, ly, tilt)), -nx, -ny, team, bodyCol, rimCol, far, dir, alpha); // 무릎은 배(바닥) 쪽으로
    }
    function arm(far) {
      var o = far ? -0.08 : 0;
      var bx = lerp(shX + dir * 0.4 * s, shX - dir * 0.5 * s, pose.wind), by = shY + 0.5 * s;               // 준비 자세 ↔ 뒤로 젖힘
      var tx = lerp(bx, shX + ux * reach - nx * s * (0.1 + o), pose.arm), ty = lerp(by, shY + uy * reach - ny * s * (0.1 + o), pose.arm); // 공 쪽으로 쭉
      tx = lerp(tx, shX + dir * (0.18 + o) * s, pose.push); ty = lerp(ty, g, pose.push);                    // 바닥 짚기
      self.limbArm(shX, shY, tx, Math.min(g, ty), nx, ny, far, alpha);
    }
    leg(false, true); arm(true); leg(true, false);
    c.save(); c.globalAlpha = alpha;
    c.translate(hipX, hipY); c.rotate(pose.ang);
    c.fillStyle = bodyCol; c.strokeStyle = rimCol; c.lineWidth = 2;
    rrect(c, -bodyW / 2, -torsoL - s * 0.05, bodyW, torsoL + s * 0.18, bodyW / 2); c.fill(); c.stroke();
    if (alpha > 0.9) {
      c.fillStyle = dep ? '#AAB3C5' : team.ink; c.font = '700 ' + Math.max(8, s * 0.3) + 'px "Space Grotesk", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(p.pos, 0, -torsoL * 0.48); c.textBaseline = 'alphabetic';
    }
    c.restore();
    c.save(); c.globalAlpha = alpha;
    c.fillStyle = '#E9EEF7'; c.strokeStyle = 'rgba(8,12,22,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(hdX, hdY, headR, 0, 6.3); c.fill(); c.stroke();
    c.restore();
    arm(false);
  };
  Renderer.prototype.drawSlide = function (p) {
    var c = this.ctx, C = this.col, s = this.s, g = this.ground, team = this.th[p.team];
    var age = p.slide.age, dir = p.slide.dir;
    var pose = slidePose(age, dir), x = this.X(p.x + pose.off);
    var seed = 0; for (var q = 0; q < p.id.length; q++) seed += p.id.charCodeAt(q);

    // 1) 바닥 스키드 자국(착지 지점부터 미끄러진 끝까지, 서서히 사라짐)
    if (age > 0) {
      var x0 = this.X(p.x), fadeS = 1 - clamp((age - SLIDE_GLIDE) / 500, 0, 1);
      var sk = c.createLinearGradient(x0, 0, x, 0);
      sk.addColorStop(0, colorA(team.glow, 0)); sk.addColorStop(1, colorA(team.glow, 0.6 * fadeS));
      c.save(); c.shadowColor = team.glow; c.shadowBlur = 8; c.fillStyle = sk; c.fillRect(Math.min(x0, x), g - 1.5, Math.abs(x - x0), 3); c.restore();
    }
    // 2) 잔상(도약~미끄러짐 동안 몸이 지나온 자리)
    if (age > -SLIDE_DIVE - 60 && age < SLIDE_GLIDE) {
      for (var gI = 3; gI >= 1; gI--) {
        var ga = age - gI * 45, gp = slidePose(ga, dir);
        this.slideBody(this.X(p.x + gp.off), gp, team, 0.14 * (4 - gI) / 3, p);
      }
    }
    // 3) 속도선(다이브·미끄러짐 반대 방향으로)
    if (age > -SLIDE_DIVE && age < SLIDE_GLIDE * 0.8) {
      var sp = age < 0 ? 1 : 1 - age / (SLIDE_GLIDE * 0.8);
      c.strokeStyle = team.glow; c.lineCap = 'round';
      for (var k = 0; k < 6; k++) {
        var yy = g - s * (0.15 + 0.22 * k) - pose.lift * s, len = s * (0.9 + 0.6 * rnd(seed + k)) * sp;
        c.globalAlpha = 0.45 * sp; c.lineWidth = Math.max(1.5, s * 0.06);
        c.beginPath(); c.moveTo(x - dir * s * 0.9, yy); c.lineTo(x - dir * (s * 0.9 + len), yy); c.stroke();
      }
      c.globalAlpha = 1; c.lineCap = 'butt';
    }
    // 4) 먼지 분사: 착지 순간 크게 튀고, 미끄러지는 동안 몸 앞뒤로 계속 피어오름
    if (age > -20) {
      var n = 22;
      for (var i = 0; i < n; i++) {
        var born = (i / n) * SLIDE_GLIDE * 0.9, life = 520;
        var t = age - born; if (t < 0 || t > life) continue;
        var bp = slidePose(born, dir), bx = this.X(p.x + bp.off), f = t / life;
        var vx = -dir * (0.6 + 1.6 * rnd(seed + i * 3.1)) * (i < 5 ? 1.8 : 1), vy = 0.5 + 1.4 * rnd(seed + i * 7.7);
        var px = bx + vx * s * f * 1.4, py = g - (vy * f - 1.6 * f * f) * s * 1.2;
        var r = s * (0.1 + 0.16 * rnd(seed + i)) * (1 + 1.8 * f);
        c.globalAlpha = 0.5 * (1 - f); c.fillStyle = i % 3 ? '#8FA0C2' : colorA(team.glow, 0.9);
        c.beginPath(); c.arc(px, Math.min(g, py), r, 0, 6.3); c.fill();
      }
      c.globalAlpha = 1;
    }
    // 5) 착지 충격 링과 불꽃
    if (age >= 0 && age < 360) {
      var ia = age / 360, cx0 = this.X(p.x);
      c.save(); c.translate(cx0, g); c.scale(1, 0.32);
      c.globalAlpha = 0.8 * (1 - ia); c.strokeStyle = team.glow; c.lineWidth = Math.max(2, s * 0.12) * (1 - ia);
      c.beginPath(); c.arc(0, 0, s * (0.3 + 2.2 * ia), 0, 6.3); c.stroke();
      c.restore();
      for (var j = 0; j < 8; j++) {
        var an = Math.PI * (0.1 + 0.8 * rnd(seed + j * 5.3)), rr = s * (0.4 + 1.4 * ia) * (0.6 + 0.6 * rnd(seed + j));
        c.globalAlpha = 1 - ia; c.strokeStyle = j % 2 ? team.glow : '#fff'; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(cx0 + Math.cos(an) * rr * 0.6, g - Math.sin(an) * rr * 0.6); c.lineTo(cx0 + Math.cos(an) * rr, g - Math.sin(an) * rr); c.stroke();
      }
      c.globalAlpha = 1;
    }
    // 6) 그림자와 몸
    var tilt = Math.min(1, Math.abs(pose.ang) / 1.55);
    c.globalAlpha = 0.5; c.fillStyle = '#000'; c.beginPath();
    c.ellipse(x + dir * tilt * s * 0.75, g + 2, s * (0.5 + 0.8 * tilt) * (1 - pose.lift * 0.3), s * 0.09, 0, 0, 6.3); c.fill(); c.globalAlpha = 1;
    this.slideBody(x, pose, team, 1, p);

    // 7) 체력 막대(몸 높이에 맞춰 낮아짐)
    var standTop = s * 1.6 + s * 0.3 * 2.2 + s * 0.28;
    var bw = s * 1.1, by = g - standTop * (1 - tilt * 0.62) - pose.lift * s;
    this.drawHp(p, x, by, bw);
    // 8) SLIDING! 글자: 다이브와 함께 튀어나와 착지 순간 크게 펑
    if (age > -SLIDE_DIVE - 40 && age < SLIDE_POST) {
      var ta = clamp((age + SLIDE_DIVE + 40) / 100, 0, 1) * (1 - clamp((age - (SLIDE_POST - 220)) / 220, 0, 1));
      var pop = 1 + 0.45 * Math.max(0, 1 - Math.abs(age) / 140);
      c.save(); c.globalAlpha = ta; c.translate(x - dir * s * 0.3, by - s * 1.05); c.scale(pop, pop);
      pill(c, 0, 0, 'SLIDE', { fs: Math.max(10, Math.min(14, s * 0.36)), color: team.glow, solid: Math.abs(age) < 140, ink: team.ink === '#FFFFFF' ? '#0B1220' : team.ink, dot: Math.abs(age) < 140 ? null : team.glow, glow: 1 });
      c.restore();
    }
  };

  // 체력 막대(조금 굵게, 4칸 눈금). 맞으면: 앞 막대가 툭 떨어지고 깎인 만큼 흰→코랄 잔상이 남았다가 천천히 따라 내려와요.
  // 막대가 짧게 흔들리고 하얗게 번쩍이며, 깎인 칸 바로 위에 "−42" 숫자가 튀어나와요.
  Renderer.prototype.drawHp = function (p, x, by, bw) {
    var c = this.ctx, C = this.col, s = this.s, hv = p.hv || { front: p.hp, ghost: p.hp, hit: 0, loss: 0, dt: Infinity };
    var mx = p.hpMax || 1, ff = clamp(hv.front / mx, 0, 1), fg = clamp(hv.ghost / mx, 0, 1);
    var hh = Math.max(4, Math.round(s * 0.13)), shake = hv.hit > 0 ? Math.sin(hv.dt * 0.12) * hv.hit * s * 0.09 : 0;
    var bx = x - bw / 2 + shake, hc = ff > 0.5 ? C.win : ff > 0.2 ? C.mid : C.loss;
    c.save();
    // 바탕(어두운 홈 + 얇은 테)
    c.fillStyle = 'rgba(5,8,16,0.75)'; rrect(c, bx - 1, by - 1, bw + 2, hh + 2, (hh + 2) / 2); c.fill();
    c.fillStyle = 'rgba(255,255,255,0.08)'; rrect(c, bx, by, bw, hh, hh / 2); c.fill();
    c.beginPath(); rrect(c, bx, by, bw, hh, hh / 2); c.clip();
    // 잔상(깎인 부분): 처음엔 흰색, 곧 코랄로
    if (fg > ff + 0.001) {
      var white = hv.dt < 120 ? 1 - hv.dt / 120 : 0;
      c.fillStyle = white > 0 ? '#FFFFFF' : '#FF6B81'; c.globalAlpha = white > 0 ? 1 : 0.85;
      c.fillRect(bx + bw * ff, by, bw * (fg - ff), hh); c.globalAlpha = 1;
    }
    // 현재 체력
    c.shadowColor = hc; c.shadowBlur = 6; c.fillStyle = hc; c.fillRect(bx, by, bw * ff, hh); c.shadowBlur = 0;
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(bx, by, bw * ff, Math.max(1, hh * 0.35)); // 윗면 광택
    // 4칸 눈금
    c.fillStyle = 'rgba(5,8,16,0.8)';
    for (var k = 1; k < 4; k++) c.fillRect(bx + bw * k / 4 - 0.5, by, 1, hh);
    // 맞은 순간 막대 전체가 하얗게 번쩍
    if (hv.hit > 0.4) { c.globalAlpha = (hv.hit - 0.4) / 0.6 * 0.7; c.fillStyle = '#FFFFFF'; c.fillRect(bx, by, bw, hh); c.globalAlpha = 1; }
    c.restore();
    // 데미지 숫자
    // 데미지 숫자는 막대 바로 옆(코트 바깥쪽)에 붙여서 리시브 배지와 겹치지 않게
    var side = p.team === 0 ? -1 : 1;
    if (hv.loss > 0.5 && hv.dt < DMG_SHOW_MS) this.drawDmg(side > 0 ? bx + bw + s * 0.12 : bx - s * 0.12, by + hh, hv, mx, side);
  };

  // 데미지 숫자: 깎인 칸 위에서 크게 튀어나와(흰색→코랄) 살짝 떠오른 뒤 사라짐.
  Renderer.prototype.drawDmg = function (x, by, hv, mx, side) {
    var c = this.ctx, s = this.s, age = hv.dt, big = hv.loss >= mx * 0.3;
    var pop = age < 80 ? 0.4 + 1.0 * (age / 80) : age < 200 ? 1.4 - 0.4 * smooth((age - 80) / 120) : 1;
    var a = age < DMG_SHOW_MS - 250 ? 1 : Math.max(0, (DMG_SHOW_MS - age) / 250);
    var fs = Math.max(12, s * (big ? 0.62 : 0.5)), rise = Math.min(age, 500) / 500 * s * 0.25;
    c.save(); c.globalAlpha = a;
    c.translate(x, by - rise); c.scale(pop, pop);
    font(c, fs, 700); c.textAlign = side > 0 ? 'left' : 'right'; c.textBaseline = 'alphabetic';
    var txt = '−' + Math.round(hv.loss);
    c.lineJoin = 'round'; c.lineWidth = Math.max(3, fs * 0.22); c.strokeStyle = 'rgba(5,8,16,0.9)'; c.strokeText(txt, 0, 0);
    c.shadowColor = '#FF6B81'; c.shadowBlur = big ? 16 : 10;
    c.fillStyle = age < 90 ? '#FFFFFF' : big ? '#FF5D72' : '#FF8A9B'; c.fillText(txt, 0, 0);
    c.shadowBlur = 0;
    c.restore();
  };
  // ---- 선수 몸(미니멀 벡터 + 관절): 캡슐 몸통, 둥근 머리, 두 마디 팔다리(IK로 손발 위치만 정하면 팔꿈치·무릎이 따라 굽어요) ----
  // 2관절 IK: A에서 B로, 길이 L1·L2, pref 방향(벡터) 쪽으로 관절이 굽음
  function ik2(ax, ay, bx, by, L1, L2, px, py) {
    var dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 0.001, dm = Math.min(d, (L1 + L2) * 0.999);
    var ux = dx / d, uy = dy / d, a = (L1 * L1 - L2 * L2 + dm * dm) / (2 * dm), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    var j1x = ax + ux * a - uy * h, j1y = ay + uy * a + ux * h, j2x = ax + ux * a + uy * h, j2y = ay + uy * a - ux * h;
    var mx = ax + ux * a, my = ay + uy * a;
    var pick = ((j1x - mx) * px + (j1y - my) * py) >= ((j2x - mx) * px + (j2y - my) * py);
    return { jx: pick ? j1x : j2x, jy: pick ? j1y : j2y, ex: ax + ux * dm, ey: ay + uy * dm };
  }
  function lerp(a, b, k) { return a + (b - a) * k; }
  function mixPose(a, b, k) { var o = {}; for (var key in a) o[key] = typeof a[key] === 'number' ? lerp(a[key], b[key] != null ? b[key] : a[key], k) : a[key]; return o; }
  function limbK() { return FX_V3 ? 1.17 : 1; } // 새 연출(?fx=new): 팔다리를 17% 길게

  // 자세 계산(단위: s, 몸 기준 f=네트 쪽 +). 반환값: lean(몸통 기울기), crouch(0~1), 손발 목표 위치(엉덩이·어깨 기준 상대 좌표)
  //  hFx/hFy = 앞 손, hBx/hBy = 뒤 손(어깨 기준), fFx/fFy = 앞 발, fBx/fBy = 뒤 발(엉덩이 기준, 아래가 +)
  // 새 스파이크 모션(?fx=new): 깊게 웅크려 두 팔을 뒤로 → 팔을 힘차게 올리며 도약 → 활처럼 몸을 젖히고 때리는 팔을 머리 뒤로 크게 →
  //   채찍처럼 휘둘러 몸을 접으며 내려침(다리도 앞으로 차올림) → 착지하며 깊게 흡수. [접촉 기준 ms, 자세]
  //   hip: 골반을 앞(+)으로 밀어 몸을 활처럼, stretch: 몸통 늘림(+)·눌림(-). 다리는 공중에서 뒤로 접었다가(활) 앞으로 차올려요(접기).
  var SPIKE_KEYS = [
    [-620, { lean: 0.3, crouch: 0.3, hFx: 0.2, hFy: 0.7, hBx: 0.1, hBy: 0.7, fFx: 0.4, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0, stretch: 0, hip: 0 }],
    [-470, { lean: 0.68, crouch: 0.97, hFx: -0.98, hFy: 0.3, hBx: -0.82, hBy: 0.48, fFx: 0.52, fFy: 0, fBx: -0.42, fBy: 0, legLift: 0, stretch: -0.1, hip: -0.1 }],
    [-330, { lean: -0.02, crouch: 0, hFx: 0.38, hFy: -1.2, hBx: 0.55, hBy: -1.15, fFx: 0.05, fFy: -0.05, fBx: -0.15, fBy: 0.08, legLift: 0.1, stretch: 0.15, hip: 0 }],
    [-170, { lean: -0.58, crouch: 0, hFx: -0.7, hFy: -1.0, hBx: 0.68, hBy: -1.02, fFx: -0.32, fFy: -0.48, fBx: -0.62, fBy: -0.36, legLift: 0.15, stretch: 0.08, hip: 0.25 }],
    [-35, { lean: -0.82, crouch: 0, hFx: -1.05, hFy: -0.35, hBx: 0.82, hBy: -0.88, fFx: -0.42, fFy: -0.58, fBx: -0.72, fBy: -0.46, legLift: 0.15, stretch: 0.1, hip: 0.33 }],
    [70, { lean: 0.88, crouch: 0, hFx: 0.95, hFy: 0.25, hBx: -0.38, hBy: 0.58, fFx: 0.52, fFy: -0.52, fBx: 0.32, fBy: -0.36, legLift: 0.12, stretch: -0.05, hip: -0.16 }],
    [200, { lean: 0.5, crouch: 0, hFx: 0.6, hFy: 0.6, hBx: 0.1, hBy: 0.62, fFx: 0.36, fFy: -0.2, fBx: 0.05, fBy: -0.1, legLift: 0.3, stretch: 0, hip: -0.05 }],
    [300, { lean: 0.46, crouch: 0.88, hFx: 0.52, hFy: 0.6, hBx: 0.5, hBy: 0.72, fFx: 0.46, fFy: 0, fBx: -0.4, fBy: 0, legLift: 0, stretch: -0.12, hip: 0 }]
  ];
  function keyPose(K, d) {
    var n = K.length;
    if (d < K[0][0]) return { k: 0, Q: null };
    if (d >= K[n - 1][0]) return { k: 1 - smooth((d - K[n - 1][0]) / 350), Q: K[n - 1][1] };
    for (var i = 0; i < n - 1; i++) if (d < K[i + 1][0]) break;
    var u = (d - K[i][0]) / (K[i + 1][0] - K[i][0]);
    u = K[i][0] === -35 ? 1 - Math.pow(1 - u, 3) : smooth(u); // 내려치는 구간은 처음에 확 빠르게(채찍)
    return { k: smooth((d - K[0][0]) / 60), Q: mixPose(K[i][1], K[i + 1][1], u) };
  }
  function spikePoseV3(d) { return keyPose(SPIKE_KEYS, d); }
  // 스파이크 서브 전용 모션: 공을 두 손으로 모아 쥠 → 한 손으로 높이 띄우며 몸을 쭉 → 빠른 3보 도움닫기 →
  //   깊게 웅크리며 두 팔을 끝까지 뒤로 → 두 팔을 하늘로 내지르며 폭발적 도약 → 공중에서 활처럼 크게 젖혀
  //   왼팔은 공을 겨누고 때리는 팔은 머리 뒤로 → 채찍처럼 내려치며 몸을 접고 두 다리를 앞으로 → 코트 안쪽으로 착지.
  //   hF = 때리는 팔, hB = 토스·조준 팔
  var SERVE_SPIKE_KEYS = [
    [-700, { lean: 0.1, crouch: 0.25, hFx: 0.45, hFy: 0.1, hBx: 0.5, hBy: 0.05, fFx: 0.3, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0, stretch: 0, hip: 0 }],
    [-600, { lean: -0.08, crouch: 0.05, hFx: -0.35, hFy: 0.55, hBx: 0.3, hBy: -1.28, fFx: 0.25, fFy: 0, fBx: -0.25, fBy: -0.08, legLift: 0, stretch: 0.14, hip: 0.05 }],
    [-500, { lean: 0.38, crouch: 0.35, hFx: -0.45, hFy: 0.6, hBx: 0.25, hBy: 0.55, fFx: 0.5, fFy: -0.1, fBx: -0.4, fBy: 0, legLift: 0, stretch: 0, hip: 0 }],
    [-405, { lean: 0.74, crouch: 1.0, hFx: -1.08, hFy: 0.22, hBx: -0.95, hBy: 0.38, fFx: 0.58, fFy: 0, fBx: -0.48, fBy: 0, legLift: 0, stretch: -0.14, hip: -0.12 }],
    [-290, { lean: -0.06, crouch: 0, hFx: 0.4, hFy: -1.28, hBx: 0.62, hBy: -1.22, fFx: 0.05, fFy: -0.02, fBx: -0.14, fBy: 0.1, legLift: 0.08, stretch: 0.2, hip: 0 }],
    [-160, { lean: -0.68, crouch: 0, hFx: -0.78, hFy: -1.05, hBx: 0.78, hBy: -1.12, fFx: -0.36, fFy: -0.5, fBx: -0.66, fBy: -0.4, legLift: 0.15, stretch: 0.1, hip: 0.3 }],
    [-35, { lean: -0.92, crouch: 0, hFx: -1.12, hFy: -0.4, hBx: 0.88, hBy: -0.86, fFx: -0.46, fFy: -0.62, fBx: -0.78, fBy: -0.5, legLift: 0.15, stretch: 0.13, hip: 0.38 }],
    [70, { lean: 0.98, crouch: 0, hFx: 1.0, hFy: 0.32, hBx: -0.42, hBy: 0.6, fFx: 0.58, fFy: -0.56, fBx: 0.36, fBy: -0.42, legLift: 0.12, stretch: -0.06, hip: -0.18 }],
    [200, { lean: 0.55, crouch: 0, hFx: 0.65, hFy: 0.62, hBx: 0.1, hBy: 0.62, fFx: 0.4, fFy: -0.18, fBx: 0.05, fBy: -0.06, legLift: 0.3, stretch: 0, hip: -0.05 }],
    [280, { lean: 0.5, crouch: 0.92, hFx: 0.55, hFy: 0.6, hBx: 0.5, hBy: 0.72, fFx: 0.5, fFy: 0, fBx: -0.42, fBy: 0, legLift: 0, stretch: -0.14, hip: 0 }],
    [430, { lean: 0.18, crouch: 0.3, hFx: 0.45, hFy: 0.5, hBx: 0.32, hBy: 0.55, fFx: 0.25, fFy: 0, fBx: -0.22, fBy: 0, legLift: 0, stretch: 0, hip: 0 }]
  ];

  Renderer.prototype.poseFor = function (p, st) {
    var t = st.t, act = p.act, f = p.team === 0 ? 1 : -1;
    var breathe = Math.sin(t / 420 + (p.id.charCodeAt(1) || 0)) * 0.03;
    // 기본: 준비 자세(무릎 살짝, 두 손 앞으로)
    var P = { lean: 0.08, crouch: 0.18 + breathe, hFx: 0.42, hFy: 0.5, hBx: 0.3, hBy: 0.55, fFx: 0.22, fFy: 0, fBx: -0.2, fBy: 0, legLift: 0, stretch: 0, hip: 0 };
    // 달리기: 속도가 있으면 보폭·팔 흔들기·앞으로 기울기(뒤로 움직이면 뒷걸음)
    var v = p.vx * f, sp = Math.min(1, Math.abs(p.vx) / 4);
    if (sp > 0.08 && p.jump < 0.15) {
      var ph = (this.X(p.x) / this.s) * 1.9, sw = Math.sin(ph), dirM = v >= 0 ? 1 : -1;
      // 앞으로 달릴 땐 앞으로 기울고, 뒷걸음(백페달)은 몸을 세운 채 보폭을 줄여요
      var bk = dirM < 0 ? 0.6 : 1;
      var R = { lean: dirM > 0 ? 0.3 : 0.12, crouch: dirM > 0 ? 0.22 : 0.32, hFx: 0.15 - 0.45 * sw * dirM, hFy: 0.75, hBx: 0.15 + 0.45 * sw * dirM, hBy: 0.75,
        fFx: 0.38 * bk * sw * dirM, fFy: -Math.max(0, Math.cos(ph)) * 0.28 * bk, fBx: -0.38 * bk * sw * dirM, fBy: -Math.max(0, -Math.cos(ph)) * 0.28 * bk, legLift: 0 };
      P = mixPose(P, R, sp);
    }
    if (p.hp <= 0.05) P = mixPose(P, { lean: 0.42, crouch: 0.42, hFx: 0.38, hFy: 0.95, hBx: 0.3, hBy: 1.0, fFx: 0.2, fFy: 0, fBx: -0.22, fBy: 0, legLift: 0 }, 1); // 지쳐서 무릎 짚음
    if (!act) return P;
    var d = act.d, A = act.action, Q = null, k = 0;
    if (A === 'spike' && act.quick && d < -30) d = -30 + (d + 30) * 0.6; // 속공은 도약이 더 이르게(동작 단계를 앞당김)
    if (A === 'receive') { // 낮게 앉아 두 팔을 모아 앞으로(언더핸드 플랫폼), 닿는 순간 살짝 들어 올림
      k = d < 0 ? smooth((d + 450) / 380) : 1 - smooth((d - 150) / 350);
      var push = d > 0 && d < 200 ? Math.sin(Math.PI * d / 200) * 0.25 : 0;
      Q = { lean: 0.32, crouch: 0.62 - push * 0.6, hFx: 0.78, hFy: 0.62 - push, hBx: 0.74, hBy: 0.66 - push, fFx: 0.42, fFy: 0, fBx: -0.42, fBy: 0, legLift: 0 };
    } else if (A === 'set' || A === 'free') { // 두 손을 이마 위로, 닿는 순간 위로 쭉
      k = d < 0 ? smooth((d + 380) / 300) : 1 - smooth((d - 120) / 300);
      var ext = d > -40 && d < 180 ? Math.sin(Math.PI * (d + 40) / 220) : 0;
      Q = { lean: -0.06, crouch: 0.3 - 0.2 * ext, hFx: 0.28, hFy: -0.55 - 0.45 * ext, hBx: 0.12, hBy: -0.5 - 0.45 * ext, fFx: 0.2, fFy: 0, fBx: -0.22, fBy: 0, legLift: 0 };
    } else if (A === 'block') { // 블로킹: 두 팔을 머리 위로 곧게 뻗어 네트 위를 막음(v8)
      k = d < 0 ? smooth((d + 380) / 260) : 1 - smooth((d - 120) / 320);
      Q = { lean: 0.05, crouch: d < -250 ? 0.45 : 0, hFx: 0.3, hFy: -1.15, hBx: 0.18, hBy: -1.1, fFx: 0.12, fFy: 0, fBx: -0.12, fBy: 0, legLift: 0.3 };
    } else if (A === 'dump') { // 한 손으로 살짝 밀어 넘김
      k = d < 0 ? smooth((d + 350) / 280) : 1 - smooth((d - 120) / 300);
      Q = { lean: 0.1, crouch: 0.15, hFx: 0.55 + (d > 0 ? 0.2 : 0), hFy: -1.0, hBx: 0.0, hBy: 0.6, fFx: 0.2, fFy: 0, fBx: -0.15, fBy: 0.15, legLift: 0.5 };
    } else if (FX_V3 && A === 'spike') { var SPV = spikePoseV3(d); k = SPV.k; Q = SPV.Q;
    } else if (FX_V3 && A === 'serve' && act.serveType === 'spike') { var SSV = keyPose(SERVE_SPIKE_KEYS, d); k = SSV.k; Q = SSV.Q;
    } else if (A === 'spike' || (A === 'serve' && act.serveType !== 'standing' && act.serveType !== 'float')) {
      // 도움닫기 웅크림(팔 뒤로) → 도약(두 팔 위로) → 공중에서 때리는 팔을 뒤로 젖힘 → 휘둘러 내려침 → 착지
      if (d < -380) { k = smooth((d + 600) / 220); Q = { lean: 0.35, crouch: 0.6, hFx: -0.55, hFy: 0.55, hBx: -0.65, hBy: 0.5, fFx: 0.35, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0 }; }
      else if (d < -200) { k = 1; var u1 = smooth((d + 380) / 180); Q = { lean: lerp(0.35, -0.1, u1), crouch: lerp(0.6, 0, u1), hFx: lerp(-0.55, 0.45, u1), hFy: lerp(0.55, -0.9, u1), hBx: lerp(-0.65, -0.15, u1), hBy: lerp(0.5, -0.7, u1), fFx: 0.15, fFy: -0.3 * u1, fBx: -0.25, fBy: -0.45 * u1, legLift: u1 }; }
      else if (d < -30) { k = 1; var u2 = smooth((d + 200) / 170); Q = { lean: -0.22, crouch: 0, hFx: lerp(0.45, 0.6, u2), hFy: lerp(-0.9, -0.75, u2), hBx: lerp(-0.15, -0.7, u2), hBy: lerp(-0.7, -0.85, u2), fFx: 0.1, fFy: -0.35, fBx: -0.3, fBy: -0.55, legLift: 1 }; }
      else if (d < 160) { k = 1; var u3 = smooth((d + 30) / 190); Q = { lean: lerp(-0.22, 0.38, u3), crouch: 0, hFx: lerp(0.6, 0.35, u3), hFy: lerp(-0.75, 0.2, u3), hBx: lerp(-0.7, 0.85, u3), hBy: lerp(-0.85, 0.35, u3), fFx: 0.2, fFy: -0.3, fBx: -0.2, fBy: -0.4, legLift: 1 - u3 * 0.5 }; }
      else { k = 1 - smooth((d - 160) / 400); Q = { lean: 0.3, crouch: 0.45, hFx: 0.35, hFy: 0.6, hBx: 0.5, hBy: 0.65, fFx: 0.3, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0 }; }
      // 서브는 때리는 손이 '뒤 손'이 아니라 같은 손 — 위 자세 그대로 써도 자연스러워요
    } else if (A === 'serve') { // 플로터·스탠딩: 공 띄우고 제자리에서 팔 스윙
      if (d < -150) { k = smooth((d + 600) / 250); Q = { lean: 0.05, crouch: 0.2, hFx: 0.35, hFy: -0.9, hBx: -0.45, hBy: -0.5, fFx: 0.3, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0 }; }
      else if (act.serveType === 'float') {
        // 플로터: 팔을 쭉 편 채 앞으로 '찌르듯' 치고 그 자세에서 딱 멈춤(팔로스루 없음 → 공이 회전 없이 흔들림)
        if (d < 60) { k = 1; var u5 = smooth((d + 150) / 210); Q = { lean: lerp(0.0, 0.22, u5), crouch: 0.15, hFx: lerp(0.35, 0.3, u5), hFy: lerp(-0.9, -0.3, u5), hBx: lerp(-0.45, 0.75, u5), hBy: lerp(-0.5, -0.62, u5), fFx: 0.42, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0 }; }
        else { k = 1 - smooth((d - 350) / 300); Q = { lean: 0.22, crouch: 0.15, hFx: 0.3, hFy: -0.3, hBx: 0.75, hBy: -0.62, fFx: 0.42, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0 }; }
      } else {
        // 스탠딩: 발을 붙인 채 크게 휘둘러 끝까지 내려치는 팔로스루
        if (d < 150) { k = 1; var u4 = smooth((d + 150) / 300); Q = { lean: lerp(0.05, 0.3, u4), crouch: 0.2, hFx: lerp(0.35, 0.3, u4), hFy: lerp(-0.9, 0.4, u4), hBx: lerp(-0.45, 0.6, u4), hBy: lerp(-0.5, 0.7, u4), fFx: 0.25, fFy: 0, fBx: -0.15, fBy: 0, legLift: 0 }; }
        else { k = 1 - smooth((d - 150) / 400); Q = { lean: 0.3, crouch: 0.25, hFx: 0.35, hFy: 0.5, hBx: 0.6, hBy: 0.7, fFx: 0.25, fFy: 0, fBx: -0.15, fBy: 0, legLift: 0 }; }
      }
    }
    if (Q && k > 0) P = mixPose(P, Q, clamp(k, 0, 1));
    // 맞은 순간 몸이 뒤로 젖혀짐
    if (p.hv && p.hv.hit > 0) P.lean -= 0.35 * p.hv.hit;
    return P;
  };

  Renderer.prototype.drawPlayer = function (p, st) {
    if (p.slide) return this.drawSlide(p);
    var c = this.ctx, s = this.s, x = this.X(p.x), team = this.th[p.team], f = p.team === 0 ? 1 : -1;
    var depleted = p.hp <= 0.05, P = this.poseFor(p, st);
    var lift = p.jump * s, footY = this.ground - lift;
    var LK = limbK(), thigh = s * 0.36 * LK, shin = s * 0.36 * LK, legLen = thigh + shin, upper = s * 0.36 * LK, fore = s * 0.34 * LK;
    var torsoL = s * 0.92 * (1 + (P.stretch || 0)), bodyW = s * 0.5 * (1 - 0.5 * (P.stretch || 0)), headR = s * 0.27; // 몸통을 더 얇게(v9). stretch: 도약 때 늘고 착지 때 눌림
    // 엉덩이: 웅크릴수록 낮아짐. 공중에선 다리를 접어 올림(legLift)
    var hipY = footY - legLen * (0.97 - 0.42 * P.crouch) - P.legLift * s * 0.05, hipX = x - f * P.lean * s * 0.1 + f * (P.hip || 0) * s; // hip: 활처럼 젖힐 때 골반이 앞으로
    var sinL = Math.sin(P.lean * f), cosL = Math.cos(P.lean);
    var shX = hipX + sinL * torsoL, shY = hipY - cosL * torsoL; // 어깨(몸통 위 끝)
    var armX = hipX + sinL * torsoL * 0.84, armY = hipY - cosL * torsoL * 0.84;
    var headX = shX + sinL * (headR * 1.15), headY = shY - cosL * (headR * 1.15);
    // 그림자와 바닥 반사
    c.globalAlpha = 0.5; c.fillStyle = '#000'; c.beginPath(); c.ellipse(x, this.ground + 2, bodyW * 0.7 * (1 - p.jump * 0.25), s * 0.09, 0, 0, 6.3); c.fill();
    if (!depleted) {
      var rg = c.createLinearGradient(0, this.ground, 0, this.ground + s * 0.9);
      rg.addColorStop(0, team.glow); rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = 0.16 * (1 - Math.min(1, p.jump)); c.fillStyle = rg; c.fillRect(x - bodyW / 2, this.ground + 1, bodyW, s * 0.9);
    }
    c.globalAlpha = 1;
    var bodyCol = depleted ? '#3A4150' : team.body, rimCol = depleted ? '#56607A' : team.rim, skin = '#E9EEF7';
    var self = this;
    function leg(fx, fy, far) { // 발 목표: 엉덩이 아래 기준. 공중이면 접어 올림
      var tx = hipX + f * fx * s, ty = Math.min(footY + fy * s, hipY + legLen * 0.99);
      if (P.legLift > 0) ty = lerp(ty, hipY + legLen * 0.55, P.legLift * 0.8);
      self.limbLeg(hipX, hipY, tx, ty, f, 0, team, bodyCol, rimCol, far, f, 1); // 무릎은 앞으로
    }
    function arm(hx, hy, far) { // 손 목표: 어깨 기준. 팔꿈치는 아래·뒤로
      self.limbArm(armX, armY, armX + f * hx * s, armY + hy * s, -f * 0.6, 0.8, far, 1);
    }
    // 뒤쪽 팔다리 → 몸통 → 머리 → 앞쪽 팔다리
    leg(P.fBx, P.fBy, true);
    arm(P.hBx, P.hBy, true);
    leg(P.fFx, P.fFy, false);
    var hot = p.jump > 0.3 || (p.flash && (p.flash.action === 'spike' || p.flash.action === 'serve') && p.flash.age < 300);
    c.save();
    c.translate(hipX, hipY); c.rotate(P.lean * f);
    if (hot && !depleted) { c.shadowColor = team.glow; c.shadowBlur = 16; }
    c.fillStyle = bodyCol; c.strokeStyle = rimCol; c.lineWidth = hot ? 2.5 : 2;
    rrect(c, -bodyW / 2, -torsoL - s * 0.05, bodyW, torsoL + s * 0.18, bodyW / 2); c.fill(); c.stroke();
    var hv = p.hv;
    if (hv && hv.hit > 0 && !depleted) { c.shadowBlur = 0; c.globalAlpha = hv.dt < 60 ? 0.85 : 0.55 * hv.hit; c.fillStyle = hv.dt < 60 ? '#FFFFFF' : '#FF6B81'; c.fill(); c.globalAlpha = 1; }
    c.shadowBlur = 0;
    c.fillStyle = depleted ? '#AAB3C5' : team.ink; c.font = '700 ' + Math.max(8, s * 0.3) + 'px "Space Grotesk", system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(p.pos, 0, -torsoL * 0.48); c.textBaseline = 'alphabetic';
    c.restore();
    c.fillStyle = skin; c.strokeStyle = 'rgba(8,12,22,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(headX, headY, headR, 0, 6.3); c.fill(); c.stroke();
    arm(P.hFx, P.hFy, false);
    if (FX_V3 && p.act && (p.act.action === 'spike' || (p.act.action === 'serve' && p.act.serveType === 'spike'))) this.drawSpikeSwing(p, armX, armY, f, team);    // 체력 막대: 머리 위(서 있을 때 높이 기준으로 흔들림 적게)
    var bw = s * 1.1, by = Math.min(headY, footY - s * 2.0) - headR - s * 0.37;
    if (!this._ghosting) this.drawHp(p, x, by, bw);
  };
  // 스파이크 팔 휘두름 잔상(초승달 모양 빛) + 도약·착지 먼지(?fx=new)
  Renderer.prototype.drawSpikeSwing = function (p, ax, ay, f, team) {
    var c = this.ctx, s = this.s, d = p.act.d;
    if (p.act.quick && d < -30) d = -30 + (d + 30) * 0.6;
    if (d > -35 && d < 160) {
      var a0 = Math.atan2(-0.35, -1.05 * f), a1 = Math.atan2(0.25, 0.95 * f);
      if (f > 0) { if (a1 < a0) a1 += 6.283; } else { if (a1 > a0) a1 -= 6.283; }
      var u = 1 - Math.pow(1 - clamp((d + 35) / 105, 0, 1), 3), cur = a0 + (a1 - a0) * u;
      var sv = p.act.action === 'serve', fade = d < 70 ? 1 : 1 - (d - 70) / 90, R = s * (sv ? 0.9 : 0.78) * limbK(), steps = 16, col = sv ? SS_COL.mid : p.flash && p.flash.strong ? '#FF6B81' : team.glow;
      c.save(); c.lineCap = 'round'; c.shadowColor = col; c.shadowBlur = 14;
      for (var i = 0; i < steps; i++) {
        var q0 = i / steps, q1 = (i + 1) / steps, ang0 = a0 + (cur - a0) * q0, ang1 = a0 + (cur - a0) * q1;
        c.globalAlpha = fade * q1 * 0.85; c.strokeStyle = q1 > 0.75 ? '#FFFFFF' : col; c.lineWidth = s * (0.05 + 0.2 * q1);
        c.beginPath(); c.arc(ax, ay, R, ang0, ang1, f < 0); c.stroke();
      }
      c.restore();
    }
    // 도약(바닥을 박차는 순간)·착지 먼지
    var puffs = p.act.action === 'serve' ? [[-400, 1.4], [250, -1]] : [[-360, 1], [290, -1]];
    for (var j = 0; j < 2; j++) {
      var age = d - puffs[j][0]; if (age < 0 || age > 420) continue;
      var k = age / 420, x = this.X(p.x), g = this.ground;
      c.save();
      for (var m = 0; m < 7; m++) {
        var side = m % 2 ? 1 : -1, dist = s * (0.2 + 1.1 * k * (0.5 + rnd(m + j * 9)));
        c.globalAlpha = 0.45 * (1 - k); c.fillStyle = m % 3 ? '#8FA0C2' : team.glow;
        c.beginPath(); c.arc(x + side * dist, g - s * 0.12 - s * 0.3 * k * rnd(m + 4), s * (0.1 + 0.18 * k) * (0.6 + rnd(m + 2)), 0, 6.3); c.fill();
      }
      c.globalAlpha = 0.6 * (1 - k); c.strokeStyle = team.glow; c.lineWidth = 1.5;
      c.beginPath(); c.ellipse(x, g + 1, s * (0.3 + 1.3 * k), s * (0.06 + 0.12 * k), 0, 0, 6.3); c.stroke();
      c.restore();
    }
  };
  // 킬 블록(?fx=new): 막는 순간 화면이 멈칫(히트스탑) + 임팩트 프레임 + 네트 위로 솟는 빛의 벽(금 가며 흔들림)
  //   + 공격 쪽으로 터지는 반달 충격파와 빛줄기 + 내리꽂히는 공에 팀 색 꼬리
  Renderer.prototype.drawKillBlock = function (kb, st) {
    var c = this.ctx, s = this.s, age = kb.age, col = this.kbCol(kb.team), court = this.replay.court;
    var face = kb.team === 0 ? 1 : -1, nx = this.X(court.netX), b0 = this.replay.ballAt(kb.t0);
    var cx = b0.vis ? this.X(b0.x) : nx, cy = b0.vis ? this.Y(b0.y) - s * 0.2 : this.Y(court.netHeight + 0.6);
    c.save();
    if (age < 0) { // 막기 직전: 손끝으로 빛이 모임
      var k0 = (age + 60) / 60; c.globalCompositeOperation = 'lighter';
      var g0 = c.createRadialGradient(cx, cy, 0, cx, cy, s * 1.2 * k0); g0.addColorStop(0, colorA('#FFFFFF', 0.8 * k0)); g0.addColorStop(1, colorA(col, 0));
      c.fillStyle = g0; c.fillRect(cx - s * 1.3, cy - s * 1.3, s * 2.6, s * 2.6); c.restore(); return;
    }
    // 1) 임팩트 프레임: 아주 짧게 화면 전체가 어두워지고 흰 섬광(만화 같은 '쾅' 한 컷)
    if (age < 90) {
      c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      c.globalAlpha = 0.5 * (1 - age / 90); c.fillStyle = '#02040A'; c.fillRect(0, 0, this.w, this.h);
      c.restore();
    }
    c.globalCompositeOperation = 'lighter';
    if (age < 260) {
      var fl = 1 - age / 260, R0 = s * (1.2 + 2.2 * smooth(age / 120));
      var gl = c.createRadialGradient(cx, cy, 0, cx, cy, R0); gl.addColorStop(0, colorA('#FFFFFF', fl)); gl.addColorStop(0.35, colorA(col, 0.8 * fl)); gl.addColorStop(1, colorA(col, 0));
      c.fillStyle = gl; c.fillRect(cx - R0, cy - R0, R0 * 2, R0 * 2);
      // 가로로 긴 섬광 줄
      var lg = c.createLinearGradient(cx - s * 5, 0, cx + s * 5, 0); lg.addColorStop(0, colorA(col, 0)); lg.addColorStop(0.5, colorA('#FFFFFF', 0.9 * fl)); lg.addColorStop(1, colorA(col, 0));
      c.fillStyle = lg; c.fillRect(cx - s * 5, cy - s * 0.05, s * 10, s * 0.1);
    }
    // 2) 빛의 벽: 네트 위로 솟아오른 세로 막대들(막은 팀 쪽), 금이 가며 떨리다 사라짐
    var rise = smooth(age / 110), wf = age < 650 ? 1 : Math.max(0, 1 - (age - 650) / 450), wob = age < 300 ? Math.sin(age * 0.09) * s * 0.06 * (1 - age / 300) : 0;
    var wx = nx + face * s * 0.05, wTop = this.Y(court.netHeight + 2.1 * rise), wBot = this.Y(court.netHeight);
    for (var i = 0; i < 9; i++) {
      var yy = wBot - (wBot - wTop) * (i / 9), hh = (wBot - wTop) / 9 * 0.72;
      c.globalAlpha = wf * (0.75 - i * 0.05); c.fillStyle = i % 2 ? col : colorA('#FFFFFF', 0.85);
      c.fillRect(wx + wob - s * 0.22 + (i % 2 ? 0 : face * s * 0.04), yy - hh, s * 0.44, hh);
    }
    c.globalCompositeOperation = 'source-over';
    if (age > 30) { // 벽의 금
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.globalAlpha = wf * 0.9; c.shadowColor = col; c.shadowBlur = 8;
      for (var q = 0; q < 4; q++) {
        var py = cy + (rnd(q + 3) - 0.5) * s * 0.8, len = s * (0.3 + 0.5 * rnd(q + 8)) * smooth((age - 30) / 160);
        c.beginPath(); c.moveTo(wx + wob, cy); c.lineTo(wx + wob - face * len * 0.3, (cy + py) / 2 + (rnd(q) - 0.5) * s * 0.3); c.lineTo(wx + wob + face * len * 0.2, py + (py - cy) * 0.6); c.stroke();
      }
      c.shadowBlur = 0;
    }
    // 3) 공격 쪽(-face)으로 터지는 반달 충격파 세 겹 + 빛줄기
    var f = age / KB_MS;
    for (var w = 0; w < 3; w++) {
      var ff = clamp(f * 2.2 - w * 0.12, 0, 1); if (ff <= 0 || ff >= 1) continue;
      var RR = s * (0.6 + 5.5 * ff);
      c.globalAlpha = (1 - ff) * 0.95; c.strokeStyle = w === 0 ? '#FFFFFF' : col; c.lineWidth = (5 - w) * (1 - ff) + 1; c.shadowColor = col; c.shadowBlur = 16;
      var a0 = face > 0 ? Math.PI - 1.25 : -1.25;
      c.beginPath(); c.ellipse(cx, cy, RR * 0.55, RR, 0, a0, a0 + 2.5); c.stroke();
    }
    c.shadowBlur = 0;
    if (age < 450) {
      var ra = 1 - age / 450; c.lineCap = 'round';
      for (var j = 0; j < 12; j++) {
        var an = (face > 0 ? Math.PI : 0) + (rnd(j + 21) - 0.5) * 2.2, L0 = s * (0.5 + 3.8 * smooth(age / 200) * (0.5 + 0.5 * rnd(j)));
        c.globalAlpha = ra * 0.9; c.strokeStyle = j % 3 ? col : '#FFFFFF'; c.lineWidth = s * (0.03 + 0.06 * rnd(j + 5));
        c.beginPath(); c.moveTo(cx + Math.cos(an) * L0 * 0.45, cy + Math.sin(an) * L0 * 0.45); c.lineTo(cx + Math.cos(an) * L0, cy + Math.sin(an) * L0); c.stroke();
      }
    }
    // 4) 내리꽂히는 공에 팀 색 꼬리
    var b = st.ball;
    if (b.vis && age < 1100) {
      c.lineCap = 'round';
      for (var m = 0; m < 10; m++) {
        var p0 = this.replay.ballAt(st.t - m * 18), p1 = this.replay.ballAt(st.t - (m + 1) * 18);
        if (!p0.vis || !p1.vis || st.t - (m + 1) * 18 < kb.t0) break;
        var tf = 1 - m / 10;
        c.globalAlpha = 0.8 * tf; c.strokeStyle = m < 2 ? '#FFFFFF' : col; c.lineWidth = s * (0.08 + 0.26 * tf);
        c.beginPath(); c.moveTo(this.X(p0.x), this.Y(p0.y) - s * 0.2); c.lineTo(this.X(p1.x), this.Y(p1.y) - s * 0.2); c.stroke();
      }
    }
    c.restore();
  };
  // 킬 블록 색: 팀 빛 색(검정·흰색 팀은 회색빛이 약해서 밝은 흰빛으로)
  Renderer.prototype.kbCol = function (k) { var t = this.th[k]; return t.key === 'black' || t.key === 'white' ? '#F2F6FF' : t.glow; };
  // KILL BLOCK 큰 글자(화면 기준). 처음엔 색 어긋남(코랄·시안 겹침)으로 '쾅' 느낌
  Renderer.prototype.drawKillBlockText = function (kb, st) {
    var c = this.ctx, s = this.s, t = kb.age, col = this.kbCol(kb.team), fs = Math.max(18, s * 1.05);
    // 막은 팀 쪽 코트 가운데(네트 위 벽·공격 이펙트와 안 겹치게)
    var cam = this.cam || { z: 1, tx: 0 }, cxw = this.X(kb.team === 0 ? this.replay.court.netX * 0.5 : this.replay.court.netX * 1.5);
    var x = clamp(cam.tx + cam.z * cxw, fs * 3.4, this.w - fs * 3.4), y = this.bannerY(0.4, 108);
    var pop = t < 160 ? 0.4 + 0.9 * smooth(t / 160) : 1.3 - 0.3 * smooth((t - 160) / 220);
    var al = t < KB_MS - 300 ? 1 : Math.max(0, (KB_MS - t) / 300);
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = al;
    c.translate(x, y); c.scale(pop, pop); c.rotate(-0.04);
    c.textAlign = 'center'; c.textBaseline = 'alphabetic'; font(c, fs, 700); spaced(c, fs * 0.14);
    if (t < 380) { var off = fs * 0.06 * (1 - t / 380); c.globalAlpha = al * 0.7; c.fillStyle = '#FF6B81'; c.fillText('KILL BLOCK', -off, 0); c.fillStyle = '#5BC8FF'; c.fillText('KILL BLOCK', off, 0); c.globalAlpha = al; }
    c.shadowColor = col; c.shadowBlur = 24; c.fillStyle = t < 110 ? '#FFFFFF' : col; c.fillText('KILL BLOCK', 0, 0); c.shadowBlur = 0; spaced(c, 0);
    var lw = fs * 5 * smooth(t / 260), lg = c.createLinearGradient(-lw / 2, 0, lw / 2, 0);
    lg.addColorStop(0, colorA(col, 0)); lg.addColorStop(0.5, col); lg.addColorStop(1, colorA(col, 0));
    c.fillStyle = lg; c.fillRect(-lw / 2, fs * 0.24, lw, 3);
    c.restore();
  };
  // 팔다리 공용 그리기(서 있는 몸·슬라이딩 몸이 같이 씀). A = 전체 투명도(잔상용)
  Renderer.prototype.limbLeg = function (ax, ay, tx, ty, px, py, team, bodyCol, rimCol, far, fdir, A) {
    var c = this.ctx, s = this.s, L = s * 0.36 * limbK(), j = ik2(ax, ay, tx, ty, L, L, px, py), lw = Math.max(3, s * 0.19);
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = rimCol; c.lineWidth = lw + 2; c.globalAlpha = A * (far ? 0.55 : 1);
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(j.jx, j.jy); c.lineTo(j.ex, j.ey); c.stroke();
    c.strokeStyle = far ? this.shade(bodyCol) : bodyCol; c.lineWidth = lw; c.globalAlpha = A;
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(j.jx, j.jy); c.lineTo(j.ex, j.ey); c.stroke();
    // 신발(짧고 둥근 발끝, 팀 빛 색): 정강이 방향에 수직으로
    var sx = j.ex - j.jx, sy = j.ey - j.jy, sl = Math.hypot(sx, sy) || 1, fx = -sy / sl * fdir, fy = sx / sl * fdir;
    if (sy / sl > 0.5) { fx = fdir; fy = 0; } // 서 있을 땐 바닥과 평행
    c.strokeStyle = far ? colorA(team.glow, 0.5) : team.glow; c.lineWidth = Math.max(3, s * 0.13);
    c.beginPath(); c.moveTo(j.ex - fx * s * 0.04, j.ey - fy * s * 0.04 + lw * 0.2); c.lineTo(j.ex + fx * s * 0.14, j.ey + fy * s * 0.14 + lw * 0.2); c.stroke();
    c.globalAlpha = 1;
  };
  Renderer.prototype.limbArm = function (ax, ay, tx, ty, px, py, far, A) {
    var c = this.ctx, s = this.s, j = ik2(ax, ay, tx, ty, s * 0.36 * limbK(), s * 0.34 * limbK(), px, py), aw = Math.max(2.5, s * 0.14), skin = '#E9EEF7';
    c.lineCap = 'round'; c.lineJoin = 'round'; c.globalAlpha = A;
    // 어두운 테두리를 먼저 그려 흰 팀 몸통 위에서도 팔이 또렷하게
    c.strokeStyle = 'rgba(8,12,22,0.75)'; c.lineWidth = aw + 2.2;
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(j.jx, j.jy); c.lineTo(j.ex, j.ey); c.stroke();
    c.strokeStyle = far ? '#9AA6BD' : skin; c.lineWidth = aw;
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(j.jx, j.jy); c.lineTo(j.ex, j.ey); c.stroke();
    c.fillStyle = 'rgba(8,12,22,0.75)'; c.beginPath(); c.arc(j.ex, j.ey, Math.max(2, s * 0.09) + 1.1, 0, 6.3); c.fill();
    c.fillStyle = far ? '#9AA6BD' : skin; c.beginPath(); c.arc(j.ex, j.ey, Math.max(2, s * 0.09), 0, 6.3); c.fill();
    c.globalAlpha = 1;
    return j;
  };
  // 뒤쪽 다리는 조금 어둡게(입체감)
  Renderer.prototype.shade = function (hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex;
    var n = parseInt(m[1], 16), k = 0.72;
    return 'rgb(' + Math.round((n >> 16) * k) + ',' + Math.round(((n >> 8) & 255) * k) + ',' + Math.round((n & 255) * k) + ')';
  };
  root.CourtReplay = { Replay: Replay, Renderer: Renderer, teamTheme: teamTheme, relabel: relabel, TEAM_THEMES: TEAM_THEMES, setFx: function (v) { FX_V3 = !!v; } /* 미리보기 비교용 */ };
})(window);
