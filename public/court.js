/* 경기 영상 재생기: 서버가 계산해 보내 준 이벤트 목록을 시간에 맞춰 2D 코트(옆에서 본 모습)로 그립니다.
 * 계산은 전혀 하지 않고 이벤트를 읽기만 해요. 공은 서버와 같은 포물선 식으로 위치를 구합니다. */
(function (root) {
  'use strict';

  var G = 9.8;
  var SHIELD_LEAD = 400; // 관통 접촉 몇 ms 전부터 방어막을 보여 줄지
  var SPEED_SHOW_MS = 3200, SPEED_FADE_MS = 600; // 스파이크 구속 표시 시간
  var GRADE_MS = 1200; // 리시브 정확도 표시 시간
  var SLIDE_PRE = 330, SLIDE_POST = 800; // 슬라이딩 동작: 접촉 전 몸 던지기 ~ 접촉 후 일어나기(ms)
  // 초강력 스파이크(110km/h 이상이 상대 코트 바닥에 꽂힘) 연출: 간단한 착지 이펙트 + 짧은 히트스탑(확대·슬로우 모션 없음)
  var MEGA_KMH = 110;
  // 히트스탑: 임팩트 순간 화면 시각을 hold(ms)만큼 붙잡았다가 HS_CATCH(ms)에 걸쳐 따라잡아요(Replay.displayT)
  var HS_HOLD = { hit: 60, smash: 90, land: 110, block: 150, dig: 120 }, HS_CATCH = 560, HS_MAX = 120, HIT_STOP_KMH = 90; // (12/13) 멈춤은 조금 길게, 따라잡기는 길고 부드럽게
  // v16 4스텝 액티브 컷신: 화면 연출 CS_LEN(ms). 그동안 코트 화면은 히트스탑처럼 발동 순간에 멈췄다가 CS_CATCH에 걸쳐 따라잡아요.
  //   (v18) 3박자 컷신 1.7초: 빌드업 0~520 → 피크 520~1250 → 페이드 1250~1700. app.js가 rp.csLen(= CS_LEN)만큼 재생 시계를 멈춰요.
  var CS_LEN = 1700, CS_HOLD = CS_LEN, CS_CATCH = 1300, HS_SPAN = CS_HOLD + CS_CATCH;
  var FINAL_SLOW = { from: -700, to: 250, factor: 0.3, ease: 160 }; // 경기 마지막 득점 직전 슬로우 모션
  // (12/13 Song) 180km/h 이상 강스파이크가 상대 코트 바닥에 꽂히는 순간: 거의 멈춘 듯한 슬로우(core 동안 factor) 뒤 부드럽게 원래 속도로.
  //   착지 core(0~80ms)를 약 1초, 앞뒤 완급까지 합쳐 실제로 약 2초 정도 머물러요.
  var SLAM_KMH = 180, SLAM_SLOW = { pre: 1, core0: 0, core1: 220, post: 520, factor: 0.1 }; // (12/13 Song) 착지 전에는 그대로, 바닥에 닿는 순간부터 슬로우
  var SLOT_X = 200; // (12/13) 위쪽 표시가 다음 표시에 자리를 넘기며 사라지는 시간(ms)
  var SMASH_HOLD = 160, SMASH_WARP_MS = 620; // (12/13) 180km/h 이상 타격: 히트스탑(ms)과 공간 왜곡 연출 길이
  var CUE_MS = 1500, LONG_RALLY = 18, HOT_RALLY = 12, NET_FX_MS = 750, DOWN_FX_MS = 1300;
  var MEGA_IMPACT_MS = 1100;
  // SUPER DIG: 95km/h 이상 스파이크를 PERFECT로 받아낸 순간(연출만, 판정과 무관)
  var DIG_KMH = 95, DIG_MS = 1400, DIG_PRE = 320;
  var RECV_KMH = 85, RECV_MS = 950; // (12/14) 강한 스파이크 리시브 연출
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
  var DUMP_MS = 1300; // 세터 페인트 문구 표시 시간
  var TIMEOUT_MS = 2600; // 작전 타임 배너 표시 시간(v8)

  // v15·v16 액티브 스킬 연출: 발동 이름표(작은 알약) 표시 시간(3스텝/4스텝), 스카이 스파이크 점프(보통 스파이크 점프 1.8의 약 2배)
  var TAG_MS3 = 1000, TAG_MS4 = 1200;
  // 쿨타임 표시용 기본값(match_start의 trait에 cdMs·firstMs·durationMs가 없는 예전 기록용). balance.js traits와 같은 값이에요.
  var SKILL_CAT = { hunter: { first: 10000, cd: 30000 }, sky_spike: { first: 30000, cd: 100000 }, zero_tempo: { first: 15000, cd: 60000 }, absolute_guard: { first: 15000, cd: 45000 }, last_stand: { first: 0, cd: 30000, dur: 10000 }, shark: { first: 8000, cd: 30000 } };
  var SKY_JUMP = 4.0, SKY_PRE = 480, SKY_POST = 520;
  var SKILL_ICON = ['①', '②', '③', '④'];
  // (v23) 필드 연출 대상: k = 'win'(지속 구간) | 'one'(한 번 터지는 버스트, len ms) | 'shots'(스파이크 N번이 끝날 때까지)
  var FX_DEF = { iron: { k: 'win', dur: 10000 }, sniper: { k: 'win', dur: 10000 }, poacher: { k: 'win', dur: 12000 }, quick_combo: { k: 'win', dur: 8000 },
    wall: { k: 'win', dur: 7000 }, iron_wall_dig: { k: 'win', dur: 10000 }, hunt_set: { k: 'win', dur: 10000 },
    server: { k: 'one', len: 900 }, jump_serve_ace: { k: 'one', len: 1100 }, hunter: { k: 'one', len: 900 }, hunt_exec: { k: 'one', len: 1100 }, cannon: { k: 'shots' },
    aurora_set: { k: 'win', dur: 12000 }, tidal_dig: { k: 'win', dur: 8000 }, comet_spike: { k: 'win', dur: 10000 }, comet_ex: { k: 'win', dur: 14000 }, gravity_set: { k: 'win', dur: 10000 }, event_horizon: { k: 'win', dur: 10000 }, // (v27) 우주 4스텝
   
    dok_gamtu: { k: 'win', dur: 12000 }, dok_ttukttak: { k: 'win', dur: 10000 }, dok_onefoot: { k: 'win', dur: 10000 }, dok_lure: { k: 'shots' },
    phantom_feint: { k: 'shots' }, counter_set: { k: 'one', len: 1400 }, riposte_dig: { k: 'win', dur: 10000 }, life_drain: { k: 'win', dur: 12000 } }; // (v26) 개성 특성 // (12/13) 도깨비 리그 특성 // (v24) 오로라·타이달·코메트도 지속 구간 필드 연출
  var EX_LV = { jump_serve_ace: 1, hunt_exec: 1, hunt_set: 1, cannon: 1, wall: 1, iron_wall_dig: 1 }; // 기본형보다 한 단계 위(같은 모티프 + 겹겹이 더)
  var SKILL_EN = { phantom_feint: 'PHANTOM FEINT', counter_set: 'COUNTER TOSS', riposte_dig: 'RIPOSTE DIG', life_drain: 'LIFE DRAIN', dok_gamtu: 'GOBLIN HAT', dok_ttukttak: 'TTUKTTAK TOSS', dok_onefoot: 'ONE-LEG SMASH', dok_lure: 'WILL-O-WISP', dokkaebi: 'DOKKAEBI', sky_spike: 'SKY SPIKE', hunter: 'HUNTER', zero_tempo: 'ZERO TEMPO', absolute_guard: 'ABSOLUTE GUARD', aurora_set: 'AURORA SET', tidal_dig: 'TIDAL DIG', comet_spike: 'COMET SPIKE', last_stand: 'LAST STAND', cannon: 'CANNON EX', wall: 'IRON WALL', server: 'SERVE MASTER', iron: 'IRON BODY', sniper: 'SNIPER', quick_combo: 'QUICK COMBO', hunt_set: 'HUNTER TOSS', iron_wall_dig: 'IRON DIG', poacher: 'POACHER', jump_serve_ace: 'JUMP SERVE ACE', hunt_exec: 'HUNTER EX', comet_ex: 'COMET SPIKE EX', gravity_set: 'GRAVITY TOSS', event_horizon: 'EVENT HORIZON', cosmos: 'COSMIC COURT', sand_set: 'SAND BEACH', tsunami: 'TSUNAMI', tidal_ex: 'TIDAL DIG EX', shark: 'DEEP SEA PREDATOR' };
  // (v27) 우주 4스텝 컷신은 비슷한 기본형 연출(실루엣·포즈·문양)을 빌려 쓰고 색만 우주 팔레트로 그려요
  var CS_ALIAS = { comet_ex: 'comet_spike', gravity_set: 'aurora_set', event_horizon: 'tidal_dig' };

  // (v25) 5스텝 도깨비 수호신: 발동마다 전용 컷신(DK_CS_LEN ms, 재생 시계를 그만큼 멈춰요) + 코트 위 도깨비불·거대 도깨비 연출
  var DK_CS_LEN = 2700, DK_GIANT_PRE = 1000, DK_LAND_MS = 2000;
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
    this.effects = []; this.saves = []; this.drains = []; // (v26) 생명 착취
    this.points = [];
    this.momentum = []; // 기세(연속 득점) 이벤트
    this.comebacks = []; // 역전의 흐름 이벤트
    this.timeouts = []; // 작전 타임(v8)
    this.tactics = this.start.tactics || null; // 팀 전술 [{key,label}, ...] (예전 경기엔 없음)
    this.durationMs = 0;

    this.teams.forEach(function (tm, ti) {
      tm.players.forEach(function (p) {
        self.players[p.id] = { id: p.id, pos: p.pos, team: ti, x0: p.x, hpMax: p.hpMax, stats: p.stats, trait: p.trait || null, extra: p.extraTrait || null };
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
        case 'effect': if (e.kind === 'save') self.saves.push(e); else if (e.kind === 'drain') self.drains.push(e); else if (e.kind !== 'sniper') self.effects.push(e); break; // 스나이퍼 효과는 컷신을 없앴어요 // save(v10): 관통 3~4단계 극적 세이브는 따로 연출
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
    var kmhAt = {}, dkHitAt = {};
    this.touches.forEach(function (e) { if (e.action === 'spike' && e.kmh != null) kmhAt[e.t] = e.kmh; if (e.action === 'spike' && e.skill === 'dokkaebi') dkHitAt[e.t] = e.variant || 'club'; });
    this.spikeImpacts = [];
    this.balls.forEach(function (b) {
      if (b.kind !== 'spike' || (b.end !== 'ground' && b.end !== 'contact')) return;
      if (dkHitAt[b.t]) return; // 도깨비 수호신 공은 전용 착지 연출(drawDokkaebiWorld)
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

    // (12/13) 180km/h 이상 강스파이크가 상대 코트 바닥에 꽂힌 순간(도깨비 방망이 포함): 슬로우 모션 연출
    this.slams = [];
    this.balls.forEach(function (b) {
      if (b.kind !== 'spike' || b.end !== 'ground' || !(kmhAt[b.t] >= SLAM_KMH)) return;
      var tau = b.ms / 1000, lx = b.x0 + b.vx * tau;
      var inOpp = b.vx >= 0 ? (lx > court.netX && lx <= court.length) : (lx < court.netX && lx >= 0);
      if (inOpp) self.slams.push({ t: b.t + b.ms, x: lx, kmh: kmhAt[b.t] });
    });
    // (v25) 스킬 스파이크·서브가 코트 바닥에 꽂히는 순간의 '지면 폭발' 목록(스킬별 연출·효과음용). 판정과 무관, 기록에서 계산만.
    //   key: sky | comet | cannon | hunt | sniper | jserve | blaster. 착탄 위치(x)는 공 궤적의 실제 바닥 도달점이에요.
    var BOOM_KEY = { sky_spike: 'sky', comet_spike: 'comet', comet_ex: 'silver', cannon: 'cannon', hunt_exec: 'hunt', hunter: 'hunt', hunt_set: 'hunt', sniper: 'sniper', jump_serve_ace: 'jserve', server: 'jserve' };
    this.booms = [];
    this.balls.forEach(function (b) {
      if ((b.kind !== 'spike' && b.kind !== 'serve') || b.end !== 'ground') return;
      var te = null, j;
      for (j = 0; j < self.touches.length; j++) { var q = self.touches[j]; if (Math.abs(q.t - b.t) < 5 && q.action === b.kind) { te = q; break; } }
      if (!te) return;
      var key = te.skill ? BOOM_KEY[te.skill] : null, P = self.players[te.p];
      if (!key && b.kind === 'spike' && te.strong && P && P.trait && P.trait.key === 'blaster') key = 'blaster';
      if (!key) return;
      var tau = b.ms / 1000, bx = b.x0 + b.vx * tau;
      if (!(bx >= 0 && bx <= self.court.length)) return;
      var kmh = te.kmh != null ? te.kmh : Math.round(Math.sqrt(b.vx * b.vx + b.vy * b.vy) * 3.6);
      self.booms.push({ key: key, t: b.t + b.ms, x: bx, p: te.p, team: P ? P.team : 0, kmh: kmh, power: clamp((kmh - 35) / 85, 0, 1), ex: te.skill === 'hunt_exec' || te.skill === 'jump_serve_ace', seed: Math.round((b.t % 9973) * 0.37 + bx * 11) });
    });
    this.booms.sort(function (a, b) { return a.t - b.t; });

    // ---- 타격감: 모든 접촉·바닥 착지를 한 목록으로(공 찌그러짐·섬광·화면 킥·몸 반동이 함께 읽어요). 화면 연출 전용. ----
    //   power 0~1 = 공 속도, (dx, dy) = 힘이 향하는 화면 방향(아래가 +). 리시브·착지는 들어온 공, 나머지는 나가는 공 기준.
    this.contacts = [];
    var outB = {}, inB = {};
    this.balls.forEach(function (b) { outB[b.t] = b; if (b.end === 'contact') inB[b.t + b.ms] = b; });
    function near(map, t) { for (var d = 0; d < 5; d++) { if (map[t + d]) return map[t + d]; if (map[t - d]) return map[t - d]; } return null; }
    function endOf(b) { var q = b.ms / 1000; return { x: b.x0 + b.vx * q, y: Math.max(0, b.y0 + b.vy * q - 0.5 * G * q * q), vx: b.vx, vy: b.vy - G * q }; }
    this.touches.forEach(function (e) {
      var a = e.action, bo = near(outB, e.t), bi = near(inB, e.t), ei = bi ? endOf(bi) : null;
      if (!self.players[e.p] || (!bo && !ei)) return;
      var vin = ei ? Math.hypot(ei.vx, ei.vy) * 3.6 : 60, vout = bo ? Math.hypot(bo.vx, bo.vy) * 3.6 : 40;
      var d = a === 'receive' && ei ? ei : bo || ei, l = Math.hypot(d.vx, d.vy) || 1, pw;
      if (a === 'spike' || a === 'serve') pw = clamp(((e.kmh != null ? e.kmh : vout) - 40) / 80, 0, 1);
      else if (a === 'receive') pw = clamp((vin - 30) / 90, 0, 1);
      else if (a === 'block') pw = e.result === 'stuff' ? Math.max(0.75, clamp((vin - 40) / 80, 0, 1)) : clamp((vin - 40) / 80, 0, 1);
      else pw = a === 'set' ? 0.1 : 0.2;
      self.contacts.push({ t: e.t, kind: a, p: e.p, power: pw, stuff: e.result === 'stuff', type: e.serveType || '', slide: !!e.slide,
        x: bo ? bo.x0 : ei.x, y: bo ? bo.y0 : ei.y, dx: d.vx / l, dy: -d.vy / l });
    });
    this.balls.forEach(function (b) {
      if (b.end !== 'ground' && b.end !== 'out') return;
      var q = endOf(b); if (q.y > 0.05) return;
      var v = Math.hypot(q.vx, q.vy), l = v || 1, sp = b.kind === 'spike';
      self.contacts.push({ t: b.t + b.ms, kind: 'floor', spike: sp, power: clamp((v * 3.6 - 30) / 90, 0, 1), x: q.x, y: 0, dx: q.vx / l, dy: -q.vy / l });
    });
    this.contacts.sort(function (a, b) { return a.t - b.t; });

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
    // (12/14 Song) 강한 스파이크를 받는 리시버 연출: RECV_KMH 이상 스파이크를 받는 순간(등급 무관, 잘 받을수록 화려하게)
    this.powerRecvs = [];
    var lsp = null;
    this.touches.forEach(function (e) {
      if (e.action === 'spike') { lsp = e; return; }
      if (e.action === 'receive' && lsp && e.t - lsp.t < 1500 && lsp.kmh >= RECV_KMH && self.players[e.p] && self.players[lsp.p]) {
        self.powerRecvs.push({ t: e.t, p: e.p, team: self.players[e.p].team, kmh: lsp.kmh, grade: e.grade || 'good', dir: self.players[lsp.p].team === 0 ? 1 : -1, seed: Math.round(e.t % 997) });
      }
      lsp = null;
    });
    // 킬 블록·강타 순간(히트스탑 연출용)
    this.killBlocks = []; this.hardHits = [];
    this.touches.forEach(function (e) {
      if (e.action === 'block' && e.result === 'stuff' && self.players[e.p]) self.killBlocks.push({ t: e.t, p: e.p, team: self.players[e.p].team });
      if (e.action === 'spike' && e.kmh >= HIT_STOP_KMH) self.hardHits.push({ t: e.t, kmh: e.kmh });
    });
    // (12/13) 180km/h 이상 스파이크를 치는 순간: 히트스탑 + 공간 왜곡 연출
    this.smashHits = this.touches.filter(function (e) { return e.action === 'spike' && e.kmh >= SLAM_KMH && self.players[e.p]; }).map(function (e) { return { t: e.t, kmh: e.kmh, p: e.p, team: self.players[e.p].team, ex: !!e.cometEx }; });
    // 히트스탑 목록(재생 시각순): 강한 스파이크 타격, 초강력 스파이크 착지, 킬 블록, SUPER DIG·SAVE
    this.hitStops = [];
    // (v19) 스매시 히트스탑 제거: 강한 스파이크 타격(hardHits)과 초강력 스파이크 착지(megaImpacts)는 더 이상 화면을 멈추지 않아요.
    //   킬 블록과 SUPER DIG·SAVE는 그대로예요.
    // (12/13 Song) 킬 블록·SUPER DIG·SAVE 히트스탑은 없앴어요. 깔끔하게 180km/h 이상 강타만 멈춰요.
    this.smashHits.forEach(function (h) { if (h.ex) return; /* (12/14) 코메트 EX는 전용 컷신(슬로우·확대)이 멈춤을 대신해요 */ self.hitStops.push({ t: h.t + 12, hold: SMASH_HOLD, kind: 'smash' }); }); // 공이 라켓을 막 떠난 순간(12ms 뒤)에 멈춰요
    this.hitStops.sort(function (a, b) { return a.t - b.t; });
    // 배너는 한 번에 하나: KILL BLOCK·SUPER DIG 배너가 떠 있는 동안 생긴 상황 배너는 그 배너가 빠진 뒤에 이어서 띄워요
    this.cues.forEach(function (q) {
      self.superDigs.forEach(function (d) { if (q.t >= d.t - 200 && q.t < d.t + DIG_MS - 150) q.t = d.t + DIG_MS - 150; });
      self.killBlocks.forEach(function (k) { if (q.t >= k.t - 200 && q.t < k.t + KB_MS - 150) q.t = k.t + KB_MS - 150; });
    });
    this.cues.sort(function (a, b) { return a.t - b.t; });
    // (12/13) 화면 위쪽 한 자리(구속 숫자·KILL BLOCK·SUPER DIG·SMASH·상황 배너)는 '나중에 나온 것'이 차지해요.
    //   먼저 있던 표시는 새 표시가 나오는 순간 SLOT_X(ms)에 걸쳐 사라지고, 새 표시가 끝나도 다시 나타나지 않아요(깜빡임 방지).
    var sl = [];
    this.touches.forEach(function (e) { if (e.action === 'serve' || (e.action === 'spike' && e.kmh != null && !(e.skill === 'dokkaebi' && e.variant === 'wisp'))) sl.push(e.t); });
    this.megaImpacts.forEach(function (im) { sl.push(im.t + 40); });
    this.superDigs.forEach(function (d) { sl.push(d.t); });
    this.killBlocks.forEach(function (k) { sl.push(k.t); });
    this.cues.forEach(function (q) { sl.push(q.t); });
    this.slotT = sl.sort(function (a, b) { return a - b; });
    this.finalPoint = this.winner != null && this.points.length ? this.points[this.points.length - 1] : null;
    // 예전(비 S급) 특성 컷신(캐논·서브 마스터·파괴자·스나이퍼·클러치 등)은 없앴어요. sfx.js가 읽는 rp.cannons는 빈 목록으로 남겨요.
    this.cannons = [];
    function spikeBall(e) { for (var i = 0; i < self.balls.length; i++) if (self.balls[i].kind === 'spike' && Math.abs(self.balls[i].t - e.t) < 5) return self.balls[i]; return null; }
    // (12/13 Song) 역습 디그 공: 하늘 높이 쭉 솟았다가 빠르게 내리꽂히는 궤적으로 그려요(시작·끝 위치와 시간은 그대로라 판정과 같아요).
    this.touches.forEach(function (e) { if (e.riposte) { var rb = spikeBall(e); if (rb) { rb.rip = true; var top = rb.y0 + (rb.vy > 0 ? rb.vy * rb.vy / (2 * G) : 0); rb.ripH = clamp(RIP_TOP - top, 1.5, 9); } } }); // 화면 위 끝(7m) 바로 아래까지 솟아요

    // ---- v15 신규 3·4스텝 특성 연출(skill 이벤트 + 접촉의 skill 표시) ----
    // 전부 이벤트 시각에서만 계산해요. 그래서 배속·되감기·탐색을 해도 같은 시각엔 같은 그림이에요.
    var skEvs = events.filter(function (e) { return e.type === 'skill'; }).sort(function (a, b) { return a.t - b.t; });
    this.cutins = skEvs.filter(function (e) { return e.phase === 'use' || (e.key === 'last_stand' && e.phase === 'on'); }); // 발동 이름표용(이름은 예전 컷인에서 그대로)
    var FISH_NM = { piranha: '피라냐', whiteshark: '백상아리', squid: '거대 오징어', whale: '향유고래' }; // (12/17) 샤크 이름표에 물고기 이름
    this.cutins = this.cutins.map(function (e) { return e.key === 'shark' && e.fish ? Object.assign({}, e, { label: (e.label || '샤크') + ' · ' + (FISH_NM[e.fish] || e.fish) }) : e; });
    // (v26) 개성 패시브가 실제로 먹힌 순간도 작은 이름표로(템포 체인지·승부수·도발·연속 리시브·무회전·광폭)
    var pTag = function (t, pid, key, label) { var P = self.players[pid]; if (P) self.cutins.push({ t: t, key: key, team: P.team, pid: pid, label: label, step: 3, passive: true }); };
    var lastBers = {};
    events.forEach(function (e) {
      if (e.type === 'touch') {
        if (e.tempoShift) pTag(e.t, e.p, 'tempo_changer', e.quick ? '템포 체인지 ⚡' : '템포 체인지 ⤴');
        else if (e.gamble === 'win') pTag(e.t, e.p, 'gambler', '승부수!');
        else if (e.taunt) pTag(e.t, e.p, 'taunt', '도발');
        else if (e.chain >= 2) pTag(e.t, e.p, 'rally_runner', '연속 리시브 ×' + e.chain);
        else if (e.knuckle) pTag(e.t, e.p, 'knuckle', '무회전');
      } else if (e.type === 'hp_all' && e.cause === 'berserk') {
        Object.keys(e.hp).forEach(function (id) { var P = self.players[id]; if (!P || !P.hpMax || !(e.hp[id] / P.hpMax < 0.5) || e.t - (lastBers[id] || -1e9) < 9000) return; var prev = self.touches.filter(function (q) { return q.p === id && q.action === 'spike' && q.t <= e.t + 5; }).pop(); if (!prev || Math.abs(prev.t - e.t) > 50) return; lastBers[id] = e.t; pTag(e.t, id, 'berserker', '광폭화!'); });
      }
    });
    this.cutins.sort(function (a, b) { return a.t - b.t; });
    // 컷신은 4스텝 액티브 중에서도 결정적인 때만, 랠리당 한 번:
    //   발동한 선수가 득점 장면(득점 팀의 마지막 두 터치)에 관여했거나 세트·매치 포인트 랠리일 때. 평소에는 컷신 사이를 CS_GAP랠리 이상 띄워요.
    //   (컷신이 없는 발동도 코트 위 이펙트와 이름표는 그대로 나와요.)
    this.cutscenes = [];
    var csPend = [], csTouch = [], csScore = [0, 0], csRally = 0, csLast = -99, CS_GAP = 4;
    events.forEach(function (e) {
      if (e.type === 'set_start') csScore = [0, 0];
      else if (e.type === 'rally_start') { csScore = e.score || csScore; csTouch = []; csRally++; }
      else if (e.type === 'touch') csTouch.push(e.p);
      else if (e.type === 'skill' && e.phase === 'use' && e.step >= 4 && e.key !== 'dokkaebi' && e.key !== 'shark' && self.players[e.pid]) csPend.push(e);
      else if (e.type === 'point') {
        var key = [0, 1].some(function (k) { var x = csScore[k] + 1; return x >= need1 && x - csScore[1 - k] >= 2; });
        var last = csTouch.filter(function (id) { return self.players[id] && self.players[id].team === e.team; }).slice(-2);
        var pick = csPend.filter(function (u) { return last.indexOf(u.pid) >= 0; })[0] || (key ? csPend[0] : null);
        if (pick && !key && csRally - csLast < CS_GAP) pick = null;
        if (pick) csLast = csRally;
        if (pick) self.cutscenes.push({ t: pick.t, key: pick.key, pid: pick.pid, team: self.players[pick.pid].team, label: pick.label });
        csPend = []; csScore = e.score || csScore;
      }
    });
    this.cutscenes.sort(function (p, q) { return p.t - q.t; });
    // (v17) 컷신은 더 이상 히트스탑(그리는 시각만 붙잡고 나중에 빨리 따라잡기)을 쓰지 않아요 — 따라잡는 동안 경기가 건너뛰듯 보였어요.
    //   대신 화면(app.js)이 재생 시계 자체를 CS_LEN 동안 멈춰요(cutsceneCross). 멈춘 만큼 실시간 중계가 서버보다 살짝 늦어지는 건 마지막 득점 슬로우와 같아요.
    this.hitStops.sort(function (a, b) { return a.t - b.t; });
    // (12/13) 히트스탑을 차례로 이어 붙여요: 각 멈춤은 '화면이 그 순간에 닿는 실제 시각(r)'에 시작하고, 그때 이미 밀린 시간(L0)을 안고 멈췄다가 함께 따라잡아요.
    //   → 강타 히트스탑 뒤 따라잡는 중에 나온 킬 블록도 제 순간에 확실히 멈춰요(예전엔 둘 중 큰 쪽만 써서 묻혔어요).
    var prevH = null;
    this.hitStops.forEach(function (h) {
      var lo = h.t, hi = h.t + HS_SPAN + 4000;
      if (prevH) for (var it = 0; it < 40; it++) { var md = (lo + hi) / 2; if (md - lagIn(prevH, md) < h.t) lo = md; else hi = md; }
      h.r = prevH ? hi : h.t; h.L0 = prevH ? Math.max(0, lagIn(prevH, h.r)) : 0; prevH = h;
    });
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
    this.skies = []; this.guards = []; this.hunts = []; this.zeroTempos = []; this.infield = [];
    skEvs.forEach(function (e) {
      if ((e.key !== 'hunter' && e.key !== 'hunt_exec') || e.phase !== 'use' || !self.players[e.pid]) return;
      var ex = e.key === 'hunt_exec', nHit = ex ? Math.max(1, e.charges || 2) : 1, span = ex ? 12000 : 2500, hits = [];
      for (var i = 0; i < self.touches.length && hits.length < nHit; i++) { var tc = self.touches[i]; if (tc.t >= e.t && tc.t - e.t < span && tc.p === e.pid && tc.action === 'spike') hits.push(tc); }
      var hit = hits.length ? hits[0] : null, lastHit = hits.length ? hits[hits.length - 1] : null, hb = lastHit ? spikeBall(lastHit) : null;
      self.hunts.push({ key: e.key, ex: ex, t0: e.t, hitT: hit ? hit.t : null, lastHitT: lastHit ? lastHit.t : null, hits: hits.map(function (x) { return x.t; }), p: e.pid, team: self.players[e.pid].team, target: e.target, t1: hb ? hb.t + hb.ms + 250 : lastHit ? lastHit.t + 1200 : e.t + (ex ? 6000 : 2500) });
    });
    // (v23) 3스텝 액티브 + EX 필드 연출 목록: 지속형은 구간(use~off), 한 번형은 짧은 버스트, 캐논은 충전(스파이크 N번)이 끝날 때까지.
    skEvs.forEach(function (e) {
      var d = FX_DEF[e.key]; if (e.phase !== 'use' || !d || !self.players[e.pid]) return;
      var t1 = e.t + d.len, shots = null, i;
      if (d.k === 'win') { t1 = e.t + (e.durationMs || d.dur); for (i = 0; i < skEvs.length; i++) if (skEvs[i].phase === 'off' && skEvs[i].key === e.key && skEvs[i].pid === e.pid && skEvs[i].t > e.t) { t1 = skEvs[i].t; break; } }
      else if (d.k === 'shots') {
        var n = Math.max(1, e.charges || 3); shots = [];
        for (i = 0; i < self.touches.length && shots.length < n; i++) { var tc = self.touches[i]; if (tc.t >= e.t && tc.p === e.pid && tc.action === 'spike') shots.push(tc.t); }
        t1 = shots.length >= n ? shots[n - 1] + 600 : e.t + 12000; shots.n = n;
      }
      self.infield.push({ key: e.key, p: e.pid, team: self.players[e.pid].team, t0: e.t, t1: t1, step: e.step, label: e.label, win: d.k === 'win', shots: shots });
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
    // (v24) 4스텝 스킬이 실제로 먹히는 순간(스파이크·토스·리시브·블록) 임팩트 목록
    this.impacts = [];
    var IMP_ACT = { comet_spike: 'spike', comet_ex: 'spike', gravity_set: 'spike', event_horizon: 'receive', cannon: 'spike', hunt_set: 'spike', aurora_set: 'set', tidal_dig: 'receive', dok_onefoot: 'spike', dok_lure: 'spike', phantom_feint: 'spike', counter_set: 'spike', riposte_dig: 'free', life_drain: 'spike' };
    this.touches.forEach(function (e, idx) {
      var P = self.players[e.p]; if (!P) return; var key = null, q, fi;
      if (e.skill && IMP_ACT[e.skill] === e.action) key = e.skill;
      else if (e.action === 'block' || e.action === 'receive') {
        for (fi = 0; fi < self.infield.length; fi++) { q = self.infield[fi]; if (e.t < q.t0 || e.t >= q.t1) continue; if (e.action === 'block' && q.key === 'wall' && q.team === P.team) { key = 'wall'; break; } if (e.action === 'receive' && q.key === 'iron_wall_dig' && q.p === e.p) { key = 'iron_wall_dig'; break; } }
      }
      if (!key) return;
      var o = { key: key, t: e.t, p: e.p, team: P.team, target: e.target || null, t1: e.t + 900, landT: null, landX: null, ground: false, fd: 0 };
      if (e.action === 'spike' || (e.action === 'free' && e.riposte)) { var sb = spikeBall(e); if (sb) { o.landT = sb.t + sb.ms; o.landX = sb.x0 + sb.vx * sb.ms / 1000; o.ground = sb.end === 'ground'; o.t1 = Math.max(o.t1, o.landT + 1100); } }
      if (e.action === 'set') for (var j = idx + 1; j < self.touches.length && j < idx + 3; j++) if (self.touches[j].t > e.t) { o.fd = Math.min(2500, self.touches[j].t - e.t); o.t1 = e.t + o.fd + 700; break; }
      self.impacts.push(o);
    });
    this.drains.forEach(function (e) { var V = self.players[e.p], B = self.players[e.by]; if (V && B) self.impacts.push({ key: 'drain_flow', t: e.t, p: e.p, by: e.by, team: B.team, t1: e.t + 1100, heal: e.heal }); }); // (v26) 생명 착취: 맞은 상대 → 우리 팀으로 흐르는 붉은 기운
    this.impacts.sort(function (a, b) { return a.t - b.t; });
    // ---- (v25) 도깨비 수호신: 발동할 때마다 전용 컷신 + 스파이크(도깨비불/도깨비 방망이) 연출 목록 ----
    this.dokkaebi = []; this.wispByT = {};
    // (12/15 Song) 도깨비 컷신은 득점에 관여했을 때만: 도깨비 팀이 그 랠리를 따냈고, 도깨비가 우리 팀 마지막 두 번의 터치 안에 있을 때
    var dkPend = [], dkTouch = [];
    events.forEach(function (e) {
      if (e.type === 'rally_start') { dkPend = []; dkTouch = []; }
      else if (e.type === 'touch') dkTouch.push(e.p);
      else if (e.type === 'skill' && e.key === 'dokkaebi' && e.phase === 'use' && self.players[e.pid]) dkPend.push(e);
      else if (e.type === 'point') {
        var last2 = dkTouch.filter(function (id) { return self.players[id] && self.players[id].team === e.team; }).slice(-2);
        dkPend.forEach(function (u) {
          if (self.players[u.pid].team !== e.team || last2.indexOf(u.pid) < 0) return;
          self.cutscenes.push({ t: u.t, key: 'dokkaebi', variant: u.variant || 'club', pid: u.pid, team: self.players[u.pid].team, label: u.label || '도깨비 수호신', len: DK_CS_LEN });
        });
        dkPend = [];
      }
    });
    this.cutscenes.sort(function (p, q) { return p.t - q.t; });
    this.touches.forEach(function (e) {
      if (e.action !== 'spike' || e.skill !== 'dokkaebi' || !self.players[e.p]) return;
      var sb = spikeBall(e), v = e.variant || 'club', tau = sb ? sb.ms / 1000 : 0;
      var o = { variant: v, p: e.p, team: self.players[e.p].team, hitT: e.t, landT: sb ? sb.t + sb.ms : e.t + 600, x0: sb ? sb.x0 : 0, y0: sb ? sb.y0 : 4,
        landX: sb ? sb.x0 + sb.vx * tau : null, landY: sb ? Math.max(0, sb.y0 + sb.vy * tau - 0.5 * G * tau * tau) : 0, ground: !!(sb && sb.end === 'ground'), dir: sb && sb.vx < 0 ? -1 : 1 };
      self.dokkaebi.push(o);
      if (v === 'wisp' && sb) self.wispByT[sb.t] = o;
    });
    if (root.CourtCosmic) root.CourtCosmic.parse(this, events); // (v27) 코스믹 코트·우주 기믹·은빛 혜성·빅뱅 연출 목록
    if (root.CourtCannon) root.CourtCannon.parse(this, events); // (12/15) 캐논 EX 바주카 컷신
    if (root.CourtOcean) root.CourtOcean.parse(this, events); // (v28) 심해 코트·물고기·향유고래·쓰나미 연출
  }
  // 이 시각에 보이는 도깨비 수호신 연출(거대 도깨비는 타격 DK_GIANT_PRE 전부터, 착지 연출은 DK_LAND_MS 동안)
  Replay.prototype.dkAt = function (t) {
    var L = this.dokkaebi, out = null;
    for (var i = 0; i < L.length; i++) { var o = L[i]; if (t >= o.hitT - DK_GIANT_PRE && t < o.landT + DK_LAND_MS) (out = out || []).push(o); }
    return out;
  };
  // 도깨비불 공의 화면 위치: 서버 궤적(착지 시각·지점은 그대로) 대신 천천히 일렁이며 떠내려가는 길
  function wispPos(o, tau, endTau) {
    var u = clamp(tau / endTau, 0, 1), dx = (o.landX - o.x0);
    var xu = u - 0.06 * Math.sin(2 * Math.PI * u);
    var y = o.y0 * Math.pow(1 - u, 1.15) + 1.1 * Math.sin(Math.PI * Math.min(1, u * 1.25)) * (1 - u) + 0.28 * Math.sin(u * Math.PI * 6) * (1 - u);
    return { x: o.x0 + dx * xu + 0.18 * Math.sin(u * 17) * (1 - u), y: Math.max(0, y) };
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
    for (i = 0, n = this.infield.length; i < n; i++) { var f = this.infield[i]; if (t >= f.t0 && t < f.t1) { o = o || {}; (o.fx = o.fx || []).push({ f: f, age: t - f.t0, rem: f.t1 - t }); } }
    var ii = lastIdx(this.impacts, t); for (i = ii; i >= 0 && i > ii - 6; i--) { var im = this.impacts[i]; if (t >= im.t - 40 && t < im.t1) { o = o || {}; (o.imp = o.imp || []).push({ i: im, age: t - im.t }); } }
    var bi = lastIdx(this.booms, t + BOOM_LEAD); for (i = bi; i >= 0 && i > bi - 3; i--) { var bm = this.booms[i]; if (t >= bm.t - BOOM_LEAD && t < bm.t + BOOM_LIFE) { o = o || {}; (o.booms = o.booms || []).push({ b: bm, age: t - bm.t }); } }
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
  function lagIn(h, t) { // 히트스탑 h가 맡은 구간에서 실제 시각 t의 밀린 시간(ms)
    var u = t - h.r, cm = h.cm || HS_CATCH, tot = h.L0 + h.hold;
    if (u < 0) return 0;
    if (u < h.hold) return h.L0 + u;
    if (u < h.hold + cm) { var q = (u - h.hold) / cm; return tot * (1 - q * q * q * (q * (q * 6 - 15) + 10)); }
    return 0;
  }
  function lagOf(u, hold, cm) { // 이벤트 후 경과 u(ms)에서 화면이 서버 시각보다 늦은 정도(ms)
    if (u < 0) return 0;
    if (u < hold) return u;
    cm = cm || HS_CATCH;
    if (u < hold + cm) { var q = (u - hold) / cm; return hold * (1 - q * q * q * (q * (q * 6 - 15) + 10)); } // 더 부드러운 곡선(smootherstep)
    return 0;
  }
  // 시각 t0에 시작한 위쪽 표시가 지금(t) 얼마나 남았는지(1 = 그대로, 0 = 사라짐): t0 뒤에 다른 표시가 시작했으면 그때부터 사라져요
  Replay.prototype.slotCut = function (t0, t) {
    var L = this.slotT; if (!L) return 1;
    var lo = 0, hi = L.length; while (lo < hi) { var m = (lo + hi) >> 1; if (L[m] <= t0 + 1) lo = m + 1; else hi = m; }
    if (lo >= L.length || L[lo] > t) return 1;
    return clamp(1 - (t - L[lo]) / SLOT_X, 0, 1);
  };
  // 실제 시각 t에서 화면이 밀린 시간(ms): 화면이 이미 닿은 마지막 히트스탑이 맡아요
  Replay.prototype.lagAt = function (t) {
    var hs = this.hitStops, lo = 0, hi = hs.length - 1, k = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (hs[m].r <= t) { k = m; lo = m + 1; } else hi = m - 1; }
    return k < 0 ? 0 : lagIn(hs[k], t);
  };
  Replay.prototype.displayT = function (t) {
    var hs = this.hitStops, lag = this.lagAt(t), hold = null;
    var lo = 0, hi = hs.length - 1, k = -1;
    while (lo <= hi) { var m = (lo + hi) >> 1; if (hs[m].r <= t) { k = m; lo = m + 1; } else hi = m - 1; }
    if (k >= 0 && hs[k].kind) { var u = t - hs[k].r; if (u < hs[k].hold + 140) hold = { u: u, hold: hs[k].hold, kind: hs[k].kind, t: hs[k].t }; }
    this.hsNow = { raw: t, disp: t - lag, hold: hold };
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
  Replay.prototype.slowAt = function (t) { var d = this.hitStops && this.hitStops.length ? t - this.lagAt(t) : t; return Math.min(this.slowBase(d), this.slamSlow(d)); }; // (12/13) 화면에 보이는 시각 기준: 히트스탑으로 밀린 동안 착지 전부터 느려지지 않게
  /* ---- (12/14 Song) 연출 시간표: 슬로우·컷신·히트스탑 시간을 미리 넣은 '벽시계' 시간표 ----
   *  경기 시각 e(엔진 ms) → 벽시계 w(경기 시작 뒤 실제 ms). 슬로우 구간은 1/배율만큼 늘어나고, 컷신·히트스탑은 그 자리에서 멈춘 시간을 그대로 더해요.
   *  서버도 같은 함수(presentationMs)로 경기 끝 시각을 정해요. 그래서 화면은 배속 없이 1배속으로 시간표만 따라가면 서버와 항상 같은 박자예요.
   *  히트스탑이 끝나면 따라잡기 없이 바로 다음 장면으로 이어져요(예전엔 멈춘 만큼 빨리 감아 서버 시각에 맞췄어요). */
  var TL_STEP = 10, TL_MINRATE = 0.02;
  Replay.prototype.rateAt = function (e) { return Math.min(this.slowBase(e), this.slamSlow(e)); }; // 연출 배율(1 = 보통). cosmic-fx.js가 코메트 EX 컷신 슬로우를 덧붙여요
  Replay.prototype.timeline = function () {
    if (this._tl) return this._tl;
    var D = this.durationMs, P = [], self = this;
    (this.cutscenes || []).forEach(function (c) { P.push({ e: c.t, d: c.len || CS_LEN, c: c }); });
    (this.hitStops || []).forEach(function (h) { if (h.hold > 0) P.push({ e: h.t, d: h.hold, h: h }); });
    (this.cinePauses || []).forEach(function (q) { if (q.len > 0) P.push({ e: q.t, d: q.len, cp: q, c: q.c || null }); }); // (12/15) 특수 컷신 정지(캐논 EX 바주카 등)
    P = P.filter(function (p) { return p.e >= 0 && p.e <= D; }).sort(function (a, b) { return a.e - b.e; });
    var E = [0], W = [0], K = [null], pi = 0, w = 0, e = 0;
    function rate(x) { var r = self.rateAt(x); return r > 1 ? 1 : r < TL_MINRATE ? TL_MINRATE : r; }
    function to(x) { if (x > e) { w += (x - e) / rate((e + x) / 2); e = x; E.push(e); W.push(w); K.push(null); } }
    while (e < D || pi < P.length) {
      var e1 = Math.min(D, e + TL_STEP);
      while (pi < P.length && P[pi].e <= e1) { to(P[pi].e); P[pi].w0 = w; w += P[pi].d; E.push(e); W.push(w); K.push(P[pi]); pi++; }
      if (e >= D) break;
      to(e1);
    }
    this._tl = { E: E, W: W, K: K, P: P, total: w };
    return this._tl;
  };
  Replay.prototype.presentationMs = function () { return Math.round(this.timeline().total); };
  // 벽시계 w(경기 시작 뒤 ms) → { e: 경기 시각, cs: 멈춘 컷신 {c, u} | null, hs: 멈춘 히트스탑 | null }. 히트스탑 연출(holdNow)이 읽는 hsNow도 맞춰 둬요.
  Replay.prototype.playAt = function (w) {
    var T = this.timeline(), E = T.E, W = T.W, K = T.K, n = W.length, out = { e: 0, cs: null, hs: null, cp: null };
    this.cpNow = null;
    if (w <= 0) { out.e = w; this.hsNow = null; return out; }
    if (w >= W[n - 1]) { out.e = E[n - 1]; this.hsNow = null; return out; }
    var lo = 0, hi = n - 1; while (hi - lo > 1) { var m = (lo + hi) >> 1; if (W[m] <= w) lo = m; else hi = m; }
    var hn = null;
    if (K[hi]) { // 멈춤 구간 안
      var p = K[hi], u = w - W[lo]; out.e = E[lo];
      if (p.c) out.cs = { c: p.c, u: u };
      else if (p.cp) { out.cp = { o: p.cp, u: u }; this.cpNow = out.cp; if (p.cp.c) out.cs = { c: p.cp.c, u: u }; } // 특수 컷신: 멈춘 동안 경과 u(ms)로 그려요
      else { out.hs = p.h; hn = { u: u, hold: p.h.hold, kind: p.h.kind, t: p.h.t }; }
    } else {
      out.e = E[lo] + (E[hi] - E[lo]) * (w - W[lo]) / Math.max(1e-6, W[hi] - W[lo]);
      for (var j = lo; j >= 0 && j > lo - 20; j--) { var q = K[j]; if (q && q.h) { var u2 = w - q.w0; if (u2 < q.h.hold + 140) hn = { u: u2, hold: q.h.hold, kind: q.h.kind, t: q.h.t }; break; } } // 멈춘 뒤 140ms는 임팩트 프레임이 사라지는 중
    }
    this.hsNow = { raw: out.e, disp: out.e, hold: hn };
    return out;
  };
  // 강스파이크 착지 슬로우 배율(1 = 보통)
  Replay.prototype.slamSlow = function (t) {
    var L = this.slams, S = SLAM_SLOW, v = 1;
    if (!L) return 1;
    for (var i = 0; i < L.length; i++) {
      var d = t - L[i].t; if (d < S.core0 - S.pre || d > S.core1 + S.post) continue;
      var k = d < S.core0 ? smooth((d - (S.core0 - S.pre)) / S.pre) : d <= S.core1 ? 1 : 1 - smooth((d - S.core1) / S.post);
      v = Math.min(v, 1 + (S.factor - 1) * k);
    }
    return v;
  };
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

  // ---- 따라가기 카메라(가로): 시각 t만으로 정해지는 순수 함수 → 탐색·되감기·배속·히트스탑·컷신 정지에도 같은 시각엔 같은 화면이에요 ----
  //  1) 랠리(서브 접촉 → 공이 떨어질 때): 공 x를 좁은 가우시안(앞뒤 대칭이라 늦지 않음)으로 부드럽게 따라가요.
  //  2) 득점: 공이 떨어진 자리로 옮겨가 CAM_LOCK_POST 뒤부터는 완전히 고정(서브 준비가 끝날 때까지).
  //  3) 토스 직전: 서버 쪽으로 빠르게 휙(CAM_WHIP ms, ease-in-out) → 접촉까지 멈춤 → 서브 공을 다시 따라가요.
  var CAM_DT = 25, CAM_SIG = 230, CAM_LOCK_PRE = 200, CAM_LOCK_POST = 300, CAM_WHIP = 340, CAM_SERVE_IN = 450, CAM_LEAD_X = 2.5, CAM_EDGE = 1.5;
  var CAM_PAD = 5.6; // 따라가기 화면이 엔드라인 밖으로 나갈 수 있는 거리(m). 전체 보기 여백(VIEW_PAD)보다 조금 넓어서, 도움닫기 서버가 가장자리에 잘리지 않아요
  var CAM_W = null;
  function camKernel() { // CAM_DT 간격 가우시안 가중치(합 1), ±3σ
    var n = Math.ceil(3 * CAM_SIG / CAM_DT), w = [], sum = 0, k, v;
    for (k = -n; k <= n; k++) { v = Math.exp(-0.5 * Math.pow(k * CAM_DT / CAM_SIG, 2)); w.push(v); sum += v; }
    for (k = 0; k < w.length; k++) w[k] /= sum;
    return { n: n, w: w };
  }
  function ease5(a) { a = clamp(a, 0, 1); return a * a * a * (a * (a * 6 - 15) + 10); } // 시작·끝의 속도·가속이 0
  Replay.prototype.camClampX = function (x) { // 화면 가장자리 밖의 쓸모없는 이동은 잘라 내요(부드러운 마무리는 camVx0Soft가 담당)
    var L = this.court.length, half = Math.min(L + 2 * VIEW_PAD, FOLLOW_SPAN) / 2, lo = -CAM_PAD + half - CAM_EDGE, hi = L + CAM_PAD - half + CAM_EDGE;
    return lo > hi ? L / 2 : clamp(x, lo, hi);
  };
  // 서브 한 건마다: 접촉 시각 t, 서버 쪽 화면 중심 H, 휙 구간 [ws, we], 그 랠리의 공이 떨어지는 시각 te와 그 자리 lx
  Replay.prototype.camSegs = function () {
    if (this._camSegs) return this._camSegs;
    var self = this, segs = [], balls = this.balls;
    this.touches.forEach(function (e) {
      if (e.action !== 'serve') return;
      var p = self.players[e.p], team = p ? p.team : 0, bi = lastIdx(balls, e.t), b = balls[bi] && balls[bi].t === e.t ? balls[bi] : null;
      var sx = p ? self.playerX(e.p, e.t - 1) : self.court.netX, C = SERVE_CFG[e.serveType];
      segs.push({ t: e.t, H: self.camClampX(sx + (team === 0 ? CAM_LEAD_X : -CAM_LEAD_X)), x0: self.camClampX(b ? b.x0 : sx),
        toss: C ? C.T + C.lift : 650, te: Infinity, lx: null, ws: 0, we: 0 });
    });
    segs.forEach(function (g, i) {
      var nx = segs[i + 1], limit = nx ? nx.t : Infinity, pt = null, k, b;
      for (k = 0; k < self.points.length; k++) if (self.points[k].t > g.t && self.points[k].t <= limit) { pt = self.points[k]; break; }
      if (pt || nx) {
        k = lastIdx(balls, pt ? pt.t : nx.t - 1); b = balls[k];
        if (b) { g.te = b.t + b.ms; g.lx = self.camClampX(b.x0 + b.vx * b.ms / 1000); }
      }
    });
    segs.forEach(function (g, i) { // 휙: 공을 띄우기 직전에 끝나요. 준비가 아주 짧아도 고정이 끝난 뒤 ~ 접촉 전에
      var prev = segs[i - 1], free = prev && prev.te < Infinity ? prev.te + CAM_LOCK_POST : -Infinity;
      var we = g.t - g.toss - 30, ws = Math.max(we - CAM_WHIP, free);
      we = Math.min(g.t - 50, Math.max(we, ws + CAM_WHIP));
      g.ws = Math.min(ws, we - 100); g.we = we;
    });
    return (this._camSegs = segs);
  };
  Replay.prototype.camBallX = function (k) { // 격자 k(CAM_DT 간격)의 공 x(캐시). 안 보이면 null
    var c = this._cbx || (this._cbx = {}), v = c[k];
    if (v === undefined) { var b = this.ballAt(k * CAM_DT); v = c[k] = b.vis && isFinite(b.x) ? this.camClampX(b.x) : null; }
    return v;
  };
  Replay.prototype.camRallyK = function (i, k) { // i번째 서브의 랠리를 따라가는 중심(격자 k, 캐시). 랠리 밖 시각은 시작·끝 자리로 채워 다른 랠리가 섞이지 않아요
    var g = this.camSegs()[i], c = g.cache || (g.cache = {}), v = c[k];
    if (v !== undefined) return v;
    if (!CAM_W) CAM_W = camKernel();
    var sum = 0, j, tau, x, last = g.x0;
    for (j = -CAM_W.n; j <= CAM_W.n; j++) {
      tau = (k + j) * CAM_DT;
      if (tau <= g.t) x = g.x0;
      else if (tau >= g.te) x = g.lx;
      else { x = this.camBallX(k + j); if (x === null) x = last; }
      last = x; sum += CAM_W.w[j + CAM_W.n] * x;
    }
    return (c[k] = sum);
  };
  Replay.prototype.camXAt = function (t) {
    var segs = this.camSegs(), i = lastIdx(segs, t), g = segs[i], nx = segs[i + 1];
    if (g && t < g.te + CAM_LOCK_POST) { // 랠리(+떨어진 자리에 자리 잡는 시간)
      var u = t / CAM_DT, k = Math.floor(u), v = lerp(this.camRallyK(i, k), this.camRallyK(i, k + 1), u - k);
      v = lerp(g.H, v, smooth((t - g.t) / CAM_SERVE_IN));
      if (g.te < Infinity) v = lerp(v, g.lx, smooth((t - (g.te - CAM_LOCK_PRE)) / (CAM_LOCK_PRE + CAM_LOCK_POST)));
      return v;
    }
    var hold = g ? g.lx : this.court.netX; // 첫 서브 전에는 코트 가운데
    if (hold == null) hold = this.court.netX;
    if (nx && t >= nx.ws) return lerp(hold, nx.H, ease5((t - nx.ws) / (nx.we - nx.ws)));
    return hold;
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
    if (d >= -C.T - C.lift) {
      // 손을 올려 공을 띄우는 구간: 끝에서 토스 초속과 같은 속도로 이어지는 에르미트 곡선(예전 smoothstep은 속도 0 → 토스 초속으로 '툭' 튀었어요)
      var u = (d + C.T + C.lift) / C.lift, u2 = u * u, u3 = u2 * u, Ls = C.lift / 1000;
      var h00 = 2 * u3 - 3 * u2 + 1, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
      var mx = (b.x0 - xr) / (C.T / 1000) * Ls, my = o.v * Ls;
      return { x: hx * h00 + xr * h01 + mx * h11, y: hy * h00 + C.yr * h01 + my * h11, vis: true, kind: 'toss' };
    }
    return { x: hx, y: hy, vis: true, kind: 'toss' };
  };

  // 공 회전(순수 시각 효과): 날아간 시간에 비례해 돌아요. 진행 방향 앞으로 구르는 회전(탑스핀), 스파이크가 가장 빠르고 일반 패스는 느리게.
  function spinAng(s, tau) { var sp0 = Math.hypot(s.vx, s.vy), k = s.kind === 'spike' ? 0.9 : s.kind === 'serve' ? 0.5 : 0.35; return (s.vx >= 0 ? 1 : -1) * k * sp0 * Math.min(tau, s.ms / 1000); }
  // ---- 공 움직임 보정(시각 전용: 접촉 시각·착지 지점·판정은 그대로, 모두 시각 t만의 순수 함수) ----
  //  1) 접촉 이음: 직전 포물선에서 새 포물선으로 넘어갈 때 속도가 '툭' 바뀌지 않게 짧은 smoothstep으로 섞어요(JOIN_MS).
  //  2) 접촉 직전 위치가 어긋나 있던 경우(패스→프리볼·세터 페인트 등 1m 넘는 순간이동)는 접촉 전 JOIN_LIFT_MS 동안 공이 손으로 올라가며 맞춰요.
  //  3) 바닥에 떨어지면 사라지지 않고 작게 튕기며 굴러가요(최대 2번). 네트에 걸린 공은 네트를 타고 아래로 미끄러져 살짝 튕겨요.
  var DUMP_LIFT_MS = 300, JOIN_LIFT_MS = 300, JOIN_LIFT_MIN = 0.25, JOIN_MS = 85, JOIN_FAST_MS = 55, BALL_R = 0.24;
  function arcOf(s, t) { var q = (t - s.t) / 1000; return { x: s.x0 + s.vx * q, y: s.y0 + s.vy * q - 0.5 * G * q * q }; }
  // 바닥에서 튕기는 높이: h 높이에서 아래로 vd(m/s)로 출발, 반발계수 e, 첫 튕김 상한 cap(m/s)
  function bounceY(h, vd, q, e, cap) {
    var tf = (-vd + Math.sqrt(vd * vd + 2 * G * h)) / G;
    if (q < tf) return Math.max(0, h - vd * q - 0.5 * G * q * q);
    q -= tf; var v = Math.min(cap, e * (vd + G * tf));
    for (var n = 0; n < 3 && v > 0.9; n++) { var th = 2 * v / G; if (q < th) return v * q - 0.5 * G * q * q; q -= th; v *= e; }
    return 0;
  }
  // (12/13) 역습 디그 궤적에 더하는 높이: 앞 70%는 하늘로 쭉 솟고(감속), 나머지는 점점 빨라지며 내리꽂혀요. 끝에서 0이라 다음 접촉과 이어져요.
  var RIP_TOP = 6.5, RIP_P = 0.7;
  function ripArc(f, dur, H) {
    f = clamp(f, 0, 1);
    if (f < RIP_P) { var a = 1 - f / RIP_P; return { y: H * (1 - a * a), vy: H * 2 * a / RIP_P / dur, fall: false }; }
    var g = (f - RIP_P) / (1 - RIP_P);
    return { y: H * (1 - g * g * g), vy: -H * 3 * g * g / (1 - RIP_P) / dur, fall: true };
  }
  // 이 구간(s)이 다음 구간에 접촉으로 이어지면 위치 어긋남(m) 벡터, 아니면 null
  Replay.prototype.joinNext = function (i) {
    var s = this.balls[i], n = this.balls[i + 1];
    if (!n || !s || s.end !== 'contact' || n.kind === 'serve' || Math.abs(n.t - (s.t + s.ms)) > 5) return null;
    var a = arcOf(s, n.t);
    return { x: n.x0 - a.x, y: n.y0 - a.y, t: n.t, next: n };
  };
  Replay.prototype.ballAt = function (t) {
    if (this.ballHide != null && t >= this.ballHide) return { vis: false }; // (v27) 빅뱅: 마지막 공은 cosmic-fx.js가 띄워 올려요
    var balls = this.balls, i = lastIdx(balls, t), next = balls[i + 1], r, self = this;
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
    var wo = this.wispByT && this.wispByT[s.t];
    if (wo && tau <= endTau) { var wp = wispPos(wo, tau, endTau); return { x: wp.x, y: wp.y, vis: true, kind: 'wisp', speed: 2, ang: 0, wisp: wo }; }
    if (wo) { var wl = t - (s.t + s.ms); return wl < 500 ? { x: wo.landX, y: 0, vis: true, kind: 'wisp', speed: 0, ang: 0, wisp: wo, landed: wl } : { vis: false }; }
    if (tau <= endTau) {
      r = { x: s.x0 + s.vx * tau, y: Math.max(0, s.y0 + s.vy * tau - 0.5 * G * tau * tau), vis: true, kind: s.kind, speed: Math.hypot(s.vx, s.vy - G * tau), ang: spinAng(s, tau) };
      if (s.rip && endTau > 0) { var rk = ripArc(tau / endTau, endTau, s.ripH || 3); r.y += rk.y; r.speed = Math.hypot(s.vx, s.vy - G * tau + rk.vy); r.rip = rk.fall ? 'fall' : 'rise'; }
    } else {
      var over = t - (s.t + s.ms), ow = over / 1000, ex = s.x0 + s.vx * endTau, ey = Math.max(0, s.y0 + s.vy * endTau - 0.5 * G * endTau * endTau), vye = s.vy - G * endTau, sg = s.vx >= 0 ? 1 : -1, dx;
      // 다음 서브 준비(공을 쥐는 순간)가 시작되면 떨어진 공은 먼저 사라져요(예전엔 네트에 걸린 공이 서버 손으로 순간이동)
      var tailMs = function (ms) { return next && next.kind === 'serve' ? Math.min(ms, next.t + (self.serveTypeAt(next.t) ? HOLD_FROM : -650) - (s.t + s.ms) - 30) : ms; };
      if (s.end === 'ground' || (s.end === 'out' && ey < 0.05)) { // 라인 밖 바닥에 떨어진 공도 그 자리에서 튕겨요(그대로 날아가 버리지 않게)
        if (over >= tailMs(900)) return { vis: false };
        // 바닥: 작게 튕기고(반발 0.32, 첫 튕김 ≤ 3.4m/s) 구르며 멈춰요. 구르는 거리는 최대 약 0.9m.
        var rv = clamp(s.vx * 0.12, -2, 2); dx = rv * 0.32 * (1 - Math.exp(-ow / 0.32));
        r = { x: ex + dx, y: bounceY(0, Math.abs(vye), ow, 0.32, 3.4), vis: true, kind: s.kind, ang: spinAng(s, endTau) + dx / BALL_R };
      } else if (s.end === 'net') {
        if (over >= tailMs(1400)) return { vis: false };
        // 네트: 공이 그물에 눌렸다가 자기 쪽으로 살짝 밀려나며 떨어지고, 바닥에서 한 번 튕겨요.
        dx = -sg * 0.3 * (1 - Math.exp(-ow / 0.18));
        r = { x: ex + dx, y: bounceY(ey, 0, ow, 0.3, 2.2), vis: true, kind: s.kind, ang: spinAng(s, endTau) + dx / BALL_R };
      } else {
        if (over >= tailMs(600)) return { vis: false };
        // 접촉으로 끝났는데 이어지는 구간이 없으면 허공에 멈추지 않고 그 속도로 계속 날아가요.
        r = { x: ex + s.vx * ow, y: Math.max(0, ey + vye * ow - 0.5 * G * ow * ow), vis: true, kind: s.kind, ang: spinAng(s, endTau) };
      }
    }
    // (2) 접촉 직전 위치 어긋남은 공이 손으로 올라가며 맞춰요(세터 페인트 포함)
    var jn = next && s.end === 'contact' ? this.joinNext(i) : null;
    if (jn && t < jn.t && t >= jn.t - JOIN_LIFT_MS && Math.hypot(jn.x, jn.y) > JOIN_LIFT_MIN) {
      var lu = smooth((t - (jn.t - JOIN_LIFT_MS)) / JOIN_LIFT_MS);
      r.x += jn.x * lu; r.y = Math.max(0, r.y + jn.y * lu);
      if (jn.next.kind === 'dump') r.speed = 3;
    }
    // (1) 접촉 직후: 직전 궤적에서 새 궤적으로 smoothstep으로 이어요(위치는 접촉 순간 그대로, 속도만 서서히 바뀜)
    var ms = tau * 1000, W = s.kind === 'spike' || s.kind === 'serve' ? JOIN_FAST_MS : JOIN_MS;
    if (ms >= 0 && ms < W) {
      var pv = null, k = 1 - smooth(ms / W);
      if (s.kind === 'serve') {
        var sc2 = this.serveTypeAt(s.t) ? this.serveCtx(this.serveTouchAt(s.t)) : null;
        if (sc2 && !sc2.none) { var p0 = this.serveBall(sc2, s.t), pt = this.serveBall(sc2, t); pv = { x: pt.x + (s.x0 - p0.x), y: pt.y + (s.y0 - p0.y) }; }
      } else if (i > 0 && balls[i - 1].end === 'contact' && Math.abs(s.t - (balls[i - 1].t + balls[i - 1].ms)) <= 5) {
        var pj = this.joinNext(i - 1), pa = arcOf(balls[i - 1], t);
        pv = { x: pa.x + pj.x, y: pa.y + pj.y };
      }
      if (pv) { r.x += (pv.x - r.x) * k; r.y = Math.max(0, r.y + (pv.y - r.y) * k); }
    }
    return r;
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
    // 타격감: 방금(0.3초 안) 일어난 접촉들(최근 것부터). 선수에겐 자기 가장 최근 접촉을 붙여 몸 반동에 써요.
    st.hits = [];
    for (var hi2 = lastIdx(this.contacts, t); hi2 >= 0 && t - this.contacts[hi2].t < 300; hi2--) {
      var hc = this.contacts[hi2], hp2 = hc.p && st.players[hc.p];
      st.hits.push({ c: hc, age: t - hc.t });
      if (hp2 && !hp2.blow) hp2.blow = { c: hc, age: t - hc.t };
    }
    // 서브 구속 표시(서브 순간부터 SPEED_SHOW_MS 동안). 엔진에 kmh가 없으면 공 출발 속도로 계산
    st.serveFx = null;
    var svI = lastIdx(this.touches, t);
    for (var q3 = svI; q3 >= 0 && q3 > svI - 8; q3--) {
      var sv = this.touches[q3];
      if (sv.action !== 'serve') continue;
      if (t - sv.t < SPEED_SHOW_MS) {
        var sb = this.balls[lastIdx(this.balls, sv.t)], skm = sv.kmh != null ? sv.kmh : sb && sb.t === sv.t ? Math.round(Math.hypot(sb.vx, sb.vy) * 3.6) : null;
        if (skm != null) st.serveFx = { kmh: skm, type: sv.serveType || '', age: t - sv.t, p: sv.p, strong: sv.strong, power: clamp((skm - 35) / 85, 0, 1) };
      }
      break;
    }
    // 새 서브가 나오면 지난 랠리의 스파이크 구속은 지워서 서브 구속이 보이게 해요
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
    for (var si2 = sTop; si2 >= 0 && si2 > sTop - 10; si2--) {
      var tc = this.touches[si2];
      if (tc.action === 'spike' && tc.kmh != null) {
        if (tc.skill === 'dokkaebi' && tc.variant === 'wisp') break; // (v25) 도깨비불은 아무도 못 알아채요: 구속·타격 이펙트 없음
        if (t - tc.t < SPEED_SHOW_MS) st.spike = { kmh: tc.kmh, age: t - tc.t, p: tc.p, vx: tc.vx, vy: tc.vy, strong: tc.strong, quick: !!tc.quick, power: clamp((tc.kmh - 35) / 85, 0, 1) };
        break;
      }
    }
    if (st.spike && st.serveFx && st.spike.age > st.serveFx.age) st.spike = null; // 새 서브가 나오면 지난 랠리의 스파이크 구속은 지워요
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
  // (12/16) 덧붙인 연출(우주·캐논)에서 그리기 오류가 나도 선수·공·경기 화면은 계속 그려지게: 오류가 난 연출만 건너뛰고,
  //   그 안에서 save()만 하고 restore()하지 못한 상태(잘라내기·투명도·변환)를 연출 시작 전으로 되돌려요.
  Renderer.prototype.safeFx = function (fn) {
    var c = this.ctx;
    if (!c._sd) { var s0 = c.save, r0 = c.restore; c._sd = { n: 0 }; c.save = function () { c._sd.n++; s0.call(c); }; c.restore = function () { if (c._sd.n > 0) c._sd.n--; r0.call(c); }; }
    var d = c._sd.n;
    try { fn(); } catch (e) {
      while (c._sd.n > d) c.restore();
      c.globalAlpha = 1; c.globalCompositeOperation = 'source-over';
      if (!this._fxErr) { this._fxErr = true; if (typeof console !== 'undefined') console.error('court fx', e); }
    }
  };
  // 휴대폰(좁은 화면): 안내 표시(구속·배너)는 화면 가운데를 가리지 않게 위쪽 가운데에
  Renderer.prototype.compact = function () { return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-width: 640px)').matches; };
  // 구속 표시용: 좁은 세로 화면 + 가로로 눕힌 휴대폰(낮은 화면·터치 기기)
  Renderer.prototype.speedCompact = function () { return this.compact() || (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(max-height: 500px) and (pointer: coarse)').matches); };
  // (v25) 휴대폰 구속 표시: PC와 같은 결(숫자 올라가기·펀치인·구속 등급 색·빛)을 작은 화면에 맞춰 위쪽 띠에 그려요.
  //   위쪽 가운데 얇은 띠(공·선수가 거의 지나지 않는 높이)에 캔버스 폭에 비례하는 크기로, 약 1.2초 보였다가 사라져요.
  //   num: 구속(km/h), col: {core,mid,edge}, power 0~1, tag: 위 작은 글자(예: SMASH, QUICK, 서브 종류), age: 표시 시작 후 ms
  Renderer.prototype.mobileSpeed = function (num, col, power, tag, age, fade, dir) {
    var c = this.ctx, w = this.w, h = this.h, fs = clamp(w * 0.062, 18, 28) * (1 + 0.2 * power), cy = clamp(h * 0.085, 30, 52) + fs * 0.35, cx = w / 2 - (dir || 0) * w * 0.2; // dir: 스파이크가 날아가는 쪽의 반대편(타자 뒤쪽 위)에 둬서 공 궤적을 비켜요
    var cnt = Math.round(num * easeOut(age / 240)), pop = age < 170 ? 1 + 0.45 * (1 - easeOut(age / 170)) : 1, hot = power > 0.25;
    var a = fade * clamp(age / 40, 0, 1); // (PC와 같은 시간 동안 보여요)
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // 빛무리 + 좌우 속도선(구속에 비례해 길어져요)
    c.globalCompositeOperation = 'lighter';
    glow(c, cx, cy, fs * (2.3 + 0.8 * power), col.mid, a * (hot ? 0.5 : 0.22)); glow(c, cx, cy, fs * 0.9, '#FFFFFF', a * 0.25);
    if (hot) {
      var L = fs * (1.6 + 2.2 * power) * easeOut(age / 220), off = fs * 1.9;
      taper(c, cx - off, cy, cx - off - L, cy, 2.4, 0.5, col.mid, 0.8 * a); taper(c, cx + off, cy, cx + off + L, cy, 2.4, 0.5, col.mid, 0.8 * a);
      taper(c, cx - off, cy - fs * 0.28, cx - off - L * 0.6, cy - fs * 0.28, 1.4, 0.4, '#FFFFFF', 0.7 * a); taper(c, cx + off, cy + fs * 0.28, cx + off + L * 0.6, cy + fs * 0.28, 1.4, 0.4, '#FFFFFF', 0.7 * a);
    }
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = a; c.translate(cx, cy); c.scale(pop, pop);
    c.textBaseline = 'alphabetic'; c.textAlign = 'left';
    var unit = ' km/h', nstr = String(cnt);
    font(c, fs, 700); var nw = c.measureText(String(num)).width; font(c, fs * 0.4, 600); var uw = c.measureText(unit).width;
    var x0 = -(nw + uw) / 2;
    c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = 5; c.shadowOffsetY = 1; // 테두리 없이 옅은 그림자만
    font(c, fs, 700); c.fillStyle = hot ? col.core : '#E9EEF7'; c.fillText(nstr, x0 + nw - c.measureText(nstr).width, fs * 0.36);
    font(c, fs * 0.4, 600); c.fillStyle = hot ? col.mid : '#9AA7BF'; c.fillText(unit, x0 + nw, fs * 0.36);
    c.shadowColor = 'transparent';
    if (tag) { c.globalAlpha = a * 0.95; tagText(c, 0, -fs * 0.78, tag, { fs: clamp(fs * 0.34, 8, 11), color: col.mid, weight: 700 }); }
    c.restore();
  };
  // ---- 아레나 공통 그리기 도구: 스코어바와 같은 반투명 남색 알약 + Space Grotesk 대문자 ----
  var FONT = '"CL Num", "Space Grotesk", "Noto Sans KR", system-ui, sans-serif'; // 숫자만 CL Num(unicode-range), 영문 배너 글자는 Space Grotesk
  // 숫자 서체(CL Num)가 준비되기 전에 구워 둔 글자 스프라이트는 캐시하지 않고, 준비되면 비워요.
  var FONT_OK = typeof document === 'undefined' || !document.fonts || !document.fonts.load;
  if (!FONT_OK) {
    var fontDone = function () { FONT_OK = true; TITLE_SPR = {}; };
    Promise.all(['600', '700', '900'].map(function (w) { return document.fonts.load(w + ' 20px "CL Num"', '0123456789'); }).concat(document.fonts.load('700 20px "Space Grotesk"', 'KILL BLOCK'))).then(fontDone, fontDone);
  }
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
    if (this.replay.ocean && this.replay.ocean.arena && root.CourtOcean) { root.CourtOcean.arena(this); return; }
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

  // 득점 섬광(득점 팀 쪽 화면 가장자리)과 세트 종료 글자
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
    var t = this.th[fx.team];
    this.banner({ age: fx.age, dur: SET_FX_MS, team: fx.team, title: fx.final ? t.label + ' WIN' : t.label, info: fx.final ? '' : 'SET ' + fx.set, col: this.kbCol(fx.team), size: 1.2 });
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
  // 가장자리 부드러운 제한: 벽에 부딪혀 '탁' 멈추지 않고 끝 1.2m 안에서 속도가 서서히 줄어요(C1 연속, 한계값에는 점근)
  Renderer.prototype.camVx0Soft = function (cx) {
    var pad = this.span < this.fullSpan ? CAM_PAD : VIEW_PAD, lo = -pad, hi = this.L + pad - this.span, m = 1.2, v = cx - this.span / 2;
    if (hi - lo < 2 * m) return clamp(v, lo, hi);
    if (v < lo + m) v = lo + m * Math.exp((v - lo - m) / m);
    else if (v > hi - m) v = hi - m * Math.exp((hi - m - v) / m);
    return v;
  };
  // 보기 방식 바꾸기('auto'·'zoom'·'full'). 바뀐 뒤 실제로 확대 중인지 돌려줘요.
  Renderer.prototype.setView = function (v) { this.view = v; this.size(); return this.follow; };
  // 따라가기 카메라: 랠리는 공을 따라가고, 득점하면 떨어진 자리에 고정, 토스 직전에 서버 쪽으로 휙(Replay.camXAt).
  Renderer.prototype.followCam = function (st) {
    if (!this.follow) return;
    // 시각 st.t만으로 정해지는 순수 함수(Replay.camXAt): 상태·벽시계 시간에 의존하지 않아 탐색·되감기·정지(히트스탑·컷신)에도 안 튀어요.
    this.camX = this.replay.camXAt(st.t);
    this.vx0 = this.camVx0Soft(this.camX);
  };
  Renderer.prototype.X = function (x) { return (x - this.vx0) * this.s; };
  Renderer.prototype.Y = function (y) { return this.ground - y * this.s; };

  Renderer.prototype.draw = function (st, rt) {
    if (this.canvas.clientWidth && Math.abs(this.canvas.clientWidth - this.w) > 1) this.size();
    else if (typeof window !== 'undefined' && (window.innerHeight > window.innerWidth) !== this.sizedPortrait) this.size(); // 화면 회전
    this._oceanTime = st.t; // 심해 배경도 경기 시각을 기준으로 그려 탐색·되감기에서 같게 유지해요.
    this.followCam(st);
    if ((this.frames++ % 90) === 0) this.col = colors();
    var c = this.ctx, C = this.col, s = this.s, self = this, court = this.replay.court;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    this.drawArena();
    // 강한 스파이크·착지 순간 화면 흔들림(빠를수록 강하게, 짧게)
    // (스매시 연출 간소화: 흔들림은 약하고 짧게. 임팩트 순간의 정지감은 히트스탑이 맡아요)
    var shake = 0;
    // (타격·블록·바닥 착지는 아래 방향 킥(hitKick)이 맡아요. 흔들림과 킥은 더하지 않고 큰 쪽만 써요.)
    if (st.impact && st.impact.mega && st.impact.age < MEGA_SHAKE_MS) shake = Math.max(shake, 0.7 * (1 - st.impact.age / MEGA_SHAKE_MS));
    // 슬라이딩 착지 순간 살짝 흔들림
    Object.keys(st.players).forEach(function (id) { var sl = st.players[id].slide; if (sl && sl.age >= 0 && sl.age < 200) shake = Math.max(shake, 0.4 * (1 - sl.age / 200)); });
    if (st.dig && st.dig.age >= 0 && st.dig.age < 300) shake = Math.max(shake, 0.6 * (1 - st.dig.age / 300));
    if (st.sk && st.sk.sky) { // 스카이 스파이크: 타격과 착지에서 더 크게
      var skS = st.sk.sky, skLd = st.t - skS.a.landT;
      if (skS.d >= 0 && skS.d < 340) shake = Math.max(shake, 2.2 * (1 - skS.d / 340));
      if (skS.a.ground && skLd >= 0 && skLd < 460) shake = Math.max(shake, 2.8 * (1 - skLd / 460));  // (스카이 스파이크는 S급 액티브라 그대로)
    }
    var dkSh = this.dkShake(st); if (dkSh > shake) shake = dkSh; // (v25) 도깨비 방망이 타격·착지
    var sx = 0, sy = 0, amp = s * 0.16 * shake;
    if (shake > 0) {
      var ph = st.t / (st.impact && st.impact.mega ? 6 : 16);
      sx = Math.sin(ph * 2.3) * amp; sy = Math.cos(ph * 3.1) * amp * 0.6;
    }
    // (12/13) 히트스탑으로 화면이 멈춘 동안: 실제 시간으로 떨리는 화면(멈춘 그림이 죽어 보이지 않게) — 처음 세게, 금방 잦아들어요
    var hsH = this.holdNow(st);
    if (hsH) {
      var hk = Math.max(0, 1 - hsH.u / (hsH.hold + 60)), hA = s * (hsH.kind === 'smash' ? 0.32 : hsH.kind === 'block' ? 0.28 : 0.22) * hk * hk, hph = hsH.u / 11;
      if (hA > amp) { amp = hA; sx = Math.sin(hph * 2.7) * hA; sy = Math.cos(hph * 3.3) * hA * 0.7; }
    }
    if (st.sk && st.sk.booms) { // (v25) 지면 폭발 짧은 흔들림(최대 4px, 150ms). 다른 흔들림보다 클 때만
      for (var bki = 0; bki < st.sk.booms.length; bki++) { var bkm = st.sk.booms[bki], bkp = BOOM_SHAKE[bkm.b.key]; if (bkp && bkm.age >= 0 && bkm.age < 150) { var bkv = bkp * (1 - bkm.age / 150); if (bkv > amp) { amp = bkv; sx = Math.sin(st.t / 9 * 2.3) * bkv; sy = Math.cos(st.t / 9 * 3.1) * bkv * 0.6; } } }
    }
    var kick = hitKick(st.hits);
    if (kick && kick.amp >= amp) { sx = kick.x; sy = kick.y; }
    if (root.CourtCannon) { var cnS = root.CourtCannon.shake(this, st); if (cnS) { sx += cnS.x; sy += cnS.y; } } // (12/15) 캐논 EX 바주카 발사·폭발 진동
    if (root.CourtOcean) { var ocS = root.CourtOcean.shake(this, st); if (ocS) { sx += ocS.x; sy += ocS.y; } } // (v28.1) 향유고래 착수 충격
    // 카메라: 110km/h 이상 스파이크가 상대 코트 바닥에 꽂히는 순간 공 쪽으로 확대합니다.
    var cam = this.replay.cameraAt(st.t), z = cam.z, tx = 0, ty = 0;
    if (z > 1.001) {
      // 따라가기 보기에서는 화면 가운데를 축으로 확대해요(득점 자리에 고정한 화면이 네트 쪽으로 밀리지 않게)
      tx = clamp(this.w / 2 - z * (this.follow && !cam.pin ? this.w / 2 : this.X(cam.x)), this.w - z * this.w, 0);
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
    c.fillStyle = '#4A5772'; c.font = '700 ' + Math.max(9, s * 0.34) + 'px ' + FONT; c.textAlign = 'center';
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
    this.drawDokkaebiWorld(st, 'back'); // (v25) 거대한 도깨비·도깨비불의 밤
    if (root.CourtCosmic) this.safeFx(function () { root.CourtCosmic.world(self, st, 'back'); }); // (v27) 우주 코트(오로라·별·성운)·우주 기믹
    if (root.CourtOcean) this.safeFx(function () { root.CourtOcean.world(self, st, 'back'); }); // (v28) 모래 바닥·쓰나미
    this.drawDokPassives(st); // (12/13) 도깨비 패시브 표식
    // 선수
    Object.keys(st.players).forEach(function (id) {
      var p = st.players[id], a = p.act;
      if (st.sk && st.sk.sky && st.sk.sky.a.p === id && st.sk.sky.d > -430 && st.sk.sky.d < 380) self.drawSkyGhosts(p, st, st.sk.sky.d, GH_SKY);
      else if (st.sk && st.sk.zt && st.sk.zt.z.p === id && st.t > st.sk.zt.z.hitT - 160 && st.t < st.sk.zt.z.hitT + 380) self.drawSkyGhosts(p, st, st.t - st.sk.zt.z.hitT, GH_ZT);
      if (FX_V3 && a && a.action === 'serve' && a.serveType === 'spike' && a.d > -420 && a.d < 200) self.drawServeGhosts(p, st);
      self.drawPlayer(p, st);
    });
    st.downs.forEach(function (d) { var p = st.players[d.p]; if (p) self.drawDown(p, d, st); });

    // 관통 방어막: 생성 → 공 충돌 → 균열 → 파괴 (순수 시각 효과, 판정과 무관)
    st.effects.forEach(function (ef) { var p = st.players[ef.p]; if (p) self.drawShield(p, ef); });

    // 속공 연출(시안 번개: 세터→공격수 연결, 공중 대기, QUICK 표시)
    if (st.quick) this.drawQuick(st);
    // 스파이크 직전 기 모으기(공격수 손 주변으로 빛 입자가 모임)
    if (st.spike && st.spike.age < 0) this.drawCharge(st);
    // 스파이크 공: 불꽃 꼬리(혜성)
    var b = st.ball;
    if (b.vis && b.kind === 'spike') this.drawSpikeTrail(st);
    // 착지 충격파 / 수비 접촉 스파크
    var ownBoom = st.sk && st.sk.booms && this.boomOwns(st);
    var im = st.impact;
    if (im && im.ground && !im.mega && !ownBoom) { // 착지 효과는 한 가지만: 코트 안 = 폭발, 밖 = 작은 충격
      if (im.x >= 0 && im.x <= court.length) { if (im.age < BOOM_MS) this.drawKillBoom(im); }
      else if (im.age < IMPACT_MS) this.drawImpact(im);
    }
    if (st.sk) this.drawSkillWorld(st); // 제로 템포 번개·스카이 스파이크 잔상/충격파·절대 방어 방벽·헌터 조준

    this.drawContacts(st);

    // 공(꼬리 포함)
    if (b.vis && b.kind === 'set' && !st.quick) this.drawOpenToss(st);
    var serveFly = b.vis && b.kind === 'serve' && st.serveFx && st.serveFx.type;
    if (serveFly) this.drawServeTrail(st);
    if (FX_V3 && st.phase !== 'pre') this.drawSpikeServeCharge(st);
    if (b.vis && b.rip) { // (12/13) 역습 디그: 솟구칠 땐 연두빛 상승 꼬리, 내리꽂힐 땐 길고 굵은 혜성 꼬리 + 빛
      var fall = b.rip === 'fall', nT = fall ? 9 : 6, P = SK_PAL.riposte_dig;
      for (var ri = nT; ri >= 1; ri--) {
        var rb = this.replay.ballAt(st.t - ri * (fall ? 22 : 40));
        if (!rb.vis) continue;
        var rf = 1 - ri / (nT + 1);
        c.globalAlpha = (fall ? 0.65 : 0.4) * rf; c.fillStyle = ri % 2 ? P.main : P.acc;
        c.beginPath(); c.arc(this.X(rb.x), this.Y(rb.y) - s * 0.2, s * (fall ? 0.26 : 0.18) * (0.45 + 0.55 * rf), 0, 6.3); c.fill();
      }
      c.globalAlpha = 1;
      if (fall) { var gx = this.X(b.x), gy = this.Y(b.y) - s * 0.2, gr = c.createRadialGradient(gx, gy, 0, gx, gy, s * 0.9); gr.addColorStop(0, colorA(P.hi, 0.7)); gr.addColorStop(0.4, colorA(P.main, 0.35)); gr.addColorStop(1, colorA(P.main, 0)); c.fillStyle = gr; c.beginPath(); c.arc(gx, gy, s * 0.9, 0, 6.3); c.fill(); }
    }
    if (b.vis && b.kind !== 'wisp') {
      if (b.speed > 12 && b.kind !== 'spike' && !serveFly && !b.rip) {
        for (var i = 1; i <= 5; i++) {
          var pb = this.replay.ballAt(st.t - i * 35);
          if (pb.vis) { c.globalAlpha = 0.4 - i * 0.06; c.fillStyle = C.fg; c.beginPath(); c.arc(this.X(pb.x), this.Y(pb.y) - s * 0.2, s * 0.17, 0, 6.3); c.fill(); }
        }
        c.globalAlpha = 1;
      }
      var bx = this.X(b.x), by = this.Y(b.y) - s * 0.2;
      if (serveFly && st.serveFx.type === 'float') { var wq = this.floatWobble(st.t, st.serveFx.age); bx += wq.x; by += wq.y; } // 플로터: 공이 흔들리며 날아감(화면 연출)
      var sq = this.ballShape(st);
      if (sq.floor) by += s * 0.24 * (1 - sq.k); // 바닥에 닿은 면은 그대로
      c.save(); c.translate(bx, by); c.rotate(sq.a); c.scale(sq.k, 1 / sq.k); c.rotate(-sq.a);
      c.shadowColor = 'rgba(255,246,224,0.9)'; c.shadowBlur = 12;
      c.fillStyle = '#FFF6E0'; c.beginPath(); c.arc(0, 0, s * 0.24, 0, 6.3); c.fill(); c.restore();
      // v17 공 회전(시각 효과): 패널 이음선이 비행 시간에 비례해 돌아요. 플로터는 거의 안 돌고 좌우로 살짝 흔들려요.
      var bang = b.ang || 0;
      if (serveFly && st.serveFx.type === 'float') bang = 0.5 * Math.sin(st.serveFx.age / 70) + 0.15;
      else if (b.kind === 'toss') bang = 0;
      var br = s * 0.24, cs0 = Math.cos(bang), sn0 = Math.sin(bang);
      c.save(); c.translate(bx, by); c.rotate(sq.a); c.scale(sq.k, 1 / sq.k); c.rotate(-sq.a); c.rotate(bang); c.strokeStyle = 'rgba(11,18,32,0.5)'; c.lineWidth = Math.max(1, s * 0.04); c.lineCap = 'round';
      c.beginPath(); c.moveTo(-br, 0); c.lineTo(br, 0);
      c.moveTo(-br * 0.62, -br * 0.78); c.quadraticCurveTo(0, -br * 0.28, br * 0.62, -br * 0.78);
      c.moveTo(-br * 0.62, br * 0.78); c.quadraticCurveTo(0, br * 0.28, br * 0.62, br * 0.78);
      c.stroke();
      c.fillStyle = 'rgba(255,170,60,0.55)'; c.beginPath(); c.arc(br * 0.55, -br * 0.1, br * 0.17, 0, 6.3); c.fill(); // 한 점만 색을 줘서 도는 게 눈에 띄게
      c.restore();
    }

    this.drawDokkaebiWorld(st, 'front'); // (v25) 도깨비불 공·방망이 강타·착지
    this.drawPowerRecv(st); // (12/14) 강한 스파이크를 받는 리시버
    if (root.CourtCosmic) this.safeFx(function () { root.CourtCosmic.world(self, st, 'front'); }); // (v27) 별빛 스파이크·은빛 혜성·빅뱅
    if (root.CourtOcean) this.safeFx(function () { root.CourtOcean.world(self, st, 'front'); }); // (v28) 물고기·향유고래·물 소용돌이
    if (root.CourtCannon) this.safeFx(function () { root.CourtCannon.world(self, st); }); // (12/15) 캐논 EX 바주카
    this.drawDokMoves(st); // (12/13) 도깨비 선수 전용 스파이크(오픈·퀵)·서브 연출
    // 스파이크 타격 이펙트(섬광·충격파·속도선)와 상단 중앙 구속 표시
    if (st.spike && st.spike.age >= 0) this.drawSpike(st);
    else if (st.serveFx) this.drawServeSpeed(st);

    // 리시브 정확도 배지

    st.grades.forEach(function (g) { var p = st.players[g.p]; if (p && !(st.dig && st.dig.p === g.p)) self.drawGrade(p, g); });

    // 관통 표시: 선수 뒤쪽에 단계 색 작은 글자(상자 없음)
    st.effects.forEach(function (ef) {
      var p = st.players[ef.p]; if (!p || ef.age < 0) return;
      var stg = Math.max(1, Math.min(4, ef.stage)), col = SHIELD_COL[stg].main;
      var back = p.team === 0 ? -1 : 1; // 선수 뒤쪽(방어막 반대편)에 띄워 리시브 표시와 겹치지 않게
      var x = self.X(p.x + back * 1.5), y = self.Y(1.9 + Math.min(ef.age, 900) / 1800);
      self.momentTag(x, y, stg >= 4 ? 'PIERCE MAX' : 'PIERCE ' + stg, col, ef.age);
    });

    // 세터 페인트(판정과 무관한 연출). 기세·역전·전술은 위쪽 스코어보드 아래 한 줄로 옮겼어요(app.js).
    st.dumps.forEach(function (d) { var p = st.players[d.p]; if (p) self.drawDump(p, d, st); });

    // 초강력 스파이크 착지 이펙트(공·선수 위에 그림)
    if (st.impact && st.impact.mega && !ownBoom) this.drawMegaImpact2(st.impact);

    this.drawSmashWarp(st); // (12/13) 180km/h 이상 타격 순간의 공간 왜곡
    this.drawHoldFrame(st); // (12/13) 히트스탑 임팩트 프레임
    // (12/13) 강스파이크 착지 슬로우: 가장자리를 어둡게 + 착지점에 하얀 섬광이 길게 남아요
    var slm = this.replay.slamSlow ? this.replay.slamSlow(st.t) : 1;
    if (slm < 0.999) {
      var sk2 = (1 - slm) / (1 - SLAM_SLOW.factor);
      c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      var vg2 = c.createRadialGradient(this.w / 2, this.h / 2, Math.min(this.w, this.h) * 0.3, this.w / 2, this.h / 2, Math.max(this.w, this.h) * 0.7);
      vg2.addColorStop(0, 'rgba(0,0,0,0)'); vg2.addColorStop(1, 'rgba(0,0,0,0.6)');
      c.globalAlpha = sk2; c.fillStyle = vg2; c.fillRect(0, 0, this.w, this.h);
      c.restore();
    }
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
    // 배너는 화면 위쪽 한 자리에 하나만: 세트 종료 > KILL BLOCK > SUPER DIG > SMASH
    //   (12/13) 겹치면 나중에 나온 배너가 이기고, 먼저 있던 배너는 부드럽게 사라진 뒤 다시 나오지 않아요(Replay.slotCut)
    var bnSet = st.setFx && st.setFx.age > 150, bnKb = st.killBlock && st.killBlock.age > 0 && st.killBlock.age < BN_MS, bnDig = st.dig && st.dig.age > 0 && st.dig.age < BN_MS, rpl = this.replay;
    var fMega = st.impact && st.impact.mega ? rpl.slotCut(st.t - st.impact.age + 40, st.t) : 0, fDig = bnDig ? rpl.slotCut(st.t - st.dig.age, st.t) : 0, fKb = bnKb ? rpl.slotCut(st.t - st.killBlock.age, st.t) : 0;
    if (fMega > 0 && !bnSet) this.drawMegaText(st.impact, fMega);
    if (fDig > 0 && !bnSet) this.drawDigText(st.dig, fDig);
    if (fKb > 0 && !bnSet) this.drawKillBlockText(st.killBlock, fKb);
    var cueOn = st.cue && !st.setFx, fCue = cueOn ? rpl.slotCut(st.t - st.cue.age, st.t) : 0;
    if (fCue > 0) { c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); st.cue.fade = fCue; this.drawCue(st.cue); c.restore(); }
    // 작전 타임만 가운데에 짧은 글자로(기세·역전 배너는 스코어보드 아래 한 줄로 대체)
    if (st.timeout && !st.setFx && !cueOn && !bnKb && !bnDig) this.drawTimeout(st.timeout, st.t - st.timeout.t);
    // 득점 섬광·세트 종료 글자(화면 기준, 흔들림·확대와 무관)
    if (st.pointFx || st.setFx) {
      c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      if (st.pointFx && !st.setFx) this.drawPointFx(st.pointFx); // 세트가 끝나는 순간엔 글자만
      if (st.setFx) this.drawSetFx(st.setFx);
      c.restore();
    }
    if (root.CourtCosmic) this.safeFx(function () { root.CourtCosmic.overlay(self, st); }); // (v27) 코스믹 게이지·우주 기믹 알림
    if (root.CourtCannon) this.safeFx(function () { root.CourtCannon.overlay(self, st); }); // (12/15) 캐논 EX 바주카
    if (rt && rt.c) this.drawCutscene(rt); // 4스텝 컷신 { c: 컷신, u: 시작 뒤 경과 ms } — 재생 시계를 멈춘 동안 화면(app.js)이 실제 시간으로 넘겨줘요
    if (this.replay.cpNow && this.replay.cpNow.o && this.replay.cpNow.o.oceanWhale && root.CourtOcean) { var cp = this.replay.cpNow; this.safeFx(function () { root.CourtOcean.cutscene(this, { c: cp.o.oceanWhale, u: cp.u }); }.bind(this)); } // (v28.1) 향유고래 cine pause 전용 컷신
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
    sand_set: { main: '#D9B879', hi: '#FFF2D2', acc: '#55CBD5' }, tsunami: { main: '#36C5D1', hi: '#E9FFFF', acc: '#76AEEA' }, tidal_ex: { main: '#27AFBC', hi: '#E2FFFF', acc: '#6DD7E0' },
    comet_spike: { main: '#FF8A3D', hi: '#FFF0D6', acc: '#FF3D5A' },
    // (v27) 우주: 은빛 혜성, 중력 렌즈(보라·시안), 사건의 지평선(보라·강착원반 주황), 코스믹 코트
    comet_ex: { main: '#D6E4FF', hi: '#FFFFFF', acc: '#8FA8FF' }, gravity_set: { main: '#9B6BFF', hi: '#F1E8FF', acc: '#4DD2FF' },
    event_horizon: { main: '#7A4DFF', hi: '#EDE6FF', acc: '#FF9A3D' }, cosmos: { main: '#7FB2FF', hi: '#FFFFFF', acc: '#FF7AE0' },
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
    hunt_exec: { main: '#E5242E', hi: '#FFE3C8', acc: '#FFB02E' },
    // (12/13) 도깨비 리그 특성: 매트 블랙 + 금빛·불씨·도깨비불
    dok_gamtu: { main: '#D9A441', hi: '#FFF1C4', acc: '#5FD4FF' }, dok_ttukttak: { main: '#F6D27A', hi: '#FFFFFF', acc: '#FF4A26' },
    dok_onefoot: { main: '#FF4A26', hi: '#FFE2A0', acc: '#D9A441' }, dok_lure: { main: '#5FD4FF', hi: '#E8FBFF', acc: '#1E6BFF' },
    // (v26) 개성 특성: 환영(보라·은빛), 카운터(금빛 번개·분홍), 역습(연두 칼날), 생명 착취(진홍·보라)
    phantom_feint: { main: '#B98CFF', hi: '#F4ECFF', acc: '#6EE7FF' }, counter_set: { main: '#FFD23D', hi: '#FFFFFF', acc: '#FF3D7F' },
    riposte_dig: { main: '#7CFF6B', hi: '#F1FFE8', acc: '#2FD3A0' }, life_drain: { main: '#E8203F', hi: '#FFD9DF', acc: '#8A2BFF' }, drain_flow: { main: '#E8203F', hi: '#FFD9DF', acc: '#8A2BFF' },
    tempo_changer: { main: '#5BE0FF', hi: '#E3F9FF', acc: '#FFD84D' }, gambler: { main: '#FFC83D', hi: '#FFF6D6', acc: '#FF5A4D' }, taunt: { main: '#FF7A45', hi: '#FFE8DC', acc: '#FFD23D' },
    rally_runner: { main: '#4DFFC3', hi: '#E6FFF7', acc: '#3FB8FF' }, knuckle: { main: '#C9D6FF', hi: '#FFFFFF', acc: '#8E6BFF' }, berserker: { main: '#FF3D3D', hi: '#FFE0E0', acc: '#FF9A3D' }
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
  // (12/14 Song) 강한 스파이크 리시브: 팔에 꽂히는 충격 섬광 + 밀려나는 충격파 + 뒤로 뻗는 속도선 + 튀는 불꽃 + 발밑 스키드 먼지
  var RECV_COL = { perfect: ['#7FE8FF', '#FFFFFF', '#FFD36B'], good: ['#8FB4FF', '#FFFFFF', '#CFE3FF'], bad: ['#FF8A5C', '#FFE0C2', '#FF5A3D'] };
  Renderer.prototype.drawPowerRecv = function (st) {
    var L = this.replay.powerRecvs; if (!L || !L.length) return;
    var c = this.ctx, s = this.s, t = st.t, i;
    for (var k = 0; k < L.length; k++) {
      var D = L[k], age = t - D.t; if (age < -120 || age > RECV_MS) continue;
      var pl = st.players[D.p]; if (!pl) continue;
      var P = clamp((D.kmh - RECV_KMH) / 60, 0, 1), big = 0.75 + 0.6 * P, col = RECV_COL[D.grade] || RECV_COL.good, dir = D.dir;
      var b = this.replay.ballAt(D.t); var cx = b && b.vis ? this.X(b.x) : this.X(pl.x), cy = b && b.vis ? this.Y(b.y) : this.ground - s * 0.9;
      var fx = this.X(pl.x), fy = this.ground;
      c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      if (age < 0) { var pa = (age + 120) / 120; glow(c, cx, cy, s * 0.9 * big * pa, col[0], 0.5 * pa); c.restore(); continue; }
      var f = age / RECV_MS, fo = 1 - f;
      // 1) 충격 섬광(처음 200ms)
      if (age < 220) { var k0 = age / 220; glow(c, cx, cy, s * (1.4 + 2.6 * easeOut(k0)) * big, col[0], 0.8 * (1 - k0)); glow(c, cx, cy, s * 0.9 * big, col[1], 1 - k0); spark4(c, cx, cy, s * 2.2 * big * (1 - k0 * 0.7), col[1], 1 - k0);
        taper(c, cx, cy, cx - dir * s * 6 * big, cy, s * 0.22, 0.4, col[1], 0.8 * (1 - k0)); taper(c, cx, cy, cx, cy - s * 3.5 * big, s * 0.16, 0.4, col[0], 0.6 * (1 - k0)); }
      // 2) 충격파: 공이 온 방향으로 밀리는 반달 고리 3겹
      for (i = 0; i < 3; i++) { var rk = easeOut((age - i * 55) / 520); if (rk <= 0 || rk >= 1) continue;
        var rr = s * (0.5 + 3.4 * big * rk); c.globalAlpha = (1 - rk) * 0.9; c.strokeStyle = i === 1 ? col[0] : col[1]; c.lineWidth = (3.2 - i * 0.8) * (1 - rk * 0.5);
        c.beginPath(); c.ellipse(cx + dir * rr * 0.35, cy, rr * 0.55, rr, 0, dir > 0 ? -1.4 : 1.74, dir > 0 ? 1.4 : 4.54); c.stroke(); }
      // 3) 뒤로 밀리는 속도선(받은 사람 뒤쪽으로)
      if (age < 520) { var sk = 1 - age / 520;
        for (i = 0; i < 9; i++) { var oy = (rnd(D.seed + i * 7) - 0.5) * s * 2.6, ln = s * (2 + 3.5 * rnd(D.seed + i * 13)) * big, x0 = cx + dir * s * (0.4 + 0.8 * easeOut(age / 300)); taper(c, x0, cy + oy, x0 + dir * ln, cy + oy * 1.15, s * 0.1, 0.4, i % 3 ? col[1] : col[0], 0.75 * sk); } }
      // 4) 튀는 불꽃(중력, 공이 튀어 오르는 쪽)
      var tt = age / 1000;
      for (i = 0; i < 16; i++) { var a = -1.57 - dir * (0.2 + 1.2 * rnd(D.seed + i * 3)), v = s * (5 + 9 * rnd(D.seed + i * 5)) * big, px = cx + Math.cos(a) * v * tt, py = cy + Math.sin(a) * v * tt + 0.5 * s * 26 * tt * tt;
        var pa2 = fo * fo; if (pa2 < 0.03) continue; glow(c, px, py, s * 0.16 * big, i % 4 ? col[0] : col[2], pa2); if (i % 3 === 0) spark4(c, px, py, s * 0.35 * pa2, col[1], pa2); }
      // 5) 몸을 감싸는 기운 + 발밑 스키드 먼지
      glow(c, fx, fy - s * 1.0, s * 1.6 * big, col[0], 0.35 * fo * fo);
      c.save(); c.translate(fx + dir * s * 0.4 * easeOut(age / 400), fy); c.scale(1, 0.2); for (i = 0; i < 2; i++) { var dk = easeOut((age - i * 80) / 700); if (dk > 0 && dk < 1) gRing(c, 0, 0, s * (0.6 + 2.6 * big * dk), s * (0.6 + 2.6 * big * dk), col[i ? 2 : 0], (1 - dk) * 0.8, 3); } c.restore();
      for (i = 0; i < 6; i++) { var dx = fx + dir * s * (0.2 + 1.6 * easeOut(age / 500)) * (0.5 + rnd(D.seed + i)), dy = fy - s * 0.15 - s * 0.6 * rnd(D.seed + i * 9) * easeOut(age / 400); glow(c, dx, dy, s * (0.25 + 0.35 * f), '#DCE6FF', 0.25 * fo); }
      // 6) 아주 강한 공(130km/h+)이면 리시버 위로 짧은 빛기둥
      if (P > 0.7 && age < 600) { var pk = age / 600; taper(c, fx, fy, fx, fy - s * 7 * easeOut(age / 150), s * 0.9 * (1 - pk), s * 0.1, col[0], 0.55 * (1 - pk)); }
      c.restore();
    }
  };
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
    // (v24) 스킬마다 다른 실루엣 장식(머리·어깨·망토): 같은 색으로 채워 윤곽만 달라져요
    var hc = by - 0.80 * S, d = dir, q;
    c.beginPath();
    if (key === 'sky_spike') { for (q = 0; q < 3; q++) { c.moveTo(cx - d * 0.02 * S, hc - 0.09 * S + q * 0.045 * S); c.lineTo(cx - d * (0.3 + 0.05 * q) * S, hc - 0.2 * S + q * 0.075 * S); c.lineTo(cx - d * 0.06 * S, hc - 0.04 * S + q * 0.05 * S); } }
    else if (key === 'zero_tempo') { c.moveTo(cx - d * 0.07 * S, hc - 0.02 * S); c.quadraticCurveTo(cx - d * 0.25 * S, hc - 0.09 * S, cx - d * 0.44 * S, hc + 0.05 * S); c.lineTo(cx - d * 0.26 * S, hc + 0.025 * S); c.lineTo(cx - d * 0.08 * S, hc + 0.03 * S); c.closePath(); }
    else if (key === 'absolute_guard') { for (q = -1; q <= 1; q += 2) { c.moveTo(cx + q * 0.37 * S, by - 0.5 * S); c.ellipse(cx + q * 0.29 * S, by - 0.5 * S, 0.08 * S, 0.05 * S, 0, 0, 6.283); } }
    else if (key === 'aurora_set') { c.moveTo(cx - d * 0.04 * S, by - 0.64 * S); c.bezierCurveTo(cx - d * 0.2 * S, by - 0.74 * S, cx - d * 0.3 * S, by - 0.5 * S, cx - d * 0.5 * S, by - 0.62 * S); c.lineTo(cx - d * 0.46 * S, by - 0.55 * S); c.bezierCurveTo(cx - d * 0.3 * S, by - 0.44 * S, cx - d * 0.2 * S, by - 0.66 * S, cx - d * 0.05 * S, by - 0.58 * S); c.closePath(); }
    else if (key === 'tidal_dig') { c.moveTo(cx - d * 0.2 * S, by - 0.56 * S); c.bezierCurveTo(cx - d * 0.46 * S, by - 0.8 * S, cx - d * 0.62 * S, by - 0.62 * S, cx - d * 0.5 * S, by - 0.46 * S); c.quadraticCurveTo(cx - d * 0.58 * S, by - 0.5 * S, cx - d * 0.44 * S, by - 0.3 * S); c.lineTo(cx - d * 0.3 * S, by); c.lineTo(cx - d * 0.2 * S, by); c.closePath(); }
    else if (key === 'comet_spike') { c.moveTo(cx - d * 0.05 * S, hc - 0.05 * S); c.lineTo(cx - d * 0.38 * S, hc - 0.16 * S); c.lineTo(cx - d * 0.07 * S, hc + 0.01 * S); c.moveTo(cx - d * 0.05 * S, hc); c.lineTo(cx - d * 0.34 * S, hc + 0.02 * S); c.lineTo(cx - d * 0.07 * S, hc + 0.06 * S); c.moveTo(cx - d * 0.04 * S, hc - 0.09 * S); c.lineTo(cx - d * 0.26 * S, hc - 0.25 * S); c.lineTo(cx - d * 0.07 * S, hc - 0.04 * S); }
    else if (key === 'cannon') { c.moveTo(cx + d * 0.08 * S, by - 0.64 * S); c.lineTo(cx + d * 0.5 * S, by - 0.72 * S); c.lineTo(cx + d * 0.5 * S, by - 0.62 * S); c.lineTo(cx + d * 0.08 * S, by - 0.54 * S); c.closePath(); }
    else if (key === 'wall') { c.rect(cx - 0.37 * S, by - 0.62 * S, 0.74 * S, 0.06 * S); }
    else if (key === 'hunt_set') { c.rect(cx + d * 0.07 * S - (d < 0 ? 0.1 * S : 0), hc - 0.025 * S, 0.1 * S, 0.035 * S); c.moveTo(cx - d * 0.04 * S, hc - 0.09 * S); c.lineTo(cx - d * 0.12 * S, hc - 0.3 * S); c.lineTo(cx - d * 0.09 * S, hc - 0.3 * S); c.lineTo(cx - d * 0.01 * S, hc - 0.09 * S); c.closePath(); }
    else if (key === 'iron_wall_dig') { c.moveTo(cx - 0.055 * S, hc - 0.08 * S); c.lineTo(cx, hc - 0.26 * S); c.lineTo(cx + 0.055 * S, hc - 0.08 * S); c.closePath(); c.rect(cx - 0.1 * S, hc - 0.02 * S, 0.03 * S, 0.1 * S); c.rect(cx + 0.07 * S, hc - 0.02 * S, 0.03 * S, 0.1 * S); }
    else if (key === 'hunt_exec') { for (q = -1; q <= 1; q += 2) { c.moveTo(cx + q * 0.04 * S, hc - 0.08 * S); c.lineTo(cx + q * 0.14 * S - d * 0.05 * S, hc - 0.28 * S); c.lineTo(cx + q * 0.09 * S, hc - 0.07 * S); } }
    c.fill();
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
    hunt_exec: [[0.22, 0.5, 0.5, 0.3], [-0.2, 0.5, -0.4, 0.82]], // 급강하 자세: 앞팔 아래로 찌르고 뒷팔 젖힘
    phantom_feint: [[0.2, 0.52, 0.34, 0.98], [-0.2, 0.48, -0.3, 0.74]], // (v26) 강타처럼 높이 든 팔(그러나 손끝만 살짝)
    counter_set: [[0.2, 0.5, 0.44, 0.82], [0.16, 0.46, 0.42, 0.7]], // 받아 낸 힘을 앞으로 되밀어 내는 두 손
    riposte_dig: [[0.12, 0.4, 0.44, 0.6], [-0.18, 0.46, -0.36, 0.3]], // 아래에서 위로 걷어 올려 치는 팔
    life_drain: [[-0.16, 0.52, -0.36, 0.92], [0.2, 0.5, 0.42, 0.62]] // 뒤로 젖힌 팔 + 앞으로 움켜쥐는 손
  };
  // 스킬별 시그니처 레이어(가산 합성 상태에서 호출). layer 0 = 실루엣 뒤(배경 빛), 1 = 실루엣 앞.
  //   v = 피크 시작 뒤 ms, fa = 페이드 가중(0~1), (cx,cy) = 실루엣 가슴.
  Renderer.prototype.csSig = function (c, key, layer, u, cx, cy, S, dir, fa, pal) {
    var w = this.w, h = this.h, v = u - CS_PEAK, q = clamp(v / 760, 0, 1), i, j, a, x, y, n, g;
    if (key.slice(0, 4) === 'dok_') { this.csDok(c, key, layer, u, cx, cy, S, dir, fa, pal); return; } // (12/13) 도깨비 리그 특성
    if (V26_CS[key]) { this.csV26(c, key, layer, u, cx, cy, S, dir, fa, pal); return; } // (v26) 개성 특성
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
      for (i = 0; i < 9; i++) { // (v23) 퀵 콤비의 뒤로 흐르는 속도선을 이어받아 더 길고 더 많이(+ 시안 전기 알갱이)
        var zy = h * (0.12 + 0.76 * rnd(i + 60)), zp = (v / 520 + rnd(i + 70)) % 1, zl = w * (0.14 + 0.2 * rnd(i + 80)), zx = cx + dir * (S * 0.3 + zp * w * 0.9);
        taper(c, zx, zy, zx - dir * zl, zy, 3.2, 0.5, i % 2 ? pal.acc : pal.main, fa * 0.8 * Math.sin(Math.PI * zp) * ra);
        if (i % 3 === 0) glow(c, zx, zy, S * 0.035, '#FFFFFF', fa * Math.sin(Math.PI * zp) * ra);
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
    } else if (key === 'cannon') { // 캐논 EX: 총구 불꽃 고리 + 충격 원뿔 + 묵직한 포탄 줄기, 2번 끊어 쏘는 2충전
      var mx = cx + dir * S * 0.46, my = cy + S * 0.02;
      if (layer === 0) {
        var cka = fa * smooth(v / 70) * (1 - 0.5 * q), cl = w * 1.1 * easeOut(v / 260), cwd = h * 0.34 * easeOut(v / 300), cxe = mx + dir * cl;
        if (cl < 2) return;
        g = c.createLinearGradient(mx, 0, cxe, 0);
        g.addColorStop(0, colorA(pal.hi, 0.6 * cka)); g.addColorStop(0.35, colorA(pal.main, 0.32 * cka)); g.addColorStop(1, colorA(pal.main, 0));
        c.fillStyle = g; c.globalAlpha = 1; c.beginPath(); c.moveTo(mx, my - S * 0.03); c.lineTo(cxe, my - cwd); c.lineTo(cxe, my + cwd); c.lineTo(mx, my + S * 0.03); c.closePath(); c.fill();
        c.strokeStyle = pal.acc; c.lineWidth = 1; c.globalAlpha = 0.5 * cka; c.beginPath(); c.moveTo(mx, my); c.lineTo(cxe, my - cwd); c.moveTo(mx, my); c.lineTo(cxe, my + cwd); c.stroke();
        glow(c, mx, my, S * 0.5, pal.main, 0.5 * cka);
        for (j = 0; j < 3; j++) { // (v23) EX: 발사마다 퍼지는 열기 고리(필드의 포구 고리를 크게·겹겹이)
          var hk = easeOut((v - j * 210) / 520); if (hk <= 0) continue;
          c.strokeStyle = j % 2 ? pal.hi : pal.acc; c.lineWidth = 2.4 * (1 - hk) + 0.6; c.globalAlpha = fa * (1 - hk) * 0.55;
          c.beginPath(); c.ellipse(mx, my, S * (0.1 + 0.55 * hk), S * (0.16 + 1.05 * hk), 0, 0, 6.3); c.stroke();
        }
        return;
      }
      for (j = 0; j < 2; j++) { // 충전 점 2개가 차례로 켜져요
        glow(c, cx + (j - 0.5) * S * 0.14, cy - S * 0.62, S * 0.055, j === 1 ? pal.hi : pal.acc, fa * (0.2 + 0.8 * smooth((v - j * 210) / 60)));
      }
      for (j = 0; j < 2; j++) { // 2번의 발사 맥동
        var pv = v - j * 210; if (pv < 0 || pv > 760) continue;
        var pk = easeOut(pv / 420), pa = fa * (1 - clamp(pv / 520, 0, 1)), py = my + (j - 0.5) * S * 0.05;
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
      for (i = 0; i < 24; i++) { // (v23) EX: 포구에서 튀는 불똥(발사마다)
        var et = v - (i % 3) * 210; if (et <= 0 || et > 700) continue;
        var ef = et / 700, ex5 = mx + dir * (S * 0.2 + et * w * 0.0011 * (0.4 + rnd(i + 30))), ey5 = my + (rnd(i + 3) - 0.5) * S * 0.7 * Math.min(1, et / 300);
        glow(c, ex5, ey5, S * 0.03 * (1.2 - ef), i % 2 ? pal.hi : pal.main, fa * (1 - ef));
      }
      if (v > 400 && v < 900) { var bm = clamp((v - 400) / 500, 0, 1); taper(c, mx, my, mx + dir * w * 1.15, my, S * 0.34 * (1 - bm), S * 0.01, pal.hi, 0.5 * fa * (1 - bm)); } // 세 번째 발사: 화면을 가로지르는 굵은 빔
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
      for (j = 1; j <= 2; j++) { // (v23) EX: 같은 벽 판이 한 장씩 더 솟아 3겹 벽(필드의 벽 판 모티프 그대로)
        var wr3 = easeOut((v - 70 * j) / 320); if (wr3 <= 0.01) continue;
        var ww3 = ww * (1 - 0.15 * j), wh3 = h * (1.05 - 0.14 * j) * wr3, wl3 = cx + dir * S * (0.58 + 0.4 * j) - ww3 / 2, al3 = wa2 * (1 - 0.28 * j);
        g = c.createLinearGradient(wl3, 0, wl3 + ww3, 0);
        g.addColorStop(0, colorA(pal.main, 0.45 * al3)); g.addColorStop(0.5, colorA(pal.main, 0.14 * al3)); g.addColorStop(1, colorA(pal.main, 0.45 * al3));
        c.fillStyle = g; c.globalAlpha = 1; c.fillRect(wl3, h - wh3, ww3, wh3);
        c.strokeStyle = pal.hi; c.lineWidth = 1; c.globalAlpha = 0.4 * al3; c.beginPath();
        for (i = 0; i * bh < wh3; i++) { y = h - i * bh; c.moveTo(wl3, y); c.lineTo(wl3 + ww3, y); }
        c.stroke(); c.lineWidth = 2; c.globalAlpha = 0.8 * al3; c.beginPath(); c.moveTo(wl3, h); c.lineTo(wl3, h - wh3); c.moveTo(wl3 + ww3, h); c.lineTo(wl3 + ww3, h - wh3); c.stroke();
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 2.4; c.globalAlpha = al3; c.beginPath(); c.moveTo(wl3 - ww3 * 0.04, h - wh3); c.lineTo(wl3 + ww3 * 1.04, h - wh3); c.stroke();
      }
      var sk3 = easeOut((v + 60) / 460); // 충격 고리: 벽 중심에서 사방으로
      if (sk3 > 0 && sk3 < 1) { c.strokeStyle = pal.hi; c.lineWidth = 2.6 * (1 - sk3) + 0.6; c.globalAlpha = fa * (1 - sk3) * 0.8; c.beginPath(); c.arc(wx, h * 0.5, S * (0.1 + 1.0 * sk3), 0, 6.3); c.stroke(); c.strokeStyle = pal.acc; c.globalAlpha = fa * (1 - sk3) * 0.5; c.beginPath(); c.arc(wx, h * 0.5, S * (0.05 + 1.5 * sk3), 0, 6.3); c.stroke(); }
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
      c.strokeStyle = pal.acc; c.lineWidth = 1.4; c.globalAlpha = fa * lk * 0.85; c.beginPath(); c.arc(tx, ty, rr2 * 1.45, 0, 6.3); // (v23) EX: 이중 고리 + 반대로 도는 안쪽 고리 + 모서리 괄호
      for (i = 0; i < 4; i++) { var tb2 = -rot2 * 1.4 + i * 1.5708 + 0.4; c.moveTo(tx + Math.cos(tb2) * rr2 * 0.38, ty + Math.sin(tb2) * rr2 * 0.38); c.arc(tx, ty, rr2 * 0.38, tb2, tb2 + 0.9); }
      c.stroke(); c.strokeStyle = pal.hi; c.lineWidth = 1.3; c.globalAlpha = fa * lk; c.beginPath(); var bq2 = rr2 * 1.15, bl2 = rr2 * 0.3;
      for (i = 0; i < 4; i++) { var bx4 = i % 2 ? 1 : -1, by4 = i < 2 ? -1 : 1; c.moveTo(tx + bx4 * bq2, ty + by4 * (bq2 - bl2)); c.lineTo(tx + bx4 * bq2, ty + by4 * bq2); c.lineTo(tx + bx4 * (bq2 - bl2), ty + by4 * bq2); }
      c.stroke();
      for (i = 0; i < 2; i++) { var pv2 = (v - 300 - i * 180) / 300; if (pv2 < 0 || pv2 > 1) continue; c.strokeStyle = i ? pal.acc : pal.main; c.lineWidth = 1.6 * (1 - pv2) + 0.5; c.globalAlpha = fa * (1 - pv2) * 0.8; c.beginPath(); c.arc(tx, ty, S * (0.7 - 0.5 * pv2), 0, 6.3); c.stroke(); }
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
      for (j = 0; j < 3; j++) { // 바깥·안쪽 두 겹 판 (v23 EX: 가장 바깥에 한 겹 더)
        var fo = j === 2 ? 1.22 : j ? 0.8 : 1, fi = j === 2 ? 1.04 : j ? 0.62 : 0.8;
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
      glow(c, cx, by2 - ryO * 1.05, S * 0.42, pal.hi, 0.4 * fa * smooth(v / 200) * (0.7 + 0.3 * Math.sin(v / 90))); // (v23) 돔 꼭대기 왕관 빛
      for (i = 0; i < 10; i++) { var sp5 = (v * 0.0009 + rnd(i + 40)) % 1, sa5 = 3.2 + rnd(i + 2) * 3.0; glow(c, cx + Math.cos(sa5) * rxO * 1.25, by2 + Math.sin(sa5) * ryO * 1.25 - sp5 * S * 0.15, S * 0.03, i % 2 ? pal.acc : pal.hi, fa * smooth(v / 160) * (1 - sp5)); }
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
        // (v23) EX: 헌터의 붉은 조준경을 이중 고리 + 반대로 도는 주황 안쪽 고리 + 모서리 괄호로 업그레이드
        c.strokeStyle = pal.acc; c.lineWidth = 1.6; c.globalAlpha = fa * cl2 * 0.9; c.beginPath(); c.arc(tgx, tgy, cr * 1.85, 0, 6.3);
        for (i = 0; i < 4; i++) { var tb = -v / 260 + i * 1.5708; c.moveTo(tgx + Math.cos(tb) * cr * 0.55, tgy + Math.sin(tb) * cr * 0.55); c.arc(tgx, tgy, cr * 0.55, tb, tb + 0.9); }
        c.stroke(); c.strokeStyle = pal.hi; c.lineWidth = 1.4; c.beginPath(); var bq = cr * 1.4, bl = cr * 0.4;
        for (i = 0; i < 4; i++) { var bx2 = i % 2 ? 1 : -1, by3 = i < 2 ? -1 : 1; c.moveTo(tgx + bx2 * bq, tgy + by3 * (bq - bl)); c.lineTo(tgx + bx2 * bq, tgy + by3 * bq); c.lineTo(tgx + bx2 * (bq - bl), tgy + by3 * bq); }
        c.stroke();
      }
      for (j = 0; j < 3; j++) { // 락온 맥동: 바깥에서 조여 들어오는 고리 세 번
        var pv = (v - 90 - j * 110) / 260; if (pv < 0 || pv > 1) continue;
        c.strokeStyle = j % 2 ? pal.acc : pal.main; c.lineWidth = 2.2 * (1 - pv) + 0.6; c.globalAlpha = fa * (1 - pv) * 0.85; c.beginPath(); c.arc(tgx, tgy, S * (0.75 - 0.55 * pv), 0, 6.3); c.stroke();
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
      // EX: 두 번째 일격(위에서 내리꽂는 X자 베기) + 적중 충격 고리 두 겹
      var s2 = easeOut((v - 400) / 240), s2a = fa * (1 - smooth((v - 700) / 380)), fx2 = w * (dir > 0 ? 0.62 : 0.38), fy2 = h * 0.02;
      if (s2 > 0.01 && s2a > 0.01) {
        var sx5 = fx2 + (tgx - fx2) * s2, sy5 = fy2 + (tgy - fy2) * s2;
        taper(c, sx5, sy5, fx2, fy2, S * 0.14, 1, pal.main, 0.85 * s2a); taper(c, sx5, sy5, fx2, fy2, S * 0.04, 1, '#FFFFFF', s2a);
        glow(c, sx5, sy5, S * 0.3, pal.acc, 0.9 * s2a);
      }
      if (v > 620) { var ik2 = easeOut((v - 620) / 420), ia = fa * (1 - ik2); c.strokeStyle = pal.acc; c.lineWidth = 2.4 * (1 - ik2) + 0.6; c.globalAlpha = ia; c.beginPath(); c.arc(tgx, tgy, S * (0.1 + 0.8 * ik2), 0, 6.3); c.stroke(); c.strokeStyle = pal.hi; c.beginPath(); c.arc(tgx, tgy, S * (0.05 + 1.1 * ik2), 0, 6.3); c.globalAlpha = ia * 0.6; c.stroke(); }
    }
  };
  /* ================= v24 4스텝 연출 대폭 강화 =================
   * 컷신(drawCutscene): 색보정(어두운 틴트 + 비네트) · 후광 빛살 · 속도선 · 화면 흔들림(타격 박자) · 잔상 6겹 · 스킬별 시그니처 2겹(csSig + csFlair)
   *   · 글자 한 자씩 베어 들어오는 영문 이름(스프라이트 캐시, 색수차) · 입자 폭발. 전부 시각 u만의 순수 함수, shadowBlur 없음(글자 스프라이트만 생성 시 한 번 사용).
   * 필드(drawInfield/drawImpact 등): 바닥 마법진 + 도는 반짝임 + 빛기둥 + 대상 표식 + 스킬이 실제로 먹히는 순간의 임팩트 연출. */
  // (12/13) 반짝임: 각진 네 갈래 별 대신 부드러운 빛 스프라이트(둥근 빛무리 + 가로로 길게 번지는 렌즈 빛 + 옅은 세로 빛). 가산 합성 상태에서
  var GLINT_SPR = {};
  function glintSprite(col) {
    var g = GLINT_SPR[col]; if (g !== undefined) return g;
    if (typeof document === 'undefined') return (GLINT_SPR[col] = null);
    var cv = document.createElement('canvas'); cv.width = cv.height = 128;
    var x = cv.getContext('2d');
    function streak(sx, sy, al) { x.save(); x.translate(64, 64); x.scale(sx, sy); var gr = x.createRadialGradient(0, 0, 0, 0, 0, 64); gr.addColorStop(0, 'rgba(255,255,255,' + al + ')'); gr.addColorStop(0.25, colorA(col, 0.55 * al)); gr.addColorStop(1, colorA(col, 0)); x.fillStyle = gr; x.beginPath(); x.arc(0, 0, 64, 0, 6.283); x.fill(); x.restore(); }
    streak(1, 0.05, 1); streak(0.05, 0.55, 0.55); streak(0.32, 0.32, 0.8);
    var cg = x.createRadialGradient(64, 64, 0, 64, 64, 10); cg.addColorStop(0, 'rgba(255,255,255,1)'); cg.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = cg; x.fillRect(44, 44, 40, 40);
    return (GLINT_SPR[col] = cv);
  }
  function muzzleFlash(c, x, y, r, dir, col, hi, a, seed) {
    if (a <= 0.01 || r < 1) return;
    var op = c.globalCompositeOperation; c.globalCompositeOperation = 'lighter';
    glow(c, x, y, r * 1.5, col, 0.55 * a); glow(c, x, y, r * 0.7, hi, 0.8 * a); glow(c, x, y, r * 0.32, '#FFFFFF', a);
    taper(c, x, y, x + dir * r * 3.2, y, r * 0.2, 0.15, col, 0.75 * a); taper(c, x, y, x + dir * r * 2.6, y, r * 0.07, 0.1, '#FFFFFF', a); // 앞으로 길게
    taper(c, x, y, x - dir * r * 1.2, y, r * 0.12, 0.15, col, 0.5 * a); // 뒤로 짧게
    for (var i = 0; i < 7; i++) { // 앞쪽 원뿔 안에 모인 가는 빛살
      var an = (rnd(i * 1.7 + (seed || 0)) - 0.5) * 1.1, ln = r * (1.2 + 1.4 * rnd(i + 5 + (seed || 0)));
      taper(c, x, y, x + dir * Math.cos(an) * ln, y + Math.sin(an) * ln, 1.6, 0.1, i % 3 ? hi : '#FFFFFF', 0.75 * a);
    }
    c.globalCompositeOperation = op;
  }
  function spark4(c, x, y, r, col, a) {
    if (a <= 0.01 || r < 1) return;
    var g = glintSprite(col); if (!g) return;
    var R = r * 1.6; c.globalAlpha = a > 1 ? 1 : a; c.drawImage(g, x - R, y - R, R * 2, R * 2);
  }
  function darkTint(hex, f) { var m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 'rgb(6,10,18)'; var n = parseInt(m[1], 16); return 'rgb(' + Math.round((n >> 16) * f + 3) + ',' + Math.round(((n >> 8) & 255) * f + 6) + ',' + Math.round((n & 255) * f + 12) + ')'; }
  // 아래에서 위로 옅어지는 빛기둥(폭이 다른 3겹 + 흰 심지). 가산 합성 상태에서.
  function lightPillar(c, x, yb, wd, ht, col, a) {
    if (a <= 0.01 || ht < 2) return;
    var g = c.createLinearGradient(0, yb, 0, yb - ht), i, ws = [1, 0.55, 0.2], al = [0.18, 0.3, 0.7];
    g.addColorStop(0, colorA(col, 1)); g.addColorStop(0.55, colorA(col, 0.4)); g.addColorStop(1, colorA(col, 0));
    c.fillStyle = g;
    for (i = 0; i < 3; i++) { c.globalAlpha = al[i] * a; c.fillRect(x - wd * ws[i] / 2, yb - ht, wd * ws[i], ht); }
    c.globalAlpha = 0.6 * a; c.fillStyle = '#FFFFFF'; c.fillRect(x - wd * 0.04, yb - ht * 0.7, wd * 0.08, ht * 0.7);
  }
  // 바닥 마법진(납작한 이중 고리 + 눈금 + 별 다각형). n = 꼭짓점 수
  function groundGlyph(c, x, y, rx, rot, n, col, hi, a) {
    if (a <= 0.01 || rx < 2) return;
    var ry = rx * 0.2, i, an, px, py, sk = n >= 5 ? 2 : 1;
    c.lineWidth = 1.6; c.strokeStyle = col; c.globalAlpha = a * 0.85; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 6.283); c.stroke();
    c.lineWidth = 1; c.strokeStyle = hi; c.globalAlpha = a * 0.5; c.beginPath(); c.ellipse(x, y, rx * 0.8, ry * 0.8, 0, 0, 6.283); c.stroke();
    c.globalAlpha = a * 0.6; c.beginPath();
    for (i = 0; i < 24; i++) { an = -rot * 0.6 + i * 0.2618; c.moveTo(x + Math.cos(an) * rx * 0.86, y + Math.sin(an) * ry * 0.86); c.lineTo(x + Math.cos(an) * rx * (i % 3 ? 0.94 : 1.07), y + Math.sin(an) * ry * (i % 3 ? 0.94 : 1.07)); }
    c.stroke();
    c.strokeStyle = col; c.globalAlpha = a * 0.75; c.beginPath();
    for (i = 0; i <= n; i++) { an = rot + ((i * sk) % n) * 6.283 / n; px = x + Math.cos(an) * rx * 0.74; py = y + Math.sin(an) * ry * 0.74; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
    c.stroke(); glow(c, x, y, rx * 0.5, col, 0.22 * a);
  }
  // 영문 이름 스프라이트(한 번만 그려 두고 글자별로 잘라 써요): 3줄 = [빛+흰 글자, 스킬색, 보조색]
  var TITLE_SPR = {};
  function titleSprite(en, fs, pal, dpr) {
    var key = en + '|' + fs + '|' + pal.main + '|' + dpr, t = TITLE_SPR[key]; if (t !== undefined) return t;
    if (typeof document === 'undefined') return (TITLE_SPR[key] = null);
    var cv = document.createElement('canvas'), x = cv.getContext('2d'), pad = Math.ceil(fs * 0.5), H = Math.ceil(fs * 1.9), i, r;
    x.font = '900 ' + fs + 'px ' + FONT; spaced(x, fs * 0.05);
    var xs = [0]; for (i = 1; i <= en.length; i++) xs[i] = x.measureText(en.slice(0, i)).width;
    var tw = xs[en.length];
    cv.width = Math.max(1, Math.ceil((tw + pad * 2) * dpr)); cv.height = Math.max(1, Math.ceil(H * 3 * dpr));
    x.scale(dpr, dpr); x.font = '900 ' + fs + 'px ' + FONT; spaced(x, fs * 0.05); x.textBaseline = 'middle'; x.textAlign = 'left';
    for (r = 0; r < 3; r++) {
      var yy = H * r + H / 2;
      if (r === 0) { x.shadowColor = pal.main; x.shadowBlur = fs * 0.32; x.fillStyle = pal.main; x.fillText(en, pad, yy); x.fillText(en, pad, yy); x.shadowBlur = 0; x.fillStyle = '#FFFFFF'; x.fillText(en, pad, yy); }
      else { x.fillStyle = r === 1 ? pal.main : pal.acc; x.fillText(en, pad, yy); }
    }
    var res = { cv: cv, xs: xs, tw: tw, pad: pad, H: H, dpr: dpr }; if (FONT_OK) TITLE_SPR[key] = res; return res;
  }
  // 포즈 보강: [기울기(rad, +면 앞으로), 세로 이동(h 비율, +면 아래)]
  var CS_LEAN = { phantom_feint: [-0.08, -0.02], counter_set: [0.1, 0], riposte_dig: [0.08, 0.03], life_drain: [-0.1, -0.02], dok_gamtu: [0, 0.01], dok_ttukttak: [0.06, 0], dok_onefoot: [-0.12, -0.03], sky_spike: [-0.16, -0.05], zero_tempo: [0.12, 0], absolute_guard: [0, 0.01], aurora_set: [-0.04, -0.03], tidal_dig: [0.12, 0.05], comet_spike: [-0.22, -0.02], cannon: [0.08, 0], wall: [0, 0], hunt_set: [0.1, 0], iron_wall_dig: [0.1, 0.05], hunt_exec: [0.3, 0.02] };
  var CS_SHAKE = { phantom_feint: 3, counter_set: 7, riposte_dig: 6, life_drain: 5, dok_gamtu: 4, dok_ttukttak: 4, dok_onefoot: 8, sky_spike: 6, zero_tempo: 3, absolute_guard: 5, aurora_set: 3, tidal_dig: 5, comet_spike: 7, cannon: 5, wall: 7, hunt_set: 3, iron_wall_dig: 7, hunt_exec: 7 };

  // 스킬별 두 번째 시그니처 레이어(csSig 위에 겹쳐요). layer 0 = 실루엣 뒤, 1 = 실루엣 앞. 가산 합성 상태. v = 피크 시작 뒤 ms.
  Renderer.prototype.csFlair = function (c, key, layer, u, cx, cy, S, dir, fa, pal) {
    if (root.CourtOcean && root.CourtOcean.csFlair && root.CourtOcean.csFlair(this, c, key, layer, u, cx, cy, S, dir, fa, pal)) return; // (12/17) 심해 4스텝 컷신 배경
    var w = this.w, h = this.h, v = u - CS_PEAK, i, j, x, y, g, a, n, fl = Math.floor(u / 55);
    if (v < -120 || fa <= 0.01) return;
    c.lineCap = 'round'; c.lineJoin = 'round';
    var hx = cx + dir * S * 0.36, hy = h * 1.02 - S; // 위로 뻗은 손
    if (key === 'sky_spike') {
      if (layer === 0) {
        var sf = smooth(v / 60) * (1 - smooth((v - 420) / 520)) * fa;
        g = c.createLinearGradient(0, 0, 0, h * 0.75); g.addColorStop(0, colorA(pal.acc, 0.75 * sf)); g.addColorStop(0.5, colorA('#FFE28A', 0.2 * sf)); g.addColorStop(1, colorA(pal.acc, 0));
        c.fillStyle = g; c.globalAlpha = 1; c.fillRect(0, 0, w, h * 0.75);
        for (j = 0; j < 7; j++) { // 하늘을 가르는 별똥 줄기
          var sp = (v * 0.0014 + rnd(j + 4)) % 1, sx0 = w * (0.1 + 0.9 * rnd(j)) + dir * sp * w * 0.2;
          taper(c, sx0, -h * 0.1 + sp * h * 1.3, sx0 - dir * w * 0.05, -h * 0.1 + sp * h * 1.3 - h * 0.24, 3, 0.5, j % 2 ? pal.hi : pal.main, 0.85 * fa * Math.sin(Math.PI * sp) * smooth(v / 100));
        }
      } else {
        var bl = (v > -60 && v < 520) ? smooth((v + 60) / 80) * (1 - smooth((v - 360) / 160)) : 0;
        if (bl > 0.01) { // 번개 두 줄기: 하늘 → 손 → 먼 바닥
          for (j = 0; j < 2; j++) {
            c.strokeStyle = j ? '#FFFFFF' : pal.acc; c.lineWidth = j ? 1.6 : 6; c.globalAlpha = fa * bl * (j ? 1 : 0.35);
            bolt(c, hx + (rnd(fl) - 0.5) * w * 0.12, -6, hx, hy, fl * 2 + 3, S * 0.07, 7);
            bolt(c, hx, hy, w * (dir > 0 ? 0.92 : 0.08), h * 0.95, fl * 2 + 9, S * 0.1, 12);
          }
        }
        var hs = fa * smooth(v / 80) * (1 - 0.4 * smooth((v - 700) / 300));
        spark4(c, hx, hy, S * (0.2 + 0.08 * Math.sin(v / 70)), '#FFFFFF', hs); glow(c, hx, hy, S * 0.32, pal.main, 0.8 * hs);
        c.strokeStyle = pal.hi; c.lineWidth = 1; c.globalAlpha = hs * 0.8; c.beginPath(); for (i = 0; i < 8; i++) ray(c, hx, hy, v / 700 + i * 0.785, S * 0.1, S * (0.3 + 0.28 * (i % 2))); c.stroke();
        var rk = easeOut((v - 40) / 520); // 바닥 충격 고리 + 균열
        if (rk > 0 && rk < 1) {
          c.strokeStyle = pal.main; c.lineWidth = 3 * (1 - rk) + 0.6; c.globalAlpha = fa * (1 - rk) * 0.9; c.beginPath(); c.ellipse(cx, h * 0.985, S * (0.2 + 1.5 * rk), S * (0.03 + 0.16 * rk), 0, 0, 6.283); c.stroke();
          c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; c.beginPath(); for (i = 0; i < 6; i++) { c.moveTo(cx, h * 0.985); c.lineTo(cx + (i % 2 ? 1 : -1) * S * (0.3 + 1.1 * rk) * (0.5 + 0.5 * rnd(i)), h * 0.985 + S * 0.02 * rnd(i + 3)); } c.stroke();
        }
        for (i = 0; i < 16; i++) { var tw = Math.max(0, Math.sin((v + i * 83) / 120)); spark4(c, w * (0.08 + 0.84 * rnd(i + 31)), h * (0.08 + 0.55 * rnd(i + 37)), S * 0.045 * (0.6 + rnd(i + 5)), i % 2 ? pal.hi : pal.main, tw * fa * smooth(v / 120)); }
      }
    } else if (key === 'zero_tempo') {
      if (layer === 0) {
        var cr = S * 0.66 * easeOut((v + 120) / 300), ca = fa * smooth((v + 60) / 100);
        if (cr > 4) { // 멈춘 시계: 눈금 + 침이 빠르게 돌다 피크에서 딱 멈춰요
          c.strokeStyle = pal.main; c.lineWidth = 2.4; c.globalAlpha = ca * 0.7; c.beginPath(); c.arc(cx, cy, cr, 0, 6.283); c.stroke();
          c.lineWidth = 1; c.strokeStyle = pal.acc; c.globalAlpha = ca * 0.6; c.beginPath(); c.arc(cx, cy, cr * 0.9, 0, 6.283); c.stroke();
          c.strokeStyle = '#FFFFFF'; c.globalAlpha = ca * 0.8; c.lineWidth = 1.6; c.beginPath();
          for (i = 0; i < 12; i++) { var ta = i * 0.5236 - 1.5708; c.moveTo(cx + Math.cos(ta) * cr * 0.8, cy + Math.sin(ta) * cr * 0.8); c.lineTo(cx + Math.cos(ta) * cr * 0.95, cy + Math.sin(ta) * cr * 0.95); }
          c.stroke();
          var spin = v < 380 ? (380 - v) * 0.018 : 0, ma = -1.5708 + 1.3 + spin * 3, ha2 = -1.5708 - 0.8 + spin;
          c.lineWidth = 3; c.strokeStyle = pal.hi; c.globalAlpha = ca; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ma) * cr * 0.78, cy + Math.sin(ma) * cr * 0.78); c.stroke();
          c.lineWidth = 4.5; c.strokeStyle = pal.main; c.beginPath(); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ha2) * cr * 0.5, cy + Math.sin(ha2) * cr * 0.5); c.stroke();
          if (v > 380 && v < 760) { var fk = (v - 380) / 380; c.strokeStyle = '#FFFFFF'; c.lineWidth = 3 * (1 - fk) + 0.6; c.globalAlpha = ca * (1 - fk); c.beginPath(); c.arc(cx, cy, cr * (1 + 0.8 * fk), 0, 6.283); c.stroke(); }
        }
        for (i = 0; i < 6; i++) { // 시간이 끊기는 글리치 띠
          if (v < 380 || v > 900) break;
          var gy = h * rnd(fl * 3 + i), gh = 2 + 7 * rnd(fl + i * 5), gx = w * rnd(fl + i * 2) * 0.5;
          c.globalAlpha = fa * 0.35 * rnd(fl + i * 11); c.fillStyle = i % 2 ? pal.acc : pal.main; c.fillRect(gx, gy, w * (0.3 + 0.5 * rnd(fl + i)), gh);
        }
      } else {
        for (i = 0; i < 14; i++) { var zp = (v * 0.0005 + rnd(i + 90)) % 1; spark4(c, cx + dir * S * (0.2 + 0.9 * zp), cy + (rnd(i + 70) - 0.5) * S * 1.3, S * 0.04 * (0.6 + rnd(i + 3)), i % 2 ? pal.hi : pal.acc, Math.sin(Math.PI * zp) * fa * smooth(v / 100)); }
      }
    } else if (key === 'absolute_guard') {
      var sx = cx + dir * S * 0.66, sr = S * 0.5 * (0.55 + 0.45 * easeOut((v + 120) / 280)), sa = fa * smooth((v + 120) / 140), bk = smooth((v - 620) / 200), sb = sa * (1 - 0.7 * bk);
      if (layer === 0) {
        var HUE = ['#FF6B8B', '#FFD25A', '#7DFFB0', '#7FE6FF', '#8E9BFF', '#E58BFF'];
        for (j = 0; j < 6; j++) { // 프리즘 빛살 부채
          var pa = (j - 2.5) * 0.17 + dir * 0 + (dir > 0 ? 0 : 3.1416), ps = easeOut((v + 60) / 400);
          c.fillStyle = colorA(HUE[j], 0.14 * sa); c.globalAlpha = 1; c.beginPath(); c.moveTo(sx, cy);
          c.lineTo(sx + Math.cos(pa - 0.07) * w * 0.9 * ps, cy + Math.sin(pa - 0.07) * w * 0.9 * ps); c.lineTo(sx + Math.cos(pa + 0.07) * w * 0.9 * ps, cy + Math.sin(pa + 0.07) * w * 0.9 * ps); c.closePath(); c.fill();
        }
        glow(c, sx, cy, S * 0.9, pal.main, 0.35 * sb);
      } else {
        g = c.createRadialGradient(sx, cy, sr * 0.1, sx, cy, sr); g.addColorStop(0, colorA(pal.hi, 0.04 * sb)); g.addColorStop(1, colorA(pal.main, 0.4 * sb));
        c.fillStyle = g; c.globalAlpha = 1; c.beginPath(); for (i = 0; i < 6; i++) { x = sx + HX[i] * sr; y = cy + HY[i] * sr * 1.1; if (i) c.lineTo(x, y); else c.moveTo(x, y); } c.closePath(); c.fill();
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 3; c.globalAlpha = sb * 0.95; c.stroke();
        for (j = 1; j <= 2; j++) { c.strokeStyle = j === 1 ? pal.hi : pal.acc; c.lineWidth = 1.4; c.globalAlpha = sb * (0.8 - 0.25 * j); c.beginPath(); for (i = 0; i < 6; i++) { x = sx + HX[i] * sr * (1 - 0.28 * j); y = cy + HY[i] * sr * 1.1 * (1 - 0.28 * j); if (i) c.lineTo(x, y); else c.moveTo(x, y); } c.closePath(); c.stroke(); }
        c.globalAlpha = sb * 0.5; c.strokeStyle = pal.hi; c.lineWidth = 1; c.beginPath(); for (i = 0; i < 6; i++) { c.moveTo(sx, cy); c.lineTo(sx + HX[i] * sr, cy + HY[i] * sr * 1.1); } c.stroke();
        var gl = ((v + 200) / 520) % 1.6 - 0.3; // 방패 위를 훑는 반사광
        taper(c, sx - sr * 0.9 + gl * sr * 1.8, cy - sr, sx - sr * 0.9 + gl * sr * 1.8 - sr * 0.5, cy + sr, sr * 0.16, sr * 0.04, '#FFFFFF', 0.5 * sb);
        if (v > 560) { // 방패가 부서지는 순간: 파편 + 충격 + 반짝임
          var bt = (v - 560) / 1000;
          for (i = 0; i < 16; i++) {
            var ba = rnd(i) * 6.283, bs = S * (0.5 + 1.2 * rnd(i + 8)), bx = sx + Math.cos(ba) * bs * bt * 1.3, by = cy + Math.sin(ba) * bs * bt + S * 0.9 * bt * bt, bl2 = S * (0.05 + 0.07 * rnd(i + 5)), br = ba + bt * 6 * (rnd(i + 2) - 0.5);
            c.fillStyle = i % 3 ? pal.hi : pal.main; c.globalAlpha = fa * (1 - clamp(bt * 1.1, 0, 1)); c.beginPath();
            c.moveTo(bx + Math.cos(br) * bl2, by + Math.sin(br) * bl2); c.lineTo(bx + Math.cos(br + 2.3) * bl2 * 0.6, by + Math.sin(br + 2.3) * bl2 * 0.6); c.lineTo(bx + Math.cos(br + 4.1) * bl2 * 0.6, by + Math.sin(br + 4.1) * bl2 * 0.6); c.closePath(); c.fill();
          }
          var sk2 = easeOut((v - 560) / 420); c.strokeStyle = '#FFFFFF'; c.lineWidth = 3 * (1 - sk2) + 0.5; c.globalAlpha = fa * (1 - sk2); c.beginPath(); c.arc(sx, cy, sr * (1 + 1.4 * sk2), 0, 6.283); c.stroke();
          glow(c, sx, cy, sr * 1.5, '#FFFFFF', 0.5 * fa * (1 - sk2));
        }
        for (i = 0; i < 10; i++) spark4(c, sx + Math.cos(i * 0.63 + v / 900) * sr * 1.1, cy + Math.sin(i * 0.63 + v / 900) * sr * 1.2, S * 0.04 * (0.6 + rnd(i + 5)), i % 2 ? pal.acc : '#FFFFFF', Math.max(0, Math.sin((v + i * 90) / 130)) * sa);
      }
    } else if (key === 'aurora_set') {
      var ra = easeOut((u - 380) / 520), aa = fa * smooth((u - 380) / 260);
      if (layer === 0) {
        if (ra > 0.01) { // 하늘에서 드리우는 오로라 커튼
          var G1 = c.createLinearGradient(0, 0, 0, h * 0.78), G2 = c.createLinearGradient(0, 0, 0, h * 0.78);
          G1.addColorStop(0, colorA(pal.main, 0.9)); G1.addColorStop(0.5, colorA(pal.main, 0.25)); G1.addColorStop(1, colorA(pal.main, 0));
          G2.addColorStop(0, colorA(pal.acc, 0.85)); G2.addColorStop(0.45, colorA(pal.acc, 0.2)); G2.addColorStop(1, colorA(pal.acc, 0));
          n = 26; var sw = w / n;
          for (i = 0; i < n; i++) { var fx2 = i / n; if ((dir > 0 ? fx2 : 1 - fx2) > ra) continue; var wv = 0.5 + 0.5 * Math.sin(fx2 * 9 + u / 330 + i * 0.4); c.fillStyle = i % 3 === 1 ? G2 : G1; c.globalAlpha = aa * (0.07 + 0.2 * wv * wv); c.fillRect(i * sw, 0, sw + 1, h * (0.4 + 0.38 * wv)); }
        }
        for (i = 0; i < 20; i++) spark4(c, w * rnd(i + 51), h * 0.5 * rnd(i + 57), S * 0.04 * (0.5 + rnd(i + 3)), i % 2 ? pal.hi : '#FFFFFF', Math.max(0, Math.sin((u + i * 97) / 170)) * aa * 0.9);
      } else {
        var ox = cx, oy = hy + S * 0.04, op = clamp((v - 300) / 650, 0, 1), oe = easeOut(op); // 토스 오브: 손 위에서 차오르다 호를 그리며 날아가요
        var qx = cx + dir * w * 0.6 * oe, qy = hy - Math.sin(Math.PI * oe) * h * 0.1 + oe * h * 0.1;
        for (i = 1; i <= 12; i++) { var po = clamp(op - i * 0.035, 0, 1), pe = easeOut(po), tx = cx + dir * w * 0.6 * pe, ty = hy - Math.sin(Math.PI * pe) * h * 0.1 + pe * h * 0.1; if (op > 0 && po > 0) glow(c, tx, ty + (rnd(i + 5) - 0.5) * S * 0.05, S * 0.07 * (1 - i / 14), i % 2 ? pal.acc : pal.main, fa * (1 - i / 13) * 0.9); }
        var os = fa * smooth((v + 100) / 180) * (1 - smooth((v - 1000) / 250));
        glow(c, qx, qy, S * (0.22 + 0.06 * Math.sin(v / 80)), pal.main, os); glow(c, qx, qy, S * 0.1, '#FFFFFF', os);
        for (j = 0; j < 3; j++) { var oa = v / 240 + j * 2.094; glow(c, qx + Math.cos(oa) * S * 0.2, qy + Math.sin(oa) * S * 0.08, S * 0.04, j % 2 ? pal.hi : pal.acc, os); }
        lightPillar(c, cx, h * 1.02 - S * 0.7, S * 0.5, S * 0.7, pal.main, 0.5 * fa * smooth((v + 60) / 160) * (1 - smooth((v - 500) / 300)));
        spark4(c, qx, qy, S * 0.22, '#FFFFFF', os * 0.8);
      }
    } else if (key === 'tidal_dig') {
      var wp = easeOut((u - 420) / 640), wa = fa * smooth((u - 420) / 200);
      if (layer === 0) {
        if (wp > 0.01) { // 높게 말려 오는 파도 마루
          var cxw = w * (dir > 0 ? wp * 1.15 - 0.1 : 1 - wp * 1.15 + 0.1), sgm = w * 0.2;
          g = c.createLinearGradient(0, h * 0.3, 0, h); g.addColorStop(0, colorA(pal.hi, 0.5 * wa)); g.addColorStop(0.25, colorA(pal.main, 0.4 * wa)); g.addColorStop(1, colorA(pal.acc, 0.18 * wa));
          c.fillStyle = g; c.globalAlpha = 1; c.beginPath(); c.moveTo(dir > 0 ? 0 : w, h); n = 30;
          for (i = 0; i <= n; i++) { x = dir > 0 ? w * i / n : w * (1 - i / n); var bp = Math.exp(-Math.pow((x - cxw) / sgm, 2)), ahead = (x - cxw) * dir > 0 ? 0 : 1; y = h * (0.78 - 0.4 * bp * (0.6 + 0.4 * ahead)) + h * 0.02 * Math.sin(x / w * 18 - u / 150); c.lineTo(x, y); }
          c.lineTo(dir > 0 ? w : 0, h); c.closePath(); c.fill();
          c.strokeStyle = '#FFFFFF'; c.lineWidth = 2; c.globalAlpha = wa * 0.7; c.beginPath();
          for (i = 0; i <= n; i++) { x = dir > 0 ? w * i / n : w * (1 - i / n); var bp2 = Math.exp(-Math.pow((x - cxw) / sgm, 2)); y = h * (0.78 - 0.4 * bp2 * 0.8) + h * 0.02 * Math.sin(x / w * 18 - u / 150) - 2; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
          c.stroke();
          for (i = 0; i < 22; i++) { var dt = (u - 500 - rnd(i + 3) * 200) / 1000, dx2 = cxw + (rnd(i) - 0.5) * sgm * 1.6 + dir * 60 * dt, dy2 = h * 0.4 + (rnd(i + 8) * h * 0.1) - (260 - 520 * dt) * dt; if (dt < 0) continue; glow(c, dx2, dy2, S * 0.03 * (0.6 + rnd(i + 6)), i % 2 ? '#FFFFFF' : pal.acc, wa * Math.max(0, 1 - dt * 1.4)); }
        }
      } else {
        var gy3 = h * 0.985; // 발밑 물 왕관
        for (i = 0; i < 14; i++) {
          var ang = Math.PI + (i + 0.5) / 14 * Math.PI, cr2 = easeOut((v - Math.abs(i - 7) * 14) / 380); if (cr2 <= 0) continue;
          var ex = cx + Math.cos(ang) * S * 0.42 * (0.4 + 0.6 * cr2), ey = gy3 + Math.sin(ang) * S * 0.06, th = S * (0.12 + 0.2 * rnd(i + 4)) * cr2 * (1 - smooth((v - 500) / 500));
          taper(c, ex + Math.cos(ang) * 0.1, ey - th, ex, ey, 1, S * 0.05, i % 2 ? pal.hi : pal.acc, 0.8 * fa);
        }
        for (i = 0; i < 10; i++) { var bp3 = (v * 0.0006 + rnd(i + 20)) % 1; c.strokeStyle = pal.hi; c.lineWidth = 1; c.globalAlpha = fa * 0.7 * Math.sin(Math.PI * bp3) * wa; c.beginPath(); c.arc(cx + (rnd(i) - 0.5) * S * 0.9, gy3 - bp3 * S * 0.9, S * 0.025 * (0.6 + rnd(i + 2)), 0, 6.283); c.stroke(); }
      }
    } else if (key === 'comet_spike') {
      var cp2 = easeOut(v / 650);
      if (layer === 0) {
        var sa2 = fa * smooth((v + 60) / 160);
        glow(c, cx, cy - S * 0.1, S * 1.3, pal.main, 0.3 * sa2); glow(c, cx, cy - S * 0.1, S * 0.6, pal.hi, 0.25 * sa2);
        c.fillStyle = colorA(pal.acc, 0.1 * sa2); c.globalAlpha = 1; c.beginPath();
        for (i = 0; i < 12; i++) { var ra2 = -v / 1400 * dir + i * 0.5236, rw = 0.06; c.moveTo(cx, cy); c.lineTo(cx + Math.cos(ra2 - rw) * w, cy + Math.sin(ra2 - rw) * w); c.lineTo(cx + Math.cos(ra2 + rw) * w, cy + Math.sin(ra2 + rw) * w); c.closePath(); }
        c.fill();
        for (i = 0; i < 20; i++) { var ep = (v * 0.0007 + rnd(i + 40)) % 1; glow(c, cx + (rnd(i) - 0.5) * w * 0.5 - dir * ep * S * 0.3, cy + S * 0.4 - ep * S * 1.4, S * 0.03 * (0.5 + rnd(i + 2)), i % 3 ? pal.main : pal.hi, sa2 * Math.sin(Math.PI * ep) * 0.9); }
      } else {
        var fhx = w * (dir > 0 ? 1.04 : -0.04), fhy = h * 0.92;
        for (j = 1; j <= 2; j++) { // 뒤따르는 작은 혜성 두 개
          var cq = easeOut((v - j * 90) / 650), sx3 = cx + dir * S * 0.2 + (fhx - (cx + dir * S * 0.2)) * cq + dir * j * S * 0.35, sy3 = h * 0.02 + (fhy - h * 0.02) * cq - j * S * 0.2, ta3 = fa * smooth((v - j * 90) / 80) * (1 - smooth((v - 560) / 400));
          if (ta3 > 0.01) { var dl = Math.hypot(fhx - cx, fhy - h * 0.02) || 1; taper(c, sx3, sy3, sx3 - (fhx - cx) / dl * S * 0.9, sy3 - (fhy - h * 0.02) / dl * S * 0.9, S * 0.1, 1, j === 1 ? pal.main : pal.acc, 0.7 * ta3); glow(c, sx3, sy3, S * 0.2, pal.hi, 0.8 * ta3); }
        }
        if (v > 520) { // 착탄: 열기 고리 + 불꽃 빛살
          var ik = easeOut((v - 520) / 520), ia = fa * (1 - ik);
          c.strokeStyle = pal.main; c.lineWidth = 3 * (1 - ik) + 0.6; c.globalAlpha = ia; c.beginPath(); c.ellipse(fhx - dir * w * 0.05, fhy, S * (0.15 + 1.2 * ik), S * (0.04 + 0.28 * ik), 0, 0, 6.283); c.stroke();
          c.strokeStyle = pal.hi; c.lineWidth = 1.2; c.beginPath(); for (i = 0; i < 12; i++) ray(c, fhx - dir * w * 0.05, fhy, -3.1416 * rnd(i + 5), S * 0.1 * ik, S * (0.2 + 0.8 * ik * (0.5 + rnd(i)))); c.stroke();
          glow(c, fhx - dir * w * 0.05, fhy, S * (0.5 + 0.5 * ik), pal.acc, 0.7 * ia);
        }
        c.globalAlpha = 1; spark4(c, hx, hy + S * 0.1, S * 0.2, pal.hi, fa * smooth((v + 40) / 80) * (1 - smooth((v - 300) / 400)));
      }
    } else if (key === 'cannon') {
      var mx = cx + dir * S * 0.46, my = cy + S * 0.02;
      if (layer === 1) {
        for (j = 0; j < 3; j++) { // (12/13) 발사 순간 렌즈 플레어 총구 섬광 + 연기 고리
          var pv = v - j * 210; if (pv < 0 || pv > 520) continue;
          var pk3 = pv / 520, sr2 = S * (0.55 - 0.15 * pk3) * (1 - pk3 * 0.6), sa3 = fa * (1 - pk3);
          muzzleFlash(c, mx, my, sr2 * 0.8, dir, j % 2 ? pal.acc : pal.main, pal.hi, sa3 * 0.9, j * 7);
          c.strokeStyle = pal.main; c.lineWidth = 2.2 * (1 - pk3) + 0.5; c.globalAlpha = sa3 * 0.6; c.beginPath(); c.arc(mx + dir * S * 0.1 * pk3, my, S * (0.15 + 0.7 * easeOut(pk3)), 0, 6.283); c.stroke();
        }
        for (i = 0; i < 9; i++) { // 튀어 오르는 탄피
          var ct = (v - (i % 3) * 210 - 40) / 800; if (ct < 0 || ct > 1) continue;
          var cxx = cx + dir * S * 0.12 - dir * S * 0.5 * ct * (0.5 + rnd(i)), cyy = my - S * 0.1 - (S * 0.9 * ct - S * 1.4 * ct * ct) * (0.7 + 0.5 * rnd(i + 3)), crot = ct * 12 + i;
          c.fillStyle = pal.acc; c.globalAlpha = fa * (1 - ct); c.save(); c.translate(cxx, cyy); c.rotate(crot); c.fillRect(-S * 0.011, -S * 0.026, S * 0.022, S * 0.052); c.restore();
        }
      } else {
        for (i = 0; i < 6; i++) { var hy4 = my + (rnd(i + 50) - 0.5) * S * 0.7, hl = w * (0.2 + 0.3 * rnd(i + 55)), hp = ((v / 500 + rnd(i + 60)) % 1); if (v < 0) break; taper(c, mx + dir * (S * 0.3 + hp * w * 0.8), hy4, mx + dir * (S * 0.3 + hp * w * 0.8) - dir * hl, hy4, 2.4, 0.4, i % 2 ? pal.hi : pal.main, 0.5 * fa * Math.sin(Math.PI * hp)); }
      }
    } else if (key === 'wall') {
      var wx = cx + dir * S * 0.58, wl2 = wx, wr = easeOut((v + 60) / 300);
      if (layer === 0) {
        for (i = 0; i < 26; i++) { var sp2 = clamp((v - 100 - rnd(i + 3) * 120) / 700, 0, 1), sg = sp2 > 0 && sp2 < 1; if (!sg) continue; glow(c, wx + (rnd(i) - 0.5) * S * 1.1 + (rnd(i + 9) - 0.5) * S * 1.6 * sp2, h * 0.98 - (S * 1.5 * sp2 * (rnd(i + 6) + 0.2) - S * 2.2 * sp2 * sp2), S * 0.03 * (1 - sp2 * 0.5), i % 3 ? pal.acc : '#FFFFFF', fa * (1 - sp2)); }
      } else {
        if (wr > 0.02) {
          for (j = 0; j < 4; j++) { // 위쪽 화살표(쉐브론) 올라가는 표식
            var cp3 = (v / 600 + j * 0.25) % 1, cyv = h * (0.95 - cp3 * 0.8); c.strokeStyle = pal.hi; c.lineWidth = 2; c.globalAlpha = fa * Math.sin(Math.PI * cp3) * 0.7 * wr; c.beginPath();
            c.moveTo(wx - S * 0.1, cyv + S * 0.05); c.lineTo(wx, cyv - S * 0.04); c.lineTo(wx + S * 0.1, cyv + S * 0.05); c.stroke();
          }
          var em = fa * smooth((v + 60) / 140), er = S * 0.2; // 방패 문양
          c.strokeStyle = '#FFFFFF'; c.lineWidth = 2.4; c.globalAlpha = em * 0.9; c.beginPath(); c.moveTo(wx - er, h * 0.42 - er * 0.7); c.lineTo(wx + er, h * 0.42 - er * 0.7); c.lineTo(wx + er, h * 0.42 + er * 0.2); c.quadraticCurveTo(wx + er, h * 0.42 + er * 0.9, wx, h * 0.42 + er * 1.25); c.quadraticCurveTo(wx - er, h * 0.42 + er * 0.9, wx - er, h * 0.42 + er * 0.2); c.closePath(); c.stroke();
          c.lineWidth = 1; c.strokeStyle = pal.acc; c.globalAlpha = em * 0.7; c.beginPath(); c.moveTo(wx, h * 0.42 - er * 0.7); c.lineTo(wx, h * 0.42 + er * 1.25); c.moveTo(wx - er, h * 0.42); c.lineTo(wx + er, h * 0.42); c.stroke();
          glow(c, wx, h * 0.42, S * 0.3, pal.main, 0.4 * em);
          for (j = 0; j < 3; j++) { // 위에서 떨어져 쾅 박히는 판
            var pd = (v - 40 - j * 90) / 220; if (pd < 0 || pd > 1) continue; var py2 = -h * 0.2 + (h * 0.04 + h * 0.2) * easeOut(pd * pd) * 1; taper(c, wx + (j - 1) * S * 0.4, py2 + S * 0.5, wx + (j - 1) * S * 0.4, py2, S * 0.3, S * 0.02, pal.hi, 0.5 * (1 - pd) * fa);
          }
          if (v > 520) { // 금이 가며 번지는 충격
            var ck = easeOut((v - 520) / 400);
            c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.6; c.globalAlpha = fa * (1 - smooth((v - 900) / 300)) * 0.9;
            for (i = 0; i < 6; i++) bolt(c, wx, h * 0.45, wx + Math.cos(i * 1.047 + 0.3) * S * 0.9 * ck, h * 0.45 + Math.sin(i * 1.047 + 0.3) * S * 0.9 * ck, i * 5 + 2, S * 0.06, 7);
          }
        }
      }
    } else if (key === 'hunt_set') {
      var tx = w * (dir > 0 ? 0.76 : 0.24), ty = h * 0.42, lk = easeOut((v - 40) / 340);
      if (layer === 0) {
        g = c.createRadialGradient(tx, ty, 0, tx, ty, S * 0.7); g.addColorStop(0, colorA(pal.main, 0.35 * fa * lk)); g.addColorStop(1, colorA(pal.main, 0));
        c.fillStyle = g; c.globalAlpha = 1; c.beginPath(); c.moveTo(tx, ty); var sw0 = u / 260; c.arc(tx, ty, S * 0.7, sw0, sw0 + 1.1); c.closePath(); c.fill(); // 레이더 스윕
        c.strokeStyle = pal.main; c.lineWidth = 1; c.globalAlpha = 0.3 * fa * lk; c.beginPath(); c.moveTo(0, ty); c.lineTo(w, ty); c.moveTo(tx, 0); c.lineTo(tx, h); c.stroke(); // 화면을 가르는 십자선
      } else {
        for (j = 0; j < 3; j++) { var pr = easeOut((v - 120 - j * 140) / 520); if (pr > 0 && pr < 1) { c.strokeStyle = j % 2 ? pal.hi : pal.main; c.lineWidth = 2 * (1 - pr) + 0.5; c.globalAlpha = fa * (1 - pr); c.beginPath(); c.arc(tx, ty, S * (0.1 + 1.0 * pr), 0, 6.283); c.stroke(); } }
        if (v > 380) { var hk = easeOut((v - 380) / 260), hs2 = fa * (1 - smooth((v - 700) / 300)); for (j = -1; j <= 1; j += 2) taper(c, tx + j * S * 0.5 * hk, ty - j * S * 0.5 * hk, tx - j * S * 0.5 * hk, ty + j * S * 0.5 * hk, S * 0.05, 1, pal.hi, 0.9 * hs2); } // 락온 확정 사선
        for (i = 0; i < 14; i++) { var rp2 = (v * 0.0008 + rnd(i + 20)) % 1; glow(c, tx + (rnd(i) - 0.5) * S * 1.3, ty - S * 0.3 + rp2 * S * 1.1, S * 0.03, i % 2 ? pal.acc : pal.main, fa * lk * Math.sin(Math.PI * rp2) * 0.8); }
      }
    } else if (key === 'iron_wall_dig') {
      var gy4 = h * 0.965;
      if (layer === 0) {
        var df = fa * smooth((v + 40) / 120);
        for (i = 0; i < 40; i++) { // 용접 불꽃 분수
          var sp3 = clamp((v - 10 - rnd(i + 3) * 160) / 760, 0, 1); if (sp3 <= 0 || sp3 >= 1) continue;
          var sa5 = -1.5708 + (rnd(i) - 0.5) * 2.2, ss = S * (0.9 + 1.4 * rnd(i + 8)), spx = cx + dir * S * 0.15 + Math.cos(sa5) * ss * sp3, spy = gy4 + Math.sin(sa5) * ss * sp3 + S * 1.5 * sp3 * sp3, vvx = Math.cos(sa5) * ss, vvy = Math.sin(sa5) * ss + S * 3 * sp3;
          taper(c, spx, spy, spx - vvx * 0.035, spy - vvy * 0.035, 3, 0.4, i % 3 ? pal.acc : '#FFFFFF', fa * (1 - sp3));
        }
        glow(c, cx, gy4, S * 1.1, pal.acc, 0.3 * df);
      } else {
        for (j = 0; j < 2; j++) { var ar = easeOut((v - j * 120) / 560); if (ar > 0 && ar < 1) { c.strokeStyle = j ? pal.hi : pal.acc; c.lineWidth = 4 * (1 - ar) + 0.6; c.globalAlpha = fa * (1 - ar); c.beginPath(); c.ellipse(cx, gy4, S * (0.2 + 1.7 * ar), S * (0.03 + 0.2 * ar), 0, 0, 6.283); c.stroke(); } }
        c.strokeStyle = pal.acc; c.lineWidth = 1.4; c.globalAlpha = fa * 0.7 * smooth(v / 140); for (i = 0; i < 4; i++) bolt(c, cx + Math.cos(2.7 + i * 0.5) * S * 0.5, h * 1.0 + Math.sin(2.7 + i * 0.5) * S * 0.7, cx + Math.cos(3.0 + i * 0.5) * S * 0.62, h * 1.0 + Math.sin(3.0 + i * 0.5) * S * 0.8, fl + i * 4, S * 0.05, 5); // 돔을 타고 흐르는 호
      }
    } else if (key === 'hunt_exec') {
      var tgx = w * (dir > 0 ? 0.9 : 0.1), tgy = h * 0.96;
      if (layer === 0) {
        var vb = fa * (0.5 + 0.5 * Math.sin(u / 85)) * smooth((v + 40) / 120) * (1 - smooth((v - 700) / 300));
        g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75); g.addColorStop(0, colorA(pal.main, 0)); g.addColorStop(1, colorA(pal.main, 0.55 * vb));
        c.fillStyle = g; c.globalAlpha = 1; c.fillRect(0, 0, w, h); // 붉게 맥동하는 가장자리
      } else {
        var s2b = easeOut((v - 330) / 230), s2c = fa * (1 - smooth((v - 650) / 350)), fx3 = w * (dir > 0 ? 0.92 : 0.08), fy3 = h * 0.04; // 반대편에서 교차하는 두 번째 발톱 베기
        if (s2b > 0.01 && s2c > 0.01) {
          for (j = -1; j <= 1; j++) { var o2 = j * S * 0.1; taper(c, fx3 + (tgx - fx3) * s2b + o2 * dir, fy3 + (tgy - fy3) * s2b + o2 * 0.3, fx3 + o2 * dir, fy3 + o2 * 0.3, j ? S * 0.06 : S * 0.17, 1, j ? pal.acc : pal.main, 0.85 * s2c); }
          glow(c, fx3 + (tgx - fx3) * s2b, fy3 + (tgy - fy3) * s2b, S * 0.3, pal.acc, s2c);
        }
        if (v > 260 && v < 360) { var lf = 1 - (v - 260) / 100; taper(c, w * (dir > 0 ? 0.08 : 0.92), h * 0.04, tgx, tgy, 5, 5, '#FFFFFF', 0.9 * lf * fa); } // 화면을 가르는 흰 사선(한 프레임 잔광)
        for (i = 0; i < 24; i++) { var pp = (v * 0.0007 + rnd(i + 70)) % 1; glow(c, tgx - dir * rnd(i) * w * 0.4 + Math.sin(pp * 8 + i) * S * 0.1, h * 0.1 + pp * h * 0.85, S * 0.03 * (0.5 + rnd(i + 3)), i % 2 ? pal.acc : pal.main, fa * Math.sin(Math.PI * pp) * smooth((v - 200) / 120) * 0.9); }
        if (v > 540) { var kb = easeOut((v - 540) / 360); spark4(c, tgx, tgy, S * 0.5 * (1 - kb * 0.4), '#FFFFFF', fa * (1 - kb) * 0.9); }
      }
    }
  };

  Renderer.prototype.drawCutscene = function (cs) {
    if (cs.c.key === 'dokkaebi') { this.drawDokkaebiCutscene(cs); return; }
    if (cs.c.key === 'cosmos') { var me = this; if (root.CourtCosmic) this.safeFx(function () { root.CourtCosmic.cutscene(me, cs); }); return; } // (v27) 코스믹 코트 단계 상승
    if (cs.c.key === 'whale' || cs.c.key === 'shark_fish') { var ocean = this; if (root.CourtOcean) this.safeFx(function () { root.CourtOcean.cutscene(ocean, cs); }); return; }
    var c = this.ctx, w = this.w, h = this.h, u = cs.u, k = cs.c, dir = k.team === 0 ? 1 : -1, pal = SK_PAL[k.key] || SK_PAL.hunter, key = CS_ALIAS[k.key] || k.key;
    var env = smooth(u / 260) * (1 - smooth((u - 1320) / 380)); if (env <= 0.002) return;
    var en = SKILL_EN[k.key] || SKILL_EN[key] || '', ko = k.label || '', i, a, g;
    var pk = u - CS_PEAK, fd = smooth((u - CS_FADE) / 450), fa = 1 - fd; // 피크 이후 시간, 페이드 진행
    var peakE = smooth((u - 440) / 120) * (1 - smooth((u - 1180) / 320)); // 피크 강도(색보정·후광)
    // ⓪ 타격 박자 화면 흔들림: 이미 그려진 코트를 몇 px 밀어 다시 찍어요(캐논은 2번 끊어서)
    var shA = 0, shk = CS_SHAKE[key] || 4;
    if (pk >= 0 && pk < 700) { if (key === 'cannon') { for (i = 0; i < 2; i++) { var sv = pk - i * 210; if (sv >= 0 && sv < 170) shA = Math.max(shA, shk * (1 - sv / 170) * (1 - sv / 170)); } } else if (pk < 320) shA = shk * Math.pow(1 - pk / 320, 2); }
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (shA > 0.3) { var fl2 = Math.floor(u / 30); c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(this.canvas, Math.round((rnd(fl2) * 2 - 1) * shA * this.dpr), Math.round((rnd(fl2 + 7) * 2 - 1) * shA * this.dpr)); c.restore(); }
    // 제로 템포: 배경에서 색이 빠져요(채도 제거) — 시간이 멈춘 느낌
    if (key === 'zero_tempo') { var ds = smooth((u - 200) / 260) * (1 - smooth((u - 1250) / 400)); if (ds > 0.01) { c.globalCompositeOperation = 'saturation'; c.fillStyle = 'rgba(128,128,128,' + (0.9 * ds).toFixed(3) + ')'; c.fillRect(0, 0, w, h); c.globalCompositeOperation = 'source-over'; } }
    // ① 어둡게(스킬 색으로 살짝 물든 어둠) + 피크 색보정/비네트 + 섬광
    c.fillStyle = darkTint(pal.main, 0.1).replace('rgb(', 'rgba(').replace(')', ',' + (0.66 * env).toFixed(3) + ')'); c.fillRect(0, 0, w, h);
    if (pk > -20 && pk < 130) { c.fillStyle = 'rgba(255,255,255,' + (0.55 * (1 - clamp((pk + 20) / 150, 0, 1)) * smooth((pk + 20) / 30)).toFixed(3) + ')'; c.fillRect(0, 0, w, h); }
    // 선수 실루엣: 발동 쪽에서 밀려 들어오고, 페이드 구간엔 앞으로 쏠리며 잔상 꼬리를 남겨요
    var S = h * 0.92, cx = w * (dir > 0 ? 0.2 : 0.8) - dir * w * 0.09 * (1 - easeOut(u / 520)) + dir * w * 0.02 * (u / CS_LEN) + dir * w * 0.07 * fd;
    var cy = h * 1.02 - S * 0.58, gEnv = smooth(u / 260) * (1 - smooth((u - 1450) / 250));
    var LN = CS_LEAN[key] || [0, 0], crouch = u < CS_PEAK ? Math.sin(Math.PI * clamp(u / CS_PEAK, 0, 1)) * 0.035 : 0, leanK = easeOut((u - 380) / 260), dyA = (LN[1] * leanK + crouch - 0.02 * (1 - smooth(pk / 420)) * (pk > 0 ? 1 : 0)) * h, rotA = LN[0] * leanK * dir;
    var bustF = function (self, cxo, ol) { c.save(); c.translate(cxo, h * 1.02 + dyA); c.rotate(rotA); c.translate(-cxo, -h * 1.02); self.bust(c, cxo, h * 1.02 + (ol ? S * 0.012 : 0), ol ? S * 1.025 : S, dir, key); c.restore(); };
    c.save(); c.globalCompositeOperation = 'lighter';
    // 후광 빛살(실루엣 가슴에서 사방으로 천천히 도는 넓은 빛살)
    if (peakE > 0.01) {
      var RR = Math.max(w, h) * 0.95, rt = u / 2400 * dir;
      c.beginPath(); for (i = 0; i < 14; i++) { var a0 = rt + i * 0.4488, aw = 0.045 + 0.03 * rnd(i); c.moveTo(cx, cy); c.lineTo(cx + Math.cos(a0 - aw) * RR, cy + Math.sin(a0 - aw) * RR); c.lineTo(cx + Math.cos(a0 + aw) * RR, cy + Math.sin(a0 + aw) * RR); c.closePath(); }
      g = c.createRadialGradient(cx, cy, S * 0.1, cx, cy, RR * 0.8); g.addColorStop(0, colorA(pal.hi, 0.34 * peakE * fa)); g.addColorStop(0.4, colorA(pal.main, 0.12 * peakE * fa)); g.addColorStop(1, colorA(pal.main, 0));
      c.fillStyle = g; c.globalAlpha = 1; c.fill();
      c.fillStyle = colorA(pal.main, 0.045 * peakE); c.fillRect(0, 0, w, h); // 화면 전체 색보정(스킬 색 한 겹)
    }
    this.csSig(c, key, 0, u, cx, cy, S, dir, fa, pal);
    this.csFlair(c, key, 0, u, cx, cy, S, dir, fa, pal);
    c.restore(); // 비네트(가장자리를 스킬 색 어둠으로 눌러 가운데를 띄워요): 가산 빛 위에 덮어요
    if (peakE > 0.01) {
      g = c.createRadialGradient(w * 0.5, h * 0.52, Math.min(w, h) * 0.25, w * 0.5, h * 0.52, Math.max(w, h) * 0.66);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, darkTint(pal.acc, 0.3).replace('rgb(', 'rgba(').replace(')', ',' + (0.78 * peakE).toFixed(3) + ')'));
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    }
    c.save(); c.globalCompositeOperation = 'lighter';
    for (i = 6; i >= 1; i--) { c.globalAlpha = gEnv * (i === 1 ? 0.22 : 0.15 / (i - 0.5)); c.fillStyle = c.strokeStyle = i % 2 ? pal.main : pal.acc; bustF(this, cx - dir * (w * 0.03 * i + w * 0.07 * i * fd + w * 0.02 * i * clamp(pk / 300, 0, 1)), 0); }
    c.restore();
    // 윤곽 빛(shadowBlur 대신 살짝 큰 실루엣을 옅게 한 번 더)
    c.globalAlpha = env * (0.5 + 0.35 * smooth(pk / 120) * fa); c.fillStyle = c.strokeStyle = pal.hi;
    bustF(this, cx, true);
    c.globalAlpha = env * 0.96; c.fillStyle = c.strokeStyle = '#070B15';
    bustF(this, cx, 0);
    c.globalAlpha = 1;
    c.save(); c.globalCompositeOperation = 'lighter';
    // 림 라이트: 피크에서 실루엣 윤곽을 따라 스킬 색 빛이 번쩍
    if (peakE > 0.01) { c.globalAlpha = 0.5 * peakE * fa; c.strokeStyle = pal.main; c.lineWidth = 2.4; c.save(); c.translate(cx, h * 1.02 + dyA); c.rotate(rotA); c.translate(-cx, -h * 1.02); c.beginPath(); c.ellipse(cx, h * 1.02 - 0.8 * S, 0.092 * S, 0.108 * S, 0, 0, 6.283); c.stroke(); c.restore(); }
    // 빌드업: 사방의 빛이 가슴으로 모여들며 커지고, 피크에서 폭발
    if (u < CS_PEAK + 40) {
      var gk = smooth(u / CS_PEAK);
      glow(c, cx, cy, S * (0.08 + 0.5 * gk), pal.main, 0.5 + 0.4 * gk); glow(c, cx, cy, S * (0.03 + 0.14 * gk), '#FFFFFF', gk);
      for (i = 0; i < 30; i++) {
        var gp = clamp((u - rnd(i + 7) * 200) / 380, 0, 1), an0 = rnd(i) * 6.283, r0 = S * (0.5 + 0.7 * rnd(i + 3)), rr = r0 * (1 - gp * gp);
        var gxx = cx + Math.cos(an0) * rr * 1.1, gyy = cy + Math.sin(an0) * rr * 0.9;
        glow(c, gxx, gyy, S * (0.025 + 0.03 * rnd(i + 5)), i % 3 ? pal.main : pal.hi, Math.sin(Math.PI * gp) * 0.95);
        if (i % 4 === 0 && gp > 0.05 && gp < 0.95) taper(c, gxx, gyy, gxx + Math.cos(an0) * S * 0.12 * (1 - gp), gyy + Math.sin(an0) * S * 0.1 * (1 - gp), 2.4, 0.4, pal.hi, 0.7 * Math.sin(Math.PI * gp));
      }
      c.globalAlpha = 0.5 * gk * (1 - smooth((u - CS_PEAK) / 40)); c.strokeStyle = pal.hi; c.lineWidth = 1; c.beginPath();
      for (i = 0; i < 14; i++) ray(c, cx, cy, i * 0.4488 + 0.3, S * (0.9 - 0.7 * gk), S * (1.0 - 0.6 * gk)); c.stroke();
      if (u > 200) groundGlyph(c, cx, h * 0.985, S * (0.3 + 0.7 * gk), u / 500, 5, pal.main, pal.hi, gk * 0.9); // 발밑에 차오르는 마법진
    }
    // 피크의 폭발: 고리 3겹 + 방사 빛살 + 꼬리 달린 불똥 + 별 반짝임
    if (pk > 0 && pk < 800) {
      var bk = easeOut(pk / 460), ba = 1 - clamp(pk / 800, 0, 1), ps;
      c.globalAlpha = ba * 0.9; c.strokeStyle = pal.hi; c.lineWidth = 2.6 * ba + 0.6; c.beginPath(); c.arc(cx, cy, S * (0.1 + 0.9 * bk), 0, 6.3); c.stroke();
      c.globalAlpha = ba * 0.6; c.strokeStyle = pal.main; c.lineWidth = 1.6; c.beginPath(); c.arc(cx, cy, S * (0.05 + 1.3 * bk), 0, 6.3); c.stroke();
      c.globalAlpha = ba * 0.4; c.strokeStyle = pal.acc; c.lineWidth = 1; c.beginPath(); c.arc(cx, cy, S * (0.02 + 1.7 * easeOut(pk / 620)), 0, 6.3); c.stroke();
      c.globalAlpha = ba * 0.85; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; c.beginPath();
      for (i = 0; i < 16; i++) ray(c, cx, cy, i * 0.3927 + rnd(i) * 0.3, S * (0.15 + 0.5 * bk), S * (0.3 + 1.2 * bk * (0.6 + 0.4 * rnd(i + 2)))); c.stroke();
      for (i = 0; i < 34; i++) {
        var pa = rnd(i + 11) * 6.283, pdist = S * (0.2 + 1.3 * rnd(i + 13)) * (1 - Math.exp(-pk / 300)), pxx = cx + Math.cos(pa) * pdist * 1.2, pyy = cy + Math.sin(pa) * pdist * 0.9 + pk * pk * S * 0.0000006;
        glow(c, pxx, pyy, S * (0.02 + 0.03 * rnd(i + 17)) * (1.1 - bk * 0.5), i % 2 ? pal.main : pal.acc, ba);
        if (i % 3 === 0) taper(c, pxx, pyy, pxx - Math.cos(pa) * S * 0.16 * ba, pyy - Math.sin(pa) * S * 0.14 * ba, 2.6, 0.4, pal.hi, 0.9 * ba);
        if (i % 5 === 0) spark4(c, pxx, pyy, S * 0.05 * (0.6 + rnd(i + 3)), '#FFFFFF', ba * Math.max(0, Math.sin(pk / 60 + i)));
      }
    }
    this.csSig(c, key, 1, u, cx, cy, S, dir, fa, pal);
    this.csFlair(c, key, 1, u, cx, cy, S, dir, fa, pal);
    // 속도선: 가운데를 향해 모여드는 가는 빛줄(피크 직후)
    if (pk > -40 && pk < 560) {
      var sl = Math.sin(Math.PI * clamp((pk + 40) / 600, 0, 1)) * fa, scx = w * 0.5 + dir * w * 0.06, scy = h * 0.5, R0 = Math.max(w, h);
      for (i = 0; i < 26; i++) {
        var an = i * 0.2417 + rnd(i) * 0.12, r1 = R0 * (0.62 + 0.18 * rnd(i + 3)) - pk * 0.35 * (0.5 + rnd(i + 9)), ln = R0 * (0.08 + 0.12 * rnd(i + 5));
        taper(c, scx + Math.cos(an) * (r1 + ln), scy + Math.sin(an) * (r1 + ln) * 0.8, scx + Math.cos(an) * r1, scy + Math.sin(an) * r1 * 0.8, 3, 0.4, i % 3 ? pal.hi : pal.main, 0.55 * sl);
      }
    }
    c.restore();
    // ② 사선 빛 띠: 피크에서 발동 쪽 → 반대쪽으로 한 번 스침(가산 합성) + 가는 보조선
    var u2 = u - 480, p = easeOut(u2 / 640), band = Math.sin(Math.PI * clamp(u2 / 700, 0, 1));
    if (band > 0.01) {
      var bw = w * 0.22, bx = (dir > 0 ? -0.25 : 1.25) * w + (dir > 0 ? 1.5 : -1.5) * w * p, sk = h * 0.32 * dir;
      c.save(); c.globalCompositeOperation = 'lighter';
      [[bw, 0.8, pal.hi], [bw * 0.12, 1, '#FFFFFF'], [bw * 0.05, 0.9, pal.main], [bw * 0.3, 0.45, pal.acc]].forEach(function (b, j) {
        var off = j === 2 ? bw * 0.5 * dir : j === 3 ? -bw * 0.55 * dir : 0, x0 = bx + off - b[0] / 2, gg = c.createLinearGradient(x0, 0, x0 + b[0], 0);
        gg.addColorStop(0, colorA(b[2], 0)); gg.addColorStop(0.5, colorA(b[2], b[1] * band)); gg.addColorStop(1, colorA(b[2], 0));
        c.fillStyle = gg; c.beginPath(); c.moveTo(x0 + sk, 0); c.lineTo(x0 + b[0] + sk, 0); c.lineTo(x0 + b[0] - sk, h); c.lineTo(x0 - sk, h); c.closePath(); c.fill();
      });
      c.restore();
    }
    // 레터박스: 빌드업에 커지고 ③ 페이드에서 걷혀요 + 안쪽 가장자리의 스킬 색 빛줄
    var bar = h * 0.1 * smooth(u / 440) * (1 - smooth((u - 1300) / 400));
    c.fillStyle = '#000'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    if (bar > 2) { c.fillStyle = colorA(pal.main, 0.85 * env); c.fillRect(0, bar - 1.5, w, 1.5); c.fillRect(0, h - bar, w, 1.5); var sc2 = ((u / 700) % 1) * w * 1.3 - w * 0.15; c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = colorA('#FFFFFF', 0.7 * env); c.fillRect(sc2, bar - 1.5, w * 0.12, 1.5); c.fillRect(w - sc2 - w * 0.12, h - bar, w * 0.12, 1.5); c.restore(); }
    // 이름: 글자가 하나씩 베어 들어오고(색수차 + 사선 섬광) 제자리에서 반짝여요. 영문은 굵게 기울여서, 한글은 아래에 작게. 상자 없음.
    var nu = u - CS_PEAK + 40, na = smooth(nu / 110) * (1 - smooth((u - 1350) / 300));
    if (na > 0.01) {
      var fs = Math.round(Math.min(h * 0.3, 124)), tx = w * 0.5 + dir * w * 0.05, ty = h * 0.5;
      font(c, fs, 900); spaced(c, fs * 0.05);
      var tw0 = c.measureText(en).width;
      if (tw0 > w * 0.76) { fs = Math.round(fs * w * 0.76 / tw0); }
      spaced(c, 0);
      var spr = titleSprite(en, fs, pal, this.dpr), ux = fs * 0.62, lw = Math.max(2, fs * 0.04), tw = spr ? spr.tw : tw0, N = en.length, m = fs * 0.1;
      c.save(); c.globalAlpha = 1;
      if (spr) {
        for (i = 0; i < N; i++) {
          var ord = dir > 0 ? i : N - 1 - i, lu = nu - ord * Math.min(24, 300 / N); if (lu <= 0) continue;
          var kk = easeOut(lu / 300), lx = spr.xs[i], lwid = spr.xs[i + 1] - spr.xs[i];
          var ox = dir * (1 - kk) * w * 0.17, oy = (i % 2 ? 1 : -1) * (1 - kk) * fs * 0.8, sc = 1 + (1 - kk) * 0.9, la = smooth(lu / 90) * na;
          var scx0 = tx - tw / 2 + lx + lwid / 2 + ox, sxs = (spr.pad + lx - m) * spr.dpr, sws = (lwid + m * 2) * spr.dpr;
          c.save(); c.translate(scx0, ty + oy); c.transform(1, 0, -0.16, 1, 0, 0); c.scale(sc, sc);
          if (kk < 0.9) { // 색수차(빨강·청록 계열 두 겹이 어긋나 있다 맞아요)
            var ab = (1 - kk) * fs * 0.12; c.globalCompositeOperation = 'lighter';
            c.globalAlpha = la * 0.55; c.drawImage(spr.cv, sxs, spr.H * spr.dpr, sws, spr.H * spr.dpr, -lwid / 2 - m - ab, -spr.H / 2, lwid + m * 2, spr.H);
            c.drawImage(spr.cv, sxs, spr.H * 2 * spr.dpr, sws, spr.H * spr.dpr, -lwid / 2 - m + ab, -spr.H / 2, lwid + m * 2, spr.H);
            c.globalCompositeOperation = 'source-over';
          }
          c.globalAlpha = la; c.drawImage(spr.cv, sxs, 0, sws, spr.H * spr.dpr, -lwid / 2 - m, -spr.H / 2, lwid + m * 2, spr.H);
          c.restore();
        }
      }
      c.save(); c.globalCompositeOperation = 'lighter'; c.translate(tx, ty); c.transform(1, 0, -0.16, 1, 0, 0);
      var rv = easeOut(nu / 340);
      c.fillStyle = colorA(pal.main, 0.95 * na); c.fillRect(-tw / 2, ux, tw * rv, lw);
      c.fillStyle = colorA(pal.hi, 0.6 * na); c.fillRect(-tw / 2 - w * 0.12 * rv, ux + lw * 0.2, tw + w * 0.24 * rv, 1); c.fillRect(-tw / 2 - w * 0.08 * rv, -fs * 0.62, tw + w * 0.16 * rv, 1);
      if (nu > 0 && nu < 320) { var sp = nu / 320, sx5 = -tw / 2 - fs + (tw + fs * 2) * (dir > 0 ? sp : 1 - sp); taper(c, sx5 + dir * fs * 0.9, -fs * 0.7, sx5 - dir * fs * 0.2, fs * 0.7, fs * 0.09, 1, '#FFFFFF', 0.95 * (1 - sp) * na); glow(c, sx5, 0, fs * 0.8, pal.hi, 0.35 * (1 - sp) * na); } // 베어 가르는 사선 섬광
      var gs = (u - CS_PEAK - 380) / 620; // 다 모인 뒤 한 번 훑는 반짝임
      if (gs > 0 && gs < 1) { c.save(); c.beginPath(); c.rect(-tw / 2, -fs * 0.6, tw, fs * 1.2); c.clip(); var gx = -tw / 2 - fs + (tw + fs * 2) * gs; taper(c, gx + fs * 0.4, -fs * 0.7, gx - fs * 0.2, fs * 0.7, fs * 0.5, fs * 0.1, '#FFFFFF', 0.4 * Math.sin(Math.PI * gs) * na); c.restore(); }
      c.restore();
      var kf = Math.max(11, fs * 0.38), ka = smooth((nu - 160) / 200) * na; font(c, kf, 700); spaced(c, kf * 0.32); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = colorA(pal.hi, 0.95 * ka); c.globalAlpha = 1; c.fillText(ko, tx, ty + ux + kf * 1.3);
      c.restore(); spaced(c, 0);
    }
    c.restore();
  };


  /* ================= (v25) 5스텝 도깨비 수호신 연출 =================
   * 매트 블랙 + 금빛 테두리 + 붉은 불씨(도깨비 방망이) / 푸른 도깨비불. 모두 시각 t만의 함수라 되감기·배속에도 같은 그림이에요. */
  var DK = { black: '#07070A', ink: '#141418', gold: '#D9A441', gold2: '#F6D27A', ember: '#FF4A26', red: '#B3261E', wisp: '#5FD4FF', wisp2: '#B8F2FF', wispDeep: '#1E6BFF' };
  function dkEase(a) { a = clamp(a, 0, 1); return a < 0.5 ? 4 * a * a * a : 1 - Math.pow(-2 * a + 2, 3) / 2; }
  // 불꽃 한 송이(아래는 둥글고 끝이 일렁이며 위로). cols = [바깥, 가운데, 심지]
  function dkFlame(c, x, y, r, t, seed, cols, a) {
    if (a <= 0.01 || r <= 0.5) return;
    var fl = Math.sin(t / 70 + seed * 3.1) * 0.12 + Math.sin(t / 43 + seed) * 0.07, lean = Math.sin(t / 160 + seed * 1.7) * 0.25;
    c.save();
    for (var k = 0; k < 3; k++) {
      var rr = r * (1 - k * 0.3), hh = rr * (2.5 + fl * 2 - k * 0.3), tipX = x + lean * rr * (1.2 - k * 0.3);
      c.globalAlpha = a * (k === 0 ? 0.55 : k === 1 ? 0.8 : 1); c.fillStyle = cols[k];
      c.beginPath(); c.moveTo(tipX, y - hh);
      c.bezierCurveTo(x + rr * 1.1, y - hh * 0.45, x + rr * 1.05, y + rr * 0.85, x, y + rr * 0.95);
      c.bezierCurveTo(x - rr * 1.05, y + rr * 0.85, x - rr * 1.1, y - hh * 0.45, tipX, y - hh);
      c.fill();
    }
    c.restore();
  }
  // 도깨비 얼굴(정면): 금빛 뿔·검은 갈기·금 테두리·불타는 눈·송곳니. S = 얼굴 크기. o.eye 0~1(눈빛), o.rage 0~1(입 벌림)
  function dkHead(c, cx, cy, S, o) {
    var w = S * 0.46, eye = o.eye || 0, rage = o.rage || 0, rim = o.rim || DK.gold, a = o.a == null ? 1 : o.a, i, look = o.look || 0, fcx = cx + look * w * 0.36; // look: 바라보는 쪽(-1 왼쪽 ~ 1 오른쪽)
    if (a <= 0.01) return;
    c.save(); c.globalAlpha = a; c.lineJoin = 'round';
    var hg = c.createLinearGradient(0, cy - S * 0.95, 0, cy - S * 0.3); hg.addColorStop(0, '#FFF1C4'); hg.addColorStop(0.5, DK.gold2); hg.addColorStop(1, '#6B4310');
    c.fillStyle = hg;
    [-1, 1].forEach(function (sd) {
      c.beginPath(); c.moveTo(cx + sd * w * 0.42, cy - S * 0.36);
      c.quadraticCurveTo(cx + sd * w * 1.05, cy - S * 0.55, cx + sd * w * 0.92, cy - S * 0.98);
      c.quadraticCurveTo(cx + sd * w * 0.82, cy - S * 0.6, cx + sd * w * 0.12, cy - S * 0.42); c.closePath(); c.fill();
    });
    c.fillStyle = DK.black; c.beginPath(); c.moveTo(cx - w * 1.05, cy - S * 0.05);
    for (i = 0; i <= 12; i++) { var ang = Math.PI * (1.05 + 0.9 * i / 12), rr = (i % 2 ? 1.0 : 1.22) * S * 0.55; c.lineTo(cx + Math.cos(ang) * rr * 1.05, cy - S * 0.08 + Math.sin(ang) * rr * 0.95); }
    c.lineTo(cx + w * 1.05, cy - S * 0.05); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(cx, cy - S * 0.45);
    c.bezierCurveTo(cx + w * 0.95, cy - S * 0.45, cx + w * 1.05, cy + S * 0.05, cx + w * 0.78, cy + S * 0.3);
    c.quadraticCurveTo(cx + w * 0.4, cy + S * 0.52, cx, cy + S * 0.52);
    c.quadraticCurveTo(cx - w * 0.4, cy + S * 0.52, cx - w * 0.78, cy + S * 0.3);
    c.bezierCurveTo(cx - w * 1.05, cy + S * 0.05, cx - w * 0.95, cy - S * 0.45, cx, cy - S * 0.45); c.closePath();
    var fg = c.createRadialGradient(cx, cy - S * 0.1, S * 0.05, cx, cy, S * 0.6); fg.addColorStop(0, '#26262C'); fg.addColorStop(1, '#09090C');
    c.fillStyle = fg; c.fill(); c.strokeStyle = rim; c.lineWidth = Math.max(1.5, S * 0.022); c.stroke();
    c.strokeStyle = colorA(DK.gold, 0.6); c.lineWidth = Math.max(1, S * 0.012);
    c.beginPath(); c.moveTo(fcx - w * 0.3, cy - S * 0.31); c.quadraticCurveTo(fcx, cy - S * 0.37, fcx + w * 0.3, cy - S * 0.31); c.stroke();
    c.fillStyle = DK.red;
    [-1, 1].forEach(function (sd) { c.beginPath(); c.moveTo(fcx + sd * w * 0.12, cy - S * 0.12); c.lineTo(fcx + sd * w * 0.78, cy - S * 0.26); c.lineTo(fcx + sd * w * 0.7, cy - S * 0.16); c.closePath(); c.fill(); });
    [-1, 1].forEach(function (sd) {
      var ex = fcx + sd * w * 0.42, ey = cy - S * 0.06;
      c.fillStyle = '#1A0A04'; c.beginPath(); var far = look && sd === -Math.sign(look) ? 0.8 : 1; c.ellipse(ex, ey, w * 0.24 * far, S * 0.075, sd * -0.18, 0, 6.283); c.fill();
      if (eye > 0.01) { c.fillStyle = colorA('#FFC23D', eye); c.beginPath(); c.ellipse(ex, ey, w * 0.2 * far, S * 0.058, sd * -0.18, 0, 6.283); c.fill(); c.fillStyle = colorA('#FFFFFF', eye); c.beginPath(); c.ellipse(ex + (look || sd) * w * 0.05, ey, w * 0.05, S * 0.03, 0, 0, 6.283); c.fill(); }
    });
    c.fillStyle = '#1C1C21'; c.strokeStyle = colorA(DK.gold, 0.55); c.lineWidth = Math.max(1, S * 0.01);
    c.beginPath(); c.moveTo(fcx, cy + S * 0.02); c.quadraticCurveTo(fcx + w * 0.2, cy + S * 0.15, fcx + w * 0.16, cy + S * 0.18); c.lineTo(fcx - w * 0.16, cy + S * 0.18); c.quadraticCurveTo(fcx - w * 0.2, cy + S * 0.15, fcx, cy + S * 0.02); c.fill(); c.stroke();
    var mh = S * (0.07 + 0.12 * rage), my = cy + S * 0.31;
    c.fillStyle = '#3A0806'; c.beginPath(); c.moveTo(fcx - w * 0.62, my - S * 0.04); c.quadraticCurveTo(fcx, my - S * 0.02 + mh * 0.2, fcx + w * 0.62, my - S * 0.04); c.quadraticCurveTo(fcx, my + mh, fcx - w * 0.62, my - S * 0.04); c.fill();
    c.fillStyle = '#F2EAD6';
    for (i = -3; i <= 3; i++) { var tx = fcx + i * w * 0.15; c.beginPath(); c.moveTo(tx - w * 0.06, my - S * 0.03); c.lineTo(tx + w * 0.06, my - S * 0.03); c.lineTo(tx, my + S * 0.025); c.closePath(); c.fill(); }
    [-1, 1].forEach(function (sd) { var fx = fcx + sd * w * 0.42; c.beginPath(); c.moveTo(fx - w * 0.07, my); c.lineTo(fx + w * 0.07, my); c.lineTo(fx + sd * w * 0.02, my - S * 0.14); c.closePath(); c.fill(); });
    c.restore();
  }
  // 도깨비 방망이(금징이 박힌 몽둥이). 손잡이 (x, y)에서 각도 ang 방향으로 길이 L. heat 0~1 = 달아오름
  function dkClub(c, x, y, ang, L, a, heat) {
    if (a <= 0.01) return;
    c.save(); c.translate(x, y); c.rotate(ang); c.globalAlpha = a;
    var g = c.createLinearGradient(0, -L * 0.1, 0, L * 0.1); g.addColorStop(0, '#3A2A1C'); g.addColorStop(0.5, '#1A120C'); g.addColorStop(1, '#0B0806');
    c.fillStyle = g; c.strokeStyle = DK.gold; c.lineWidth = Math.max(1.5, L * 0.012);
    c.beginPath(); c.moveTo(0, -L * 0.035); c.lineTo(L * 0.25, -L * 0.045); c.quadraticCurveTo(L * 0.75, -L * 0.1, L * 0.98, -L * 0.085);
    c.quadraticCurveTo(L * 1.05, 0, L * 0.98, L * 0.085); c.quadraticCurveTo(L * 0.75, L * 0.1, L * 0.25, L * 0.045); c.lineTo(0, L * 0.035); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = DK.gold; c.fillRect(L * 0.24, -L * 0.05, L * 0.025, L * 0.1); c.fillRect(L * 0.3, -L * 0.055, L * 0.015, L * 0.11);
    for (var i = 0; i < 7; i++) {
      var px = L * (0.45 + i * 0.075), py = (i % 2 ? 1 : -1) * L * (0.055 + 0.01 * (i % 3)), r = L * 0.022;
      c.fillStyle = heat > 0.05 ? colorA('#FFB347', 0.5 + 0.5 * heat) : '#C9932E'; c.beginPath(); c.arc(px, py, r, 0, 6.283); c.fill();
      c.fillStyle = '#FFF3C8'; c.beginPath(); c.arc(px - r * 0.3, py - r * 0.3, r * 0.35, 0, 6.283); c.fill();
    }
    if (heat > 0.05) { c.globalCompositeOperation = 'lighter'; glow(c, L * 0.75, 0, L * 0.35, DK.ember, 0.6 * heat * a); glow(c, L * 0.9, 0, L * 0.18, '#FFE2A0', 0.7 * heat * a); }
    c.restore();
  }

  // ---- 컷신(재생 시계를 멈춘 2.7초): ① 암전·불씨 ② 거대한 도깨비 얼굴이 솟고 눈에 불이 켜짐 ③ 변형(도깨비불 소용돌이 / 방망이 내려찍기) ④ 이름 ⑤ 걷힘 ----
  Renderer.prototype.drawDokkaebiCutscene = function (cs) {
    var c = this.ctx, w = this.w, h = this.h, u = cs.u, k = cs.c, wisp = k.variant === 'wisp', wide = w / h > 2.2, dir = wide ? 1 : (k.team === 0 ? 1 : -1), i;
    // wide(가로로 긴 PC 화면): 얼굴은 왼쪽, 이름은 오른쪽. 세로·휴대폰: 얼굴 가운데, 이름은 아래
    var L = DK_CS_LEN, env = smooth(u / 300) * (1 - smooth((u - (L - 380)) / 380)); if (env <= 0.002) return;
    var acc = wisp ? DK.wisp : DK.ember, T = u, PEAK = 1150, pk = u - PEAK, S = Math.min(h * 0.5, w * 0.36); // 얼굴(뿔 끝~턱 ≈ 1.5S)이 레터박스 안에 들어오게
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // ① 매트 블랙 암전 + 가장자리 비네트 + 아래에서 피어오르는 색 안개와 불씨
    c.fillStyle = 'rgba(6,6,8,' + (0.92 * env).toFixed(3) + ')'; c.fillRect(0, 0, w, h);
    var vg = c.createRadialGradient(w / 2, h * 0.55, Math.min(w, h) * 0.2, w / 2, h * 0.55, Math.max(w, h) * 0.75); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,' + (0.7 * env).toFixed(3) + ')');
    c.fillStyle = vg; c.fillRect(0, 0, w, h);
    // 흔들림(방망이 내려찍는 순간 크게, 눈 뜰 때 살짝) — 오버레이 안쪽만 흔들어요
    var shA = 0;
    if (!wisp && pk >= 0 && pk < 520) shA = 14 * Math.pow(1 - pk / 520, 2);
    if (u > 640 && u < 840) shA = Math.max(shA, 4 * Math.sin(Math.PI * (u - 640) / 200));
    if (shA > 0.3) { var fq = Math.floor(u / 28); c.translate((rnd(fq) * 2 - 1) * shA, (rnd(fq + 5) * 2 - 1) * shA); }
    c.save(); c.globalCompositeOperation = 'lighter';
    var mist = c.createLinearGradient(0, h, 0, h * 0.35); mist.addColorStop(0, colorA(acc, 0.32 * env)); mist.addColorStop(1, colorA(acc, 0)); c.fillStyle = mist; c.fillRect(-20, h * 0.35, w + 40, h * 0.65 + 20);
    for (i = 0; i < 46; i++) {
      var sp = 0.05 + 0.08 * rnd(i + 3), yy = h * 1.05 - ((T * sp + rnd(i) * h * 1.2) % (h * 1.2)), xx = rnd(i + 9) * w + Math.sin(T / 400 + i) * 14;
      glow(c, xx, yy, 2 + 4 * rnd(i + 1), i % 3 ? acc : DK.gold2, env * (0.35 + 0.5 * rnd(i + 2)));
    }
    c.restore();
    // ② 거대한 도깨비 얼굴: 아래에서 솟아오르며 커지고, 눈에 불이 켜지고, 피크에 포효
    var rise = dkEase(u / 950), fy = h * 0.5 + S * 0.22 + h * 0.6 * (1 - rise), fS = S * (0.72 + 0.22 * rise) * (1 + (pk > 0 ? 0.04 * smooth(pk / 200) : 0));
    var eye = smooth((u - 650) / 220), rage = smooth((u - PEAK + 150) / 200) * (1 - 0.5 * smooth((u - 1900) / 400));
    var fx = wide ? w * 0.3 : w / 2 + (wisp ? 0 : -dir * w * 0.12 * smooth((u - 700) / 400));
    // (12/13) 더 화려하게 ⓐ 얼굴 뒤: 천천히 도는 거대한 빛살 + 겹겹이 도는 금빛 문양 고리 + 피크에 모여드는 속도선
    c.save(); c.globalCompositeOperation = 'lighter';
    var rayE = smooth((u - 300) / 600) * env * (0.55 + 0.45 * smooth((u - PEAK + 200) / 250)), RR = Math.max(w, h) * 1.1;
    if (rayE > 0.01) {
      c.beginPath(); for (i = 0; i < 18; i++) { var a0 = u / 3200 + i * 0.349, aw = 0.035 + 0.025 * rnd(i + 40); c.moveTo(fx, fy); c.lineTo(fx + Math.cos(a0 - aw) * RR, fy + Math.sin(a0 - aw) * RR); c.lineTo(fx + Math.cos(a0 + aw) * RR, fy + Math.sin(a0 + aw) * RR); c.closePath(); }
      var rg = c.createRadialGradient(fx, fy, fS * 0.2, fx, fy, RR * 0.7); rg.addColorStop(0, colorA(wisp ? DK.wisp2 : DK.gold2, 0.4 * rayE)); rg.addColorStop(0.5, colorA(acc, 0.12 * rayE)); rg.addColorStop(1, colorA(acc, 0)); c.fillStyle = rg; c.fill();
      for (i = 0; i < 4; i++) { var rI = fS * (1.0 + i * 0.28) * (0.85 + 0.15 * rise), rr2 = u / (2200 - i * 350) * (i % 2 ? -1 : 1), nn = 12 + i * 6; c.globalAlpha = rayE * (0.6 - i * 0.12); c.strokeStyle = i % 2 ? acc : DK.gold2; c.lineWidth = i ? 1.2 : 2; c.setLineDash([fS * 0.08, fS * 0.05]); c.lineDashOffset = -u / 20 * (i % 2 ? 1 : -1); c.beginPath(); c.arc(fx, fy, rI, 0, 6.283); c.stroke(); c.setLineDash([]);
        for (var q = 0; q < nn; q++) { var aq = rr2 + q * 6.283 / nn; glow(c, fx + Math.cos(aq) * rI, fy + Math.sin(aq) * rI, fS * 0.022, i % 2 ? acc : DK.gold2, rayE * 0.9); } }
      c.globalAlpha = 1;
    }
    if (pk > -260 && pk < 200) { var sl = Math.sin(Math.PI * clamp((pk + 260) / 460, 0, 1)) * env; for (i = 0; i < 36; i++) { var an = i * 0.1745 + rnd(i + 7) * 0.1, r1 = Math.max(w, h) * (0.75 - 0.5 * clamp((pk + 260) / 460, 0, 1)) * (0.8 + 0.4 * rnd(i + 3)), ln = Math.max(w, h) * (0.06 + 0.1 * rnd(i + 5)); taper(c, fx + Math.cos(an) * (r1 + ln), fy + Math.sin(an) * (r1 + ln), fx + Math.cos(an) * r1, fy + Math.sin(an) * r1, 3, 0.4, i % 3 ? acc : '#FFFFFF', 0.7 * sl); } }
    c.restore();
    c.save(); c.globalCompositeOperation = 'lighter';
    var hr = fS * 0.78, rot = u / 1800;
    c.globalAlpha = 0.55 * env * rise; c.strokeStyle = DK.gold; c.lineWidth = 2;
    c.beginPath(); c.arc(fx, fy, hr, 0, 6.283); c.stroke(); c.lineWidth = 1; c.beginPath(); c.arc(fx, fy, hr * 1.08, 0, 6.283); c.stroke();
    for (i = 0; i < 24; i++) { var aa = rot + i * 0.2618, r2 = hr * (i % 2 ? 1.08 : 1.16); c.beginPath(); c.moveTo(fx + Math.cos(aa) * hr, fy + Math.sin(aa) * hr); c.lineTo(fx + Math.cos(aa) * r2, fy + Math.sin(aa) * r2); c.stroke(); }
    c.globalAlpha = 1; glow(c, fx, fy - fS * 0.05, fS * 0.9, acc, 0.35 * env * rise);
    c.restore();
    dkHead(c, fx, fy, fS, { eye: eye * env, rage: rage, a: env });
    c.save(); c.globalCompositeOperation = 'lighter';
    if (eye > 0.01) [-1, 1].forEach(function (sd) { var ex = fx + sd * fS * 0.46 * 0.42, ey = fy - fS * 0.06; glow(c, ex, ey, fS * (0.1 + 0.15 * eye), '#FFB02E', eye * env); glow(c, ex, ey, fS * 0.05, '#FFFFFF', eye * env); });
    if (u > 640 && u < 900) { c.fillStyle = colorA('#FFE6A8', 0.3 * (1 - (u - 640) / 260)); c.fillRect(-20, -20, w + 40, h + 40); }
    c.restore();
    // ③ 변형
    c.save(); c.globalCompositeOperation = 'lighter';
    if (wisp) {
      // 도깨비불 아홉 송이가 얼굴 둘레를 돌다가 한가운데로 모여 커다란 푸른 불꽃 하나가 돼요
      var gather = smooth((u - 1250) / 450), n = 9;
      for (i = 0; i < n; i++) {
        var ang = u / 520 * (i % 2 ? 1 : -1) + i * 6.283 / n, rr = fS * (0.85 - 0.85 * gather) * (0.9 + 0.1 * Math.sin(u / 200 + i)), ap = smooth((u - 500 - i * 50) / 250) * env;
        var wx = fx + Math.cos(ang) * rr * 1.25, wy = fy - fS * 0.1 + Math.sin(ang) * rr * 0.7;
        glow(c, wx, wy, fS * 0.12, DK.wispDeep, ap * 0.8);
        dkFlame(c, wx, wy, fS * 0.045 * (1 - 0.4 * gather), u, i, [DK.wispDeep, DK.wisp, '#FFFFFF'], ap * (1 - 0.6 * gather));
      }
      if (gather > 0.01) {
        var big = fS * (0.08 + 0.13 * gather) * (1 + 0.06 * Math.sin(u / 90)), bcy = fy - fS * 0.1;
        glow(c, fx, bcy, big * 5, DK.wispDeep, 0.7 * gather * env); glow(c, fx, bcy, big * 2.2, DK.wisp, 0.8 * gather * env);
        dkFlame(c, fx, fy - fS * 0.02, big, u, 99, [DK.wispDeep, DK.wisp, '#F4FFFF'], gather * env);
        for (i = 0; i < 12; i++) { var la = i * 0.5236 + u / 900, lr = big * (2.4 + 0.6 * Math.sin(u / 160 + i)); taper(c, fx + Math.cos(la) * lr, bcy + Math.sin(la) * lr, fx + Math.cos(la) * lr * 1.8, bcy + Math.sin(la) * lr * 1.8, 2.2, 0.3, DK.wisp2, 0.5 * gather * env); }
      }
      var fr = smooth((u - 900) / 600) * env;
      if (fr > 0.01) { var eg = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.max(w, h) * 0.7); eg.addColorStop(0, 'rgba(0,0,0,0)'); eg.addColorStop(1, colorA(DK.wispDeep, 0.35 * fr)); c.fillStyle = eg; c.fillRect(-20, -20, w + 40, h + 40); }
    } else {
      // 방망이: 크게 치켜들었다가 피크에 화면 아래를 내려찍음 → 충격파·균열·불꽃
      var swing = dkEase((u - 800) / 350), ang0 = dir > 0 ? -2.5 : -0.64, ang1 = dir > 0 ? 0.45 : 2.69, cang = ang0 + (ang1 - ang0) * swing;
      var hx = fx + dir * fS * 0.55, hy = fy + fS * 0.15, Lc = fS * 1.25, ca = smooth((u - 600) / 250) * env;
      if (swing > 0.02 && swing < 0.999) for (i = 1; i <= 5; i++) { var ga = ang0 + (ang1 - ang0) * Math.max(0, swing - i * 0.06); dkClub(c, hx, hy, ga, Lc, ca * 0.12 * (6 - i) / 5, 0.6); }
      c.globalCompositeOperation = 'source-over'; dkClub(c, hx, hy, cang, Lc, ca, smooth((u - 900) / 250)); c.globalCompositeOperation = 'lighter';
      if (pk > 0) {
        var ix = hx + Math.cos(ang1) * Lc * 0.85, iy = Math.min(h * 0.86, hy + Math.sin(ang1) * Lc * 0.85), bk = easeOut(pk / 700), ba = 1 - clamp(pk / 1100, 0, 1);
        glow(c, ix, iy, S * (0.3 + 0.6 * bk), DK.ember, ba * env); glow(c, ix, iy, S * 0.18, '#FFFFFF', ba * env * (1 - smooth(pk / 250)));
        for (i = 0; i < 3; i++) { c.globalAlpha = ba * env * (0.9 - i * 0.25); c.strokeStyle = i ? DK.gold2 : '#FFFFFF'; c.lineWidth = 3 - i; c.beginPath(); c.ellipse(ix, iy, S * (0.1 + (1.1 + i * 0.5) * bk), S * (0.03 + (0.25 + i * 0.1) * bk), 0, 0, 6.283); c.stroke(); }
        c.globalAlpha = 1;
        for (var ly = 0; ly < 2; ly++) {
          c.globalCompositeOperation = ly ? 'lighter' : 'source-over'; c.strokeStyle = ly ? colorA(DK.ember, 0.8 * ba * env) : colorA('#1A0503', 0.9 * env); c.lineWidth = ly ? 1.2 : 3;
          for (i = 0; i < 9; i++) { var cr = i * 0.7 + rnd(i) * 0.4, len = S * (0.15 + 0.35 * rnd(i + 4)) * smooth(pk / 160); c.beginPath(); c.moveTo(ix, iy); c.lineTo(ix + Math.cos(cr) * len * 0.5, iy + Math.sin(cr) * len * 0.12); c.lineTo(ix + Math.cos(cr) * len, iy + Math.sin(cr) * len * 0.2); c.stroke(); }
        }
        c.globalCompositeOperation = 'lighter';
        for (i = 0; i < 40; i++) { var pa = -Math.PI * (0.1 + 0.8 * rnd(i + 21)), v0 = S * (0.6 + 1.2 * rnd(i + 3)), q = pk / 1000, ppx = ix + Math.cos(pa) * v0 * q, ppy = iy + Math.sin(pa) * v0 * q + 0.5 * S * 2.2 * q * q; if (ppy > h) continue; glow(c, ppx, ppy, 2 + 4 * rnd(i), i % 3 ? DK.gold2 : DK.ember, ba * env); }
        if (pk < 120) { c.fillStyle = colorA('#FFF2D8', 0.55 * (1 - pk / 120)); c.fillRect(-20, -20, w + 40, h + 40); }
      }
    }
    c.restore();
    // (12/13) 더 화려하게 ⓑ 피크: 하얀 섬광 → 겹겹이 퍼지는 충격 고리 → 사방으로 터지는 불꽃(꼬리)·별 반짝임 → 사선 빛 띠. 이후 하늘에 도깨비불 불꽃놀이
    c.save(); c.globalCompositeOperation = 'lighter';
    var pT = wisp ? u - 1300 : pk;
    if (pT > -30 && pT < 160) { c.fillStyle = colorA('#FFFFFF', 0.7 * (1 - clamp((pT + 30) / 190, 0, 1))); c.fillRect(-40, -40, w + 80, h + 80); }
    if (pT > 0 && pT < 1100) {
      var bk = easeOut(pT / 700), ba = 1 - pT / 1100, bcx = fx, bcy = fy - fS * 0.05;
      for (i = 0; i < 4; i++) { var dI = pT - i * 70; if (dI <= 0) continue; var e3 = easeOut(dI / 800); c.globalAlpha = Math.max(0, 1 - dI / 900) * (0.9 - i * 0.15); c.strokeStyle = i % 2 ? acc : (i ? DK.gold2 : '#FFFFFF'); c.lineWidth = 3.2 - i * 0.6; c.beginPath(); c.ellipse(bcx, bcy, fS * (0.3 + 2.4 * e3), fS * (0.24 + 1.7 * e3), 0, 0, 6.283); c.stroke(); }
      c.globalAlpha = 1;
      for (i = 0; i < 70; i++) { var pa = rnd(i + 101) * 6.283, pv = fS * (0.6 + 2.4 * rnd(i + 103)), pq = 1 - Math.exp(-pT / 260), pxx = bcx + Math.cos(pa) * pv * pq * 1.3, pyy = bcy + Math.sin(pa) * pv * pq + pT * pT * fS * 0.0000009;
        var col = i % 3 === 0 ? '#FFFFFF' : i % 3 === 1 ? acc : (wisp ? DK.wispDeep : DK.gold2);
        glow(c, pxx, pyy, fS * (0.012 + 0.02 * rnd(i + 107)), col, ba);
        if (i % 2 === 0) taper(c, pxx, pyy, pxx - Math.cos(pa) * fS * 0.22 * ba, pyy - Math.sin(pa) * fS * 0.16 * ba, 2.6, 0.3, col, 0.85 * ba);
        if (i % 7 === 0) spark4(c, pxx, pyy, fS * 0.05 * (0.6 + rnd(i + 3)), '#FFFFFF', ba * Math.max(0, Math.sin(pT / 50 + i))); }
      var bu = pT - 60, band = Math.sin(Math.PI * clamp(bu / 650, 0, 1));
      if (band > 0.01) { var bw = w * 0.2, bx = -0.3 * w + 1.6 * w * easeOut(bu / 650), skw = h * 0.35; [[bw, 0.55, acc], [bw * 0.14, 0.9, '#FFFFFF'], [bw * 0.4, 0.35, DK.gold2]].forEach(function (b2) { var x0 = bx - b2[0] / 2, gg = c.createLinearGradient(x0, 0, x0 + b2[0], 0); gg.addColorStop(0, colorA(b2[2], 0)); gg.addColorStop(0.5, colorA(b2[2], b2[1] * band)); gg.addColorStop(1, colorA(b2[2], 0)); c.fillStyle = gg; c.beginPath(); c.moveTo(x0 + skw, 0); c.lineTo(x0 + b2[0] + skw, 0); c.lineTo(x0 + b2[0] - skw, h); c.lineTo(x0 - skw, h); c.closePath(); c.fill(); }); }
    }
    for (i = 0; i < 5; i++) { // 불꽃놀이: 피크 뒤 화면 곳곳에서 터지는 도깨비불·금빛 불꽃
      var fT = pT - 260 - i * 190; if (fT < 0 || fT > 900) continue;
      var fxx = w * (0.12 + 0.76 * rnd(i + 201)), fyy = h * (0.18 + 0.3 * rnd(i + 203)), fq = 1 - Math.exp(-fT / 200), fa2 = 1 - fT / 900, fc = i % 2 ? acc : (wisp ? DK.wisp2 : DK.gold2);
      glow(c, fxx, fyy, fS * 0.25 * (1 - fq * 0.5), fc, fa2 * 0.6 * (1 - smooth(fT / 300)));
      for (var jj = 0; jj < 16; jj++) { var fa3 = jj * 0.3927 + rnd(i * 17 + jj), fr2 = fS * (0.25 + 0.2 * rnd(jj + i)) * fq, px2 = fxx + Math.cos(fa3) * fr2, py2 = fyy + Math.sin(fa3) * fr2 + fT * fT * fS * 0.0000006; glow(c, px2, py2, fS * 0.018, fc, fa2); if (jj % 2) taper(c, px2, py2, px2 - Math.cos(fa3) * fS * 0.08 * fa2, py2 - Math.sin(fa3) * fS * 0.08 * fa2, 2, 0.3, fc, 0.7 * fa2); }
    }
    c.restore();
    // ④ 이름: 큰 한글(금빛/푸른 그라데이션 + 검은 테두리)이 내려찍히듯 들어오고, 위에 '— 도깨비 수호신 —'
    var nu = u - (wisp ? 1300 : PEAK - 40), na = smooth(nu / 120) * (1 - smooth((u - (L - 450)) / 350));
    if (na > 0.01) {
      var title = wisp ? '도깨비불' : '도깨비 방망이', fs = Math.round(wide ? Math.min(h * 0.24, w * 0.075, 96) : Math.min(h * 0.17, w * (wisp ? 0.14 : 0.1), 96)), sc = 1 + 0.9 * (1 - easeOut(nu / 260)), ty = wide ? h * 0.56 : h * 0.74, tx = wide ? w * 0.67 : w / 2;
      c.save(); c.translate(tx, ty); c.scale(sc, sc); font(c, fs, 900); c.textAlign = 'center'; c.textBaseline = 'middle'; spaced(c, fs * 0.08);
      c.globalAlpha = na; c.shadowColor = colorA(acc, 0.9); c.shadowBlur = fs * 0.35; // (12/13 Song) 검은 테두리 대신 빛 번짐
      var tg = c.createLinearGradient(0, -fs * 0.5, 0, fs * 0.5);
      if (wisp) { tg.addColorStop(0, '#FFFFFF'); tg.addColorStop(0.5, DK.wisp2); tg.addColorStop(1, DK.wispDeep); } else { tg.addColorStop(0, '#FFF5D6'); tg.addColorStop(0.5, DK.gold2); tg.addColorStop(1, '#8A5A14'); }
      c.fillStyle = tg; c.fillText(title, 0, 0);
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = na * 0.35 * (1 - smooth(nu / 500)); c.fillStyle = acc; c.fillText(title, 0, 0);
      spaced(c, 0); c.restore();
      var ka = smooth((nu - 150) / 220) * na, kf = Math.max(11, Math.round(fs * 0.26));
      c.save(); font(c, kf, 800); spaced(c, kf * 0.4); c.textAlign = 'center'; c.textBaseline = 'middle'; c.globalAlpha = ka; c.fillStyle = DK.gold;
      c.fillText('— 도깨비 수호신 —', tx, ty - fs * 0.85); spaced(c, 0); c.restore();
      var lw2 = w * (wide ? 0.2 : 0.36) * easeOut(nu / 400); c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = na;
      var lg = c.createLinearGradient(tx - lw2, 0, tx + lw2 + 1, 0); lg.addColorStop(0, colorA(DK.gold, 0)); lg.addColorStop(0.5, colorA(DK.gold2, 0.9)); lg.addColorStop(1, colorA(DK.gold, 0)); c.fillStyle = lg; c.fillRect(tx - lw2, ty + fs * 0.62, lw2 * 2, 2); c.restore();
    }
    // ⑤ 레터박스(금줄)
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    var bar = h * 0.11 * smooth(u / 420) * (1 - smooth((u - (L - 420)) / 380));
    c.globalAlpha = 1; c.globalCompositeOperation = 'source-over'; c.fillStyle = '#000'; c.fillRect(0, 0, w, bar); c.fillRect(0, h - bar, w, bar);
    if (bar > 2) { c.fillStyle = colorA(DK.gold, 0.9 * env); c.fillRect(0, bar - 1.5, w, 1.5); c.fillRect(0, h - bar, w, 1.5); }
    c.restore();
  };

  // ---- 코트 위 연출 ----
  //  layer 'back'(선수 뒤): 거대한 도깨비(방망이) / 푸른 밤과 상대 머리 위 '?'(도깨비불)
  //  layer 'front'(공 위): 도깨비불 공, 방망이 강타 꼬리, 착지 폭발
  Renderer.prototype.drawDokkaebiWorld = function (st, layer) {
    var list = this.replay.dkAt && this.replay.dkAt(st.t); if (!list) return;
    for (var i = 0; i < list.length; i++) { if (list[i].variant === 'wisp') this.dkWisp(st, list[i], layer); else this.dkGiant(st, list[i], layer); }
  };
  // (12/13) 180km/h 이상 스파이크를 치는 순간: 타점에서 공기가 찌그러지듯 퍼지는 굴절 고리(화면을 고리 모양으로 살짝 늘이고 줄여요) + 가운데가 볼록해지는 렌즈 + 섬광
  // 지금 히트스탑으로 멈춰 있으면 { u: 멈춘 뒤 실제 경과(ms), hold, kind } (같은 프레임의 displayT 결과일 때만)
  Renderer.prototype.holdNow = function (st) {
    var h = this.replay.hsNow; if (!h || !h.hold || Math.abs(h.disp - st.t) > 0.5) return null;
    return h.hold;
  };
  // (12/13) 히트스탑 임팩트 프레임: 멈추는 순간 타점에서 하얀 섬광 + 사방으로 뻗는 집중선, 화면 가장자리가 살짝 어두워져요. 멈춤이 풀리며 사라져요
  Renderer.prototype.drawHoldFrame = function (st) {
    if (this.replay.cineQuiet && this.replay.cineQuiet(st.t)) return; // (12/14) 코메트 EX 컷신 중
    var hh = this.holdNow(st); if (!hh) return;
    var c = this.ctx, s = this.s, u = hh.u, a = u < hh.hold ? 1 - 0.35 * (u / hh.hold) : Math.max(0, 0.65 * (1 - (u - hh.hold) / 140)); if (a <= 0.01) return;
    var b = this.replay.ballAt(st.t), x = b && b.vis !== false && isFinite(b.x) ? this.X(b.x) : this.w / 2, y = b && isFinite(b.y) ? this.Y(b.y) - s * 0.2 : this.h / 2, i;
    var col = hh.kind === 'block' ? '#FFD34D' : hh.kind === 'dig' ? '#7FE3FF' : '#FFFFFF';
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    if (u < 70) { c.globalAlpha = 1; glow(c, x, y, s * (1.4 + u / 40), '#FFFFFF', 0.85 * (1 - u / 70)); }
    glow(c, x, y, s * 1.6, col, 0.45 * a);
    var R0 = s * (2.2 + 1.2 * Math.min(1, u / 120)), R1 = Math.max(this.w, this.h) * 0.5, fl = Math.floor(u / 45);
    c.strokeStyle = col; c.beginPath();
    for (i = 0; i < 18; i++) { var an = i * 0.349 + rnd(i + fl * 31) * 0.18, r0 = R0 * (1 + 0.6 * rnd(i + fl * 7)), r1 = r0 + R1 * (0.12 + 0.2 * rnd(i + fl * 13)); c.moveTo(x + Math.cos(an) * r0, y + Math.sin(an) * r0); c.lineTo(x + Math.cos(an) * r1, y + Math.sin(an) * r1); }
    c.lineWidth = 1.1; c.globalAlpha = 0.3 * a; c.stroke();
    c.globalCompositeOperation = 'source-over';
    var vg = c.createRadialGradient(x, y, s * 2, x, y, Math.max(this.w, this.h) * 0.8); vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,' + (0.32 * a).toFixed(3) + ')');
    c.globalAlpha = 1; c.fillStyle = vg; c.fillRect(-this.w, -this.h, this.w * 3, this.h * 3);
    c.restore();
  };
  Renderer.prototype.drawSmashWarp = function (st) {
    if (this.replay.cineQuiet && this.replay.cineQuiet(st.t)) return; // (12/14) 코메트 EX 컷신 중
    var L = this.replay.smashHits; if (!L || !L.length) return;
    var c = this.ctx, s = this.s, dpr = this.dpr, cv = this.canvas, i, j;
    for (i = 0; i < L.length; i++) {
      var h = L[i], hn = this.replay.hsNow, age = st.t - h.t;
      if (hn && hn.hold && hn.hold.kind === 'smash' && Math.abs(hn.hold.t - h.t - 12) < 2 && Math.abs(hn.disp - st.t) < 0.5) age = Math.max(age, hn.hold.u) * 0.85; // 멈춘 동안에도 실제 시간으로 퍼지게
      if (age < -2 || age > SMASH_WARP_MS) continue;
      var b = this.replay.ballAt(h.t + 1); if (!b || !isFinite(b.x)) continue;
      var x = this.X(b.x), y = this.Y(b.y) - s * 0.2, k = clamp(age / SMASH_WARP_MS, 0, 1), str = Math.pow(1 - k, 1.4) * (0.8 + 0.2 * clamp((h.kmh - 180) / 60, 0, 1));
      var R = s * (0.9 + 8.5 * easeOut(k)), bw = s * (0.9 + 1.4 * k), X = x * dpr, Y = y * dpr;
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
      // ① 굴절 고리: 고리 안쪽 띠는 바깥으로 밀고(확대), 바깥쪽 띠는 안으로 당겨요(축소) → 공간이 일렁이는 느낌
      var bands = [[R - bw, R - bw * 0.5, 1 + 0.07 * str], [R - bw * 0.5, R, 1 + 0.035 * str], [R, R + bw * 0.5, 1 - 0.035 * str], [R + bw * 0.5, R + bw, 1 - 0.06 * str]];
      for (j = 0; j < bands.length; j++) {
        var r0 = Math.max(0, bands[j][0]) * dpr, r1 = bands[j][1] * dpr, sc = bands[j][2]; if (r1 <= r0) continue;
        c.save(); c.beginPath(); c.arc(X, Y, r1, 0, 6.283); c.arc(X, Y, r0, 0, 6.283, true); c.clip();
        c.globalAlpha = 0.9; c.drawImage(cv, X - X * sc, Y - Y * sc, cv.width * sc, cv.height * sc); c.restore();
      }
      // ② 가운데 렌즈: 처음 잠깐 볼록하게 부풀었다가 가라앉아요
      var lens = age < 240 ? Math.sin(Math.PI * clamp(age / 240, 0, 1)) : 0;
      if (lens > 0.02) { var lr = s * 1.3 * dpr, ls = 1 + 0.12 * lens; c.save(); c.beginPath(); c.arc(X, Y, lr, 0, 6.283); c.clip(); c.drawImage(cv, X - X * ls, Y - Y * ls, cv.width * ls, cv.height * ls); c.restore(); }
      c.restore();
      // ③ 빛: 고리 가장자리의 얇은 빛 + 색수차 테두리 + 타격 섬광 + 사방으로 튀는 짧은 공기 결
      c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      c.globalAlpha = 0.55 * str; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.6; c.beginPath(); c.arc(x, y, R, 0, 6.283); c.stroke();
      c.globalAlpha = 0.35 * str; c.lineWidth = 2.4; c.strokeStyle = '#FF5A7A'; c.beginPath(); c.arc(x - s * 0.06, y, R + s * 0.08, 0, 6.283); c.stroke(); c.strokeStyle = '#5AD8FF'; c.beginPath(); c.arc(x + s * 0.06, y, R - s * 0.08, 0, 6.283); c.stroke();
      if (age < 160) { var fa = 1 - age / 160; glow(c, x, y, s * (1.2 + 1.5 * (1 - fa)), '#FFFFFF', 0.9 * fa); }
      c.globalAlpha = 0.7 * str; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.beginPath();
      for (j = 0; j < 14; j++) { var an = j * 0.4488 + rnd(j + h.t % 97) * 0.3, q0 = R * (0.55 + 0.15 * rnd(j + 3)), q1 = R * (0.8 + 0.25 * rnd(j + 5)); c.moveTo(x + Math.cos(an) * q0, y + Math.sin(an) * q0); c.lineTo(x + Math.cos(an) * q1, y + Math.sin(an) * q1); }
      c.stroke(); c.restore();
    }
  };
  Renderer.prototype.dkShake = function (st) { // 방망이 타격·착지 흔들림 세기(0~3.4)
    var list = this.replay.dkAt && this.replay.dkAt(st.t), m = 0; if (!list) return 0;
    for (var i = 0; i < list.length; i++) { var o = list[i], d = st.t - o.landT, dh = st.t - o.hitT; if (o.variant === 'club') { if (d >= 0 && d < 900) m = Math.max(m, 6.5 * Math.pow(1 - d / 900, 2)); if (dh >= 0 && dh < 300) m = Math.max(m, 2.4 * (1 - dh / 300)); var dr = st.t - (o.hitT - DK_GIANT_PRE); if (dr >= 0 && dr < 700) m = Math.max(m, 1.3 * (1 - dr / 700)); } }
    return m;
  };
  Renderer.prototype.dkGiant = function (st, o, layer) {
    var c = this.ctx, s = this.s, t = st.t, d = t - o.hitT, dl = t - o.landT, dir = o.team === 0 ? 1 : -1, i;
    var p = st.players[o.p], px = p ? p.x : o.x0;
    if (layer === 'back') {
      // (12/13) 거대한 도깨비의 상체가 땅을 흔들며 솟아올라(상대 쪽을 바라봄) 관절 달린 팔로 방망이를 치켜들었다가, 타격 순간 공을 향해 내리쳐요
      var since = d + DK_GIANT_PRE, rq = clamp(since / 600, 0, 1), rise = 1 + 2.4 * Math.pow(rq - 1, 3) + 1.4 * Math.pow(rq - 1, 2), fade = 1 - smooth((d - 220) / 520), a = smooth(since / 120) * fade; if (a <= 0.01) return;
      var H = Math.min(s * 5.4, (this.ground - 6) / 1.2), gy = this.ground, R = this;
      var quake = 1 - smooth((since - 520) / 260), slamQ = d >= 0 && d < 260 ? 1 - d / 260 : 0, fl = Math.floor(t / 26);
      var jx = (rnd(fl) - 0.5) * s * (0.4 * quake + 0.3 * slamQ), jy = (rnd(fl + 5) - 0.5) * s * (0.25 * quake + 0.2 * slamQ);
      var gx = this.X(px - dir * 1.6) + jx, sink = (1 - rise) * H * 0.85 + jy;
      var shY = gy - H * 0.6 + sink;
      // 방망이 자세: 솟는 동안 앞으로 늘어뜨림 → 치켜듦(-450~-150ms) → 내려침(-150~0ms)
      var wu = dkEase((d + 480) / 280), hold = d > -230 && d < -170 ? Math.sin((d + 230) / 60 * Math.PI) : 0; // 치켜들기 + 정점에서 힘을 모으는 떨림
      var acc3 = function (x) { x = clamp(x, 0, 1); return x * x * x * (x * (x * 6 - 15) + 10); }; // 처음엔 느리고 가운데서 확 빨라지는 휘두르기
      var s1 = acc3((d + 200) / 190), s2 = acc3((d + 160) / 155), s3 = acc3((d + 125) / 125), sw = s2; // 위팔 → 아래팔 → 방망이 순서(채찍)
      var ftRaw = d <= 0 ? 0 : clamp(d / 520, 0, 1), ft = d <= 0 ? 0 : (1 - Math.exp(-d / 55)) * (1 + 0.28 * Math.sin(d / 60) * Math.exp(-d / 160)); // 끝까지 내려친 뒤 반동하며 멈춤
      var lean = -0.3 * (1 - s1) - 0.16 * wu * (1 - s1) + 0.24 * s1 + 0.1 * ft - 0.06 * ftRaw + 0.012 * hold;
      var bob = -H * 0.035 * wu * (1 - s1) + H * 0.05 * (d > 0 ? Math.sin(Math.PI * clamp(d / 260, 0, 1)) : 0); // 치켜들 때 몸을 펴고, 내려친 뒤 무게가 실려 가라앉아요
      shY += bob; // ft: 공을 친 뒤 바닥 쪽으로 끝까지 내려치는 마무리
      var hit = this.replay.ballAt(o.hitT + 1), hbx = (hit && hit.vis !== false && isFinite(hit.x)) ? this.X(hit.x) : gx + dir * H, hby = (hit && isFinite(hit.y)) ? this.Y(hit.y) - s * 0.2 : gy - H * 0.7;
      var L1 = H * 0.3, L2 = H * 0.29, aw = H * 0.085;
      // 오른쪽을 본다고 놓고 계산한 뒤 dir로 뒤집어요(P: 몸 기준 좌표 → 화면, A: 각도 → 화면 각도)
      var P = function (dx, dy) { var cl = Math.cos(lean), sl = Math.sin(lean), rx = dx * cl - dy * sl, ry = dx * sl + dy * cl; return { x: gx + dir * rx, y: gy + ry }; };
      var A = function (th) { return (dir > 0 ? th : Math.PI - th) + dir * lean; };
      var lerp = function (p, q, k) { return p + (q - p) * k; };
      var shF = P(H * 0.08, shY - gy + H * 0.06), shB = P(-H * 0.1, shY - gy + H * 0.04);
      // 내려칠 때 손 위치(앞팔 끝)에서 공까지 → 방망이 각도·길이
      var a1s = A(0.35), a2s = A(0.55), hsx = shF.x + Math.cos(a1s) * L1 + Math.cos(a2s) * L2, hsy = shF.y + Math.sin(a1s) * L1 + Math.sin(a2s) * L2;
      var cAng = Math.atan2(hby - hsy, (hbx - hsx) * dir), clubL = clamp(Math.hypot(hbx - hsx, hby - hsy), H * 0.38, H * 0.66);
      var A1 = A(lerp(lerp(1.2, -0.45, wu), 0.35, s1) + 0.5 * ft + 0.03 * hold), A2 = A(lerp(lerp(0.3, -1.7, wu), 0.55, s2) + 0.55 * ft + 0.05 * hold), C = A(lerp(lerp(-0.6, -2.75, wu), cAng, s3) + (Math.max(cAng + 0.6, 1.1) - cAng) * ft - lean);
      var ex = shF.x + Math.cos(A1) * L1, ey = shF.y + Math.sin(A1) * L1, hx = ex + Math.cos(A2) * L2, hy = ey + Math.sin(A2) * L2;
      // 뒷팔: 솟는 동안 땅을 짚고 밀어 올렸다가, 다 올라오면 주먹을 허리춤에
      var gp = P(-H * 0.5, 0), fp = P(-H * 0.3, shY - gy + H * 0.36), tk = smooth((rise - 0.6) / 0.35), tbx = lerp(gp.x, fp.x, tk), tby = lerp(gp.y - s * 0.1, fp.y, tk);
      var bdx = tbx - shB.x, bdy = tby - shB.y, bd = Math.min(Math.hypot(bdx, bdy), (L1 + L2) * 0.999), bA = Math.atan2(bdy, bdx);
      var bk = Math.acos(clamp((L1 * L1 + bd * bd - L2 * L2) / (2 * L1 * bd), -1, 1)), bA1 = bA + dir * bk; // 팔꿈치는 바깥(뒤)으로
      var bex = shB.x + Math.cos(bA1) * L1, bey = shB.y + Math.sin(bA1) * L1, bhx = shB.x + Math.cos(bA) * bd, bhy = shB.y + Math.sin(bA) * bd;
      var limb = function (x0, y0, x1, y1, x2, y2, wd, rimA) { // 관절 팔: 금빛 테두리 → 먹빛 살 → 팔꿈치·주먹
        c.lineCap = 'round'; c.lineJoin = 'round';
        c.globalAlpha = 0.95 * a * rimA; c.strokeStyle = DK.gold; c.lineWidth = wd + Math.max(2, s * 0.09); c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineTo(x2, y2); c.stroke();
        c.globalAlpha = 0.97 * a; c.strokeStyle = DK.ink; c.lineWidth = wd; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke(); c.lineWidth = wd * 0.85; c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
        c.fillStyle = '#1E1E24'; c.beginPath(); c.arc(x1, y1, wd * 0.48, 0, 6.283); c.fill();
        c.fillStyle = DK.ink; c.strokeStyle = DK.gold; c.lineWidth = Math.max(1, s * 0.05); c.beginPath(); c.arc(x2, y2, wd * 0.62, 0, 6.283); c.fill(); c.stroke();
        c.strokeStyle = colorA(DK.gold, 0.7); c.lineWidth = Math.max(1, s * 0.05); var ang = Math.atan2(y2 - y1, x2 - x1); for (var q = 0; q < 2; q++) { var bx2 = x1 + (x2 - x1) * (0.62 + q * 0.12), by2 = y1 + (y2 - y1) * (0.62 + q * 0.12); c.beginPath(); c.moveTo(bx2 + Math.cos(ang + 1.57) * wd * 0.45, by2 + Math.sin(ang + 1.57) * wd * 0.45); c.lineTo(bx2 - Math.cos(ang + 1.57) * wd * 0.45, by2 - Math.sin(ang + 1.57) * wd * 0.45); c.stroke(); } // 금팔찌
      };
      c.save();
      c.globalCompositeOperation = 'lighter'; glow(c, gx, gy - H * 0.35, H * 0.75, DK.ember, 0.32 * a); glow(c, gx, gy, H * 0.5, DK.gold, (0.2 + 0.35 * quake) * a);
      // 땅이 갈라지며 달아오르는 틈(솟는 동안)
      var crk = smooth(since / 160) * (1 - smooth((d - 300) / 400));
      if (crk > 0.01) { c.globalCompositeOperation = 'lighter'; c.strokeStyle = DK.ember; c.lineWidth = 1.6; c.globalAlpha = crk * (0.6 + 0.4 * Math.sin(t / 40)); c.beginPath(); for (i = 0; i < 7; i++) { var cs = i % 2 ? 1 : -1, cl2 = H * (0.3 + 0.35 * rnd(i + 21)); c.moveTo(gx + cs * H * 0.12, gy + 1); c.lineTo(gx + cs * cl2 * 0.55, gy + 1 + s * 0.08 * rnd(i)); c.lineTo(gx + cs * cl2, gy + 1); } c.stroke(); }
      c.globalCompositeOperation = 'source-over';
      c.save(); c.beginPath(); c.rect(-this.w, -this.h, this.w * 3, gy + this.h + 1); c.clip(); // 땅 밑은 가려요
      limb(shB.x, shB.y, bex, bey, bhx, bhy, aw * 0.92, 0.6); // 뒷팔(몸 뒤)
      // 몸통: 넓은 어깨 + 가슴 근육선 + 금빛 염주
      var tp = function (dx, dy) { return P(dx, shY - gy + dy); };
      var p0 = tp(-H * 0.2, H * 0.08), p1 = tp(-H * 0.02, -H * 0.04), p2 = tp(H * 0.2, H * 0.12), p3 = tp(H * 0.17, H * 0.75), p4 = tp(-H * 0.19, H * 0.75), pm = tp(-H * 0.14, -H * 0.02), pn = tp(H * 0.16, -H * 0.02);
      c.globalAlpha = 0.95 * a; c.fillStyle = DK.ink; c.strokeStyle = DK.gold; c.lineWidth = Math.max(1.5, s * 0.07);
      c.beginPath(); c.moveTo(p0.x, p0.y); c.quadraticCurveTo(pm.x, pm.y, p1.x, p1.y); c.quadraticCurveTo(pn.x, pn.y, p2.x, p2.y); c.lineTo(p3.x, p3.y); c.lineTo(p4.x, p4.y); c.closePath(); c.fill(); c.stroke();
      c.strokeStyle = colorA(DK.gold, 0.45); c.lineWidth = Math.max(1, s * 0.045);
      var q0 = tp(H * 0.02, H * 0.14), q1 = tp(H * 0.16, H * 0.27), q2 = tp(H * 0.2, H * 0.14); c.beginPath(); c.moveTo(q0.x, q0.y); c.quadraticCurveTo(q1.x, q1.y, q2.x, q2.y); c.stroke();
      var m0 = tp(H * 0.08, H * 0.3), m1 = tp(H * 0.06, H * 0.6); c.beginPath(); c.moveTo(m0.x, m0.y); c.lineTo(m1.x, m1.y); c.stroke();
      for (i = 0; i < 2; i++) { var r0 = tp(-H * 0.02, H * (0.38 + i * 0.12)), r1 = tp(H * 0.15, H * (0.38 + i * 0.12)); c.beginPath(); c.moveTo(r0.x, r0.y); c.lineTo(r1.x, r1.y); c.stroke(); }
      for (i = 0; i <= 8; i++) { var bb = tp(-H * 0.12 + i * H * 0.036, H * (0.03 + 0.1 * Math.sin(Math.PI * i / 8))); c.fillStyle = i % 2 ? DK.gold2 : '#8A5A1A'; c.beginPath(); c.arc(bb.x, bb.y, H * 0.022, 0, 6.283); c.fill(); }
      // 머리: 상대 쪽(dir)을 바라봐요
      var hd = tp(H * 0.1, -H * 0.15);
      dkHead(c, hd.x, hd.y, H * 0.34, { eye: smooth((since - 200) / 250), rage: smooth((d + 250) / 200) * fade, a: 0.97 * a, look: dir });
      c.save(); c.globalCompositeOperation = 'lighter'; var ee = smooth((since - 200) / 250) * a, hw = H * 0.34 * 0.46;
      if (ee > 0.01) [-1, 1].forEach(function (sd) { glow(c, hd.x + dir * hw * 0.36 + sd * hw * 0.42 * (sd === -dir ? 0.82 : 1), hd.y - H * 0.34 * 0.06, H * 0.05, '#FFB02E', ee); });
      c.restore();
      // 앞팔 + 방망이(휘두를 때 잔상)
      if (s3 > 0.02 && d < 90) { c.globalCompositeOperation = 'lighter'; var spd = d < 0 ? Math.sin(Math.PI * s3) : 1 - d / 90; for (i = 1; i <= 7; i++) dkClub(c, hx - Math.cos(A2) * L2 * 0.04 * i, hy - Math.sin(A2) * L2 * 0.04 * i, C - dir * 0.13 * i * spd, clubL, a * 0.2 * spd * (8 - i) / 7, 0.9); c.globalCompositeOperation = 'source-over'; }
      dkClub(c, hx, hy, C, clubL, a, smooth((d + 450) / 400));
      limb(shF.x, shF.y, ex, ey, hx, hy, aw, 1);
      c.restore(); // 땅 가림 해제
      // 솟을 때 튀는 흙덩이·먼지
      if (since < 900) {
        c.globalCompositeOperation = 'source-over';
        for (i = 0; i < 18; i++) { var st0 = rnd(i + 3) * 380, q2 = (since - st0) / 700; if (q2 <= 0 || q2 >= 1) continue; var va = -Math.PI * (0.15 + 0.7 * rnd(i + 9)), vv = H * (0.6 + 0.9 * rnd(i + 1)), rx2 = gx + Math.cos(va) * vv * q2 * 0.8 + (rnd(i) - 0.5) * H * 0.5, ry2 = gy + Math.sin(va) * vv * q2 + H * 1.6 * q2 * q2; if (ry2 > gy) continue; var rs = s * (0.12 + 0.18 * rnd(i + 4)); c.globalAlpha = a * (1 - q2 * 0.5); c.fillStyle = i % 3 ? '#1A1512' : '#3A2A1A'; c.save(); c.translate(rx2, ry2); c.rotate(q2 * 8 * (rnd(i) - 0.5)); c.fillRect(-rs, -rs * 0.7, rs * 2, rs * 1.4); c.restore(); }
        c.globalCompositeOperation = 'lighter'; for (i = 0; i < 6; i++) glow(c, gx + (i - 2.5) * H * 0.14, gy - s * 0.3, H * 0.16, '#6A4A2A', 0.3 * quake * a);
      }
      // 타격 순간: 공 자리에서 큰 섬광과 고리
      if (d >= 0 && d < 450) {
        var k = d / 450;
        c.globalCompositeOperation = 'lighter'; glow(c, hbx, hby, s * (1.8 + 3.6 * k), DK.ember, (1 - k) * 0.95); glow(c, hbx, hby, s * 1.3, '#FFFFFF', (1 - k) * (1 - k));
        c.globalAlpha = 1 - k; c.strokeStyle = DK.gold2; c.lineWidth = 3 * (1 - k) + 0.5; c.beginPath(); c.ellipse(hbx, hby, s * (0.5 + 3 * k), s * (0.9 + 4 * k), 0, 0, 6.283); c.stroke();
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.beginPath(); for (i = 0; i < 12; i++) { var ra = i * 0.5236 + 0.2; c.moveTo(hbx + Math.cos(ra) * s * (0.6 + 2 * k), hby + Math.sin(ra) * s * (0.6 + 2 * k)); c.lineTo(hbx + Math.cos(ra) * s * (1.2 + 4 * k), hby + Math.sin(ra) * s * (1.2 + 4 * k)); } c.stroke();
      }
      c.restore();
      return;
    }
    // front: 강타 꼬리(검붉은 불꽃 + 금빛 심지)와 착지 대폭발
    c.save(); c.globalCompositeOperation = 'lighter';
    if (d >= 0 && t < o.landT + 30) {
      var pts = [];
      for (i = 0; i <= 10; i++) { var pb = this.replay.ballAt(t - i * 14); if (!pb.vis) break; pts.push({ x: this.X(pb.x), y: this.Y(pb.y) - s * 0.2 }); }
      for (i = 0; i < pts.length - 1; i++) { var f = 1 - i / pts.length; taper(c, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, s * 0.75 * f, s * 0.6 * f, DK.ember, 0.7 * f); taper(c, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y, s * 0.3 * f, s * 0.22 * f, DK.gold2, 0.9 * f); }
      if (pts.length) { glow(c, pts[0].x, pts[0].y, s * 1.3, DK.ember, 0.8); glow(c, pts[0].x, pts[0].y, s * 0.5, '#FFF2D0', 1); }
    }
    if (dl >= 0 && dl < DK_LAND_MS && o.landX != null) {
      var lx = this.X(o.landX), lyy = this.Y(o.landY), e1 = easeOut(dl / 700), fa = 1 - dl / DK_LAND_MS;
      // (12/13) 더 강렬하게: 화면 섬광 → 솟는 충격 돔 → 지연 2차 충격파 → 날아가는 돌덩이 → 오래 남는 불탄 구덩이
      var Wd = this.w, Hd = this.h;
      c.save(); c.globalCompositeOperation = 'source-over'; c.globalAlpha = Math.min(1, fa * 1.3); c.fillStyle = '#0A0605'; c.beginPath(); c.ellipse(lx, lyy + 1, s * 2.2 * smooth(dl / 100), s * 0.4 * smooth(dl / 100), 0, 0, 6.283); c.fill(); c.restore();
      gRing(c, lx, lyy + 1, s * 2.2 * smooth(dl / 100), s * 0.4 * smooth(dl / 100), DK.ember, fa * (0.7 + 0.3 * Math.sin(t / 60)), 2);
      if (dl < 280) { c.globalAlpha = 1; c.fillStyle = colorA(dl < 80 ? '#FFFFFF' : DK.ember, (dl < 80 ? 0.6 : 0.4) * (1 - dl / 280)); c.fillRect(-Wd, -Hd, Wd * 3, Hd * 3); }
      if (dl < 750) { var dome = easeOut(dl / 420), dR = s * (2 + 8 * dome); c.globalAlpha = 1; var dg = c.createRadialGradient(lx, lyy, dR * 0.2, lx, lyy, dR); dg.addColorStop(0, colorA('#FFF2D0', 0.25 * (1 - dl / 750))); dg.addColorStop(0.75, colorA(DK.ember, 0.4 * (1 - dl / 750))); dg.addColorStop(1, colorA(DK.ember, 0)); c.fillStyle = dg; c.beginPath(); c.ellipse(lx, lyy, dR, dR * 0.75, 0, Math.PI, 6.283); c.closePath(); c.fill(); }
      var d2 = dl - 170; if (d2 > 0 && d2 < 1000) { var e2 = easeOut(d2 / 1000); gRing(c, lx, lyy, s * (1 + 13 * e2), s * (0.2 + 1.8 * e2), DK.ember, (1 - d2 / 1000) * 0.55, 6); gRing(c, lx, lyy, s * (1 + 13 * e2), s * (0.2 + 1.8 * e2), DK.gold2, (1 - d2 / 1000) * 0.85, 2); }
      for (i = 0; i < 3; i++) { var pd = dl - i * 90, pq = Math.sin(Math.PI * clamp(pd / 800, 0, 1)); if (pq <= 0.01) continue; var pxx = lx + (i - 1) * s * 1.6, ph2 = s * (5 + 3 * (i === 1)) * pq, pgg = c.createLinearGradient(0, lyy, 0, lyy - ph2); pgg.addColorStop(0, colorA('#FFE2A0', 0.6 * pq)); pgg.addColorStop(0.3, colorA(DK.ember, 0.55 * pq)); pgg.addColorStop(1, colorA(DK.ember, 0)); c.globalAlpha = 1; c.fillStyle = pgg; c.fillRect(pxx - s * 0.35 * pq, lyy - ph2, s * 0.7 * pq, ph2); }
      for (i = 0; i < 24; i++) { var ra = -Math.PI * (0.12 + 0.76 * rnd(i + 51)), rv = s * (6 + 10 * rnd(i + 57)), q3 = dl / 1000, rxx = lx + Math.cos(ra) * rv * q3, ryy = lyy + Math.sin(ra) * rv * q3 + 0.5 * s * 14 * q3 * q3; if (ryy > this.ground + 2) continue; var rsz = s * (0.14 + 0.24 * rnd(i + 59)); c.save(); c.globalCompositeOperation = 'source-over'; c.globalAlpha = Math.min(1, fa * 1.4); c.translate(rxx, ryy); c.rotate(q3 * 10 * (rnd(i + 61) - 0.5)); c.fillStyle = '#16110D'; c.strokeStyle = DK.ember; c.lineWidth = 1; c.beginPath(); c.moveTo(-rsz, -rsz * 0.4); c.lineTo(-rsz * 0.2, -rsz * 0.8); c.lineTo(rsz, -rsz * 0.2); c.lineTo(rsz * 0.5, rsz * 0.7); c.lineTo(-rsz * 0.7, rsz * 0.5); c.closePath(); c.fill(); c.stroke(); c.restore(); }
      for (i = 0; i < 14; i++) { var up2 = ((dl / 1600) + rnd(i + 71)) % 1; glow(c, lx + (rnd(i + 73) - 0.5) * s * 4, lyy - up2 * s * 5, s * 0.1, i % 2 ? DK.gold2 : DK.ember, fa * Math.sin(Math.PI * up2)); }
      c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1;
      glow(c, lx, lyy, s * (3 + 7 * e1), DK.ember, 0.95 * fa); glow(c, lx, lyy - s * 1.2 * e1, s * (1.5 + 3 * e1), DK.gold, 0.6 * fa); glow(c, lx, lyy, s * 1.2, '#FFFFFF', Math.max(0, 1 - dl / 220));
      for (i = 0; i < 3; i++) { c.globalAlpha = fa * (0.9 - i * 0.25); c.strokeStyle = i ? DK.gold2 : '#FFFFFF'; c.lineWidth = 3 - i * 0.8; c.beginPath(); c.ellipse(lx, lyy, s * (0.6 + (5 + i * 2.5) * e1), s * (0.12 + (0.9 + i * 0.3) * e1), 0, 0, 6.283); c.stroke(); }
      c.globalAlpha = 1;
      var pil = Math.sin(Math.PI * clamp(dl / 900, 0, 1));
      if (pil > 0.01) { var pg = c.createLinearGradient(0, lyy, 0, lyy - s * 11 * pil); pg.addColorStop(0, colorA('#FFF2D0', 0.85 * pil)); pg.addColorStop(0.25, colorA(DK.ember, 0.8 * pil)); pg.addColorStop(1, colorA(DK.gold, 0)); c.fillStyle = pg; c.fillRect(lx - s * 1.2 * pil, lyy - s * 11 * pil, s * 2.4 * pil, s * 11 * pil); }
      for (i = 0; i < 46; i++) { var pa = -Math.PI * (0.06 + 0.88 * rnd(i + 31)), v0 = s * (5 + 9 * rnd(i + 7)), qq = dl / 1000, sx2 = lx + Math.cos(pa) * v0 * qq, sy2 = lyy + Math.sin(pa) * v0 * qq + 0.5 * s * 9.8 * qq * qq; if (sy2 > this.ground + 2) continue; glow(c, sx2, sy2, s * (0.08 + 0.12 * rnd(i)), i % 3 ? DK.gold2 : DK.ember, fa); }
      for (var lyr = 0; lyr < 2; lyr++) { // 바닥 균열(검은 선 위에 달아오른 선)
        c.globalCompositeOperation = lyr ? 'lighter' : 'source-over'; c.globalAlpha = lyr ? 0.9 * fa : Math.min(1, fa * 1.5) * 0.8; c.strokeStyle = lyr ? DK.ember : '#050302'; c.lineWidth = lyr ? 1.2 : 3;
        for (i = 0; i < 8; i++) { var side = i % 2 ? 1 : -1, len = s * (1.2 + 2.6 * rnd(i + 3)) * smooth(dl / 140); c.beginPath(); c.moveTo(lx, lyy + 1); c.lineTo(lx + side * len * 0.45, lyy + 1 + s * 0.1 * rnd(i)); c.lineTo(lx + side * len, lyy + 1 + s * 0.05 * rnd(i + 2)); c.stroke(); }
      }
      var ta = o.ground ? smooth(dl / 120) * (1 - smooth((dl - 1000) / 400)) : 0; // 글자는 바닥에 꽂혔을 때만
      if (ta > 0.01) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; font(c, Math.max(13, Math.round(s * 0.8)), 900); c.textAlign = 'center'; c.shadowColor = colorA(DK.ember, 0.95); c.shadowBlur = s * 0.6; var tyy = lyy - s * (3.2 + 0.6 * easeOut(dl / 500)); c.fillStyle = DK.gold2; c.fillText('도깨비 방망이!', lx, tyy); }
    }
    c.restore();
  };
  // (12/13 v2) 도깨비불: 더 신비롭게
  //   back: 코트가 푸른 밤 안개로 가라앉고(위는 짙게, 바닥엔 흐르는 안개 띠), 혼불이 꼬리를 흔들며 피어올라요. 공이 지나는 길 아래 바닥엔 희미한 부적 원이 따라가요. 상대 머리 위엔 '?'
  //   front: 타격 순간 공이 푸른 불꽃으로 피어나며 도는 부적 문양이 흩어져요. 도깨비불은 겹겹이 빛나는 불꽃 + 흐느적이는 잔불 꼬리 + 곁을 도는 작은 혼불 셋,
  //          가끔 깜빡 사라졌다 나타나고(아지랑이), 불꽃 속 두 눈이 깜빡여요. 착지는 소리 없이: 물결 같은 푸른 파문이 겹겹이 번지고 혼불이 나선을 그리며 하늘로
  Renderer.prototype.dkWisp = function (st, o, layer) {
    var c = this.ctx, s = this.s, t = st.t, d = t - o.hitT, dl = t - o.landT, i, id;
    var env = smooth((d + 250) / 350) * (1 - smooth((dl - 400) / 900));
    if (env <= 0.01) return;
    var CL = (this.replay.court && this.replay.court.length) || 18, X0 = this.X(-3), X1 = this.X(CL + 3), g = this.ground;
    if (layer === 'back') {
      c.save();
      var ng = c.createLinearGradient(0, 0, 0, g + s * 3); ng.addColorStop(0, 'rgba(1,4,14,0.62)'); ng.addColorStop(0.6, 'rgba(3,10,30,0.42)'); ng.addColorStop(1, 'rgba(6,22,60,0.3)');
      c.globalAlpha = env; c.fillStyle = ng; c.fillRect(X0, 0, X1 - X0, g + s * 3);
      c.globalCompositeOperation = 'lighter';
      for (i = 0; i < 3; i++) { // 바닥을 흐르는 안개 띠
        var my = g - s * (0.25 + 0.55 * i), mx = ((t / (5200 + i * 1700) + i * 0.37) % 1) * (X1 - X0) * 2 - (X1 - X0) * 0.5 + X0, mw = (X1 - X0) * 0.9;
        var mg = c.createRadialGradient(mx, my, 0, mx, my, mw * 0.5); mg.addColorStop(0, colorA(DK.wispDeep, 0.13 * env)); mg.addColorStop(1, colorA(DK.wispDeep, 0));
        c.save(); c.translate(mx, my); c.scale(1, 0.12); c.translate(-mx, -my); c.fillStyle = mg; c.beginPath(); c.arc(mx, my, mw * 0.5, 0, 6.283); c.fill(); c.restore();
      }
      for (i = 0; i < 18; i++) { // 꼬리를 흔들며 피어오르는 혼불
        var ph = (t / (2200 + 600 * rnd(i + 9)) + rnd(i)) % 1, sw = Math.sin(t / 380 + i * 1.3) * s * 0.35 * ph, ffx = X0 + rnd(i + 2) * (X1 - X0) + sw, ffy = g - s * (0.3 + 4.2 * ph), fa = env * Math.sin(Math.PI * ph);
        dkFlame(c, ffx, ffy, s * (0.07 + 0.05 * rnd(i + 4)), t, i + 80, [DK.wispDeep, DK.wisp, '#E8FBFF'], 0.55 * fa);
        glow(c, ffx, ffy, s * 0.35, DK.wisp, 0.14 * fa);
      }
      // 도깨비불이 지나는 길 아래 바닥의 희미한 부적 원
      var bb = this.replay.ballAt(t);
      if (d >= 0 && dl < 0 && bb.vis && bb.kind === 'wisp') {
        var cx = this.X(bb.x), rr = s * 1.2, sa = 0.5 * env;
        c.globalAlpha = sa; c.strokeStyle = DK.wisp; c.lineWidth = 1.2; c.beginPath(); c.ellipse(cx, g + 1, rr, rr * 0.22, 0, 0, 6.283); c.stroke();
        c.beginPath(); c.ellipse(cx, g + 1, rr * 0.7, rr * 0.7 * 0.22, 0, 0, 6.283); c.stroke();
        for (i = 0; i < 6; i++) { var a1 = t / 700 + i * 1.047, a2 = a1 + 2.094; c.beginPath(); c.moveTo(cx + Math.cos(a1) * rr, g + 1 + Math.sin(a1) * rr * 0.22); c.lineTo(cx + Math.cos(a2) * rr, g + 1 + Math.sin(a2) * rr * 0.22); c.stroke(); }
        glow(c, cx, g, s * 1.3, DK.wispDeep, 0.3 * env);
      }
      c.restore();
      if (d >= 0 && dl < 200) { // 상대는 알아채지 못해요: 공이 떠 있는 동안 머리 위에 '?'
        for (id in st.players) {
          var q = st.players[id]; if (q.team === o.team) continue;
          var qa = smooth((d - 150) / 250) * (1 - smooth(dl / 200)), bob = Math.sin(t / 220 + q.x) * s * 0.12; if (qa <= 0.01) continue;
          c.save(); c.globalAlpha = qa; font(c, Math.max(12, Math.round(s * 0.62)), 900); c.textAlign = 'center'; c.shadowColor = colorA(DK.wisp, 0.95); c.shadowBlur = s * 0.45;
          var qx = this.X(q.x), qy = g - (q.jump || 0) * s - s * 2.75 + bob; c.fillStyle = DK.wisp2; c.fillText('?', qx, qy); c.restore();
        }
      }
      return;
    }
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    // 타격 순간: 공이 푸른 불꽃으로 피어나며, 도는 부적 문양(이중 원 + 여섯 갈래 별)이 빛 가루로 흩어져요
    if (d >= 0 && d < 700) {
      var hb = this.replay.ballAt(o.hitT + 1), hx = this.X(hb.x), hy = this.Y(hb.y) - s * 0.2, k = d / 700, ka = 1 - k;
      glow(c, hx, hy, s * (1.2 + 3 * easeOut(k)), DK.wispDeep, 0.9 * ka); if (d < 140) glow(c, hx, hy, s * 1.2, '#FFFFFF', 1 - d / 140);
      var sr = s * (0.8 + 1.6 * easeOut(k)), rot = d / 260;
      c.globalAlpha = 0.9 * ka; c.strokeStyle = DK.wisp2; c.lineWidth = 1.4;
      c.beginPath(); c.arc(hx, hy, sr, 0, 6.283); c.stroke(); c.beginPath(); c.arc(hx, hy, sr * 0.78, 0, 6.283); c.stroke();
      c.beginPath(); for (i = 0; i < 6; i++) { var sa1 = rot + i * 1.047; c.moveTo(hx + Math.cos(sa1) * sr * 0.78, hy + Math.sin(sa1) * sr * 0.78); c.lineTo(hx + Math.cos(sa1 + 2.094) * sr * 0.78, hy + Math.sin(sa1 + 2.094) * sr * 0.78); } c.stroke();
      for (i = 0; i < 12; i++) { var ga = -rot * 0.7 + i * 0.5236; c.globalAlpha = 0.8 * ka; c.fillStyle = i % 2 ? DK.wisp2 : '#FFFFFF'; c.beginPath(); c.arc(hx + Math.cos(ga) * sr * 1.12, hy + Math.sin(ga) * sr * 1.12, s * 0.035, 0, 6.283); c.fill(); }
      c.fillStyle = DK.wisp2; for (i = 0; i < 22; i++) { var pa = rnd(i * 3.3 + 5) * 6.283, pd = sr * (0.9 + 1.4 * easeOut(k) * rnd(i + 7)); c.globalAlpha = 0.85 * ka * (0.4 + 0.6 * rnd(i + 2)); c.beginPath(); c.arc(hx + Math.cos(pa) * pd, hy + Math.sin(pa) * pd - s * 0.6 * k, Math.max(0.7, s * 0.03), 0, 6.283); c.fill(); }
      c.globalAlpha = 1;
    }
    // 떠내려가는 도깨비불
    if (d >= 0 && dl < 0) {
      for (i = 16; i >= 1; i--) { // 흐느적이는 잔불 꼬리
        var pb = this.replay.ballAt(t - i * 45); if (!pb.vis || pb.kind !== 'wisp') continue;
        var tk = 1 - i / 17, wv = Math.sin(t / 140 - i * 0.6) * s * 0.12 * (1 - tk);
        dkFlame(c, this.X(pb.x), this.Y(pb.y) - s * 0.2 + wv, s * 0.16 * tk, t, 30 + i, [DK.wispDeep, DK.wisp, '#E8FBFF'], 0.4 * tk);
      }
      var b = this.replay.ballAt(t);
      if (b.vis) {
        var bx = this.X(b.x), by = this.Y(b.y) - s * 0.2, blink = (t % 2300) > 2150 ? 0.25 + 0.75 * Math.abs(Math.sin((t % 2300 - 2150) / 150 * Math.PI)) : 1, br = 0.85 + 0.15 * Math.sin(t / 110);
        c.globalAlpha = 1;
        glow(c, bx, by, s * 3.0, DK.wispDeep, 0.45 * blink); glow(c, bx, by, s * 1.5, DK.wisp, 0.6 * blink * br); glow(c, bx, by, s * 0.6, '#FFFFFF', 0.5 * blink);
        dkFlame(c, bx, by, s * 0.36 * br, t, 7, [DK.wispDeep, DK.wisp, '#F2FFFF'], blink);
        dkFlame(c, bx, by + s * 0.04, s * 0.2, t, 8, [DK.wisp, '#E8FBFF', '#FFFFFF'], 0.8 * blink);
        for (i = 0; i < 3; i++) { // 곁을 도는 작은 혼불 셋(짧은 꼬리)
          for (var tr = 4; tr >= 0; tr--) {
            var oa = (t - tr * 30) / 300 + i * 2.094, ox = bx + Math.cos(oa) * s * 0.85, oy = by + Math.sin(oa) * s * 0.4 + Math.sin(oa * 2) * s * 0.1;
            if (tr === 0) dkFlame(c, ox, oy, s * 0.1, t, 20 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], 0.9 * blink);
            else { c.globalAlpha = 0.3 * (1 - tr / 5) * blink; c.fillStyle = DK.wisp; c.beginPath(); c.arc(ox, oy, s * 0.05 * (1 - tr / 6), 0, 6.283); c.fill(); }
          }
        }
        c.fillStyle = DK.wisp2; for (i = 0; i < 6; i++) { var su = ((t / 900 + rnd(i + 51)) % 1); c.globalAlpha = 0.7 * Math.sin(Math.PI * su) * blink; c.beginPath(); c.arc(bx + (rnd(i + 53) - 0.5) * s * 0.9, by - su * s * 1.4, Math.max(0.7, s * 0.03), 0, 6.283); c.fill(); }
        // 불꽃 속 두 눈(가끔 깜빡임)
        var eb = (t % 1700) < 120 ? 0.2 : 1;
        c.globalCompositeOperation = 'source-over'; c.globalAlpha = blink; c.fillStyle = 'rgba(4,10,24,0.85)';
        c.beginPath(); c.ellipse(bx - s * 0.09, by - s * 0.02, s * 0.045, s * 0.03 * eb, 0.3, 0, 6.283); c.fill();
        c.beginPath(); c.ellipse(bx + s * 0.09, by - s * 0.02, s * 0.045, s * 0.03 * eb, -0.3, 0, 6.283); c.fill();
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1;
      }
    }
    // 소리 없이 바닥에 닿음: 물결 같은 파문이 겹겹이 번지고, 혼불이 나선을 그리며 하늘로
    if (dl >= 0 && o.landX != null) {
      var lx = this.X(o.landX), ly = g, fa = 1 - clamp(dl / DK_LAND_MS, 0, 1);
      glow(c, lx, ly, s * (1.2 + 3.5 * easeOut(dl / 900)), DK.wispDeep, 0.8 * fa); glow(c, lx, ly, s * 0.9, '#FFFFFF', Math.max(0, 1 - dl / 260));
      for (i = 0; i < 4; i++) { var rd = dl - i * 180; if (rd < 0) continue; var re = easeOut(rd / 1300), ra = (1 - rd / 1300); if (ra <= 0) continue; c.globalAlpha = 0.8 * ra * fa; c.strokeStyle = i % 2 ? DK.wisp : DK.wisp2; c.lineWidth = Math.max(0.8, 2 * ra); c.beginPath(); c.ellipse(lx, ly, s * (0.4 + 5 * re), s * (0.08 + 0.7 * re), 0, 0, 6.283); c.stroke(); }
      c.globalAlpha = 1;
      for (i = 0; i < 9; i++) { // 나선으로 오르는 혼불
        var lu = clamp((dl - i * 60) / 1500, 0, 1); if (lu <= 0 || lu >= 1) continue;
        var spA = i * 0.698 + lu * 7, spR = s * (0.3 + 1.1 * lu), sx2 = lx + Math.cos(spA) * spR, sy2 = ly - s * (0.2 + 4.5 * easeOut(lu));
        dkFlame(c, sx2, sy2, s * (0.13 - 0.06 * lu), t, 40 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], fa * Math.sin(Math.PI * lu) * 1.1);
      }
      var ta = smooth(dl / 200) * (1 - smooth((dl - 1000) / 400));
      if (ta > 0.01) { c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; font(c, Math.max(13, Math.round(s * 0.72)), 900); c.textAlign = 'center'; c.shadowColor = colorA(DK.wisp, 0.95); c.shadowBlur = s * 0.55; var ty2 = ly - s * (3 + 0.5 * easeOut(dl / 900)); c.fillStyle = DK.wisp2; c.fillText('도깨비불…', lx, ty2); }
    }
    c.restore();
  };



  /* ================= (12/13) 도깨비 리그 3·4스텝 특성 연출 =================
   * 액티브: 도깨비 감투(L)·뚝딱 토스(S)·외다리 강타(WS)·홀림불(WS) → 코트 위 필드 연출(FX_FN) + 스파이크 임팩트(IMP_FN), 4스텝은 컷신(csDok)
   * 패시브: 도깨비 장난(S)·도깨비 씨름(L)·메밀묵 한 사발(L) → 선수 곁의 은은한 표식(drawDokPassives) */
  function dkHat(c, x, y, w, a) { // 감투(검은 관모 + 금테 + 양옆 날개)
    if (a <= 0.01) return;
    c.save(); c.globalAlpha = a; c.globalCompositeOperation = 'source-over';
    c.fillStyle = '#0B0B0E'; c.strokeStyle = DK.gold; c.lineWidth = Math.max(1, w * 0.06);
    c.beginPath(); c.moveTo(x - w * 0.5, y); c.lineTo(x - w * 0.42, y - w * 0.62); c.quadraticCurveTo(x, y - w * 0.82, x + w * 0.42, y - w * 0.62); c.lineTo(x + w * 0.5, y); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = DK.gold; c.fillRect(x - w * 0.52, y - w * 0.16, w * 1.04, w * 0.12);
    [-1, 1].forEach(function (sd) { c.fillStyle = '#0B0B0E'; c.beginPath(); c.ellipse(x + sd * w * 0.78, y - w * 0.42, w * 0.32, w * 0.13, sd * -0.25, 0, 6.283); c.fill(); c.stroke(); });
    c.restore();
  }
  function dkSpark(c, x, y, r, col, a) { if (a > 0.01) { glow(c, x, y, r * 2.2, col, a * 0.6); spark4(c, x, y, r, '#FFFFFF', a); } }

  function fxDokGamtu(g) { // 도깨비 감투: 머리 위에 떠 있는 감투 + 몸을 감싸는 푸른 안개 장막(모습이 흐려짐). 발동 순간엔 연기 고리와 함께 감투가 내려와요
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, x = g.x, feet = g.feet, i;
    var head = feet - s * 2.05, drop = easeOut(age / 450), hy = head - s * 0.32 - s * 1.6 * (1 - drop) + Math.sin(t / 380) * s * 0.06;
    if (a > 0.01) {
      var vg = c.createLinearGradient(0, feet, 0, feet - s * 2.6); vg.addColorStop(0, colorA(DK.wispDeep, 0.32)); vg.addColorStop(0.6, colorA(DK.wisp, 0.14)); vg.addColorStop(1, colorA(DK.wisp, 0));
      c.fillStyle = vg; c.globalAlpha = a; c.beginPath();
      for (i = 0; i <= 10; i++) { var yy = feet - s * 2.6 * i / 10; if (i) c.lineTo(x - s * 0.7 + Math.sin(i * 1.1 + t / 220) * s * 0.12, yy); else c.moveTo(x - s * 0.7, yy); }
      for (i = 10; i >= 0; i--) c.lineTo(x + s * 0.7 + Math.sin(i * 1.1 + t / 200 + 2) * s * 0.12, feet - s * 2.6 * i / 10);
      c.closePath(); c.fill();
      for (i = 0; i < 7; i++) { var ph = (t / 1400 + rnd(i)) % 1; glow(c, x + (rnd(i + 3) - 0.5) * s * 1.2, feet - ph * s * 2.6, s * 0.12, i % 2 ? DK.wisp : DK.gold2, a * 0.6 * Math.sin(Math.PI * ph)); }
      c.strokeStyle = DK.gold; c.lineWidth = 1.2; c.globalAlpha = a * 0.55; c.beginPath(); c.ellipse(x, g.gy, s * 0.95, s * 0.18, 0, 0, 6.283); c.stroke();
    }
    if (age < 700) { var k = age / 700; c.globalAlpha = 1 - k; for (i = 0; i < 10; i++) { var an = i * 0.628 + rnd(i), rr = s * (0.4 + 1.6 * easeOut(k)); glow(c, x + Math.cos(an) * rr, head + Math.sin(an) * rr * 0.5, s * (0.3 + 0.3 * k), '#2A2F45', (1 - k) * 0.7); } gRing(c, x, head, s * (0.3 + 1.4 * easeOut(k)), s * (0.15 + 0.5 * easeOut(k)), DK.gold2, (1 - k) * 0.8, 2); }
    dkHat(c, x, hy, s * 0.62, Math.max(a, smooth(age / 200)) * (g.f.win ? g.a : 1));
    c.globalCompositeOperation = 'lighter'; glow(c, x, hy - s * 0.25, s * 0.7, DK.gold, 0.25 * a);
  }
  function fxDokTtuk(g) { // 뚝딱 토스: 세터 어깨 위에 금빛 꼬마 방망이가 떠서 박자 맞춰 '뚝딱' 두드리고, 두드릴 때마다 금빛 불똥과 엽전이 튀어요
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, x = g.x, feet = g.feet, dir = g.dir, i;
    var bx = x + dir * s * 0.75, by = feet - s * 2.45 + Math.sin(t / 300) * s * 0.08, beat = (t % 900) / 900, hit = beat < 0.18 ? 1 - beat / 0.18 : 0;
    var ang = (dir > 0 ? -1.9 : -1.24) + dir * (beat < 0.18 ? 0.9 * (1 - beat / 0.18) : 0.9 * smooth((beat - 0.5) / 0.5));
    if (a > 0.01) {
      glow(c, bx, by, s * 0.9, DK.gold, 0.25 * a);
      c.globalCompositeOperation = 'source-over'; dkClub(c, bx, by, ang, s * 0.85, a, 0.3 + 0.7 * hit); c.globalCompositeOperation = 'lighter';
      var tipX = bx + Math.cos(ang) * s * 0.8, tipY = by + Math.sin(ang) * s * 0.8;
      if (hit > 0.05) { dkSpark(c, tipX, tipY, s * 0.35 * hit, DK.gold2, a * hit); gRing(c, tipX, tipY, s * (0.2 + 0.5 * (1 - hit)), s * (0.2 + 0.5 * (1 - hit)), DK.gold2, a * hit * 0.8, 1.5); }
      var bn = Math.floor(t / 900);
      for (i = 0; i < 5; i++) { var q = beat, an = -Math.PI * (0.2 + 0.6 * rnd(bn * 7 + i)), sp = s * (1.2 + 1.4 * rnd(bn * 3 + i)), px = tipX + Math.cos(an) * sp * q, py = tipY + Math.sin(an) * sp * q + s * 4 * q * q; glow(c, px, py, s * 0.07, i % 2 ? DK.gold2 : DK.ember, a * (1 - q)); }
    }
    if (age < 900) { // 발동: 머리 위로 '뚝딱!' 금빛 글자
      var k = age / 900, ta = smooth(age / 90) * (1 - smooth((age - 600) / 300)), sc = 1 + 0.6 * (1 - easeOut(age / 220));
      c.save(); c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; c.translate(x, feet - s * (3.3 + 0.4 * easeOut(k))); c.scale(sc, sc);
      font(c, Math.max(14, Math.round(s * 0.85)), 900); c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = colorA(DK.ember, 0.9); c.shadowBlur = s * 0.5; c.fillStyle = DK.gold2; c.fillText('뚝딱!', 0, 0); c.restore();
      c.globalCompositeOperation = 'lighter'; for (i = 0; i < 8; i++) { var an2 = i * 0.785 + 0.3; taper(c, x + Math.cos(an2) * s * 0.5, feet - s * 3.3 + Math.sin(an2) * s * 0.3, x + Math.cos(an2) * s * (0.6 + 1.4 * easeOut(k)), feet - s * 3.3 + Math.sin(an2) * s * (0.35 + 0.8 * easeOut(k)), 2, 0.3, DK.gold2, (1 - k) * 0.8); }
    }
  }
  function fxDokOnefoot(g) { // 외다리 강타: 한쪽 발에서 검붉은 불길이 일렁이고 바닥에 달아오른 고리. 발동 순간 '쿵' 내리찍는 충격파와 균열
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, x = g.x, feet = g.feet, gy = g.gy, dir = g.dir, i;
    var fx = x + dir * s * 0.18;
    if (a > 0.01) {
      glow(c, fx, gy - s * 0.3, s * 1.2, DK.ember, 0.35 * a);
      for (i = 0; i < 5; i++) dkFlame(c, fx + (i - 2) * s * 0.16, feet - s * 0.05, s * (0.13 + 0.05 * Math.sin(t / 120 + i)), t, 60 + i, ['#7A1208', DK.ember, '#FFE2A0'], a * (0.85 - Math.abs(i - 2) * 0.12));
      c.strokeStyle = DK.ember; c.lineWidth = 1.6; c.globalAlpha = a * (0.55 + 0.25 * Math.sin(t / 160)); c.beginPath(); c.ellipse(fx, gy, s * 0.8, s * 0.15, 0, 0, 6.283); c.stroke();
      for (i = 0; i < 6; i++) { var ph = (t / 900 + rnd(i + 9)) % 1; glow(c, fx + (rnd(i) - 0.5) * s * 0.9, feet - ph * s * 2.2, s * 0.06, i % 2 ? DK.gold2 : DK.ember, a * Math.sin(Math.PI * ph)); }
    }
    if (age < 900) {
      var k = age / 900, e1 = easeOut(age / 500);
      glow(c, fx, gy, s * (1 + 3 * e1), DK.ember, (1 - k) * 0.8); glow(c, fx, gy, s * 0.8, '#FFFFFF', Math.max(0, 1 - age / 180));
      for (i = 0; i < 3; i++) { c.globalAlpha = (1 - k) * (0.9 - i * 0.25); c.strokeStyle = i ? DK.gold2 : '#FFFFFF'; c.lineWidth = 2.4 - i * 0.6; c.beginPath(); c.ellipse(fx, gy, s * (0.4 + (2.6 + i * 1.3) * e1), s * (0.08 + (0.45 + i * 0.15) * e1), 0, 0, 6.283); c.stroke(); }
      c.globalCompositeOperation = 'source-over'; c.strokeStyle = colorA('#120402', 0.85 * (1 - k)); c.lineWidth = 2.4;
      for (i = 0; i < 6; i++) { var sd = i % 2 ? 1 : -1, ln = s * (0.8 + 1.6 * rnd(i + 4)) * smooth(age / 120); c.beginPath(); c.moveTo(fx, gy); c.lineTo(fx + sd * ln * 0.5, gy + s * 0.06 * rnd(i)); c.lineTo(fx + sd * ln, gy + s * 0.03); c.stroke(); }
      c.globalCompositeOperation = 'lighter'; c.strokeStyle = colorA(DK.ember, 0.9 * (1 - k)); c.lineWidth = 1;
      for (i = 0; i < 6; i++) { var sd2 = i % 2 ? 1 : -1, ln2 = s * (0.8 + 1.6 * rnd(i + 4)) * smooth(age / 120); c.beginPath(); c.moveTo(fx, gy); c.lineTo(fx + sd2 * ln2, gy + s * 0.03); c.stroke(); }
    }
  }
  function fxDokLure(g) { // 홀림불: 공격수 곁을 도는 푸른 홀림불(남은 횟수만큼). 발동 순간엔 홀림불 셋이 피어올라요
    var c = g.c, s = g.s, t = g.t, age = g.age, x = g.x, feet = g.feet, f = g.f, i;
    var left = f.shots ? Math.max(0, f.shots.n - f.shots.filter(function (q) { return q <= t; }).length) : 2, a = smooth(age / 250) * clamp(g.rem / 400, 0, 1);
    for (i = 0; i < Math.max(left, 0); i++) {
      var an = t / 520 + i * 6.283 / Math.max(1, left), ox = x + Math.cos(an) * s * 0.85, oy = feet - s * 1.5 + Math.sin(an) * s * 0.35;
      glow(c, ox, oy, s * 0.7, DK.wispDeep, 0.5 * a); dkFlame(c, ox, oy, s * 0.16, t, 80 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], a);
    }
    if (age < 800) { var k = age / 800; for (i = 0; i < 3; i++) { var up = s * (0.4 + 2.2 * easeOut(k)); dkFlame(c, x + (i - 1) * s * 0.6, feet - up * (i === 1 ? 1.15 : 0.9), s * 0.22 * (1 - 0.4 * k), t, 90 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], 1 - k); } glow(c, x, feet - s, s * 2 * easeOut(k), DK.wispDeep, (1 - k) * 0.6); }
  }
  function impDokOnefoot(g) { // 외다리 강타 스파이크: 검붉은 섬광 + 불꽃 꼬리 + 착지 불기둥
    var c = g.c, s = g.s, age = g.age, f = g.f, st = g.st, i, bx = g.bx, by = g.by;
    if (age < 360) { var k = age / 360; glow(c, bx, by, s * 2.6 * (0.5 + 0.5 * easeOut(age / 140)), DK.ember, 0.8 * (1 - k)); glow(c, bx, by, s, '#FFFFFF', 0.9 * (1 - k)); gRing(c, bx, by, s * (0.3 + 1.5 * easeOut(k)), s * (0.3 + 1.5 * easeOut(k)), DK.gold2, (1 - k) * 0.8, 2.2); }
    var flight = f.landT != null ? f.landT - f.t + 100 : 700;
    if (age < flight && st.ball.vis && st.ball.kind === 'spike') {
      var tp = g.R.trailPts(st, 12, 14), n = tp.n;
      if (n >= 2) { taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 1.1, s * 0.06, DK.ember, 0.6); taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.35, s * 0.03, DK.gold2, 0.95); var fl = Math.floor(g.t / 45); for (i = 1; i < n; i += 2) glow(c, tp.x[i] + (rnd(fl + i) - 0.5) * s * 0.5, tp.y[i] + (rnd(fl + i * 3) - 0.5) * s * 0.5, s * 0.12 * (1 - i / n), i % 4 ? DK.ember : DK.gold2, 0.9 * (1 - i / n)); }
      if (n >= 1) { glow(c, tp.x[0], tp.y[0], s * 1.1, DK.ember, 0.8); glow(c, tp.x[0], tp.y[0], s * 0.4, '#FFF2D0', 1); }
    }
    if (f.ground && f.landT != null && f.landX != null) {
      var ld = g.t - f.landT; if (ld >= 0 && ld < 900) { var lx = g.R.X(f.landX), ly = g.R.ground, q = ld / 900, pil = Math.sin(Math.PI * clamp(ld / 600, 0, 1));
        glow(c, lx, ly, s * (1.5 + 3 * easeOut(ld / 500)), DK.ember, 0.8 * (1 - q)); gRing(c, lx, ly, s * (0.4 + 3 * easeOut(ld / 600)), s * (0.1 + 0.5 * easeOut(ld / 600)), DK.gold2, (1 - q) * 0.9, 2);
        if (pil > 0.01) { var pg = c.createLinearGradient(0, ly, 0, ly - s * 4 * pil); pg.addColorStop(0, colorA(DK.ember, 0.7 * pil)); pg.addColorStop(1, colorA(DK.gold, 0)); c.globalAlpha = 1; c.fillStyle = pg; c.fillRect(lx - s * 0.5 * pil, ly - s * 4 * pil, s * pil, s * 4 * pil); } }
    }
  }
  function impDokLure(g) { // 홀림불 스파이크: 공이 푸른 홀림불을 두르고 일렁이는 잔상을 남겨요. 받는 쪽엔 흔들리는 '?'
    var c = g.c, s = g.s, age = g.age, f = g.f, st = g.st, i, bx = g.bx, by = g.by;
    if (age < 400) { var k = age / 400; glow(c, bx, by, s * 2 * (0.5 + 0.5 * easeOut(age / 150)), DK.wispDeep, 0.8 * (1 - k)); glow(c, bx, by, s * 0.8, '#FFFFFF', 0.8 * (1 - k)); for (i = 0; i < 6; i++) { var an = i * 1.047 + age / 200; dkFlame(c, bx + Math.cos(an) * s * (0.4 + 0.9 * k), by + Math.sin(an) * s * (0.4 + 0.9 * k), s * 0.1, g.t, 100 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], 1 - k); } }
    var flight = f.landT != null ? f.landT - f.t + 80 : 700;
    if (age < flight && st.ball.vis && st.ball.kind === 'spike') {
      var tp = g.R.trailPts(st, 10, 22), n = tp.n;
      for (i = n - 1; i >= 1; i--) { var wob = Math.sin(g.t / 70 + i) * s * 0.15; glow(c, tp.x[i], tp.y[i] + wob, s * 0.35 * (1 - i / n), DK.wisp, 0.5 * (1 - i / n)); }
      if (n >= 1) { glow(c, tp.x[0], tp.y[0], s * 1.2, DK.wispDeep, 0.6); dkFlame(c, tp.x[0], tp.y[0] + s * 0.1, s * 0.22, g.t, 7, [DK.wispDeep, DK.wisp, '#F2FFFF'], 0.95); }
    }
    if (f.landT != null && f.landX != null) { var ld = g.t - f.landT; if (ld >= 0 && ld < 800) { var lx = g.R.X(f.landX), ly = g.R.ground, q = ld / 800; glow(c, lx, ly, s * (1 + 2.5 * easeOut(ld / 500)), DK.wispDeep, 0.7 * (1 - q)); for (i = 0; i < 4; i++) dkFlame(c, lx + (i - 1.5) * s * 0.45 * easeOut(q), ly - s * (0.2 + 1.6 * easeOut(q)) * (i % 2 ? 0.7 : 1), s * 0.12, g.t, 110 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], 1 - q); } }
  }

  /* ===== (v26) 개성 특성 연출: 환영 페이크·카운터 토스·역습 디그·생명 착취 ===== */
  var V26_CS = { phantom_feint: 1, counter_set: 1, riposte_dig: 1, life_drain: 1 };
  // 컷신 시그니처. layer 0 = 실루엣 뒤, 1 = 앞. v = 피크 뒤 ms
  Renderer.prototype.csV26 = function (c, key, layer, u, cx, cy, S, dir, fa, pal) {
    var w = this.w, h = this.h, v = u - CS_PEAK, i, k, x, y, a;
    if (v < -200 || fa <= 0.01) return;
    if (key === 'phantom_feint') { // 실루엣이 셋으로 갈라지는 신기루 + 위에서 '톡' 떨어지는 공 하나
      if (layer === 0) {
        for (i = 0; i < 9; i++) { // 일렁이는 열기 띠
          y = h * (0.12 + i * 0.1); a = 0.18 * fa * smooth((v + 200) / 300);
          c.globalAlpha = a; c.strokeStyle = i % 2 ? pal.main : pal.acc; c.lineWidth = 1.4; c.beginPath();
          for (x = 0; x <= w; x += 18) { var yy = y + Math.sin(x / 40 + u / 120 + i) * S * 0.012; if (x) c.lineTo(x, yy); else c.moveTo(x, yy); }
          c.stroke();
        }
        return;
      }
      var sp = easeOut(clamp((v + 100) / 420, 0, 1));
      for (i = -1; i <= 1; i += 2) { // 좌우로 갈라져 흐려지는 분신 고리
        x = cx + i * S * 0.32 * sp; a = fa * (1 - smooth((v - 300) / 400)) * 0.7;
        glow(c, x, cy - S * 0.1, S * 0.42, pal.main, 0.35 * a); gRing(c, x, cy - S * 0.15, S * 0.2, S * 0.26, pal.hi, a * 0.6, 1.4);
      }
      var bt = clamp((v - 120) / 700, 0, 1), bx = cx + dir * S * (0.35 + 0.5 * bt), by = h * 0.18 + (h * 0.62) * bt * bt; // 살짝 떨어지는 공
      if (v > 120) { glow(c, bx, by, S * 0.12, pal.acc, 0.8 * fa); glow(c, bx, by, S * 0.04, '#FFFFFF', fa); for (i = 1; i < 6; i++) glow(c, bx - dir * S * 0.05 * i, by - S * 0.06 * i * (1 - bt), S * 0.03, pal.main, 0.4 * fa * (1 - i / 6)); }
      if (bt >= 1) { k = clamp((v - 820) / 400, 0, 1); gRing(c, bx, by + S * 0.02, S * 0.4 * easeOut(k), S * 0.08 * easeOut(k), pal.hi, (1 - k) * fa, 2); }
    } else if (key === 'counter_set') { // 날아든 강타 줄기가 육각 거울에 막혀 번개로 튕겨 나가요
      if (layer === 0) { glow(c, cx, cy, S * 0.9, pal.acc, 0.25 * fa * smooth((v + 200) / 300)); return; }
      var mx = cx + dir * S * 0.42, my = cy - S * 0.05, inK = clamp((v + 200) / 200, 0, 1);
      var sx = mx + dir * w * 0.7 * (1 - inK), sy = my - h * 0.35 * (1 - inK); // 들어오는 공
      if (v < 0) { taper(c, sx, sy, sx + dir * S * 0.6, sy - S * 0.3, S * 0.05, S * 0.01, pal.acc, 0.9 * fa); glow(c, sx, sy, S * 0.08, '#FFFFFF', fa); }
      var hk = smooth((v + 40) / 120) * (1 - smooth((v - 600) / 300)) * fa; // 육각 거울
      if (hk > 0.01) { c.globalAlpha = hk; c.strokeStyle = pal.hi; c.lineWidth = 2.4; hexPath2(c, mx, my, S * 0.22, S * 0.3); c.stroke(); c.globalAlpha = hk * 0.25; c.fillStyle = pal.main; hexPath2(c, mx, my, S * 0.22, S * 0.3); c.fill(); }
      if (v > 0) { // 튕겨 나가는 번개
        k = easeOut(clamp(v / 300, 0, 1)); var ex = mx + dir * w * 0.8 * k, ey = my - h * 0.1 * k, ba = fa * (1 - smooth((v - 500) / 300));
        c.globalAlpha = ba; c.strokeStyle = pal.main; c.lineWidth = 3; c.beginPath(); bolt(c, mx, my, ex, ey, 11 + Math.floor(u / 60), S * 0.05, 8); c.stroke();
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.beginPath(); bolt(c, mx, my, ex, ey, 17 + Math.floor(u / 60), S * 0.03, 8); c.stroke();
        glow(c, ex, ey, S * 0.2, pal.acc, ba); glow(c, mx, my, S * 0.35 * (1 - k * 0.5), '#FFFFFF', ba * 0.8);
      }
    } else if (key === 'riposte_dig') { // 아래에서 위로 그어 올리는 초승달 칼날 + 되돌아가는 줄기
      if (layer === 0) { glow(c, cx, h * 0.98, S * 0.8, pal.acc, 0.3 * fa); return; }
      k = easeOut(clamp((v + 80) / 260, 0, 1)); var r = S * 0.55, a0 = dir > 0 ? Math.PI * 0.75 : Math.PI * 0.25, sweep = -dir * Math.PI * 0.9 * k;
      a = fa * (1 - smooth((v - 500) / 400));
      c.globalAlpha = a; c.strokeStyle = pal.main; c.lineWidth = S * 0.05; c.beginPath(); c.arc(cx + dir * S * 0.1, cy, r, a0, a0 + sweep, dir > 0); c.stroke();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = S * 0.015; c.beginPath(); c.arc(cx + dir * S * 0.1, cy, r, a0, a0 + sweep, dir > 0); c.stroke();
      if (v > 120) { var q = easeOut(clamp((v - 120) / 380, 0, 1)), qx = cx + dir * (S * 0.5 + w * 0.6 * q), qy = cy - S * 0.3 - h * 0.25 * q * (1 - q); taper(c, qx, qy, qx - dir * S * 0.7, qy + S * 0.1, S * 0.07, S * 0.01, pal.acc, a); glow(c, qx, qy, S * 0.12, '#FFFFFF', a); }
    } else if (key === 'life_drain') { // 화면 가장자리에서 붉은 기운이 실루엣 가슴으로 빨려 들고, 심장 박동 고리
      if (layer === 0) { var hb = Math.max(Math.exp(-((u % 520) / 520) * 9), 0); glow(c, cx, cy, S * (0.7 + 0.2 * hb), pal.main, (0.25 + 0.25 * hb) * fa); return; }
      for (i = 0; i < 26; i++) {
        var pk = ((u / 900 + rnd(i)) % 1), an = rnd(i + 3) * 6.283, rr = S * (1.4 - 1.3 * pk);
        x = cx + Math.cos(an) * rr * 1.3; y = cy + Math.sin(an) * rr * 0.8;
        glow(c, x, y, S * (0.03 + 0.02 * rnd(i + 5)), i % 3 ? pal.main : pal.acc, Math.sin(Math.PI * pk) * fa * 0.9);
      }
      for (i = 0; i < 2; i++) { k = clamp((v - i * 260) / 600, 0, 1); if (k > 0 && k < 1) gRing(c, cx, cy, S * (0.2 + 0.9 * easeOut(k)), S * (0.2 + 0.9 * easeOut(k)), pal.hi, (1 - k) * fa * 0.8, 2); }
    }
  };
  function fxFeint(g) { // 환영 페이크: 공격수 양옆에 흐릿한 분신 둘(남은 횟수만큼 진하게) + 발밑 보라 안개
    var c = g.c, s = g.s, t = g.t, x = g.x, feet = g.feet, f = g.f, i, pal = g.pal;
    var left = f.shots ? Math.max(0, f.shots.n - f.shots.filter(function (q) { return q <= t; }).length) : 2, a = smooth(g.age / 250) * clamp(g.rem / 400, 0, 1);
    for (i = -1; i <= 1; i += 2) {
      var off = s * (0.7 + 0.15 * Math.sin(t / 180 + i)), gx = x + i * off, ga = a * (0.25 + 0.15 * left);
      glow(c, gx, feet - s * 1.1, s * 0.9, pal.main, ga * 0.6); gRing(c, gx, feet - s * 1.5, s * 0.22, s * 0.28, pal.hi, ga, 1.2);
      c.globalAlpha = ga * 0.6; c.strokeStyle = pal.hi; c.lineWidth = s * 0.08; c.beginPath(); c.moveTo(gx, feet - s * 1.2); c.lineTo(gx, feet - s * 0.4); c.stroke();
    }
    gRing(c, x, g.gy, s * 1.1, s * 0.22, pal.acc, a * 0.6, 1.5);
  }
  function fxCounter(g) { // 카운터 토스: 세터 앞에 번쩍이는 육각 거울 + 튕겨 나가는 번개 두 갈래
    var c = g.c, s = g.s, age = g.age, x = g.x, cy = g.cy, dir = g.dir, pal = g.pal, k = clamp(age / 1400, 0, 1), a = 1 - smooth((age - 900) / 500);
    var mx = x + dir * s * 0.8;
    c.globalAlpha = a; c.strokeStyle = pal.hi; c.lineWidth = 2; hexPath2(c, mx, cy, s * 0.55 * (0.6 + 0.4 * easeOut(age / 200)), s * 0.8 * (0.6 + 0.4 * easeOut(age / 200))); c.stroke();
    glow(c, mx, cy, s * 1.6, pal.main, 0.5 * a * (1 - k));
    if (age > 120 && age < 700) { var q = easeOut((age - 120) / 580); c.globalAlpha = a; c.strokeStyle = pal.acc; c.lineWidth = 2; c.beginPath(); bolt(c, mx, cy, mx + dir * s * 5 * q, cy - s * 1.5 * q, 23 + Math.floor(g.t / 60), s * 0.2, 6); bolt(c, mx, cy, mx + dir * s * 4 * q, cy + s * 0.6 * q, 29 + Math.floor(g.t / 60), s * 0.2, 6); c.stroke(); }
  }
  function fxRiposte(g) { // 역습 디그: 리베로 발밑에 도는 칼날 고리 두 개 + 손끝 연두 빛
    var c = g.c, s = g.s, t = g.t, x = g.x, feet = g.feet, pal = g.pal, a = g.a, i;
    for (i = 0; i < 3; i++) { var an = t / 300 * (i % 2 ? -1 : 1) + i * 2.09; c.globalAlpha = 0.7 * a; c.strokeStyle = i % 2 ? pal.acc : pal.main; c.lineWidth = 2; c.beginPath(); c.ellipse(x, g.gy, s * (1.0 + 0.2 * i), s * (0.2 + 0.04 * i), 0, an, an + 1.6); c.stroke(); }
    glow(c, x + g.dir * s * 0.4, feet - s * 0.9, s * 0.6, pal.main, 0.4 * a);
  }
  function fxDrain(g) { // 생명 착취: 몸을 감싼 진홍 안개 + 천천히 맥박 치는 고리
    var c = g.c, s = g.s, t = g.t, x = g.x, feet = g.feet, pal = g.pal, a = g.a, i, hb = Math.exp(-((t % 700) / 700) * 8);
    glow(c, x, feet - s * 1.1, s * (1.3 + 0.3 * hb), pal.main, (0.3 + 0.25 * hb) * a);
    gRing(c, x, g.gy, s * (0.9 + 0.5 * hb), s * (0.18 + 0.1 * hb), pal.acc, a * 0.7, 1.5);
    for (i = 0; i < 6; i++) { var ph = ((t / 900 + rnd(i)) % 1); glow(c, x + (rnd(i + 2) - 0.5) * s * 1.4, feet - s * (0.2 + 2 * ph), s * 0.1, i % 2 ? pal.main : pal.acc, Math.sin(Math.PI * ph) * a); }
  }
  function impTrail(g, col1, col2, wid, n) { // 공 꼬리(공통)
    var st = g.st, f = g.f, flight = f.landT != null ? f.landT - f.t + 80 : 700, c = g.c, s = g.s;
    if (!(g.age < flight && st.ball.vis)) return;
    var tp = g.R.trailPts(st, n || 12, 16), m = tp.n;
    if (m >= 2) { taper(c, tp.x[0], tp.y[0], tp.x[m - 1], tp.y[m - 1], s * wid, s * 0.05, col1, 0.6); taper(c, tp.x[0], tp.y[0], tp.x[m - 1], tp.y[m - 1], s * wid * 0.35, s * 0.02, col2, 0.95); }
    if (m >= 1) glow(c, tp.x[0], tp.y[0], s * 0.8, col1, 0.7);
  }
  function impLand(g, col, big) {
    var f = g.f; if (!(f.ground && f.landT != null && f.landX != null)) return;
    var ld = g.t - f.landT; if (ld < 0 || ld >= 800) return;
    var lx = g.R.X(f.landX), ly = g.R.ground, q = ld / 800, s = g.s;
    glow(g.c, lx, ly, s * (1 + 2.4 * big * easeOut(ld / 500)), col, 0.75 * (1 - q)); gRing(g.c, lx, ly, s * (0.3 + 2.6 * big * easeOut(q)), s * (0.08 + 0.4 * big * easeOut(q)), '#FFFFFF', (1 - q) * 0.8, 2);
  }
  function impFeint(g) { // 환영 페이크: 강타처럼 번쩍(가짜) → 공이 셋으로 갈라졌다가 하나만 살짝 떨어져요
    var c = g.c, s = g.s, age = g.age, pal = g.pal, i;
    if (age < 300) { var k = age / 300; glow(c, g.bx, g.by, s * 2 * (1 - k), pal.main, 0.7 * (1 - k)); for (i = -1; i <= 1; i += 2) glow(c, g.bx + i * s * 1.2 * easeOut(k), g.by - s * 0.3 * k, s * 0.35, pal.hi, 0.7 * (1 - k)); }
    impTrail(g, pal.main, pal.hi, 0.5, 10);
    impLand(g, pal.acc, 0.6);
  }
  function impCounter(g) { // 카운터 속공: 금빛 번개 꼬리
    var c = g.c, s = g.s, age = g.age, pal = g.pal;
    if (age < 320) { var k = age / 320; glow(c, g.bx, g.by, s * 2.6 * (0.5 + 0.5 * easeOut(age / 120)), pal.main, 0.85 * (1 - k)); c.globalAlpha = 1 - k; c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.5; c.beginPath(); for (var i = 0; i < 5; i++) bolt(c, g.bx, g.by, g.bx + Math.cos(i * 1.26) * s * 1.6 * easeOut(k), g.by + Math.sin(i * 1.26) * s * 1.6 * easeOut(k), 40 + i, s * 0.1, 4); c.stroke(); }
    impTrail(g, pal.acc, pal.main, 1.0, 12);
    impLand(g, pal.main, 1);
  }
  function impRiposte(g) { // 역습: 받은 자리에서 초승달 빛을 긋고 연두 줄기로 되돌아가요
    var c = g.c, s = g.s, age = g.age, pal = g.pal;
    if (age < 380) { var k = easeOut(age / 380); c.globalAlpha = 1 - age / 380; c.strokeStyle = pal.main; c.lineWidth = s * 0.18; c.beginPath(); c.arc(g.bx, g.by + s * 0.4, s * 1.1, g.dir > 0 ? Math.PI * 0.9 : Math.PI * 0.1, (g.dir > 0 ? Math.PI * 0.9 : Math.PI * 0.1) - g.dir * Math.PI * 0.9 * k, g.dir > 0); c.stroke(); glow(c, g.bx, g.by, s * 1.4, pal.acc, 0.7 * (1 - age / 380)); }
    impTrail(g, pal.main, pal.hi, 0.7, 12);
    impLand(g, pal.acc, 0.8);
  }
  function impDrain(g) { // 생명 착취 스파이크: 진홍 꼬리
    var pal = g.pal;
    if (g.age < 260) glow(g.c, g.bx, g.by, g.s * 2 * (1 - g.age / 260), pal.main, 0.8 * (1 - g.age / 260));
    impTrail(g, pal.main, pal.hi, 0.8, 12);
    impLand(g, pal.acc, 0.8);
  }
  function impDrainFlow(g) { // 맞은 선수에게서 붉은 구슬이 빠져나와 공격 팀 선수들에게 흘러가요 + '+회복' 숫자
    var c = g.c, s = g.s, st = g.st, f = g.f, age = g.age, pal = SK_PAL.life_drain, V = st.players[f.p], i, j, R = g.R;
    if (!V) return;
    var vx = R.X(V.x), vy = R.ground - V.jump * s - s * 1.2, ids = Object.keys(st.players).filter(function (id) { return st.players[id].team === f.team; });
    if (age < 250) glow(c, vx, vy, s * 1.5 * (1 - age / 250), pal.main, 0.8);
    for (j = 0; j < ids.length; j++) {
      var P = st.players[ids[j]], px = R.X(P.x), py = R.ground - P.jump * s - s * 1.2;
      for (i = 0; i < 5; i++) {
        var k = clamp((age - i * 70 - j * 40) / 650, 0, 1); if (k <= 0 || k >= 1) continue;
        var e = easeOut(k), mx = vx + (px - vx) * e, my = vy + (py - vy) * e - Math.sin(Math.PI * e) * s * (1.5 + 0.3 * i);
        glow(c, mx, my, s * 0.22, i % 2 ? pal.main : pal.acc, 0.9 * (1 - k * 0.3)); glow(c, mx, my, s * 0.07, '#FFFFFF', 0.9);
      }
      var hk = clamp((age - 600) / 400, 0, 1); if (hk > 0 && hk < 1) glow(c, px, py, s * (0.8 + 0.6 * hk), pal.main, 0.6 * (1 - hk));
    }
    if (age > 500 && f.heal) { var ta = 1 - clamp((age - 800) / 300, 0, 1); c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; tagText(c, R.X(st.players[f.by] ? st.players[f.by].x : V.x), R.ground - s * 4.2 - (age - 500) / 1000 * s, '+' + Math.round(f.heal) + ' HP', { fs: Math.max(9, Math.min(12, s * 0.3)), color: '#FF8FA2', weight: 800 }); c.globalCompositeOperation = 'lighter'; }
  }

  // 패시브 표식(늘 은은하게): 도깨비 장난 = 머리 곁을 맴도는 작은 도깨비불, 도깨비 씨름 = 허리의 금빛 샅바, 메밀묵 한 사발 = 어깨에서 피어오르는 따뜻한 김
  var DOK_PASSIVE = { dok_prank: 1, dok_ssireum: 1, dok_muk: 1 };
  Renderer.prototype.drawDokPassives = function (st) {
    var R = this.replay, c = this.ctx, s = this.s, t = st.t, id, i;
    if (R._dokPas === undefined) { R._dokPas = []; for (id in R.players) { var P = R.players[id], ks = [P.trait && P.trait.key, P.extra && P.extra.key]; ks.forEach(function (k) { if (DOK_PASSIVE[k]) R._dokPas.push({ id: id, key: k }); }); } }
    if (!R._dokPas.length) return;
    c.save(); c.globalCompositeOperation = 'lighter';
    for (i = 0; i < R._dokPas.length; i++) {
      var d = R._dokPas[i], p = st.players[d.id]; if (!p) continue;
      var x = this.X(p.x), feet = this.ground - (p.jump || 0) * s;
      if (d.key === 'dok_prank') { var an = t / 600 + i, ox = x + Math.cos(an) * s * 0.7, oy = feet - s * 2.25 + Math.sin(an * 2) * s * 0.15; glow(c, ox, oy, s * 0.45, DK.wispDeep, 0.35); dkFlame(c, ox, oy, s * 0.09, t, 120 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], 0.75); }
      else if (d.key === 'dok_ssireum') { var wy = feet - s * 1.0, pu = 0.5 + 0.2 * Math.sin(t / 400 + i); c.strokeStyle = DK.gold; c.lineWidth = 1.6; c.globalAlpha = pu; c.beginPath(); c.ellipse(x, wy, s * 0.42, s * 0.1, 0, 0, 6.283); c.stroke(); c.globalAlpha = 1; glow(c, x, wy, s * 0.6, DK.gold, 0.18); }
      else if (d.key === 'dok_muk') { for (var j = 0; j < 3; j++) { var ph = (t / 1600 + j / 3 + i * 0.13) % 1; glow(c, x + (j - 1) * s * 0.3 + Math.sin(ph * 6 + j) * s * 0.08, feet - s * (1.9 + 1.2 * ph), s * (0.12 + 0.12 * ph), j % 2 ? '#E8C98A' : '#BFD9A0', 0.35 * Math.sin(Math.PI * ph)); } }
    }
    c.restore();
  };

  // 4스텝 컷신 서명(csSig에서 불러요): layer 0 = 실루엣 뒤 거대한 도깨비 얼굴과 도깨비불, layer 1 = 특성별(감투가 씌워짐 / 뚝딱 방망이 / 외다리 내려찍기)
  Renderer.prototype.csDok = function (c, key, layer, u, cx, cy, S, dir, fa, pal) {
    var w = this.w, h = this.h, v = u - CS_PEAK, i, ea = fa * smooth((v + 300) / 300);
    if (ea <= 0.01) return;
    if (layer === 0) {
      // (12/13 Song) 도깨비 자체는 S+ 도깨비만의 것이라, 여기는 실루엣 뒤에 금빛 단청 문양 고리만 돌아요
      var fx = cx + dir * w * 0.36, fS = Math.min(h * 0.62, w * 0.3), fy = h * 0.5 + (1 - easeOut((u - 100) / 500)) * h * 0.3, rr0 = fS * 0.55 * (0.8 + 0.2 * easeOut((u - 100) / 600));
      for (i = 0; i < 3; i++) { var rot = u / (1600 - i * 300) * (i % 2 ? -1 : 1), rI = rr0 * (1 + i * 0.22); c.globalAlpha = ea * (0.7 - i * 0.18); c.strokeStyle = i === 1 ? pal.acc : DK.gold2; c.lineWidth = i === 0 ? 2.4 : 1.4; c.beginPath(); c.arc(fx, fy, rI, 0, 6.283); c.stroke();
        c.beginPath(); for (var jj = 0; jj < 16 + i * 8; jj++) { var aa = rot + jj * 6.283 / (16 + i * 8); c.moveTo(fx + Math.cos(aa) * rI, fy + Math.sin(aa) * rI); c.lineTo(fx + Math.cos(aa) * rI * (1.06 + 0.04 * (jj % 2)), fy + Math.sin(aa) * rI * (1.06 + 0.04 * (jj % 2))); } c.stroke(); }
      c.globalAlpha = 1; glow(c, fx, fy, rr0 * 1.4, pal.main, 0.35 * ea); glow(c, fx, fy, rr0 * 0.5, '#FFFFFF', 0.25 * ea * smooth((v + 60) / 120) * (1 - smooth(v / 500)));
      for (i = 0; i < 8; i++) { var an = u / 700 + i * 0.785, rr = fS * 0.75; var wx = fx + Math.cos(an) * rr, wy = fy + Math.sin(an) * rr * 0.6; glow(c, wx, wy, fS * 0.1, DK.wispDeep, 0.6 * ea); dkFlame(c, wx, wy, fS * 0.035, u, 130 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], ea); }
      return;
    }
    var headY = h * 1.02 - 0.8 * S, k;
    if (key === 'dok_gamtu') { // 감투가 위에서 내려와 씌워지고, 실루엣이 푸른 안개로 흐려져요
      var dp = easeOut((v + 200) / 380);
      dkHat(c, cx, headY - S * 0.06 - (1 - dp) * h * 0.6, S * 0.26, ea);
      c.globalCompositeOperation = 'lighter';
      if (v > 0) { k = smooth(v / 300) * fa; for (i = 0; i < 9; i++) { var bx2 = cx + (i - 4) * S * 0.07, ph = (u / 900 + rnd(i)) % 1; var gg = c.createLinearGradient(0, h, 0, h - S * 1.1); gg.addColorStop(0, colorA(DK.wisp, 0)); gg.addColorStop(0.5, colorA(DK.wisp, 0.22 * k * Math.sin(Math.PI * ph))); gg.addColorStop(1, colorA(DK.wisp, 0)); c.fillStyle = gg; c.fillRect(bx2 - S * 0.03, h - S * 1.1, S * 0.06, S * 1.1); } }
      if (v > -40 && v < 500) gRing(c, cx, headY, S * (0.1 + 0.6 * easeOut((v + 40) / 500)), S * (0.05 + 0.25 * easeOut((v + 40) / 500)), DK.gold2, (1 - clamp((v + 40) / 540, 0, 1)) * fa, 2.4);
    } else if (key === 'dok_ttukttak') { // 손에 든 금빛 방망이로 두 번 '뚝딱'
      var hx = cx + dir * S * 0.36, hy = h * 1.02 - S, sw = v < 0 ? 0 : Math.abs(Math.sin(Math.PI * clamp(v / 520, 0, 1) * 2));
      var ang = (dir > 0 ? -1.6 : -1.54) + dir * 1.1 * sw;
      c.save(); c.globalCompositeOperation = 'source-over'; dkClub(c, hx, hy, ang, S * 0.55, ea, 0.4 + 0.6 * sw); c.restore();
      c.globalCompositeOperation = 'lighter';
      [0, 260].forEach(function (d0) { var dv = v - d0; if (dv >= 0 && dv < 420) { var q = dv / 420, tx = hx + Math.cos(dir > 0 ? -0.5 : -2.64) * S * 0.5, ty = hy - S * 0.2; glow(c, tx, ty, S * 0.25 * (1 - q), DK.gold2, 0.9 * (1 - q)); for (var j = 0; j < 10; j++) { var a2 = j * 0.628 + d0; taper(c, tx, ty, tx + Math.cos(a2) * S * 0.35 * easeOut(q), ty + Math.sin(a2) * S * 0.35 * easeOut(q), 2.4, 0.3, j % 2 ? DK.gold2 : DK.ember, 1 - q); } } });
      if (v > 0) { var ta = smooth(v / 100) * fa, sc = 1 + 0.5 * (1 - easeOut(v / 220)); c.save(); c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta; c.translate(cx + dir * S * 0.62, h * 0.3); c.scale(sc, sc); font(c, Math.round(S * 0.16), 900); c.textAlign = 'center'; c.textBaseline = 'middle'; c.shadowColor = colorA(DK.ember, 0.9); c.shadowBlur = S * 0.05; c.fillStyle = DK.gold2; c.fillText('뚝딱!', 0, 0); c.restore(); }
    } else if (key === 'dok_onefoot') { // 외다리로 '쿵' 내리찍는 충격파 + 균열 + 불씨
      var gx = cx + dir * S * 0.08, gy = h * 0.99;
      if (v > 0 && v < 900) {
        k = v / 900; var e1 = easeOut(v / 500);
        glow(c, gx, gy, S * (0.3 + 0.9 * e1), DK.ember, (1 - k) * 0.9 * fa); glow(c, gx, gy, S * 0.2, '#FFFFFF', Math.max(0, 1 - v / 160) * fa);
        for (i = 0; i < 3; i++) { c.globalAlpha = (1 - k) * (0.9 - i * 0.25) * fa; c.strokeStyle = i ? DK.gold2 : '#FFFFFF'; c.lineWidth = 3 - i * 0.7; c.beginPath(); c.ellipse(gx, gy, S * (0.1 + (0.9 + i * 0.4) * e1), S * (0.03 + (0.14 + i * 0.05) * e1), 0, 0, 6.283); c.stroke(); }
        c.globalAlpha = 1;
        for (i = 0; i < 26; i++) { var pa = -Math.PI * (0.1 + 0.8 * rnd(i + 41)), v0 = S * (0.5 + 1.0 * rnd(i + 3)), q2 = v / 1000, px = gx + Math.cos(pa) * v0 * q2, py = gy + Math.sin(pa) * v0 * q2 + S * 1.2 * q2 * q2; if (py < h) glow(c, px, py, S * 0.012 * (1 + rnd(i)), i % 3 ? DK.gold2 : DK.ember, (1 - k) * fa); }
      }
    }
    c.globalCompositeOperation = 'lighter'; c.globalAlpha = 1;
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
    if (k.fx) for (i = 0; i < k.fx.length; i++) this.drawInfield(st, k.fx[i]);
    if (k.imp) for (i = 0; i < k.imp.length; i++) this.drawSkillImpact(st, k.imp[i]);
    if (k.booms) for (i = 0; i < k.booms.length; i++) this.drawBoom(st, k.booms[i]);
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
    if (sp && t - z.setT >= -80 && t - z.setT < 900) { // (v24) 시간 정지: 시계 눈금 고리가 번져 나가고 마법진·반짝임이 뜨며, 잠깐 화면 색이 빠져요
      var zd = t - z.setT, zk = zd < 0 ? smooth((zd + 80) / 80) : 1 - smooth(zd / 900), rcx = this.X(sp.x), rcy = this.ground - sp.jump * s - s * 1.2;
      auraBurst(c, s, t, rcx, this.ground + 1, this.ground - sp.jump * s - s * 0.95, this.ground - sp.jump * s, SK_PAL.zero_tempo, zk, 12, zd, 1);
      if (zd >= 0 && zd < 700) {
        for (i = 0; i < 3; i++) { var rj = easeOut((zd - i * 90) / 620); if (rj > 0 && rj < 1) { c.strokeStyle = i === 1 ? ZT_COL.cy : ZT_COL.mid; c.lineWidth = 2.4 * (1 - rj) + 0.6; c.globalAlpha = (1 - rj) * 0.9; c.beginPath(); c.arc(rcx, rcy, s * (0.4 + 3.0 * rj), 0, 6.283); c.stroke(); } }
        var rk2 = easeOut(zd / 600); c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.globalAlpha = (1 - rk2) * 0.8; c.beginPath();
        for (i = 0; i < 24; i++) ray(c, rcx, rcy, i * 0.2618 + zd / 900, s * (0.9 + 2.0 * rk2), s * (1.0 + 2.0 * rk2 + (i % 3 ? 0 : 0.14)));
        c.stroke();
      }
      if (zd < 360) { var dsa = (zd < 0 ? 0 : 1 - zd / 360) * 0.75; if (dsa > 0.01) { c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.globalCompositeOperation = 'saturation'; c.fillStyle = 'rgba(128,128,128,' + dsa.toFixed(3) + ')'; c.fillRect(0, 0, this.w, this.h); c.restore(); } }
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
      if (d > -560 && d < 700) { // (v24) 도약 준비~착지: 바닥 마법진 + 도는 금빛 별 반짝임
        var ak = d < 0 ? smooth((d + 560) / 220) : 1 - smooth(d / 700);
        c.save(); c.globalCompositeOperation = 'lighter'; auraBurst(c, s, t, x, this.ground + 1, feet - s * 0.95, feet, SK_PAL.sky_spike, ak, 5, -1, p.team === 0 ? 1 : -1); c.restore();
      }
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
          // (v24) 하늘 번개: 하늘 → 손 → 착탄 지점으로 갈라져 번쩍 + 하늘 보랏빛 섬광 + 별 섬광
          var lf2 = Math.floor(t / 40); c.lineJoin = 'round';
          for (i = 0; i < 2; i++) {
            c.strokeStyle = i ? '#FFFFFF' : SKY_COL.mid; c.lineWidth = i ? 1.5 : 6; c.globalAlpha = fk * (i ? 1 : 0.4);
            bolt(c, hd.x + (rnd(lf2) - 0.5) * s * 1.2, -4, hd.x, hd.y, lf2 * 2 + 3, s * 0.35, 9);
            if (a.landX != null) bolt(c, hd.x, hd.y, this.X(a.landX), this.ground, lf2 * 2 + 9, s * 0.5, 10);
          }
          var skf = c.createLinearGradient(0, 0, 0, this.h * 0.5); skf.addColorStop(0, colorA(SKY_COL.mid, 0.55 * fk)); skf.addColorStop(1, colorA(SKY_COL.mid, 0)); c.globalAlpha = 1; c.fillStyle = skf; c.fillRect(0, 0, this.w, this.h * 0.5);
          spark4(c, hd.x, hd.y, s * 1.4 * fk, '#FFFFFF', 0.9 * fk);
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
    if (false && a.ground && a.landX != null && ld >= 0 && ld < 1000) { // (v25) 착지는 drawBoom('sky')가 맡아요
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
      crater({ c: c, s: s, f: { landX: a.landX }, R: this }, ld, 1.5, SKY_COL.gold, SKY_COL.mid); // (v24) 균열 + 달아오른 크레이터 고리 + 불씨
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
    auraBurst(c, s, t, x, ground + 1, ground - s * 0.9, ground, SK_PAL.absolute_guard, d < 0 ? smooth((d + 350) / 250) : 1 - smooth(d / 1000), 6, -1, face); // (v24) 바닥 마법진 + 도는 수정 반짝임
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
      // (v24) 수정 폭발: 프리즘 빛살 6색 + 날카로운 수정 파편 + 별 섬광 + 큰 고리
      var HUE6 = ['#FF6B8B', '#FFD25A', '#7DFFB0', '#7FE6FF', '#8E9BFF', '#E58BFF'], bt = d / 1000;
      for (i = 0; i < 6; i++) taper(c, hx, hy, hx + Math.cos(i * 1.047 + 0.3) * s * 2.6 * easeOut(fk), hy + Math.sin(i * 1.047 + 0.3) * s * 2.6 * easeOut(fk), s * 0.13, 1, HUE6[i], 0.5 * (1 - fk));
      for (i = 0; i < 14; i++) {
        var ba = rnd(i + 40) * 6.283, bsp = s * (2 + 4 * rnd(i + 50)), bxx = hx + Math.cos(ba) * bsp * bt, byy = hy + Math.sin(ba) * bsp * bt + s * 8 * bt * bt, bl = s * (0.09 + 0.1 * rnd(i + 60)), br = ba + bt * 8;
        c.fillStyle = i % 3 ? GD_COL.pale : GD_COL.main; c.globalAlpha = (1 - fk) * 0.9; c.beginPath();
        c.moveTo(bxx + Math.cos(br) * bl, byy + Math.sin(br) * bl); c.lineTo(bxx + Math.cos(br + 2.3) * bl * 0.5, byy + Math.sin(br + 2.3) * bl * 0.5); c.lineTo(bxx + Math.cos(br + 4.0) * bl * 0.5, byy + Math.sin(br + 4.0) * bl * 0.5); c.closePath(); c.fill();
      }
      spark4(c, hx, hy, s * (0.5 + 1.2 * easeOut(fk)) * (1 - fk), '#FFFFFF', 0.95);
      gRing(c, hx, hy, s * (0.3 + 2.4 * easeOut(fk)), s * (0.3 + 2.4 * easeOut(fk)), GD_COL.gold, (1 - fk) * 0.7, 2.4);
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
      var lh = h.lastHitT != null ? h.lastHitT : h.hitT, lp = easeOut(age / 360), la = a * (lh != null && t > lh ? Math.max(0, 1 - (t - lh) / 140) : 1), lx = hd.x + (cx - hd.x) * lp, ly = hd.y + (cy - hd.y) * lp;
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
    if (h.ex) { // (v23) 헌터 EX: 같은 붉은 조준경을 이중 고리 + 반대로 도는 안쪽 고리 + 모서리 괄호 + 조여 드는 락온 맥동으로 한 단계 위로
      var AMB = '#FFB02E';
      c.strokeStyle = AMB; c.lineWidth = Math.max(1, s * 0.035); c.globalAlpha = a * (0.5 + 0.4 * conv); c.beginPath();
      for (i = 0; i < 4; i++) { var a1 = -rot * 1.4 + i * Math.PI / 2 + 0.5; c.moveTo(Math.cos(a1) * Rf * 0.4, Math.sin(a1) * Rf * 0.4); c.arc(0, 0, Rf * 0.4, a1, a1 + Math.PI / 2 - 0.9); }
      c.stroke();
      c.strokeStyle = PALE; c.lineWidth = 1.4; c.globalAlpha = a * conv; c.beginPath(); // 모서리 괄호
      var bq = Rf * (1.15 + 0.3 * (1 - conv)), bl = Rf * 0.28;
      for (i = 0; i < 4; i++) { var sx3 = i % 2 ? 1 : -1, sy3 = i < 2 ? -1 : 1; c.moveTo(sx3 * bq, sy3 * (bq - bl)); c.lineTo(sx3 * bq, sy3 * bq); c.lineTo(sx3 * (bq - bl), sy3 * bq); }
      c.stroke();
      c.strokeStyle = AMB; c.lineWidth = 1; c.beginPath(); for (i = 0; i < 8; i++) ray(c, 0, 0, rot * 0.5 + i * Math.PI / 4, Rr * 1.22, Rr * 1.34); c.stroke(); // 바깥 잔눈금 8개
      if (lock) for (i = 0; i < 2; i++) { // 락온 맥동: 바깥에서 안으로 조여 들어와요
        var pf2 = ((t / 520) + i * 0.5) % 1; c.strokeStyle = i ? AMB : RED; c.lineWidth = 1.4; c.globalAlpha = a * (1 - pf2) * 0.8;
        c.beginPath(); c.arc(0, 0, Rf * (1.9 - 0.9 * pf2), 0, 6.283); c.stroke();
      }
      glow(c, 0, 0, Rf * 2, RED, a * 0.16 * (0.6 + 0.4 * pulse));
    }
    if (lock) {
      var lk = age - 520;
      if (lk < 360) { c.globalAlpha = a * (1 - lk / 360); c.strokeStyle = PALE; c.lineWidth = 1.2; c.beginPath(); c.arc(0, 0, Rf * (1 + 1.1 * easeOut(lk / 360)), 0, 6.283); c.stroke(); glow(c, 0, 0, Rf * 1.4, '#FFFFFF', (1 - lk / 200 > 0 ? 1 - lk / 200 : 0) * 0.5 * a); }
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = a * (0.65 + 0.3 * pulse); c.fillStyle = PALE; font(c, Math.max(8, Math.min(10, s * 0.25)), 700); spaced(c, 2); c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(h.ex ? 'LOCK ON' : 'LOCK', 0, -Rf * 1.55); spaced(c, 0);
    }
    c.restore();
    if (h.ex && h.hits) for (var hq = 0; hq < h.hits.length; hq++) { // (v23) 헌터 EX: 스파이크가 꽂히는 순간 급강하 일격 — 목표 몸에 붉은 발톱 사선 3줄 + 터지는 빛살
      var sa = t - h.hits[hq]; if (sa < -30 || sa > 520) continue;
      var sk2 = easeOut((sa + 30) / 200), sf2 = 1 - clamp(sa / 520, 0, 1);
      c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
      for (i = -1; i <= 1; i++) {
        var qx0 = cx - s * 0.9 + i * s * 0.24, qy0 = cy - s * 1.3, qx1 = cx + s * 0.9 + i * s * 0.24, qy1 = cy + s * 1.1;
        taper(c, qx0 + (qx1 - qx0) * sk2, qy0 + (qy1 - qy0) * sk2, qx0, qy0, i ? s * 0.08 : s * 0.2, 1, i ? '#FFB02E' : '#FF4D5E', 0.9 * sf2);
      }
      glow(c, cx, cy, s * (0.5 + 0.8 * (1 - sf2)), '#FF4D5E', 0.6 * sf2); glow(c, cx, cy, s * 0.22, '#FFFFFF', 0.9 * sf2);
      spark4(c, cx, cy, s * 0.9 * sf2, '#FFFFFF', 0.9 * sf2); gRing(c, cx, cy, s * (0.2 + 1.2 * (1 - sf2)), s * (0.2 + 1.2 * (1 - sf2)), '#FFB02E', sf2 * 0.8, 2.2);
      c.restore();
    }
    // 스파이크 때 붉은 줄기(모션 블러)
    if (st.ball.vis && st.ball.kind === 'spike' && h.hitT != null && t >= h.hitT - 20 && t < h.t1) {
      var tp = this.trailPts(st, 9, 15), n = tp.n;
      if (n >= 1) {
        c.save(); c.globalCompositeOperation = 'lighter';
        if (n >= 2) {
          if (h.ex) taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 1.25, s * 0.06, '#FFB02E', 0.3); // EX: 주황 겉 줄기 한 겹 더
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

  /* ================= v23 3스텝·EX 액티브 필드 연출 =================
   * 컷신을 쓰지 않는 3스텝 액티브(와 EX의 컷신 뒤 필드 효과)를 경기 화면 안에서 알아볼 수 있게 해요.
   *   ① 발동 순간 0.7~1초 버스트(발동 선수 위치) ② 지속형은 구간(durationMs) 내내 은은한 오라/표식 ③ 이름표(drawSkillTag)는 기존 그대로.
   * 모양+색으로 구분: 헌터=붉은 조준경, 스나이퍼=긴 십자 스코프, 헌터 디그=포식자 이빨 고리(체력 낮을수록 진해짐), 강철 체력=강철 육각 껍질,
   *   점프 서브=충격 고리·솟는 쉐브론, 퀵 콤비=속도선·번개·늘어난 고리, (EX) 캐논=포구 고리+남은 충전 점, 철벽 블록=벽 판, 철벽 디그=판 돔+파문, 헌터 토스=락온+점선 추적.
   * EX는 같은 모티프에 겹을 더해요(고리 수·빛살·번개·기둥). 전부 재생 시각만으로 그려요(무작위 호출 없음, shadowBlur 없음). */
  function lowestOpp(st, team) { var best = null, id, q; for (id in st.players) { q = st.players[id]; if (q.team !== team && (!best || q.hp < best.hp)) best = q; } return best; }
  function gRing(c, x, y, rx, ry, col, al, lw) { if (al <= 0.01) return; c.globalAlpha = al > 1 ? 1 : al; c.strokeStyle = col; c.lineWidth = lw; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, 6.283); c.stroke(); }
  // 조준경(c는 중심으로 translate된 상태): 안쪽 고리 + 끊어진 바깥 고리 + 눈금 + 십자. lv 1이면 이중 고리·반대로 도는 안쪽 고리·모서리 괄호.
  function reticle(c, R, rot, col, pale, lv, pulse, a, lw) {
    var i, a0;
    c.lineWidth = lw; c.strokeStyle = col; c.globalAlpha = a * 0.85; c.beginPath(); c.arc(0, 0, R * 0.58, 0, 6.283); c.stroke();
    c.strokeStyle = pale; c.globalAlpha = a; c.beginPath();
    for (i = 0; i < 4; i++) { a0 = rot + i * 1.5708 + 0.16; c.moveTo(Math.cos(a0) * R, Math.sin(a0) * R); c.arc(0, 0, R, a0, a0 + 1.2508); }
    c.stroke();
    c.strokeStyle = col; c.lineWidth = Math.max(1, lw * 0.6); c.beginPath();
    for (i = 0; i < 4; i++) { ray(c, 0, 0, i * 1.5708, R * 0.16, R * 0.42); ray(c, 0, 0, rot + i * 1.5708 + 0.7854, R * 1.05, R * (1.3 + 0.1 * pulse)); }
    c.stroke();
    if (lv) {
      c.strokeStyle = pale; c.globalAlpha = a * 0.6; c.beginPath(); c.arc(0, 0, R * 1.3, 0, 6.283); c.stroke();
      c.beginPath(); for (i = 0; i < 4; i++) { a0 = -rot * 1.5 + i * 1.5708 + 0.4; c.moveTo(Math.cos(a0) * R * 0.4, Math.sin(a0) * R * 0.4); c.arc(0, 0, R * 0.4, a0, a0 + 0.9); } c.stroke();
      var bq = R * 1.12, bl = R * 0.26; c.globalAlpha = a * 0.9; c.beginPath();
      for (i = 0; i < 4; i++) { var sx = i % 2 ? 1 : -1, sy = i < 2 ? -1 : 1; c.moveTo(sx * bq, sy * (bq - bl)); c.lineTo(sx * bq, sy * bq); c.lineTo(sx * (bq - bl), sy * bq); }
      c.stroke();
    }
  }
  function hexPath2(c, x, y, rx, ry) { c.beginPath(); for (var i = 0; i < 6; i++) { var hx = x + HX[i] * rx, hy = y + HY[i] * ry; if (i) c.lineTo(hx, hy); else c.moveTo(hx, hy); } c.closePath(); }
  function fxHunter(g) { // 붉은 조준경이 몸으로 조여 들고 발밑에 붉은 고리. EX(헌터 EX)는 이중 고리·반대 회전·다음 맥동
    var c = g.c, s = g.s, age = g.age, lv = g.lv, len = lv ? 1100 : 900; if (age >= len) return;
    var k = easeOut(age / 560), fo = 1 - clamp((age - 360) / (len - 360), 0, 1), j;
    for (j = 0; j < 1 + lv; j++) { var kj = easeOut((age - j * 110) / 620); if (kj > 0) gRing(c, g.x, g.gy, s * (0.3 + (1.3 + 0.5 * lv) * kj), s * (0.3 + (1.3 + 0.5 * lv) * kj) * 0.17, j ? g.pal.acc : g.pal.hi, (1 - kj) * 0.9, 2.4 - j); }
    c.save(); c.translate(g.x, g.cy - s * 0.1); c.lineCap = 'round';
    reticle(c, s * (0.42 + 0.9 * (1 - k)) * (1 + 0.25 * lv), (1 - k) * 2.4, g.pal.main, g.pal.hi, lv, 0.5 + 0.5 * Math.sin(g.t / 90), 0.9 * fo, Math.max(1, s * 0.035));
    glow(c, 0, 0, s * (0.18 + 0.1 * lv), g.pal.main, 0.8 * fo * smooth(age / 120));
    c.restore();
  }
  function fxSniper(g) { // 상대 중 체력이 가장 낮은 선수에게 긴 십자 스코프(지속 내내) + 사격선
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, st = g.st, p = g.p, pal = g.pal, tgt = lowestOpp(st, p.team), i;
    var hx = g.x + g.dir * s * 0.5, hy = g.feet - s * 1.5;
    if (a > 0.01) {
      glow(c, g.x, g.feet - s * 2.45, s * 0.28, pal.main, 0.7 * a); // 머리 위 '스코프 장착' 표식(작은 마름모)
      c.globalAlpha = 0.85 * a; c.strokeStyle = pal.hi; c.lineWidth = 1.2; c.beginPath(); var my = g.feet - s * 2.45, d = s * 0.13;
      c.moveTo(g.x, my - d); c.lineTo(g.x + d, my); c.lineTo(g.x, my + d); c.lineTo(g.x - d, my); c.closePath(); c.stroke();
      if (tgt) {
        var tx = g.R.X(tgt.x), ty = g.R.ground - tgt.jump * s - s * 1.2, R0 = s * (0.78 + 0.05 * Math.sin(t / 210)), L = s * 3.4;
        c.save(); c.translate(tx, ty); c.lineCap = 'round';
        reticle(c, R0, t / 2200, pal.main, pal.hi, 0, 0.5 + 0.5 * Math.sin(t / 120), 0.78 * a, Math.max(1, s * 0.035));
        c.strokeStyle = pal.main; c.lineWidth = 1; c.globalAlpha = 0.55 * a; c.beginPath(); // 스나이퍼 스코프: 중심 근처만 비운 긴 십자선 + 눈금
        c.moveTo(-L, 0); c.lineTo(-R0 * 1.5, 0); c.moveTo(R0 * 1.5, 0); c.lineTo(L, 0); c.moveTo(0, -L * 0.7); c.lineTo(0, -R0 * 1.5); c.moveTo(0, R0 * 1.5); c.lineTo(0, L * 0.7);
        for (i = 1; i <= 4; i++) { var mk = R0 * 1.5 + i * s * 0.42; c.moveTo(mk, -s * 0.07); c.lineTo(mk, s * 0.07); c.moveTo(-mk, -s * 0.07); c.lineTo(-mk, s * 0.07); c.moveTo(-s * 0.07, mk); c.lineTo(s * 0.07, mk); c.moveTo(-s * 0.07, -mk); c.lineTo(s * 0.07, -mk); }
        c.stroke(); glow(c, 0, 0, s * 0.12, '#FFFFFF', 0.9 * a); c.restore();
        c.globalAlpha = 0.16 * a; c.strokeStyle = pal.main; c.lineWidth = 1; c.beginPath(); c.moveTo(hx, hy); c.lineTo(tx, ty); c.stroke(); // 사격선
        var pf = (t % 900) / 900; glow(c, hx + (tx - hx) * pf, hy + (ty - hy) * pf, s * 0.14, pal.hi, 0.5 * a * Math.sin(Math.PI * pf));
      }
    }
    if (age < 800) { // 발동: 손에서 반짝이는 렌즈 별 + 발밑 고리 + 목표로 빠르게 긋는 한 줄
      var k = easeOut(age / 500), bf = 1 - age / 800;
      gRing(c, g.x, g.gy, s * (0.3 + 1.3 * k), s * (0.3 + 1.3 * k) * 0.17, pal.hi, bf * 0.9, 2.2);
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.globalAlpha = bf; c.beginPath(); for (i = 0; i < 4; i++) ray(c, hx, hy, i * 0.7854, s * 0.05, s * (0.3 + 0.45 * k));
      c.stroke(); glow(c, hx, hy, s * 0.4 * (1 + k), pal.main, 0.8 * bf);
      if (tgt && age > 200 && age < 420) { var sf = (age - 200) / 220, txx = g.R.X(tgt.x), tyy = g.R.ground - tgt.jump * s - s * 1.2; taper(c, hx + (txx - hx) * sf, hy + (tyy - hy) * sf, hx, hy, s * 0.12, 1, pal.hi, 0.9 * (1 - sf * 0.4)); }
    }
  }
  function fxPoacher(g) { // 포식자 이빨 고리: 발밑에서 안쪽을 향한 이빨이 천천히 돌고, 체력이 낮을수록 더 진하고 불씨가 늘어요
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, p = g.p, pal = g.pal, x = g.x, i;
    var low = clamp(1 - p.hp / p.hpMax, 0.1, 1), it = 0.5 + 0.5 * low;
    if (a > 0.01) {
      var rx = s * (0.98 + 0.05 * Math.sin(t / 260)), ry = rx * 0.2, rot = t / 2600;
      glow(c, x, g.cy, s * 1.35, pal.main, a * (0.08 + 0.2 * low));
      gRing(c, x, g.gy, rx, ry, pal.main, 0.5 * a * it, 1.6);
      c.fillStyle = pal.main; c.strokeStyle = pal.hi; c.lineWidth = 1;
      for (i = 0; i < 8; i++) {
        var an = rot + i * 0.7854, co = Math.cos(an), si = Math.sin(an), bx = x + co * rx, by = g.gy + si * ry, tx = x + co * (rx - s * 0.34), ty = g.gy + si * (ry - s * 0.07), nx = -si * s * 0.08, ny = co * s * 0.016;
        c.beginPath(); c.moveTo(bx + nx, by + ny); c.lineTo(tx, ty); c.lineTo(bx - nx, by - ny); c.closePath();
        c.globalAlpha = 0.5 * a * it; c.fill(); c.globalAlpha = 0.7 * a * it; c.stroke();
      }
      var ne = 3 + Math.ceil(low * 6);
      for (i = 0; i < ne; i++) { var ph = (t / (1000 + 300 * rnd(i + 5)) + rnd(i)) % 1; glow(c, x + (rnd(i + 9) - 0.5) * s * 1.2, g.feet - s * (0.1 + 1.6 * ph), s * 0.12 * (1 - ph * 0.6), ph < 0.5 ? pal.hi : pal.main, a * (1 - ph) * 0.8 * it); }
    }
    if (age < 800) { // 발동: 사선 발톱 자국 3줄
      var sl = easeOut(age / 220), sa = 1 - age / 800, dr = g.dir;
      for (i = -1; i <= 1; i++) {
        var x0 = x - dr * s * 0.7 + i * s * 0.26 * dr, y0 = g.cy - s * 1.15, x1 = x + dr * s * 0.7 + i * s * 0.26 * dr, y1 = g.cy + s * 0.75;
        taper(c, x0 + (x1 - x0) * sl, y0 + (y1 - y0) * sl, x0, y0, s * 0.1, 1, i ? pal.main : pal.hi, 0.9 * sa);
      }
      gRing(c, x, g.gy, s * (0.3 + 1.5 * easeOut(age / 520)), s * (0.3 + 1.5 * easeOut(age / 520)) * 0.17, pal.main, sa, 2.4);
    }
  }
  function fxIron(g) { // 강철 육각 껍질: 몸을 감싼 두 겹 육각 + 리벳 + 도는 반짝임
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, x = g.x, cy = g.cy, i, R = s * 1.05;
    if (a > 0.01) {
      hexPath2(c, x, cy, R * 0.92, R * 1.15); c.globalAlpha = 0.08 * a; c.fillStyle = pal.main; c.fill();
      c.globalAlpha = 0.6 * a; c.strokeStyle = pal.hi; c.lineWidth = 1.6; c.stroke();
      hexPath2(c, x, cy, R * 0.68, R * 0.85); c.globalAlpha = 0.3 * a; c.strokeStyle = pal.acc; c.lineWidth = 1; c.stroke();
      c.fillStyle = '#FFFFFF'; c.globalAlpha = 0.85 * a;
      for (i = 0; i < 6; i++) c.fillRect(x + HX[i] * R * 0.92 - 1.5, cy + HY[i] * R * 1.15 - 1.5, 3, 3);
      var f6 = (t / 1100) % 1 * 6, k0 = Math.floor(f6), m = f6 - k0, k1 = (k0 + 1) % 6;
      glow(c, x + (HX[k0] + (HX[k1] - HX[k0]) * m) * R * 0.92, cy + (HY[k0] + (HY[k1] - HY[k0]) * m) * R * 1.15, s * 0.26, '#FFFFFF', 0.8 * a);
      gRing(c, x, g.gy, s * 0.85, s * 0.15, pal.acc, 0.35 * a, 1.2);
    }
    if (age < 800) { // 발동: 강철 판이 '쾅' 하고 몸 쪽으로 씌워지며 불꽃
      var k = easeOut(age / 420), bf = 1 - age / 800, R2 = s * (0.5 + 1.5 * (1 - k * 0.55));
      hexPath2(c, x, cy, R2 * 0.92, R2 * 1.15); c.globalAlpha = 0.9 * bf; c.strokeStyle = '#FFFFFF'; c.lineWidth = 2.4; c.stroke();
      hexPath2(c, x, cy, R2 * 1.25, R2 * 1.5); c.globalAlpha = 0.5 * bf; c.strokeStyle = pal.acc; c.lineWidth = 1.4; c.stroke();
      c.strokeStyle = pal.hi; c.lineWidth = 1.2; c.globalAlpha = bf; c.beginPath();
      for (i = 0; i < 6; i++) ray(c, x + HX[i] * R2 * 0.92, cy + HY[i] * R2 * 1.15, i * 1.0472 - 1.5708, s * 0.05, s * (0.2 + 0.4 * k));
      c.stroke(); glow(c, x, cy, s * 1.2 * (1 - k * 0.5), pal.main, 0.4 * bf);
      gRing(c, x, g.gy, s * (0.3 + 1.4 * k), s * (0.3 + 1.4 * k) * 0.17, pal.hi, bf * 0.9, 2.4);
    }
  }
  function fxServe(g) { // 점프 서브: 발밑 충격 고리 + 손 앞 충격파 + 솟는 쉐브론. EX(점프 서브 EX)는 고리 더 많이·시안 번개·솟는 기둥·바닥 균열
    var c = g.c, s = g.s, age = g.age, lv = g.lv, pal = g.pal, x = g.x, feet = g.feet, j, i, len = lv ? 1100 : 900; if (age >= len) return;
    var hx = x + g.dir * s * 0.45, hy = feet - s * 2.3, fo = 1 - age / len;
    for (j = 0; j < 2 + lv * 2; j++) { var kj = easeOut((age - j * 85) / 640); if (kj > 0) gRing(c, x, g.gy, s * (0.3 + (1.4 + 0.6 * lv) * kj), s * (0.3 + (1.4 + 0.6 * lv) * kj) * 0.17, j === 1 && lv ? pal.acc : j % 2 ? pal.main : pal.hi, (1 - kj) * 0.9, 2.8 - j * 0.4); }
    var k2 = easeOut(age / (lv ? 560 : 440)), a2 = 1 - k2;
    gRing(c, hx, hy, s * (0.14 + 0.9 * k2), s * (0.14 + 0.9 * k2), pal.hi, a2 * 0.9, 2.2);
    if (lv) gRing(c, hx, hy, s * (0.1 + 1.45 * k2), s * (0.1 + 1.45 * k2), pal.acc, a2 * 0.7, 1.4);
    c.strokeStyle = pal.hi; c.lineWidth = 1.2; c.globalAlpha = a2; c.beginPath(); var nr = lv ? 14 : 8;
    for (i = 0; i < nr; i++) ray(c, hx, hy, i * 6.283 / nr + 0.2, s * (0.2 + 0.5 * k2), s * (0.4 + (1 + lv * 0.5) * k2 * (0.6 + 0.4 * rnd(i))));
    c.stroke(); glow(c, hx, hy, s * 0.8 * a2, pal.main, 0.8 * a2);
    c.strokeStyle = pal.main; c.lineWidth = 2; c.beginPath();
    for (j = 0; j < 3 + lv; j++) { var ph = easeOut((age - j * 70) / 540); if (ph <= 0) continue; var yy = feet - s * (0.2 + 2.5 * ph), w = s * (0.52 - 0.08 * j); c.globalAlpha = (1 - ph) * 0.85; c.moveTo(x - w, yy + w * 0.55); c.lineTo(x, yy); c.lineTo(x + w, yy + w * 0.55); }
    c.stroke();
    if (lv) { // EX: 솟는 빛기둥 + 바닥 균열 + 시안 번개
      if (age < 420) { var bk = 1 - age / 420, bw = s * 0.34 * (0.5 + 0.5 * easeOut(age / 120)), gr = c.createLinearGradient(x - bw, 0, x + bw, 0);
        gr.addColorStop(0, colorA(pal.main, 0)); gr.addColorStop(0.5, colorA(pal.hi, 0.85 * bk)); gr.addColorStop(1, colorA(pal.main, 0)); c.globalAlpha = 1; c.fillStyle = gr; c.fillRect(x - bw, feet - s * 4.2, bw * 2, s * 4.4); }
      c.strokeStyle = pal.main; c.lineWidth = 1.3; c.globalAlpha = fo * 0.9; var ck = easeOut(age / 300);
      for (i = -3; i <= 3; i++) bolt(c, x, g.gy, x + i * s * 0.55 * ck, g.gy + (i % 2 ? 1 : -1) * s * 0.05, i + 20, s * 0.05, 4);
      c.strokeStyle = pal.acc; c.lineWidth = 1.6; var fl = Math.floor(g.t / 55);
      for (i = 0; i < 3; i++) { var an = rnd(fl + i * 3) * 6.283; c.globalAlpha = fo * 0.9; bolt(c, hx, hy, hx + Math.cos(an) * s * 0.9, hy + Math.sin(an) * s * 0.9, fl + i, s * 0.1, 5); }
    }
  }
  function fxQuick(g) { // 퀵 콤비: 뒤로 흐르는 속도선 + 몸을 도는 늘어난 고리와 번개
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, x = g.x, i, dr = g.dir;
    if (a > 0.01) {
      for (i = 0; i < 6; i++) {
        var ph = ((t / (260 + 35 * i)) + rnd(i)) % 1, o0 = s * (0.55 + 1.5 * ph), ln = s * (0.6 + 0.6 * rnd(i + 3)), yy = g.feet - s * (0.2 + 0.36 * i);
        taper(c, x - dr * o0, yy, x - dr * (o0 + ln), yy, 2.6, 0.4, i % 2 ? pal.acc : pal.main, 0.85 * a * Math.sin(Math.PI * ph));
      }
      gRing(c, x, g.cy, s * 1.2, s * 0.58, pal.main, 0.3 * a, 1.3);
      var an = t / 380; glow(c, x + Math.cos(an) * s * 1.2, g.cy + Math.sin(an) * s * 0.58, s * 0.17, pal.hi, 0.9 * a); glow(c, x + Math.cos(an + 3.14) * s * 1.2, g.cy + Math.sin(an + 3.14) * s * 0.58, s * 0.13, pal.acc, 0.8 * a);
      var fl = Math.floor(t / 70);
      if (fl % 4 === 0) { c.strokeStyle = pal.hi; c.lineWidth = 1.4; c.globalAlpha = 0.85 * a; var ba = rnd(fl) * 6.283; bolt(c, x, g.cy, x + Math.cos(ba) * s * 1.1, g.cy + Math.sin(ba) * s * 0.7, fl, s * 0.1, 5); }
    }
    if (age < 800) {
      var bf = 1 - age / 800, k;
      for (i = 0; i < 2; i++) { k = easeOut((age - i * 100) / 560); if (k > 0) gRing(c, x, g.cy, s * (0.4 + 1.8 * k), s * (0.2 + 0.9 * k), i ? pal.acc : pal.hi, (1 - k) * 0.9, 2.4 - i); }
      c.strokeStyle = pal.hi; c.lineWidth = 1.6; c.globalAlpha = bf; var f2 = Math.floor(age / 60);
      for (i = 0; i < 4; i++) { var b2 = i * 1.5708 + 0.7 + rnd(f2 + i) * 0.4; bolt(c, x, g.cy, x + Math.cos(b2) * s * 1.3 * easeOut(age / 300), g.cy + Math.sin(b2) * s * 0.9 * easeOut(age / 300), f2 + i * 5, s * 0.1, 5); }
      glow(c, x, g.cy, s * 1.2, pal.main, 0.35 * bf);
    }
  }
  function muzzle(g, ag, sc) { // 캐논 포구 고리: 손 앞에서 세로 타원 두 겹이 퍼지고 앞으로 뻗는 원뿔선
    var c = g.c, s = g.s, pal = g.pal; if (ag < 0 || ag >= 640) return;
    var k = easeOut(ag / 420), fo = 1 - ag / 640, mx = g.x + g.dir * s * 0.6, my = g.cy - s * 0.2, i;
    gRing(c, mx, my, s * (0.06 + 0.22 * k) * sc, s * (0.1 + 0.45 * k) * sc, pal.hi, fo, 2.6 * (1 - k * 0.5));
    gRing(c, mx, my, s * (0.1 + 0.36 * k) * sc, s * (0.14 + 0.68 * k) * sc, pal.main, fo * 0.7, 1.4);
    c.strokeStyle = pal.acc; c.lineWidth = 1.2; c.globalAlpha = fo * 0.8; c.beginPath();
    for (i = -2; i <= 2; i++) ray(c, mx, my, (g.dir > 0 ? 0 : 3.1416) + i * 0.2, s * 0.15, s * (0.5 + 1.2 * k) * sc);
    c.stroke(); glow(c, mx, my, s * 0.7 * sc, pal.main, 0.9 * fo); glow(c, mx, my, s * 0.28 * sc, '#FFFFFF', fo);
  }
  function fxCannon(g) { // 캐논 EX: 발동 포구 고리 + 스파이크 때마다 포구 섬광 + 머리 위 남은 충전 점
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, f = g.f, i, sh = f.shots || [], n = sh.n || 3, used = 0;
    for (i = 0; i < sh.length; i++) { if (sh[i] <= t) used++; muzzle(g, t - sh[i], 0.9); }
    muzzle(g, age, 1.2);
    if (age < 700) { var kk = easeOut(age / 520); gRing(c, g.x, g.gy, s * (0.3 + 1.5 * kk), s * (0.3 + 1.5 * kk) * 0.17, pal.main, (1 - age / 700) * 0.9, 2.6); }
    var rest = n - used, ph = smooth(age / 260) * smooth(g.rem / 300);
    for (i = 0; i < n; i++) {
      var px = g.x + (i - (n - 1) / 2) * s * 0.36, py = g.feet - s * 2.55, lit = i < rest;
      if (lit) { glow(c, px, py, s * 0.3, i === n - 1 ? pal.hi : pal.acc, ph * (0.8 + 0.2 * Math.sin(t / 130 + i))); }
      else gRing(c, px, py, s * 0.07, s * 0.07, pal.main, ph * 0.5, 1);
    }
    if (rest > 0) glow(c, g.x + g.dir * s * 0.55, g.cy - s * 0.2, s * 0.5, pal.main, 0.14 * ph * (0.7 + 0.3 * Math.sin(t / 150)));
  }
  function fxWall(g) { // 철벽 블록: 네트 쪽에 반투명한 벽 판 두 장(지속 내내) + 벽돌선 + 훑는 반사광. 발동 순간엔 솟아오르며 충격
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, j, i, gy = g.gy;
    for (j = 0; j < 2; j++) {
      var rise = easeOut((age - j * 70 + 60) / 340); if (rise <= 0.01) continue;
      var px = g.x + g.dir * (s * 0.7 + j * s * 0.42), H = s * (3.1 - 0.5 * j) * rise, W = s * 0.36, al = (0.62 * a + (age < 500 ? 0.4 * (1 - age / 500) : 0)) * (1 - j * 0.3), wl = px - W / 2;
      if (al <= 0.01) continue;
      c.globalAlpha = 0.3 * al; c.fillStyle = pal.main; c.fillRect(wl, gy - H, W, H); c.globalAlpha = 0.22 * al; c.fillStyle = pal.hi; c.fillRect(wl + W * 0.3, gy - H, W * 0.4, H);
      c.globalAlpha = 0.5 * al; c.strokeStyle = pal.hi; c.lineWidth = 1; c.beginPath();
      for (i = 1; i * s * 0.46 < H; i++) c.moveTo(wl, gy - i * s * 0.46), c.lineTo(wl + W, gy - i * s * 0.46);
      c.stroke();
      c.globalAlpha = 0.85 * al; c.lineWidth = 1.6; c.beginPath(); c.moveTo(wl, gy); c.lineTo(wl, gy - H); c.moveTo(wl + W, gy); c.lineTo(wl + W, gy - H); c.stroke();
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 2.4; c.globalAlpha = al; c.beginPath(); c.moveTo(wl - W * 0.2, gy - H); c.lineTo(wl + W * 1.2, gy - H); c.stroke();
      glow(c, px, gy - H * (((t / 1000) + j * 0.45) % 1), s * 0.24, pal.acc, 0.55 * al);
    }
    if (age < 650) {
      var k = easeOut(age / 450), bf = 1 - age / 650, px0 = g.x + g.dir * s * 0.66;
      gRing(c, px0, gy, s * (0.3 + 1.6 * k), s * (0.3 + 1.6 * k) * 0.17, pal.hi, bf * 0.9, 2.8);
      gRing(c, px0, gy, s * (0.2 + 1.1 * k), s * (0.2 + 1.1 * k) * 0.17, pal.acc, bf * 0.8, 1.6);
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.3; c.globalAlpha = bf; c.beginPath();
      for (i = 0; i < 7; i++) ray(c, px0, gy - s * 3.1, 0.3 + i * 0.42, s * 0.1, s * (0.25 + 0.55 * k * (0.6 + 0.4 * rnd(i))));
      c.stroke(); glow(c, px0, gy - s * 1.2, s * 1.6, pal.main, 0.25 * bf);
    }
  }
  function fxDome(g) { // 철벽 디그: 판으로 이뤄진 돔(지속 내내) + 바닥에서 번지는 파문. 발동 순간 '쨍' 섬광
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, x = g.x, gy = g.gy, i, j;
    if (a > 0.01) {
      var rx = s * 1.05, ry = s * 1.7, dm = easeOut((age + 120) / 380);
      c.beginPath(); c.ellipse(x, gy, rx * dm, ry * dm, 0, Math.PI, 6.283); c.closePath(); c.globalAlpha = 0.07 * a; c.fillStyle = pal.main; c.fill();
      for (j = 0; j < 2; j++) {
        c.lineWidth = j ? 1 : 1.6; var rr = j ? 0.84 : 1;
        for (i = 0; i < 8; i++) { c.beginPath(); c.ellipse(x, gy, rx * dm * rr, ry * dm * rr, 0, Math.PI + (i + j * 0.5) * Math.PI / 8 + 0.03, Math.PI + (i + 1 + j * 0.5) * Math.PI / 8 - 0.03 > 6.2832 ? 6.2832 : Math.PI + (i + 1 + j * 0.5) * Math.PI / 8 - 0.03); c.globalAlpha = (j ? 0.3 : (i % 2 ? 0.45 : 0.7)) * a; c.strokeStyle = j ? pal.acc : pal.hi; c.stroke(); }
      }
      c.fillStyle = '#FFFFFF'; c.globalAlpha = 0.8 * a;
      for (i = 1; i < 8; i++) { var am = Math.PI + i * Math.PI / 8; c.fillRect(x + Math.cos(am) * rx * dm - 1.5, gy + Math.sin(am) * ry * dm - 1.5, 3, 3); }
      for (j = 0; j < 2; j++) { var pk = ((t / 1200) + j * 0.5) % 1; gRing(c, x, gy, s * (0.3 + 1.0 * pk), s * (0.3 + 1.0 * pk) * 0.16, pal.hi, (1 - pk) * 0.5 * a, 1.6); }
    }
    if (age < 700) {
      var k = easeOut(age / 500), bf = 1 - age / 700;
      for (j = 0; j < 3; j++) { var kj = easeOut((age - j * 100) / 560); if (kj > 0) gRing(c, x, gy, s * (0.3 + 1.7 * kj), s * (0.3 + 1.7 * kj) * 0.16, j === 1 ? pal.acc : pal.hi, (1 - kj) * 0.9, 2.8 - j * 0.6); }
      if (age < 260) { var cf = 1 - age / 260; glow(c, x, gy - s * 1.7, s * 0.9, '#FFFFFF', 0.7 * cf); glow(c, x, gy - s * 1.7, s * 1.4, pal.acc, 0.45 * cf); }
      c.strokeStyle = pal.acc; c.lineWidth = 1.2; c.globalAlpha = bf; c.beginPath();
      for (i = 0; i < 9; i++) ray(c, x, gy - s * 1.7, 3.6 + i * 0.28 + rnd(i) * 0.2, s * 0.12, s * (0.3 + 0.7 * k * (0.5 + rnd(i + 4))));
      c.stroke();
    }
  }
  function fxHuntSet(g) { // 헌터 토스: 상대 중 체력이 가장 낮은 선수에게 이중 조준경 락온 + 세터에서 뻗는 점선 추적선 + 토스 호
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, st = g.st, p = g.p, pal = g.pal, tgt = lowestOpp(st, p.team), i;
    var hx = g.x + g.dir * s * 0.4, hy = g.feet - s * 2.2;
    if (tgt) {
      var tx = g.R.X(tgt.x), ty = g.R.ground - tgt.jump * s - s * 1.2;
      if (a > 0.01) {
        c.save(); c.translate(tx, ty); c.lineCap = 'round';
        reticle(c, s * (0.88 + 0.05 * Math.sin(t / 200)), t / 1500, pal.main, pal.hi, 1, 0.5 + 0.5 * Math.sin(t / 110), 0.72 * a, Math.max(1, s * 0.035));
        glow(c, 0, 0, s * 0.14, '#FFFFFF', 0.9 * a); c.restore();
        c.strokeStyle = pal.main; c.lineWidth = 1.3; c.globalAlpha = 0.5 * a; c.beginPath(); var n = 16, off = (t / 600) % 1;
        for (i = 0; i < n; i++) { var u0 = (i + off) / n, u1 = u0 + 0.4 / n; if (u1 > 1) break; c.moveTo(hx + (tx - hx) * u0, hy + (ty - hy) * u0); c.lineTo(hx + (tx - hx) * u1, hy + (ty - hy) * u1); }
        c.stroke();
      }
      if (age < 800) { // 토스 호: 세터 손 → 목표로 휘어 오르는 빛 꼬리
        var ps = easeOut(age / 600), qx = (hx + tx) / 2, qy = Math.min(hy, ty) - s * 1.6, bf = 1 - age / 800;
        c.strokeStyle = pal.hi; c.lineWidth = 2; c.beginPath();
        for (i = 0; i < 10; i++) { var s0 = ps - i * 0.04; if (s0 <= 0) break; var m0 = 1 - s0; c.globalAlpha = bf * (1 - i / 10) * 0.9; c.beginPath(); c.moveTo(m0 * m0 * hx + 2 * m0 * s0 * qx + s0 * s0 * tx, m0 * m0 * hy + 2 * m0 * s0 * qy + s0 * s0 * ty); var s1 = Math.max(0, s0 - 0.04), m1 = 1 - s1; c.lineTo(m1 * m1 * hx + 2 * m1 * s1 * qx + s1 * s1 * tx, m1 * m1 * hy + 2 * m1 * s1 * qy + s1 * s1 * ty); c.stroke(); }
        var m2 = 1 - ps; glow(c, m2 * m2 * hx + 2 * m2 * ps * qx + ps * ps * tx, m2 * m2 * hy + 2 * m2 * ps * qy + ps * ps * ty, s * 0.2, pal.main, bf);
      }
    }
    if (age < 800) { var k = easeOut(age / 520); gRing(c, g.x, g.gy, s * (0.3 + 1.4 * k), s * (0.3 + 1.4 * k) * 0.17, pal.hi, (1 - age / 800) * 0.9, 2.4); gRing(c, g.x, g.gy, s * (0.2 + 1.0 * k), s * (0.2 + 1.0 * k) * 0.17, pal.main, (1 - age / 800) * 0.7, 1.4); }
  }
  /* ===== (v24) 4스텝 필드 연출 강화: 공통 오라(마법진·도는 반짝임·빛기둥) + 오로라/타이달/코메트 지속 연출 + 스킬이 먹히는 순간의 임팩트 ===== */
  var GLYPH_N = { comet_ex: 7, gravity_set: 9, event_horizon: 10, phantom_feint: 3, counter_set: 6, riposte_dig: 5, life_drain: 7, dok_gamtu: 6, dok_ttukttak: 5, dok_onefoot: 4, dok_lure: 3, sky_spike: 5, zero_tempo: 12, absolute_guard: 6, aurora_set: 3, tidal_dig: 6, comet_spike: 5, cannon: 4, wall: 4, hunt_set: 8, iron_wall_dig: 6, hunt_exec: 8 };
  // 한 선수에게 두르는 오라: 바닥 마법진 + 도는 반짝임 4개 + 솟는 입자 + 발동 순간(age < 900) 빛기둥과 튀는 불꽃. fa = 0~1 세기
  function auraBurst(c, s, t, x, gy, cy, feet, pal, fa, n, age, dir) {
    var i;
    if (fa > 0.01) {
      groundGlyph(c, x, gy, s * 1.35, t / 1500, n, pal.main, pal.hi, fa * 0.8);
      for (i = 0; i < 4; i++) { // 몸을 도는 반짝임(타원 궤도)
        var an = t / 760 + i * 1.5708, tw = 0.6 + 0.4 * Math.sin(t / 110 + i * 2);
        spark4(c, x + Math.cos(an) * s * 0.85, cy + Math.sin(an) * s * 0.3 - s * 0.15 * (i % 2), s * 0.12 * tw, i % 2 ? pal.hi : pal.main, fa * (0.55 + 0.35 * Math.sin(an)));
      }
      for (i = 0; i < 6; i++) { var ph = (t / (1000 + 200 * rnd(i + 5)) + rnd(i)) % 1; glow(c, x + (rnd(i + 9) - 0.5) * s * 1.1, feet - s * (0.1 + 1.9 * ph), s * 0.1 * (1 - ph * 0.5), i % 2 ? pal.hi : pal.acc, fa * (1 - ph) * 0.8); }
    }
    if (age >= 0 && age < 900) { // 발동 빛기둥: 하늘로 솟았다 가늘어져요
      var k = age / 900, pw = s * (1.1 - 0.7 * k), ph2 = s * 9 * easeOut(age / 220);
      lightPillar(c, x, gy, pw, ph2, pal.main, (1 - k) * (1 - k) * 0.95);
      for (i = 0; i < 16; i++) { // 튀는 불꽃(중력)
        var sa = rnd(i + 3) * 6.283, sp = s * (1.4 + 3.2 * rnd(i + 7)), tt = age / 1000, px = x + Math.cos(sa) * sp * tt * (dir ? 1 : 1), py = cy + Math.sin(sa) * sp * tt * 0.7 + s * 9 * tt * tt * 0.5 - s * 0.6 * tt;
        glow(c, px, py, s * 0.07 * (1 - k), i % 2 ? pal.hi : pal.main, (1 - k) * 0.9);
        if (i % 4 === 0) spark4(c, px, py, s * 0.16 * (1 - k), '#FFFFFF', (1 - k) * 0.9);
      }
      gRing(c, x, gy, s * (0.3 + 2.0 * easeOut(age / 600)), s * (0.3 + 2.0 * easeOut(age / 600)) * 0.17, pal.hi, (1 - k) * 0.9, 3);
    }
  }
  // 대상 표식: 머리 위 아래 화살표 두 겹(위아래로 까딱) + 도는 고리 + 발밑 작은 마법진
  function markTarget(c, s, t, R, tgt, pal, a) {
    if (!tgt || a <= 0.01) return;
    var tx = R.X(tgt.x), gy = R.ground + 1, top = R.ground - tgt.jump * s - s * 2.2, bob = Math.sin(t / 130) * s * 0.07, i;
    c.strokeStyle = pal.hi; c.lineWidth = Math.max(1.4, s * 0.05);
    for (i = 0; i < 2; i++) { c.globalAlpha = a * (i ? 0.5 : 0.95); c.beginPath(); c.moveTo(tx - s * 0.2, top - s * 0.5 + bob - i * s * 0.25); c.lineTo(tx, top - s * 0.28 + bob - i * s * 0.25); c.lineTo(tx + s * 0.2, top - s * 0.5 + bob - i * s * 0.25); c.stroke(); }
    glow(c, tx, top - s * 0.3 + bob, s * 0.3, pal.main, 0.7 * a);
    groundGlyph(c, tx, gy, s * 0.9, -t / 900, 8, pal.main, pal.hi, a * 0.7);
  }
  function fxFlair(g) {
    var f = g.f, key = f.key, a = f.win ? g.a : smooth(g.age / 200) * clamp(g.rem / 400, 0, 1);
    auraBurst(g.c, g.s, g.t, g.x, g.gy, g.cy, g.feet, g.pal, a, GLYPH_N[key] || 5, g.age, g.dir);
    if (key === 'hunt_set' || key === 'hunt_exec') markTarget(g.c, g.s, g.t, g.R, lowestOpp(g.st, g.p.team), g.pal, a * (f.win ? 1 : smooth((g.age - 100) / 200)));
  }
  function fxAurora(g) { // 오로라 토스: 세터 몸 위로 일렁이는 오로라 띠 세 줄 + 후광 + 반짝임. 발동 순간엔 나선으로 솟는 빛 알갱이
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, x = g.x, cy = g.cy, feet = g.feet, i, j, pass;
    if (a > 0.01) {
      glow(c, x, cy - s * 0.3, s * 1.6, pal.main, 0.12 * a); glow(c, x, cy - s * 0.6, s * 0.9, pal.acc, 0.1 * a);
      for (j = 0; j < 3; j++) for (pass = 0; pass < 2; pass++) {
        c.strokeStyle = j % 2 ? pal.acc : pal.main; c.lineWidth = pass ? Math.max(1.4, s * 0.05) : s * 0.22; c.globalAlpha = a * (pass ? 0.65 : 0.07); c.beginPath();
        for (i = 0; i <= 10; i++) { var fq = i / 10, xx = x + Math.sin(fq * 5 + t / 430 + j * 2.1) * s * (0.2 + 0.4 * fq), yy = feet - s * (0.1 + 3.0 * fq); if (i) c.lineTo(xx, yy); else c.moveTo(xx, yy); }
        c.stroke();
      }
      for (i = 0; i < 3; i++) spark4(c, x + (i - 1) * s * 0.55, feet - s * (3.3 + 0.2 * Math.sin(t / 300 + i)), s * 0.14, i % 2 ? pal.hi : '#FFFFFF', a * Math.max(0, Math.sin(t / 150 + i * 2)));
    }
    if (age < 900) { // 나선 빛
      var k = age / 900;
      for (i = 0; i < 22; i++) { var u0 = (i / 22 + age / 700) % 1, ang = u0 * 18 + i * 0.5; glow(c, x + Math.cos(ang) * s * (0.9 - 0.5 * u0), feet - s * (0.1 + 3.2 * u0), s * 0.07 * (1 - 0.5 * u0), i % 2 ? pal.hi : pal.main, (1 - k) * Math.sin(Math.PI * u0) * 1.1); }
    }
  }
  function fxTidal(g) { // 타이달 디그: 발밑을 도는 물결 고리 + 올라오는 물방울 + 주기적으로 퍼지는 파문. 발동 순간엔 물 왕관
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, x = g.x, gy = g.gy, cy = g.cy, feet = g.feet, i, j;
    if (a > 0.01) {
      var rx = s * 1.05, wg = c.createLinearGradient(0, feet, 0, feet - s * 2.9); // 몸을 감싸 올라오는 물기둥(옅은 푸른 막)
      wg.addColorStop(0, colorA(pal.main, 0.3)); wg.addColorStop(0.65, colorA(pal.acc, 0.1)); wg.addColorStop(1, colorA(pal.acc, 0));
      c.fillStyle = wg; c.globalAlpha = a; c.beginPath();
      for (i = 0; i <= 8; i++) { var wy = feet - s * 2.9 * i / 8; if (i) c.lineTo(x - s * (0.75 - 0.2 * i / 8) + Math.sin(i * 0.9 + t / 300) * s * 0.07, wy); else c.moveTo(x - s * 0.75, wy); }
      for (i = 8; i >= 0; i--) c.lineTo(x + s * (0.75 - 0.2 * i / 8) + Math.sin(i * 0.9 + t / 260 + 2) * s * 0.07, feet - s * 2.9 * i / 8);
      c.closePath(); c.fill();
      c.strokeStyle = pal.hi; c.lineWidth = 1.2; c.globalAlpha = a * 0.5; c.beginPath(); c.ellipse(x, feet - s * 2.9, s * 0.55, s * 0.09, 0, 0, 6.283); c.stroke();
      for (j = 0; j < 2; j++) { // 물결치는 고리 두 줄
        c.strokeStyle = j ? pal.acc : pal.hi; c.lineWidth = j ? 1.2 : 1.8; c.globalAlpha = a * (j ? 0.5 : 0.8); c.beginPath();
        for (i = 0; i <= 36; i++) { var an = i / 36 * 6.283, rr = rx * (1 - 0.14 * j) * (1 + 0.07 * Math.sin(an * 6 + t / 260 * (j ? -1 : 1))); var px = x + Math.cos(an) * rr, py = gy + Math.sin(an) * rr * 0.2 - s * 0.04 * (1 + Math.sin(an * 6 + t / 260)) * 0.5; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
        c.stroke();
      }
      for (j = 0; j < 2; j++) { var pk = ((t / 1100) + j * 0.5) % 1; gRing(c, x, gy, s * (0.4 + 1.3 * pk), s * (0.4 + 1.3 * pk) * 0.17, pal.hi, (1 - pk) * 0.5 * a, 1.4); }
      glow(c, x, cy, s * 1.3, pal.main, 0.1 * a);
      for (i = 0; i < 8; i++) { var ph = (t / (1300 + 250 * rnd(i + 4)) + rnd(i)) % 1; c.strokeStyle = i % 2 ? pal.hi : pal.acc; c.lineWidth = 1; c.globalAlpha = a * Math.sin(Math.PI * ph) * 0.8; c.beginPath(); c.arc(x + (rnd(i + 8) - 0.5) * s * 1.2 + Math.sin(t / 300 + i) * s * 0.08, feet - s * (0.1 + 1.9 * ph), s * 0.07 * (0.6 + rnd(i + 2)), 0, 6.283); c.stroke(); }
    }
    if (age < 900) { // 물 왕관: 바닥에서 솟는 물기둥 가시 + 튀는 물방울
      var k = age / 900;
      for (i = 0; i < 14; i++) { var ang = Math.PI + (i + 0.5) / 14 * Math.PI, cr = easeOut((age - Math.abs(i - 7) * 14) / 320); if (cr <= 0) continue; var ex = x + Math.cos(ang) * s * 0.75 * (0.4 + 0.6 * cr), ey = gy + Math.sin(ang) * s * 0.12, th = s * (0.5 + 0.9 * rnd(i + 4)) * cr * (1 - smooth((age - 450) / 450)); taper(c, ex, ey - th, ex, ey, 1, s * 0.12, i % 2 ? pal.hi : pal.acc, 0.85 * (1 - k)); }
      for (i = 0; i < 20; i++) { var tt = age / 1000, dsa = -Math.PI * (0.15 + 0.7 * rnd(i + 3)), dsp = s * (2 + 3 * rnd(i + 9)); glow(c, x + Math.cos(dsa) * dsp * tt * 0.6, gy + Math.sin(dsa) * dsp * tt + s * 9 * tt * tt, s * 0.06 * (1 - k), i % 2 ? '#FFFFFF' : pal.acc, (1 - k) * 0.9); }
      gRing(c, x, gy, s * (0.3 + 1.7 * easeOut(age / 560)), s * (0.3 + 1.7 * easeOut(age / 560)) * 0.17, pal.hi, (1 - k) * 0.9, 2.6);
    }
  }
  function fxComet(g) { // 코메트 스파이크: 몸에서 타오르는 불꽃 혀 + 달아오른 후광 + 솟는 불씨. 발동 순간엔 불덩이 폭발
    var c = g.c, s = g.s, t = g.t, a = g.a, age = g.age, pal = g.pal, x = g.x, gy = g.gy, cy = g.cy, feet = g.feet, i, dir = g.dir;
    if (a > 0.01) {
      var br = 0.5 + 0.5 * Math.sin(t / 170);
      glow(c, x, cy - s * 0.2, s * (1.5 + 0.15 * br), pal.main, (0.18 + 0.08 * br) * a); glow(c, x, cy - s * 0.4, s * 0.8, pal.acc, 0.14 * a);
      for (i = 0; i < 5; i++) { // 어깨에서 일렁이며 솟는 불꽃 혀
        var fx0 = x + (i - 2) * s * 0.26, fh = s * (0.8 + 0.5 * Math.sin(t / 120 + i * 1.7)) * (1 - 0.15 * Math.abs(i - 2)), sway = Math.sin(t / 200 + i) * s * 0.1;
        taper(c, fx0 + sway, feet - s * 1.0 - fh, fx0, feet - s * 1.0, 1, s * 0.2, i % 2 ? pal.acc : pal.main, 0.55 * a);
        taper(c, fx0 + sway * 0.6, feet - s * 1.0 - fh * 0.6, fx0, feet - s * 1.0, 1, s * 0.08, pal.hi, 0.6 * a);
      }
      for (i = 0; i < 10; i++) { var ph = (t / (800 + 200 * rnd(i + 5)) + rnd(i)) % 1; glow(c, x + (rnd(i + 9) - 0.5) * s * 1.0 + Math.sin(t / 220 + i) * s * 0.1, feet - s * (0.2 + 2.3 * ph), s * 0.08 * (1 - ph * 0.5), ph < 0.5 ? pal.hi : pal.acc, a * (1 - ph) * 0.9); }
      gRing(c, x, gy, s * (1.0 + 0.08 * br), s * (1.0 + 0.08 * br) * 0.2, pal.acc, 0.55 * a, 1.6);
    }
    if (age < 900) {
      var k = age / 900, hx = x + dir * s * 0.4, hy = feet - s * 2.0;
      glow(c, hx, hy, s * 2.8 * easeOut(age / 260), pal.main, (1 - k) * 0.7); glow(c, hx, hy, s * 1.0, '#FFFFFF', (1 - k) * (1 - k));
      c.strokeStyle = pal.acc; c.lineWidth = 1.4; c.globalAlpha = (1 - k); c.beginPath(); for (i = 0; i < 12; i++) ray(c, hx, hy, i * 0.5236 + rnd(i) * 0.3, s * 0.3, s * (0.7 + 1.3 * easeOut(age / 400) * (0.5 + 0.5 * rnd(i + 3)))); c.stroke();
    }
  }
  var FX_FN = { phantom_feint: fxFeint, counter_set: fxCounter, riposte_dig: fxRiposte, life_drain: fxDrain, hunter: fxHunter, hunt_exec: fxHunter, sniper: fxSniper, poacher: fxPoacher, iron: fxIron, server: fxServe, jump_serve_ace: fxServe, quick_combo: fxQuick, cannon: fxCannon, wall: fxWall, iron_wall_dig: fxDome, hunt_set: fxHuntSet, aurora_set: fxAurora, tidal_dig: fxTidal, comet_spike: fxComet, dok_gamtu: fxDokGamtu, dok_ttukttak: fxDokTtuk, dok_onefoot: fxDokOnefoot, dok_lure: fxDokLure,
    comet_ex: extFx('fxSilver', fxComet), gravity_set: extFx('fxGravity', fxAurora), event_horizon: extFx('fxHorizon', fxTidal) }; // (v27) 우주 4스텝은 cosmic-fx.js(CourtCosmic)가 그려요
  function extFx(name, fb) { return function (g) { var X = root.CourtCosmic; if (X && X[name]) X[name](g); else fb(g); }; }
  Renderer.prototype.drawInfield = function (st, fx) {
    var f = fx.f, p = st.players[f.p], fn = FX_FN[f.key]; if (!p || !fn) return;
    var g = this._fg || (this._fg = {}), s = this.s, c = this.ctx, age = fx.age;
    g.c = c; g.s = s; g.R = this; g.st = st; g.f = f; g.p = p; g.t = st.t; g.age = age; g.rem = fx.rem; g.pal = SK_PAL[f.key] || SK_PAL.hunter; g.lv = EX_LV[f.key] || 0;
    g.dir = p.team === 0 ? 1 : -1; g.x = this.X(p.x); g.feet = this.ground - p.jump * s; g.gy = this.ground + 1; g.cy = g.feet - s * 0.95;
    g.a = f.win ? smooth(age / 300) * (fx.rem < 500 ? smooth(fx.rem / 500) : 1) : 1;
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; c.lineJoin = 'round';
    fn(g);
    if (f.step >= 4) fxFlair(g); // (v24) 4스텝: 마법진·도는 반짝임·빛기둥·대상 표식
    c.restore();
  };

  /* ===== (v24) 임팩트: 스킬이 실제로 먹히는 순간(스파이크·토스·리시브·블록)에 터지는 연출. Replay.impacts → skillFx().imp ===== */
  // 착탄 크레이터: 섬광 → 달아오른 테두리 고리 → 바닥을 따라 퍼지는 균열 → 튀는 불씨(중력). big = 크기 배율
  function crater(g, ld, big, col1, col2) {
    return; // (v25) 착탄 폭발은 drawBoom(스킬별 지면 폭발)이 맡아요
    var c = g.c, s = g.s, f = g.f, lx = g.R.X(f.landX), ly = g.R.ground, k = ld / 1100, i, ck = easeOut(ld / 260);
    if (ld < 260) { glow(c, lx, ly - s * 0.2, s * 2.4 * big * (0.5 + 0.5 * easeOut(ld / 140)), col1, 0.6 * (1 - ld / 260)); glow(c, lx, ly - s * 0.2, s * 0.8 * big, '#FFFFFF', 0.8 * (1 - ld / 260)); }
    var rk = easeOut(ld / 700), rx = s * (0.3 + 1.1 * big * rk);
    c.strokeStyle = col1; c.lineWidth = 3 * (1 - k) + 0.8; c.globalAlpha = (1 - k) * 0.9; c.beginPath(); c.ellipse(lx, ly, rx, rx * 0.2, 0, 0, 6.283); c.stroke();
    c.fillStyle = col2; c.globalAlpha = 0.25 * (1 - k); c.beginPath(); c.ellipse(lx, ly, rx * 0.8, rx * 0.16, 0, 0, 6.283); c.fill();
    c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; c.globalAlpha = (1 - k) * 0.8;
    for (i = 0; i < 8; i++) { var sd = i % 2 ? 1 : -1; bolt(c, lx, ly, lx + sd * s * (0.5 + 1.5 * rnd(i + 2)) * big * ck, ly + s * (0.03 + 0.1 * rnd(i + 5)), i + 31, s * 0.05, 4); }
    var tt = ld / 1000;
    for (i = 0; i < 18; i++) {
      var an = -Math.PI * (0.1 + 0.8 * rnd(i + 11)), sp = s * (3 + 7 * rnd(i + 17)) * big, px = lx + Math.cos(an) * sp * tt, py = ly + Math.sin(an) * sp * tt + 0.5 * s * 20 * tt * tt;
      if (py > ly) continue; glow(c, px, py, s * 0.06 * (1 - k), i % 3 ? col1 : '#FFFFFF', (1 - k) * 0.9);
    }
  }
  function impComet(g) { // 코메트 스파이크: 타점 점화 → 불꽃 혜성 꼬리(반짝이 꼬리) → 착탄 크레이터
    var c = g.c, s = g.s, age = g.age, pal = g.pal, f = g.f, st = g.st, i, bx = g.bx, by = g.by;
    if (age < 320) { var k = age / 320; glow(c, bx, by, s * 2.8 * (0.5 + 0.5 * easeOut(age / 150)), pal.main, 0.75 * (1 - k)); glow(c, bx, by, s, '#FFFFFF', 0.9 * (1 - k)); c.strokeStyle = pal.acc; c.lineWidth = 1.5; c.globalAlpha = 1 - k; c.beginPath(); for (i = 0; i < 12; i++) ray(c, bx, by, i * 0.5236 + rnd(i) * 0.3, s * 0.3, s * (0.6 + 1.5 * easeOut(age / 300) * (0.5 + 0.5 * rnd(i + 2)))); c.stroke(); gRing(c, bx, by, s * (0.3 + 1.6 * easeOut(age / 300)), s * (0.3 + 1.6 * easeOut(age / 300)), pal.hi, (1 - k) * 0.8, 2.4); }
    var flight = f.landT != null ? f.landT - f.t + 120 : 800;
    if (age < flight && st.ball.vis && st.ball.kind === 'spike') {
      var tp = g.R.trailPts(st, 12, 14), n = tp.n;
      if (n >= 2) {
        taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 1.3, s * 0.08, pal.acc, 0.38); taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.75, s * 0.05, pal.main, 0.7); taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.22, s * 0.02, '#FFFFFF', 0.95);
        var fl = Math.floor(g.t / 45);
        for (i = 1; i < n; i++) { var jx = tp.x[i] + (rnd(fl + i) - 0.5) * s * 0.6, jy = tp.y[i] + (rnd(fl + i * 3) - 0.5) * s * 0.6; glow(c, jx, jy, s * 0.12 * (1 - i / n), i % 2 ? pal.hi : pal.main, 0.9 * (1 - i / n)); if (i % 3 === 0) spark4(c, jx, jy, s * 0.2 * (1 - i / n), '#FFFFFF', 0.9 * (1 - i / n) * (0.5 + 0.5 * Math.sin(g.t / 40 + i))); }
      }
      if (n >= 1) { glow(c, tp.x[0], tp.y[0], s * 1.3, pal.main, 0.8); glow(c, tp.x[0], tp.y[0], s * 0.5, '#FFFFFF', 1); spark4(c, tp.x[0], tp.y[0], s * 0.55, pal.hi, 0.8); }
    }
    if (f.ground && f.landT != null) { var ld = g.t - f.landT; if (ld >= 0 && ld < 1100) crater(g, ld, 1.15, pal.main, pal.acc); }
  }
  function impCannon(g) { // 캐논 샷: 포구 렌즈 플레어 섬광 + 충격파(세로 고리) + 연기 + 굵은 포탄 줄기 + 착탄 충격
    var c = g.c, s = g.s, age = g.age, pal = g.pal, f = g.f, st = g.st, i, bx = g.bx, by = g.by, dir = g.dir;
    if (age < 380) {
      var k = age / 380, sr = s * (0.9 - 0.3 * k);
      muzzleFlash(c, bx + dir * s * 0.1, by, sr * 0.75 * (0.7 + 0.3 * easeOut(Math.min(1, age / 60))), dir, pal.main, pal.hi, 1 - k * k, 3);
      for (i = 0; i < 2; i++) gRing(c, bx + dir * s * 0.3 * k, by, s * (0.1 + 0.5 * easeOut(k) + 0.12 * i), s * (0.2 + 1.3 * easeOut(k) + 0.2 * i), i ? pal.main : pal.hi, (1 - k) * 0.8, 2.6 - i);
      for (i = 0; i < 3; i++) taper(c, bx - dir * s * 0.2, by + (i - 1) * s * 0.28, bx - dir * (s * 0.2 + s * 2.2 * easeOut(k)), by + (i - 1) * s * 0.28, 2.4, 0.5, pal.acc, 0.7 * (1 - k)); // 뒤로 흐르는 충격선
      for (i = 0; i < 4; i++) { var sk = easeOut(clamp((age - 40) / 340, 0, 1)); glow(c, bx - dir * s * (0.2 + 0.6 * sk) + (i - 1.5) * s * 0.12, by - s * 0.1 - sk * s * (0.3 + 0.2 * i), s * (0.18 + 0.2 * sk), pal.acc, 0.2 * (1 - k)); } // 연기
    }
    var flight = f.landT != null ? f.landT - f.t + 100 : 700;
    if (age < flight && st.ball.vis && st.ball.kind === 'spike') {
      var tp = g.R.trailPts(st, 10, 14), n = tp.n;
      if (n >= 2) { taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 1.1, s * 0.08, pal.main, 0.5); taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.4, s * 0.04, pal.hi, 0.9); for (i = 2; i < n; i += 2) gRing(c, tp.x[i], tp.y[i], s * 0.12, s * 0.3, pal.acc, 0.5 * (1 - i / n), 1.2); }
      if (n >= 1) { glow(c, tp.x[0], tp.y[0], s * 0.9, pal.main, 0.8); glow(c, tp.x[0], tp.y[0], s * 0.35, '#FFFFFF', 1); }
    }
    if (f.ground && f.landT != null) { var ld = g.t - f.landT; if (ld >= 0 && ld < 1000) crater(g, ld, 0.9, pal.main, pal.acc); }
  }
  function impHuntSet(g) { // 헌터 토스 스파이크: 붉은 추적 줄기 + 목표를 베는 락온 사선(발톱 3줄) + 조준경 수축
    var c = g.c, s = g.s, age = g.age, pal = g.pal, f = g.f, st = g.st, i, t = g.t, tgt = f.target && st.players[f.target];
    var flight = f.landT != null ? f.landT - f.t + 120 : 700;
    if (age < flight && st.ball.vis && st.ball.kind === 'spike') {
      var tp = g.R.trailPts(st, 10, 14), n = tp.n;
      if (n >= 2) { taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.9, s * 0.05, pal.main, 0.4); taper(c, tp.x[0], tp.y[0], tp.x[n - 1], tp.y[n - 1], s * 0.3, s * 0.03, pal.hi, 0.9); }
      if (n >= 1) { glow(c, tp.x[0], tp.y[0], s * 0.8, pal.main, 0.8); glow(c, tp.x[0], tp.y[0], s * 0.3, '#FFFFFF', 1); }
    }
    if (!tgt) return;
    var tx = g.R.X(tgt.x), ty = g.R.ground - tgt.jump * s - s * 1.2, arr = f.landT != null ? f.landT : f.t + 500, sa = t - arr;
    if (sa > -420 && sa < 0) { var cv = easeOut((sa + 420) / 420), rr = s * (0.5 + 1.1 * (1 - cv)); c.save(); c.translate(tx, ty); c.lineCap = 'round'; reticle(c, rr, (1 - cv) * 2.6, pal.main, pal.hi, 1, 0.5, 0.9 * cv, Math.max(1, s * 0.035)); c.restore(); }
    if (sa >= -30 && sa < 520) {
      var sk = easeOut((sa + 30) / 200), sf = 1 - clamp(sa / 520, 0, 1);
      for (i = -1; i <= 1; i++) { var qx0 = tx - s * 0.95 + i * s * 0.26, qy0 = ty - s * 1.4, qx1 = tx + s * 0.95 + i * s * 0.26, qy1 = ty + s * 1.2; taper(c, qx0 + (qx1 - qx0) * sk, qy0 + (qy1 - qy0) * sk, qx0, qy0, i ? s * 0.09 : s * 0.22, 1, i ? pal.acc : pal.main, 0.95 * sf); }
      glow(c, tx, ty, s * (0.6 + 0.9 * (1 - sf)), pal.main, 0.7 * sf); glow(c, tx, ty, s * 0.25, '#FFFFFF', 0.95 * sf); spark4(c, tx, ty, s * 0.7 * sf, '#FFFFFF', 0.9 * sf);
      gRing(c, tx, ty, s * (0.2 + 1.1 * easeOut(sa / 520 + 0.06)), s * (0.2 + 1.1 * easeOut(sa / 520 + 0.06)), pal.hi, sf * 0.8, 2.2);
    }
  }
  function impAurora(g) { // 오로라 토스: 토스 호를 따라 흐르는 오로라 리본 세 줄 + 반짝이는 꼬리, 세터 손에서 터지는 후광
    var c = g.c, s = g.s, t = g.t, age = g.age, pal = g.pal, f = g.f, R = g.R, i, j, fd = f.fd || 800, tr = t - (f.t + fd), N = 14, px = g.px || (g.px = []), py = g.py || (g.py = []), m = 0, fo = tr > 0 ? 1 - clamp(tr / 500, 0, 1) : 1;
    if (age < 420) { var k = age / 420; gRing(c, g.bx, g.by, s * (0.2 + 1.4 * easeOut(k)), s * (0.2 + 1.4 * easeOut(k)), pal.hi, (1 - k) * 0.9, 2.4); glow(c, g.bx, g.by, s * 1.4, pal.main, 0.5 * (1 - k)); for (i = 0; i < 8; i++) spark4(c, g.bx + Math.cos(i * 0.785) * s * (0.3 + 0.9 * easeOut(k)), g.by + Math.sin(i * 0.785) * s * (0.3 + 0.9 * easeOut(k)), s * 0.13, i % 2 ? pal.hi : pal.main, (1 - k)); }
    if (fo <= 0.01) return;
    for (i = 0; i < N; i++) { var tt = Math.min(t, f.t + fd) - i * 42; if (tt < f.t) break; var b = R.replay.ballAt(tt); if (!b.vis) break; px[m] = R.X(b.x); py[m] = R.Y(b.y) - s * 0.2; m++; }
    if (m < 2) return;
    for (j = 0; j < 3; j++) {
      c.strokeStyle = j === 0 ? pal.main : j === 1 ? pal.acc : pal.hi;
      for (var pass = 0; pass < 2; pass++) {
        c.lineWidth = pass ? Math.max(1.2, s * 0.05 * (j === 2 ? 0.6 : 1)) : s * 0.24; c.globalAlpha = fo * (pass ? 0.75 : 0.08); c.beginPath();
        for (i = 0; i < m; i++) { var off = Math.sin(i * 0.75 + t / 140 + j * 2.1) * s * 0.2 * (i / N + 0.2) * (j - 1), nx = i + 1 < m ? py[i + 1] - py[i] : py[i] - py[i - 1], ny = i + 1 < m ? px[i] - px[i + 1] : px[i - 1] - px[i], nl = Math.hypot(nx, ny) || 1; var qx = px[i] + nx / nl * off * 1.5, qy = py[i] + ny / nl * off * 1.5; if (i) c.lineTo(qx, qy); else c.moveTo(qx, qy); }
        c.stroke();
      }
    }
    for (i = 0; i < m; i += 2) glow(c, px[i] + (rnd(i + 3) - 0.5) * s * 0.4, py[i] + (rnd(i + 8) - 0.5) * s * 0.4, s * 0.07 * (1 - i / N), i % 4 ? pal.hi : pal.acc, fo * (1 - i / N));
    glow(c, px[0], py[0], s * 0.7, pal.main, 0.7 * fo); glow(c, px[0], py[0], s * 0.28, '#FFFFFF', fo); spark4(c, px[0], py[0], s * 0.4, '#FFFFFF', 0.8 * fo);
  }
  function impTidal(g) { // 타이달 디그 리시브: 받는 자리에서 물 왕관 + 앞으로 밀려 나가는 파도 호 + 물방울
    var c = g.c, s = g.s, age = g.age, pal = g.pal, f = g.f, st = g.st, i, p = st.players[f.p], dir = g.dir;
    var k = age / 900, x = p ? g.R.X(p.x) : g.bx, gy = g.R.ground + 1;
    glow(c, g.bx, g.by, s * 1.8 * (1 - clamp(age / 300, 0, 1)), pal.hi, 0.8 * (1 - clamp(age / 300, 0, 1))); gRing(c, g.bx, g.by, s * (0.2 + 1.2 * easeOut(age / 400)), s * (0.2 + 1.2 * easeOut(age / 400)), pal.hi, (1 - clamp(age / 400, 0, 1)) * 0.9, 2.4);
    for (i = 0; i < 16; i++) { var ang = Math.PI + (i + 0.5) / 16 * Math.PI, cr = easeOut((age - Math.abs(i - 8) * 12) / 300); if (cr <= 0) continue; var ex = x + Math.cos(ang) * s * 0.9 * (0.4 + 0.6 * cr), ey = gy + Math.sin(ang) * s * 0.15, th = s * (0.6 + 1.1 * rnd(i + 4)) * cr * (1 - smooth((age - 420) / 480)); taper(c, ex, ey - th, ex, ey, 1, s * 0.14, i % 2 ? pal.hi : pal.acc, 0.9 * (1 - k)); }
    var wk = easeOut(age / 700); // 앞으로 밀려 나가는 물결 호(세로로 선 반원)
    for (i = 0; i < 3; i++) { c.strokeStyle = i === 1 ? pal.hi : pal.acc; c.lineWidth = 3 - i * 0.8; c.globalAlpha = (1 - wk) * 0.85; c.beginPath(); c.ellipse(x + dir * s * (0.4 + 2.2 * wk + 0.25 * i), gy - s * 0.9, s * (0.3 + 0.2 * wk), s * (0.9 + 0.5 * wk - 0.1 * i), 0, dir > 0 ? -1.2 : Math.PI - 1.2 + 0.0, dir > 0 ? 1.2 : Math.PI + 1.2); c.stroke(); }
    var tt = age / 1000;
    for (i = 0; i < 26; i++) { var dsa = -Math.PI * (0.1 + 0.8 * rnd(i + 3)), dsp = s * (2 + 4 * rnd(i + 9)); glow(c, x + Math.cos(dsa) * dsp * tt * 0.7 + dir * s * tt * 0.5, gy + Math.sin(dsa) * dsp * tt + s * 10 * tt * tt, s * 0.06 * (1 - k), i % 2 ? '#FFFFFF' : pal.acc, (1 - k) * 0.9); }
  }
  function impWall(g) { // 철벽 블록: 막는 순간 벽 면이 물결치는 파문(세로 고리) + 금 + 육각 파편 + 섬광
    var c = g.c, s = g.s, age = g.age, pal = g.pal, i, bx = g.bx, by = g.by, k = age / 800;
    if (age < 260) { glow(c, bx, by, s * 2.2 * (0.5 + 0.5 * easeOut(age / 120)), pal.hi, 0.7 * (1 - age / 260)); glow(c, bx, by, s * 0.8, '#FFFFFF', 0.9 * (1 - age / 260)); spark4(c, bx, by, s * 0.9 * (1 - age / 260), '#FFFFFF', 0.9); }
    for (i = 0; i < 3; i++) { var rk = easeOut((age - i * 70) / 520); if (rk > 0 && rk < 1) { c.strokeStyle = i === 1 ? pal.acc : pal.hi; c.lineWidth = 3 * (1 - rk) + 0.6; c.globalAlpha = (1 - rk) * 0.9; c.beginPath(); c.ellipse(bx, by, s * (0.12 + 0.35 * rk), s * (0.3 + 1.8 * rk), 0, 0, 6.283); c.stroke(); } }
    c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.globalAlpha = (1 - k) * 0.9; var ck = easeOut(age / 220);
    for (i = 0; i < 7; i++) bolt(c, bx, by, bx + Math.cos(i * 0.9 + 0.3) * s * 1.4 * ck, by + Math.sin(i * 0.9 + 0.3) * s * 1.4 * ck, i * 3 + 5, s * 0.07, 6);
    var tt = age / 1000;
    for (i = 0; i < 12; i++) { var an = rnd(i) * 6.283, sp = s * (1.5 + 3 * rnd(i + 6)), qx = bx + Math.cos(an) * sp * tt, qy = by + Math.sin(an) * sp * tt + s * 5 * tt * tt, ll = s * (0.07 + 0.07 * rnd(i + 2)), rt = an + tt * 7; c.fillStyle = i % 3 ? pal.hi : pal.main; c.globalAlpha = (1 - k) * 0.9; c.beginPath(); c.moveTo(qx + Math.cos(rt) * ll, qy + Math.sin(rt) * ll); c.lineTo(qx + Math.cos(rt + 2.1) * ll, qy + Math.sin(rt + 2.1) * ll); c.lineTo(qx + Math.cos(rt + 4.2) * ll, qy + Math.sin(rt + 4.2) * ll); c.closePath(); c.fill(); }
  }
  function impIron(g) { // 철벽 디그 리시브: '쨍' 하고 튀는 금빛 불꽃 + 바닥 충격 + 몸을 감싼 돔 번쩍
    var c = g.c, s = g.s, age = g.age, pal = g.pal, f = g.f, st = g.st, i, p = st.players[f.p], k = age / 800, x = p ? g.R.X(p.x) : g.bx, gy = g.R.ground + 1;
    if (age < 240) { var q = 1 - age / 240; glow(c, g.bx, g.by, s * 1.5, pal.acc, 0.6 * q); glow(c, g.bx, g.by, s * 0.55, '#FFFFFF', 0.8 * q); spark4(c, g.bx, g.by, s * 0.8 * q, '#FFFFFF', 0.9); if (p) glow(c, x, gy - s * 1.2, s * 1.4, pal.hi, 0.16 * q); }
    var tt = age / 1000;
    for (i = 0; i < 20; i++) { var an = -Math.PI * (0.05 + 0.9 * rnd(i + 3)), sp = s * (2 + 5 * rnd(i + 9)), qx = g.bx + Math.cos(an) * sp * tt, qy = g.by + Math.sin(an) * sp * tt + s * 9 * tt * tt, vx = Math.cos(an) * sp, vy = Math.sin(an) * sp + s * 18 * tt; taper(c, qx, qy, qx - vx * 0.03, qy - vy * 0.03, 2.8, 0.4, i % 3 ? pal.acc : '#FFFFFF', (1 - k)); }
    for (i = 0; i < 2; i++) { var rk = easeOut((age - i * 100) / 560); if (rk > 0 && rk < 1) gRing(c, x, gy, s * (0.3 + 1.6 * rk), s * (0.3 + 1.6 * rk) * 0.16, i ? pal.acc : pal.hi, (1 - rk) * 0.9, 3 - i); }
  }
  var IMP_FN = { phantom_feint: impFeint, counter_set: impCounter, riposte_dig: impRiposte, life_drain: impDrain, drain_flow: impDrainFlow, comet_spike: impComet, cannon: impCannon, hunt_set: impHuntSet, aurora_set: impAurora, tidal_dig: impTidal, wall: impWall, iron_wall_dig: impIron, dok_onefoot: impDokOnefoot, dok_lure: impDokLure,
    comet_ex: extFx('impSilver', impComet), gravity_set: extFx('impGravity', impHuntSet), event_horizon: extFx('impHorizon', impTidal) };
  Renderer.prototype.drawSkillImpact = function (st, im) {
    var f = im.i, fn = IMP_FN[f.key]; if (!fn) return;
    if (this.replay.cineQuiet && this.replay.cineQuiet(st.t)) return; // (12/14) 코메트 EX 컷신(확대) 중에는 컷신이 그려요
    var g = this._ig || (this._ig = {}), s = this.s, c = this.ctx, p = st.players[f.p], b = this.replay.ballAt(f.t + 2);
    g.c = c; g.s = s; g.R = this; g.st = st; g.f = f; g.t = st.t; g.age = im.age; g.pal = SK_PAL[f.key] || SK_PAL.hunter; g.dir = f.team === 0 ? 1 : -1;
    if (b && b.vis && isFinite(b.x)) { g.bx = this.X(b.x); g.by = this.Y(b.y) - s * 0.2; } else if (p) { g.bx = this.X(p.x) + g.dir * s * 0.45; g.by = this.ground - p.jump * s - s * 1.6; } else return;
    c.save(); c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; c.lineJoin = 'round';
    fn(g);
    c.restore();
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

  /* ================= 특별 상황 표시(v27) =================
   * 모든 특별 순간(KILL BLOCK·SUPER DIG·SAVE·ACE·RALLY·SAVED·DEUCE·TIME OUT·SMASH·세트 종료)이 같은 문법을 써요.
   *   화면 위쪽 1/3 · 글자 한 줄(필요한 정보만 뒤에 작고 흐리게) · 순간 색의 가는 밑줄 하나 · 약 1.1초.
   * 섬광·도형·테두리는 없고, 모두 재생 시각(age)만으로 그려요(탐색·되감기에도 같은 그림). */
  var BN_MS = 1100, BN_IN = 180, BN_OUT = 300;

  // 배너 한 줄. o: { age, dur, title, info, col, size, team } — team(0=왼쪽, 1=오른쪽)이 있으면 그 팀 코트 쪽 위에, 없으면 가운데에 둬요.
  Renderer.prototype.banner = function (o) {
    var age = o.age, dur = Math.min(o.dur, BN_MS * (o.size > 1 ? 1.27 : 1));
    if (age < 0 || age >= dur) return;
    var a = smooth(age / BN_IN) * (1 - smooth((age - (dur - BN_OUT)) / BN_OUT)) * (o.fade == null ? 1 : o.fade);
    if (a <= 0.01) return;
    var c = this.ctx, w = this.w, h = this.h, compact = this.compact();
    // 좁은 화면(스코어바가 캔버스 밖)은 화면 폭 기준, 넓은 화면은 위에 겹친 스코어바 아래로
    var fs0 = compact ? clamp(w * 0.07, 20, 30) : clamp(Math.min(w * 0.036, h * 0.09), 18, 40);
    var cy = compact ? Math.max(fs0 * 1.75, h * 0.2) : Math.min(Math.max(102 + fs0 * 0.65, h * 0.26), h * 0.64);
    var fs = fs0 * 0.75 * (o.size || 1), tw, iw = 0, gap = 0, fi = 0;
    c.save(); c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    for (var pass = 0; pass < 2; pass++) { // 좁은 화면에서 넘치면 한 번 줄여 다시 재요
      font(c, fs, 700); spaced(c, fs * 0.08); tw = c.measureText(o.title).width;
      if (o.info) { fi = Math.max(10, fs * 0.56); gap = fs * 0.55; font(c, fi, 600); spaced(c, fi * 0.06); iw = c.measureText(o.info).width; }
      var total = tw + gap + iw, room = o.team == null ? w - 24 : w * 0.55;
      if (total <= room) break;
      fs *= Math.max(0.6, room / total);
    }
    var all = tw + gap + iw, mid = o.team == null ? w / 2 : w * (o.team === 0 ? 0.25 : 0.75);
    var x = clamp(mid - all / 2, 12, Math.max(12, w - 12 - all)), y = cy + fs * 0.35 + (1 - easeOut(age / BN_IN)) * fs * 0.3;
    c.globalAlpha = a * 0.55; c.fillStyle = '#03060E'; // 밝은 배경에서도 읽히게 아래로 옅은 그림자 한 번
    font(c, fs, 700); spaced(c, fs * 0.08); c.fillText(o.title, x, y + 1.5);
    c.globalAlpha = a; c.fillStyle = '#FFFFFF'; c.fillText(o.title, x, y);
    if (o.info) {
      font(c, fi, 600); spaced(c, fi * 0.06);
      c.globalAlpha = a * 0.55; c.fillStyle = '#03060E'; c.fillText(o.info, x + tw + gap, y + 1.5);
      c.globalAlpha = a * 0.9; c.fillStyle = '#AAB5CB'; c.fillText(o.info, x + tw + gap, y);
    }
    spaced(c, 0);
    var uw = (tw - fs * 0.08) * easeOut((age - 40) / 320); // 글자 아래 가는 밑줄 하나
    if (uw > 1) { c.globalAlpha = a; c.fillStyle = o.col; c.fillRect(x + (tw - fs * 0.08 - uw) / 2, y + fs * 0.32, uw, 2); }
    c.restore();
  };

  // 특별 순간의 코트 위 표시는 접촉 지점의 옅은 고리 하나뿐. 스킬 연출·폭발·접촉 섬광이 이미 나오고 있으면 그리지 않아요.
  Renderer.prototype.momentRing = function (st, x, y, age, col, flat) {
    var k = st.sk;
    if (age < 0 || age >= 420) return;
    if ((st.impact && st.impact.age < IMPACT_MS) || (k && (k.imp || k.booms || k.fx || k.guard || k.sky || k.zt))) return;
    var c = this.ctx, q = age / 420, r = this.s * (0.3 + 0.6 * easeOut(q));
    c.save(); gRing(c, x, y, r, r * (flat || 1), col, 0.6 * (1 - q), 1.5); c.restore();
  };

  // 선수 옆 작은 이름표: 글자 + 색의 가는 밑줄 하나(약 1.1초)
  Renderer.prototype.momentTag = function (x, y, text, col, age) {
    var a = smooth(age / 160) * (1 - smooth((age - (BN_MS - 300)) / 300));
    if (age < 0 || a <= 0.01) return;
    var c = this.ctx, fs = Math.max(9, Math.min(11, this.s * 0.25));
    c.save(); c.globalAlpha = a;
    y += (1 - easeOut(age / 220)) * fs * 0.4;
    var r = tagText(c, x, y, text, { fs: fs, color: '#FFFFFF', weight: 700 });
    c.fillStyle = col; c.fillRect(x - r.w / 2, y + fs * 0.8, r.w * easeOut(age / 260), 1.5);
    c.restore();
  };

  // 득점 뒤 상황 배너: ACE · 긴 랠리 · 세트/매치 포인트 방어 · 듀스
  var CUE_STYLE = {
    ace: function (R, q) { return { title: 'ACE', info: R.th[q.team].label, col: R.kbCol(q.team) }; },
    rally: function (R, q) { return { title: (q.n || 0) + ' TOUCHES', info: R.th[q.team].label, col: '#FFD25A' }; },
    saved: function (R, q) { return { title: 'SAVED', info: R.th[q.team].label + ' · ' + (q.match ? 'MATCH POINT' : 'SET POINT'), col: R.kbCol(q.team) }; },
    deuce: function (R, q) { return { title: 'DEUCE', info: q.score[0] + ' : ' + q.score[1], col: '#FFD25A' }; }
  };
  Renderer.prototype.drawCue = function (q) {
    var mk = CUE_STYLE[q.kind]; if (!mk) return;
    var o = mk(this, q);
    if (q.deuce) o.info += ' · DEUCE';
    o.age = q.age; o.dur = CUE_MS; o.team = q.team; o.fade = q.fade; // 듀스는 팀이 없어 가운데
    this.banner(o);
  };

  // 체력이 바닥난 순간: 발밑의 옅은 고리 하나 + 선수 뒤쪽에 'DOWN' 이름표
  Renderer.prototype.drawDown = function (p, d, st) {
    var s = this.s, x = this.X(p.x);
    this.momentRing(st, x, this.ground + 1, d.age, '#FF6B81', 0.18);
    // 선수 뒤쪽 옆(배지·체력 막대와 안 겹치게)
    this.momentTag(x + (p.team === 0 ? -1 : 1) * s * 1.35, this.ground - s * 0.45, 'DOWN', '#FF6B81', d.age);
  };
  // 블록·페인트: 이름표 + 접촉 지점의 옅은 고리 하나
  Renderer.prototype.drawDump = function (p, d, st) {
    var s = this.s;
    if (FX_V3 && d.block === 'stuff') return; // 새 연출에선 큰 배너로 대신
    var label = d.block === 'stuff' ? 'KILL BLOCK' : d.block === 'soft' ? '블록' : d.block === 'out' ? '블록 아웃' : '페인트';
    var col = this.th[d.block === 'out' ? 1 - p.team : p.team].glow;
    var b = this.replay.ballAt(st.t - d.age + 1);
    if (b.vis && !d.block) this.momentRing(st, this.X(b.x), this.Y(b.y) - s * 0.2, d.age, col);
    this.momentTag(this.X(p.x), this.Y(3.4 + d.age / 2600), label, col, d.age);
  };

  // 작전 타임: 팀 이름과 함께 짧게. 기세·역전·전술은 위쪽 스코어보드 아래 한 줄(app.js)로 보여 줘요.
  Renderer.prototype.drawTimeout = function (to, age) {
    this.banner({ age: age, dur: TIMEOUT_MS, team: to.team, title: 'TIME OUT', info: this.th[to.team].label, col: this.kbCol(to.team) });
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
    var c = this.ctx, s = this.s, k = 1 - d / 650, now = st.t; // 재생 시각 기준(탐색·되감기에도 같은 그림)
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
    if (st.setFx || st.timeout) return;
    var c = this.ctx, s = this.s, sp = st.serveFx, sty = SERVE_STYLE[sp.type] || { label: '서브', col: '#E9EEF7' };
    var fade = clamp((SPEED_SHOW_MS - sp.age) / SPEED_FADE_MS, 0, 1) * this.replay.slotCut(st.t - sp.age, st.t);
    if (fade <= 0.01) return;
    if (this.speedCompact()) return this.mobileSpeed(sp.kmh, { core: '#FFFFFF', mid: sty.col, edge: sty.col }, clamp((sp.kmh - 35) / 85, 0, 1), sty.label, sp.age, fade);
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
    // (12/13) 더 길고 매끈한 꼬리: 촘촘한 궤적 점 + 가산 합성으로 끝으로 갈수록 부드럽게 사라지는 띠, 흰 심지, 강할수록 공기를 가르는 가는 결 두 줄과 흩날리는 불티
    var pts = [], steps = 12 + Math.round(power * 6);
    for (var i = 0; i <= steps; i++) {
      var pb = this.replay.ballAt(st.t - i * 7);
      if (!pb.vis || pb.kind !== 'spike') break;
      pts.push({ x: this.X(pb.x), y: this.Y(pb.y) - s * 0.2 });
    }
    if (pts.length < 2) return;
    c.save();
    c.lineCap = 'round'; c.globalCompositeOperation = 'lighter';
    var n = pts.length - 1, hw = s * (0.16 + 0.14 * power), NX = [], NY = [];
    for (var k = 0; k <= n; k++) { var p0 = pts[Math.max(0, k - 1)], p1 = pts[Math.min(n, k + 1)], tx = p1.x - p0.x, ty = p1.y - p0.y, tl = Math.hypot(tx, ty) || 1; NX.push(-ty / tl); NY.push(tx / tl); }
    for (var layer = 0; layer < 2; layer++) {
      var wm = layer ? 0.38 : 1, len = layer ? Math.max(1, Math.round(n * 0.75)) : n;
      c.fillStyle = layer ? col.core : col.mid;
      for (k = 0; k < len; k++) { // 조각마다 투명도를 낮춰 끝이 부드럽게 녹아요
        var u0 = k / len, u1 = (k + 1) / len, w0 = hw * wm * (1 - u0) * (1 - 0.25 * u0), w1 = hw * wm * (1 - u1) * (1 - 0.25 * u1);
        c.globalAlpha = (layer ? 0.75 : 0.5) * Math.pow(1 - u0, 1.3);
        c.beginPath(); c.moveTo(pts[k].x + NX[k] * w0, pts[k].y + NY[k] * w0); c.lineTo(pts[k + 1].x + NX[k + 1] * w1, pts[k + 1].y + NY[k + 1] * w1);
        c.lineTo(pts[k + 1].x - NX[k + 1] * w1, pts[k + 1].y - NY[k + 1] * w1); c.lineTo(pts[k].x - NX[k] * w0, pts[k].y - NY[k] * w0); c.closePath(); c.fill();
      }
    }
    if (power > 0.45 && n > 4) { // 공기를 가르는 가는 결(공 양옆으로 벌어지며 사라짐)
      for (var sd = -1; sd <= 1; sd += 2) {
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 1; c.beginPath();
        for (k = 1; k <= n; k++) { var off = hw * (1.1 + 1.4 * k / n) * sd, xx = pts[k].x + NX[k] * off, yy = pts[k].y + NY[k] * off; if (k === 1) c.moveTo(xx, yy); else c.lineTo(xx, yy); }
        c.globalAlpha = 0.35 * (power - 0.3); c.stroke();
      }
    }
    if (!quick && power > 0.35) { // 흩날리는 불티
      c.fillStyle = col.edge || col.mid;
      for (k = 0; k < 6; k++) { var j = Math.min(n, 2 + Math.floor(rnd(k + Math.floor(st.t / 60)) * n)), dr = (rnd(k * 3 + 1) - 0.5) * hw * 3; c.globalAlpha = 0.6 * (1 - j / (n + 1)); c.beginPath(); c.arc(pts[j].x + NX[j] * dr, pts[j].y + NY[j] * dr, Math.max(0.7, s * 0.035), 0, 6.283); c.fill(); }
    }
    c.globalCompositeOperation = 'source-over';
    // 속공: 궤적을 따라 번쩍이는 번개 두 줄(오픈 스파이크는 불꽃 꼬리만)
    if (quick) {
      var tail = pts[pts.length - 1], fl = Math.floor(st.t / 45);
      // 번개 줄 수·굵기·흔들림이 구속에 비례(느림 1줄 → 빠름 4줄)
      // (12/13) 깔끔하게: 꼬리에 바짝 붙은 가는 번개 1~2줄(작은 흔들림) + 흰 심지 한 줄
      var nb = power > 0.6 ? 2 : 1;
      for (var bq = 0; bq < nb; bq++) for (var bl = 0; bl < 2; bl++) { c.globalAlpha = bl ? 0.85 : 0.4; c.strokeStyle = bl ? '#FFFFFF' : (bq % 2 ? col.edge : col.mid); c.lineWidth = bl ? 0.9 : 1.6 + 1.4 * power; bolt(c, pts[0].x, pts[0].y, tail.x, tail.y, fl * 3 + bl + bq * 17, s * (0.06 + 0.1 * power), 6); }
    }
    // 공 주위 작은 빛무리
    var head = pts[0];
    glow(c, head.x, head.y, s * (0.34 + 0.16 * power), col.mid, 0.35);
    c.restore();
  };

  // 3) 착지 충격파(바닥에 꽂히면 납작한 충격 고리 + 흙먼지 + 파편) / 수비 접촉 스파크
  Renderer.prototype.drawImpact = function (im) {
    var c = this.ctx, s = this.s, f = im.age / IMPACT_MS, a = 1 - f, col = heat(im.power);
    var x = this.X(im.x), y = im.ground ? this.ground : this.Y(im.y) - s * 0.2;
    c.save();
    if (im.ground) {
      // 납작한 충격 고리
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

    }
    c.restore();
  };

  // v17 스파이크가 코트 바닥에 꽂힐 때의 폭발(약 0.5초): 번쩍임 + 바닥 원근 충격 고리 두 겹 + 사방으로 튀는 불꽃·파편 + 솟는 먼지. 구속에 비례. shadowBlur 없이 시간식으로만 계산.
  var BOOM_MS = 520;
  Renderer.prototype.drawKillBoom = function (im) {
    var c = this.ctx, s = this.s, t = im.age, f = t / BOOM_MS, a = 1 - f, pw = 0.45 + 0.55 * im.power, col = heat(im.power);
    var x = this.X(im.x), y = this.ground, seed = Math.round(im.x * 97 + 13), tt = t / 1000;
    c.save();
    // 바닥 충격 고리 한 겹(원근 타원) — 섬광은 drawContacts의 별 하나
    var ff = clamp(f * 1.7, 0, 1);
    if (ff < 1) {
      c.globalAlpha = (1 - ff) * 0.95; c.strokeStyle = ff < 0.25 ? '#FFFFFF' : col.mid; c.lineWidth = 3.5 * (1 - ff) + 1;
      c.beginPath(); c.ellipse(x, y + 1, s * (0.4 + (3 + 2.4 * pw) * easeOut(ff)), s * (0.08 + (0.45 + 0.3 * pw) * easeOut(ff)), 0, 0, 6.3); c.stroke();
    }
    // 불꽃: 사방으로 튀어 오르다 중력으로 떨어지는 짧은 선
    var ns = 8 + Math.round(8 * pw); c.lineCap = 'round';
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

  /* ===== (v25) 스킬 스파이크 지면 폭발 =====
   * 스킬이 실린 스파이크·서브가 코트 바닥에 꽂히는 순간(Replay.booms → skillFx().booms)에 스킬 색·모양으로 터져요.
   * 구성: 첫 80ms 밝은 코어 섬광 · 퍼지는 고리 · 파편/불꽃 부채 · 약 0.9초 사라지는 그을림·균열 자국. 구속이 빠를수록 커져요.
   * 전부 재생 시각과 시드(rnd)만으로 계산해요(Math.random·shadowBlur 없음). 헌터·스나이퍼는 착탄 직전 바닥에 조준 표식이 먼저 내려앉아요. */
  var BOOM_LEAD = 320, BOOM_LIFE = 1150;
  var BOOM_SHAKE = { cannon: 4, comet: 3.5 }; // 화면 흔들림(px, 150ms). 스카이 스파이크는 기존 착지 흔들림(2.8·460ms)을 그대로 써요.
  Renderer.prototype.boomOwns = function (st) {
    var im = st.impact, bs = st.sk && st.sk.booms; if (!im || !im.ground || !bs) return false;
    for (var i = 0; i < bs.length; i++) if (Math.abs(bs[i].age - im.age) < 4) return true;
    return false;
  };
  function bmRing(g, d0, dur, rMax, col, lw, a0) { // 바닥을 따라 퍼지는 납작한 고리
    var f = (g.age - d0) / dur; if (f <= 0 || f >= 1) return;
    var r = g.s * rMax * easeOut(f); g.c.lineWidth = lw * (1 - f) + 0.8;
    gRing(g.c, g.lx, g.ly + 1, r, r * 0.2, col, a0 * (1 - f) * (1 - f * 0.4), g.c.lineWidth);
  }
  function bmFlash(g, col, R, dur) { // 첫 순간 코어 섬광(바닥에 납작한 빛 + 위로 번지는 빛 + 흰 심지)
    var age = g.age; if (age >= dur) return;
    var k = age / dur, e = 0.55 + 0.45 * easeOut(age / (dur * 0.45)), c = g.c, s = g.s;
    c.save(); c.translate(g.lx, g.ly); c.scale(1, 0.4); glow(c, 0, 0, s * R * 1.5 * e, col, 0.85 * (1 - k)); c.restore();
    glow(c, g.lx, g.ly - s * 0.3, s * R * e, col, 0.9 * (1 - k)); glow(c, g.lx, g.ly - s * 0.3, s * R * 0.42 * e, '#FFFFFF', 1 - k * 0.6);
  }
  function bmScorch(g, R, a0) { // 바닥 그을림 자국(source-over). 약 900ms에 걸쳐 옅어져요
    var f = g.age / 900; if (f >= 1) return;
    var c = g.c; c.globalAlpha = a0 * (1 - f) * (1 - f); c.fillStyle = '#07050B'; c.beginPath(); c.ellipse(g.lx, g.ly + 1, g.s * R * (0.7 + 0.3 * easeOut(g.age / 160)), g.s * R * 0.2, 0, 0, 6.283); c.fill();
  }
  function bmCracks(g, n, len, col, lw, spread) { // 바닥 균열(어두운 밑선 + 달아오른 선). 처음엔 빛나고 식어 가요
    var f = g.age / 900; if (f >= 1) return;
    var c = g.c, ck = easeOut(g.age / 220), i, an, x1, y1, sd = g.sd;
    c.lineCap = 'round'; c.lineJoin = 'round';
    for (i = 0; i < n; i++) {
      an = (i / n) * 6.283 + rnd(sd + i) * 0.4; x1 = g.lx + Math.cos(an) * g.s * len * (0.55 + 0.45 * rnd(sd + i + 9)) * ck; y1 = g.ly + 1 + Math.sin(an) * g.s * len * 0.2 * (0.55 + 0.45 * rnd(sd + i + 9)) * ck;
      c.strokeStyle = '#07050B'; c.lineWidth = lw + 1.4; c.globalAlpha = 0.55 * (1 - f); bolt(c, g.lx, g.ly + 1, x1, y1, sd + i * 3, g.s * spread, 5);
      c.strokeStyle = col; c.lineWidth = lw; c.globalAlpha = (1 - f) * (1 - f * 0.5) * (age01(g.age, 120)); bolt(c, g.lx, g.ly + 1, x1, y1, sd + i * 3, g.s * spread, 5);
    }
  }
  function age01(a, d) { return a < d ? 0.55 + 0.45 * (1 - a / d) : 0.55; }
  function bmSparks(g, n, v0, vr, life, grav, col1, col2, up, tail) { // 사방으로 튀는 불꽃 줄기(중력). 코트 바닥에 닿으면 멈춰 희미해져요
    var age = g.age; if (age >= life) return;
    var c = g.c, s = g.s, tt = age / 1000, f = age / life, i, an, sp, vx, vy, px, py, rest, G = s * grav, sd = g.sd;
    c.lineCap = 'round';
    for (i = 0; i < n; i++) {
      an = Math.PI * (0.04 + up * rnd(sd + i * 1.7)); sp = s * (v0 + vr * rnd(sd + i + 40)) * g.big;
      vx = Math.cos(an) * sp * (i % 2 ? 1 : -1); vy = -Math.sin(an) * sp;
      px = g.lx + vx * tt; py = g.ly + vy * tt + 0.5 * G * tt * tt; rest = py > g.ly; if (rest) py = g.ly;
      var al = (1 - f) * (rest ? 0.35 : 1); if (al <= 0.02) continue;
      var vyy = rest ? 0 : vy + G * tt;
      c.strokeStyle = i % 3 ? col1 : col2; c.globalAlpha = al; c.lineWidth = Math.max(1, s * 0.06 * (1 - f * 0.6));
      c.beginPath(); c.moveTo(px, py); c.lineTo(px - vx * tail, py - vyy * tail); c.stroke();
    }
  }
  function bmDustPuffs(g, n, col, a0, reach, rise, life, sq) { // 먼지(source-over). sq면 네모 조각
    var age = g.age; if (age >= life) return;
    var c = g.c, s = g.s, f = age / life, e = easeOut(f), i, side, dd;
    c.fillStyle = col;
    for (i = 0; i < n; i++) {
      side = i % 2 ? 1 : -1; dd = 0.35 + 0.65 * rnd(g.sd + i + 9);
      var px = g.lx + side * s * (0.3 + reach * e * dd) * g.big, py = g.ly - s * (0.08 + rise * Math.sin(Math.PI * Math.min(1, f * 1.4)) * rnd(g.sd + i + 3)) * g.big, r = s * (0.14 + 0.38 * f) * (0.6 + rnd(g.sd + i + 5)) * g.big;
      c.globalAlpha = a0 * (1 - f) * (1 - f);
      if (sq) c.fillRect(px - r, py - r, r * 2, r * 2); else { c.beginPath(); c.arc(px, py, r, 0, 6.283); c.fill(); }
    }
  }
  function bmEmbers(g, n, life, cols, grav, size) { // 천천히 내리는 불씨(가산)
    var age = g.age; if (age >= life) return;
    var s = g.s, tt = age / 1000, f = age / life, i, vx, vy, px, py;
    for (i = 0; i < n; i++) {
      vx = (rnd(g.sd + i + 60) - 0.5) * s * 7 * g.big; vy = -s * (2.5 + 5 * rnd(g.sd + i + 80)) * g.big;
      px = g.lx + vx * tt + Math.sin(age / 170 + i) * s * 0.12; py = g.ly + vy * tt + 0.5 * s * grav * tt * tt; if (py > g.ly) continue;
      glow(g.c, px, py, s * size * (1 - f * 0.5), cols[i % cols.length], (1 - f) * (0.55 + 0.45 * Math.sin(age / 55 + i * 2)));
    }
  }

  function bmSky(g) { // 번개 기둥 낙뢰 + 방사 균열 + 흰 섬광 고리
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i;
    if (age < 360) {
      var k = age / 360, fa = (1 - k) * (((age / 30) | 0) % 2 ? 0.7 : 1), bs = sd + ((age / 45) | 0), ox = lx + (rnd(sd) - 0.5) * s * 0.5;
      lightPillar(c, lx, ly, s * (1.5 + 1.2 * (1 - k)) * g.big, s * 12, '#B07CFF', fa * 0.55);
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = '#8E6BFF'; c.lineWidth = s * 0.5 * (1 - k) + 2; c.globalAlpha = fa * 0.4; bolt(c, ox, ly - s * 13, lx, ly, bs, s * 0.55, 10);
      c.strokeStyle = '#FFD25A'; c.lineWidth = s * 0.2 * (1 - k) + 1.5; c.globalAlpha = fa * 0.85; bolt(c, ox, ly - s * 13, lx, ly, bs, s * 0.55, 10);
      c.strokeStyle = '#FFFFFF'; c.lineWidth = s * 0.07 + 1; c.globalAlpha = fa; bolt(c, ox, ly - s * 13, lx, ly, bs, s * 0.55, 10);
      c.strokeStyle = '#FFE28A'; c.lineWidth = 1.5; c.globalAlpha = fa * 0.8;
      bolt(c, lx + (rnd(sd + 5) - 0.5) * s * 0.3, ly - s * 6.5, lx - s * 2.6 * g.big, ly - s * 2.2, bs + 21, s * 0.3, 6); bolt(c, lx, ly - s * 4.6, lx + s * 2.8 * g.big, ly - s * 1.4, bs + 33, s * 0.3, 6);
    }
    bmFlash(g, '#FFD25A', 3.6 * g.big, 90);
    bmRing(g, 0, 300, 6.4 * g.big, '#FFFFFF', 5, 0.95); bmRing(g, 40, 640, 7.6 * g.big, '#FFD25A', 3.4, 0.85); bmRing(g, 110, 820, 9 * g.big, '#8E6BFF', 2.4, 0.65);
    if (age < 520) { // 바닥을 달리는 스파크 아크
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.2; c.lineCap = 'round';
      for (i = 0; i < 6; i++) { var sdn = i % 2 ? 1 : -1, ek = easeOut(age / 160); c.globalAlpha = (1 - age / 520) * (0.5 + 0.5 * ((((age / 40) | 0) + i) % 2)); bolt(c, lx, ly, lx + sdn * s * (1.4 + 3.6 * rnd(sd + i + 3)) * g.big * ek, ly - s * (0.15 + 0.6 * rnd(sd + i + 7)), sd + i * 5 + ((age / 50) | 0), s * 0.2, 5); }
    }
    bmSparks(g, 26, 6, 11, 820, 22, '#FFD25A', '#FFFFFF', 0.9, 0.024);
    bmCracks(g, 12, 6.2 * g.big / 1.5, '#FFD25A', 1.8, 0.1);
  }
  function bmComet(g) { // 불붙은 크레이터 + 타오르는 파편 호 + 불씨 비 + 열기 고리
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i, f = age / 900;
    bmFlash(g, '#FF8A3D', 3.4 * g.big, 90);
    if (f < 1) { // 달아오른 크레이터: 속이 식어 가는 테두리
      c.save(); c.translate(lx, ly); c.scale(1, 0.22); glow(c, 0, 0, s * 2.2 * g.big, '#FF6A3D', 0.6 * (1 - f)); c.restore();
      var rr = s * 1.7 * g.big * (0.8 + 0.2 * easeOut(age / 160));
      c.lineWidth = 3.2 * (1 - f) + 1; gRing(c, lx, ly + 1, rr, rr * 0.2, '#FF8A3D', 0.95 * (1 - f), c.lineWidth); gRing(c, lx, ly + 1, rr * 0.82, rr * 0.16, '#FFE08A', 0.7 * (1 - f * 1.6), 1.4);
    }
    bmRing(g, 0, 700, 6.6 * g.big, '#FF8A3D', 6, 0.9); bmRing(g, 70, 920, 8 * g.big, '#FF3D5A', 3, 0.7); bmRing(g, 20, 420, 4.2 * g.big, '#FFF0D6', 3, 0.9);
    // 불꽃 기둥(잠깐 솟는 불길)
    if (age < 640) { var pk = age / 640; for (i = 0; i < 6; i++) glow(c, lx + (rnd(sd + i) - 0.5) * s * 1.4 * g.big, ly - s * (0.4 + 3.2 * easeOut(pk) * (0.4 + 0.6 * rnd(sd + i + 4))) * g.big, s * (0.7 - 0.5 * pk) * g.big, i % 2 ? '#FF8A3D' : '#FFB347', 0.5 * (1 - pk)); }
    // 타오르는 파편 호(꼬리가 불타는 덩어리)
    if (age < 1000) {
      var tt = age / 1000, G = s * 20, fp = age / 1000;
      for (i = 0; i < 10; i++) {
        var an = Math.PI * (0.12 + 0.76 * rnd(sd + i + 11)), sp = s * (5 + 6 * rnd(sd + i + 17)) * g.big, sg = i % 2 ? 1 : -1;
        var vx = Math.cos(an) * sp * sg, vy = -Math.sin(an) * sp, px = lx + vx * tt, py = ly + vy * tt + 0.5 * G * tt * tt;
        if (py > ly) continue; var vy2 = vy + G * tt;
        taper(c, px, py, px - vx * 0.07, py - vy2 * 0.07, s * 0.2, s * 0.03, '#FF8A3D', 0.8 * (1 - fp)); glow(c, px, py, s * 0.2, '#FFE08A', 0.9 * (1 - fp));
      }
    }
    bmEmbers(g, 26, 1150, ['#FFB347', '#FF6A3D', '#FFE08A'], 7, 0.09);
    bmSparks(g, 14, 5, 8, 700, 18, '#FF8A3D', '#FFF0D6', 0.9, 0.02);
  }
  function bmCannon(g) { // 포탄 직격: 화구 + 솟는 연기 + 황동 파편줄기 + 이중 충격파
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i;
    bmFlash(g, '#FFF1D0', 4.4 * g.big, 90);
    if (age < 460) { // 화구
      var k = age / 460, r = s * (1 + 2.6 * easeOut(age / 220)) * g.big * (1 - 0.35 * k), cy = ly - r * 0.4;
      glow(c, lx, cy, r * 1.7, '#FF5A1F', 0.75 * (1 - k)); glow(c, lx, cy, r, '#FFC93D', 0.9 * (1 - k)); glow(c, lx, cy, r * 0.55, '#FFF1D0', 1 - k);
    }
    bmRing(g, 0, 520, 7.4 * g.big, '#FFF1D0', 5, 0.95); bmRing(g, 130, 800, 9.6 * g.big, '#FF8A3D', 3.4, 0.8);
    if (age < 480) { // 충격 돔(반원)
      var dk = age / 480, dr = s * 7 * g.big * easeOut(dk); c.lineWidth = 2.4 * (1 - dk) + 0.8; c.globalAlpha = 0.5 * (1 - dk); c.strokeStyle = '#FFC93D'; c.beginPath(); c.ellipse(lx, ly, dr, dr * 0.5, 0, Math.PI, 6.283); c.stroke();
    }
    // 황동 파편 줄기
    if (age < 760) {
      var tt = age / 1000, fp = age / 760, G = s * 15;
      for (i = 0; i < 16; i++) {
        var an = Math.PI * (0.05 + 0.6 * rnd(sd + i + 3)), sp = s * (11 + 9 * rnd(sd + i + 13)) * g.big, sg = i % 2 ? 1 : -1;
        var vx = Math.cos(an) * sp * sg, vy = -Math.sin(an) * sp, px = lx + vx * tt, py = ly + vy * tt + 0.5 * G * tt * tt;
        if (py > ly) continue; var vy2 = vy + G * tt;
        taper(c, px, py, px - vx * 0.045, py - vy2 * 0.045, s * 0.1, s * 0.02, '#E8B44A', 0.9 * (1 - fp)); glow(c, px, py, s * 0.1, '#FFF1D0', 0.9 * (1 - fp));
      }
    }
    bmSparks(g, 12, 4, 7, 700, 16, '#FFC93D', '#FFFFFF', 0.9, 0.022);
    bmCracks(g, 10, 4.4 * g.big / 1.4, '#FFB02E', 1.6, 0.1);
  }
  function bmCannonSmoke(g) { // (source-over) 솟는 연기
    var c = g.c, s = g.s, age = g.age, i, f, e, x, y, r;
    if (age >= 1100) return;
    for (i = 0; i < 9; i++) {
      var ta = age - i * 38; if (ta <= 0) continue; f = ta / (1100 - i * 38); if (f >= 1) continue; e = easeOut(f);
      x = g.lx + (rnd(g.sd + i) - 0.5) * s * 1.6 * g.big + Math.sin(age / 240 + i * 1.7) * s * 0.25 * e; y = g.ly - s * (1.4 + 4.6 * e * (0.55 + 0.45 * rnd(g.sd + i + 4))) * g.big; r = s * (0.55 + 1.0 * e) * g.big * (0.7 + 0.5 * rnd(g.sd + i + 8));
      c.globalAlpha = 0.26 * (1 - f) * (1 - f * 0.5) * Math.min(1, ta / 160); c.fillStyle = f < 0.2 ? '#6A4A38' : '#4A5064'; c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fill();
    }
  }
  function bmReticleFloor(g, R, rot, col, pale, a, lw) { // 바닥에 내려앉은 조준 표식(원근 납작)
    var c = g.c, lx = g.lx, ly = g.ly + 1, ry = R * 0.26, i, an;
    c.lineWidth = lw; c.strokeStyle = col; c.globalAlpha = a; c.beginPath();
    for (i = 0; i < 4; i++) { an = rot + i * 1.5708 + 0.2; c.moveTo(lx + Math.cos(an) * R, ly + Math.sin(an) * ry); c.ellipse(lx, ly, R, ry, 0, an, an + 1.5708 - 0.4); }
    c.stroke();
    c.strokeStyle = pale; c.globalAlpha = a * 0.9; c.lineWidth = Math.max(1, lw * 0.7); c.beginPath();
    c.moveTo(lx - R * 1.35, ly); c.lineTo(lx - R * 0.3, ly); c.moveTo(lx + R * 0.3, ly); c.lineTo(lx + R * 1.35, ly);
    c.moveTo(lx, ly - ry * 1.35); c.lineTo(lx, ly - ry * 0.3); c.moveTo(lx, ly + ry * 0.3); c.lineTo(lx, ly + ry * 1.35);
    c.stroke();
  }
  function bmHunt(g) { // 붉은 조준 표식이 바닥에 내려앉아 '탁' 고정 → 발톱 3줄 + 붉은 충격 고리
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i, ex = g.b.ex, RED = '#FF4D5E', PALE = '#FFE3E6', AMB = '#FFB02E';
    if (age < 0) { var k = (age + BOOM_LEAD) / BOOM_LEAD, R = s * (2.8 - 1.7 * easeOut(k)) * g.big; bmReticleFloor(g, R, (1 - k) * 2.2, RED, PALE, 0.5 + 0.5 * k, 2 + 1.5 * k); glow(c, lx, ly, s * 1.6 * k, RED, 0.2 * k); return; }
    bmFlash(g, '#FF4D5E', 3 * g.big, 90);
    var f = age / 900; // 고정된 표식이 서서히 꺼져요
    if (f < 1) { bmReticleFloor(g, s * 1.1 * g.big * (1 + 0.15 * (1 - easeOut(age / 120))), 0, RED, PALE, (1 - f) * 1, 3); glow(c, lx, ly, s * 1.5 * g.big, RED, 0.4 * (1 - f)); }
    // 발톱 사선
    var n = ex ? 5 : 3, sk = easeOut(age / 120), sf = 1 - clamp((age - 80) / 520, 0, 1);
    if (sf > 0) for (i = 0; i < n; i++) {
      var o = (i - (n - 1) / 2) * s * 0.34 * g.big, x0 = lx - s * 1.25 * g.big + o, y0 = ly - s * 1.35 * g.big, x1 = lx + s * 1.2 * g.big + o, y1 = ly + s * 0.3;
      taper(c, x0 + (x1 - x0) * sk, y0 + (y1 - y0) * sk, x0, y0, i % 2 ? s * 0.1 : s * 0.2, 1, i % 2 ? AMB : RED, 0.8 * sf); taper(c, x0 + (x1 - x0) * sk, y0 + (y1 - y0) * sk, x0 + (x1 - x0) * 0.2, y0 + (y1 - y0) * 0.2, s * 0.06, 1, PALE, 0.9 * sf);
    }
    bmRing(g, 0, 520, 5.2 * g.big, RED, 5, 0.95); bmRing(g, 50, 620, 3.4 * g.big, PALE, 2.4, 0.9); if (ex) bmRing(g, 100, 800, 7 * g.big, AMB, 3, 0.8);
    bmSparks(g, ex ? 20 : 14, 5, 8, 620, 17, RED, PALE, 0.9, 0.022);
  }
  function bmHuntScar(g) { // (source-over) 바닥 발톱 자국
    var f = g.age / 900; if (f >= 1 || g.age < 0) return; var c = g.c, s = g.s, i, n = g.b.ex ? 5 : 3;
    c.strokeStyle = '#4A0B14'; c.lineCap = 'round'; c.lineWidth = 2.6; c.globalAlpha = 0.65 * (1 - f); c.beginPath();
    for (i = 0; i < n; i++) { var o = (i - (n - 1) / 2) * s * 0.4 * g.big; c.moveTo(g.lx - s * 1.5 * g.big + o, g.ly - s * 0.1); c.lineTo(g.lx + s * 1.4 * g.big + o, g.ly + s * 0.28); }
    c.stroke();
  }
  function bmSniper(g) { // 정밀한 흰-분홍 바늘 버스트 + 스코프 고리
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i, PINK = '#FF4D7A', PALE = '#FFE3EC';
    if (age < 0) { var k = (age + BOOM_LEAD) / BOOM_LEAD; bmReticleFloor(g, s * (2.0 - 1.3 * easeOut(k)) * g.big, 0, PINK, PALE, 0.3 + 0.55 * k, 1.2); c.globalAlpha = 0.35 * k; c.strokeStyle = PINK; c.lineWidth = 1; c.beginPath(); c.moveTo(lx - s * 5, ly + 1); c.lineTo(lx + s * 5, ly + 1); c.stroke(); return; }
    bmFlash(g, '#FFB0C8', 2.2 * g.big, 80);
    var f = age / 700;
    if (f < 1) { bmReticleFloor(g, s * (0.9 + 0.25 * f) * g.big, 0, PINK, PALE, (1 - f) * 0.95, 1.3); c.globalAlpha = (1 - f) * 0.55; c.strokeStyle = PALE; c.lineWidth = 1; c.beginPath(); c.moveTo(lx - s * 4.5 * g.big * easeOut(age / 200), ly + 1); c.lineTo(lx + s * 4.5 * g.big * easeOut(age / 200), ly + 1); c.stroke(); }
    if (age < 440) { // 바늘 버스트: 가늘고 긴 선
      var ne = easeOut(age / 150), nf = 1 - age / 440;
      for (i = 0; i < 18; i++) {
        var an = i * 0.349 + rnd(sd + i) * 0.12, L = s * (2.4 + 3.2 * rnd(sd + i + 7)) * g.big * ne, up = Math.sin(an);
        taper(c, lx, ly - s * 0.1, lx + Math.cos(an) * L, ly - s * 0.1 + (up < 0 ? up * L * 0.9 : up * L * 0.12), s * 0.06, 0.6, i % 3 ? PINK : '#FFFFFF', 0.95 * nf);
      }
      glow(c, lx, ly - s * 0.4, s * 0.7, '#FFFFFF', 0.8 * nf);
      taper(c, lx, ly, lx, ly - s * 6 * g.big * ne, s * 0.09, 0.8, '#FFFFFF', 0.85 * nf);
    }
    bmRing(g, 0, 380, 3.6 * g.big, '#FFFFFF', 2.6, 0.95); bmRing(g, 50, 600, 4.8 * g.big, PINK, 1.8, 0.8);
    bmSparks(g, 10, 4, 6, 520, 15, PINK, '#FFFFFF', 0.9, 0.02);
    bmCracks(g, 8, 2.2 * g.big, PINK, 1.1, 0.05);
  }
  function bmJserve(g) { // 금빛 충격 고리 + 먼지 + 코트 라인 균열
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i, f = age / 950;
    bmFlash(g, '#FFE14D', 3.2 * g.big, 90);
    bmRing(g, 0, 520, 6 * g.big, '#FFE14D', 5, 0.95); bmRing(g, 70, 700, 7.6 * g.big, '#FFFBD9', 2.8, 0.85); bmRing(g, 140, 860, 9.2 * g.big, '#FFD84D', 2.2, 0.7);
    if (f < 1) { // 코트 바닥을 가르는 긴 균열
      var L = s * 7 * g.big * easeOut(age / 240), al = (1 - f) * (1 - f * 0.4);
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = '#FF8A3D'; c.lineWidth = 4; c.globalAlpha = al * 0.25; bolt(c, lx - L, ly + 2, lx + L, ly + 2, sd, s * 0.07, 16);
      c.strokeStyle = '#FFE14D'; c.lineWidth = 2; c.globalAlpha = al * 0.9; bolt(c, lx - L, ly + 2, lx + L, ly + 2, sd, s * 0.07, 16);
      c.strokeStyle = '#FFFFFF'; c.lineWidth = 0.9; c.globalAlpha = al; bolt(c, lx - L * 0.8, ly + 2, lx + L * 0.8, ly + 2, sd, s * 0.07, 14);
      bolt(c, lx, ly + 2, lx + s * 1.1, ly + s * 0.28 * easeOut(age / 200), sd + 5, s * 0.05, 4); bolt(c, lx, ly + 2, lx - s * 1.3, ly + s * 0.3 * easeOut(age / 200), sd + 8, s * 0.05, 4);
    }
    bmSparks(g, 22, 5, 9, 760, 18, '#FFE14D', '#FFFFFF', 0.8, 0.022);
    // 솟는 쉐브론
    if (age < 520) { var ck = age / 520; for (i = 0; i < 3; i++) { var cy2 = ly - s * (0.4 + 2.4 * easeOut(ck) + i * 0.6) * g.big; c.strokeStyle = '#FFFBD9'; c.globalAlpha = (1 - ck) * (0.8 - i * 0.2); c.lineWidth = 2.2; c.beginPath(); c.moveTo(lx - s * 0.6, cy2 + s * 0.35); c.lineTo(lx, cy2); c.lineTo(lx + s * 0.6, cy2 + s * 0.35); c.stroke(); } }
  }
  function bmBlaster(g) { // 주황/노랑 네모 파편 폭발
    var c = g.c, s = g.s, age = g.age, lx = g.lx, ly = g.ly, sd = g.sd, i;
    bmFlash(g, '#FF8A1F', 3.4 * g.big, 90);
    bmRing(g, 0, 460, 5.6 * g.big, '#FF8A1F', 6, 0.95); bmRing(g, 60, 600, 7 * g.big, '#FFD21F', 3.4, 0.85); bmRing(g, 0, 260, 3.4 * g.big, '#FFFFFF', 3, 0.9);
    // 네모 파편(회전하며 튀어 오르다 떨어져 바닥에 앉아요) — 불투명 조각이라 source-over로 따로 그려요
    if (age < 1000) {
      var tt = age / 1000, G = s * 19, f = age / 1000, COLS = ['#FF8A1F', '#FFD21F', '#B5530E', '#FFB02E'];
      c.save(); c.globalCompositeOperation = 'source-over';
      for (i = 0; i < 28; i++) {
        var an = Math.PI * (0.08 + 0.84 * rnd(sd + i * 1.3)), sp = s * (5.5 + 8 * rnd(sd + i + 31)) * g.big, sg = i % 2 ? 1 : -1, sz = s * (0.22 + 0.3 * rnd(sd + i + 5));
        var vx = Math.cos(an) * sp * sg, vy = -Math.sin(an) * sp, px = g.lx + vx * tt, py = ly + vy * tt + 0.5 * G * tt * tt, rest = py > ly - sz * 0.5; if (rest) py = ly - sz * 0.5;
        var al = (1 - f) * (rest ? 0.6 : 1); if (al <= 0.02) continue;
        c.globalAlpha = al; c.fillStyle = COLS[i % 4]; c.save(); c.translate(px, py); c.rotate(rest ? rnd(sd + i + 2) : rnd(sd + i + 2) * 6 + tt * (rnd(sd + i + 6) - 0.5) * 16); c.fillRect(-sz / 2, -sz / 2, sz, sz); c.globalAlpha = al * 0.7; c.fillStyle = '#FFF2C4'; c.fillRect(-sz / 2, -sz / 2, sz * 0.4, sz * 0.4); c.restore();
      }
      c.restore();
    }
    bmDustPuffs(g, 10, '#A89270', 0.3, 3.4, 0.9, 700, true);
    // 네모 균열(직각 계단 선)
    var cf = age / 900; if (cf < 1) {
      c.strokeStyle = '#FF8A1F'; c.lineWidth = 1.8; c.globalAlpha = (1 - cf) * 0.9; c.lineCap = 'butt'; c.lineJoin = 'miter'; var ck = easeOut(age / 200);
      for (i = 0; i < 6; i++) { var sdn = i % 2 ? 1 : -1, x = lx, y = ly + 1; c.beginPath(); c.moveTo(x, y); for (var j = 0; j < 4; j++) { x += sdn * s * (0.35 + 0.55 * rnd(sd + i * 4 + j)) * g.big * ck; c.lineTo(x, y); y += (rnd(sd + i * 7 + j) - 0.3) * s * 0.18 * ck; c.lineTo(x, y); } c.stroke(); }
    }
  }
  var BM_FN = { sky: bmSky, comet: bmComet, cannon: bmCannon, hunt: bmHunt, sniper: bmSniper, jserve: bmJserve, blaster: bmBlaster, silver: extFx('bmSilver', bmComet) };
  var BM_SIZE = { sky: 1.0, comet: 1.2, cannon: 1.05, hunt: 0.95, sniper: 0.95, jserve: 1.0, blaster: 1.3, silver: 1.25 };
  Renderer.prototype.drawBoom = function (st, bm) {
    var b = bm.b, fn = BM_FN[b.key]; if (!fn || bm.age >= BOOM_LIFE || bm.age < -BOOM_LEAD) return;
    if (bm.age < 0 && b.key !== 'hunt' && b.key !== 'sniper') return;
    var g = this._bg || (this._bg = {}), c = this.ctx, ex = b.ex ? 1.22 : 1;
    g.c = c; g.s = this.s; g.age = bm.age; g.b = b; g.sd = b.seed; g.lx = this.X(b.x); g.ly = this.ground; g.big = (0.9 + 0.55 * b.power) * BM_SIZE[b.key] * ex;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    c.globalCompositeOperation = 'source-over';
    if (g.age >= 0) { // 그을림·바닥 자국(먼저, 어둡게)
      if (b.key === 'hunt') bmHuntScar(g); else if (b.key !== 'jserve') bmScorch(g, (b.key === 'cannon' ? 2.4 : b.key === 'sniper' ? 0.8 : 1.7) * g.big, b.key === 'sniper' ? 0.45 : 0.6);
    }
    c.globalCompositeOperation = 'lighter';
    fn(g);
    c.globalCompositeOperation = 'source-over';
    if (b.key === 'cannon' && g.age >= 0) bmCannonSmoke(g);
    if (b.key === 'jserve' && g.age >= 0) bmDustPuffs(g, 12, '#C9B98A', 0.4, 6.5, 0.9, 850, false);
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

  // SUPER DIG·SAVE 배너
  Renderer.prototype.drawDigText = function (dg, fd) {
    this.banner({ fade: fd,
      age: dg.age, dur: DIG_MS, team: dg.team, title: dg.save ? 'SAVE' : 'SUPER DIG',
      info: dg.save ? 'PIERCE ' + (dg.stage || 3) : dg.kmh + ' km/h',
      col: dg.save ? SHIELD_COL[dg.stage >= 4 ? 4 : 3].main : this.kbCol(dg.team)
    });
  };
  // SMASH 배너(착지 직후). 이어지는 상황 배너(착지 + MEGA_IMPACT_MS - 150) 전에 사라져요
  Renderer.prototype.drawMegaText = function (im, fd) {
    this.banner({ fade: fd, age: im.age - 40, dur: MEGA_IMPACT_MS - 190, team: im.dir > 0 ? 0 : 1, title: 'SMASH', info: im.kmh ? Math.round(im.kmh) + ' km/h' : '', col: '#FFA24D' });
  };
  /* ===== 타격감(접촉 공통): 화면 킥 · 공 찌그러짐 · 짧은 섬광 — 모두 st.hits(접촉 뒤 경과 ms)만으로 그려요 ===== */
  // 방향 킥: 힘이 향하는 쪽으로 최대 6px 밀렸다가 140ms 안에 급격히 돌아와요(살짝 되튐). 여러 개면 가장 큰 것 하나.
  var KICK_MS = 140, FLASH_MS = 90, FLASH_SP_MS = 150; // (12/13) 스파이크·스파이크 서브 섬광은 조금 더 길게
  function hitKick(hits) {
    var best = null;
    for (var i = 0; i < hits.length; i++) {
      var h = hits[i], c = h.c, m = 0, p = c.power;
      if (h.age >= KICK_MS) continue;
      if (c.kind === 'spike') m = p >= 0.4 ? 2 + 4 * p : 0;
      else if (c.kind === 'serve') m = c.type === 'spike' && p >= 0.35 ? 1.5 + 3.5 * p : 0;
      else if (c.kind === 'block') m = c.stuff ? 6 : 2.5 + 2 * p;
      else if (c.kind === 'floor') m = c.spike ? 2.5 + 3.5 * p : p > 0.5 ? 1 + 2 * p : 0;
      if (!m) continue;
      var u = h.age / KICK_MS, amp = Math.min(6, m) * (1 - u) * (1 - u), v = amp * Math.cos(u * Math.PI * 1.5);
      if (!best || amp > best.amp) best = { amp: amp, x: c.dx * v, y: c.dy * v };
    }
    return best;
  }
  // 공 모양(부피 유지: 진행축 k배, 수직 1/k배). 접촉 직후 2프레임 납작 → 튀어 나가며 늘어남. 빠른 비행 중에도 살짝 늘어나요.
  Renderer.prototype.ballShape = function (st) {
    var b = st.ball, h = st.hits[0], fa = 0, fk = 1;
    if (b.kind !== 'toss') {
      var fwd = h && h.age < 12 ? 12 : -12, q = this.replay.ballAt(st.t + fwd);
      if (q.vis) {
        var dx = (q.x - b.x) * (fwd > 0 ? 1 : -1), dy = (b.y - q.y) * (fwd > 0 ? 1 : -1), v = Math.hypot(dx, dy) / 0.012;
        if (v > 1) { fa = Math.atan2(dy, dx); fk = 1 + 0.32 * clamp((v - 12) / 26, 0, 1); }
      }
    }
    if (!h || h.age >= 110) return { a: fa, k: fk, floor: false };
    var c = h.c, age = h.age, floor = c.kind === 'floor', soft = c.kind === 'set' || c.kind === 'free' || c.kind === 'dump';
    var amp = soft ? 0.1 : 0.14 + 0.18 * c.power, ha = floor ? Math.PI / 2 : Math.atan2(c.dy, c.dx), peak = fk * (1 + amp * 0.3), k;
    if (age < 34) k = 1 - amp;
    else if (age < 70) k = lerp(1 - amp, peak, smooth((age - 34) / 36));
    else k = lerp(peak, fk, smooth((age - 70) / 40));
    return { a: k < 1 ? ha : fa, k: k, floor: floor && k < 1 };
  };
  // 접촉 섬광: 진행축으로 긴 네 갈래 별 + 고리 하나, 90ms 안에 끝. 토스·페인트는 섬광 없음. 스킬 연출이 있는 순간엔 양보해요.
  Renderer.prototype.drawContacts = function (st) {
    var c = this.ctx, s = this.s, k = st.sk;
    if (k && k.imp) return;
    if (this.replay.cineQuiet && this.replay.cineQuiet(st.t)) return;
    for (var i = 0; i < st.hits.length; i++) {
      var h = st.hits[i], q = h.c, p = q.power, floor = q.kind === 'floor', size;
      var hard = q.kind === 'spike' || (q.kind === 'serve' && q.type === 'spike'), FM = hard ? FLASH_SP_MS : FLASH_MS;
      if (h.age >= FM) continue;
      if (q.kind === 'spike') size = 0.55 + 0.45 * p;
      else if (q.kind === 'serve') size = q.type === 'spike' ? 0.45 + 0.45 * p : 0.25 + 0.25 * p;
      else if (q.kind === 'block') size = q.stuff ? 1.1 : 0.6 + 0.3 * p;
      else if (q.kind === 'receive') size = 0.25 + 0.55 * p;
      else if (floor) size = q.spike ? 0.6 + 0.5 * p : 0.2 + 0.3 * p;
      else continue;
      if (floor && k && k.booms && k.booms.some(function (bm) { return Math.abs(bm.age - h.age) < 4; })) continue;
      // (12/13) 별 모양 대신 깔끔한 빛: 둥근 빛무리 + 진행축 렌즈 플레어(가는 빛줄기) + 짧은 수직 빛 + 가는 빛살 몇 줄 + 흰 심지
      var u = h.age / FM, a = 1 - u * u, x = this.X(q.x), y = floor ? this.ground - s * 0.05 : this.Y(q.y) - s * 0.2;
      var ang = floor ? 0 : Math.atan2(q.dy, q.dx), col = heat(p).mid, grow = easeOut(Math.min(1, h.age / 40));
      var L = s * (0.7 + 1.5 * size) * (0.6 + 0.4 * grow), W = Math.max(1, s * 0.06 * size * (1 - u) + 0.8);
      c.save(); c.globalCompositeOperation = 'lighter';
      glow(c, x, y, s * (0.5 + 0.9 * size) * (0.8 + 0.4 * grow), col, 0.75 * a);
      glow(c, x, y, s * (0.25 + 0.35 * size), '#FFFFFF', 0.9 * a);
      c.translate(x, y); c.rotate(ang);
      taper(c, 0, 0, L * 1.25, 0, W * 2.2, 0.3, col, 0.7 * a); taper(c, 0, 0, -L * 0.85, 0, W * 2.2, 0.3, col, 0.7 * a); // 진행축 플레어(앞쪽이 더 길게)
      taper(c, 0, 0, L * 1.1, 0, W, 0.2, '#FFFFFF', a); taper(c, 0, 0, -L * 0.7, 0, W, 0.2, '#FFFFFF', a);
      if (hard && !floor) { var sr2 = s * (0.4 + 1.6 * size * easeOut(u)); c.strokeStyle = col; c.lineWidth = 1.2 * (1 - u) + 0.3; c.globalAlpha = 0.6 * (1 - u); c.beginPath(); c.arc(0, 0, sr2 * 1.35, 0, 6.283); c.stroke(); }
      if (hard && size > 0.6) for (var ri = 0; ri < 6; ri++) { // 가는 빛살(세게 칠수록 길게, 진행 방향 쪽으로 모여요)
        var ra = (rnd(ri * 2.7 + q.x * 13) - 0.5) * 1.6 + (ri % 2 ? 0 : Math.PI * (rnd(ri + 4) > 0.7 ? 1 : 0)), rl = L * (0.5 + 0.6 * rnd(ri + 8)) * grow;
        taper(c, Math.cos(ra) * s * 0.15, Math.sin(ra) * s * 0.15, Math.cos(ra) * rl, Math.sin(ra) * rl, 1.4 * (1 - u) + 0.3, 0.1, ri % 3 ? col : '#FFFFFF', 0.8 * a);
      }
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = a;
      if (!(floor && q.spike)) { // 착지 스파이크는 바닥 충격 고리가 따로 있어요
        var r = s * (0.25 + 0.75 * size * easeOut(u));
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 1.6 * (1 - u) + 0.4; c.globalAlpha = (1 - u) * 0.7;
        c.beginPath(); c.ellipse(0, 0, r, floor ? r * 0.22 : r, 0, 0, 6.283); c.stroke();
      }
      c.restore();
    }
  };

  // 4) 타격 순간: 섬광은 drawContacts가 맡아요. 여기는 속공의 손끝 번개와 구속 표시만.
  Renderer.prototype.drawSpike = function (st) {
    var c = this.ctx, C = this.col, s = this.s, sp = st.spike, power = sp.power, col = sp.quick ? quickHeat(power) : heat(power);
    var h = this.handAt(st, sp.p);
    if (h && sp.quick && sp.age < 110 && !this.isDokS(sp.p)) { // 속공: 때린 손에서 튀는 아주 짧은 번개 몇 줄(도깨비는 전용 연출)
      var qa = 1 - sp.age / 110, nq = 2 + Math.round(power * 2), qL = s * (0.7 + 1.1 * power) * (0.6 + 0.4 * smooth(sp.age / 50)), qf = Math.floor(st.t / 35);
      c.save(); c.lineCap = 'round'; c.lineJoin = 'round'; c.globalAlpha = qa; c.strokeStyle = col.mid; c.lineWidth = 1.5 + power;
      for (var qi = 0; qi < nq; qi++) {
        var qan = rnd(qi * 3.7 + 1) * 6.283, ex = h.x + Math.cos(qan) * qL * (0.6 + 0.4 * rnd(qi + 9)), ey = h.y + Math.sin(qan) * qL * (0.6 + 0.4 * rnd(qi + 9));
        bolt(c, h.x, h.y, ex, ey, qf + qi * 5, s * (0.1 + 0.1 * power), 5);
      }
      c.restore();
    }
    if (st.setFx || st.timeout) return;
    // 구속 표시(상단 중앙): 숫자 + 단위만. 다음 표시(배너·다음 구속)가 나오면 자리를 넘기고 다시 나오지 않아요
    var fade = clamp((SPEED_SHOW_MS - sp.age) / SPEED_FADE_MS, 0, 1) * this.replay.slotCut(st.t - sp.age, st.t);
    if (fade <= 0.01) return;
    if (this.speedCompact()) return this.mobileSpeed(sp.kmh, col, power, sp.quick ? 'QUICK' : sp.kmh >= MEGA_KMH ? 'SMASH' : '', sp.age, fade, sp.vx > 0 ? 1 : sp.vx < 0 ? -1 : 0);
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
    var dep = p.hp <= 0.05, shk = !dep && this.isSharkS(p.id), bodyCol = dep ? '#3A4150' : shk ? SHK.skin : team.body, rimCol = dep ? '#56607A' : shk ? '#5E3218' : team.rim, self = this; // (12/17 Song) 슬라이딩에도 샤크 스킨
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
      if (shk) { self._armSkin = far ? '#A96343' : SHK.skin; self._armBand = team.glow; }
      self.limbArm(shX, shY, tx, Math.min(g, ty), nx, ny, far, alpha);
      self._armSkin = null; self._armBand = null;
    }
    leg(false, true); arm(true); leg(true, false);
    c.save(); c.globalAlpha = alpha;
    c.translate(hipX, hipY); c.rotate(pose.ang);
    c.fillStyle = bodyCol; c.strokeStyle = rimCol; c.lineWidth = 2;
    rrect(c, -bodyW / 2, -torsoL - s * 0.05, bodyW, torsoL + s * 0.18, bodyW / 2); c.fill(); c.stroke();
    if (shk) this.drawSharkTorso(c, team, bodyW, torsoL, s, dir);
    if (alpha > 0.9 && !shk) {
      c.fillStyle = dep ? '#AAB3C5' : team.ink; c.font = '700 ' + Math.max(8, s * 0.3) + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(p.pos, 0, -torsoL * 0.48); c.textBaseline = 'alphabetic';
    }
    c.restore();
    c.save(); c.globalAlpha = alpha;
    c.fillStyle = '#E9EEF7'; c.strokeStyle = 'rgba(8,12,22,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(hdX, hdY, headR, 0, 6.3); c.fill(); c.stroke();
    if (shk) this.drawSharkHead(c, hdX, hdY, headR, dir, pose.ang, false);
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
    [45, kp({ lean: 0.48, crouch: 0, hFx: 0.92, hFy: -0.3, hBx: -0.22, hBy: 0.52, fFx: 0.5, fFy: -0.55, fBx: 0.3, fBy: -0.4, legLift: 0.12, stretch: -0.02, hip: -0.12 })],
    [105, kp({ lean: 0.72, crouch: 0.06, hFx: 0.5, hFy: 0.6, hBx: -0.3, hBy: 0.4, fFx: 0.48, fFy: -0.45, fBx: 0.24, fBy: -0.3, legLift: 0.16, stretch: -0.06, hip: -0.14 })],
    [200, kp({ lean: 0.58, crouch: 0.08, hFx: 0.66, hFy: 0.46, hBx: 0.08, hBy: 0.6, fFx: 0.42, fFy: -0.3, fBx: 0.1, fBy: -0.15, legLift: 0.2, hip: -0.05 })],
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
    [50, kp({ lean: 0.52, crouch: 0, hFx: 0.94, hFy: -0.28, hBx: -0.22, hBy: 0.55, fFx: 0.52, fFy: -0.56, fBx: 0.32, fBy: -0.42, legLift: 0.12, stretch: -0.02, hip: -0.14 })],
    [115, kp({ lean: 0.74, crouch: 0.06, hFx: 0.48, hFy: 0.62, hBx: -0.3, hBy: 0.42, fFx: 0.48, fFy: -0.45, fBx: 0.24, fBy: -0.3, legLift: 0.16, stretch: -0.06, hip: -0.14 })],
    [215, kp({ lean: 0.58, crouch: 0.08, hFx: 0.66, hFy: 0.48, hBx: 0.08, hBy: 0.62, fFx: 0.42, fFy: -0.3, fBx: 0.1, fBy: -0.14, legLift: 0.2, hip: -0.05 })],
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
    if (p.hv && p.hv.hit > 0) P.lean -= 0.18 * p.hv.hit;
    // 타격감 반동(공 속도에 비례): 2프레임 만에 확 밀렸다가 0.26초에 걸쳐 돌아와요
    var bl = p.blow;
    if (bl && bl.age < 260 && (bl.c.kind === 'receive' || bl.c.kind === 'block')) {
      var env = bl.age < 45 ? easeOut(bl.age / 45) : 1 - smooth((bl.age - 45) / 215), kk = env * (0.3 + 0.7 * bl.c.power);
      if (bl.c.kind === 'receive') { // 몸이 뒤로 밀리고 무릎이 눌리며 팔이 내려 접힘
        P.kx = -0.3 * kk; P.lean -= 0.26 * kk; P.crouch += 0.3 * kk; P.hFx -= 0.28 * kk; P.hBx -= 0.28 * kk; P.hFy += 0.16 * kk; P.hBy += 0.16 * kk;
      } else { // 블록: 두 손이 뒤로 밀림
        P.kx = -0.12 * kk; P.lean -= 0.18 * kk; P.hFx -= 0.55 * kk; P.hBx -= 0.55 * kk; P.hFy += 0.22 * kk; P.hBy += 0.22 * kk;
      }
    }
    return P;
  };

  Renderer.prototype.drawPlayer = function (p, st) {
    if (p.slide) return this.drawSlide(p);
    var c = this.ctx, s = this.s, x = this.X(p.x), team = this.th[p.team], f = p.team === 0 ? 1 : -1;
    var depleted = p.hp <= 0.05, P = this.poseFor(p, st);
    if (P.kx) x += f * P.kx * s;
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
    // (12/13) '도깨비'(S+) 선수 전용 스킨·아우라: 먹빛 몸통 + 금빛 테두리, 붉은 얼굴에 두 뿔, 발밑 금빛 고리와 몸을 감싸고 도는 푸른 도깨비불
    var RP = this.replay.players[p.id], dokS = !!(RP && RP.trait && RP.trait.key === 'dokkaebi'), tA = st.t;
    if (dokS && !this._ghosting) this.drawDokAura(x, footY, hipY, headY, s, tA, depleted, f, 'back');
    // (12/14 Song) '코스모스'(S+ 세터) 우주인 스킨: 흰 우주복 + 유리 헬멧, 몸 둘레에 흰빛·먹빛이 빠르게 일렁이는 아우라
    var cosS = !!(RP && RP.trait && RP.trait.key === 'cosmos');
    var sharkS = !!(RP && RP.trait && RP.trait.key === 'shark');
    if (cosS && !this._ghosting) this.drawCosAura(x, footY, hipY, headY, s, tA, depleted, f, 'back');
    if (sharkS && !this._ghosting) this.drawSharkAura(x, footY, headY, s, tA, depleted, 'back');
    var bodyCol = depleted ? '#3A4150' : dokS ? '#1A1418' : cosS ? '#15171D' : sharkS ? SHK.skin : team.body, rimCol = depleted ? '#56607A' : dokS ? DK.gold : cosS ? '#2E323C' : sharkS ? '#5E3218' : team.rim, skin = sharkS ? '#C9885B' : '#E9EEF7';
    var self = this;
    function leg(fx, fy, far) { // 발 목표: 엉덩이 아래 기준. 공중이면 접어 올림
      var tx = hipX + f * fx * s, ty = Math.min(footY + fy * s, hipY + legLen * 0.99);
      if (P.legLift > 0) ty = lerp(ty, hipY + legLen * 0.55, P.legLift * 0.8);
      self._mech = cosS && !depleted ? tA : null; // (12/15) 코스모스: 기계식 우주복 다리
      self.limbLeg(hipX, hipY, tx, ty, f, 0, team, bodyCol, rimCol, far, f, 1); // 무릎은 앞으로
      self._mech = null;
    }
    function arm(hx, hy, far) { // 손 목표: 어깨 기준. 팔꿈치는 아래·뒤로
      self._armSkin = dokS && !depleted ? (far ? '#8E2A24' : '#D9483B') : sharkS && !depleted ? (far ? '#A96343' : '#C9885B') : null; self._armBand = sharkS && !depleted ? team.glow : null;
      self._mech = cosS && !depleted ? tA : null; self._mechF = f;
      self.limbArm(armX, armY, armX + f * hx * s, armY + hy * s, -f * 0.6, 0.8, far, 1);
      self._armSkin = null; self._armBand = null; self._mech = null;
    }
    // 뒤쪽 팔다리 → 몸통 → 머리 → 앞쪽 팔다리
    leg(P.fBx, P.fBy, true);
    arm(P.hBx, P.hBy, true);
    leg(P.fFx, P.fFy, false);
    var hot = p.jump > 0.3 || (p.flash && (p.flash.action === 'spike' || p.flash.action === 'serve') && p.flash.age < 300);
    c.save();
    c.translate(hipX, hipY); c.rotate(P.lean * f);
    if (hot && !depleted) { c.shadowColor = team.glow; c.shadowBlur = 16; }
    if (cosS && !depleted) this.drawMechTorso(team, bodyW, torsoL, s, tA, f, hot, 'back');
    c.fillStyle = bodyCol; c.strokeStyle = rimCol; c.lineWidth = hot ? 2.5 : 2;
    if (cosS && !depleted) { this.drawMechTorso(team, bodyW, torsoL, s, tA, f, hot, 'front'); rrect(c, -bodyW / 2, -torsoL - s * 0.05, bodyW, torsoL + s * 0.18, bodyW / 2); } // 맞았을 때 번쩍임이 쓸 경로
    else { rrect(c, -bodyW / 2, -torsoL - s * 0.05, bodyW, torsoL + s * 0.18, bodyW / 2); c.fill(); c.stroke(); }
    if (dokS && !depleted) { // 먹빛→진홍 그라데이션 몸통, 금빛 깃(단청 무늬), 가슴의 금빛 구름 문양, 허리엔 팀 색 띠
      var bT = -torsoL - s * 0.05, bH = torsoL + s * 0.18;
      c.save(); rrect(c, -bodyW / 2, bT, bodyW, bH, bodyW / 2); c.clip();
      var bg = c.createLinearGradient(0, bT, 0, bT + bH); bg.addColorStop(0, '#2A1A22'); bg.addColorStop(0.55, '#140E12'); bg.addColorStop(1, '#4A0F18');
      c.fillStyle = bg; c.fillRect(-bodyW, bT, bodyW * 2, bH);
      var sh = c.createLinearGradient(-bodyW / 2, 0, bodyW / 2, 0); sh.addColorStop(0, 'rgba(255,255,255,0)'); sh.addColorStop(0.3, 'rgba(255,230,170,0.16)'); sh.addColorStop(0.45, 'rgba(255,255,255,0)');
      c.fillStyle = sh; c.fillRect(-bodyW, bT, bodyW * 2, bH); // 비단 광택
      c.fillStyle = DK.gold; c.fillRect(-bodyW, bT, bodyW * 2, s * 0.16); // 깃
      c.fillStyle = '#B3261E'; for (var dq = -2; dq <= 2; dq++) { c.beginPath(); c.arc(dq * bodyW * 0.22, bT + s * 0.08, s * 0.045, 0, 6.3); c.fill(); }
      c.fillStyle = '#1E6BFF'; for (dq = -2; dq <= 1; dq++) { c.beginPath(); c.arc((dq + 0.5) * bodyW * 0.22, bT + s * 0.08, s * 0.025, 0, 6.3); c.fill(); }
      c.strokeStyle = DK.gold2; c.lineWidth = Math.max(1, s * 0.03); c.globalAlpha = 0.9; // 구름 문양
      var cy0 = -torsoL * 0.55;
      c.beginPath(); c.arc(-bodyW * 0.08, cy0, s * 0.09, Math.PI * 0.2, Math.PI * 1.9); c.stroke();
      c.beginPath(); c.arc(bodyW * 0.12, cy0 + s * 0.05, s * 0.065, Math.PI * 1.1, Math.PI * 2.6); c.stroke();
      c.beginPath(); c.moveTo(-bodyW * 0.36, cy0 + s * 0.14); c.quadraticCurveTo(0, cy0 + s * 0.2, bodyW * 0.36, cy0 + s * 0.1); c.stroke();
      c.globalAlpha = 1; c.fillStyle = team.glow; c.fillRect(-bodyW, -s * 0.13, bodyW * 2, s * 0.12);
      c.fillStyle = DK.gold2; c.fillRect(-bodyW * 0.08, -s * 0.15, bodyW * 0.16, s * 0.16); // 띠 매듭
      c.restore();
      c.save(); c.shadowColor = DK.gold2; c.shadowBlur = s * 0.25; c.strokeStyle = DK.gold2; c.lineWidth = 1.6; rrect(c, -bodyW / 2, bT, bodyW, bH, bodyW / 2); c.stroke(); c.restore();
    }
    if (sharkS && !depleted) this.drawSharkTorso(c, team, bodyW, torsoL, s, f); // (12/17 Song) 샤크 스킨 v2
    var hv = p.hv;
    if (hv && hv.hit > 0 && !depleted) { c.shadowBlur = 0; c.globalAlpha = hv.dt < 33 ? 0.95 : 0.4 * hv.hit; c.fillStyle = hv.dt < 33 ? '#FFFFFF' : '#FF6B81'; c.fill(); c.globalAlpha = 1; }
    c.shadowBlur = 0;
    c.fillStyle = depleted ? '#AAB3C5' : dokS ? DK.gold2 : cosS || sharkS ? 'rgba(0,0,0,0)' : team.ink; c.font = '700 ' + Math.max(8, s * 0.3) + 'px ' + FONT; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(p.pos, 0, -torsoL * 0.48); c.textBaseline = 'alphabetic';
    c.restore();
    var white = hv && hv.hit > 0 && hv.dt < 33 && !depleted;
    if (dokS && !depleted) { // 뿔 두 개(머리 뒤에 먼저 그려 밑동이 머리에 묻혀요)
      var hrA = P.lean * f;
      for (var hn = -1; hn <= 1; hn += 2) {
        var ha = hrA + hn * 0.42, bx = headX + Math.sin(ha) * headR * 0.78, byy = headY - Math.cos(ha) * headR * 0.78, tx2 = headX + Math.sin(ha + hn * 0.22) * headR * 2.15, ty2 = headY - Math.cos(ha + hn * 0.22) * headR * 2.15;
        var nx = Math.cos(ha) * headR * 0.34, ny = Math.sin(ha) * headR * 0.34;
        var hg = c.createLinearGradient(bx, byy, tx2, ty2); hg.addColorStop(0, '#F3E6C4'); hg.addColorStop(0.65, '#F6D27A'); hg.addColorStop(1, '#FFF4C8');
        c.fillStyle = hg; c.strokeStyle = 'rgba(8,12,22,0.7)'; c.lineWidth = 1.2; c.beginPath();
        c.moveTo(bx - nx, byy - ny); c.quadraticCurveTo((bx + tx2) / 2 + hn * nx * 0.6, (byy + ty2) / 2 + hn * ny * 0.6, tx2, ty2); c.lineTo(bx + nx, byy + ny); c.closePath(); c.fill(); c.stroke();
      }
    }
    var fcol = skin;
    if (dokS && !depleted && !white) { fcol = c.createRadialGradient(headX - headR * 0.35, headY - headR * 0.4, headR * 0.1, headX, headY, headR * 1.05); fcol.addColorStop(0, '#FF8A6E'); fcol.addColorStop(0.55, '#D9483B'); fcol.addColorStop(1, '#7A1620'); }
    c.fillStyle = white ? '#FFFFFF' : fcol; c.strokeStyle = 'rgba(8,12,22,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(headX, headY, headR, 0, 6.3); c.fill(); c.stroke();
    if (dokS && !depleted && !white) { // 금빛 눈 하나가 상대 쪽을 노려봐요
      var ex1 = headX + f * headR * 0.5, ex0 = headX + f * headR * 0.05, eyy = headY - headR * 0.12, bl = (tA % 3400) < 110 ? 0.25 : 1; // 가끔 눈을 깜빡여요
      c.save(); c.globalCompositeOperation = 'lighter'; glow(c, ex1, eyy, headR * 0.75, DK.gold2, 0.6); glow(c, ex0, eyy, headR * 0.5, DK.gold2, 0.35); c.restore();
      c.fillStyle = '#FFF1B8'; c.beginPath(); c.ellipse(ex1, eyy, headR * 0.17, headR * 0.1 * bl, f * -0.25, 0, 6.3); c.fill(); c.beginPath(); c.ellipse(ex0, eyy, headR * 0.11, headR * 0.08 * bl, f * 0.25, 0, 6.3); c.fill();
      c.strokeStyle = 'rgba(30,6,8,0.85)'; c.lineWidth = Math.max(1, headR * 0.1); c.beginPath(); c.moveTo(ex1 - f * headR * 0.22, eyy - headR * 0.24); c.lineTo(ex1 + f * headR * 0.2, eyy - headR * 0.12); c.stroke(); // 짙은 눈썹
      c.fillStyle = '#FFF8E6'; c.beginPath(); c.moveTo(headX + f * headR * 0.38, headY + headR * 0.42); c.lineTo(headX + f * headR * 0.46, headY + headR * 0.66); c.lineTo(headX + f * headR * 0.54, headY + headR * 0.4); c.fill(); // 송곳니
    }
    if (cosS && !depleted && !white) this.drawCosHelmet(headX, headY, headR, s, tA, f, P.lean * f);
    if (sharkS && !depleted) this.drawSharkHead(c, headX, headY, headR, f, P.lean * f, white);
    arm(P.hFx, P.hFy, false);
    if (dokS && !this._ghosting) this.drawDokAura(x, footY, hipY, headY, s, tA, depleted, f, 'front');
    if (cosS && !this._ghosting) this.drawCosAura(x, footY, hipY, headY, s, tA, depleted, f, 'front');
    if (sharkS && !this._ghosting) this.drawSharkAura(x, footY, headY, s, tA, depleted, 'front');
    if (FX_V3 && p.act && (p.act.action === 'spike' || (p.act.action === 'serve' && p.act.serveType === 'spike'))) this.drawSpikeSwing(p, armX, armY, f, team);    // 체력 막대: 머리 위(서 있을 때 높이 기준으로 흔들림 적게)
    var bw = s * 1.1, by = Math.min(headY, footY - s * 2.0) - headR - s * 0.37;
    if (!this._ghosting) this.drawHp(p, x, by, bw);
  };
  // 스파이크 팔 휘두름 잔상(초승달 모양 빛) + 도약·착지 먼지(?fx=new)
  // (12/13) 도깨비 선수 아우라. back: 발밑 금빛 고리 + 몸 뒤 검푸른 기운 + 뒤쪽을 도는 도깨비불, front: 앞쪽을 도는 도깨비불과 위로 흩날리는 불씨
  // (12/13) 도깨비 선수 아우라 v2
  //   back: 몸 뒤로 너울대는 푸른 불꽃 망토(겹친 불꽃 혀) + 은은한 후광, 발밑 단청 법륜(금빛 이중 고리·도는 문양·색 점), 2.4초마다 퍼지는 금빛 파동
  //   front: 꼬리를 끌며 몸을 감싸 도는 도깨비불 3개, 위로 흩날리는 금빛 불씨와 푸른 별빛
  Renderer.prototype.isDokS = function (pid) { var P = this.replay.players[pid]; return !!(P && P.trait && P.trait.key === 'dokkaebi'); };
  // (12/13) 도깨비 선수 전용 동작 연출. 판정과 무관, 시각만으로 그려요.
  //   오픈 스파이크: 타점에 단청 고리 섬광 + 사방으로 튀는 푸른 불꽃 + 공 뒤로 길게 끌리는 푸른 불꽃 꼬리와 금빛 불씨
  //   퀵 스파이크: 손끝에서 튀는 푸른 도깨비 번개 + 공을 가르는 금빛 사선 한 줄 + 짧은 불꽃 꼬리
  //   서브: 공을 쥐면 손에 도깨비불이 피어 공을 감싸고, 토스한 공 둘레를 불꽃 셋이 돌며 머리 위에 금빛 부적 고리가 떠요. 때리는 순간 고리가 터지며 불꽃 꼬리
  Renderer.prototype.drawDokMoves = function (st) {
    var R = this.replay, c = this.ctx, s = this.s, t = st.t, i, j;
    if (R._dokIds === undefined) { R._dokIds = []; for (var id in R.players) if (this.isDokS(id)) R._dokIds.push(id); }
    if (!R._dokIds.length) return;
    var T = R.touches, top = lastIdx(T, t + 1800);
    for (var q = top; q >= 0 && q > top - 14; q--) {
      var e = T[q], d = t - e.t; if (d > 900) break;
      if (R._dokIds.indexOf(e.p) < 0) continue;
      if (e.skill === 'dokkaebi') continue; // 도깨비 수호신(방망이·도깨비불)은 자체 연출
      var isSv = e.action === 'serve', isSp = e.action === 'spike' || (isSv && e.serveType === 'spike');
      if (!isSv && e.action !== 'spike') continue;
      c.save();
      if (isSv && d < 0 && d > -1700) this.dokServeWind(st, e, d);
      if (d >= 0) this.dokHitFx(st, e, d, isSv ? 'serve' : e.quick ? 'quick' : 'open');
      c.restore();
    }
  };
  // 공 뒤로 끌리는 푸른 불꽃 꼬리(최근 궤적을 따라)
  Renderer.prototype.dokTrail = function (t0, t, len, a) {
    var R = this.replay, c = this.ctx, s = this.s, n = 9, i;
    c.globalCompositeOperation = 'lighter';
    for (i = n; i >= 0; i--) {
      var tt = t - i * len / n; if (tt < t0) continue;
      var b = R.ballAt(tt); if (!b || !b.vis || !isFinite(b.x)) continue;
      var x = this.X(b.x), y = this.Y(b.y) - s * 0.2, k = 1 - i / (n + 1);
      if (i === 0) dkFlame(c, x, y, s * 0.2, t, 3, [DK.wispDeep, DK.wisp, '#FFFFFF'], 0.85 * a);
      else { c.globalAlpha = 0.4 * k * a; c.fillStyle = i % 3 ? DK.wisp : DK.gold2; c.beginPath(); c.arc(x, y, s * 0.13 * k, 0, 6.283); c.fill(); }
    }
    c.globalCompositeOperation = 'source-over';
  };
  Renderer.prototype.dokHitFx = function (st, e, d, kind) {
    var R = this.replay, c = this.ctx, s = this.s, t = st.t, i;
    var b0 = R.ballAt(e.t + 2); if (!b0 || !isFinite(b0.x)) return;
    var hx = this.X(b0.x), hy = this.Y(b0.y) - s * 0.2, dir = (e.vx || (this.replay.players[e.p].team === 0 ? 1 : -1)) >= 0 ? 1 : -1;
    var trailMs = kind === 'quick' ? 380 : 650, life = kind === 'quick' ? 420 : 760;
    if (d < life) this.dokTrail(e.t + 4, t, kind === 'quick' ? 90 : 160, 1 - smooth(clamp((d - life * 0.6) / (life * 0.4), 0, 1)));
    c.globalCompositeOperation = 'lighter'; c.lineCap = 'round';
    if (kind === 'quick') {
      if (d < 160) { // 푸른 도깨비 번개
        var qa = 1 - d / 160, qf = Math.floor(t / 35);
        c.globalAlpha = qa; c.strokeStyle = DK.wisp; c.lineWidth = 1.8;
        for (i = 0; i < 4; i++) { var an = rnd(i * 3.1 + 2) * 6.283, L = s * (0.9 + 0.6 * rnd(i + 5)); bolt(c, hx, hy, hx + Math.cos(an) * L, hy + Math.sin(an) * L, qf + i * 7, s * 0.14, 5); }
        c.strokeStyle = '#FFFFFF'; c.lineWidth = 0.8; for (i = 0; i < 2; i++) { var an2 = rnd(i * 5.3 + 9) * 6.283; bolt(c, hx, hy, hx + Math.cos(an2) * s * 0.8, hy + Math.sin(an2) * s * 0.8, qf + i * 3, s * 0.1, 4); }
        glow(c, hx, hy, s * (0.8 + 0.6 * (1 - qa)), DK.wisp, 0.7 * qa);
      }
      if (d < 260) { // 금빛 사선
        var sa = 1 - d / 260, sl = s * 2.4 * easeOut(d / 90);
        c.globalAlpha = 0.9 * sa; c.strokeStyle = DK.gold2; c.lineWidth = Math.max(1.2, s * 0.07 * sa);
        c.beginPath(); c.moveTo(hx - dir * sl * 0.6, hy - sl * 0.35); c.lineTo(hx + dir * sl * 0.6, hy + sl * 0.35); c.stroke();
        c.strokeStyle = '#FFFFFF'; c.lineWidth = Math.max(0.8, s * 0.025 * sa); c.stroke();
      }
    } else {
      if (d < 420) { // 단청 고리 섬광
        var k = d / 420, a = 1 - k, R1 = s * (0.5 + 2.2 * easeOut(k));
        if (d < 90) glow(c, hx, hy, s * (1.3 + d / 50), '#FFFFFF', 0.8 * (1 - d / 90));
        glow(c, hx, hy, s * 1.6, DK.wisp, 0.5 * a);
        c.globalAlpha = 0.85 * a; c.strokeStyle = DK.gold2; c.lineWidth = Math.max(1, s * 0.08 * a); c.beginPath(); c.arc(hx, hy, R1, 0, 6.283); c.stroke();
        c.globalAlpha = 0.6 * a; c.strokeStyle = DK.wisp; c.lineWidth = Math.max(1, s * 0.04); c.setLineDash([s * 0.15, s * 0.12]); c.lineDashOffset = -d / 6; c.beginPath(); c.arc(hx, hy, R1 * 0.72, 0, 6.283); c.stroke(); c.setLineDash([]);
        for (i = 0; i < 8; i++) { // 고리 위 붉은·푸른 점(단청)
          var an3 = i * 0.785 + d / 300; c.globalAlpha = 0.8 * a; c.fillStyle = i % 2 ? '#FF4A26' : '#5FD4FF'; c.beginPath(); c.arc(hx + Math.cos(an3) * R1, hy + Math.sin(an3) * R1, s * 0.05 * a + 0.6, 0, 6.283); c.fill();
        }
      }
      if (d < 520) { // 사방으로 튀는 푸른 불꽃(공이 나가는 쪽으로 더 많이)
        var k2 = d / 520;
        for (i = 0; i < 9; i++) {
          var an4 = (rnd(i * 2.3 + 1) - 0.5) * 3.6 + (dir > 0 ? 0.35 : Math.PI - 0.35), dist = s * (0.4 + 2.4 * easeOut(k2) * (0.6 + 0.5 * rnd(i + 3)));
          dkFlame(c, hx + Math.cos(an4) * dist, hy + Math.sin(an4) * dist - s * 0.4 * k2, s * 0.13 * (1 - k2), t, i + 40, [DK.wispDeep, DK.wisp, '#FFFFFF'], 0.9 * (1 - k2));
        }
        c.fillStyle = DK.gold2; for (i = 0; i < 12; i++) { var an5 = rnd(i * 4.1 + 7) * 6.283, ds = s * (0.3 + 2.8 * easeOut(k2) * rnd(i + 11)); c.globalAlpha = 0.85 * (1 - k2); c.beginPath(); c.arc(hx + Math.cos(an5) * ds, hy + Math.sin(an5) * ds + s * 0.6 * k2 * k2, Math.max(0.8, s * 0.04), 0, 6.283); c.fill(); }
      }
    }
    c.globalCompositeOperation = 'source-over';
  };
  // 도깨비 서브 준비: 공을 쥐면 손에 도깨비불이 피어나 공을 감싸고, 토스 공 둘레를 불꽃 셋이 돌며 머리 위에 금빛 부적 고리가 떠요
  Renderer.prototype.dokServeWind = function (st, e, d) {
    var R = this.replay, c = this.ctx, s = this.s, t = st.t, i;
    var b = R.ballAt(t); if (!b || !b.vis || !isFinite(b.x)) return;
    var bx = this.X(b.x), by = this.Y(b.y) - s * 0.2, grow = smooth(clamp((d + 1700) / 500, 0, 1)), tossK = b.kind === 'toss' ? 1 : 0;
    c.globalCompositeOperation = 'lighter';
    glow(c, bx, by, s * (0.9 + 0.3 * Math.sin(t / 90)), DK.wisp, 0.55 * grow);
    dkFlame(c, bx, by + s * 0.05, s * 0.2 * grow, t, 61, [DK.wispDeep, DK.wisp, '#FFFFFF'], 0.8 * grow);
    for (i = 0; i < 3; i++) { // 공 둘레를 도는 불꽃 셋
      var ph = t / 160 + i * 2.094, rr = s * (0.45 + 0.15 * tossK);
      dkFlame(c, bx + Math.cos(ph) * rr, by + Math.sin(ph) * rr * 0.6, s * 0.1 * grow, t, 62 + i, [DK.wispDeep, DK.wisp, '#FFFFFF'], 0.85 * grow);
    }
    // 서브하는 선수 머리 위 금빛 부적 고리(때리기 직전 가장 밝게)
    var p = st.players[e.p];
    if (p) {
      var px = this.X(p.x), py = this.ground - p.jump * s - s * 3.1, ra = grow * (0.5 + 0.5 * smooth(clamp((d + 500) / 450, 0, 1))), rr2 = s * 0.55;
      c.globalAlpha = 0.7 * ra; c.strokeStyle = DK.gold2; c.lineWidth = 1.5; c.beginPath(); c.ellipse(px, py, rr2, rr2 * 0.3, 0, 0, 6.283); c.stroke();
      for (i = 0; i < 6; i++) { var an = i * 1.047 + t / 500; c.globalAlpha = 0.8 * ra; c.fillStyle = i % 2 ? '#FF4A26' : DK.gold2; c.beginPath(); c.arc(px + Math.cos(an) * rr2, py + Math.sin(an) * rr2 * 0.3, s * 0.04, 0, 6.283); c.fill(); }
      glow(c, px, py, s * 0.6, DK.gold2, 0.25 * ra);
    }
    c.globalCompositeOperation = 'source-over';
  };
  // (12/15 Song) 코스모스 기계식 몸통(로컬 좌표: 엉덩이 기준, 위가 -y): 'back' = 등의 생명 유지 장치, 'front' = 흉갑·리액터 코어·복부 장갑·벨트·호스
  Renderer.prototype.drawMechTorso = function (team, W, TL, s, t, f, hot, layer) {
    var c = this.ctx, top = -TL - s * 0.05, bot = s * 0.13, H = bot - top, i;
    c.save(); c.lineJoin = 'round';
    if (layer === 'back') {
      var bx = -f * W * 0.55, bw = W * 0.62, by = top + s * 0.02, bh = TL * 0.86;
      for (i = 0; i < 2; i++) { var tx = bx - f * bw * (0.32 - i * 0.12) - (i ? 0 : 0), tw = bw * 0.26, tg = c.createLinearGradient(tx - tw, 0, tx + tw, 0); tg.addColorStop(0, '#0A0B0E'); tg.addColorStop(0.45, '#4A5160'); tg.addColorStop(1, '#0A0B0E');
        c.fillStyle = tg; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 1; rrect(c, tx - tw / 2 - f * i * tw * 0.3, by - s * 0.05 + i * s * 0.04, tw, bh * 0.95, tw / 2); c.fill(); c.stroke(); } // 산소 탱크 두 개
      var pg = c.createLinearGradient(bx - bw / 2, 0, bx + bw / 2, 0); pg.addColorStop(0, '#0B0C10'); pg.addColorStop(0.5, '#2E333D'); pg.addColorStop(1, '#0B0C10');
      c.fillStyle = pg; c.strokeStyle = 'rgba(0,0,0,0.95)'; c.lineWidth = 1.3;
      c.beginPath(); c.moveTo(bx - bw / 2 + bw * 0.15, by); c.lineTo(bx + bw / 2 - bw * 0.15, by); c.lineTo(bx + bw / 2, by + bw * 0.15); c.lineTo(bx + bw / 2, by + bh - bw * 0.1); c.lineTo(bx + bw / 2 - bw * 0.1, by + bh); c.lineTo(bx - bw / 2 + bw * 0.1, by + bh); c.lineTo(bx - bw / 2, by + bh - bw * 0.1); c.lineTo(bx - bw / 2, by + bw * 0.15); c.closePath(); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(0,0,0,0.8)'; c.lineWidth = 1; for (i = 0; i < 4; i++) { var vy = by + bh * (0.5 + i * 0.09); c.beginPath(); c.moveTo(bx - bw * 0.3, vy); c.lineTo(bx + bw * 0.3, vy); c.stroke(); } // 환기구
      c.fillStyle = (t % 1700) < 1400 ? '#E01828' : '#3A0A0E'; c.fillRect(bx - bw * 0.2, by + bh * 0.18, bw * 0.4, s * 0.035);
      c.strokeStyle = '#5A6272'; c.lineWidth = Math.max(1, s * 0.025); c.beginPath(); c.moveTo(bx - f * bw * 0.25, by); c.lineTo(bx - f * bw * 0.38, by - s * 0.45); c.stroke(); // 안테나
      c.fillStyle = (t % 900) < 450 ? '#FF2B3A' : '#4A0A10'; c.beginPath(); c.arc(bx - f * bw * 0.38, by - s * 0.45, Math.max(1, s * 0.03), 0, 6.3); c.fill();
      c.restore(); return;
    }
    // 바탕 슈트(속): 짙은 회색 캡슐
    var sg = c.createLinearGradient(-W / 2, 0, W / 2, 0); sg.addColorStop(0, '#07080A'); sg.addColorStop(0.5, '#1B1E25'); sg.addColorStop(1, '#07080A');
    c.fillStyle = sg; c.strokeStyle = 'rgba(0,0,0,0.95)'; c.lineWidth = hot ? 2.2 : 1.6; rrect(c, -W / 2, top, W, H, W * 0.32); c.fill(); c.stroke();
    // 흉갑: 각진 판
    var cy0 = top + s * 0.06, cy1 = top + H * 0.5, cg = c.createLinearGradient(0, cy0, 0, cy1); cg.addColorStop(0, '#4A5160'); cg.addColorStop(0.5, '#262A33'); cg.addColorStop(1, '#101216');
    c.fillStyle = cg; c.strokeStyle = 'rgba(0,0,0,0.95)'; c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(-W * 0.5, cy0 + s * 0.04); c.lineTo(-W * 0.2, cy0); c.lineTo(W * 0.2, cy0); c.lineTo(W * 0.5, cy0 + s * 0.04); c.lineTo(W * 0.56, cy1 - H * 0.12); c.lineTo(W * 0.25, cy1); c.lineTo(-W * 0.25, cy1); c.lineTo(-W * 0.56, cy1 - H * 0.12); c.closePath(); c.fill(); c.stroke();
    c.strokeStyle = 'rgba(150,160,180,0.5)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-W * 0.2, cy0 + 1); c.lineTo(W * 0.2, cy0 + 1); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.8)'; c.beginPath(); c.moveTo(0, cy0); c.lineTo(0, cy0 + H * 0.1); c.moveTo(-W * 0.42, cy1 - H * 0.16); c.lineTo(-W * 0.2, cy1 - H * 0.04); c.moveTo(W * 0.42, cy1 - H * 0.16); c.lineTo(W * 0.2, cy1 - H * 0.04); c.stroke();
    // 리액터 코어: 회전 눈금 + 붉은 심장 박동
    var rx = f * W * 0.06, ry = cy0 + (cy1 - cy0) * 0.55, rr = W * 0.17, beat = (t % 1100) / 1100, pulse = beat < 0.12 ? 1 - beat / 0.12 * 0.5 : beat < 0.24 ? 0.75 - (beat - 0.12) / 0.12 * 0.25 : 0.5;
    c.fillStyle = '#050506'; c.beginPath(); c.arc(rx, ry, rr * 1.25, 0, 6.3); c.fill(); c.strokeStyle = '#6E7789'; c.lineWidth = Math.max(1, rr * 0.18); c.beginPath(); c.arc(rx, ry, rr * 1.1, 0, 6.3); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = Math.max(1, rr * 0.12); for (i = 0; i < 8; i++) { var an = i * 0.785 + t / 1600; c.beginPath(); c.moveTo(rx + Math.cos(an) * rr * 0.95, ry + Math.sin(an) * rr * 0.95); c.lineTo(rx + Math.cos(an) * rr * 1.25, ry + Math.sin(an) * rr * 1.25); c.stroke(); }
    c.save(); c.globalCompositeOperation = 'lighter'; glow(c, rx, ry, rr * 2.4, '#FF1E2E', 0.35 * pulse); glow(c, rx, ry, rr * 0.9, '#FF5A5A', 0.8 * pulse); c.restore();
    c.fillStyle = 'rgba(255,80,80,' + (0.5 + 0.5 * pulse) + ')'; c.beginPath(); c.arc(rx, ry, rr * 0.38, 0, 6.3); c.fill();
    // 복부: 세 겹 장갑 띠 + 사이 붉은 이음
    var ab0 = cy1 + s * 0.02, ab1 = bot - s * 0.14, n = 3, bh = (ab1 - ab0) / n;
    for (i = 0; i < n; i++) { var yy = ab0 + i * bh, ww = W * (0.44 - i * 0.03); c.fillStyle = i % 2 ? '#2B2F38' : '#22262E'; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 1; rrect(c, -ww, yy + 1, ww * 2, bh - 2, 2); c.fill(); c.stroke();
      c.strokeStyle = 'rgba(150,160,180,0.35)'; c.beginPath(); c.moveTo(-ww + 2, yy + 2); c.lineTo(ww - 2, yy + 2); c.stroke(); }
    c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = 'rgba(255,40,55,' + ((t % 3100) < 90 ? 0.2 : 0.7) + ')'; c.lineWidth = 1; for (i = 1; i < n; i++) { c.beginPath(); c.moveTo(-W * 0.3, ab0 + i * bh); c.lineTo(W * 0.3, ab0 + i * bh); c.stroke(); } c.restore();
    // 벨트: 두꺼운 띠 + 가운데 모듈 + 아주 가는 팀 색 선
    c.fillStyle = '#121418'; c.strokeStyle = 'rgba(0,0,0,0.95)'; rrect(c, -W * 0.52, bot - s * 0.15, W * 1.04, s * 0.13, 2); c.fill(); c.stroke();
    c.fillStyle = colorA(team.glow, 0.75); c.fillRect(-W * 0.5, bot - s * 0.035, W, Math.max(1, s * 0.02));
    c.fillStyle = '#3B414E'; c.strokeStyle = 'rgba(0,0,0,0.9)'; rrect(c, -W * 0.13, bot - s * 0.17, W * 0.26, s * 0.17, 2); c.fill(); c.stroke();
    c.fillStyle = '#FF2B3A'; c.fillRect(-W * 0.04, bot - s * 0.11, W * 0.08, Math.max(1, s * 0.03));
    // 목 깃 고리 + 등에서 가슴으로 들어오는 주름 호스
    c.fillStyle = '#0B0C10'; c.strokeStyle = '#4A5160'; c.lineWidth = 1.2; c.beginPath(); c.ellipse(0, top + s * 0.03, W * 0.38, s * 0.07, 0, 0, 6.3); c.fill(); c.stroke();
    c.lineCap = 'butt'; for (i = 0; i < 2; i++) { var hx0 = -f * W * 0.5, hy0 = top + s * (0.12 + i * 0.12), hx1 = f * W * (0.05 + i * 0.12), hy1 = cy0 + s * (0.1 + i * 0.08);
      c.strokeStyle = '#0A0B0E'; c.lineWidth = Math.max(2, s * 0.07); c.beginPath(); c.moveTo(hx0, hy0); c.quadraticCurveTo((hx0 + hx1) / 2, hy0 - s * 0.12, hx1, hy1); c.stroke();
      c.strokeStyle = '#4A5160'; c.lineWidth = Math.max(1, s * 0.045); c.setLineDash([Math.max(1, s * 0.02), Math.max(1, s * 0.02)]); c.beginPath(); c.moveTo(hx0, hy0); c.quadraticCurveTo((hx0 + hx1) / 2, hy0 - s * 0.12, hx1, hy1); c.stroke(); c.setLineDash([]); }
    c.restore();
  };
  // (12/15 Song) 코스모스 헬멧: 현대적이고 어두운, 조금 섬뜩한 우주인. 매끈한 검은 껍데기 + 얼굴이 보이지 않는 칠흑 바이저,
  //   바이저 안쪽 깊은 곳에서 붉은 두 눈빛이 희미하게 깜빡이고, 가끔 화면이 지직거리듯 바이저가 어긋나요. 금 간 자국 하나.
  Renderer.prototype.drawCosHelmet = function (hx, hy, r, s, t, f, rot) {
    var c = this.ctx, R = r * 1.16;
    c.save();
    var sh = c.createRadialGradient(hx - R * 0.35, hy - R * 0.45, R * 0.1, hx, hy, R); sh.addColorStop(0, '#4A4F5C'); sh.addColorStop(0.45, '#1C1F26'); sh.addColorStop(1, '#050608');
    c.fillStyle = sh; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(hx - R, hy + R * 0.2); c.quadraticCurveTo(hx - R, hy - R * 1.05, hx, hy - R * 1.02); c.quadraticCurveTo(hx + R, hy - R * 1.05, hx + R, hy + R * 0.2); c.quadraticCurveTo(hx + R * 0.95, hy + R * 0.95, hx, hy + R * 0.98); c.quadraticCurveTo(hx - R * 0.95, hy + R * 0.95, hx - R, hy + R * 0.2); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#0A0B0E'; c.fillRect(hx - R * 0.66, hy + R * 0.82, R * 1.32, R * 0.22); // 목 고리
    c.strokeStyle = 'rgba(140,148,165,0.35)'; c.lineWidth = 1; c.beginPath(); c.moveTo(hx - f * R * 0.1, hy - R * 1.0); c.quadraticCurveTo(hx - f * R * 0.7, hy - R * 0.6, hx - f * R * 0.85, hy + R * 0.3); c.stroke(); // 껍데기 이음선
    // (12/15) 기계식 디테일: 정수리 능선, 옆머리 통신 모듈(돌아가는 다이얼), 턱 환기 그릴, 이음 볼트
    c.fillStyle = '#2E333D'; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 1; c.beginPath(); c.moveTo(hx - f * R * 0.5, hy - R * 0.92); c.quadraticCurveTo(hx - f * R * 0.05, hy - R * 1.22, hx + f * R * 0.45, hy - R * 0.98); c.lineTo(hx + f * R * 0.3, hy - R * 0.86); c.quadraticCurveTo(hx - f * R * 0.05, hy - R * 1.05, hx - f * R * 0.42, hy - R * 0.8); c.closePath(); c.fill(); c.stroke();
    var mx = hx - f * R * 0.72, my = hy + R * 0.02, mr = R * 0.32;
    c.fillStyle = '#121418'; c.beginPath(); c.arc(mx, my, mr, 0, 6.3); c.fill(); c.strokeStyle = '#6E7789'; c.lineWidth = Math.max(1, mr * 0.2); c.beginPath(); c.arc(mx, my, mr * 0.8, 0, 6.3); c.stroke();
    c.strokeStyle = '#AEB6C6'; c.lineWidth = Math.max(1, mr * 0.14); c.beginPath(); c.moveTo(mx, my); c.lineTo(mx + Math.cos(t / 700) * mr * 0.6, my + Math.sin(t / 700) * mr * 0.6); c.stroke();
    c.strokeStyle = 'rgba(0,0,0,0.85)'; c.lineWidth = 1; for (var gi = 0; gi < 4; gi++) { var gy2 = hy + R * (0.48 + gi * 0.1); c.beginPath(); c.moveTo(hx + f * R * 0.05, gy2); c.lineTo(hx + f * R * 0.55, gy2 - R * 0.04); c.stroke(); }
    c.fillStyle = '#8E97A8'; for (var bi = 0; bi < 3; bi++) { var ba = -2.4 + bi * 0.9; c.beginPath(); c.arc(hx + Math.cos(ba) * R * 0.9 * f, hy + Math.sin(ba) * R * 0.9, Math.max(0.6, R * 0.045), 0, 6.3); c.fill(); }
    var g = (t % 2700) < 110, gx = g ? (Math.sin(t * 0.9) * R * 0.12) : 0; // 지직(글리치)
    var vx = hx + f * R * 0.22 + gx, vy = hy - R * 0.08, vw = R * 0.74, vh = R * 0.52;
    var vg = c.createLinearGradient(vx, vy - vh, vx, vy + vh); vg.addColorStop(0, '#0B0C12'); vg.addColorStop(0.5, '#000000'); vg.addColorStop(1, '#07060A');
    c.fillStyle = vg; c.beginPath(); c.ellipse(vx, vy, vw, vh, rot, 0, 6.3); c.fill();
    c.strokeStyle = '#2A2E38'; c.lineWidth = Math.max(1, r * 0.1); c.stroke();
    c.save(); c.beginPath(); c.ellipse(vx, vy, vw, vh, rot, 0, 6.3); c.clip();
    // 바이저 안: 깊은 곳의 붉은 두 눈(천천히 숨 쉬듯, 가끔 감았다 떠요)
    var br = 0.55 + 0.45 * Math.sin(t / 650), blink = (t % 5200) < 140 ? 0.1 : 1, ex = vx + f * vw * 0.18, ey = vy - vh * 0.05;
    c.globalCompositeOperation = 'lighter';
    glow(c, ex - f * vw * 0.22, ey, r * 0.55, '#FF1E2E', 0.35 * br * blink); glow(c, ex + f * vw * 0.18, ey, r * 0.55, '#FF1E2E', 0.35 * br * blink);
    c.fillStyle = 'rgba(255,70,70,' + (0.9 * br * blink) + ')';
    c.beginPath(); c.ellipse(ex - f * vw * 0.22, ey, r * 0.13, r * 0.045 * blink + 0.3, f * 0.25, 0, 6.3); c.fill();
    c.beginPath(); c.ellipse(ex + f * vw * 0.18, ey, r * 0.13, r * 0.045 * blink + 0.3, -f * 0.25, 0, 6.3); c.fill();
    if (g) { c.fillStyle = 'rgba(255,40,60,0.25)'; for (var sl = 0; sl < 4; sl++) c.fillRect(vx - vw, vy - vh + sl * vh * 0.5 + (t % 7), vw * 2, 1.2); } // 지직 줄
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = 'rgba(255,255,255,0.22)'; c.lineWidth = Math.max(1, r * 0.06); c.beginPath(); c.ellipse(vx - f * vw * 0.1, vy - vh * 0.1, vw * 0.85, vh * 0.75, rot, Math.PI * 1.1, Math.PI * 1.45); c.stroke(); // 차가운 반사광
    c.strokeStyle = 'rgba(200,210,230,0.35)'; c.lineWidth = 0.8; c.beginPath(); c.moveTo(vx + f * vw * 0.55, vy - vh * 0.7); c.lineTo(vx + f * vw * 0.3, vy - vh * 0.2); c.lineTo(vx + f * vw * 0.42, vy + vh * 0.05); c.lineTo(vx + f * vw * 0.15, vy + vh * 0.45); c.stroke(); // 금
    c.restore();
    c.fillStyle = (t % 1900) < 1500 ? '#D0101E' : '#3A060A'; c.beginPath(); c.arc(mx, my, Math.max(0.8, R * 0.06), 0, 6.3); c.fill(); // 통신 모듈 붉은 등
    c.restore();
  };
  // (12/14) 코스모스 아우라: 흰빛과 먹빛 물결이 번갈아 빠르게 일렁이며 몸을 감싸요(뒤: 물결 망토, 앞: 빠르게 도는 흰·검 띠와 별 부스러기)
  function cosRibbon(c, x0, g, w, h, t, sd, col, alpha) {
    var n = 10, i, y, k, L = [], Rr = [];
    for (i = 0; i <= n; i++) {
      k = i / n; y = g - h * k;
      var sway = Math.sin(k * 7 - t / 55 + sd) * w * 0.9 * k + Math.sin(k * 13 - t / 37 + sd * 2) * w * 0.35 * k, wid = w * (1 - k) * (0.8 + 0.2 * Math.sin(t / 45 + sd + k * 9));
      L.push([x0 + sway - wid, y]); Rr.push([x0 + sway + wid, y]);
    }
    c.globalAlpha = alpha; c.fillStyle = col; c.beginPath(); c.moveTo(L[0][0], L[0][1]);
    for (i = 1; i <= n; i++) c.lineTo(L[i][0], L[i][1]);
    for (i = n; i >= 0; i--) c.lineTo(Rr[i][0], Rr[i][1]);
    c.closePath(); c.fill();
  }
  /* (12/17 Song) '샤크'(S+ 리베로) 스킨 v2: 햇볕에 그을린 근육질 비치발리볼 선수.
   *  몸통: 빛을 받는 쪽이 밝은 구릿빛 + 가슴·복근 음영과 하이라이트, 상어 이빨 목걸이, 빨간 보드 반바지(흰 옆줄·파도 무늬·팀 색 허리띠).
   *  머리: 뒤로 넘긴 검은 머리 위 상어 지느러미 모히칸, 청록빛이 비치는 스포츠 선글라스, 이를 드러낸 웃음.
   *  아우라: 발밑을 도는 상어 등지느러미와 물결, 몸 뒤 옅은 바다빛, 위로 떠오르는 기포. drawPlayer와 slideBody(슬라이딩)가 같이 써요. */
  var SHK = { skin: '#C98756', skinHi: '#EFB384', skinLo: '#8A4F2D', line: 'rgba(92,46,22,0.55)', red: '#E0303C', redLo: '#9C1B26', redHi: '#FF6F78', fin: '#465E6E', finHi: '#9CC3D3', hair: '#141A22', sea: '#46D8E0' };
  Renderer.prototype.isSharkS = function (pid) { var P = this.replay.players[pid]; return !!(P && P.trait && P.trait.key === 'shark'); };
  // 몸통 좌표계(엉덩이 원점, 위가 -y)에서 그려요. 끝나면 몸통 캡슐 경로를 다시 잡아 둬요(맞았을 때 번쩍임이 그 경로를 채워요).
  Renderer.prototype.drawSharkTorso = function (c, team, bodyW, torsoL, s, f) {
    var T = -torsoL - s * 0.05, H = torsoL + s * 0.18, hw = bodyW / 2, i;
    c.save(); rrect(c, -hw, T, bodyW, H, hw); c.clip();
    var g = c.createLinearGradient(-hw * f, 0, hw * f, 0); g.addColorStop(0, SHK.skinLo); g.addColorStop(0.45, SHK.skin); g.addColorStop(1, SHK.skinHi);
    c.fillStyle = g; c.fillRect(-bodyW, T, bodyW * 2, H);
    var rg = c.createRadialGradient(f * hw * 0.25, T + H * 0.22, 0, f * hw * 0.25, T + H * 0.22, bodyW * 0.9); rg.addColorStop(0, 'rgba(255,226,190,0.42)'); rg.addColorStop(1, 'rgba(255,226,190,0)');
    c.fillStyle = rg; c.fillRect(-bodyW, T, bodyW * 2, H);
    // 가슴: 아래쪽 그림자 + 위쪽 하이라이트
    var py = -torsoL * 0.66;
    for (i = -1; i <= 1; i += 2) {
      c.fillStyle = 'rgba(96,48,22,0.38)'; c.beginPath(); c.ellipse(i * hw * 0.44, py + torsoL * 0.035, hw * 0.46, torsoL * 0.085, i * 0.12, 0, Math.PI); c.fill();
      c.fillStyle = 'rgba(255,214,170,0.22)'; c.beginPath(); c.ellipse(i * hw * 0.42, py - torsoL * 0.04, hw * 0.34, torsoL * 0.055, i * 0.1, Math.PI, 6.283); c.fill();
    }
    c.strokeStyle = SHK.line; c.lineWidth = Math.max(1, s * 0.03); c.lineCap = 'round';
    c.beginPath(); c.moveTo(0, py - torsoL * 0.06); c.lineTo(0, -torsoL * 0.16); c.stroke(); // 가운데 선
    // 복근 3줄
    for (i = 0; i < 3; i++) {
      var ay = -torsoL * (0.5 - i * 0.12);
      for (var sd = -1; sd <= 1; sd += 2) {
        c.fillStyle = 'rgba(255,214,170,0.2)'; rrect(c, sd > 0 ? s * 0.015 : -hw * 0.5, ay - torsoL * 0.045, hw * 0.48, torsoL * 0.085, s * 0.04); c.fill();
        c.strokeStyle = 'rgba(92,46,22,0.42)'; c.lineWidth = Math.max(1, s * 0.022); c.beginPath(); c.moveTo(sd * hw * 0.06, ay + torsoL * 0.05); c.lineTo(sd * hw * 0.46, ay + torsoL * 0.04); c.stroke();
      }
    }
    // 옆구리 V선
    c.strokeStyle = SHK.line; c.lineWidth = Math.max(1, s * 0.028);
    for (i = -1; i <= 1; i += 2) { c.beginPath(); c.moveTo(i * hw * 0.78, -torsoL * 0.42); c.quadraticCurveTo(i * hw * 0.62, -torsoL * 0.12, i * hw * 0.2, -s * 0.12); c.stroke(); }
    // 상어 이빨 목걸이
    c.strokeStyle = 'rgba(30,22,16,0.8)'; c.lineWidth = Math.max(1, s * 0.018);
    c.beginPath(); c.moveTo(-hw * 0.7, -torsoL * 0.86); c.quadraticCurveTo(0, -torsoL * 0.62, hw * 0.7, -torsoL * 0.86); c.stroke();
    var tg = c.createLinearGradient(0, -torsoL * 0.76, 0, -torsoL * 0.62); tg.addColorStop(0, '#FFFFFF'); tg.addColorStop(1, '#E6D7B0');
    c.fillStyle = tg; c.beginPath(); c.moveTo(-s * 0.05, -torsoL * 0.745); c.quadraticCurveTo(-s * 0.03, -torsoL * 0.66, 0, -torsoL * 0.6); c.quadraticCurveTo(s * 0.03, -torsoL * 0.66, s * 0.05, -torsoL * 0.745); c.closePath(); c.fill();
    c.restore();
    // 보드 반바지: 허리 아래로 살짝 넓게 퍼져 허벅지 윗부분을 덮어요(몸통 클립 밖)
    var wT = -s * 0.17, wB = s * 0.3, ww = hw * 1.04, wb = hw * 1.22;
    c.save();
    c.beginPath(); c.moveTo(-ww, wT); c.lineTo(ww, wT); c.lineTo(wb, wB); c.quadraticCurveTo(wb * 0.5, wB + s * 0.03, s * 0.02, wB - s * 0.07); c.quadraticCurveTo(-wb * 0.5, wB + s * 0.03, -wb, wB); c.closePath();
    var sg = c.createLinearGradient(-wb * f, 0, wb * f, 0); sg.addColorStop(0, SHK.redLo); sg.addColorStop(0.55, SHK.red); sg.addColorStop(1, SHK.redHi);
    c.fillStyle = sg; c.fill(); c.strokeStyle = 'rgba(40,6,10,0.7)'; c.lineWidth = 1.4; c.stroke();
    c.clip();
    c.fillStyle = '#FFFFFF'; c.globalAlpha = 0.92; c.beginPath(); c.moveTo(f * ww * 0.55, wT); c.lineTo(f * ww * 0.72, wT); c.lineTo(f * wb * 0.86, wB + s * 0.02); c.lineTo(f * wb * 0.66, wB + s * 0.02); c.closePath(); c.fill(); // 옆줄
    c.strokeStyle = 'rgba(255,255,255,0.55)'; c.lineWidth = Math.max(1, s * 0.02); c.globalAlpha = 1; // 파도 무늬
    for (i = 0; i < 2; i++) { var wy = wT + (wB - wT) * (0.45 + i * 0.3), wx = -f * wb * 0.55; c.beginPath(); c.moveTo(wx - s * 0.1, wy); c.quadraticCurveTo(wx - s * 0.05, wy - s * 0.07, wx, wy); c.quadraticCurveTo(wx + s * 0.05, wy + s * 0.05, wx + s * 0.1, wy - s * 0.01); c.stroke(); }
    c.fillStyle = team.glow; c.fillRect(-bodyW, wT, bodyW * 2, s * 0.06); // 팀 색 허리띠
    c.strokeStyle = '#FFF4E0'; c.lineWidth = Math.max(1, s * 0.016); c.beginPath(); c.moveTo(-s * 0.02, wT + s * 0.05); c.lineTo(-s * 0.05, wT + s * 0.14); c.moveTo(s * 0.02, wT + s * 0.05); c.lineTo(s * 0.05, wT + s * 0.14); c.stroke(); // 끈
    c.restore();
    // 윤곽 빛
    c.save(); c.strokeStyle = 'rgba(255,210,160,0.55)'; c.lineWidth = 1.2; rrect(c, -hw, T, bodyW, H, hw); c.stroke(); c.restore();
    rrect(c, -hw, T, bodyW, H, hw); // 번쩍임용 경로
  };
  // 머리(월드 좌표, ang = 몸 기울기)
  Renderer.prototype.drawSharkHead = function (c, hx, hy, r, f, ang, white) {
    c.save(); c.translate(hx, hy); c.rotate(ang);
    // 지느러미 모히칸(머리 뒤에 먼저)
    var fg = c.createLinearGradient(0, -r * 2.1, 0, -r * 0.5); fg.addColorStop(0, SHK.finHi); fg.addColorStop(0.35, SHK.fin); fg.addColorStop(1, '#22303A');
    c.fillStyle = white ? '#FFFFFF' : fg; c.strokeStyle = 'rgba(8,12,22,0.75)'; c.lineWidth = 1.2;
    c.beginPath(); c.moveTo(f * r * 0.45, -r * 0.82); c.quadraticCurveTo(f * r * 0.05, -r * 1.55, -f * r * 0.55, -r * 2.05); c.quadraticCurveTo(-f * r * 0.5, -r * 1.35, -f * r * 0.8, -r * 0.6); c.closePath(); c.fill(); c.stroke();
    // 얼굴
    var hg = c.createRadialGradient(f * r * 0.3, -r * 0.35, r * 0.1, 0, 0, r * 1.05); hg.addColorStop(0, SHK.skinHi); hg.addColorStop(0.6, SHK.skin); hg.addColorStop(1, SHK.skinLo);
    c.fillStyle = white ? '#FFFFFF' : hg; c.beginPath(); c.arc(0, 0, r, 0, 6.3); c.fill(); c.stroke();
    if (!white) {
      // 뒤로 넘긴 짧은 머리
      c.save(); c.scale(f, 1); c.fillStyle = SHK.hair; c.beginPath(); c.arc(0, 0, r * 1.03, -Math.PI * 0.3, Math.PI * 0.72, true); c.quadraticCurveTo(-r * 0.35, r * 0.1, -r * 0.1, -r * 0.35); c.quadraticCurveTo(r * 0.25, -r * 0.62, r * 0.6, -r * 0.82); c.closePath(); c.fill(); c.restore();
      // 선글라스(테 + 청록 반사)
      var gx0 = -f * r * 0.05, gx1 = f * r * 1.0, gy = -r * 0.2;
      c.fillStyle = '#0A1016'; c.beginPath(); c.moveTo(gx0, gy - r * 0.16); c.lineTo(gx1, gy - r * 0.2); c.lineTo(gx1 - f * r * 0.06, gy + r * 0.14); c.quadraticCurveTo(f * r * 0.45, gy + r * 0.24, gx0, gy + r * 0.1); c.closePath(); c.fill();
      var lg = c.createLinearGradient(gx0, gy - r * 0.2, gx1, gy + r * 0.2); lg.addColorStop(0, 'rgba(70,216,224,0)'); lg.addColorStop(0.5, 'rgba(120,240,245,0.75)'); lg.addColorStop(1, 'rgba(70,216,224,0)');
      c.strokeStyle = lg; c.lineWidth = Math.max(1, r * 0.1); c.beginPath(); c.moveTo(f * r * 0.2, gy - r * 0.08); c.lineTo(f * r * 0.8, gy - r * 0.12); c.stroke();
      // 이를 드러낸 웃음
      c.fillStyle = '#FFFFFF'; c.strokeStyle = 'rgba(60,20,10,0.8)'; c.lineWidth = Math.max(0.8, r * 0.06);
      c.beginPath(); c.moveTo(f * r * 0.25, r * 0.38); c.quadraticCurveTo(f * r * 0.6, r * 0.55, f * r * 0.88, r * 0.3); c.lineTo(f * r * 0.8, r * 0.46); c.quadraticCurveTo(f * r * 0.55, r * 0.62, f * r * 0.3, r * 0.48); c.closePath(); c.fill(); c.stroke();
      c.beginPath(); for (var k = 1; k < 5; k++) { var tx = f * r * (0.3 + k * 0.12); c.moveTo(tx, r * (0.42 + 0.06 * Math.sin(k))); c.lineTo(tx, r * 0.54); } c.stroke();
    }
    c.restore();
  };
  // 아우라: back = 발밑을 도는 등지느러미·물결 + 몸 뒤 바다빛, front = 떠오르는 기포
  Renderer.prototype.drawSharkAura = function (x, footY, headY, s, t, dep, layer) {
    if (dep) return;
    var c = this.ctx, i, g0 = this.ground;
    if (layer === 'back') {
      c.save(); c.globalCompositeOperation = 'lighter';
      glow(c, x, (footY + headY) / 2, s * 1.25, SHK.sea, 0.16 + 0.05 * Math.sin(t / 420));
      c.restore();
      var a = t / 900, fx = x + Math.cos(a) * s * 0.85, depth = Math.sin(a), fdir = -Math.sin(a) >= 0 ? 1 : -1;
      if (depth > -0.2) { // 앞쪽 반 바퀴에서만 보이게(몸 뒤로 지나가는 느낌)
        var fy = g0 + s * 0.06 + depth * s * 0.05, fh = s * (0.34 + 0.05 * Math.sin(t / 160)), al = clamp((depth + 0.2) / 0.5, 0, 1);
        c.save(); c.globalAlpha = 0.85 * al;
        c.strokeStyle = 'rgba(200,250,255,0.7)'; c.lineWidth = Math.max(1, s * 0.03);
        for (i = 1; i <= 3; i++) { c.beginPath(); c.moveTo(fx - fdir * s * 0.12 * i, fy - s * 0.01); c.quadraticCurveTo(fx - fdir * s * 0.2 * i, fy + s * 0.03 * i, fx - fdir * s * 0.32 * i, fy + s * 0.01); c.stroke(); }
        var fgr = c.createLinearGradient(fx, fy - fh, fx, fy); fgr.addColorStop(0, SHK.finHi); fgr.addColorStop(0.4, SHK.fin); fgr.addColorStop(1, '#1D2A33');
        c.fillStyle = fgr; c.beginPath(); c.moveTo(fx - fdir * s * 0.16, fy); c.quadraticCurveTo(fx - fdir * s * 0.02, fy - fh * 0.75, fx + fdir * s * 0.07, fy - fh); c.quadraticCurveTo(fx + fdir * s * 0.03, fy - fh * 0.45, fx + fdir * s * 0.13, fy); c.closePath(); c.fill();
        c.restore();
      }
    } else {
      c.save(); c.strokeStyle = 'rgba(205,250,255,0.75)'; c.lineWidth = 1;
      for (i = 0; i < 5; i++) { var u = ((t / 1700) + i / 5) % 1, bx = x + Math.sin(t / 380 + i * 2.1) * s * 0.35 + (i - 2) * s * 0.1, by = footY - u * (footY - headY + s * 0.6); c.globalAlpha = 0.7 * Math.sin(Math.PI * u); c.beginPath(); c.arc(bx, by, s * (0.03 + 0.02 * (i % 3)), 0, 6.3); c.stroke(); }
      c.restore();
    }
  };
  Renderer.prototype.drawCosAura = function (x, footY, hipY, headY, s, t, dep, f, layer) {
    var c = this.ctx, k = dep ? 0.35 : 1, i, g = this.ground, midY = (hipY + headY) / 2, H = g - headY + s * 0.5;
    c.save();
    if (layer === 'back') {
      var pul = 0.75 + 0.25 * Math.sin(t / 90);
      var rg = c.createRadialGradient(x, midY, s * 0.2, x, midY, H * 0.75); rg.addColorStop(0, 'rgba(0,0,0,' + (0.35 * k) + ')'); rg.addColorStop(0.6, 'rgba(10,8,20,' + (0.18 * k) + ')'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg; c.beginPath(); c.ellipse(x, midY, H * 0.5, H * 0.72, 0, 0, 6.283); c.fill(); // 먹빛 후광
      for (i = 0; i < 9; i++) { // 흰·검 물결 혀를 번갈아
        var q = i / 8 - 0.5, fx = x + q * s * 1.25 - f * s * 0.1, hh = H * (0.6 + 0.4 * (1 - Math.abs(q) * 1.7)) * (0.88 + 0.12 * Math.sin(t / 70 + i * 1.9));
        if (i % 2) { c.globalCompositeOperation = 'source-over'; cosRibbon(c, fx, g, s * 0.16, hh, t, i * 1.37, '#05040A', 0.55 * k); }
        else { c.globalCompositeOperation = 'lighter'; cosRibbon(c, fx, g, s * 0.15, hh, t, i * 1.37, '#FFFFFF', 0.32 * k * pul); }
      }
      c.globalCompositeOperation = 'source-over'; // 발밑: 흰 고리와 검은 고리가 엇갈려 빠르게 번져요
      for (i = 0; i < 4; i++) { var u = ((t / 520) + i / 4) % 1, rr = s * (0.6 + 1.3 * u); c.globalAlpha = 0.5 * (1 - u) * k; c.strokeStyle = i % 2 ? '#000000' : '#FFFFFF'; c.lineWidth = Math.max(1, s * 0.07 * (1 - u)); c.beginPath(); c.ellipse(x, g + 1, rr, rr * 0.22, 0, 0, 6.283); c.stroke(); }
    } else {
      for (i = 0; i < 4; i++) { // 몸 둘레를 빠르게 도는 흰·검 띠(앞쪽 반 바퀴만)
        for (var tr = 0; tr < 7; tr++) {
          var ph = t / 260 + i * 1.571 - tr * 0.09; if (Math.cos(ph) <= 0) continue;
          var wx = x + Math.sin(ph) * s * 0.95, wy = midY + Math.sin(ph * 1.6 + i * 2) * s * 0.55;
          c.globalCompositeOperation = i % 2 ? 'source-over' : 'lighter';
          c.globalAlpha = (i % 2 ? 0.6 : 0.75) * (1 - tr / 7) * k; c.fillStyle = i % 2 ? '#000000' : '#FFFFFF';
          c.beginPath(); c.arc(wx, wy, s * 0.06 * (1 - tr / 8), 0, 6.283); c.fill();
        }
      }
      c.globalCompositeOperation = 'lighter'; // 위로 흩날리는 별 부스러기
      for (i = 0; i < 6; i++) { var su = ((t / 900) + i * 0.173) % 1, sx = x + Math.sin(i * 4.1 + t / 400) * s * 0.7, sy = g - H * su; c.globalAlpha = 0.8 * (1 - su) * k; c.fillStyle = '#FFFFFF'; c.beginPath(); c.arc(sx, sy, Math.max(0.8, s * 0.03), 0, 6.283); c.fill(); }
    }
    c.restore();
  };
  Renderer.prototype.drawDokAura = function (x, footY, hipY, headY, s, t, dep, f, layer) {
    var c = this.ctx, k = dep ? 0.35 : 1, i, g = this.ground, midY = (hipY + headY) / 2, H = g - headY + s * 0.4, br = 0.8 + 0.2 * Math.sin(t / 420);
    c.save();
    if (layer === 'back') {
      c.globalCompositeOperation = 'lighter';
      // 후광
      var rg = c.createRadialGradient(x, midY, s * 0.15, x, midY, H * 0.7); rg.addColorStop(0, colorA(DK.wisp, 0.22 * k * br)); rg.addColorStop(0.5, colorA(DK.wispDeep, 0.14 * k)); rg.addColorStop(1, colorA(DK.wispDeep, 0));
      c.fillStyle = rg; c.beginPath(); c.ellipse(x, midY, H * 0.48, H * 0.7, 0, 0, 6.283); c.fill();
      // 불꽃 망토: 발밑에서 머리 위까지 너울대는 불꽃 혀 7개
      for (i = 0; i < 7; i++) {
        var q = i / 6 - 0.5, fx = x + q * s * 1.1 - f * s * 0.12, hh = H * (0.55 + 0.35 * (1 - Math.abs(q) * 1.6)) * (0.9 + 0.1 * Math.sin(t / 150 + i * 1.7));
        dkFlame(c, fx, g - hh * 0.32, hh * 0.3, t, i + 21, [DK.wispDeep, DK.wisp, '#E8FBFF'], 0.24 * k);
      }
      // 단청 법륜(납작한 타원 위에 그린 장식 고리)
      var R1 = s * 0.95, R2 = s * 1.3, py = 0.22;
      c.lineWidth = Math.max(1, s * 0.05); c.strokeStyle = DK.gold; c.globalAlpha = 0.7 * k * br; c.beginPath(); c.ellipse(x, g + 1, R1, R1 * py, 0, 0, 6.283); c.stroke();
      c.lineWidth = Math.max(1, s * 0.03); c.strokeStyle = DK.gold2; c.globalAlpha = 0.55 * k; c.beginPath(); c.ellipse(x, g + 1, R2, R2 * py, 0, 0, 6.283); c.stroke();
      for (i = 0; i < 16; i++) { // 두 고리 사이를 도는 문양(금빛 눈금 + 붉은·푸른 점)
        var an = i * 0.3927 + t / 1800, cx2 = Math.cos(an), sy2 = Math.sin(an), rm = (R1 + R2) / 2, px2 = x + cx2 * rm, py2 = g + 1 + sy2 * rm * py, near = 0.55 + 0.45 * sy2;
        c.globalAlpha = (0.35 + 0.5 * near) * k;
        if (i % 2) { c.fillStyle = i % 4 === 1 ? '#FF4A26' : '#5FD4FF'; c.beginPath(); c.arc(px2, py2, s * 0.035 * (0.7 + 0.5 * near), 0, 6.283); c.fill(); }
        else { c.strokeStyle = DK.gold2; c.lineWidth = 1.2; c.beginPath(); c.moveTo(x + cx2 * R1, g + 1 + sy2 * R1 * py); c.lineTo(x + cx2 * R2, g + 1 + sy2 * R2 * py); c.stroke(); }
      }
      // 2.4초마다 발밑에서 퍼지는 금빛 파동 + 짧은 빛기둥
      var pu = (t % 2400) / 2400;
      if (pu < 0.4) { var pk = pu / 0.4, pr = s * (0.8 + 1.6 * easeOut(pk)); c.globalAlpha = 0.6 * (1 - pk) * k; c.strokeStyle = DK.gold2; c.lineWidth = Math.max(1, s * 0.06 * (1 - pk)); c.beginPath(); c.ellipse(x, g + 1, pr, pr * py, 0, 0, 6.283); c.stroke();
        var pg = c.createLinearGradient(0, g, 0, g - H * 1.1); pg.addColorStop(0, colorA(DK.gold2, 0.35 * (1 - pk) * k)); pg.addColorStop(1, colorA(DK.gold2, 0)); c.globalAlpha = 1; c.fillStyle = pg; c.fillRect(x - s * 0.5 * (1 - pk * 0.5), g - H * 1.1, s * (1 - pk * 0.5), H * 1.1); }
      c.globalCompositeOperation = 'source-over';
    }
    // 몸을 감싸고 도는 도깨비불 3개(꼬리를 끌며): 뒤쪽 반 바퀴는 back, 앞쪽 반 바퀴는 front
    c.globalCompositeOperation = 'lighter';
    for (i = 0; i < 3; i++) {
      var front = Math.cos(t / 900 + i * 2.094) > 0; if (front !== (layer === 'front')) continue;
      for (var tr = 5; tr >= 0; tr--) {
        var ph = t / 900 + i * 2.094 - tr * 0.07, sn = Math.sin(ph), sc = 0.8 + 0.25 * Math.cos(ph);
        var wx = x + sn * s * 1.0, wy = midY + Math.sin(ph * 2 + i) * s * 0.35 - s * 0.22 * i;
        if (tr === 0) dkFlame(c, wx, wy, s * 0.22 * sc, t, i + 7, [DK.wispDeep, DK.wisp, '#FFFFFF'], (front ? 0.95 : 0.6) * k);
        else { c.globalAlpha = 0.28 * (1 - tr / 6) * k; c.fillStyle = DK.wisp; c.beginPath(); c.arc(wx, wy, s * 0.07 * sc * (1 - tr / 7), 0, 6.283); c.fill(); }
      }
    }
    if (layer === 'front') { // 위로 흩날리는 금빛 불씨 + 반짝이는 푸른 별빛
      for (i = 0; i < 9; i++) {
        var u = ((t / 1400 + rnd(i * 5 + 1)) % 1), ex = x + (rnd(i * 3 + 2) - 0.5) * s * 1.3 + Math.sin(t / 300 + i) * s * 0.12, ey = g - u * H * 1.1, gold = i % 3 !== 2;
        c.globalAlpha = 0.75 * k * Math.sin(Math.PI * u); c.fillStyle = gold ? DK.gold2 : DK.wisp2;
        if (gold) { c.beginPath(); c.arc(ex, ey, Math.max(0.8, s * 0.035), 0, 6.283); c.fill(); }
        else { var sz = s * 0.07 * Math.sin(Math.PI * u); c.beginPath(); c.moveTo(ex, ey - sz); c.lineTo(ex + sz * 0.3, ey); c.lineTo(ex, ey + sz); c.lineTo(ex - sz * 0.3, ey); c.closePath(); c.moveTo(ex - sz, ey); c.lineTo(ex, ey + sz * 0.3); c.lineTo(ex + sz, ey); c.lineTo(ex, ey - sz * 0.3); c.closePath(); c.fill(); }
      }
    }
    c.restore();
  };
  Renderer.prototype.drawSpikeSwing = function (p, ax, ay, f, team) {
    var c = this.ctx, s = this.s, d = p.act.d;
    if (p.act.quick && d < -30) d = -30 + (d + 30) * 0.6;
    if (d > -60 && d < 110) {
      // 팔이 실제로 그리는 각도(머리 뒤 → 위 → 앞)를 포즈 키프레임에서 읽어 와서 잔상이 팔과 어긋나지 않게
      var KS = p.act.action === 'serve' ? SERVE_SPIKE_KEYS : SPIKE_KEYS, ka = function (dd) { var Qh = keyPose(KS, dd, 1, 1).Q; return Math.atan2(Qh.hFy, Qh.hFx * f); };
      var a0 = ka(-90), a1 = ka(160);
      if (f > 0) { if (a1 < a0) a1 += 6.283; } else { if (a1 > a0) a1 -= 6.283; }
      var u = clamp((d + 90) / 250, 0, 1), cur = ka(d), cc = cur;
      if (f > 0) { if (cc < a0) cc += 6.283; } else { if (cc > a0) cc -= 6.283; }
      cur = cc;
      var sv = p.act.action === 'serve', dkS = this.isDokS(p.id), fade = d < 40 ? 1 : 1 - (d - 40) / 70, R = s * (sv ? 0.9 : 0.78) * limbK(), steps = 16, col = dkS ? DK.wisp : sv ? SS_COL.mid : p.flash && p.flash.strong ? '#FF6B81' : team.glow;
      // (12/13) 매끈한 초승달: 바깥 호를 따라 점점 두꺼워지는 한 덩어리(가산 합성) + 앞쪽 가장자리에 가는 흰 빛
      c.save(); c.globalCompositeOperation = 'lighter'; steps = 22;
      var OX = [], OY = [], IX = [], IY = [];
      for (var i = 0; i <= steps; i++) {
        var q = i / steps, an = a0 + (cur - a0) * q, th = s * (0.02 + 0.24 * q * q);
        OX.push(ax + Math.cos(an) * (R + th * 0.35)); OY.push(ay + Math.sin(an) * (R + th * 0.35));
        IX.push(ax + Math.cos(an) * (R - th * 0.65)); IY.push(ay + Math.sin(an) * (R - th * 0.65));
      }
      var cg = c.createLinearGradient(OX[0], OY[0], OX[steps], OY[steps]); cg.addColorStop(0, colorA(col, 0)); cg.addColorStop(0.6, colorA(col, 0.45)); cg.addColorStop(1, colorA(col, 0.85));
      c.globalAlpha = fade; c.fillStyle = cg; c.beginPath(); c.moveTo(OX[0], OY[0]);
      for (i = 1; i <= steps; i++) c.lineTo(OX[i], OY[i]);
      for (i = steps; i >= 0; i--) c.lineTo(IX[i], IY[i]);
      c.closePath(); c.fill();
      c.strokeStyle = dkS ? DK.gold2 : '#FFFFFF'; c.lineWidth = 1.3; c.globalAlpha = 0.85 * fade; c.beginPath();
      for (i = Math.floor(steps * 0.45); i <= steps; i++) { if (i === Math.floor(steps * 0.45)) c.moveTo(OX[i], OY[i]); else c.lineTo(OX[i], OY[i]); }
      c.stroke();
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
  // 킬 블록 색: 팀 빛 색(검정·흰색 팀은 회색빛이 약해서 밝은 흰빛으로)
  Renderer.prototype.kbCol = function (k) { var t = this.th[k]; return t.key === 'black' || t.key === 'white' ? '#F2F6FF' : t.glow; };
  // KILL BLOCK 배너
  Renderer.prototype.drawKillBlockText = function (kb, fd) {
    this.banner({ fade: fd, age: kb.age, dur: KB_MS, team: kb.team, title: 'KILL BLOCK', info: this.th[kb.team].label, col: this.kbCol(kb.team) });
  };
  // 팔다리 공용 그리기(서 있는 몸·슬라이딩 몸이 같이 씀). A = 전체 투명도(잔상용)
  /* ---- (12/15 Song) 코스모스 기계식 우주복: 둥근 막대 팔다리 대신 장갑판·관절 디스크·유압 피스톤·무거운 부츠·건틀릿 ---- */
  var MECH = { plate: '#262A33', plate2: '#3B414E', edge: '#6E7789', dark: '#08090C', seam: '#FF2B3A' };
  function mechSeg(c, x0, y0, x1, y1, w0, w1, far, t, sd) { // 끝으로 갈수록 가늘어지는 각진 장갑판 한 마디
    var dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, ch = 0.22;
    var p = [[x0 + nx * w0 * 0.7, y0 + ny * w0 * 0.7], [x0 + dx * ch + nx * w0, y0 + dy * ch + ny * w0], [x1 - dx * ch + nx * w1, y1 - dy * ch + ny * w1], [x1 + nx * w1 * 0.6, y1 + ny * w1 * 0.6],
      [x1 - nx * w1 * 0.6, y1 - ny * w1 * 0.6], [x1 - dx * ch - nx * w1, y1 - dy * ch - ny * w1], [x0 + dx * ch - nx * w0, y0 + dy * ch - ny * w0], [x0 - nx * w0 * 0.7, y0 - ny * w0 * 0.7]];
    var g = c.createLinearGradient(x0 + nx * w0, y0 + ny * w0, x0 - nx * w0, y0 - ny * w0);
    g.addColorStop(0, far ? '#1A1D24' : MECH.plate2); g.addColorStop(0.45, far ? '#111318' : MECH.plate); g.addColorStop(1, MECH.dark);
    c.fillStyle = g; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(p[0][0], p[0][1]); for (var i = 1; i < p.length; i++) c.lineTo(p[i][0], p[i][1]); c.closePath(); c.fill(); c.stroke();
    if (far) return;
    c.strokeStyle = 'rgba(150,160,180,0.55)'; c.lineWidth = 1; c.beginPath(); c.moveTo(p[1][0], p[1][1]); c.lineTo(p[2][0], p[2][1]); c.stroke(); // 모서리 반사
    var mx = x0 + dx * 0.5, my = y0 + dy * 0.5, mw = (w0 + w1) * 0.5;
    c.strokeStyle = 'rgba(0,0,0,0.7)'; c.beginPath(); c.moveTo(mx + nx * mw * 0.95, my + ny * mw * 0.95); c.lineTo(mx - nx * mw * 0.95, my - ny * mw * 0.95); c.stroke(); // 판 이음선
    c.fillStyle = 'rgba(160,170,190,0.6)'; for (var b = -1; b <= 1; b += 2) { c.beginPath(); c.arc(x0 + dx * 0.3 + nx * w0 * 0.55 * b, y0 + dy * 0.3 + ny * w0 * 0.55 * b, Math.max(0.6, w0 * 0.1), 0, 6.3); c.fill(); } // 리벳
    var on = (t + sd * 337) % 2300 < 2000; c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = on ? 'rgba(255,43,58,0.85)' : 'rgba(255,43,58,0.2)'; c.lineWidth = Math.max(1, mw * 0.14);
    c.beginPath(); c.moveTo(x0 + dx * 0.58 - nx * mw * 0.35, y0 + dy * 0.58 - ny * mw * 0.35); c.lineTo(x0 + dx * 0.82 - nx * mw * 0.3, y0 + dy * 0.82 - ny * mw * 0.3); c.stroke(); c.restore(); // 붉은 발광선
  }
  function mechJoint(c, x, y, r, far, t) { // 관절 디스크: 검은 몸체 + 금속 고리 + 가운데 볼트 + 가는 붉은 고리
    c.fillStyle = MECH.dark; c.beginPath(); c.arc(x, y, r, 0, 6.3); c.fill();
    c.strokeStyle = far ? '#2A2E37' : MECH.edge; c.lineWidth = Math.max(1, r * 0.28); c.beginPath(); c.arc(x, y, r * 0.78, 0, 6.3); c.stroke();
    if (far) return;
    c.fillStyle = '#9AA3B5'; c.beginPath(); c.arc(x, y, r * 0.24, 0, 6.3); c.fill();
    c.strokeStyle = 'rgba(255,43,58,0.6)'; c.lineWidth = 1; c.beginPath(); c.arc(x, y, r * 0.5, t / 300, t / 300 + 4); c.stroke();
  }
  function mechPiston(c, x0, y0, x1, y1, off, far) { // 관절을 가로지르는 유압 실린더(굵은 통 + 가는 막대)
    var dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1, nx = -dy / L * off, ny = dx / L * off;
    c.lineCap = 'butt'; c.strokeStyle = far ? '#15171C' : '#4A5160'; c.lineWidth = Math.max(1.5, Math.abs(off) * 0.55); c.beginPath(); c.moveTo(x0 + nx, y0 + ny); c.lineTo(x0 + dx * 0.55 + nx, y0 + dy * 0.55 + ny); c.stroke();
    c.strokeStyle = far ? '#2A2E37' : '#AEB6C6'; c.lineWidth = Math.max(1, Math.abs(off) * 0.22); c.beginPath(); c.moveTo(x0 + dx * 0.5 + nx, y0 + dy * 0.5 + ny); c.lineTo(x1 + nx, y1 + ny); c.stroke(); c.lineCap = 'round';
  }
  Renderer.prototype.mechLeg = function (ax, ay, j, lw, team, far, fdir, A) {
    var c = this.ctx, s = this.s, t = this._mech || 0; c.save(); c.globalAlpha = A * (far ? 0.85 : 1); c.lineJoin = 'round';
    mechSeg(c, ax, ay, j.jx, j.jy, lw * 0.78, lw * 0.6, far, t, 1); // 허벅지
    mechPiston(c, ax, ay, j.ex, j.ey, -fdir * lw * 0.55, far);
    mechSeg(c, j.jx, j.jy, j.ex, j.ey, lw * 0.62, lw * 0.5, far, t, 2); // 정강이
    mechJoint(c, j.jx, j.jy, lw * 0.55, far, t); // 무릎
    if (!far) { c.fillStyle = MECH.plate2; c.strokeStyle = 'rgba(0,0,0,0.85)'; c.lineWidth = 1; c.beginPath(); c.moveTo(j.jx + fdir * lw * 0.35, j.jy - lw * 0.55); c.lineTo(j.jx + fdir * lw * 0.85, j.jy - lw * 0.05); c.lineTo(j.jx + fdir * lw * 0.4, j.jy + lw * 0.5); c.closePath(); c.fill(); c.stroke(); } // 무릎 보호대
    // 부츠: 정강이 방향에 맞춘 묵직한 사다리꼴 + 밑창 + 뒤꿈치 붉은 등
    var sx = j.ex - j.jx, sy = j.ey - j.jy, sl = Math.hypot(sx, sy) || 1, fx = -sy / sl * fdir, fy = sx / sl * fdir; if (sy / sl > 0.5) { fx = fdir; fy = 0; }
    var ux = sx / sl, uy = sy / sl, bw = lw * 0.62, toe = s * 0.2, heel = s * 0.07, bh = s * 0.12;
    var P0 = [j.ex - ux * bh - fx * heel * 0.6, j.ey - uy * bh - fy * heel * 0.6], P1 = [j.ex - ux * bh + fx * bw * 0.6, j.ey - uy * bh + fy * bw * 0.6], P2 = [j.ex + fx * toe, j.ey + fy * toe], P3 = [j.ex + ux * s * 0.04 + fx * toe, j.ey + uy * s * 0.04 + fy * toe], P4 = [j.ex + ux * s * 0.04 - fx * heel, j.ey + uy * s * 0.04 - fy * heel];
    c.fillStyle = far ? '#0E1014' : '#1C1F26'; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(P0[0], P0[1]); c.lineTo(P1[0], P1[1]); c.lineTo(P2[0], P2[1]); c.lineTo(P3[0], P3[1]); c.lineTo(P4[0], P4[1]); c.closePath(); c.fill(); c.stroke();
    if (!far) { c.strokeStyle = '#555D6D'; c.lineWidth = Math.max(1, s * 0.03); c.beginPath(); c.moveTo(P4[0], P4[1]); c.lineTo(P3[0], P3[1]); c.stroke(); c.fillStyle = (t % 1900) < 1500 ? MECH.seam : '#4A0A10'; c.beginPath(); c.arc(P4[0] + fx * s * 0.03 - ux * s * 0.04, P4[1] + fy * s * 0.03 - uy * s * 0.04, Math.max(0.8, s * 0.022), 0, 6.3); c.fill(); }
    c.restore();
  };
  Renderer.prototype.mechArm = function (ax, ay, j, aw, far, A) {
    var c = this.ctx, s = this.s, t = this._mech || 0, f = this._mechF || 1; c.save(); c.globalAlpha = A * (far ? 0.85 : 1); c.lineJoin = 'round';
    mechSeg(c, ax, ay, j.jx, j.jy, aw * 0.75, aw * 0.58, far, t, 3); // 위팔
    mechSeg(c, j.jx, j.jy, j.ex, j.ey, aw * 0.6, aw * 0.85, far, t, 4); // 아래팔(손목 쪽이 두꺼운 건틀릿)
    mechJoint(c, j.jx, j.jy, aw * 0.55, far, t); // 팔꿈치
    // 손: 각진 장갑 주먹
    var hx = j.ex, hy = j.ey, r = Math.max(2, s * 0.085);
    c.fillStyle = far ? '#111318' : '#2A2E37'; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 1; c.beginPath(); c.moveTo(hx - r, hy - r * 0.7); c.lineTo(hx + r * 0.7, hy - r); c.lineTo(hx + r, hy + r * 0.6); c.lineTo(hx - r * 0.6, hy + r); c.closePath(); c.fill(); c.stroke();
    if (!far) { c.strokeStyle = 'rgba(150,160,180,0.5)'; c.beginPath(); c.moveTo(hx - r * 0.4, hy - r * 0.3); c.lineTo(hx + r * 0.5, hy + r * 0.1); c.stroke(); }
    // 어깨 장갑(견갑): 겹친 두 장
    if (!far) { for (var k = 0; k < 2; k++) { var R2 = aw * (1.25 - k * 0.3); c.fillStyle = k ? MECH.plate2 : MECH.plate; c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(ax - f * R2 * 1.1, ay + R2 * 0.3 + k * aw * 0.25); c.quadraticCurveTo(ax - f * R2 * 0.2, ay - R2 * 1.2 + k * aw * 0.3, ax + f * R2 * 1.05, ay - R2 * 0.1 + k * aw * 0.3); c.lineTo(ax + f * R2 * 0.7, ay + R2 * 0.5 + k * aw * 0.25); c.closePath(); c.fill(); c.stroke(); }
      c.strokeStyle = 'rgba(255,43,58,0.7)'; c.lineWidth = 1; c.beginPath(); c.moveTo(ax - f * aw * 0.7, ay - aw * 0.2); c.lineTo(ax + f * aw * 0.4, ay - aw * 0.55); c.stroke(); }
    c.restore();
  };
  Renderer.prototype.limbLeg = function (ax, ay, tx, ty, px, py, team, bodyCol, rimCol, far, fdir, A) {
    var c = this.ctx, s = this.s, L = s * 0.36 * limbK(), j = ik2(ax, ay, tx, ty, L, L, px, py), lw = Math.max(3, s * 0.19);
    if (this._mech != null) return this.mechLeg(ax, ay, j, lw, team, far, fdir, A);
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
    if (this._mech != null) { this.mechArm(ax, ay, j, aw, far, A); return j; }
    c.lineCap = 'round'; c.lineJoin = 'round'; c.globalAlpha = A;
    // 어두운 테두리를 먼저 그려 흰 팀 몸통 위에서도 팔이 또렷하게
    c.strokeStyle = 'rgba(8,12,22,0.75)'; c.lineWidth = aw + 2.2;
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(j.jx, j.jy); c.lineTo(j.ex, j.ey); c.stroke();
    if (this._armSkin) skin = this._armSkin;
    c.strokeStyle = this._armSkin || (far ? '#9AA6BD' : skin); c.lineWidth = aw;
    c.beginPath(); c.moveTo(ax, ay); c.lineTo(j.jx, j.jy); c.lineTo(j.ex, j.ey); c.stroke();
    if (this._armSkin) { c.strokeStyle = this._armBand || DK.gold2; c.lineWidth = Math.max(1, aw * 0.35); c.beginPath(); c.arc(j.ex - (j.ex - j.jx) * 0.25, j.ey - (j.ey - j.jy) * 0.25, aw * 0.55, 0, 6.3); c.stroke(); } // 금팔찌
    c.fillStyle = 'rgba(8,12,22,0.75)'; c.beginPath(); c.arc(j.ex, j.ey, Math.max(2, s * 0.09) + 1.1, 0, 6.3); c.fill();
    c.fillStyle = this._armSkin || (far ? '#9AA6BD' : skin); c.beginPath(); c.arc(j.ex, j.ey, Math.max(2, s * 0.09), 0, 6.3); c.fill();
    c.globalAlpha = 1;
    return j;
  };
  // 뒤쪽 다리는 조금 어둡게(입체감)
  Renderer.prototype.shade = function (hex) {
    var m = /^#([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return hex;
    var n = parseInt(m[1], 16), k = 0.72;
    return 'rgb(' + Math.round((n >> 16) * k) + ',' + Math.round(((n >> 8) & 255) * k) + ',' + Math.round((n & 255) * k) + ')';
  };
  root.CourtReplay = { Replay: Replay, Renderer: Renderer, teamTheme: teamTheme, relabel: relabel, TEAM_THEMES: TEAM_THEMES, setFx: function (v) { FX_V3 = !!v; } /* 미리보기 비교용 */,
    // (v27) 연출 확장(cosmic-fx.js)이 같은 그리기 도구를 써요
    _fx: { glow: glow, taper: taper, spark4: spark4, gRing: gRing, ray: ray, bolt: bolt, rnd: rnd, smooth: smooth, easeOut: easeOut, clamp: clamp, colorA: colorA, font: font, spaced: spaced, tagText: tagText, lastIdx: lastIdx, SK_PAL: SK_PAL, G: G } };
})(window);
