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
  // 초강력 스파이크(110km/h 이상이 상대 코트 바닥에 꽂힘) 연출: 간단한 착지 이펙트 + 짧은 히트스탑(확대·슬로우 모션 없음)
  var MEGA_KMH = 110;
  // 히트스탑: 임팩트 순간 화면 시각을 hold(ms)만큼 붙잡았다가 HS_CATCH(ms)에 걸쳐 따라잡아요(Replay.displayT)
  var HS_HOLD = { hit: 60, smash: 90, land: 110, block: 100, dig: 80 }, HS_CATCH = 380, HS_MAX = 120, HIT_STOP_KMH = 90;
  // v16 4스텝 액티브 컷신: 화면 연출 CS_LEN(ms). 그동안 코트 화면은 히트스탑처럼 발동 순간에 멈췄다가 CS_CATCH에 걸쳐 따라잡아요.
  //   (v18) 3박자 컷신 1.7초: 빌드업 0~520 → 피크 520~1250 → 페이드 1250~1700. app.js가 rp.csLen(= CS_LEN)만큼 재생 시계를 멈춰요.
  var CS_LEN = 1700, CS_HOLD = CS_LEN, CS_CATCH = 1300, HS_SPAN = CS_HOLD + CS_CATCH;
  var FINAL_SLOW = { from: -700, to: 250, factor: 0.3, ease: 160 }; // 경기 마지막 득점 직전 슬로우 모션
  var CUE_MS = 1500, LONG_RALLY = 18, HOT_RALLY = 12, NET_FX_MS = 750, DOWN_FX_MS = 1300;
  var MEGA_IMPACT_MS = 1100;
  // SUPER DIG: 95km/h 이상 스파이크를 PERFECT로 받아낸 순간(연출만, 판정과 무관)
  var DIG_KMH = 95, DIG_MS = 1400, DIG_PRE = 320;
  var MEGA_SHAKE_MS = 420;
  // 새 스파이크 모션(긴 팔다리·온몸 동작) + 킬 블록 히트스탑: 기본으로 켜져 있어요(주소 뒤에 ?fx=old 를 붙이면 예전 버전)
  var FX_V3 = !(typeof location !== 'undefined' && /[?&]fx=old/.test(location.search));
  // 서브 동작 시간표(접촉 순간 = 0, ms): 공을 쥐고 서 있다가(HOLD_FROM~) → 손을 올려 공을 띄우고(lift) → 포물선 토스(T, 물리 법칙대로 포물선) →
  //   도움닫기(run0~run1, steps걸음, B m) → 점프(jPre 전~jPost 후) → 접촉. 서브 이벤트 시각과 공 출발은 엔진 그대로, 앞쪽 준비 동작만 길게 늘렸어요.
  var SERVE_CFG = {
    spike: { B: 1.15, Bc: 0.25, run0: -900, run1: -500, steps: 3, yr: 2.3, T: 950, lift: 220, jPre: 480, jPost: 380 },
    float: { B: 0.95, Bc: 0.65, run0: -560, run1: -380, steps: 1, yr: 2.3, T: 700, lift: 200, jPre: 360, jPost: 300 },
    standing: { B: 0.5, Bc: 0.5, run0: 0, run1: 0, steps: 0, yr: 2.2, T: 640, lift: 200, jPre: 330, jPost: 260 }
  };
  var SERVE_WALK_K = 0.85, HOLD_FROM = -1700, HOLD_DX = 0.5, HOLD_Y = 0.97, SERVE_ACT_PRE = 2000;
  var KB_MS = 1300, KB_ZOOM = 1.1;
  var CHARGE_MS = 420; // 스파이크 직전 기 모으기 연출 시간
  var IMPACT_MS = 700; // 착지 충격파·접촉 스파크 지속 시간
  var SHAKE_MS = 240; // 화면 흔들림 지속 시간
  var DUMP_MS = 1300; // 세터 페인트 문구 표시 시간
  var TIMEOUT_MS = 2600; // 작전 타임 배너 표시 시간(v8)

  // v15·v16 액티브 스킬 연출: 발동 이름표(작은 알약) 표시 시간(3스텝/4스텝), 스카이 스파이크 점프(보통 스파이크 점프 1.8의 약 2배)
  var TAG_MS3 = 1000, TAG_MS4 = 1200;
  // 쿨타임 표시용 기본값(match_start의 trait에 cdMs·firstMs·durationMs가 없는 예전 기록용). balance.js traits와 같은 값이에요.
  var SKILL_CAT = { hunter: { first: 10000, cd: 30000 }, sky_spike: { first: 30000, cd: 100000 }, zero_tempo: { first: 15000, cd: 60000 }, absolute_guard: { first: 15000, cd: 45000 }, last_stand: { first: 0, cd: 30000, dur: 10000 } };
  var SKY_JUMP = 4.0, SKY_PRE = 480, SKY_POST = 520;
  var SKILL_ICON = ['①', '②', '③', '④'];
  var SKILL_EN = { sky_spike: 'SKY SPIKE', hunter: 'HUNTER', zero_tempo: 'ZERO TEMPO', absolute_guard: 'ABSOLUTE GUARD', aurora_set: 'AURORA SET', tidal_dig: 'TIDAL DIG', comet_spike: 'COMET SPIKE', last_stand: 'LAST STAND', cannon: 'CANNON EX', wall: 'IRON WALL', server: 'SERVE MASTER', iron: 'IRON BODY', sniper: 'SNIPER', quick_combo: 'QUICK COMBO', hunt_set: 'HUNTER TOSS', iron_wall_dig: 'IRON DIG', poacher: 'POACHER', jump_serve_ace: 'JUMP SERVE ACE', hunt_exec: 'HUNTER EX' };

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
    // v17 시각 개선: 네트·타점 높이는 match_start(court.netHeight, heights)에서 읽어요. 없으면(예전 기록) 2.43m 기준 값으로.
    var nhR = (this.court && this.court.netHeight) || 2.43, hs = this.start.heights || null, fbK = nhR / 2.43;
    function jmp(h, base, lo, hi, f) { return hs && hs[h] != null ? clamp((hs[h] - 2.35) / f, lo, hi) : base * fbK; }
    this.jumps = { // 접촉 시점에 손이 공 높이에 닿도록 점프 정점(m)을 맞춰요
      spike: jmp('spike', 1.8, 1.8, 3.0, 0.85), serveSpike: jmp('serveSpike', 1.45, 1.45, 2.6, 0.93),
      float: hs ? Math.min(1.1, Math.max(0.5, (hs.serve - 2.35) / 1.2)) : 0.35 * fbK, stand: hs ? 0.5 : 0,
      block: hs ? Math.max(1.2, nhR + 0.95 - 2.4) : 1.2 * fbK, free: 0.5 * Math.max(1, fbK) * 1.15, dump: 0.6 * Math.max(1, fbK) * 1.15,
      set: hs && hs.set != null ? clamp((hs.set - 2.1) / 0.9, 0.5, 1.0) : 0.5 * Math.max(1, fbK)
    };
    this.teams = this.start.teams;
    this.players = {};
    this.moves = {};
    this.hpRecs = {};
    this.balls = [];
    this.scoreRecs = [{ t: 0, score: [0, 0], set: 1, server: 0 }];
    this.setEnds = [];
    this.logs = [];
    this.touches = [];
    this.effects = []; this.saves = [];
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
        case 'effect': if (e.kind === 'save') self.saves.push(e); else if (e.kind !== 'sniper') self.effects.push(e); break; // 스나이퍼 효과는 컷신을 없앴어요 // save(v10): 관통 3~4단계 극적 세이브는 따로 연출
        case 'momentum': self.momentum.push(e); break;
        case 'comeback': self.comebacks.push(e); break;
        case 'timeout': self.timeouts.push(e); break;
        case 'match_end': self.durationMs = e.t; self.winner = e.winner; self.finalSets = e.sets; self.setScores = e.setScores; self.mvp = e.mvp || null; self.highlights = e.highlights || null; break;
        default:
      }
    });
    if (!this.durationMs) this.durationMs = this.end.t;

    // 서브 준비(화면 연출 전용, 판정·엔진 시각은 그대로): 서버가 엔드라인 뒤로 물러서는 이동을 조금 더 일찍 끝나게 하고(끝에서 감속),
    // 그렇게 번 시간에 공을 쥐고 서는 → 토스 → 도움닫기를 여유 있게 보여 줘요. 이벤트 객체는 건드리지 않고 복사본만 써요.
    this.serveArr = {}; // 서브 접촉 시각 → 서버가 자리에 닿는 시각(접촉 기준 ms, 음수)
    this.touches.forEach(function (e) {
      if (e.action !== 'serve') return;
      var mv = self.moves[e.p], arr = -3000;
      if (mv) for (var mi = mv.length - 1; mi >= 0; mi--) {
        var m = mv[mi];
        if (m.t >= e.t) continue;
        if (m.t < e.t - 3600) break;
        if (m.ms > 0 && Math.abs(m.x1 - m.x0) > 0.5) {
          var ms2 = Math.max(Math.abs(m.x1 - m.x0) * 100, Math.round(m.ms * SERVE_WALK_K)); // 최고 약 10m/s
          mv[mi] = { type: m.type, t: m.t, p: m.p, x0: m.x0, x1: m.x1, ms: ms2, seq: m.seq, easeOut: true };
          arr = m.t + ms2 - e.t;
        } else arr = Math.min(arr, m.t + Math.max(0, m.ms) - e.t);
        break;
      }
      self.serveArr[e.t] = arr;
    });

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
    // 킬 블록·강타 순간(히트스탑 연출용)
    this.killBlocks = []; this.hardHits = [];
    this.touches.forEach(function (e) {
      if (e.action === 'block' && e.result === 'stuff' && self.players[e.p]) self.killBlocks.push({ t: e.t, p: e.p, team: self.players[e.p].team });
      if (e.action === 'spike' && e.kmh >= HIT_STOP_KMH) self.hardHits.push({ t: e.t, kmh: e.kmh });
    });
    // 히트스탑 목록(재생 시각순): 강한 스파이크 타격, 초강력 스파이크 착지, 킬 블록, SUPER DIG·SAVE
    this.hitStops = [];
    // (v19) 스매시 히트스탑 제거: 강한 스파이크 타격(hardHits)과 초강력 스파이크 착지(megaImpacts)는 더 이상 화면을 멈추지 않아요.
    //   킬 블록과 SUPER DIG·SAVE는 그대로예요.
    this.killBlocks.forEach(function (k) { self.hitStops.push({ t: k.t, hold: HS_HOLD.block }); });
    this.superDigs.forEach(function (d) { self.hitStops.push({ t: d.t, hold: HS_HOLD.dig }); });
    this.hitStops.sort(function (a, b) { return a.t - b.t; });
    this.finalPoint = this.winner != null && this.points.length ? this.points[this.points.length - 1] : null;
    // 예전(비 S급) 특성 컷신(캐논·서브 마스터·파괴자·스나이퍼·클러치 등)은 없앴어요. sfx.js가 읽는 rp.cannons는 빈 목록으로 남겨요.
    this.cannons = [];
    function spikeBall(e) { for (var i = 0; i < self.balls.length; i++) if (self.balls[i].kind === 'spike' && Math.abs(self.balls[i].t - e.t) < 5) return self.balls[i]; return null; }

    // ---- v15 신규 3·4스텝 특성 연출(skill 이벤트 + 접촉의 skill 표시) ----
    // 전부 이벤트 시각에서만 계산해요. 그래서 배속·되감기·탐색을 해도 같은 시각엔 같은 그림이에요.
    var skEvs = events.filter(function (e) { return e.type === 'skill'; }).sort(function (a, b) { return a.t - b.t; });
    this.cutins = skEvs.filter(function (e) { return e.phase === 'use' || (e.key === 'last_stand' && e.phase === 'on'); }); // 발동 이름표용(이름은 예전 컷인에서 그대로)
    // 4스텝 액티브(use)만 컷신. 코트 표시 시각을 발동 순간에 붙잡아 둬요(displayT).
    this.cutscenes = skEvs.filter(function (e) { return e.phase === 'use' && e.step >= 4 && self.players[e.pid]; })
      .map(function (e) { return { t: e.t, key: e.key, pid: e.pid, team: self.players[e.pid].team, label: e.label }; });
    // (v17) 컷신은 더 이상 히트스탑(그리는 시각만 붙잡고 나중에 빨리 따라잡기)을 쓰지 않아요 — 따라잡는 동안 경기가 건너뛰듯 보였어요.
    //   대신 화면(app.js)이 재생 시계 자체를 CS_LEN 동안 멈춰요(cutsceneCross). 멈춘 만큼 실시간 중계가 서버보다 살짝 늦어지는 건 마지막 득점 슬로우와 같아요.
    this.hitStops.sort(function (a, b) { return a.t - b.t; });
    this.lastStands = [];
    this.skUse = {}; // 선수별 발동 기록(HUD 쿨타임용): [{ t, off }] (off는 최후의 저항이 끝나는 시각)
    this._hud = {};
    var openLs = {};
    skEvs.forEach(function (e) {
      if (e.phase === 'use' || (e.key === 'last_stand' && e.phase === 'on')) (self.skUse[e.pid] = self.skUse[e.pid] || []).push({ t: e.t, off: e.phase === 'on' ? Infinity : e.t });
      if (e.phase === 'off' && e.key !== 'last_stand') { var uw = self.skUse[e.pid]; if (uw && uw.length) uw[uw.length - 1].off = e.t; return; } // v20: 지속형 액티브(3·4스텝)도 HUD 칩이 '발동 중'으로 보이게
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
  function smooth(a) { a = clamp(a, 0, 1); return a * a * (3 - 2 * a); }
  // 스매시 연출은 슬로우 모션 대신 '히트스탑': 임팩트 순간 화면(재생 시각)을 잠깐 붙잡아 두었다가 보통 속도로 이어 가요.
  //   서버 시계(실시간 중계의 기준)는 그대로 흐르고 화면에 보이는 시각만 displayT(t)로 되돌려 그려요 → 모두 같은 시각을 기준으로 보고,
  //   t만으로 정해지는 순수 함수라 탐색·되감기·배속에도 같은 시각엔 같은 그림이에요(예전 슬로우 모션처럼 누적 지연이 생기지 않음).
  //   멈춘 만큼 늦어진 화면은 HS_CATCH 동안 아주 조금 빠르게(최대 약 1.4배) 부드럽게 따라잡아요.
  function lagOf(u, hold, cm) { // 이벤트 후 경과 u(ms)에서 화면이 서버 시각보다 늦은 정도(ms)
    if (u < 0) return 0;
    if (u < hold) return u;
    cm = cm || HS_CATCH;
    if (u < hold + cm) return hold * (1 - smooth((u - hold) / cm));
    return 0;
  }
  Replay.prototype.displayT = function (t) {
    var hs = this.hitStops, i = lastIdx(hs, t), lag = 0;
    for (var k = i; k >= 0; k--) {
      var u = t - hs[k].t; if (u >= HS_SPAN) break;
      var l = lagOf(u, hs[k].hold, hs[k].cm); if (l > lag) lag = l;
    }
    return t - lag;
  };
  // (v17) 재생 시각이 t0 → t1로 자연스럽게 흐르는 동안 지나친 첫 4스텝 컷신(t0 < c.t ≤ t1). 없으면 null.
  Replay.prototype.cutsceneCross = function (t0, t1) {
    var cs = this.cutscenes;
    for (var i = 0; i < cs.length; i++) { if (cs[i].t > t1) break; if (cs[i].t > t0) return cs[i]; }
    return null;
  };
  Replay.prototype.csLen = CS_LEN;
  // 4스텝 컷신 상태(서버 시각 t 기준). 없으면 null.
  Replay.prototype.cutsceneAt = function (t) {
    var cs = this.cutscenes, i = lastIdx(cs, t);
    if (i < 0) return null;
    var u = t - cs[i].t;
    return u < CS_LEN ? { c: cs[i], u: u } : null;
  };
  Replay.prototype.killBlockAt = function (t) {
    for (var i = 0; i < this.killBlocks.length; i++) { var k = this.killBlocks[i]; if (t - k.t >= -60 && t - k.t < KB_MS) return k; }
    return null;
  };
  // 재생 속도 배율(1 = 보통). 경기를 끝내는 마지막 득점 직전만 느리게(스매시는 위의 히트스탑으로 처리).
  Replay.prototype.slowAt = function (t) { return this.slowBase(t); };
  Replay.prototype.slowBase = function (t) {
    var fp = this.finalPoint;
    if (!fp) return 1;
    var dF = t - fp.t, F = FINAL_SLOW; // 경기를 끝내는 마지막 공: 떨어지기 직전부터 느리게
    if (dF < F.from || dF > F.to) return 1;
    return 1 + (F.factor - 1) * Math.min(smooth((dF - F.from) / F.ease), smooth((F.to - dF) / F.ease));
  };
  // 카메라(배율 z, 초점 x·y는 m 단위). 킬 블록만 네트 쪽으로 아주 살짝 확대(스매시 확대는 없앴어요).
  Replay.prototype.cameraAt = function (t) {
    var none = { z: 1, x: 0, y: 0 }, kb = this.killBlockAt(t);
    if (kb) {
      var dk = t - kb.t, kk = dk < 30 ? smooth((dk + 60) / 90) : 1 - smooth((dk - 300) / 360);
      if (kk > 0) return { z: 1 + (KB_ZOOM - 1) * kk, x: this.court.netX, y: this.court.netHeight * 0.75 };
    }
    return none;
  };

  Replay.prototype.playerX = function (id, t) {
    var mv = this.moves[id], i = lastIdx(mv, t);
    if (i < 0) return this.players[id].x0;
    var m = mv[i];
    if (t >= m.t + m.ms || m.ms <= 0) return m.x1;
    var u = (t - m.t) / m.ms;
    if (m.easeOut) u = 1 - Math.pow(1 - u, 1.35); // 서브 자리로 물러설 땐 끝에서 천천히 멈춰 서요
    return m.x0 + (m.x1 - m.x0) * u;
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

  Replay.prototype.serveTouchAt = function (t) {
    if (!this._serveTouches) { var m = {}; this.touches.forEach(function (e) { if (e.action === 'serve') m[e.t] = e; }); this._serveTouches = m; }
    return this._serveTouches[t];
  };
  Replay.prototype.serveTypeAt = function (t) {
    if (!this._serveTypes) { var m = {}; this.touches.forEach(function (e) { if (e.action === 'serve') m[e.t] = e.serveType || ''; }); this._serveTypes = m; }
    return this._serveTypes[t];
  };
  // 서버가 엔드라인 뒤로 물러서는 거리(m, 화면 연출). 스파이크 서브: 멀리 물러났다가 도움닫기 → 점프,
  // 플로터: 조금 물러났다가 한 걸음 내딛기, 스탠딩: 제자리.
  function serveBack(type, d, arr) {
    // v10부터 엔진이 서브 종류별 서는 자리를 정해요(스탠딩 0.6m·플로터 1.8m·스파이크 3m 뒤). 화면은 그 자리에서 B만큼 더 물러서 있다가 도움닫기로 들어와요.
    //   접촉 순간엔 몸이 Bc만큼 뒤에 있어야 손(몸보다 앞)이 엔진의 공 위치에 닿아요. 접촉 뒤엔 엔진 이동에 맞춰 Bc가 부드럽게 0으로.
    var C = SERVE_CFG[type];
    if (!C) return 0;
    if (d >= 0) return d < 260 ? C.Bc * (1 - smooth(d / 260)) : 0;
    if (d >= C.run1) return C.Bc;
    if (d >= C.run0) { var u = (d - C.run0) / (C.run1 - C.run0); return C.Bc + (C.B - C.Bc) * (1 - (0.5 * smooth(u) + 0.5 * u)); } // 걸음이 점점 붙도록
    var a = Math.min(arr == null ? -1400 : arr, C.run0); // 물러서는 이동이 끝나는 시각까지 서서히 더 물러남
    return C.B * smooth((d - (a - 600)) / 600);
  }
  // 서브 준비 한 건의 정보(캐시): 서브 종류 설정, 토스 초속, 서버 방향, 자리에 닿는 시각
  Replay.prototype.serveCtx = function (se) {
    var c = this._svc || (this._svc = {}), o = c[se.t];
    if (o) return o;
    var C = SERVE_CFG[se.serveType], b = null;
    for (var i = 0; i < this.balls.length; i++) if (this.balls[i].t === se.t) { b = this.balls[i]; break; }
    if (!C || !b) return (c[se.t] = { none: true });
    var T = C.T / 1000, fd = this.players[se.p] && this.players[se.p].team === 1 ? -1 : 1;
    o = { se: se, C: C, type: se.serveType, ball: b, fd: fd, arr: this.serveArr && this.serveArr[se.t] != null ? this.serveArr[se.t] : -1400,
      v: (b.y0 - C.yr) / T + 0.5 * G * T, xb: this.playerX(se.p, se.t - 1) };
    return (c[se.t] = o);
  };
  Replay.prototype.serveBodyX = function (o, t) { return this.playerX(o.se.p, t) - o.fd * serveBack(o.type, t - o.se.t, o.arr); };
  // 서브 직전 공(손에 쥐고 있다가 → 손이 올라가며 → 토스)의 위치
  Replay.prototype.serveBall = function (o, t) {
    var C = o.C, d = t - o.se.t, b = o.ball, fd = o.fd;
    var xr = o.xb - fd * (C.B - HOLD_DX); // 손을 놓는 자리: 그때 서버 몸(엔드라인에서 B 더 뒤) 앞
    if (d >= -C.T) { var q = (d + C.T) / 1000; return { x: xr + (b.x0 - xr) * ((d + C.T) / C.T), y: C.yr + o.v * q - 0.5 * G * q * q, vis: true, kind: 'toss' }; }
    var hx = this.serveBodyX(o, t) + fd * HOLD_DX, hy = HOLD_Y + 0.012 * Math.sin(d / 230);
    if (d >= -C.T - C.lift) { var u = smooth((d + C.T + C.lift) / C.lift); return { x: hx + (xr - hx) * u, y: hy + (C.yr - hy) * u, vis: true, kind: 'toss' }; }
    return { x: hx, y: hy, vis: true, kind: 'toss' };
  };

  // 공 회전(순수 시각 효과): 날아간 시간에 비례해 돌아요. 진행 방향 앞으로 구르는 회전(탑스핀), 스파이크가 가장 빠르고 일반 패스는 느리게.
  function spinAng(s, tau) { var sp0 = Math.hypot(s.vx, s.vy), k = s.kind === 'spike' ? 0.9 : s.kind === 'serve' ? 0.5 : 0.35; return (s.vx >= 0 ? 1 : -1) * k * sp0 * Math.min(tau, s.ms / 1000); }
  var DUMP_LIFT_MS = 300;
  Replay.prototype.ballAt = function (t) {
    var balls = this.balls, i = lastIdx(balls, t), next = balls[i + 1];
    // 서브 직전 공 올리기
    if (next && next.kind === 'serve' && t >= next.t + HOLD_FROM && this.serveTypeAt(next.t)) { // 서브 종류가 기록된 경기: 공을 쥐고 서 있다가 → 토스
      var svc = this.serveCtx(this.serveTouchAt(next.t));
      if (!svc.none) return this.serveBall(svc, t);
    }
    if (next && next.kind === 'serve' && t >= next.t - 650) {
      var f = clamp((t - (next.t - 650)) / 650, 0, 1);
      // 서브 종류별 토스: 스파이크 서브는 뒤에서 높고 길게 앞으로, 플로터는 낮게 살짝 앞으로, 스탠딩은 제자리에서 짧게
      var sty = this.serveTypeAt(next.t), sdir = next.vx >= 0 ? 1 : -1, y1 = next.y0 || 3.1;
      var tb = sty === 'spike' ? 0.45 : sty === 'float' ? 0.25 : 0, tH = sty === 'spike' ? 2.4 : sty === 'float' ? 1.0 : 0.7;
      return { x: next.x0 - sdir * tb * (1 - f), y: 2.0 + (y1 - 2.0) * f + tH * Math.sin(Math.PI * f), vis: true, kind: 'toss' };
    }
    if (i < 0) return { vis: false };
    var s = balls[i], tau = (t - s.t) / 1000, endTau = s.ms / 1000;
    // 세터 페인트: 엔진은 토스 높이(set)에서 도착한 공을 한 프레임에 페인트 타점(더 높음)에서 다시 시작시켜요 → 그대로면 공이 1m 넘게 순간이동.
    //   직전 패스 포물선 끝 구간에서 공이 세터 손(점프하며 올라감)에 얹혀 같이 올라가도록 보정해 이어 붙여요(시각 전용, 접촉 시각·착지는 그대로).
    if (next && next.kind === 'dump' && s.end === 'contact' && t < next.t && next.t - (s.t + s.ms) <= 2 && t >= next.t - DUMP_LIFT_MS) {
      var te = (next.t - s.t) / 1000, ay = s.y0 + s.vy * te - 0.5 * G * te * te, lu = smooth((t - (next.t - DUMP_LIFT_MS)) / DUMP_LIFT_MS);
      return { x: s.x0 + s.vx * tau, y: Math.max(0, s.y0 + s.vy * tau - 0.5 * G * tau * tau) + (next.y0 - ay) * lu, vis: true, kind: s.kind, speed: 3, ang: spinAng(s, tau) };
    }
    if (tau <= endTau) {
      return { x: s.x0 + s.vx * tau, y: Math.max(0, s.y0 + s.vy * tau - 0.5 * G * tau * tau), vis: true, kind: s.kind, speed: Math.hypot(s.vx, s.vy - G * tau), ang: spinAng(s, tau) };
    }
    var ex = s.x0 + s.vx * endTau, ey = Math.max(0, s.y0 + s.vy * endTau - 0.5 * G * endTau * endTau), over = t - (s.t + s.ms);
    if (s.end === 'ground') return over < 900 ? { x: ex, y: 0, vis: true, kind: s.kind, ang: spinAng(s, endTau) } : { vis: false };
    if (s.end === 'net') {
      var fall = (over / 1000), y = Math.max(0, ey - 0.5 * G * fall * fall);
      return over < 1400 ? { x: ex, y: y, vis: true, kind: s.kind, ang: spinAng(s, endTau) } : { vis: false };
    }
    return over < 600 ? { x: ex, y: ey, vis: true, kind: s.kind, ang: spinAng(s, endTau) } : { vis: false };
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
    var ti = lastIdx(this.touches, t + SERVE_ACT_PRE + 100); // 속공 도약(0.65초 전부터)·서브 준비 동작(2초 전부터)까지 미리 보도록 앞쪽까지
    for (var k = ti; k >= 0 && k > ti - 10; k--) {
      var e = this.touches[k], d = t - e.t, pl = st.players[e.p];
      if (!pl) continue;
      // 점프 길이: 속공은 세터가 토스하기 전부터 뛰어올라 있어요(도약 시작을 더 앞당김). 스파이크 점프는 더 높게(v7).
      var jPre = e.quick ? 650 : FX_V3 && e.action === 'serve' && SERVE_CFG[e.serveType] ? SERVE_CFG[e.serveType].jPre : e.action === 'serve' && (e.serveType === 'float' || e.serveType === 'standing') ? 330 : e.action === 'spike' ? 580 : 520;
      var jPost = e.action === 'serve' && FX_V3 && SERVE_CFG[e.serveType] ? SERVE_CFG[e.serveType].jPost : 250;
      if (e.skill === 'sky_spike' && e.action === 'spike') { // 스카이 스파이크: 점프 높이 약 2배, 정점이 타격 순간(토스가 올라간 높은 공에 손이 닿게)
        if (d > -SKY_PRE && d < SKY_POST) pl.jump = Math.max(pl.jump, SKY_JUMP * (d < 0 ? Math.sin(Math.PI / 2 * (d + SKY_PRE) / SKY_PRE) : Math.cos(Math.PI / 2 * d / SKY_POST)));
      } else if (e.action === 'block' && d > -380 && d < 260) { // 블로킹: 네트 앞에서 두 손을 뻗고 수직 점프(v8)
        pl.jump = Math.max(pl.jump, self.jumps.block * Math.sin(Math.PI * clamp((d + 380) / 640, 0, 1)));
      } else if ((e.action === 'spike' || e.action === 'serve' || e.action === 'free' || e.action === 'dump') && d > -jPre && d < jPost) {
        // 서브 종류가 기록돼 있으면(게임플레이 업데이트) 스파이크 서브만 높이 뛰고, 플로터는 살짝, 스탠딩은 제자리
        var JM = self.jumps, jk = e.action === 'serve' ? (e.serveType === 'standing' ? JM.stand : e.serveType === 'float' ? JM.float : FX_V3 ? JM.serveSpike : JM.serveSpike * 0.76) : e.action === 'free' ? JM.free : e.action === 'dump' ? JM.dump : JM.spike; // (v17: 네트·타점이 높아져 점프도 함께 높임)
        pl.jump = Math.max(pl.jump, jk * Math.sin(Math.PI * clamp((d + jPre) / (jPre + jPost), 0, 1)));
      } else if (e.action === 'set' && d > -300 && d < 200) {
        pl.jump = Math.max(pl.jump, self.jumps.set * Math.sin(Math.PI * clamp((d + 300) / 500, 0, 1))); // (v9: 세터 점프 토스 0.35 → 0.5)
      }
      // 몸 동작 애니메이션: 가장 가까운 접촉(앞뒤 0.6초) 하나
      var aPre = e.action === 'serve' ? (FX_V3 && SERVE_CFG[e.serveType] ? SERVE_ACT_PRE : 700) : e.action === 'spike' && FX_V3 ? 1000 : e.action === 'receive' ? 900 : 700;
      if (d > -aPre && d < (e.action === 'serve' || e.action === 'receive' ? 900 : 600) && (!pl.act || Math.abs(d) < Math.abs(pl.act.d))) pl.act = { action: e.action, d: d, serveType: e.serveType, quick: !!e.quick, grade: e.grade };
      if (d >= 0 && d < 500) pl.flash = pl.flash || { action: e.action, age: d, dmg: e.dmg, strong: e.strong, grade: e.grade, slide: !!e.slide };
      // 슬라이딩(리베로): 접촉 직전부터 몸을 던져 바닥에 미끄러졌다가 일어납니다.
      if (e.action === 'receive' && e.slide && d > -SLIDE_PRE && d < SLIDE_POST && !pl.slide) pl.slide = { age: d, dir: e.slideDir || (pl.team === 0 ? 1 : -1) };
    }
    // 서브 동작: 종류별로 서버가 엔드라인 뒤로 물러섰다가 도움닫기(화면 연출, 판정 위치는 그대로)
    var sIdx = lastIdx(this.touches, t + SERVE_ACT_PRE + 100);
    for (var q2 = sIdx; q2 >= 0 && q2 > sIdx - 4; q2--) {
      var se = this.touches[q2]; if (se.action !== 'serve') continue;
      var sd = t - se.t, spl = st.players[se.p], sarr = this.serveArr[se.t];
      if (sd < 300 && spl) {
        var bk0 = serveBack(se.serveType, sd, sarr), fd = spl.team === 0 ? 1 : -1;
        if (bk0) {
          spl.x -= fd * bk0; spl.vx -= fd * (serveBack(se.serveType, sd + 40, sarr) - serveBack(se.serveType, sd - 40, sarr)) / 0.08;
          var scf = SERVE_CFG[se.serveType]; // 도움닫기 걸음 위상(걸음 수에 맞춰, 물러선 거리로만 정해져 시각만으로 같은 그림)
          if (scf && scf.steps && sd >= scf.run0 - 20 && sd < scf.run1 + 40) spl.sph = (scf.B - bk0) * (scf.steps * Math.PI / (scf.B - scf.Bc));
        }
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
    st.momentum = [null, null];
    for (var mi = lastIdx(this.momentum, t); mi >= 0; mi--) {
      var me = this.momentum[mi];
      if (!st.momentum[me.team]) st.momentum[me.team] = { on: me.on, streak: me.streak };
     
      if (st.momentum[0] && st.momentum[1]) break;
    }
    // 세트가 바뀌면 기세는 초기화돼요.
    var lastSet = this.scoreRecs[Math.max(0, si)];
    for (var sj = Math.max(0, si); sj >= 0; sj--) { if (this.scoreRecs[sj].set != null) { lastSet = this.scoreRecs[sj]; break; } }
    [0, 1].forEach(function (k) { if (st.momentum[k] && lastSet && lastSet.set != null) { var lm = lastIdx(self.momentum, t); for (var q2 = lm; q2 >= 0; q2--) { if (self.momentum[q2].team === k) { if (self.momentum[q2].t < lastSet.t) st.momentum[k] = null; break; } } } });
    // 역전의 흐름: 팀별로 마지막 이벤트가 켜짐이고 이번 세트 안이면 진행 중. 켜진 순간엔 큰 배너.
    st.comeback = [null, null];
    for (var ci = lastIdx(this.comebacks, t); ci >= 0; ci--) {
      var ce = this.comebacks[ci];
      if (st.comeback[ce.team] === null) st.comeback[ce.team] = ce.on && !(lastSet && lastSet.set != null && ce.t < lastSet.t) ? ce : false;
      if (st.comeback[0] !== null && st.comeback[1] !== null) break;
    }
    // 작전 타임 배너(v8)
    st.timeout = null;
    for (var tq = lastIdx(this.timeouts, t); tq >= 0; tq--) { if (t - this.timeouts[tq].t < TIMEOUT_MS) st.timeout = this.timeouts[tq]; break; }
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
  var VIEW_PAD = 4.6, // 엔드라인 밖 서브 공간(v10 엔진: 스파이크 서브는 엔드라인 3m 뒤에서 침 → 도움닫기까지 보이도록 1.7 → 3.8)
    VIEW_TOP = 7.0, VIEW_BELOW = 0.9,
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
    tagText(c, 0, 0, text, { fs: fs, color: col });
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
  // 방송 자막식 글자(상자·테두리 없음): 작은 대문자에 자간을 주고 약한 그림자로만 가독성을 확보해요.
  // o: { fs, color(글자색), weight }. 중앙 정렬로 그려요.
  function tagText(c, x, y, text, o) {
    o = o || {};
    var fs = o.fs || 11;
    font(c, fs, o.weight || 600); spaced(c, fs * 0.14); c.textAlign = 'center'; c.textBaseline = 'middle';
    var tw = c.measureText(text).width;
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.85)'; c.shadowBlur = 5; c.shadowOffsetY = 1;
    c.fillStyle = o.color || '#FFFFFF';
    c.fillText(text, x + fs * 0.07, y);
    c.restore();
    spaced(c, 0);
    return { w: tw, h: fs * 1.4 };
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

  Renderer.prototype.draw = function (st, rt) {
    if (this.canvas.clientWidth && Math.abs(this.canvas.clientWidth - this.w) > 1) this.size();
    else if (typeof window !== 'undefined' && (window.innerHeight > window.innerWidth) !== this.sizedPortrait) this.size(); // 화면 회전
    this.followCam(st);
    if ((this.frames++ % 90) === 0) this.col = colors();
    var c = this.ctx, C = this.col, s = this.s, self = this, court = this.replay.court;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.drawArena();
    // 강한 스파이크·착지 순간 화면 흔들림(빠를수록 강하게, 짧게)
    // (스매시 연출 간소화: 흔들림은 약하고 짧게. 임팩트 순간의 정지감은 히트스탑이 맡아요)
    var shake = 0;
    if (st.impact && st.impact.ground && st.impact.age < SHAKE_MS) shake = Math.max(shake, (0.1 + st.impact.power * 0.4) * (1 - st.impact.age / SHAKE_MS));
    if (st.impact && st.impact.mega && st.impact.age < MEGA_SHAKE_MS) shake = Math.max(shake, 0.7 * (1 - st.impact.age / MEGA_SHAKE_MS));
    // v17 타격 순간 흔들림: 구속에 비례해 짧게 한 번 '턱'(시각 st.t 기준이라 되감기·탐색에도 같음)
    if (st.spike && st.spike.age >= 0 && st.spike.age < 230 && st.spike.power > 0.2) { var hk = 1 - st.spike.age / 230; shake = Math.max(shake, (0.3 + 1.0 * st.spike.power) * hk * hk); }
    // 슬라이딩 착지 순간 살짝 흔들림
    Object.keys(st.players).forEach(function (id) { var sl = st.players[id].slide; if (sl && sl.age >= 0 && sl.age < 200) shake = Math.max(shake, 0.4 * (1 - sl.age / 200)); });
    if (st.dig && st.dig.age >= 0 && st.dig.age < 300) shake = Math.max(shake, 0.6 * (1 - st.dig.age / 300));
    if (st.killBlock && st.killBlock.age >= 0 && st.killBlock.age < 260) shake = Math.max(shake, 0.7 * (1 - st.killBlock.age / 260));
    if (st.sk && st.sk.sky) { // 스카이 스파이크: 타격과 착지에서 더 크게
      var skS = st.sk.sky, skLd = st.t - skS.a.landT;
      if (skS.d >= 0 && skS.d < 340) shake = Math.max(shake, 2.2 * (1 - skS.d / 340));
      if (skS.a.ground && skLd >= 0 && skLd < 460) shake = Math.max(shake, 2.8 * (1 - skLd / 460));  // (스카이 스파이크는 S급 액티브라 그대로)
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
    c.fillStyle = '#8FA0C2'; c.fillRect(nx - 1.5, ny - 7, 3, this.ground - ny + 7); // 기둥은 테이프 위로 살짝 솟음(네트 높이는 경기 기록 값)
    c.fillRect(nx - 3, ny - 8, 6, 2);
    c.globalAlpha = 0.5; c.fillRect(nx - 5, this.ground - s * 0.18, 10, s * 0.18); c.globalAlpha = 1; // 아랫단 띠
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
    }

    // 최후의 저항: 선수 뒤에 깔리는 붉은 오라
    if (st.sk && st.sk.ls) this.drawLastStand(st);
    // 선수
    Object.keys(st.players).forEach(function (id) {
      var p = st.players[id], a = p.act;
      if (st.sk && st.sk.sky && st.sk.sky.a.p === id && st.sk.sky.d > -430 && st.sk.sky.d < 380) self.drawSkyGhosts(p, st, st.sk.sky.d, GH_SKY);
      else if (st.sk && st.sk.zt && st.sk.zt.z.p === id && st.t > st.sk.zt.z.hitT - 160 && st.t < st.sk.zt.z.hitT + 380) self.drawSkyGhosts(p, st, st.t - st.sk.zt.z.hitT, GH_ZT);
      if (FX_V3 && a && a.action === 'serve' && a.serveType === 'spike' && a.d > -420 && a.d < 200) self.drawServeGhosts(p, st);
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
    if (st.impact && st.impact.ground && st.impact.age < BOOM_MS && st.impact.x >= 0 && st.impact.x <= court.length) this.drawKillBoom(st.impact); // 코트 안에 꽂힌 스파이크(득점) 폭발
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
      // v17 공 회전(시각 효과): 패널 이음선이 비행 시간에 비례해 돌아요. 플로터는 거의 안 돌고 좌우로 살짝 흔들려요.
      var bang = b.ang || 0;
      if (serveFly && st.serveFx.type === 'float') bang = 0.5 * Math.sin(st.serveFx.age / 70) + 0.15;
      else if (b.kind === 'toss') bang = 0;
      var br = s * 0.24, cs0 = Math.cos(bang), sn0 = Math.sin(bang);
      c.save(); c.translate(bx, by); c.rotate(bang); c.strokeStyle = 'rgba(11,18,32,0.5)'; c.lineWidth = Math.max(1, s * 0.04); c.lineCap = 'round';
      c.beginPath(); c.moveTo(-br, 0); c.lineTo(br, 0);
      c.moveTo(-br * 0.62, -br * 0.78); c.quadraticCurveTo(0, -br * 0.28, br * 0.62, -br * 0.78);
      c.moveTo(-br * 0.62, br * 0.78); c.quadraticCurveTo(0, br * 0.28, br * 0.62, br * 0.78);
      c.stroke();
      c.fillStyle = 'rgba(255,170,60,0.55)'; c.beginPath(); c.arc(br * 0.55, -br * 0.1, br * 0.17, 0, 6.3); c.fill(); // 한 점만 색을 줘서 도는 게 눈에 띄게
      c.restore();
    }

    // 스파이크 타격 이펙트(섬광·충격파·속도선)와 상단 중앙 구속 표시
    if (st.spike && st.spike.age >= 0) this.drawSpike(st);
    else if (st.serveFx) this.drawServeSpeed(st);

    // 리시브 정확도 배지
    if (st.dig) this.drawDig(st.dig, st);
    st.grades.forEach(function (g) { var p = st.players[g.p]; if (p && !(st.dig && st.dig.p === g.p)) self.drawGrade(p, g); });

    // 관통 표시: 선수 뒤쪽에 단계 색 작은 글자(상자 없음)
    st.effects.forEach(function (ef) {
      var p = st.players[ef.p]; if (!p || ef.age < 0) return;
      var stg = Math.max(1, Math.min(4, ef.stage)), col = SHIELD_COL[stg].main;
      var a = ef.age < 1400 ? 1 : Math.max(0, 1 - (ef.age - 1400) / 400);
      var fs = Math.max(9, Math.min(12, s * 0.3)), back = p.team === 0 ? -1 : 1; // 선수 뒤쪽(방어막 반대편)에 띄워 리시브 표시와 겹치지 않게
      var x = self.X(p.x + back * 1.5), y = self.Y(1.9 + Math.min(ef.age, 900) / 1800);
      c.save(); c.globalAlpha = a;
      tagText(c, x, y, stg >= 4 ? 'PIERCE MAX' : 'PIERCE ' + stg, { fs: fs, color: col });
      c.restore();
    });

    // 세터 페인트(판정과 무관한 연출). 기세·역전·전술은 위쪽 스코어보드 아래 한 줄로 옮겼어요(app.js).
    st.dumps.forEach(function (d) { var p = st.players[d.p]; if (p) self.drawDump(p, d); });

    // 초강력 스파이크 착지 이펙트(공·선수 위에 그림)
    if (st.impact && st.impact.mega) this.drawMegaImpact2(st.impact);

    // 경기를 끝내는 마지막 득점 직전만 슬로우 모션(스매시는 슬로우 대신 히트스탑 — Replay.displayT): 위아래 검은 띠 + FINAL POINT
    var slow = this.replay.slowBase(st.t);
    if (slow < 0.999) {
      var k = (1 - slow) / (1 - FINAL_SLOW.factor);
      c.save();
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      var vg = c.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.35, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.75);
      vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.55)');
      c.globalAlpha = k; c.fillStyle = vg; c.fillRect(0, 0, this.w, this.h);
      var bar = this.h * 0.085 * k;
      c.globalAlpha = 1; c.fillStyle = '#000';
      c.fillRect(0, 0, this.w, bar); c.fillRect(0, this.h - bar, this.w, bar);
      c.globalAlpha = k; c.fillStyle = '#fff'; font(c, Math.max(9, Math.min(12, s * 0.3)), 700); spaced(c, 3); c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText('FINAL POINT', 14, this.h - bar / 2); spaced(c, 0); c.textBaseline = 'alphabetic';
      c.restore();
    }
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.drawTension(st); c.restore();
    if (st.impact && st.impact.mega) this.drawMegaText(st.impact);
    if (st.dig && st.dig.age > 40) this.drawDigText(st.dig, st);
    if (st.killBlock && st.killBlock.age > 0) this.drawKillBlockText(st.killBlock, st);
    var cueOn = st.cue && !st.setFx;
    if (cueOn) { c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); this.drawCue(st.cue); c.restore(); }
    // 작전 타임만 가운데에 짧은 글자로(기세·역전 배너는 스코어보드 아래 한 줄로 대체)
    if (st.timeout && !st.setFx && !cueOn) this.drawTimeout(st.timeout, st.t - st.timeout.t);
    // 득점 섬광·세트 종료 띠(화면 기준, 흔들림·확대와 무관)
    if (st.pointFx || st.setFx) {
      c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (st.pointFx) this.drawPointFx(st.pointFx);
      if (st.setFx) this.drawSetFx(st.setFx);
      c.restore();
    }
    if (rt && rt.c) this.drawCutscene(rt); // 4스텝 컷신 { c: 컷신, u: 시작 뒤 경과 ms } — 재생 시계를 멈춘 동안 화면(app.js)이 실제 시간으로 넘겨줘요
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
    aurora_set: { main: '#4DFFC3', hi: '#E6FFF7', acc: '#3FB8FF' },
    tidal_dig: { main: '#3D8BFF', hi: '#DDF1FF', acc: '#38E0FF' },
    comet_spike: { main: '#FF8A3D', hi: '#FFF0D6', acc: '#FF3D5A' },
    hunter: { main: '#FF4D5E', hi: '#FFE3E6', acc: '#FF9AA5' },
    last_stand: { main: '#FF6A3D', hi: '#FFE0C2', acc: '#FFB347' },
    // v20 3스텝 액티브(가는 이름표 색)
    cannon: { main: '#FF5A1F', hi: '#FFF1D0', acc: '#FFC93D' },
    wall: { main: '#86A2FF', hi: '#F0F4FF', acc: '#5BE6FF' },
    server: { main: '#FFD84D', hi: '#FFF8D6', acc: '#FF8A3D' },
    iron: { main: '#8FA3B8', hi: '#EAF1F8', acc: '#5BC4FF' },
    sniper: { main: '#FF4D7A', hi: '#FFE3EC', acc: '#FFB0C8' },
    quick_combo: { main: '#5BE0FF', hi: '#E3F9FF', acc: '#B6FF5B' },
    hunt_set: { main: '#FF5A4D', hi: '#FFE5E2', acc: '#FFA38F' },
    iron_wall_dig: { main: '#9DB0C9', hi: '#F0F5FF', acc: '#FFB84D' },
    poacher: { main: '#E8503A', hi: '#FFE4DD', acc: '#7A2E24' },
    jump_serve_ace: { main: '#FFE14D', hi: '#FFFBD9', acc: '#4DD9FF' },
    hunt_exec: { main: '#E5242E', hi: '#FFE3C8', acc: '#FFB02E' }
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
    c.save(); c.globalAlpha = a;
    var r = tagText(c, x, y, text, { fs: fs, color: '#FFFFFF', weight: 700 }), w = r.w + fs * 2;
    if (step4) { // 글자 아래로 번지는 가는 빛줄(상자 없이)
      var ex = w * 0.5 + s * (0.3 + 0.9 * easeOut(age / 420)), lg = c.createLinearGradient(x - ex, y, x + ex, y);
      lg.addColorStop(0, colorA(pal.main, 0)); lg.addColorStop(0.3, colorA(pal.main, 0.55)); lg.addColorStop(0.7, colorA(pal.main, 0.55)); lg.addColorStop(1, colorA(pal.main, 0));
      c.fillStyle = lg;
    } else { c.fillStyle = colorA(pal.main, 0.7); }
    var ux = step4 ? ex : r.w * 0.5 + fs * 0.3; c.fillRect(x - ux, y + fs * 0.95, ux * 2, 1); // 스킬 색 밑줄
    c.restore(); spaced(c, 0);
  };

  // 4스텝 액티브 컷신(v18, 1.7초, 3박자): ① 빌드업 0~520 (어두워짐·레터박스 커짐·실루엣 등장·빛 모임)
  //   ② 피크 520~1250 (섬광·사선 빛 띠·굵은 영문/한글 이름·스킬별 시그니처·짧은 폭발) ③ 페이드 1250~1700 (레터박스 걷힘·잔상 꼬리).
  // 서버 시각 u(ms)만으로 그려져서 탐색·배속에도 같은 시각엔 같은 그림이에요. shadowBlur 없이 그라디언트·스프라이트·가산 합성만 써요.
  var CS_PEAK = 520, CS_FADE = 1250;
  Renderer.prototype.bust = function (c, cx, by, S, dir, key) {
    c.beginPath();
    c.ellipse(cx, by - 0.80 * S, 0.085 * S, 0.1 * S, 0, 0, 6.3);
    c.moveTo(cx - 0.34 * S, by); c.bezierCurveTo(cx - 0.34 * S, by - 0.46 * S, cx - 0.16 * S, by - 0.56 * S, cx - 0.05 * S, by - 0.61 * S);
    c.lineTo(cx + 0.05 * S, by - 0.61 * S); c.bezierCurveTo(cx + 0.16 * S, by - 0.56 * S, cx + 0.34 * S, by - 0.46 * S, cx + 0.34 * S, by);
    c.closePath(); c.fill();
    // 포즈(굵은 팔 선): 스카이 스파이크=한 팔 높이, 제로 템포=두 손 앞으로 튕김, 절대 방어=팔 교차,
    //   오로라 토스=두 팔 위로 받쳐 올림, 타이달 디그=낮게 모은 두 팔, 코메트 스파이크=뒤에서 크게 휘두른 한 팔,
    //   캐논 EX=포신처럼 앞으로 뻗은 팔, 철벽 블록=벌려 올린 팔, 헌터 토스=겨누는 토스 손, 철벽 디그=낮고 단단한 팔, 헌터 EX=급강하 찌르기
    var P = CS_POSE[key] || CS_POSE.absolute_guard;
    c.save(); c.lineCap = 'round'; c.lineWidth = 0.085 * S;
    for (var i = 0; i < P.length; i++) { var g = P[i]; c.beginPath(); c.moveTo(cx + dir * g[0] * S, by - g[1] * S); c.lineTo(cx + dir * g[2] * S, by - g[3] * S); c.stroke(); }
    c.restore();
  };
  var CS_POSE = {
    sky_spike: [[0.24, 0.50, 0.36, 1.0]],
    zero_tempo: [[0.26, 0.50, 0.36, 0.80], [0.18, 0.52, 0.27, 0.90]],
    absolute_guard: [[-0.22, 0.36, 0.2, 0.66], [0.22, 0.36, -0.2, 0.66]],
    aurora_set: [[-0.2, 0.5, -0.12, 1.0], [0.2, 0.5, 0.12, 1.0]],
    tidal_dig: [[0.14, 0.42, 0.34, 0.24], [0.24, 0.46, 0.4, 0.3]],
    comet_spike: [[-0.14, 0.52, -0.34, 0.94], [0.2, 0.5, 0.38, 0.74]],
    cannon: [[0.2, 0.46, 0.46, 0.56], [0.14, 0.4, 0.4, 0.5]], // 어깨 높이로 포신처럼 앞으로 뻗은 두 팔
    wall: [[-0.22, 0.5, -0.3, 1.02], [0.22, 0.5, 0.3, 1.02]], // 활짝 벌려 올린 블록 팔
    hunt_set: [[0.2, 0.52, 0.46, 0.86], [-0.2, 0.48, -0.12, 0.72]], // 앞으로 겨누는 토스 손 + 뒤 균형 팔
    iron_wall_dig: [[0.1, 0.38, 0.46, 0.18], [0.18, 0.42, 0.5, 0.24]], // 낮고 단단히 편 두 팔
    hunt_exec: [[0.22, 0.5, 0.5, 0.3], [-0.2, 0.5, -0.4, 0.82]] // 급강하 자세: 앞팔 아래로 찌르고 뒷팔 젖힘
  };
  // 스킬별 시그니처 레이어(가산 합성 상태에서 호출). layer 0 = 실루엣 뒤(배경 빛), 1 = 실루엣 앞.
  //   v = 피크 시작 뒤 ms, fa = 페이드 가중(0~1), (cx,cy) = 실루엣 가슴.
  Renderer.prototype.csSig = function (c, key, layer, u, cx, cy, S, dir, fa, pal) {
    var w = this.w, h = this.h, v = u - CS_PEAK, q = clamp(v / 760, 0, 1), i, j, a, x, y, n, g;
    if (v < -60 || fa <= 0.01) return;
    if (key === 'sky_spike') { // 수직 빛기둥 + 위로 솟는 빛줄
      if (layer !== 0) return;
      var cw = w * 0.075 * (0.35 + 0.65 * easeOut(v / 220)) * (1 - 0.35 * q), ca = fa * smooth(v / 90);
      g = c.createLinearGradient(cx - cw, 0, cx + cw, 0);
      g.addColorStop(0, colorA(pal.main, 0)); g.addColorStop(0.5, colorA(pal.main, 0.55 * ca)); g.addColorStop(1, colorA(pal.main, 0));
      c.fillStyle = g; c.globalAlpha = 1; c.fillRect(cx - cw, 0, cw * 2, h);
      cw *= 0.2; g = c.createLinearGradient(cx - cw, 0, cx + cw, 0);
      g.addColorStop(0, colorA('#FFFFFF', 0)); g.addColorStop(0.5, colorA('#FFFFFF', 0.9 * ca)); g.addColorStop(1, colorA('#FFFFFF', 0));
      c.fillStyle = g; c.fillRect(cx - cw, 0, cw * 2, h);
      glow(c, cx, h * 0.98, S * 0.55, pal.main, 0.8 * ca);
      for (i = 0; i < 14; i++) {
        x = cx + (rnd(i * 1.7) - 0.5) * w * 0.34; var ln = h * (0.18 + 0.32 * rnd(i + 3)), yh = h * 1.05 - (v * (0.0011 + 0.0012 * rnd(i + 9)) + rnd(i + 20) * 0.35) * h;
        if (yh < -ln || yh > h + ln) continue;
        taper(c, x, yh, x, yh + ln, 2.4, 0.6, i % 3 ? pal.hi : pal.acc, 0.85 * fa);
      }
    } else if (key === 'zero_tempo') { // 전기 균열선 + 시간이 늘어나는 고리
      if (layer !== 1) return;
      var fl = Math.floor(u / 45), ra = fa * smooth(v / 60);
      c.lineCap = 'round'; c.lineJoin = 'round';
      for (j = 0; j < 2; j++) {
        c.strokeStyle = j ? '#FFFFFF' : pal.acc; c.lineWidth = j ? 1 : 3.2;
        for (i = 0; i < 8; i++) {
          var an = i * 0.82 + 0.2 + rnd(i) * 0.4, r1 = S * (0.45 + 0.6 * rnd(i + 4)) * easeOut(v / 240);
          c.globalAlpha = ra * (j ? 0.95 : 0.35); bolt(c, cx, cy, cx + Math.cos(an) * r1 * 1.35, cy + Math.sin(an) * r1, fl * 3 + i, S * 0.04, 7);
        }
      }
      c.strokeStyle = pal.main; c.lineWidth = 1.2; c.globalAlpha = ra * 0.55;
      bolt(c, cx, cy, w * (dir > 0 ? 1.02 : -0.02), h * (0.15 + 0.7 * rnd(fl)), fl + 50, h * 0.05, 12);
      bolt(c, cx, cy, w * (dir > 0 ? 0.98 : 0.02), h * (0.15 + 0.7 * rnd(fl + 5)), fl + 70, h * 0.05, 12);
      for (i = 0; i < 3; i++) { // 시간이 늘어나는 타원 고리(가로로 늘어남) + 눈금
        var rk = easeOut((v - i * 90) / 640); if (rk <= 0) continue;
        var rr = S * (0.2 + 0.85 * rk), rot = v / 1400 * (i % 2 ? -1 : 1);
        c.globalAlpha = fa * (1 - rk * 0.65) * (i ? 0.5 : 0.9); c.strokeStyle = i === 1 ? pal.acc : pal.main; c.lineWidth = i ? 1.2 : 2;
        c.beginPath(); c.ellipse(cx, cy, rr * 1.7, rr * 0.8, 0, 0, 6.3); c.stroke();
        if (i === 0) { c.lineWidth = 1.4; c.beginPath(); for (j = 0; j < 16; j++) { var ta = j * 0.3927 + rot; c.moveTo(cx + Math.cos(ta) * rr * 1.7, cy + Math.sin(ta) * rr * 0.8); c.lineTo(cx + Math.cos(ta) * rr * 1.86, cy + Math.sin(ta) * rr * 0.88); } c.stroke(); }
      }
    } else if (key === 'absolute_guard') { // 수정 파편 껍질: 바깥에서 모여 몸을 감싸고 끝에서 흩어져요
      if (layer !== 1) return;
      var sh = easeOut((v + 160) / 360), bk = smooth((u - 1130) / 330); n = 12;
      c.lineJoin = 'round'; c.lineWidth = 1.4;
      for (i = 0; i < n; i++) {
        var a0 = i / n * 6.283 + rnd(i) * 0.3, co = Math.cos(a0), si = Math.sin(a0);
        var r = S * (0.4 + 0.07 * rnd(i + 2)) * (1 + (1 - sh) * 1.0 + bk * 0.7), L = S * (0.12 + 0.1 * rnd(i + 5)) * (1 + bk * 0.5), wd = L * 0.34;
        var bx = cx + co * r * 0.85, by = cy + si * r * 1.02, nx = -si, ny = co;
        c.beginPath(); c.moveTo(bx + co * L, by + si * L); c.lineTo(bx + nx * wd, by + ny * wd); c.lineTo(bx - co * L * 0.28, by - si * L * 0.28); c.lineTo(bx - nx * wd, by - ny * wd); c.closePath();
        c.globalAlpha = 0.2 * fa * sh * (1 - bk * 0.6); c.fillStyle = pal.hi; c.fill();
        c.globalAlpha = 0.85 * fa * sh * (1 - bk * 0.5); c.strokeStyle = i % 3 === 0 ? pal.acc : pal.main; c.stroke();
        c.globalAlpha = 0.6 * fa * sh * (1 - bk); c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; c.beginPath(); c.moveTo(bx, by); c.lineTo(bx + co * L, by + si * L); c.stroke(); c.lineWidth = 1.4;
      }
      c.globalAlpha = 0.5 * fa * sh * (1 - bk); c.strokeStyle = pal.hi; c.beginPath();
      for (i = 0; i <= 6; i++) { x = cx + Math.cos(i * 1.0472 + 0.5236) * S * 0.37 * (1 + (1 - sh) * 0.5); y = cy + Math.sin(i * 1.0472 + 0.5236) * S * 0.45 * (1 + (1 - sh) * 0.5); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
      c.stroke();
      glow(c, cx, cy, S * 0.7, pal.main, 0.25 * fa * sh);
    } else if (key === 'aurora_set') { // 오로라 리본 물결(시안·초록)
      if (layer !== 0) return;
      var rv = easeOut((u - 380) / 520), x0 = dir > 0 ? 0 : w * (1 - rv), x1 = dir > 0 ? w * rv : w, aa = fa * smooth((u - 380) / 260);
      if (rv <= 0.01) return;
      c.lineCap = 'round'; c.lineJoin = 'round'; n = 26;
      for (j = 0; j < 4; j++) {
        var by0 = h * (0.24 + 0.1 * j), amp = h * 0.065, col = j % 2 ? pal.acc : pal.main, ph = u / 380 * (j % 2 ? 1 : -1) + j * 1.7;
        c.strokeStyle = col;
        for (var pass = 0; pass < 3; pass++) {
          c.lineWidth = pass === 0 ? h * 0.1 : pass === 1 ? h * 0.04 : h * 0.012; c.globalAlpha = aa * (pass === 0 ? 0.09 : pass === 1 ? 0.2 : 0.7);
          c.beginPath();
          for (i = 0; i <= n; i++) { x = x0 + (x1 - x0) * i / n; var fx = x / w; y = by0 + amp * Math.sin(fx * (5 + j) + ph) + amp * 0.4 * Math.sin(fx * 11 - u / 260 + j); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
          c.stroke();
        }
      }
      for (i = 0; i < 12; i++) { var py = h * 0.95 - ((v * 0.0006 + rnd(i + 3)) % 1) * h * 0.8; glow(c, cx + (rnd(i) - 0.5) * S * 0.7 + Math.sin(v / 300 + i) * S * 0.06, py, S * 0.05 * (0.6 + rnd(i + 8)), i % 2 ? pal.hi : pal.main, 0.8 * aa); }
      glow(c, cx, cy - S * 0.42, S * 0.4, pal.main, 0.5 * aa);
    } else if (key === 'tidal_dig') { // 실루엣 아래를 쓸고 지나가는 푸른 물결 호
      if (layer !== 0) return;
      var wr = easeOut((u - 420) / 520), wa = fa * smooth((u - 420) / 220), wx0 = dir > 0 ? 0 : w * (1 - wr), wx1 = dir > 0 ? w * wr : w;
      if (wr <= 0.01) return;
      n = 24;
      // 물 몸통(아래로 갈수록 짙은 푸른빛)
      g = c.createLinearGradient(0, h * 0.72, 0, h);
      g.addColorStop(0, colorA(pal.main, 0)); g.addColorStop(0.35, colorA(pal.main, 0.3 * wa)); g.addColorStop(1, colorA(pal.acc, 0.5 * wa));
      c.fillStyle = g; c.globalAlpha = 1; c.beginPath(); c.moveTo(wx0, h);
      for (i = 0; i <= n; i++) { x = wx0 + (wx1 - wx0) * i / n; c.lineTo(x, h * 0.8 + h * 0.03 * Math.sin(x / w * 8 - dir * u / 230)); }
      c.lineTo(wx1, h); c.closePath(); c.fill();
      c.lineCap = 'round';
      for (j = 0; j < 4; j++) {
        c.strokeStyle = j % 2 ? pal.acc : pal.hi; c.lineWidth = j === 0 ? 3 : 1.6; c.globalAlpha = wa * (0.85 - j * 0.15); c.beginPath();
        for (i = 0; i <= n; i++) { x = wx0 + (wx1 - wx0) * i / n; y = h * (0.77 + 0.05 * j) + h * (0.03 + 0.006 * j) * Math.sin(x / w * (8 - j) - dir * u / (230 + 40 * j) + j); if (i) c.lineTo(x, y); else c.moveTo(x, y); }
        c.stroke();
      }
      for (j = 0; j < 3; j++) { // 실루엣을 감싸는 반원 호(바깥으로 번짐)
        var ak = easeOut((v - j * 110) / 620); if (ak <= 0) continue;
        c.strokeStyle = j === 1 ? pal.hi : pal.acc; c.lineWidth = 3 - j * 0.8; c.globalAlpha = fa * (1 - ak * 0.7);
        c.beginPath(); c.arc(cx, h * 1.04, S * (0.3 + 0.55 * ak + j * 0.1), 3.35, 6.07); c.stroke();
      }
      for (i = 0; i < 14; i++) { var dp = (v * 0.0011 + rnd(i + 2)) % 1, dxx = cx + (rnd(i) - 0.5) * S * 1.2 + (dp - 0.3) * dir * S * 0.3; glow(c, dxx, h * 0.84 - Math.sin(dp * 3.14) * S * (0.3 + 0.4 * rnd(i + 6)), S * 0.035 * (0.6 + rnd(i + 9)), i % 2 ? pal.hi : pal.acc, 0.9 * wa * (1 - dp * 0.5)); }
    } else if (key === 'comet_spike') { // 대각선으로 꼬리를 끄는 혜성 + 달아오른 열기
      if (layer === 0) { glow(c, cx, cy, S * 0.95, pal.acc, 0.3 * fa * smooth(v / 200 + 0.4)); glow(c, cx, cy - S * 0.1, S * 0.6, pal.main, 0.35 * fa * smooth(v / 200 + 0.4)); return; }
      var cp = easeOut(v / 650), hx0 = cx + dir * S * 0.2, hy0 = h * 0.02, hx1 = w * (dir > 0 ? 1.04 : -0.04), hy1 = h * 0.92;
      var hx = hx0 + (hx1 - hx0) * cp, hy = hy0 + (hy1 - hy0) * cp, tdx = hx0 - hx1, tdy = hy0 - hy1, tl = Math.sqrt(tdx * tdx + tdy * tdy); tdx /= tl; tdy /= tl;
      var tlen = S * (0.3 + 1.4 * Math.min(1, v / 200)) , ta2 = fa * smooth(v / 70) * (1 - smooth((v - 600) / 420));
      if (ta2 > 0.01) {
        taper(c, hx, hy, hx + tdx * tlen, hy + tdy * tlen, S * 0.34, S * 0.04, pal.acc, 0.4 * ta2);
        taper(c, hx, hy, hx + tdx * tlen, hy + tdy * tlen, S * 0.18, S * 0.02, pal.main, 0.75 * ta2);
        taper(c, hx, hy, hx + tdx * tlen * 0.8, hy + tdy * tlen * 0.8, S * 0.06, 1, '#FFFFFF', 0.95 * ta2);
        for (i = 0; i < 16; i++) { var f = rnd(i + 1), off = (rnd(i + 6) - 0.5) * S * 0.28 * f; glow(c, hx + tdx * tlen * f - tdy * off, hy + tdy * tlen * f + tdx * off, S * 0.04 * (1.2 - f), i % 3 ? pal.main : pal.hi, 0.9 * ta2 * (1 - f)); }
        glow(c, hx, hy, S * 0.7, pal.main, 0.85 * ta2); glow(c, hx, hy, S * 0.28, '#FFFFFF', ta2);
      }
    } else if (key === 'cannon') { // 캐논 EX: 총구 불꽃 고리 + 충격 원뿔 + 묵직한 포탄 줄기, 3번 끊어 쏘는 3충전
      var mx = cx + dir * S * 0.46, my = cy + S * 0.02;
      if (layer === 0) {
        var cka = fa * smooth(v / 70) * (1 - 0.5 * q), cl = w * 1.1 * easeOut(v / 260), cwd = h * 0.34 * easeOut(v / 300), cxe = mx + dir * cl;
        if (cl < 2) return;
        g = c.createLinearGradient(mx, 0, cxe, 0);
        g.addColorStop(0, colorA(pal.hi, 0.6 * cka)); g.addColorStop(0.35, colorA(pal.main, 0.32 * cka)); g.addColorStop(1, colorA(pal.main, 0));
        c.fillStyle = g; c.globalAlpha = 1; c.beginPath(); c.moveTo(mx, my - S * 0.03); c.lineTo(cxe, my - cwd); c.lineTo(cxe, my + cwd); c.lineTo(mx, my + S * 0.03); c.closePath(); c.fill();
        c.strokeStyle = pal.acc; c.lineWidth = 1; c.globalAlpha = 0.5 * cka; c.beginPath(); c.moveTo(mx, my); c.lineTo(cxe, my - cwd); c.moveTo(mx, my); c.lineTo(cxe, my + cwd); c.stroke();
        glow(c, mx, my, S * 0.5, pal.main, 0.5 * cka);
        return;
      }
      for (j = 0; j < 3; j++) { // 충전 점 3개가 차례로 켜져요
        glow(c, cx + (j - 1) * S * 0.14, cy - S * 0.62, S * 0.055, j === 2 ? pal.hi : pal.acc, fa * (0.2 + 0.8 * smooth((v - j * 210) / 60)));
      }
      for (j = 0; j < 3; j++) { // 3번의 발사 맥동
        var pv = v - j * 210; if (pv < 0 || pv > 760) continue;
        var pk = easeOut(pv / 420), pa = fa * (1 - clamp(pv / 520, 0, 1)), py = my + (j - 1) * S * 0.05;
        glow(c, mx, py, S * (0.55 - 0.25 * pk), pal.main, 0.9 * pa);
        if (pa > 0.01) {
          c.strokeStyle = j % 2 ? pal.hi : pal.acc; c.lineWidth = 3 * (1 - pk) + 1; c.globalAlpha = pa;
          c.beginPath(); c.ellipse(mx, py, S * (0.05 + 0.2 * pk), S * (0.08 + 0.4 * pk), 0, 0, 6.3); c.stroke();
          c.strokeStyle = pal.main; c.lineWidth = 1.2; c.globalAlpha = pa * 0.6; c.beginPath(); c.ellipse(mx, py, S * (0.08 + 0.34 * pk), S * (0.12 + 0.62 * pk), 0, 0, 6.3); c.stroke();
        }
        var sp = easeOut(pv / 360), sa = fa * (1 - smooth((pv - 300) / 200));
        if (sa > 0.01) {
          var hx2 = mx + dir * w * 1.05 * sp, tl2 = S * (0.5 + 0.7 * sp);
          taper(c, hx2, py, hx2 - dir * tl2, py, S * 0.13, S * 0.02, pal.main, 0.85 * sa);
          taper(c, hx2, py, hx2 - dir * tl2 * 0.8, py, S * 0.05, 1, '#FFFFFF', sa);
          glow(c, hx2, py, S * 0.3, pal.acc, 0.9 * sa); glow(c, hx2, py, S * 0.12, '#FFFFFF', sa);
        }
      }
    } else if (key === 'wall') { // 철벽 블록: 반투명한 높은 벽이 솟아오르고 벽돌·판 이음선과 방패 반짝임
      var wx = cx + dir * S * 0.58, ww = S * 0.36, wrise = easeOut((v + 60) / 300), wh = h * 1.05 * wrise, wtop = h - wh;
      if (wrise <= 0.01) return;
      if (layer === 0) { glow(c, wx, h * 0.62, S * 0.85, pal.main, 0.3 * fa * wrise); return; }
      var wa2 = fa * smooth((v + 60) / 100), wl = wx - ww / 2, bh = h * 0.09;
      g = c.createLinearGradient(wl, 0, wl + ww, 0);
      g.addColorStop(0, colorA(pal.main, 0.5 * wa2)); g.addColorStop(0.5, colorA(pal.main, 0.16 * wa2)); g.addColorStop(1, colorA(pal.main, 0.5 * wa2));
      c.fillStyle = g; c.globalAlpha = 1; c.fillRect(wl, wtop, ww, wh);
      c.lineWidth = 1; c.strokeStyle = pal.hi; c.globalAlpha = 0.45 * wa2; c.beginPath();
      for (i = 0; i * bh < wh; i++) {
        y = h - i * bh; c.moveTo(wl, y); c.lineTo(wl + ww, y);
        x = wx + (i % 2 ? 0.22 : -0.22) * ww; c.moveTo(x, y); c.lineTo(x, Math.max(wtop, y - bh));
      }
      c.stroke();
      c.lineWidth = 2; c.globalAlpha = 0.85 * wa2; c.beginPath(); c.moveTo(wl, h); c.lineTo(wl, wtop); c.moveTo(wl + ww, h); c.lineTo(wl + ww, wtop); c.stroke();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 3; c.globalAlpha = wa2; c.beginPath(); c.moveTo(wl - ww * 0.04, wtop); c.lineTo(wl + ww * 1.04, wtop); c.stroke();
      c.save(); c.beginPath(); c.rect(wl, wtop, ww, wh); c.clip(); // 벽 위를 훑는 사선 반사광
      var sw = ((v / 780) % 1.5) - 0.25;
      for (j = 0; j < 2; j++) { var sy = h * (1.1 - (sw + j * 0.7) * 1.3); taper(c, wl - ww * 0.2, sy + ww * 0.6, wl + ww * 1.2, sy - ww * 0.4, ww * 0.3, ww * 0.1, pal.hi, 0.5 * wa2); }
      c.restore();
      for (i = 0; i < 5; i++) { // 방패 반짝임(십자 별)
        var gx = wx + (rnd(i + 3) - 0.5) * ww * 0.8, gy = wtop + h * (0.15 + 0.7 * rnd(i + 9)), tw2 = clamp(Math.sin((v + i * 190) / 150), 0, 1) * wa2;
        if (gy > h || tw2 <= 0.02) continue;
        glow(c, gx, gy, S * 0.07, pal.acc, tw2);
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; c.globalAlpha = tw2; c.beginPath(); c.moveTo(gx - S * 0.08 * tw2, gy); c.lineTo(gx + S * 0.08 * tw2, gy); c.moveTo(gx, gy - S * 0.08 * tw2); c.lineTo(gx, gy + S * 0.08 * tw2); c.stroke();
      }
    } else if (key === 'hunt_set') { // 헌터 토스: 조준경이 상대 쪽에 조여 락온 + 가는 붉은 추적선 + 토스 호 궤적
      var tx = w * (dir > 0 ? 0.76 : 0.24), ty = h * 0.42, hx3 = cx + dir * S * 0.46, hy3 = h * 1.02 - S * 0.86, lk = easeOut((v - 40) / 340);
      if (layer === 0) { glow(c, tx, ty, S * 0.7, pal.main, 0.28 * fa * lk); return; }
      var rr2 = S * (0.16 + 0.5 * (1 - lk)), rot2 = (1 - lk) * 2.2;
      c.lineCap = 'round';
      for (i = 0; i < 5; i++) { // 추적선(점점 뻗어서 목표에 모여요)
        var e2 = easeOut((v - 20 - i * 40) / 300); if (e2 <= 0) continue;
        var sx2 = cx + dir * S * 0.3, sy2 = hy3 + (i - 2) * S * 0.14;
        c.strokeStyle = i === 2 ? pal.hi : pal.main; c.lineWidth = i === 2 ? 1.4 : 1; c.globalAlpha = fa * (i === 2 ? 0.85 : 0.4);
        c.beginPath(); c.moveTo(sx2, sy2); c.lineTo(sx2 + (tx - sx2) * e2, sy2 + (ty - sy2) * e2); c.stroke();
      }
      c.strokeStyle = pal.main; c.lineWidth = 2; c.globalAlpha = fa * lk; c.beginPath(); c.arc(tx, ty, rr2, 0, 6.3); c.stroke();
      c.lineWidth = 1; c.strokeStyle = pal.hi; c.globalAlpha = fa * lk * 0.8; c.beginPath(); c.arc(tx, ty, rr2 * 0.55, 0, 6.3);
      for (i = 0; i < 4; i++) { var ta3 = rot2 + i * 1.5708; c.moveTo(tx + Math.cos(ta3) * rr2 * 0.7, ty + Math.sin(ta3) * rr2 * 0.7); c.lineTo(tx + Math.cos(ta3) * rr2 * 1.4, ty + Math.sin(ta3) * rr2 * 1.4); }
      c.stroke();
      glow(c, tx, ty, S * 0.07, '#FFFFFF', fa * lk);
      if (v > 380) { var lp = easeOut((v - 380) / 300); c.strokeStyle = pal.hi; c.lineWidth = 2 * (1 - lp) + 0.5; c.globalAlpha = fa * (1 - lp); c.beginPath(); c.arc(tx, ty, rr2 * (1 + 1.2 * lp), 0, 6.3); c.stroke(); }
      // 토스 호: 헌터 손에서 목표로 위로 휘는 곡선을 따라 가는 빛 꼬리
      var ps = easeOut((v - 120) / 520), cqx = (hx3 + tx) / 2, cqy = Math.min(hy3, ty) - h * 0.32;
      for (i = 0; i < 14; i++) {
        var s0 = ps - i * 0.035; if (s0 <= 0) break; var s1 = ps - (i + 1) * 0.035; if (s1 < 0) s1 = 0;
        var m0 = 1 - s0, m1 = 1 - s1;
        c.strokeStyle = i % 2 ? pal.acc : pal.main; c.lineWidth = 3.2 * (1 - i / 14) + 0.6; c.globalAlpha = fa * (1 - i / 14) * 0.9;
        c.beginPath(); c.moveTo(m0 * m0 * hx3 + 2 * m0 * s0 * cqx + s0 * s0 * tx, m0 * m0 * hy3 + 2 * m0 * s0 * cqy + s0 * s0 * ty);
        c.lineTo(m1 * m1 * hx3 + 2 * m1 * s1 * cqx + s1 * s1 * tx, m1 * m1 * hy3 + 2 * m1 * s1 * cqy + s1 * s1 * ty); c.stroke();
      }
      if (ps > 0.01) { m0 = 1 - ps; glow(c, m0 * m0 * hx3 + 2 * m0 * ps * cqx + ps * ps * tx, m0 * m0 * hy3 + 2 * m0 * ps * cqy + ps * ps * ty, S * 0.16, pal.main, fa * (1 - smooth((v - 700) / 200))); }
    } else if (key === 'iron_wall_dig') { // 철골 판 껍질 돔이 몸을 감싸고, 바닥에서 동심 파문 + 철 부딪히는 불꽃
      var gy2 = h * 0.965, rk0;
      if (layer === 0) {
        for (j = 0; j < 3; j++) { // 바닥 파문(납작한 동심 타원)
          rk0 = easeOut((v - j * 130) / 640); if (rk0 <= 0) continue;
          var rx0 = S * (0.25 + 0.95 * rk0);
          c.strokeStyle = j === 1 ? pal.acc : pal.hi; c.lineWidth = 3 - j * 0.8; c.globalAlpha = fa * (1 - rk0 * 0.8) * 0.9;
          c.beginPath(); c.ellipse(cx, gy2, rx0, rx0 * 0.14, 0, 0, 6.3); c.stroke();
        }
        c.save(); c.translate(cx, gy2); c.scale(1, 0.2); glow(c, 0, 0, S * 0.9, pal.hi, 0.35 * fa * smooth(v / 160)); c.restore();
        return;
      }
      var ncp = 9, rxO = S * 0.52, ryO = S * 0.68, by2 = h * 1.02;
      c.lineJoin = 'round';
      for (j = 0; j < 2; j++) { // 바깥·안쪽 두 겹 판
        var fo = j ? 0.8 : 1, fi = j ? 0.62 : 0.8;
        for (i = 0; i < ncp; i++) {
          var asm = easeOut((v + 160 - i * 28 - j * 60) / 280); if (asm <= 0) continue;
          var sc = 1 + (1 - asm) * 0.9, a0 = 3.1416 + (i + (j ? 0.5 : 0)) * 3.1416 / ncp + 0.03, a1 = a0 + 3.1416 / ncp - 0.06;
          if (a1 > 6.2832) continue;
          c.beginPath(); c.ellipse(cx, by2, rxO * fo * sc, ryO * fo * sc, 0, a0, a1); c.ellipse(cx, by2, rxO * fi * sc, ryO * fi * sc, 0, a1, a0, true); c.closePath();
          c.globalAlpha = fa * asm * 0.3; c.fillStyle = i % 2 ? pal.main : pal.hi; c.fill();
          c.globalAlpha = fa * asm * 0.85; c.strokeStyle = pal.hi; c.lineWidth = 1.4; c.stroke();
          var am = (a0 + a1) / 2; c.globalAlpha = fa * asm; c.fillStyle = '#FFFFFF';
          c.fillRect(cx + Math.cos(am) * rxO * (fo + fi) / 2 * sc - 1.5, by2 + Math.sin(am) * ryO * (fo + fi) / 2 * sc - 1.5, 3, 3);
        }
      }
      if (v < 260) { // 철 부딪히는 '쨍' 섬광 + 불꽃
        var ck = clamp(v / 260, 0, 1), cfa = fa * (1 - ck);
        glow(c, cx, by2 - ryO, S * 0.45, '#FFFFFF', 0.9 * cfa); glow(c, cx, by2 - ryO, S * 0.8, pal.acc, 0.5 * cfa);
        c.strokeStyle = pal.acc; c.lineWidth = 1.2; c.globalAlpha = cfa; c.beginPath();
        for (i = 0; i < 9; i++) ray(c, cx, by2 - ryO, 3.6 + i * 0.28 + rnd(i) * 0.2, S * 0.1, S * (0.22 + 0.5 * ck * (0.5 + rnd(i + 4))));
        c.stroke();
      }
    } else if (key === 'hunt_exec') { // 헌터 EX: 포식자의 눈 + 조준 → 급강하 일격 사선 베기(적·황)
      var ex1 = w * (dir > 0 ? 0.12 : 0.88), ey1 = h * 0.06, ex2 = w * (dir > 0 ? 0.9 : 0.1), ey2 = h * 0.96;
      var tgx = ex2, tgy = ey2, eye = smooth(v / 80) * (1 - smooth((v - 250) / 140));
      if (layer === 0) { glow(c, tgx, tgy, S * 0.9, pal.main, 0.22 * fa * smooth((v - 40) / 160)); return; }
      if (eye > 0.01) { // 가늘게 째진 한 쌍의 눈
        var ecx = w * 0.5 + dir * w * 0.06, ecy = h * 0.3, ew = w * 0.055, eh = h * 0.045 * (0.6 + 0.4 * eye);
        for (j = -1; j <= 1; j += 2) {
          x = ecx + j * w * 0.07; c.beginPath(); c.moveTo(x - ew, ecy + j * dir * eh * 0.5); c.quadraticCurveTo(x, ecy - eh * 1.6, x + ew, ecy - j * dir * eh * 0.5); c.quadraticCurveTo(x, ecy + eh * 0.9, x - ew, ecy + j * dir * eh * 0.5); c.closePath();
          c.globalAlpha = fa * eye * 0.9; c.fillStyle = pal.acc; c.fill(); c.strokeStyle = pal.main; c.lineWidth = 1.5; c.stroke();
          c.fillStyle = '#FFFFFF'; c.globalAlpha = fa * eye; c.fillRect(x - 1.2, ecy - eh * 0.7, 2.4, eh * 1.3);
          glow(c, x, ecy, S * 0.22, pal.main, 0.55 * fa * eye);
        }
      }
      var cl2 = easeOut((v - 60) / 220) * (1 - smooth((v - 300) / 120)); // 급강하 직전 조준
      if (cl2 > 0.01) {
        var cr = S * (0.14 + 0.34 * (1 - cl2)); c.strokeStyle = pal.main; c.lineWidth = 2; c.globalAlpha = fa * cl2; c.beginPath(); c.arc(tgx, tgy, cr, 0, 6.3);
        for (i = 0; i < 4; i++) { var ta4 = i * 1.5708 + 0.785; c.moveTo(tgx + Math.cos(ta4) * cr * 0.5, tgy + Math.sin(ta4) * cr * 0.5); c.lineTo(tgx + Math.cos(ta4) * cr * 1.5, tgy + Math.sin(ta4) * cr * 1.5); }
        c.stroke();
      }
      var sl = easeOut((v - 260) / 240), sla = fa * (1 - smooth((v - 560) / 420));
      if (sl > 0.01 && sla > 0.01) { // 대각선 베기 3줄(발톱) + 머리의 섬광
        var shx = ex1 + (ex2 - ex1) * sl, shy = ey1 + (ey2 - ey1) * sl;
        for (j = -1; j <= 1; j++) {
          var ox = j * S * 0.12 * dir, oy = j * S * 0.03;
          taper(c, shx + ox, shy + oy, ex1 + ox, ey1 + oy, j ? S * 0.07 : S * 0.2, 1, j ? pal.acc : pal.main, (j ? 0.7 : 0.9) * sla);
        }
        taper(c, shx, shy, ex1, ey1, S * 0.05, 1, '#FFFFFF', sla);
        glow(c, shx, shy, S * 0.4, pal.acc, 0.9 * sla); glow(c, shx, shy, S * 0.16, '#FFFFFF', sla);
        if (v > 480) { // 적중: 사방으로 튀는 붉은 빛살
          var ik = easeOut((v - 480) / 380); c.strokeStyle = pal.acc; c.lineWidth = 1.4; c.globalAlpha = sla * (1 - ik); c.beginPath();
          for (i = 0; i < 10; i++) ray(c, tgx, tgy, 3.6 + i * 0.3 + rnd(i) * 0.2, S * 0.1 * ik, S * (0.2 + 0.7 * ik * (0.5 + rnd(i + 2))));
          c.stroke(); glow(c, tgx, tgy, S * 0.6 * (0.5 + ik), pal.main, 0.7 * sla * (1 - ik));
        }
      }
    }
  };
  Renderer.prototype.drawCutscene = function (cs) {
    var c = this.ctx, w = this.w, h = this.h, u = cs.u, k = cs.c, dir = k.team === 0 ? 1 : -1, pal = SK_PAL[k.key] || SK_PAL.hunter;
    var env = smooth(u / 260) * (1 - smooth((u - 1320) / 380)); if (env <= 0.002) return;
    var en = SKILL_EN[k.key] || '', ko = k.label || '', i, a;
    var pk = u - CS_PEAK, fd = smooth((u - CS_FADE) / 450), fa = 1 - fd; // 피크 이후 시간, 페이드 진행
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // ① 어둡게 + (피크 진입 순간) 섬광
    c.fillStyle = 'rgba(3,6,12,' + (0.64 * env).toFixed(3) + ')'; c.fillRect(0, 0, w, h);
    if (pk > -20 && pk < 130) { c.fillStyle = 'rgba(255,255,255,' + (0.5 * (1 - clamp((pk + 20) / 150, 0, 1)) * smooth((pk + 20) / 30)).toFixed(3) + ')'; c.fillRect(0, 0, w, h); }
    // 선수 실루엣: 발동 쪽에서 밀려 들어오고, 페이드 구간엔 앞으로 쏠리며 잔상 꼬리를 남겨요
    var S = h * 0.92, cx = w * (dir > 0 ? 0.2 : 0.8) - dir * w * 0.09 * (1 - easeOut(u / 520)) + dir * w * 0.02 * (u / CS_LEN) + dir * w * 0.07 * fd;
    var cy = h * 1.02 - S * 0.58, gEnv = smooth(u / 260) * (1 - smooth((u - 1450) / 250));
    c.save(); c.globalCompositeOperation = 'lighter';
    this.csSig(c, k.key, 0, u, cx, cy, S, dir, fa, pal);
    for (i = 4; i >= 1; i--) { c.globalAlpha = gEnv * (i === 1 ? 0.2 : 0.12 / (i - 0.5)); c.fillStyle = c.strokeStyle = i % 2 ? pal.main : pal.acc; this.bust(c, cx - dir * (w * 0.032 * i + w * 0.075 * i * fd), h * 1.02, S, dir, k.key); }
    c.restore();
    // 윤곽 빛(shadowBlur 대신 살짝 큰 실루엣을 옅게 한 번 더)
    c.globalAlpha = env * (0.5 + 0.3 * smooth(pk / 120) * fa); c.fillStyle = c.strokeStyle = pal.hi;
    this.bust(c, cx, h * 1.02 + S * 0.012, S * 1.025, dir, k.key);
    c.globalAlpha = env * 0.96; c.fillStyle = c.strokeStyle = '#070B15';
    this.bust(c, cx, h * 1.02, S, dir, k.key);
    c.globalAlpha = 1;
    c.save(); c.globalCompositeOperation = 'lighter';
    // 빌드업: 사방의 빛이 가슴으로 모여들며 커지고, 피크에서 폭발
    if (u < CS_PEAK + 40) {
      var gk = smooth(u / CS_PEAK);
      glow(c, cx, cy, S * (0.08 + 0.4 * gk), pal.main, 0.5 + 0.4 * gk); glow(c, cx, cy, S * (0.03 + 0.12 * gk), '#FFFFFF', gk);
      for (i = 0; i < 18; i++) {
        var gp = clamp((u - rnd(i + 7) * 160) / 360, 0, 1), an0 = rnd(i) * 6.283, r0 = S * (0.5 + 0.5 * rnd(i + 3)), rr = r0 * (1 - gp * gp);
        glow(c, cx + Math.cos(an0) * rr * 1.1, cy + Math.sin(an0) * rr * 0.9, S * (0.025 + 0.03 * rnd(i + 5)), i % 3 ? pal.main : pal.hi, Math.sin(Math.PI * gp) * 0.95);
      }
      c.globalAlpha = 0.5 * gk * (1 - smooth((u - CS_PEAK) / 40)); c.strokeStyle = pal.hi; c.lineWidth = 1; c.beginPath();
      for (i = 0; i < 10; i++) ray(c, cx, cy, i * 0.628 + 0.3, S * (0.9 - 0.7 * gk), S * (1.0 - 0.6 * gk)); c.stroke();
    }
    // 피크의 짧은 폭발: 고리 + 방사 빛살 + 날아가는 불똥(스킬 색)
    if (pk > 0 && pk < 700) {
      var bk = easeOut(pk / 460), ba = 1 - clamp(pk / 700, 0, 1);
      c.globalAlpha = ba * 0.9; c.strokeStyle = pal.hi; c.lineWidth = 2.2 * ba + 0.6; c.beginPath(); c.arc(cx, cy, S * (0.1 + 0.9 * bk), 0, 6.3); c.stroke();
      c.globalAlpha = ba * 0.5; c.strokeStyle = pal.main; c.lineWidth = 1.2; c.beginPath(); c.arc(cx, cy, S * (0.05 + 1.25 * bk), 0, 6.3); c.stroke();
      c.globalAlpha = ba * 0.85; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; c.beginPath();
      for (i = 0; i < 12; i++) ray(c, cx, cy, i * 0.5236 + rnd(i) * 0.3, S * (0.15 + 0.5 * bk), S * (0.3 + 1.0 * bk * (0.6 + 0.4 * rnd(i + 2)))); c.stroke();
      for (i = 0; i < 20; i++) { var pa = rnd(i + 11) * 6.283, pd = S * (0.2 + 1.0 * rnd(i + 13)) * bk; glow(c, cx + Math.cos(pa) * pd * 1.2, cy + Math.sin(pa) * pd * 0.9 + pk * pk * S * 0.0000004, S * (0.02 + 0.03 * rnd(i + 17)) * (1.1 - bk * 0.5), i % 2 ? pal.main : pal.acc, ba); }
    }
    this.csSig(c, k.key, 1, u, cx, cy, S, dir, fa, pal);
    c.restore();
    // ② 사선 빛 띠: 피크에서 발동 쪽 → 반대쪽으로 한 번 스침(가산 합성) + 가는 보조선
    var u2 = u - 480, p = easeOut(u2 / 640), band = Math.sin(Math.PI * clamp(u2 / 700, 0, 1));
    if (band > 0.01) {
      var bw = w * 0.22, bx = (dir > 0 ? -0.25 : 1.25) * w + (dir > 0 ? 1.5 : -1.5) * w * p, sk = h * 0.32 * dir;
      c.save(); c.globalCompositeOperation = 'lighter';
      [[bw, 0.8, pal.hi], [bw * 0.12, 1, '#FFFFFF'], [bw * 0.05, 0.9, pal.main]].forEach(function (b, j) {
        var off = j === 2 ? bw * 0.5 * dir : 0, x0 = bx + off - b[0] / 2, g = c.createLinearGradient(x0, 0, x0 + b[0], 0);
        g.addColorStop(0, colorA(b[2], 0)); g.addColorStop(0.5, colorA(b[2], b[1] * band)); g.addColorStop(1, colorA(b[2], 0));
        c.fillStyle = g; c.beginPath(); c.moveTo(x0 + sk, 0); c.lineTo(x0 + b[0] + sk, 0); c.lineTo(x0 + b[0] - sk, h); c.lineTo(x0 - sk, h); c.closePath(); c.fill();
      });
      c.restore();
    }
    // 레터박스: 빌드업에 커지고 ③ 페이드에서 걷혀요
    var bar = h * 0.1 * smooth(u / 440) * (1 - smooth((u - 1300) / 400));
    c.fillStyle = '#000'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    // 이름: 피크에서 쾅 하고 들어와(살짝 크게 → 제 크기) 발동 쪽에서 닦여 나와요. 영문은 굵게 기울여서, 한글은 아래에 작게. 상자 없음.
    var nu = u - CS_PEAK + 40, rv = easeOut(nu / 340), na = smooth(nu / 110) * (1 - smooth((u - 1350) / 300));
    if (na > 0.01) {
      var fs = Math.min(h * 0.3, 124), tx = w * 0.5 + dir * w * 0.05 + dir * (1 - rv) * w * 0.1, ty = h * 0.5, sc = 1 + 0.16 * (1 - easeOut(nu / 280));
      font(c, fs, 900); spaced(c, fs * 0.05);
      var tw = c.measureText(en).width;
      if (tw > w * 0.76) { fs *= w * 0.76 / tw; font(c, fs, 900); spaced(c, fs * 0.05); tw = c.measureText(en).width; }
      c.save();
      c.beginPath(); c.rect(dir > 0 ? 0 : w * (1 - rv), 0, w * rv, h); c.clip();
      c.globalAlpha = na; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.translate(tx, ty); c.transform(1, 0, -0.16, 1, 0, 0); c.scale(sc, sc);
      // 글자 빛(shadowBlur 대신 색 글자를 비켜 가산 합성으로 깔고 흰 글자를 올려요)
      c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = colorA(pal.main, 0.4 * na);
      var gd = Math.max(1.5, fs * 0.045); c.fillText(en, -gd, 0); c.fillText(en, gd, 0); c.fillStyle = colorA(pal.acc, 0.25 * na); c.fillText(en, 0, -gd * 1.5);
      c.restore();
      c.fillStyle = '#FFFFFF'; c.fillText(en, 0, 0);
      // 빛줄: 글자 아래 굵은 선 + 양옆으로 길게 뻗는 가는 선
      var ux = fs * 0.62, lw = Math.max(2, fs * 0.04);
      c.fillStyle = colorA(pal.main, 0.95); c.fillRect(-tw / 2, ux, tw * rv, lw);
      c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = colorA(pal.hi, 0.6 * na);
      c.fillRect(-tw / 2 - w * 0.12 * rv, ux + lw * 0.2, tw + w * 0.24 * rv, 1); c.fillRect(-tw / 2 - w * 0.08 * rv, -fs * 0.62, tw + w * 0.16 * rv, 1); c.restore();
      var kf = Math.max(11, fs * 0.38); font(c, kf, 700); spaced(c, kf * 0.32);
      c.fillStyle = colorA(pal.hi, 0.95); c.fillText(ko, 0, ux + kf * 1.3);
      c.restore(); spaced(c, 0);
    }
    c.restore();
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
      tagText(c, mx2, 52, a.h + ' m', { fs: Math.max(9, Math.min(12, s * 0.3)), color: SKY_COL.gold, dot: SKY_COL.gold });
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
    tagText(c, 0, 0, 'DOWN', { fs: Math.max(9, Math.min(12, s * 0.3)), color: '#FF6B81', solid: true, ink: '#0B1220', glow: 0.8 });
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
    var label = d.block === 'stuff' ? 'KILL BLOCK' : d.block === 'soft' ? '블록' : d.block === 'out' ? '블록 아웃' : '페인트';
    if (d.block === 'out') col = this.th[1 - p.team].glow;
    tagText(c, 0, 0, label, { fs: Math.max(9, Math.min(12, s * 0.3)), color: col });
    c.restore();
  };

  // 작전 타임: 가운데에 짧은 글자 한 줄(팀 색 얇은 밑줄). 기세·역전·전술은 위쪽 스코어보드 아래 한 줄(app.js)로 보여 줘요.
  Renderer.prototype.drawTimeout = function (to, age) {
    var c = this.ctx, s = this.s, col = this.th[to.team].glow;
    var a = age < 180 ? age / 180 : 1 - Math.max(0, age - (TIMEOUT_MS - 500)) / 500;
    a = Math.max(0, Math.min(1, a));
    if (a <= 0.01) return;
    if (this.compact()) return this.miniPill('TIME OUT', col, a, 1, 1);
    var fs = Math.max(12, Math.min(18, s * 0.5)), cy = this.bannerY(0.42, 104);
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = a;
    var r = tagText(c, this.w / 2, cy, 'TIME OUT', { fs: fs, color: '#FFFFFF', weight: 700 });
    var lw = (r.w + fs * 2) * smooth(age / 300);
    c.fillStyle = col; c.fillRect(this.w / 2 - lw / 2, cy + fs * 0.95, lw, 2);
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
    var fs = Math.max(10, Math.min(15, s * 0.36)), lh = fs * 2.1, pad = fs * 1.1, head = fs * 0.6;
    var bw = Math.min(this.w - 20, Math.max(fs * 22, 260)), bh = head + rows.length * lh + pad * 0.6;
    var bx = (this.w - bw) / 2, by = Math.max(76, Math.min(this.h * 0.22, this.h - bh - 8));
    // 둥근 상자 대신 위아래로 번지는 어두운 띠 위에 표처럼 정리
    var sg = c.createLinearGradient(0, by - pad, 0, by + bh + pad);
    sg.addColorStop(0, 'rgba(6,10,20,0)'); sg.addColorStop(0.18, 'rgba(6,10,20,0.78)'); sg.addColorStop(0.82, 'rgba(6,10,20,0.78)'); sg.addColorStop(1, 'rgba(6,10,20,0)');
    c.fillStyle = sg; c.fillRect(0, by - pad, this.w, bh + pad * 2);
    c.textBaseline = 'middle'; c.textAlign = 'left';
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
      for (var j = 0; j < (g.grade === 'perfect' || g.grade === 'good' ? 3 : 0); j++) { // 빛 조각(짧은 선)
        var ang = (face > 0 ? 0 : Math.PI) + (rnd(j + String(g.p).length * 7) - 0.5) * 2.0, r0 = s * (0.3 + 0.9 * e), r1 = r0 + s * 0.35 * (1 - k);
        c.globalAlpha = 1 - k; c.lineWidth = Math.max(1.5, s * 0.07);
        c.beginPath(); c.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0); c.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1); c.stroke();
      }
      c.globalAlpha = (1 - k) * 0.6; c.lineWidth = 1.2; c.shadowBlur = 6; // 발밑 물결
      c.beginPath(); c.ellipse(x, this.ground + 1, s * (0.5 + 1.2 * e), s * (0.08 + 0.12 * e), 0, 0, 6.3); c.stroke();
      c.shadowBlur = 0; c.lineCap = 'butt'; c.globalCompositeOperation = 'source-over';
    }
    // 글자는 상자 없이 작게(보통 등급 OK는 글자 없이 접촉 색 신호만)
    if (g.grade !== 'ok') {
      c.globalAlpha = fade;
      tagText(c, x, y + (1 - pop) * s * 0.3, sty.text, { fs: g.grade === 'perfect' ? fs * 1.08 : fs, color: sty.col, weight: g.grade === 'perfect' ? 700 : 600 });
    }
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
    var gc = g.getContext('2d'), tf = main.getTransform(), d = p.act.d, env = d < -340 ? (d + 420) / 80 : d > 120 ? (200 - d) / 80 : 1;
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
  // 서브 구속(스파이크 구속과 같은 자리·형식): 숫자 + 단위, 아래에 서브 종류 글자 한 줄(상자 없음)
  Renderer.prototype.drawServeSpeed = function (st) {
    if ((st.cue && !st.setFx) || (st.dig && st.dig.age > 0) || (st.impact && st.impact.mega)) return; // ACE 글자와 겹치지 않게
    var c = this.ctx, s = this.s, sp = st.serveFx, sty = SERVE_STYLE[sp.type] || { label: '서브', col: '#E9EEF7' };
    var fade = sp.age < 1000 ? 1 : Math.max(0, 1 - (sp.age - 1000) / (SPEED_SHOW_MS - 1000));
    if (this.compact()) return this.miniPill(sty.label + ' ' + sp.kmh + ' km/h', sty.col, fade, 1, 0);
    var pop = sp.age < 140 ? 1 + 0.2 * (1 - sp.age / 140) : 1;
    var cx = this.w / 2, ty = Math.max(106, this.h * 0.32), big = Math.max(13, s * 0.62), lab = Math.max(9, Math.min(12, s * 0.3));
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = fade;
    c.translate(cx, ty); c.scale(pop, pop);
    var num = String(sp.kmh), unit = ' km/h';
    font(c, big * 1.1, 700); var nw = c.measureText(num).width;
    font(c, big * 0.42, 600); var uw = c.measureText(unit).width;
    var x0 = -(nw + uw) / 2; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 6; c.shadowOffsetY = 1;
    font(c, big * 1.1, 700); c.fillStyle = '#FFFFFF'; c.fillText(num, x0, 0);
    font(c, big * 0.42, 600); c.fillStyle = sty.col; c.fillText(unit, x0 + nw, 0);
    c.shadowColor = 'transparent';
    tagText(c, 0, -big * 1.15, sty.label, { fs: lab, color: sty.col });
    c.restore();
  };

  // 1) 도약 중 기 모으기: 빛 입자가 손으로 빨려 들어가고 빛무리가 커집니다.
  Renderer.prototype.drawCharge = function (st) {
    var c = this.ctx, s = this.s, sp = st.spike, h = this.handAt(st, sp.p);
    if (!h) return;
    var prog = clamp((sp.age + CHARGE_MS) / CHARGE_MS, 0, 1), col = sp.quick ? quickHeat(sp.power) : heat(sp.power);
    c.save();
    c.globalCompositeOperation = 'source-over';
    var R = s * (0.2 + 0.35 * prog) * (0.6 + 0.5 * sp.power);
    var g = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, R);
    g.addColorStop(0, col.core); g.addColorStop(0.45, col.mid); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = 0.15 + 0.3 * prog; c.fillStyle = g;
    c.beginPath(); c.arc(h.x, h.y, R, 0, 6.3); c.fill();
    var n = 3 + Math.round(sp.power * 4);
    c.fillStyle = col.mid;
    for (var i = 0; i < n; i++) {
      var ang = rnd(i + sp.p.length) * 6.283 + prog * 2.5, r = s * (2.2 - 2.0 * ((prog + rnd(i + 9) * 0.5) % 1));
      c.globalAlpha = 0.2 + 0.4 * prog;
      c.beginPath(); c.arc(h.x + Math.cos(ang) * r, h.y + Math.sin(ang) * r, s * 0.06 * (0.6 + rnd(i + 3)), 0, 6.3); c.fill();
    }
    c.restore();
  };

  // 2) 공에 붙는 불꽃 꼬리: 지난 궤적을 따라 굵기가 줄어드는 빛줄기 + 흩날리는 불티
  Renderer.prototype.drawSpikeTrail = function (st) {
    var quick = !!(st.spike && st.spike.quick), c = this.ctx, s = this.s, power = st.spike ? st.spike.power : 0.5, col = quick ? quickHeat(power) : heat(power);
    var pts = [], steps = 8 + Math.round(power * 4);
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
      var wMul = [0.8, 0.45, 0.2][layer], color = [col.edge, col.mid, col.core][layer], alpha = [0.22, 0.4, 0.7][layer];
      for (var k = 0; k < pts.length - 1; k++) {
        var f = 1 - k / (pts.length - 1);
        c.globalAlpha = alpha * f; c.strokeStyle = color;
        c.lineWidth = s * (0.2 + 0.3 * power) * wMul * (0.25 + 0.75 * f) * 2;
        c.beginPath(); c.moveTo(pts[k].x, pts[k].y); c.lineTo(pts[k + 1].x, pts[k + 1].y); c.stroke();
      }
    }
    // v17 궤적 속도선: 공이 지나온 길과 평행한 가는 선 몇 줄이 뒤로 길게 흘러요(구속이 빠를수록 많고 길게, 타격 직후가 가장 길어요)
    if (power > 0.3) {
      var hd = pts[0], tl = pts[pts.length - 1], dxp = hd.x - tl.x, dyp = hd.y - tl.y, dl = Math.hypot(dxp, dyp) || 1, ex0 = dxp / dl, ey0 = dyp / dl;
      var hitAge = st.spike ? st.spike.age : 600, boost = hitAge < 500 ? 1 + 0.8 * (1 - hitAge / 500) : 1, ns = 3 + Math.round(power * 4), fl2 = Math.floor(st.t / 60);
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 1 + power;
      for (var sk2 = 0; sk2 < ns; sk2++) {
        var off2 = (rnd(sk2 * 2.3 + fl2) - 0.5) * s * (0.9 + 0.8 * power), a0 = s * (0.35 + 0.5 * rnd(sk2 + 5)), l2 = s * (1.4 + 3.2 * power) * (0.5 + 0.5 * rnd(sk2 + 9)) * boost;
        c.globalAlpha = (0.25 + 0.35 * power) * (hitAge < 700 ? 1 : 0.6);
        c.beginPath(); c.moveTo(hd.x - ex0 * a0 - ey0 * off2, hd.y - ey0 * a0 + ex0 * off2); c.lineTo(hd.x - ex0 * (a0 + l2) - ey0 * off2, hd.y - ey0 * (a0 + l2) + ex0 * off2); c.stroke();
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
    var sparks = 1 + Math.round(power * 3);
    for (var j = 0; j < sparks; j++) {
      var idx = Math.min(pts.length - 1, Math.floor(rnd(j + Math.floor(st.t / 40)) * pts.length));
      var p = pts[idx], off = s * 0.35 * (rnd(j * 3 + Math.floor(st.t / 30)) - 0.5);
      c.globalAlpha = 0.8 * (1 - idx / pts.length);
      c.beginPath(); c.arc(p.x + off, p.y - off * 0.7, s * 0.05 + s * 0.04 * rnd(j), 0, 6.3); c.fill();
    }
    // 공 주위 빛무리
    var head = pts[0], R = s * (0.35 + 0.3 * power);
    var g = c.createRadialGradient(head.x, head.y, 0, head.x, head.y, R);
    g.addColorStop(0, col.core); g.addColorStop(0.4, col.mid); g.addColorStop(1, 'rgba(0,0,0,0)');
    c.globalAlpha = 0.45; c.fillStyle = g;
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
      for (var r = 0; r < 1; r++) {
        var ff = clamp(f * 1.4 - r * 0.15, 0, 1);
        if (ff <= 0) continue;
        c.globalAlpha = (1 - ff) * 0.75; c.strokeStyle = col.mid; c.lineWidth = 1.5 + 2 * im.power * (1 - ff);
        c.beginPath(); c.ellipse(x, y, s * (0.4 + (1.8 + 1.6 * im.power) * ff), s * (0.1 + 0.35 * ff), 0, 0, 6.3); c.stroke();
      }
      // 흙먼지
      c.fillStyle = this.col.muted;
      for (var d = 0; d < 6; d++) {
        var side = d % 2 ? 1 : -1, dist = s * (0.3 + 1.4 * f * (0.5 + rnd(d)));
        c.globalAlpha = 0.35 * a;
        c.beginPath(); c.arc(x + side * dist, y - s * 0.25 * f * (0.5 + rnd(d + 5)) - s * 0.1, s * (0.12 + 0.25 * f) * (0.6 + rnd(d + 2)), 0, 6.3); c.fill();
      }
      // 튀는 파편
      c.globalCompositeOperation = 'source-over'; c.fillStyle = col.mid;
      var n = 4 + Math.round(im.power * 5), tt = im.age / 1000;
      for (var i = 0; i < n; i++) {
        var vx = (rnd(i) - 0.5) * s * 8, vy = -s * (3 + 5 * rnd(i + 11)) * (0.6 + im.power);
        var px = x + vx * tt, py = y + vy * tt + 0.5 * 9.8 * s * tt * tt;
        if (py > y) continue;
        c.globalAlpha = a; c.fillRect(px, py, s * 0.08, s * 0.08);
      }
      // 섬광 기둥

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

  // v17 스파이크가 코트 바닥에 꽂힐 때의 폭발(약 0.5초): 번쩍임 + 바닥 원근 충격 고리 두 겹 + 사방으로 튀는 불꽃·파편 + 솟는 먼지. 구속에 비례. shadowBlur 없이 시간식으로만 계산.
  var BOOM_MS = 520;
  Renderer.prototype.drawKillBoom = function (im) {
    var c = this.ctx, s = this.s, t = im.age, f = t / BOOM_MS, a = 1 - f, pw = 0.45 + 0.55 * im.power, col = heat(im.power);
    var x = this.X(im.x), y = this.ground, seed = Math.round(im.x * 97 + 13), tt = t / 1000;
    c.save();
    c.globalCompositeOperation = 'lighter';
    if (t < 150) { // 짧은 섬광: 바닥에 납작한 빛 + 위로 솟는 흰 기둥
      var fa = 1 - t / 150, R = s * (1.6 + 1.8 * pw) * (0.5 + 0.5 * smooth(t / 50));
      var g = c.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, colorA('#FFFFFF', 0.95 * fa)); g.addColorStop(0.35, colorA(col.mid, 0.6 * fa)); g.addColorStop(1, colorA(col.edge, 0));
      c.fillStyle = g; c.save(); c.translate(x, y); c.scale(1, 0.55); c.translate(-x, -y); c.beginPath(); c.arc(x, y, R, 0, 6.3); c.fill(); c.restore();
      c.globalAlpha = fa * 0.7; c.fillStyle = '#FFFFFF'; c.fillRect(x - s * 0.1 * pw, y - s * (1.2 + 1.6 * pw) * smooth(t / 60), s * 0.2 * pw, s * (1.2 + 1.6 * pw) * smooth(t / 60));
    }
    c.globalCompositeOperation = 'source-over';
    // 바닥 충격 고리 두 겹(원근 타원)
    for (var r = 0; r < 2; r++) {
      var ff = clamp(f * 1.5 - r * 0.18, 0, 1); if (ff <= 0 || ff >= 1) continue;
      c.globalAlpha = (1 - ff) * (r ? 0.6 : 0.95); c.strokeStyle = r ? col.mid : '#FFFFFF'; c.lineWidth = (r ? 2 : 3.5) * (1 - ff) + 1;
      c.beginPath(); c.ellipse(x, y + 1, s * (0.4 + (3.2 + 2.6 * pw) * easeOut(ff)), s * (0.08 + (0.45 + 0.3 * pw) * easeOut(ff)), 0, 0, 6.3); c.stroke();
    }
    // 불꽃: 사방으로 튀어 오르다 중력으로 떨어지는 짧은 선
    var ns = 12 + Math.round(16 * pw); c.lineCap = 'round';
    for (var i = 0; i < ns; i++) {
      var an = Math.PI * (0.06 + 0.88 * rnd(seed + i * 1.7)), sp = s * (3.5 + 6 * rnd(seed + i + 40)) * (0.6 + 0.6 * pw);
      var vx = Math.cos(an) * sp * (i % 2 ? 1 : -1) * (0.6 + 0.4 * rnd(i)), vy = -Math.sin(an) * sp;
      var px = x + vx * tt, py = y + vy * tt + 0.5 * 16 * s * tt * tt; if (py > y) continue;
      var tl = Math.min(tt, 0.05); c.globalAlpha = a * a; c.strokeStyle = i % 3 ? col.mid : '#FFFFFF'; c.lineWidth = Math.max(1, s * 0.05 * (1 - f));
      c.beginPath(); c.moveTo(px - vx * tl, py - (vy + 16 * s * tt) * tl); c.lineTo(px, py); c.stroke();
    }
    // 파편(마룻바닥 조각)
    c.fillStyle = this.col.muted;
    for (var j = 0; j < 8; j++) {
      var vx2 = (rnd(seed + j * 3) - 0.5) * s * 6 * pw, vy2 = -s * (2.5 + 4 * rnd(seed + j + 70)) * pw, qx = x + vx2 * tt, qy = y + vy2 * tt + 0.5 * 14 * s * tt * tt;
      if (qy > y) continue; c.globalAlpha = a; c.fillRect(qx, qy, s * 0.09, s * 0.07);
    }
    // 솟는 먼지
    c.fillStyle = '#8FA0C2';
    for (var d = 0; d < 8; d++) {
      var side = d % 2 ? 1 : -1, dist = s * (0.3 + (1.2 + 1.2 * pw) * easeOut(f) * (0.4 + 0.6 * rnd(seed + d + 9)));
      c.globalAlpha = 0.32 * a; c.beginPath(); c.arc(x + side * dist, y - s * (0.1 + 0.5 * f * rnd(seed + d + 3)), s * (0.15 + 0.3 * f) * (0.6 + rnd(seed + d + 5)), 0, 6.3); c.fill();
    }
    c.restore();
  };

  // 3-1) 초강력 스파이크 착지(110km/h 이상, 상대 코트) — 간소화: 바닥 충격 고리 한 겹 + 작은 먼지·파편 + 짧은 바닥 빛.
  //   (예전의 화면 하얗게 번쩍임·빛기둥·방사 빛살·네온 균열·여진·반짝이는 없앴어요)
  Renderer.prototype.drawMegaImpact2 = function (im) {
    var c = this.ctx, s = this.s, t = im.age, f = t / MEGA_IMPACT_MS, a = 1 - f, col = heat(0.9);
    var x = this.X(im.x), y = this.ground, seed = Math.round(im.x * 100);
    c.save();
    // 바닥에 잠깐 번지는 따뜻한 빛
    if (t < 360) {
      var pr = s * (1.2 + 0.8 * smooth(t / 200)), pg = c.createRadialGradient(x, y, 0, x, y, pr);
      pg.addColorStop(0, colorA('#FFFFFF', 0.55 * (1 - t / 360))); pg.addColorStop(0.5, colorA(col.mid, 0.3 * (1 - t / 360))); pg.addColorStop(1, colorA(col.mid, 0));
      c.fillStyle = pg; c.save(); c.translate(x, y); c.scale(1, 0.25); c.translate(-x, -y); c.beginPath(); c.arc(x, y, pr, 0, 6.3); c.fill(); c.restore();
    }
    // 충격 고리 한 겹(바닥을 따라 납작하게)
    var ff = clamp(f * 1.5, 0, 1);
    if (ff < 1) {
      c.globalAlpha = (1 - ff) * 0.8; c.strokeStyle = col.mid; c.lineWidth = 3 * (1 - ff) + 1;
      c.beginPath(); c.ellipse(x, y + 1, s * (0.5 + 4.2 * ff), s * (0.1 + 0.4 * ff), 0, 0, 6.3); c.stroke();
    }
    // 작은 먼지와 파편
    c.fillStyle = this.col.muted;
    for (var d = 0; d < 6; d++) {
      var side = d % 2 ? 1 : -1, dist = s * (0.3 + 1.4 * f * (0.5 + rnd(seed + d)));
      c.globalAlpha = 0.28 * a;
      c.beginPath(); c.arc(x + side * dist, y - s * 0.2 * f * (0.5 + rnd(seed + d + 5)) - s * 0.1, s * (0.1 + 0.18 * f) * (0.6 + rnd(seed + d + 2)), 0, 6.3); c.fill();
    }
    var tt = t / 1000; c.fillStyle = col.mid;
    for (var i = 0; i < 10; i++) {
      var vx = (rnd(seed + i) - 0.5) * s * 8, vy = -s * (3 + 4 * rnd(seed + i + 50));
      var qx = x + vx * tt, qy = y + vy * tt + 0.5 * 14 * s * tt * tt;
      if (qy > y) continue;
      c.globalAlpha = a; c.fillRect(qx, qy, s * 0.07, s * 0.07);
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
  // SMASH 문구: 화면 기준으로 착지 지점 위에 작은 글자 한 줄(화면 밖으로 나가지 않게). 색 번짐·확대 없음.
  Renderer.prototype.drawMegaText = function (im) {
    var c = this.ctx, s = this.s, t = im.age, f = t / MEGA_IMPACT_MS;
    if (t <= 40) return;
    var cam = this.cam || { z: 1, tx: 0, ty: 0 }, fs = Math.max(13, Math.min(22, s * 0.62));
    var x = clamp(cam.tx + cam.z * this.X(im.x), fs * 2.2, this.w - fs * 2.2);
    var y = clamp(cam.ty + cam.z * this.ground - fs * 2.2, fs * 1.6, this.h - fs * 1.2);
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalAlpha = (f < 0.7 ? 1 : Math.max(0, (1 - f) / 0.3)) * smooth(t / 120);
    tagText(c, x, y - (1 - smooth(t / 200)) * -4, 'SMASH', { fs: fs, color: '#FFFFFF', weight: 700 });
    c.restore();
  };
  // 4) 타격 순간(간소화): 손에서 작은 빛 하나 + 고리 한 겹 + 짧은 속도선 몇 줄. 화면 번쩍임·십자 플레어는 없앴어요.
  function len0(sp) { var l = Math.hypot(sp.vx || 0, sp.vy || 0) || 1; return { x: (sp.vx || 0) / l, y: -(sp.vy || 0) / l }; } // 공 진행 방향(화면 좌표 단위벡터)
  Renderer.prototype.drawSpike = function (st) {
    var c = this.ctx, C = this.col, s = this.s, sp = st.spike, power = sp.power, col = sp.quick ? quickHeat(power) : heat(power);
    var h = this.handAt(st, sp.p);
    if (h && sp.age < SPIKE_FX_MS) {
      var f = sp.age / SPIKE_FX_MS, a = 1 - f;
      c.save();
      // 속공: 때린 손에서 튀는 짧은 번개 몇 줄
      if (sp.quick && sp.age < 220) {
        var qa = 1 - sp.age / 220, nq = 2 + Math.round(power * 2), qL = s * (0.7 + 1.4 * power) * (0.5 + 0.5 * smooth(sp.age / 80)), qf = Math.floor(st.t / 40);
        c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
        for (var qi = 0; qi < nq; qi++) {
          var qan = rnd(qi * 3.7 + 1) * 6.283, ex = h.x + Math.cos(qan) * qL * (0.6 + 0.4 * rnd(qi + 9)), ey = h.y + Math.sin(qan) * qL * (0.6 + 0.4 * rnd(qi + 9));
          c.globalAlpha = qa * 0.8; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1 + 0.6 * power; bolt(c, h.x, h.y, ex, ey, qf + qi * 5, s * (0.1 + 0.1 * power), 5);
        }
        c.restore();
      }
      // v17 날카로운 임팩트 섬광: 진행 방향 축을 따라 가늘고 긴 흰 선 + 수직 짧은 선(처음 130ms), 아주 짧게 번쩍
      if (sp.age < 130) {
        var fa = 1 - sp.age / 130, fl0 = len0(sp), fx = fl0.x, fy = fl0.y, FL = s * (1.1 + 1.6 * power) * (0.4 + 0.6 * smooth(sp.age / 40));
        c.save(); c.lineCap = 'round'; c.globalCompositeOperation = 'lighter'; c.strokeStyle = '#FFFFFF';
        c.globalAlpha = fa * 0.95; c.lineWidth = 1.5 + 2 * power;
        c.beginPath(); c.moveTo(h.x - fx * FL * 0.7, h.y - fy * FL * 0.7); c.lineTo(h.x + fx * FL, h.y + fy * FL); c.stroke();
        c.globalAlpha = fa * 0.7; c.lineWidth = 1 + 1.4 * power;
        c.beginPath(); c.moveTo(h.x + fy * FL * 0.45, h.y - fx * FL * 0.45); c.lineTo(h.x - fy * FL * 0.45, h.y + fx * FL * 0.45); c.stroke();
        c.globalAlpha = fa * 0.5; c.strokeStyle = col.core;
        for (var dg2 = -1; dg2 <= 1; dg2 += 2) { c.beginPath(); c.moveTo(h.x, h.y); c.lineTo(h.x + (fx - dg2 * fy) * FL * 0.5, h.y + (fy + dg2 * fx) * FL * 0.5); c.stroke(); }
        c.restore();
      }
      // 빛무리(v17: 조금 더 크고 밝게)
      var R1 = s * (0.55 + 0.85 * power) * (f < 0.2 ? 0.5 + 2.5 * f : 1 - 0.3 * (f - 0.2));
      c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.pow(a, 1.5) * (0.65 + 0.3 * power);
      var g = c.createRadialGradient(h.x, h.y, 0, h.x, h.y, R1);
      g.addColorStop(0, col.core); g.addColorStop(0.35, col.mid); g.addColorStop(1, colorA(col.edge, 0));
      c.fillStyle = g; c.beginPath(); c.arc(h.x, h.y, R1, 0, 6.3); c.fill();
      c.globalCompositeOperation = 'source-over';
      // 충격 고리 한 겹
      for (var rg2 = 0; rg2 < 2; rg2++) { // 충격 고리: 빠른 안쪽 흰 고리 + 느린 바깥 팀색 고리
        var ff = clamp(f * (rg2 ? 1.2 : 2.2), 0, 1);
        if (ff >= 1) continue;
        c.globalAlpha = (1 - ff) * (rg2 ? 0.7 : 0.9); c.strokeStyle = rg2 ? col.mid : '#FFFFFF'; c.lineWidth = ((rg2 ? 1.5 : 2) + 2.6 * power) * (1 - ff) + 0.5;
        c.beginPath(); c.arc(h.x, h.y, s * (0.35 + (1.4 + 1.8 * power) * ff * (rg2 ? 1.1 : 0.8)), 0, 6.3); c.stroke();
      }
      // 진행 방향 속도선(v17: 더 많고 길게)
      var dv0 = len0(sp), ux = dv0.x, uy = dv0.y;
      var nxv = -uy, nyv = ux, lines = 5 + Math.round(power * 5), L0 = s * (2.2 + power * 3.4);
      c.lineCap = 'round'; c.strokeStyle = col.edge;
      for (var j = 0; j < lines; j++) {
        var off = (rnd(j + 31) - 0.5) * s * (0.8 + power * 0.8), st0 = s * 0.4 + f * L0 * (0.6 + 0.6 * rnd(j + 7));
        var ln = L0 * (0.35 + 0.5 * rnd(j + 17)) * a;
        c.globalAlpha = a * (0.3 + 0.4 * power); c.lineWidth = 1 + power * 1.5 * rnd(j + 4);
        c.beginPath();
        c.moveTo(h.x + ux * st0 + nxv * off, h.y + uy * st0 + nyv * off);
        c.lineTo(h.x + ux * (st0 + ln) + nxv * off, h.y + uy * (st0 + ln) + nyv * off);
        c.stroke();
      }
      c.restore();
    }
    if ((st.cue && !st.setFx) || (st.dig && st.dig.age > 0) || (st.impact && st.impact.mega) || (st.killBlock && st.killBlock.age > 0)) return; // 상황 배너·SUPER DIG·KILL BLOCK이 떠 있으면 구속 숫자는 숨겨 겹치지 않게
    // 구속 표시(상단 중앙): 숫자 + 단위만. 라벨·막대·POWER SPIKE 문구는 없앴어요.
    var fade = sp.age < 1000 ? 1 : Math.max(0, 1 - (sp.age - 1000) / (SPEED_SHOW_MS - 1000));
    if (this.compact()) return this.miniPill((sp.quick ? 'QUICK ' : '') + sp.kmh + ' km/h', col.mid, fade, 1, 0);
    var pop = sp.age < 140 ? 1 + 0.2 * (1 - sp.age / 140) : 1;
    var cx = this.w / 2, ty = Math.max(106, this.h * 0.32), big = Math.max(13, s * 0.62);
    c.save();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.globalAlpha = fade;
    c.translate(cx, ty); c.scale(pop, pop);
    var num = String(sp.kmh), unit = ' km/h';
    font(c, big * 1.1, 700); var nw = c.measureText(num).width;
    font(c, big * 0.42, 600); var uw = c.measureText(unit).width;
    var x0 = -(nw + uw) / 2;
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 6; c.shadowOffsetY = 1;
    font(c, big * 1.1, 700); c.fillStyle = power > 0.25 ? col.core : '#E9EEF7'; c.fillText(num, x0, 0);
    font(c, big * 0.42, 600); c.fillStyle = power > 0.25 ? col.mid : '#9AA7BF'; c.fillText(unit, x0 + nw, 0);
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
  var SLIDE_DIVE = 170, SLIDE_GLIDE = 420, SLIDE_DIST = 1.6; // 미끄러지는 거리(m, 화면 연출)
  // 자세값: ang(몸통 기울기), lift(공중 높이), off(미끄러진 거리), arm(앞으로 뻗기 0~1), crouch(무릎 굽힘),
  //         heel(누운 채 발뒤꿈치 들기), push(일어날 때 손으로 바닥 짚기), wind(도약 전 팔 뒤로 젖히기)
  function slidePose(age, dir) {
    var ang, lift = 0, off = 0, arm = 0, crouch = 0, heel = 0, push = 0, wind = 0;
    if (age < -SLIDE_DIVE) { // 웅크림: 무릎을 깊게 굽히고 팔을 뒤로 젖혀 반동 준비
      var a = smooth((age + SLIDE_PRE) / (SLIDE_PRE - SLIDE_DIVE));
      ang = dir * 0.5 * a; off = -dir * 0.15 * a; crouch = 0.18 + 0.6 * a; wind = a;
    } else if (age < 0) { // 다이브: 다리로 바닥을 차고 두 팔을 공 쪽으로 쭉
      var d = (age + SLIDE_DIVE) / SLIDE_DIVE;
      ang = dir * (0.5 + 1.1 * smooth(d)); lift = Math.sin(Math.PI * d) * 0.85; off = -dir * 0.15 * (1 - d);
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
    var LK = limbK(), legLen = s * 0.72 * LK, torsoL = s * 0.92, bodyW = s * 0.5, headR = s * 0.27, reach = s * 0.86 * LK;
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
      var n = 34;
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
  };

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
  // 키프레임 사이는 '단조 3차 에르미트' 보간: 키마다 멈췄다 출발하지 않고 속도가 이어지며(툭툭 끊김 없음), 값이 키 사이에서 넘치지 않아요(팔꿈치·무릎이 튀지 않음).
  //   방향이 바뀌는 키(젖힘·충격 순간)에서만 자연스럽게 멈춰요. [접촉 기준 ms, 자세]
  //   hip: 골반을 앞(+)으로 밀어 몸을 활처럼, stretch: 몸통 늘림(+)·눌림(-). 다리는 공중에서 뒤로 접었다가(활) 앞으로 차올려요(접기).
  var POSE_CH = ['lean', 'crouch', 'hFx', 'hFy', 'hBx', 'hBy', 'fFx', 'fFy', 'fBx', 'fBy', 'legLift', 'stretch', 'hip', 'bob'];
  var POSE_BASE = { lean: 0.1, crouch: 0.2, hFx: 0.42, hFy: 0.5, hBx: 0.3, hBy: 0.55, fFx: 0.28, fFy: 0, fBx: -0.28, fBy: 0, legLift: 0, stretch: 0, hip: 0, bob: 0 };
  function kp(o) { var r = {}; for (var i = 0; i < POSE_CH.length; i++) { var c = POSE_CH[i]; r[c] = o[c] != null ? o[c] : POSE_BASE[c]; } return r; }
  function keyTangents(K) {
    var n = K.length, M = {};
    for (var ci = 0; ci < POSE_CH.length; ci++) {
      var ch = POSE_CH[ci], m = [], dl = [], h = [], i;
      for (i = 0; i < n - 1; i++) { h[i] = K[i + 1][0] - K[i][0]; dl[i] = (K[i + 1][1][ch] - K[i][1][ch]) / h[i]; }
      m[0] = 0; m[n - 1] = 0;
      for (i = 1; i < n - 1; i++) {
        if (dl[i - 1] * dl[i] <= 0) m[i] = 0;
        else { var w1 = 2 * h[i] + h[i - 1], w2 = h[i] + 2 * h[i - 1]; m[i] = (w1 + w2) / (w1 / dl[i - 1] + w2 / dl[i]); }
      }
      M[ch] = m;
    }
    K._m = M; return M;
  }
  // d: 접촉 기준 ms. lead: 첫 키 전에 기본 자세에서 서서히 들어오는 시간, tail: 마지막 키 뒤에 기본 자세로 돌아가는 시간
  function keyPose(K, d, lead, tail) {
    var n = K.length, t0 = K[0][0], t1 = K[n - 1][0];
    if (d < t0) return d < t0 - lead ? { k: 0, Q: null } : { k: smooth((d - (t0 - lead)) / lead), Q: K[0][1] };
    if (d >= t1) return { k: 1 - smooth((d - t1) / tail), Q: K[n - 1][1] };
    var M = K._m || keyTangents(K), i = 0;
    while (i < n - 2 && d >= K[i + 1][0]) i++;
    var a = K[i], b = K[i + 1], h = b[0] - a[0], u = (d - a[0]) / h, u2 = u * u, u3 = u2 * u;
    var h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2, Q = {};
    for (var ci = 0; ci < POSE_CH.length; ci++) { var ch = POSE_CH[ci], m = M[ch]; Q[ch] = h00 * a[1][ch] + h10 * h * m[i] + h01 * b[1][ch] + h11 * h * m[i + 1]; }
    return { k: 1, Q: Q };
  }
  var LEG_CH = { fFx: 1, fFy: 1, fBx: 1, fBy: 1, legLift: 1, bob: 1 };
  function mixPoseSplit(a, b, k, kl) { var o = {}; for (var key in a) o[key] = typeof a[key] === 'number' ? lerp(a[key], b[key] != null ? b[key] : a[key], LEG_CH[key] ? kl : k) : a[key]; return o; }

  // 서브 공통: 두 손으로 공을 배 앞에 쥐고 서 있는 자세(공 높이 HOLD_Y 와 맞춤)
  var HOLD_Q = kp({ lean: 0.2, crouch: 0.3, hFx: 0.42, hFy: 0.5, hBx: 0.38, hBy: 0.56, fFx: 0.32, fBx: -0.3 });
  var HOLD_F = kp({ lean: 0.14, crouch: 0.26, hFx: 0.4, hFy: 0.5, hBx: 0.36, hBy: 0.55, fFx: 0.3, fBx: -0.28 });
  // 스파이크 모션: 도움닫기 → 깊게 웅크려 두 팔을 뒤로 → 팔을 올리며 도약 → 활처럼 젖히고 때리는 팔을 머리 뒤로 → 머리 위에서 채찍처럼 내려치며 몸을 접음 → 착지하며 흡수
  var SPIKE_KEYS = [
    [-1000, kp({ lean: 0.1, crouch: 0.2 })],
    [-800, kp({ lean: 0.22, crouch: 0.28, hFx: 0.15, hFy: 0.62, hBx: 0.1, hBy: 0.62, fFx: 0.34, fBx: -0.3 })],
    [-640, kp({ lean: 0.45, crouch: 0.5, hFx: -0.5, hFy: 0.5, hBx: -0.4, hBy: 0.55, fFx: 0.5, fBx: -0.4, stretch: -0.05 })],
    [-540, kp({ lean: 0.68, crouch: 0.97, hFx: -0.98, hFy: 0.3, hBx: -0.82, hBy: 0.48, fFx: 0.52, fBx: -0.42, stretch: -0.1, hip: -0.1 })],
    [-400, kp({ lean: -0.02, crouch: 0, hFx: 0.38, hFy: -0.95, hBx: 0.55, hBy: -0.95, fFx: 0.05, fFy: -0.05, fBx: -0.15, fBy: 0.08, legLift: 0.1, stretch: 0.15 })],
    [-250, kp({ lean: -0.3, crouch: 0, hFx: 0.1, hFy: -0.95, hBx: 0.62, hBy: -1.0, fFx: -0.2, fFy: -0.35, fBx: -0.5, fBy: -0.3, legLift: 0.12, stretch: 0.14, hip: 0.15 })],
    [-130, kp({ lean: -0.62, crouch: 0, hFx: -0.8, hFy: -0.55, hBx: 0.75, hBy: -0.98, fFx: -0.34, fFy: -0.5, fBx: -0.66, fBy: -0.4, legLift: 0.15, stretch: 0.1, hip: 0.3 })],
    [-50, kp({ lean: -0.72, crouch: 0, hFx: -0.62, hFy: -0.7, hBx: 0.8, hBy: -0.86, fFx: -0.4, fFy: -0.55, fBx: -0.72, fBy: -0.45, legLift: 0.15, stretch: 0.12, hip: 0.34 })],
    [0, kp({ lean: -0.3, crouch: 0, hFx: 0.22, hFy: -0.93, hBx: 0.5, hBy: -0.3, fFx: -0.1, fFy: -0.55, fBx: -0.4, fBy: -0.45, legLift: 0.15, stretch: 0.14, hip: 0.2 })],
    [70, kp({ lean: 0.5, crouch: 0, hFx: 0.88, hFy: -0.25, hBx: -0.2, hBy: 0.52, fFx: 0.5, fFy: -0.55, fBx: 0.3, fBy: -0.4, legLift: 0.12, stretch: -0.02, hip: -0.12 })],
    [190, kp({ lean: 0.62, crouch: 0.05, hFx: 0.7, hFy: 0.45, hBx: 0.1, hBy: 0.62, fFx: 0.42, fFy: -0.3, fBx: 0.1, fBy: -0.15, legLift: 0.2, hip: -0.05 })],
    [330, kp({ lean: 0.46, crouch: 0.6, hFx: 0.52, hFy: 0.6, hBx: 0.5, hBy: 0.7, fFx: 0.46, fBx: -0.4, stretch: -0.1 })],
    [520, kp({ lean: 0.2, crouch: 0.3, hFx: 0.44, hFy: 0.52, hBx: 0.34, hBy: 0.56 })]
  ];
  function spikePoseV3(d) { return keyPose(SPIKE_KEYS, d, 250, 300); }
  // 스파이크 서브 전용 모션: 공을 두 손으로 쥐고 서 있음 → 한 손을 곧게 올려 높이 토스(손을 떼는 순간 공 높이와 맞춤) → 느린 3걸음 도움닫기(때리는 팔은 뒤로 당겨 둠) →
  //   깊게 웅크리며 두 팔을 뒤로 → 두 팔을 하늘로 올리며 큰 도약 → 공중에서 활처럼 젖혀 왼팔은 공을 겨누고 때리는 팔은 머리 뒤로 →
  //   머리 위 공을 내려치며 몸을 접음 → 코트 안쪽으로 착지. hF = 때리는 팔, hB = 토스·조준 팔
  var SERVE_SPIKE_KEYS = [
    [-1700, HOLD_Q],
    [-1170, HOLD_Q],
    [-1060, kp({ lean: 0.12, crouch: 0.34, hFx: 0.3, hFy: 0.62, hBx: 0.45, hBy: -0.3, fFx: 0.3, fBx: -0.36 })],
    [-950, kp({ lean: -0.02, crouch: 0.3, hFx: 0.12, hFy: 0.66, hBx: 0.5, hBy: -0.84, fFx: 0.3, fBx: -0.38, stretch: 0.12, hip: 0.04, bob: 0.03 })],
    [-830, kp({ lean: 0.14, crouch: 0.3, hFx: -0.3, hFy: 0.48, hBx: 0.5, hBy: -0.86, fFx: 0.3, fBx: -0.38, stretch: 0.1 })],
    [-690, kp({ lean: 0.26, crouch: 0.36, hFx: -0.78, hFy: 0.22, hBx: 0.5, hBy: -0.86, stretch: 0.06 })],
    [-580, kp({ lean: 0.36, crouch: 0.52, hFx: -0.95, hFy: 0.1, hBx: 0.34, hBy: -0.78 })],
    [-500, kp({ lean: 0.62, crouch: 0.95, hFx: -1.0, hFy: 0.3, hBx: -0.7, hBy: 0.45, fFx: 0.55, fBx: -0.45, stretch: -0.12, hip: -0.1 })],
    [-400, kp({ lean: 0.0, crouch: 0.0, hFx: 0.35, hFy: -1.0, hBx: 0.55, hBy: -1.0, fFx: 0.05, fFy: -0.02, fBx: -0.14, fBy: 0.1, legLift: 0.1, stretch: 0.2 })],
    [-280, kp({ lean: -0.3, crouch: 0, hFx: -0.2, hFy: -1.0, hBx: 0.7, hBy: -1.0, fFx: -0.2, fFy: -0.35, fBx: -0.5, fBy: -0.3, legLift: 0.14, stretch: 0.16, hip: 0.2 })],
    [-160, kp({ lean: -0.64, crouch: 0, hFx: -0.82, hFy: -0.5, hBx: 0.78, hBy: -1.0, fFx: -0.34, fFy: -0.5, fBx: -0.66, fBy: -0.4, legLift: 0.15, stretch: 0.1, hip: 0.3 })],
    [-60, kp({ lean: -0.78, crouch: 0, hFx: -0.62, hFy: -0.72, hBx: 0.82, hBy: -0.86, fFx: -0.42, fFy: -0.58, fBx: -0.75, fBy: -0.46, legLift: 0.15, stretch: 0.13, hip: 0.36 })],
    [0, kp({ lean: -0.3, crouch: 0, hFx: 0.24, hFy: -0.93, hBx: 0.5, hBy: -0.3, fFx: -0.1, fFy: -0.55, fBx: -0.4, fBy: -0.45, legLift: 0.15, stretch: 0.15, hip: 0.2 })],
    [80, kp({ lean: 0.55, crouch: 0, hFx: 0.9, hFy: -0.22, hBx: -0.2, hBy: 0.55, fFx: 0.52, fFy: -0.56, fBx: 0.32, fBy: -0.42, legLift: 0.12, stretch: -0.02, hip: -0.14 })],
    [200, kp({ lean: 0.62, crouch: 0.05, hFx: 0.7, hFy: 0.48, hBx: 0.1, hBy: 0.62, fFx: 0.42, fFy: -0.3, fBx: 0.1, fBy: -0.14, legLift: 0.2, hip: -0.05 })],
    [350, kp({ lean: 0.46, crouch: 0.6, hFx: 0.52, hFy: 0.6, hBx: 0.5, hBy: 0.7, fFx: 0.46, fBx: -0.4, stretch: -0.1 })],
    [520, kp({ lean: 0.2, crouch: 0.3, hFx: 0.44, hFy: 0.52, hBx: 0.34, hBy: 0.56 })]
  ];
  // 플로터 서브: 힘 뺀 서 있는 자세 → 낮고 짧은 토스(머리 위 살짝) → 때리는 팔을 팔꿈치 높이 뒤로 접어 둠 → 짧게 한 걸음 내딛어 체중 이동 →
  //   작게 뛰며 팔꿈치를 앞으로 → 앞으로 '쿡' 밀듯 짧고 단단하게 접촉(손목 고정) → 팔로스루 없이 거의 그 자리에서 멈췄다가 천천히 내림 → 가볍게 뛰어 코트로
  var FLOAT_KEYS = [
    [-1700, HOLD_F],
    [-900, HOLD_F],
    [-800, kp({ lean: 0.1, crouch: 0.28, hFx: 0.15, hFy: 0.6, hBx: 0.45, hBy: -0.3, fFx: 0.3, fBx: -0.3 })],
    [-700, kp({ lean: 0.0, crouch: 0.26, hFx: -0.35, hFy: 0.15, hBx: 0.52, hBy: -0.84, stretch: 0.1, hip: 0.02, fFx: 0.3, fBx: -0.32 })],
    [-600, kp({ lean: -0.08, crouch: 0.28, hFx: -0.68, hFy: -0.3, hBx: 0.42, hBy: -0.9, stretch: 0.1, fFx: 0.34, fBx: -0.36 })],
    [-500, kp({ lean: -0.1, crouch: 0.32, hFx: -0.72, hFy: -0.5, hBx: 0.4, hBy: -0.92, stretch: 0.08, fFx: 0.5, fBx: -0.4 })],
    [-410, kp({ lean: -0.02, crouch: 0.42, hFx: -0.74, hFy: -0.55, hBx: 0.42, hBy: -0.9, stretch: 0.04, fFx: 0.64, fBx: -0.3 })],
    [-320, kp({ lean: 0.05, crouch: 0.12, hFx: -0.7, hFy: -0.62, hBx: 0.45, hBy: -0.92, stretch: 0.12, fFx: 0.38, fFy: -0.12, fBx: -0.2, fBy: -0.18, legLift: 0.1 })],
    [-150, kp({ lean: 0.1, crouch: 0, hFx: -0.5, hFy: -0.78, hBx: 0.5, hBy: -0.85, stretch: 0.14, fFx: 0.3, fFy: -0.25, fBx: -0.15, fBy: -0.25, legLift: 0.2, hip: 0.08 })],
    [-50, kp({ lean: 0.16, crouch: 0, hFx: 0.0, hFy: -0.95, hBx: 0.2, hBy: -0.5, stretch: 0.14, fFx: 0.32, fFy: -0.22, fBx: -0.18, fBy: -0.25, legLift: 0.2, hip: 0.12 })],
    [0, kp({ lean: 0.2, crouch: 0, hFx: 0.38, hFy: -0.88, hBx: -0.1, hBy: 0.2, stretch: 0.14, fFx: 0.34, fFy: -0.2, fBx: -0.2, fBy: -0.25, legLift: 0.2, hip: 0.14 })],
    [100, kp({ lean: 0.22, crouch: 0, hFx: 0.42, hFy: -0.84, hBx: -0.15, hBy: 0.3, stretch: 0.12, fFx: 0.34, fFy: -0.2, fBx: -0.2, fBy: -0.22, legLift: 0.15, hip: 0.14 })],
    [300, kp({ lean: 0.26, crouch: 0.42, hFx: 0.42, hFy: -0.5, hBx: 0.1, hBy: 0.45, fFx: 0.42, fBx: -0.32, stretch: -0.04 })],
    [480, kp({ lean: 0.2, crouch: 0.3, hFx: 0.45, hFy: 0.1, hBx: 0.3, hBy: 0.52 })],
    [640, kp({ lean: 0.18, crouch: 0.26, hFx: 0.44, hFy: 0.42, hBx: 0.32, hBy: 0.55 })]
  ];
  // 스탠딩 서브: 발을 붙인 채 공을 쥐고 → 팔을 곧게 올려 토스 → 몸을 살짝 젖히며 팔을 뒤로 → 위로 뻗어 때리고 → 앞으로 크게 휘둘러 내려오는 팔로스루
  var STAND_KEYS = [
    [-1700, HOLD_F],
    [-840, HOLD_F],
    [-740, kp({ lean: 0.14, crouch: 0.3, hFx: 0.2, hFy: 0.6, hBx: 0.45, hBy: -0.3 })],
    [-640, kp({ lean: 0.0, crouch: 0.28, hFx: -0.1, hFy: 0.45, hBx: 0.42, hBy: -0.86, stretch: 0.1, fFx: 0.3, fBx: -0.3 })],
    [-480, kp({ lean: -0.18, crouch: 0.36, hFx: -0.75, hFy: -0.2, hBx: 0.42, hBy: -0.92, stretch: 0.06, hip: -0.05, fFx: 0.32, fBx: -0.32 })],
    [-300, kp({ lean: -0.26, crouch: 0.4, hFx: -0.8, hFy: -0.52, hBx: 0.4, hBy: -0.95, stretch: 0.06, hip: -0.1, fFx: 0.32, fBx: -0.34 })],
    [-120, kp({ lean: -0.1, crouch: 0.12, hFx: -0.36, hFy: -0.84, hBx: 0.3, hBy: -0.6, stretch: 0.14, hip: 0.04, legLift: 0.1, bob: 0.1, fFx: 0.26, fBx: -0.24 })],
    [0, kp({ lean: 0.1, crouch: 0, hFx: 0.34, hFy: -0.9, hBx: 0.1, hBy: 0.1, stretch: 0.16, hip: 0.1, legLift: 0.05, bob: 0.12, fFx: 0.26, fBx: -0.24 })],
    [180, kp({ lean: 0.5, crouch: 0.28, hFx: 0.78, hFy: 0.4, hBx: 0.3, hBy: 0.52, hip: 0.14, fFx: 0.34, fBx: -0.26 })],
    [420, kp({ lean: 0.3, crouch: 0.26, hFx: 0.44, hFy: 0.6, hBx: 0.36, hBy: 0.6 })]
  ];
  // 리시브: 준비 → 무릎을 굽혀 낮추며 두 팔을 앞으로 모아 플랫폼을 만듦(접촉 전에 완성) → 접촉 때 다리를 밀어 올리며 팔은 거의 고정 →
  //   몸이 솟으며 팔이 어깨 움직임을 따라 살짝 올라감 → 힘을 빼며 팔을 내리고 준비 자세로 천천히 돌아옴. 체중은 앞발로 실림
  var RECEIVE_KEYS = [
    [-700, kp({})],
    [-520, kp({ lean: 0.2, crouch: 0.42, hFx: 0.5, hFy: 0.62, hBx: 0.46, hBy: 0.64, fFx: 0.38, fBx: -0.36 })],
    [-340, kp({ lean: 0.36, crouch: 0.68, hFx: 0.64, hFy: 0.7, hBx: 0.62, hBy: 0.72, fFx: 0.5, fBx: -0.42 })],
    [-120, kp({ lean: 0.4, crouch: 0.76, hFx: 0.68, hFy: 0.72, hBx: 0.66, hBy: 0.74, fFx: 0.56, fBx: -0.46 })],
    [0, kp({ lean: 0.34, crouch: 0.64, hFx: 0.7, hFy: 0.66, hBx: 0.68, hBy: 0.68, fFx: 0.58, fBx: -0.46, bob: 0.02 })],
    [130, kp({ lean: 0.22, crouch: 0.4, hFx: 0.62, hFy: 0.4, hBx: 0.6, hBy: 0.42, fFx: 0.5, fBx: -0.4, bob: 0.08, stretch: 0.05 })],
    [320, kp({ lean: 0.14, crouch: 0.3, hFx: 0.5, hFy: 0.5, hBx: 0.4, hBy: 0.55, fFx: 0.38, fBx: -0.32, bob: 0.01 })],
    [560, kp({ lean: 0.1, crouch: 0.22 })]
  ];


  Renderer.prototype.poseFor = function (p, st) {
    var t = st.t, act = p.act, f = p.team === 0 ? 1 : -1;
    var breathe = Math.sin(t / 420 + (p.id.charCodeAt(1) || 0)) * 0.03;
    // 기본: 준비 자세(무릎 살짝, 두 손 앞으로)
    var P = { lean: 0.08, crouch: 0.18 + breathe, hFx: 0.42, hFy: 0.5, hBx: 0.3, hBy: 0.55, fFx: 0.22, fFy: 0, fBx: -0.2, fBy: 0, legLift: 0, stretch: 0, hip: 0, bob: 0 };
    // 달리기(v17): 속도에 비례해 보폭·팔 흔들기·앞 기울기가 커지고, 한 걸음마다 몸이 위아래로 튀어요(뒷걸음은 몸을 세우고 보폭을 줄임).
    //   위상은 이동 거리(m)로만 정해져서 시각 → 자세가 항상 같아요(되감기 안전).
    var v = p.vx * f, sp = Math.min(1, Math.abs(p.vx) / 4.5), runW = 0;
    if (sp > 0.08 && p.jump < 0.15) {
      var ph = p.sph != null ? p.sph : p.x * 2.7, sw = Math.sin(ph), dirM = v >= 0 ? 1 : -1; // 서브 도움닫기는 걸음 수에 맞춘 위상(p.sph)
      var bk = dirM < 0 ? 0.6 : 1, sq = Math.min(1, sp * 1.25), cs = Math.cos(ph);
      var R = { lean: dirM > 0 ? 0.16 + 0.42 * sq : 0.12, crouch: dirM > 0 ? 0.26 + 0.1 * sq : 0.32,
        hFx: 0.12 - 0.72 * sq * sw * dirM, hFy: 0.55, hBx: 0.12 + 0.72 * sq * sw * dirM, hBy: 0.55,
        fFx: 0.58 * bk * sq * sw * dirM, fFy: -Math.max(0, cs) * 0.55 * bk * sq, fBx: -0.58 * bk * sq * sw * dirM, fBy: -Math.max(0, -cs) * 0.55 * bk * sq, legLift: 0, bob: Math.abs(cs) * 0.07 * sq * bk };
      // 팔꿈치를 굽혀 앞팔은 몸 가까이, 뒤로 가는 팔은 위로(스프린트 자세)
      R.hFy = 0.62 - 0.28 * Math.max(0, sw * dirM) * sq; R.hBy = 0.62 - 0.28 * Math.max(0, -sw * dirM) * sq;
      runW = Math.min(1, sp * 1.6);
      P = mixPose(P, R, runW);
    }
    if (p.hp <= 0.05) P = mixPose(P, { lean: 0.42, crouch: 0.42, hFx: 0.38, hFy: 0.95, hBx: 0.3, hBy: 1.0, fFx: 0.2, fFy: 0, fBx: -0.22, fBy: 0, legLift: 0 }, 1); // 지쳐서 무릎 짚음
    if (!act) return P;
    var d = act.d, A = act.action, Q = null, k = 0;
    if (A === 'spike' && act.quick && d < -30) d = -30 + (d + 30) * 0.6; // 속공은 도약이 더 이르게(동작 단계를 앞당김)
    if (A === 'receive') { // 낮게 앉아 두 팔을 모아 앞으로(언더핸드 플랫폼), 닿는 순간 살짝 들어 올림
      // v17: 발을 넓게 벌려 낮게 앉고(무릎 깊이), 두 팔을 붙여 앞으로 쭉 뻗은 플랫폼 → 닿는 순간 무릎을 펴며 몸이 살짝 솟고 팔이 위로 따라 올라감
      // (이번 개선) 키프레임 사이를 부드럽게 이어 붙이고(툭 끊김 없음), 팔은 곧게 펴되 꺾이지 않게, 무릎은 앞으로만 굽게 — 닿기 전에 플랫폼 완성, 닿은 뒤 힘을 빼며 돌아와요
      var RK = keyPose(RECEIVE_KEYS, d, 220, 320); k = RK.k; Q = RK.Q;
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
    } else if (FX_V3 && A === 'spike') { var SPV = spikePoseV3(d); k = SPV.k * smooth((act.d + 1000) / 240); Q = SPV.Q; // 도움닫기 동작이 서서히 시작(툭 튀지 않게)
    } else if (FX_V3 && A === 'serve' && act.serveType === 'spike') { var SSV = keyPose(SERVE_SPIKE_KEYS, d, 300, 320); k = SSV.k * smooth((d + SERVE_ACT_PRE) / 280); Q = SSV.Q;
    } else if (A === 'spike' || (A === 'serve' && act.serveType !== 'standing' && act.serveType !== 'float')) {
      // 도움닫기 웅크림(팔 뒤로) → 도약(두 팔 위로) → 공중에서 때리는 팔을 뒤로 젖힘 → 휘둘러 내려침 → 착지
      if (d < -380) { k = smooth((d + 600) / 220); Q = { lean: 0.35, crouch: 0.6, hFx: -0.55, hFy: 0.55, hBx: -0.65, hBy: 0.5, fFx: 0.35, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0 }; }
      else if (d < -200) { k = 1; var u1 = smooth((d + 380) / 180); Q = { lean: lerp(0.35, -0.1, u1), crouch: lerp(0.6, 0, u1), hFx: lerp(-0.55, 0.45, u1), hFy: lerp(0.55, -0.9, u1), hBx: lerp(-0.65, -0.15, u1), hBy: lerp(0.5, -0.7, u1), fFx: 0.15, fFy: -0.3 * u1, fBx: -0.25, fBy: -0.45 * u1, legLift: u1 }; }
      else if (d < -30) { k = 1; var u2 = smooth((d + 200) / 170); Q = { lean: -0.22, crouch: 0, hFx: lerp(0.45, 0.6, u2), hFy: lerp(-0.9, -0.75, u2), hBx: lerp(-0.15, -0.7, u2), hBy: lerp(-0.7, -0.85, u2), fFx: 0.1, fFy: -0.35, fBx: -0.3, fBy: -0.55, legLift: 1 }; }
      else if (d < 160) { k = 1; var u3 = smooth((d + 30) / 190); Q = { lean: lerp(-0.22, 0.38, u3), crouch: 0, hFx: lerp(0.6, 0.35, u3), hFy: lerp(-0.75, 0.2, u3), hBx: lerp(-0.7, 0.85, u3), hBy: lerp(-0.85, 0.35, u3), fFx: 0.2, fFy: -0.3, fBx: -0.2, fBy: -0.4, legLift: 1 - u3 * 0.5 }; }
      else { k = 1 - smooth((d - 160) / 400); Q = { lean: 0.3, crouch: 0.45, hFx: 0.35, hFy: 0.6, hBx: 0.5, hBy: 0.65, fFx: 0.3, fFy: 0, fBx: -0.3, fBy: 0, legLift: 0 }; }
      // 서브는 때리는 손이 '뒤 손'이 아니라 같은 손 — 위 자세 그대로 써도 자연스러워요
    } else if (A === 'serve' && act.serveType === 'float') { var FLV = keyPose(FLOAT_KEYS, d, 300, 300); k = FLV.k * smooth((d + SERVE_ACT_PRE) / 280); Q = FLV.Q;
    } else if (A === 'serve' && act.serveType === 'standing') { var STV = keyPose(STAND_KEYS, d, 300, 300); k = STV.k * smooth((d + SERVE_ACT_PRE) / 280); Q = STV.Q;
    } else if (A === 'serve') { // (종류 정보가 없는 예전 기록) 공 띄우고 제자리에서 팔 스윙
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
    if (Q && k > 0) {
      k = clamp(k, 0, 1);
      // 서브·스파이크 도움닫기 중엔 다리는 달리기 걸음을 그대로 두고 팔·몸통만 동작에 맞춰요(발이 미끄러지지 않게). 점프로 뜨면 달리기가 꺼지니 곧 동작 자세로.
      if (FX_V3 && runW > 0 && (A === 'serve' || A === 'spike')) P = mixPoseSplit(P, Q, k, k * (1 - runW));
      else P = mixPose(P, Q, k);
    }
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
    var hipY = footY - legLen * (0.97 - 0.42 * P.crouch) - P.legLift * s * 0.05 - (P.bob || 0) * s, hipX = x - f * P.lean * s * 0.1 + f * (P.hip || 0) * s; // hip: 활처럼 젖힐 때 골반이 앞으로
    var sinL = Math.sin(P.lean * f), cosL = Math.cos(P.lean);
    var shX = hipX + sinL * torsoL, shY = hipY - cosL * torsoL; // 어깨(몸통 위 끝)
    var armX = hipX + sinL * torsoL * 0.84, armY = hipY - cosL * torsoL * 0.84;
    var headX = shX + sinL * (headR * 1.15), headY = shY - cosL * (headR * 1.15);
    // 그림자와 바닥 반사
    var jh = Math.min(1, p.jump / 3); // 높이 뜰수록 그림자는 작고 옅게(점프가 높아졌으니 더 뚜렷하게 차이가 나요)
    c.globalAlpha = 0.5 - 0.28 * jh; c.fillStyle = '#000'; c.beginPath(); c.ellipse(x, this.ground + 2, bodyW * 0.7 * (1 - 0.55 * jh), s * 0.09 * (1 - 0.4 * jh), 0, 0, 6.3); c.fill();
    if (!depleted) {
      var rg = c.createLinearGradient(0, this.ground, 0, this.ground + s * 0.9);
      rg.addColorStop(0, team.glow); rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.globalAlpha = 0.16 * (1 - Math.min(1, p.jump)); c.fillStyle = rg; c.fillRect(x - bodyW / 2, this.ground + 1, bodyW, s * 0.9);
    }
    // 전력 질주: 발이 닿을 때마다 뒤로 흩어지는 작은 먼지(위상은 이동 거리 기준 → 시각만으로 결정)
    var rs = Math.min(1, Math.abs(p.vx) / 4.5);
    if (rs > 0.5 && p.jump < 0.15 && !depleted && !this._ghosting) {
      var rph = p.x * 2.7 / 3.14159, back = p.vx > 0 ? -1 : 1;
      c.fillStyle = '#8FA0C2';
      for (var du = 0; du < 3; du++) {
        var u = (rph + du / 3) % 1; if (u < 0) u += 1;
        c.globalAlpha = 0.3 * (1 - u) * (rs - 0.4); c.beginPath();
        c.arc(x + back * s * (0.3 + 0.75 * u), this.ground - s * (0.05 + 0.22 * u), s * (0.05 + 0.1 * u), 0, 6.3); c.fill();
      }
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
    if (d > -90 && d < 160) {
      // 팔이 실제로 그리는 각도(머리 뒤 → 위 → 앞)를 포즈 키프레임에서 읽어 와서 잔상이 팔과 어긋나지 않게
      var KS = p.act.action === 'serve' ? SERVE_SPIKE_KEYS : SPIKE_KEYS, ka = function (dd) { var Qh = keyPose(KS, dd, 1, 1).Q; return Math.atan2(Qh.hFy, Qh.hFx * f); };
      var a0 = ka(-90), a1 = ka(160);
      if (f > 0) { if (a1 < a0) a1 += 6.283; } else { if (a1 > a0) a1 -= 6.283; }
      var u = clamp((d + 90) / 250, 0, 1), cur = ka(d), cc = cur;
      if (f > 0) { if (cc < a0) cc += 6.283; } else { if (cc > a0) cc -= 6.283; }
      cur = cc;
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
    var puffs = p.act.action === 'serve' ? [[-470, 1.4], [350, -1]] : [[-560, 1], [250, -1]];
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
    var c = this.ctx, s = this.s, t = kb.age, col = this.kbCol(kb.team), fs = Math.max(14, Math.min(26, s * 0.75));
    // 막은 팀 쪽 코트 가운데(네트 위 벽·공격 이펙트와 안 겹치게). 색 번짐·기울임 없이 글자 한 줄.
    var cam = this.cam || { z: 1, tx: 0 }, cxw = this.X(kb.team === 0 ? this.replay.court.netX * 0.5 : this.replay.court.netX * 1.5);
    var x = clamp(cam.tx + cam.z * cxw, fs * 3.4, this.w - fs * 3.4), y = this.bannerY(0.4, 108);
    var al = (t < KB_MS - 300 ? 1 : Math.max(0, (KB_MS - t) / 300)) * smooth(t / 120);
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalAlpha = al;
    tagText(c, x, y, 'KILL BLOCK', { fs: fs, color: col, weight: 700 });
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
