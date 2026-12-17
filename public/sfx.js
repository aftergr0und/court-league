// 코트 리그 효과음(SFX) v3: 프루티거 에어로 테마
// 반짝이는 유리 차임·물방울·버블·맑은 잔향(에어로) + 아주 묵직한 타격(저음 킥·클릭·실제 타격 음원·포화).
// 속공 = 번개처럼 쏟아지는 유리 글리산도 + 전기 '지직', 오픈 스파이크 = 저음 폭발 + 버블·차임이 터져 흩어짐.
// 음원 출처·라이선스: public/sfx/CREDITS.txt. 차임·버블·킥은 Web Audio로 직접 합성해요.
// 사용법: CourtSfx.tick(replay, 이전 시각, 지금 시각) 을 매 프레임 부르면 그 사이 장면의 소리를 냅니다(화면 연출만, 판정과 무관).
(function (root) {
  'use strict';
  var KEY = 'court-sfx', ctx = null, master, snap, punch, verb, noiseBuf, bufs = {}, loading = false, crowd = null;
  var on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch (e) {}

  var FILES = ['hit_spike_0', 'hit_spike_1', 'hit_spike_2', 'hit_med_0', 'hit_med_1', 'hit_med_2', 'hit_soft_0', 'hit_soft_1',
    'touch_0', 'touch_1', 'floor_0', 'floor_1', 'block_0', 'block_1',
    'cheer_big', 'cheer_soft', 'glass_0', 'glass_1', 'glass_2', 'shatter_0', 'shatter_1', 'bell_0', 'bell_1'];
  // 밝은 E장조 5음 음계(에어로 느낌의 맑은 차임)
  var N = [659, 740, 831, 988, 1109, 1319, 1480, 1661, 1976, 2217, 2637];

  function audio() {
    if (ctx) return ctx;
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12; comp.knee.value = 4; comp.ratio.value = 6; comp.attack.value = 0.001; comp.release.value = 0.12;
    master = ctx.createGain(); master.gain.value = 0.85; master.connect(comp);
    var lim = ctx.createWaveShaper(), lc = new Float32Array(2048);
    for (var q = 0; q < 2048; q++) { var v = q / 1023.5 - 1, m = Math.abs(v); lc[q] = m < 0.7 ? v : (v < 0 ? -1 : 1) * (0.7 + 0.25 * Math.tanh((m - 0.7) / 0.25)); }
    lim.curve = lc; comp.connect(lim); lim.connect(ctx.destination);
    snap = ctx.createGain(); snap.gain.value = 0.42; snap.connect(lim); // 타격 첫머리는 컴프레서를 거치지 않고 얹어 또렷하게(상한은 리미터가 지켜요)
    // 타격 전용 버스: 살짝 찌그러뜨려(포화) 더 단단하고 크게
    var sh = ctx.createWaveShaper(), curve = new Float32Array(1024);
    for (var i = 0; i < 1024; i++) { var x = i / 511.5 - 1; curve[i] = Math.tanh(2.2 * x) / Math.tanh(2.2); }
    sh.curve = curve; punch = ctx.createGain(); punch.gain.value = 1; punch.connect(sh); sh.connect(master);
    // 맑은 잔향(에어로의 '공기감'): 밝은 노이즈가 2초쯤 사라지는 잔향
    var len = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (var ch = 0; ch < 2; ch++) { var d = ir.getChannelData(ch); for (var j = 0; j < len; j++) d[j] = (Math.random() * 2 - 1) * Math.pow(1 - j / len, 3.2); }
    var cv = ctx.createConvolver(), hp = ctx.createBiquadFilter(); cv.buffer = ir; hp.type = 'highpass'; hp.frequency.value = 600;
    verb = ctx.createGain(); verb.gain.value = 0.45; verb.connect(hp); hp.connect(cv); cv.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    var nd = noiseBuf.getChannelData(0); for (var k = 0; k < nd.length; k++) nd[k] = Math.random() * 2 - 1;
    return ctx;
  }
  function load() {
    if (loading || !ctx) return; loading = true;
    FILES.forEach(function (n) {
      fetch('/sfx/' + n + '.wav').then(function (r) { return r.arrayBuffer(); })
        .then(function (ab) { return new Promise(function (ok, no) { ctx.decodeAudioData(ab, ok, no); }); })
        .then(function (b) { bufs[n] = b; }).catch(function () {});
    });
  }
  // 휴대폰에서 소리가 안 나던 원인과 해결:
  //  1) 터치의 pointerdown 은 브라우저가 '사용자 동작'으로 쳐주지 않아(안드로이드 크롬·iOS 사파리) 오디오를 깨울 수 없었어요.
  //     → touchend·click·pointerup 에서도 깨우고, 그 순간 무음 한 조각을 재생해 확실히 열어요(iOS 방식).
  //  2) 아이폰 무음 스위치가 켜져 있으면 Web Audio가 꺼져요. → iOS 17 이상은 audioSession 을 'playback' 으로 바꿔 무음 모드에서도 들리게.
  //  3) 앱을 내렸다 오면 'interrupted' 상태가 돼요. → 다시 보일 때와 다음 터치 때 다시 깨워요.
  function unlock() {
    var a = audio(); if (!a) return;
    try { if (root.navigator && navigator.audioSession && navigator.audioSession.type !== 'playback') navigator.audioSession.type = 'playback'; } catch (e) {}
    if (a.state !== 'running') { try { var r = a.resume(); if (r && r.catch) r.catch(function () {}); } catch (e) {} }
    try { var b = a.createBuffer(1, 1, 22050), src = a.createBufferSource(); src.buffer = b; src.connect(a.destination); src.start(0); } catch (e) {}
    if (on) load();
  }
  if (root.addEventListener) {
    ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'click', 'keydown'].forEach(function (ev) { root.addEventListener(ev, unlock, { capture: true, passive: true }); });
    if (root.document) document.addEventListener('visibilitychange', function () { if (!document.hidden && ctx && ctx.state !== 'running') { try { ctx.resume(); } catch (e) {} } });
  }

  // ---- 재료 ----
  function out(node, dry, wet) { var g = ctx.createGain(); g.gain.value = dry; node.connect(g); g.connect(master); if (wet) { var w = ctx.createGain(); w.gain.value = wet; node.connect(w); w.connect(verb); } }
  // 음원(묶음 이름이면 무작위 하나). bus: punch | master, wet: 잔향 양
  function smp(t, name, vol, rate, opt) {
    opt = opt || {};
    var b = bufs[name];
    if (!b) { var c = []; for (var i = 0; i < 4; i++) if (bufs[name + '_' + i]) c.push(bufs[name + '_' + i]); b = c[Math.floor(Math.random() * c.length)]; }
    if (!b) return null;
    var s = ctx.createBufferSource(), g = ctx.createGain();
    s.buffer = b; s.playbackRate.value = (rate || 1) * (0.97 + Math.random() * 0.06);
    g.gain.value = vol;
    if (opt.dur) { g.gain.setValueAtTime(vol, t + opt.dur * 0.6); g.gain.linearRampToValueAtTime(0.0001, t + opt.dur); }
    s.connect(g); g.connect(opt.punch ? punch : master);
    if (opt.wet) { var w = ctx.createGain(); w.gain.value = opt.wet; g.connect(w); w.connect(verb); }
    s.start(t); if (opt.dur) s.stop(t + opt.dur + 0.02);
    return { s: s, g: g };
  }
  // 저음 킥: 타격감의 핵심. power 0~1
  function kick(t, power, low) {
    var o = ctx.createOscillator(), g = ctx.createGain(), f0 = (low ? 140 : 190) + 70 * power, d = 0.22 + 0.25 * power;
    o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.09 + 0.08 * power);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9 + 0.6 * power, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(punch); o.start(t); o.stop(t + d + 0.02);
    noise(t, 0.008 + 0.006 * power, 0.7 + 0.3 * power, 'highpass', 4200, 0.7, punch); // '탁' 클릭
  }
  function noise(t, dur, vol, ftype, f, q, bus) {
    var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; fl.type = ftype; fl.frequency.value = f; fl.Q.value = q || 1;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(bus || master); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  // ---- 타격 공통 3층: 딱(트랜지언트 클릭) + 퍽(사인 저음이 뚝 떨어지는 몸통) + 찰(짧은 노이즈 슬랩) ----
  //   k = 공 속도 0~1(빠를수록 크고 높고 길게). 같은 타격도 장면 시각으로 살짝 다르게 들려요(±5%).
  function seed(tm) { var x = Math.sin((tm || 0) * 12.9898 + 78.233) * 43758.5453; return x - Math.floor(x); }
  function spd(kmh, lo, span) { return Math.max(0, Math.min(1, ((kmh == null ? lo + span / 2 : kmh) - lo) / span)); }
  function burst(t, dur, vol, ftype, f, q, off) {
    var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; fl.type = ftype; fl.frequency.value = f; fl.Q.value = q;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); g.connect(master); g.connect(snap); s.start(t, off); s.stop(t + dur + 0.02);
  }
  function tone(t, type, f0, f1, sweep, vol, atk, dur, bus) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || master); g.connect(snap); o.start(t); o.stop(t + dur + 0.02);
  }
  // p: { f0, f1: 몸통 음 높이(Hz), d: 몸통 길이, body: 몸통 음량, slap: 노이즈 중심(Hz), sd: 슬랩 길이, sv: 슬랩 음량, click: 클릭 음량 }. 돌려주는 값 = 이번 타격의 음높이 배율
  function hit(t, tm, p) {
    var h = seed(tm), v = 0.95 + 0.1 * h;
    burst(t, 0.007, p.click, 'highpass', 3800 * v, 0.7, h * 0.4);
    tone(t, 'triangle', 2600 * v, 900 * v, 0.012, p.click * 0.45, 0.001, 0.018);
    tone(t, 'sine', p.f0 * v, p.f1 * v, p.d * 0.55, p.body, 0.002, p.d, punch);
    burst(t + 0.001, p.sd, p.sv, 'bandpass', p.slap * v, 0.9, 0.45 * (1 - h));
    return v;
  }

  // 유리 차임(FM 벨): 반짝이고 맑은 '띵'
  function bell(t, f, vol, dur, wet) {
    dur = dur || 0.9;
    var c = ctx.createOscillator(), m = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    c.type = 'sine'; c.frequency.value = f; m.type = 'sine'; m.frequency.value = f * 3.5;
    mg.gain.setValueAtTime(f * 1.6, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.5);
    m.connect(mg); mg.connect(c.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    c.connect(g); out(g, 0.7, wet == null ? 0.6 : wet);
    c.start(t); m.start(t); c.stop(t + dur + 0.02); m.stop(t + dur + 0.02);
  }
  // 물방울/버블 '뽁': 사인파가 빠르게 올라가는 소리
  function bubble(t, f, vol, up) {
    var o = ctx.createOscillator(), g = ctx.createGain(), d = 0.07 + Math.random() * 0.03;
    o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * (up || 2.4), t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.03);
    o.connect(g); out(g, 0.8, 0.35); o.start(t); o.stop(t + d + 0.05);
  }
  // 버블이 보글보글 흩어짐
  function fizz(t, n, vol, span, lo) {
    for (var i = 0; i < n; i++) bubble(t + Math.random() * span, (lo || 700) + Math.random() * 1600, vol * (0.5 + Math.random() * 0.5));
  }
  // 위로 쏟아지는 유리 글리산도(번개처럼 빠르게)
  function gliss(t, n, vol, step, from) {
    for (var i = 0; i < n; i++) bell(t + i * (step || 0.022), N[Math.min(N.length - 1, (from || 0) + i)], vol * (1 - i / (n + 3)), 0.45, 0.5);
  }
  function chord(t, idx, vol, dur, roll) { idx.forEach(function (k, i) { bell(t + i * (roll || 0), N[k], vol, dur, 0.8); }); }
  function cheer(t, name, vol, dur) {
    if (crowd) { try { crowd.g.gain.cancelScheduledValues(t); crowd.g.gain.setValueAtTime(crowd.g.gain.value, t); crowd.g.gain.linearRampToValueAtTime(0.0001, t + 0.15); crowd.s.stop(t + 0.2); } catch (e) {} }
    crowd = smp(t, name, vol, 1, { dur: dur });
  }
  // 강한 타격 순간 관중 소리를 잠깐 눌렀다 되살려 타격음이 더 튀어나오게(덕킹)
  function duck(t) { if (!crowd) return; try { var g = crowd.g.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(g.value * 0.25, t + 0.01); g.linearRampToValueAtTime(g.value, t + 0.35); } catch (e) {} }
  function whistle(t, long) {
    var d = long ? 0.75 : 0.42, g = ctx.createGain(), am = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
    lfo.frequency.value = 32; lg.gain.value = 0.45; lfo.connect(lg); lg.connect(am.gain); am.gain.value = 0.55;
    [2780, 2860].forEach(function (f) { var o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f * 0.96, t); o.frequency.linearRampToValueAtTime(f, t + 0.04); o.connect(am); o.start(t); o.stop(t + d + 0.03); });
    am.connect(g); out(g, 1, 0.3);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.025);
    g.gain.setValueAtTime(0.15, t + d - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    lfo.start(t); lfo.stop(t + d + 0.03);
  }
  // 공기처럼 차오르는 '쉬이익'(에어로 패드 느낌)
  function airSwell(t, dur, vol) {
    var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; fl.type = 'bandpass'; fl.Q.value = 3;
    fl.frequency.setValueAtTime(500, t); fl.frequency.exponentialRampToValueAtTime(5000, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + dur * 0.85); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl); fl.connect(g); out(g, 1, 0.5); s.start(t); s.stop(t + dur + 0.02);
  }

  // 맑은 폭발: 거친 노이즈 없이, 깊게 떨어지는 저음 + 부드럽게 걸러진 '훅' 공기 + 위로 퍼지는 반짝임
  function cleanBoom(t, p, big) {
    var o = ctx.createOscillator(), g = ctx.createGain(), d = 0.45 + 0.5 * p + (big ? 0.5 : 0);
    o.type = 'sine'; o.frequency.setValueAtTime(big ? 110 : 150, t); o.frequency.exponentialRampToValueAtTime(30, t + d * 0.7);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime((big ? 1.2 : 0.7) + 0.4 * p, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(punch); o.start(t); o.stop(t + d + 0.02);
    var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), ng = ctx.createGain(), nd = 0.3 + 0.3 * p + (big ? 0.3 : 0);
    s.buffer = noiseBuf; fl.type = 'lowpass'; fl.Q.value = 0.5;
    fl.frequency.setValueAtTime(1800 + 1500 * p, t); fl.frequency.exponentialRampToValueAtTime(140, t + nd);
    ng.gain.setValueAtTime(0.0001, t); ng.gain.exponentialRampToValueAtTime(0.35 + 0.35 * p, t + 0.01); ng.gain.exponentialRampToValueAtTime(0.0001, t + nd);
    s.connect(fl); fl.connect(ng); out(ng, 1, 0.4); s.start(t); s.stop(t + nd + 0.02);
    // 위로 번지는 맑은 '쉬잉'(공기가 퍼지는 느낌)
    var sw = ctx.createOscillator(), sg = ctx.createGain();
    sw.type = 'sine'; sw.frequency.setValueAtTime(700, t + 0.02); sw.frequency.exponentialRampToValueAtTime(2600 + 1200 * p, t + 0.35);
    sg.gain.setValueAtTime(0.0001, t + 0.02); sg.gain.exponentialRampToValueAtTime(0.05 + 0.05 * p, t + 0.06); sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    sw.connect(sg); out(sg, 0.6, 0.9); sw.start(t + 0.02); sw.stop(t + 0.45);
  }
  // 맑은 전기: 노이즈 대신 순수한 고음 '찡'들이 빠르게 튀고, 떨리는 사인 '지잉'이 내려가며 사라짐
  function zing(t, f, vol) {
    var o = ctx.createOscillator(), g = ctx.createGain(), pn = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.45, t + 0.035);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    o.connect(g); if (pn) { pn.pan.value = Math.random() * 1.4 - 0.7; g.connect(pn); out(pn, 0.9, 0.35); } else out(g, 0.9, 0.35);
    o.start(t); o.stop(t + 0.08);
  }
  function cleanZap(t, p) {
    var n = 4 + Math.round(p * 5);
    for (var i = 0; i < n; i++) zing(t + i * 0.02 + Math.random() * 0.012, 3200 + Math.random() * 2600, (0.16 + 0.12 * p) * (1 - i / (n + 2)));
    var o = ctx.createOscillator(), lfo = ctx.createOscillator(), lg = ctx.createGain(), am = ctx.createGain(), g = ctx.createGain(), d = 0.3 + 0.2 * p;
    o.type = 'sine'; o.frequency.setValueAtTime(2400, t); o.frequency.exponentialRampToValueAtTime(520, t + d);
    lfo.frequency.value = 55; lg.gain.value = 0.5; am.gain.value = 0.5; lfo.connect(lg); lg.connect(am.gain);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12 + 0.1 * p, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(am); am.connect(g); out(g, 0.9, 0.4); o.start(t); lfo.start(t); o.stop(t + d + 0.02); lfo.stop(t + d + 0.02);
  }

  // ---- 장면별 소리 ----
  var S = {
    serve: function (t, e) {
      var p = spd(e.kmh, 40, 90), v;
      if (e.serveType === 'spike') {
        duck(t);
        v = hit(t, e.t, { f0: 180 + 70 * p, f1: 46, d: 0.13 + 0.07 * p, body: 0.55 + 0.25 * p, slap: 2100 + 1100 * p, sd: 0.045, sv: 0.6 + 0.3 * p, click: 0.6 + 0.3 * p });
        smp(t, 'hit_spike', 0.6 + 0.3 * p, (1.1 - 0.12 * p) * v, { punch: 1 });
      } else if (e.serveType === 'float') {
        v = hit(t, e.t, { f0: 160 + 40 * p, f1: 70, d: 0.09, body: 0.4, slap: 1500 + 500 * p, sd: 0.035, sv: 0.45, click: 0.4 });
        smp(t, 'hit_med', 0.55, 1.12 * v, { punch: 1 });
      } else {
        v = hit(t, e.t, { f0: 150, f1: 75, d: 0.08, body: 0.3, slap: 1300, sd: 0.03, sv: 0.32, click: 0.28 });
        smp(t, 'hit_med', 0.45, 1.2 * v, { punch: 1 });
      }
    },
    // 리시브: 팔뚝에 '턱' 감기는 낮은 슬랩. 들어온 공이 빠를수록 무겁게
    receive: function (t, e) {
      var p = spd(e.speed == null ? null : e.speed * 3.6, 30, 90);
      var v = hit(t, e.t, { f0: 125 + 55 * p, f1: 55, d: 0.08 + 0.09 * p, body: 0.35 + 0.35 * p, slap: 850 + 450 * p, sd: 0.04 + 0.02 * p, sv: 0.4 + 0.4 * p, click: 0.2 + 0.4 * p });
      smp(t, 'hit_soft', 0.45 + 0.35 * p, (1.15 - 0.2 * p) * v, { punch: 1 });
      if (e.grade === 'perfect') bell(t + 0.04, N[7], 0.07, 0.45);
    },
    set: function (t, e) {
      // 토스: 쨍한 음 없이 가벼운 '휘익'(공이 떠오르는 바람 소리) + 아주 작은 손끝 '톡'. 속공 토스는 더 짧고 빠르게
      var q = !!e.quick, d = q ? 0.16 : 0.26, s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf; fl.type = 'bandpass'; fl.Q.value = 1.6;
      fl.frequency.setValueAtTime(q ? 900 : 600, t); fl.frequency.exponentialRampToValueAtTime(q ? 3200 : 2200, t + d * 0.7);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.22, t + d * 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      s.connect(fl); fl.connect(g); out(g, 1, 0.15); s.start(t, Math.random() * 0.5); s.stop(t + d + 0.02);
      smp(t, 'touch', 0.25, 1.25);
    },
    soft: function (t, e) { var v = hit(t, e.t, { f0: 190, f1: 110, d: 0.05, body: 0.14, slap: 1500, sd: 0.02, sv: 0.18, click: 0.14 }); smp(t, 'touch', 0.45, v); },
    // 스파이크: '딱-퍽-찰' 한 덩어리(차임·버블·화음 없이 또렷하게). 구속이 빠를수록 크고 날카롭고 깊게
    spike: function (t, e) {
      var p = spd(e.kmh, 40, 100);
      duck(t);
      var v = hit(t, e.t, { f0: 185 + 85 * p, f1: 42, d: 0.12 + 0.11 * p, body: 0.6 + 0.35 * p, slap: 2200 + 1500 * p, sd: 0.04 + 0.02 * p, sv: 0.7 + 0.35 * p, click: 0.7 + 0.35 * p });
      smp(t, 'hit_spike', 0.75 + 0.25 * p, (1.1 - 0.16 * p) * v, { punch: 1 });
      if (e.quick) { zing(t + 0.004, 4800 * v, 0.14); zing(t + 0.028, 3900 * v, 0.1); } // 속공: 짧은 전기 '찌직'
      if (e.strong) tone(t + 0.012, 'sine', 95 * v, 34, 0.16, 0.6, 0.004, 0.26, punch);
    },
    // 킬 블록: 손바닥 벽에 '쾅' — 낮고 단단한 타격 두 겹 + 짧게 깨지는 소리 + 함성
    stuff: function (t, e) {
      duck(t);
      var v = hit(t, e.t, { f0: 210, f1: 40, d: 0.22, body: 0.9, slap: 1300, sd: 0.07, sv: 1, click: 1 });
      tone(t + 0.022, 'sine', 135 * v, 36, 0.12, 0.85, 0.003, 0.24, punch);
      smp(t, 'block', 0.9, 0.9 * v, { punch: 1 }); smp(t + 0.01, 'shatter', 0.35, 1.1, { wet: 0.4 });
      cheer(t + 0.15, 'cheer_big', 0.5, 2.4);
    },
    blockTouch: function (t, e) {
      var v = hit(t, e.t, { f0: 170, f1: 70, d: 0.09, body: 0.55, slap: 1650, sd: 0.045, sv: 0.7, click: 0.6 });
      smp(t, 'block', 0.4, 1.15 * v, { punch: 1 });
    },
    // SUPER DIG·SAVE: 묵직하게 받아 내고 물방울이 튀며 '성공' 차임이 올라가요
    dig: function (t, e) {
      duck(t);
      var p = spd(e.kmh, 60, 90), v = hit(t, e.t, { f0: 170 + 50 * p, f1: 40, d: 0.18 + 0.06 * p, body: 0.75, slap: 1100 + 400 * p, sd: 0.07, sv: 0.85, click: 0.75 });
      smp(t, 'hit_soft', 1, 0.85 * v, { punch: 1 });
      gliss(t + 0.11, 4, 0.08, 0.05, e.save ? 3 : 1); // 성공 차임은 타격음 뒤에
      if (e.save) smp(t + 0.11, 'bell', 0.3, 1.5, { wet: 0.8 });
      cheer(t + 0.14, 'cheer_soft', 0.4, 1.8);
    },
    // 스파이크가 바닥에 꽂힘: 마룻바닥 '쾅' — 가장 깊은 몸통 + 나무 바닥 음원 + 날카로운 클릭
    spikeFloor: function (t, e) {
      var p = e.p == null ? 0.5 : e.p;
      duck(t);
      var v = hit(t, e.t, { f0: 200 + 90 * p, f1: 36, d: 0.17 + 0.12 * p, body: 0.7 + 0.3 * p, slap: 1250 + 700 * p, sd: 0.06 + 0.03 * p, sv: 0.75 + 0.3 * p, click: 0.75 + 0.3 * p });
      smp(t, 'floor', 0.9 + 0.3 * p, (0.98 - 0.16 * p) * v, { punch: 1 });
      tone(t + 0.018, 'sine', 125 * v, 38, 0.1, 0.5 + 0.3 * p, 0.003, 0.18 + 0.06 * p, punch); // 바닥이 한 번 더 '쿵'
    },
    // 캐논 스파이크 컷신(약 2초): 낮은 울림이 깔리고 기 모으는 소리가 쭉 차오름 + 유리 차임이 빨라지며 올라감
    cannonPre: function (t) {
      duck(t);
      var D = 1.9, o = ctx.createOscillator(), g = ctx.createGain(), o2 = ctx.createOscillator(), g2 = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(48, t); o.frequency.linearRampToValueAtTime(70, t + D);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.3); g.gain.setValueAtTime(0.5, t + D - 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + D);
      o.connect(g); g.connect(punch); o.start(t); o.stop(t + D + 0.02);
      o2.type = 'triangle'; o2.frequency.setValueAtTime(220, t + 0.2); o2.frequency.exponentialRampToValueAtTime(1760, t + D);
      g2.gain.setValueAtTime(0.0001, t + 0.2); g2.gain.exponentialRampToValueAtTime(0.13, t + D - 0.05); g2.gain.exponentialRampToValueAtTime(0.0001, t + D + 0.02);
      o2.connect(g2); out(g2, 1, 0.5); o2.start(t + 0.2); o2.stop(t + D + 0.05);
      kick(t, 0.7, true); smp(t, 'bell', 0.35, 0.8, { wet: 0.9 });
      for (var i = 0; i < 12; i++) { var tt = t + 0.25 + 1.55 * (1 - Math.pow(1 - i / 12, 1.6)); bell(tt, N[Math.min(10, i)], 0.07 + 0.006 * i, 0.4, 0.6); }
      airSwell(t + D - 0.5, 0.5, 0.3);
    },
    // 캐논 타격: 대포 '콰앙' — 킥 네 겹 + 큰 맑은 폭발 두 번 + 깨지는 유리 + 큰 화음
    cannonHit: function (t) {
      duck(t);
      kick(t, 1); kick(t + 0.01, 1, true); kick(t + 0.04, 1, true); kick(t + 0.09, 0.8, true);
      cleanBoom(t, 1, true); cleanBoom(t + 0.05, 1, true);
      smp(t, 'hit_spike', 1, 0.75, { punch: 1 }); smp(t, 'block', 0.7, 0.6, { punch: 1 }); smp(t + 0.01, 'shatter', 0.7, 0.8, { wet: 0.8 });
      fizz(t + 0.03, 14, 0.2, 0.5, 400); chord(t + 0.05, [0, 2, 4, 7, 9], 0.14, 2.2, 0.025);
      cheer(t + 0.15, 'cheer_big', 0.7, 2.8);
    },
    // 파괴자 타격: 캐논보다 더 무겁게 — 킥 다섯 겹 + 폭발 세 번 + 유리가 두 번 깨짐
    blasterHit: function (t) {
      duck(t);
      for (var i = 0; i < 5; i++) kick(t + i * 0.025, 1, i > 0);
      cleanBoom(t, 1, true); cleanBoom(t + 0.04, 1, true); cleanBoom(t + 0.12, 0.8, true);
      smp(t, 'hit_spike', 1, 0.6, { punch: 1 }); smp(t, 'block', 0.9, 0.5, { punch: 1 }); smp(t + 0.01, 'shatter', 0.8, 0.7, { wet: 0.8 }); smp(t + 0.12, 'shatter', 0.5, 0.9, { wet: 0.9 });
      fizz(t + 0.03, 18, 0.2, 0.6, 300); chord(t + 0.06, [0, 3, 5, 7], 0.13, 2, 0.02);
      cheer(t + 0.15, 'cheer_big', 0.75, 2.8);
    },
    // 스나이퍼: 조용해지고 심장박동 + 조준 '삑' 소리가 점점 빨라지다 고정음
    sniperPre: function (t) {
      duck(t); kick(t, 0.5, true); kick(t + 0.7, 0.55, true); kick(t + 1.3, 0.6, true);
      for (var i = 0; i < 10; i++) { var tt = t + 0.2 + 1.5 * (1 - Math.pow(1 - i / 10, 1.8)); zing(tt, 2400, 0.08); }
      bell(t + 1.82, 1975, 0.12, 0.3, 0.3); bell(t + 1.82, 2637, 0.08, 0.3, 0.3);
    },
    // 스나이퍼 타격: 짧고 날카로운 '탕!' + 맑은 메아리
    sniperHit: function (t) {
      duck(t); kick(t, 1); noise(t, 0.05, 0.9, 'highpass', 2500, 0.8, punch); noise(t, 0.25, 0.35, 'bandpass', 900, 1.5);
      zing(t + 0.005, 5200, 0.25); zing(t + 0.02, 4200, 0.2); cleanBoom(t, 0.6, false);
      smp(t, 'hit_spike', 0.9, 1.1, { punch: 1 }); bell(t + 0.05, 1568, 0.12, 1.4, 0.95); chord(t + 0.1, [4, 7, 9], 0.1, 1.6, 0.03);
      cheer(t + 0.15, 'cheer_big', 0.6, 2.4);
    },
    // 수비 컷신(순발력·안정감): 공기가 차오르고 맑은 종이 오르다가 → 받는 순간 방패 '팅!' + 반짝임
    guardPre: function (t) {
      duck(t); airSwell(t + 0.1, 1.8, 0.25);
      for (var i = 0; i < 8; i++) bell(t + 0.2 + i * 0.2, N[2 + i % 8], 0.06, 0.5, 0.8);
      kick(t + 1.5, 0.4, true);
    },
    guardHit: function (t) {
      duck(t); kick(t, 0.7, true); smp(t, 'touch', 1, 0.9, { punch: 1 }); smp(t + 0.01, 'glass', 0.7, 1.1, { wet: 0.8 });
      bell(t, 1319, 0.16, 1.4, 0.9); gliss(t + 0.03, 7, 0.12, 0.025, 4); chord(t + 0.08, [2, 4, 7], 0.11, 1.6, 0.03);
      cheer(t + 0.12, 'cheer_soft', 0.6, 2);
    },
    // 컷신 득점 확정 순간: 쾅 + 밝은 화음 + 큰 함성
    cutFin: function (t) {
      duck(t); kick(t, 0.9); cleanBoom(t, 0.7, false); chord(t + 0.02, [5, 7, 9, 10], 0.12, 1.8, 0.03); cheer(t + 0.05, 'cheer_big', 0.8, 3);
    },
    // 서브 마스터 컷신: 반짝이는 하프 글리산도가 위로 휘몰아치고 심장박동 같은 저음 두 번 → 타격 '쾅' + 유리 종
    masterPre: function (t) {
      duck(t); kick(t, 0.6, true); kick(t + 0.9, 0.7, true);
      smp(t, 'bell', 0.3, 1.2, { wet: 0.9 });
      for (var i = 0; i < 16; i++) { var tt = t + 0.15 + 1.6 * (i / 16); bell(tt, N[i % 11], 0.06 + 0.004 * i, 0.35, 0.7); }
      var o = ctx.createOscillator(), g = ctx.createGain(), D = 1.9;
      o.type = 'sine'; o.frequency.setValueAtTime(330, t + 0.3); o.frequency.exponentialRampToValueAtTime(2640, t + D);
      g.gain.setValueAtTime(0.0001, t + 0.3); g.gain.exponentialRampToValueAtTime(0.1, t + D - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + D + 0.02);
      o.connect(g); out(g, 1, 0.6); o.start(t + 0.3); o.stop(t + D + 0.05);
      airSwell(t + D - 0.6, 0.6, 0.3);
    },
    masterHit: function (t) {
      duck(t); kick(t, 1); kick(t + 0.015, 1, true); kick(t + 0.06, 0.8, true);
      cleanBoom(t, 1, true); smp(t, 'hit_spike', 1, 0.85, { punch: 1 }); smp(t + 0.01, 'shatter', 0.6, 1.1, { wet: 0.8 }); smp(t + 0.02, 'bell', 0.5, 1.4, { wet: 0.9 });
      gliss(t + 0.03, 8, 0.14, 0.02, 3); chord(t + 0.1, [1, 3, 5, 8], 0.13, 2, 0.03);
    },
    // SMASH(초강력 스파이크 착지) 직전: 공기가 빨려 들어가듯 차오름
    smashPre: function (t) { airSwell(t, 0.3, 0.22); },
    // SMASH 착지: 겹겹이 쌓은 킥 + 맑은 큰 폭발 + 깨지는 유리 + 낮은 울림 + 큰 화음과 함성
    smash: function (t) {
      duck(t);
      kick(t, 1); kick(t + 0.012, 1, true); kick(t + 0.045, 0.9, true);
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(3200, t); o.frequency.exponentialRampToValueAtTime(600, t + 0.03);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.6, t + 0.001); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
      o.connect(g); g.connect(punch); o.start(t); o.stop(t + 0.07);
      smp(t, 'floor', 1, 0.75, { punch: 1 }); smp(t, 'hit_spike', 0.9, 0.7, { punch: 1 }); smp(t, 'block', 0.6, 0.7, { punch: 1 });
      cleanBoom(t, 1, true); cleanBoom(t + 0.06, 0.8, false);
      smp(t + 0.01, 'shatter', 0.7, 0.85, { wet: 0.7 }); smp(t + 0.02, 'bell', 0.35, 0.9, { wet: 0.9 });
      fizz(t + 0.03, 12, 0.2, 0.45, 400);
      chord(t + 0.08, [0, 2, 4, 7, 9], 0.13, 2, 0.03);
      cheer(t + 0.12, 'cheer_big', 0.65, 2.6);
    },
    ground: function (t, k, tm) {
      k = typeof k === 'number' ? k : 0.4;
      var v = hit(t, tm, { f0: 120 + 60 * k, f1: 48, d: 0.08 + 0.06 * k, body: 0.4 + 0.45 * k, slap: 750 + 500 * k, sd: 0.045, sv: 0.45 + 0.45 * k, click: 0.3 + 0.45 * k });
      smp(t, 'floor', 0.6 + 0.45 * k, (1.15 - 0.2 * k) * v, { punch: 1 });
    },
    // (v25) 스킬 스파이크 지면 폭발음: 서브 우퍼 쿵 + 노이즈 버스트 + 꼬리, 스킬별 질감. e.key = sky|comet|cannon|hunt|sniper|jserve|blaster, e.p = 세기(0~1)
    boom: function (t, e) {
      var k = e.key, p = e.p == null ? 0.6 : e.p, big = k === 'cannon' || k === 'sky' || k === 'comet' ? 1 : 0.8;
      duck(t);
      cTone(t, 'sine', 95 + 40 * p, 34, 0.42 + 0.25 * big, 0.95 * (0.7 + 0.3 * p), 0.003, 0.05); // 서브 쿵
      kick(t, 0.5 + 0.5 * p * big, true); smp(t, 'floor', 0.8, 0.8, { punch: 1 });
      if (k === 'sky') { cSweep(t - 0.005, 0.22, 7000, 1800, 0.55, 0.8, 'highpass', 0.1); cTone(t, 'sawtooth', 2600, 180, 0.2, 0.22, 0.001, 0.2, 5000); smp(t, 'shatter', 0.55, 1.15, { wet: 0.6 }); fizz(t + 0.02, 14, 0.2, 0.5, 1800); cSweep(t + 0.05, 0.9, 4200, 500, 0.26, 1.2, 'bandpass', 0.05); }
      else if (k === 'comet') { cSweep(t, 0.55, 3200, 380, 0.5, 0.7, 'lowpass', 0.06); cTone(t + 0.02, 'sawtooth', 220, 60, 0.45, 0.26, 0.004, 0.2, 900); fizz(t + 0.06, 18, 0.14, 0.9, 900); cSweep(t + 0.1, 0.9, 1800, 260, 0.16, 1.5, 'bandpass', 0.1); }
      else if (k === 'cannon') { cTone(t + 0.075, 'sine', 70, 28, 0.5, 0.8, 0.004, 0.1); cSweep(t, 0.4, 2600, 220, 0.75, 0.6, 'lowpass', 0.04); cSweep(t + 0.07, 0.8, 1300, 130, 0.42, 0.8, 'lowpass', 0.05); smp(t, 'block', 0.7, 0.6, { punch: 1 }); for (var i = 0; i < 5; i++) bubble(t + 0.04 + i * 0.035, 1500 + 700 * i, 0.15, 0.5); cSweep(t + 0.2, 1.1, 900, 90, 0.2, 1, 'lowpass', 0.1); }
      else if (k === 'hunt') { cTone(t - 0.07, 'sine', 3400, 1500, 0.07, 0.2, 0.004, 0.1); cSweep(t, 0.2, 5600, 1400, 0.4, 2.5, 'bandpass', 0.15); cTone(t + 0.01, 'sawtooth', 520, 140, 0.25, 0.2, 0.002, 0.2, 2400); fizz(t + 0.02, 8, 0.18, 0.3, 2400); }
      else if (k === 'sniper') { cTone(t, 'square', 3800, 800, 0.05, 0.22, 0.001, 0.2); cSweep(t, 0.12, 9000, 3000, 0.38, 3, 'bandpass', 0.1); bell(t + 0.02, N[8], 0.14, 0.9, 0.9); bell(t + 0.05, N[10], 0.08, 0.9, 0.9); }
      else if (k === 'jserve') { bell(t + 0.01, N[5], 0.16, 1.2, 0.9); bell(t + 0.07, N[7], 0.12, 1.2, 0.9); cSweep(t, 0.4, 2400, 300, 0.32, 0.8, 'lowpass', 0.08); cTone(t + 0.02, 'triangle', 1800, 400, 0.12, 0.2, 0.001, 0.2); fizz(t + 0.03, 10, 0.12, 0.5, 2000); }
      else { for (var j = 0; j < 7; j++) cTone(t + 0.02 + j * 0.03 + (j % 2) * 0.015, 'square', 700 - j * 50, 180, 0.07, 0.14, 0.001, 0.1, 2200); cSweep(t, 0.3, 2000, 260, 0.45, 0.8, 'lowpass', 0.06); smp(t, 'block', 0.55, 0.9, { punch: 1 }); }
      cSweep(t + 0.05, 0.7 + 0.5 * big, 1500, 150, 0.14, 1, 'lowpass', 0.1); // 꼬리
      cheer(t + 0.12, 'cheer_big', 0.3 + 0.3 * p, 1.8);
    },
    // 득점: 맑은 두 음 '띵-동' + 작은 함성
    point: function (t) { bell(t, N[3], 0.16, 1, 0.8); bell(t + 0.1, N[5], 0.16, 1.2, 0.8); cheer(t + 0.05, 'cheer_soft', 0.25, 1.5); },
    momentum: function (t) { airSwell(t, 0.5, 0.25); gliss(t + 0.45, 5, 0.12, 0.04, 0); cheer(t + 0.2, 'cheer_big', 0.35, 2); },
    final: function (t) { chord(t, [0, 2, 4, 5, 7, 9], 0.14, 2.4, 0.09); cheer(t, 'cheer_big', 0.7, 2.8); },

    // ---- v16 4스텝 액티브 컷신(약 0.9초, 컷신이 시작되는 발동 순간에 재생) ----
    // 스카이 스파이크: 하늘로 끌어올리는 상승 스윕 → 묵직한 임팩트
    cs_sky_spike: function (t) {
      duck(t);
      var o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      o.type = 'sawtooth'; fl.type = 'lowpass'; fl.Q.value = 2;
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(1500, t + 0.58);
      fl.frequency.setValueAtTime(400, t); fl.frequency.exponentialRampToValueAtTime(6000, t + 0.58);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.13, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
      o.connect(fl); fl.connect(g); out(g, 1, 0.4); o.start(t); o.stop(t + 0.65);
      airSwell(t, 0.58, 0.28); gliss(t + 0.2, 7, 0.09, 0.05, 2);
      var it = t + 0.6;
      kick(it, 1); kick(it + 0.01, 1, true); cleanBoom(it, 1, true);
      smp(it, 'hit_spike', 0.9, 0.7, { punch: 1 }); smp(it, 'floor', 0.7, 0.75, { punch: 1 });
      bell(it + 0.03, N[8], 0.12, 1.2, 0.9);
    },
    // 제로 템포: 번개 같은 전기 '지직' + 날카로운 크랙
    cs_zero_tempo: function (t0) {
      duck(t0); airSwell(t0, 0.46, 0.16); var t = t0 + 0.5; // (v18) 빌드업 뒤 피크(약 0.52초)에 맞춰요
      [0, 0.035, 0.07, 0.13, 0.2, 0.24].forEach(function (d, i) { noise(t + d, 0.05, 0.5 - i * 0.05, 'highpass', 3500 + i * 700, 0.8, master); zing(t + d, 5200 - i * 450, 0.2); });
      var o = ctx.createOscillator(), lf = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.type = 'square'; o.frequency.setValueAtTime(2600, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.4);
      lf.frequency.value = 70; lg.gain.value = 600; lf.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
      o.connect(g); out(g, 1, 0.3); o.start(t); lf.start(t); o.stop(t + 0.44); lf.stop(t + 0.44);
      kick(t + 0.005, 0.8, true);
      noise(t + 0.3, 0.35, 0.5, 'bandpass', 1800, 2, master);
      bell(t + 0.38, N[9], 0.1, 0.8, 0.8); fizz(t + 0.3, 6, 0.15, 0.4, 900);
    },
    // 절대 방어: 맑은 결정 차임 → 유리가 산산이 깨지는 소리
    cs_absolute_guard: function (t0) {
      duck(t0); airSwell(t0, 0.46, 0.14); var t = t0 + 0.28; // (v18) 크리스털 차임이 쌓이다 피크 즈음 깨져요
      [5, 7, 9, 10].forEach(function (k, i) { bell(t + i * 0.07, N[k], 0.15 - i * 0.015, 1.1, 0.9); });
      kick(t + 0.3, 0.7, true);
      smp(t + 0.32, 'shatter', 0.95, 1, { wet: 0.7 }); smp(t + 0.34, 'glass', 0.5, 1.1, { wet: 0.8 });
      noise(t + 0.32, 0.25, 0.4, 'highpass', 6000, 0.7, master);
      fizz(t + 0.34, 12, 0.2, 0.5, 900); bell(t + 0.45, N[10], 0.1, 1.3, 0.9);
    },
    // (v18) 오로라 토스: 반짝이는 상승 차임이 물결치다 피크에서 맑은 화음이 퍼짐
    cs_aurora_set: function (t) {
      duck(t); airSwell(t, 0.5, 0.18);
      [3, 5, 7, 8, 9].forEach(function (k, i) { bell(t + i * 0.09, N[k], 0.1, 1.2, 0.95); });
      var o = ctx.createOscillator(), lf = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(420, t); o.frequency.exponentialRampToValueAtTime(1300, t + 0.55);
      lf.frequency.value = 7; lg.gain.value = 40; lf.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.1, t + 0.4); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
      o.connect(g); out(g, 1, 0.6); o.start(t); lf.start(t); o.stop(t + 1.15); lf.stop(t + 1.15);
      var p = t + 0.52; kick(p, 0.6, true); chord(p, [2, 4, 7, 9, 10], 0.1, 1.8, 0.05); gliss(p + 0.05, 8, 0.08, 0.04, 4); fizz(p + 0.1, 8, 0.12, 0.6, 1500);
    },
    // (v18) 타이달 디그: 밀려오는 물결 소리 → 피크에서 첨벙 하는 묵직한 물 튐 + 물방울
    cs_tidal_dig: function (t) {
      duck(t);
      var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf; fl.type = 'bandpass'; fl.Q.value = 0.9; fl.frequency.setValueAtTime(300, t); fl.frequency.exponentialRampToValueAtTime(2200, t + 0.5); fl.frequency.exponentialRampToValueAtTime(500, t + 1.1);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.28, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.15);
      s.connect(fl); fl.connect(g); out(g, 1, 0.4); s.start(t); s.stop(t + 1.2);
      var p = t + 0.5; kick(p, 0.9, true); cleanBoom(p, 0.8, false); smp(p, 'floor', 0.6, 0.8, { punch: 1 });
      [0, 0.04, 0.09, 0.15, 0.22].forEach(function (d, i) { bubble(p + d, 500 + i * 160, 0.2, 1.6); });
      bell(p + 0.03, N[4], 0.12, 1.2, 0.9); bell(p + 0.12, N[7], 0.1, 1.2, 0.9); fizz(p + 0.05, 8, 0.15, 0.5, 1200);
    },
    // (v18) 코메트 스파이크: 불타며 날아오는 하강 휘익 → 열기 어린 쾅 + 불똥
    cs_comet_spike: function (t) {
      duck(t);
      var o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      o.type = 'sawtooth'; fl.type = 'lowpass'; fl.Q.value = 3;
      o.frequency.setValueAtTime(1800, t + 0.3); o.frequency.exponentialRampToValueAtTime(90, t + 1.0);
      fl.frequency.setValueAtTime(5000, t + 0.3); fl.frequency.exponentialRampToValueAtTime(300, t + 1.0);
      g.gain.setValueAtTime(0.0001, t + 0.3); g.gain.exponentialRampToValueAtTime(0.14, t + 0.36); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.05);
      o.connect(fl); fl.connect(g); out(g, 1, 0.3); o.start(t + 0.3); o.stop(t + 1.08);
      airSwell(t, 0.5, 0.2); noise(t + 0.3, 0.7, 0.25, 'bandpass', 1400, 0.8, master);
      var p = t + 0.54; kick(p, 1); kick(p + 0.01, 1, true); cleanBoom(p, 1, true);
      smp(p, 'hit_spike', 0.95, 0.65, { punch: 1 }); smp(p, 'floor', 0.7, 0.7, { punch: 1 });
      noise(p, 0.5, 0.35, 'lowpass', 1800, 0.7, master); fizz(p + 0.03, 14, 0.18, 0.7, 700); bell(p + 0.05, N[5], 0.1, 1.2, 0.9);
    },
    // 캐논 EX: 낮은 충전음이 차오르다 피크(약 0.52초)에서 대포 3연발 '쾅-쾅-쾅'
    cs_cannon: function (t) {
      duck(t);
      var o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      o.type = 'sawtooth'; fl.type = 'lowpass'; fl.Q.value = 4;
      o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(420, t + 0.5);
      fl.frequency.setValueAtTime(200, t); fl.frequency.exponentialRampToValueAtTime(2400, t + 0.5);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.46); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.56);
      o.connect(fl); fl.connect(g); out(g, 1, 0.3); o.start(t); o.stop(t + 0.6);
      airSwell(t, 0.5, 0.2);
      [0, 1, 2].forEach(function (i) {
        var p = t + 0.52 + i * 0.21;
        kick(p, 1 - i * 0.08); kick(p + 0.01, 0.9, true); cleanBoom(p, 0.9 - i * 0.1, i === 0);
        smp(p, 'hit_spike', 0.8, 0.6 - i * 0.04, { punch: 1 }); noise(p, 0.3, 0.3, 'lowpass', 1600, 0.7, master);
        fizz(p + 0.03, 8, 0.15, 0.4, 600 + i * 150); bell(p + 0.04, N[3 + i * 2], 0.1, 1, 0.9);
      });
    },
    // 철벽 블록: 돌벽이 솟는 묵직한 쿠르릉 → 쿵 + 금속 울림
    cs_wall: function (t) {
      duck(t);
      var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noiseBuf; fl.type = 'lowpass'; fl.Q.value = 1.2; fl.frequency.setValueAtTime(260, t + 0.2); fl.frequency.exponentialRampToValueAtTime(900, t + 0.5);
      g.gain.setValueAtTime(0.0001, t + 0.2); g.gain.exponentialRampToValueAtTime(0.3, t + 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
      s.connect(fl); fl.connect(g); out(g, 1, 0.3); s.start(t + 0.2); s.stop(t + 0.75);
      airSwell(t, 0.45, 0.14);
      var p = t + 0.52; kick(p, 1); kick(p + 0.01, 1, true); cleanBoom(p, 1, true);
      smp(p, 'block', 0.9, 0.7, { punch: 1 }); smp(p, 'floor', 0.6, 0.65, { punch: 1 });
      bell(p + 0.02, N[2], 0.14, 1.4, 0.9); bell(p + 0.04, N[6], 0.1, 1.2, 0.9); fizz(p + 0.05, 6, 0.12, 0.4, 1800);
    },
    // 헌터 토스: 락온 삐삐 → 조이는 상승음 → 가볍게 튕기는 토스 + 날카로운 틱
    cs_hunt_set: function (t) {
      duck(t); airSwell(t, 0.4, 0.12);
      [0, 0.12, 0.22, 0.3, 0.37].forEach(function (d, i) { zing(t + d, 1800 + i * 260, 0.1); });
      gliss(t + 0.1, 5, 0.1, 0.035, 2);
      var p = t + 0.52; kick(p, 0.7, true); smp(p, 'hit_soft', 0.8, 1.1, { punch: 1 });
      bell(p, N[7], 0.14, 0.9, 0.9); bell(p + 0.08, N[9], 0.1, 1, 0.9); zing(p + 0.02, 4200, 0.2); fizz(p + 0.05, 6, 0.12, 0.4, 1400);
    },
    // 철벽 디그: 금속 판이 맞물리는 '철컹' 연속음 → 묵직한 쇳소리 울림과 물결 같은 잔향
    cs_iron_wall_dig: function (t) {
      duck(t);
      [0, 0.1, 0.19, 0.27, 0.34].forEach(function (d, i) { smp(t + d, 'block', 0.3 + i * 0.05, 1.3 - i * 0.05, { punch: 1 }); noise(t + d, 0.04, 0.25, 'highpass', 4000, 1, master); bell(t + d, N[4 + (i % 3) * 2], 0.06, 0.8, 0.9); });
      airSwell(t, 0.45, 0.12);
      var p = t + 0.52; kick(p, 1); kick(p + 0.01, 1, true); cleanBoom(p, 0.9, true);
      smp(p, 'block', 0.9, 0.6, { punch: 1 }); smp(p + 0.01, 'shatter', 0.4, 1.4, { wet: 0.5 });
      bell(p + 0.02, N[1], 0.16, 1.6, 0.9); bell(p + 0.03, N[5], 0.1, 1.4, 0.9); fizz(p + 0.04, 10, 0.15, 0.5, 2200);
    },
    // 헌터 EX: 낮은 으르렁 + 숨죽인 조준 → 급강하 '쉬익' 베기 + 날카로운 타격
    cs_hunt_exec: function (t) {
      duck(t);
      var o = ctx.createOscillator(), lf = ctx.createOscillator(), lg = ctx.createGain(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      o.type = 'sawtooth'; fl.type = 'lowpass'; fl.frequency.value = 500; fl.Q.value = 2; o.frequency.setValueAtTime(55, t); o.frequency.exponentialRampToValueAtTime(95, t + 0.4);
      lf.frequency.value = 22; lg.gain.value = 18; lf.connect(lg); lg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.52);
      o.connect(fl); fl.connect(g); out(g, 1, 0.25); o.start(t); lf.start(t); o.stop(t + 0.55); lf.stop(t + 0.55);
      var s = ctx.createBufferSource(), bf = ctx.createBiquadFilter(), sg = ctx.createGain(), q = t + 0.34;
      s.buffer = noiseBuf; bf.type = 'bandpass'; bf.Q.value = 1.5; bf.frequency.setValueAtTime(5200, q); bf.frequency.exponentialRampToValueAtTime(700, q + 0.3);
      sg.gain.setValueAtTime(0.0001, q); sg.gain.exponentialRampToValueAtTime(0.28, q + 0.1); sg.gain.exponentialRampToValueAtTime(0.0001, q + 0.34);
      s.connect(bf); bf.connect(sg); out(sg, 1, 0.3); s.start(q); s.stop(q + 0.38);
      var p = t + 0.56; kick(p, 1); kick(p + 0.008, 0.9, true); cleanBoom(p, 0.9, true);
      smp(p, 'hit_spike', 1, 0.62, { punch: 1 }); zing(p, 3600, 0.22); noise(p, 0.25, 0.3, 'highpass', 3000, 0.8, master);
      fizz(p + 0.03, 10, 0.18, 0.5, 900); bell(p + 0.05, N[3], 0.1, 1.2, 0.9);
    },

    // ---- (v23) 3스텝 액티브 발동음: 컷신 소리보다 훨씬 작고 짧게(필드 연출과 같은 모티프) ----
    // 헌터: 락온 '삐-삐' + 낮은 확정음
    fx_hunter: function (t) { zing(t, 2300, 0.07); zing(t + 0.1, 2900, 0.08); kick(t + 0.17, 0.35, true); bell(t + 0.17, N[7], 0.07, 0.6, 0.8); },
    // 스나이퍼: 유리 같은 스코프 '찰칵' + 가는 총성
    fx_sniper: function (t) { zing(t, 4300, 0.07); bell(t + 0.04, N[9], 0.06, 0.8, 0.9); noise(t + 0.2, 0.08, 0.16, 'bandpass', 3200, 1.2, master); kick(t + 0.2, 0.3, true); },
    // 헌터 디그: 낮은 으르렁 + 발톱 '쉬익'
    fx_poacher: function (t) {
      var o = ctx.createOscillator(), g = ctx.createGain(), fl = ctx.createBiquadFilter();
      o.type = 'sawtooth'; fl.type = 'lowpass'; fl.frequency.value = 420; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(115, t + 0.3);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
      o.connect(fl); fl.connect(g); out(g, 1, 0.2); o.start(t); o.stop(t + 0.4);
      noise(t + 0.1, 0.16, 0.14, 'highpass', 3800, 0.8, master);
    },
    // 강철 체력: 철판이 씌워지는 '쨍'
    fx_iron: function (t) { smp(t, 'block', 0.4, 1.25, { punch: 1 }); bell(t + 0.01, N[2], 0.09, 1, 0.9); bell(t + 0.03, N[6], 0.06, 0.9, 0.9); noise(t, 0.05, 0.12, 'highpass', 4200, 1, master); },
    // 점프 서브: 솟는 휘익 + 가벼운 충격 고리
    fx_server: function (t) { gliss(t, 5, 0.06, 0.03, 3); kick(t + 0.1, 0.4, true); bell(t + 0.1, N[8], 0.07, 0.7, 0.9); fizz(t + 0.1, 4, 0.1, 0.25, 1200); },
    // 점프 서브 EX: 같은 소리에 번개 '지직'과 한 겹 더
    fx_jump_serve_ace: function (t) { gliss(t, 7, 0.07, 0.025, 3); kick(t + 0.1, 0.5, true); bell(t + 0.1, N[8], 0.08, 0.8, 0.9); bell(t + 0.14, N[10], 0.06, 0.8, 0.9); zing(t + 0.12, 4600, 0.08); fizz(t + 0.1, 6, 0.12, 0.3, 1400); },
    // 퀵 콤비: 빠른 '지지직' 세 번
    fx_quick_combo: function (t) { [0, 0.045, 0.1].forEach(function (d, i) { noise(t + d, 0.04, 0.12, 'highpass', 4500 + i * 600, 0.8, master); zing(t + d, 4600 - i * 400, 0.06); }); bell(t + 0.12, N[9], 0.06, 0.6, 0.8); },

    // ---- 특수 상황 ----
    // 서브 에이스: 반짝이는 유리가 위로 쏟아지고 큰 화음 + 함성
    ace: function (t) { duck(t); kick(t, 0.9); gliss(t, 8, 0.15, 0.025, 2); chord(t + 0.2, [2, 4, 7, 9], 0.14, 1.8, 0.02); cheer(t + 0.1, 'cheer_big', 0.55, 2.4); },
    // 슬라이딩 리시브: 코트를 미끄러지는 '쉬이익' + 받아 내는 '퍽' + 물방울
    slide: function (t, e) {
      var tm = e && e.t;
      var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(), st = t - 0.28;
      s.buffer = noiseBuf; fl.type = 'bandpass'; fl.Q.value = 1.2; fl.frequency.setValueAtTime(2400, st); fl.frequency.exponentialRampToValueAtTime(500, t + 0.05);
      g.gain.setValueAtTime(0.0001, st); g.gain.exponentialRampToValueAtTime(0.22, st + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      s.connect(fl); fl.connect(g); out(g, 1, 0.3); s.start(Math.max(ctx.currentTime, st)); s.stop(t + 0.1);
      var v = hit(t, tm, { f0: 140, f1: 52, d: 0.11, body: 0.5, slap: 950, sd: 0.05, sv: 0.55, click: 0.4 }); smp(t, 'hit_soft', 0.75, v, { punch: 1 });
    },
    // 관통: 유리를 꿰뚫는 '찡' — 단계만큼 높아지며 겹쳐요
    pierce: function (t, e) {
      var k = e.stage || 1;
      for (var i = 0; i < k; i++) { zing(t + i * 0.05, 3000 + i * 900, 0.18); bell(t + i * 0.05, N[Math.min(10, 5 + i * 2)], 0.13, 0.8); }
      smp(t, 'shatter', 0.25 + 0.12 * k, 1.3, { wet: 0.6 });
    },
    // 네트에 걸림: 탱글탱글한 '뽀잉'
    net: function (t) {
      var o = ctx.createOscillator(), v = ctx.createOscillator(), vg = ctx.createGain(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.value = 330; v.frequency.value = 16; vg.gain.setValueAtTime(60, t); vg.gain.exponentialRampToValueAtTime(2, t + 0.45);
      v.connect(vg); vg.connect(o.frequency);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g); out(g, 1, 0.3); o.start(t); v.start(t); o.stop(t + 0.52); v.stop(t + 0.52);
      smp(t, 'glass', 0.3, 0.8);
    },
    // 선수 다운(체력 소진): 유리 음이 주르륵 내려가며 바람 빠지듯
    down: function (t) {
      kick(t, 0.6, true);
      [9, 7, 5, 3, 1].forEach(function (k, i) { bell(t + i * 0.06, N[k], 0.12 * (1 - i * 0.12), 0.6); });
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(620, t); o.frequency.exponentialRampToValueAtTime(140, t + 0.55);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.14, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
      o.connect(g); out(g, 1, 0.4); o.start(t); o.stop(t + 0.62);
    },
    // 긴 랠리: 긴장감 있게 차오르는 공기 + 랠리가 길수록 높아지는 화음
    rally: function (t, e) { var up = Math.min(4, Math.floor(((e.n || 8) - 6) / 4)); airSwell(t, 0.7, 0.18); chord(t + 0.55, [up, up + 2, up + 4], 0.09, 1.2, 0.05); cheer(t + 0.3, 'cheer_soft', 0.3, 1.6); },
    // 세트·매치 포인트: 맑은 경보 '띠링띠링'(매치 포인트는 더 높고 종소리까지)
    gamePoint: function (t, e) {
      var b = e.match ? 6 : 4;
      [0, 0.12, 0.3, 0.42].forEach(function (d, i) { bell(t + d, N[b + (i % 2 ? 2 : 0)], 0.14, 0.5, 0.6); });
      if (e.match) smp(t + 0.3, 'bell', 0.35, 1.3, { wet: 0.8 });
    },
    // 역전 기세(컴백): 파워업처럼 쭉 올라가는 소리 + 옥타브 화음 + 함성
    comeback: function (t) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(1760, t + 0.55);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.16, t + 0.45); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
      o.connect(g); out(g, 1, 0.5); o.start(t); o.stop(t + 0.65);
      airSwell(t, 0.55, 0.2); chord(t + 0.55, [0, 4, 7, 10], 0.13, 1.6, 0.03); cheer(t + 0.5, 'cheer_big', 0.5, 2.2);
    },
    // 리베로 커버(세 번째 터치로 살려 냄): '구출' 반짝임
    cover: function (t) { smp(t, 'touch', 0.6, 1); bubble(t, 420, 0.35, 2.6); bell(t + 0.04, N[5], 0.13, 0.7); bell(t + 0.11, N[8], 0.13, 0.9); },
    // 범실(아웃·네트·토스 실수): 힘 빠지는 '뿌우웅'
    miss: function (t) { bubble(t, 520, 0.25, 0.5); bubble(t + 0.12, 380, 0.25, 0.5); bell(t + 0.05, N[1], 0.07, 0.6, 0.3); },
    // 세트·매치 포인트 방어(SAVED 배너): 짧게 '착' 잠기는 두 음
    saved: function (t) { noise(t, 0.035, 0.14, 'highpass', 4200, 0.8, master); zing(t, 3100, 0.09); bell(t + 0.02, N[3], 0.1, 0.55, 0.5); bell(t + 0.11, N[7], 0.09, 0.8, 0.7); },
    // 듀스: 똑같은 두 번의 맑은 울림(팽팽한 균형)
    deuce: function (t) { kick(t, 0.18, true); bell(t, N[5], 0.11, 0.6, 0.6); kick(t + 0.17, 0.18, true); bell(t + 0.17, N[5], 0.11, 0.9, 0.7); },
    setWin: function (t) { chord(t + 0.3, [0, 2, 4, 7], 0.13, 1.8, 0.06); cheer(t + 0.2, 'cheer_big', 0.6, 2.6); }
  };

  // ---- (v24) 4스텝 컷신 소리 레이어: 기존 소리 위에 [서브 저음 붐 + 노이즈 스윕(상승→피크 폭발) + 차임 꼬리 + 스킬 질감]을 겹쳐요.
  //   피크는 컷신 시작 +0.52초. 전용 버스(csBus)로 모아 한 번에 낮춰서 마스터 컴프레서와 함께 찌그러지지 않게 해요.
  var csBusG = null;
  function csBus() { if (!csBusG || csBusG.context !== ctx) { csBusG = ctx.createGain(); csBusG.gain.value = 0.7; csBusG.connect(master); } return csBusG; }
  function cOut(node, dry, wet) { var g = ctx.createGain(), b = csBus(); g.gain.value = dry; node.connect(g); g.connect(b); if (wet) { var w = ctx.createGain(); w.gain.value = wet; node.connect(w); w.connect(verb); } }
  function cTone(t, type, f0, f1, d, vol, atk, wet, fc) { // 주파수 스윕 톤(+선택 로우패스)
    var o = ctx.createOscillator(), g = ctx.createGain(), n = o;
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + (atk || 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    if (fc) { var fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = fc; o.connect(fl); n = fl; }
    n.connect(g); cOut(g, 1, wet || 0); o.start(t); o.stop(t + d + 0.03);
  }
  function cSweep(t, d, f0, f1, vol, q, ftype, peakAt) { // 노이즈 필터 스윕(상승 휘익 / 하강 쏴아)
    var s = ctx.createBufferSource(), fl = ctx.createBiquadFilter(), g = ctx.createGain(), pa = peakAt == null ? 0.8 : peakAt;
    s.buffer = noiseBuf; s.loop = true; fl.type = ftype || 'bandpass'; fl.Q.value = q || 2;
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(f1, t + d);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + d * pa); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    s.connect(fl); fl.connect(g); cOut(g, 1, 0.35); s.start(t); s.stop(t + d + 0.03);
  }
  function cBell(t, f, vol, dur) { // 차임(FM) — 꼬리 쪽 반짝임
    var c = ctx.createOscillator(), m = ctx.createOscillator(), mg = ctx.createGain(), g = ctx.createGain();
    c.type = 'sine'; c.frequency.value = f; m.type = 'sine'; m.frequency.value = f * 3.5;
    mg.gain.setValueAtTime(f * 1.4, t); mg.gain.exponentialRampToValueAtTime(f * 0.05, t + dur * 0.5); m.connect(mg); mg.connect(c.frequency);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    c.connect(g); cOut(g, 0.8, 0.7); c.start(t); m.start(t); c.stop(t + dur + 0.03); m.stop(t + dur + 0.03);
  }
  // 스킬별 질감: rise=[시작Hz, 끝Hz, 음량, 필터Q, 타입], boom=[시작Hz, 끝Hz, 음량, 길이], burst=[필터타입, Hz, 음량, 길이], notes=차임 음계 번호, flavor=추가 질감
  var CS_SND = {
    sky_spike: { rise: [500, 9000, 0.20, 2, 'bandpass'], boom: [95, 30, 0.8, 0.8], burst: ['highpass', 4200, 0.34, 0.5], notes: [6, 8, 10, 9], flavor: 'zap' },
    zero_tempo: { rise: [3000, 800, 0.14, 4, 'bandpass'], boom: [70, 28, 0.6, 0.55], burst: ['bandpass', 2600, 0.32, 0.35], notes: [10, 8, 10, 7], flavor: 'freeze' },
    absolute_guard: { rise: [1200, 6500, 0.16, 3, 'bandpass'], boom: [100, 36, 0.7, 0.7], burst: ['highpass', 6500, 0.3, 0.6], notes: [5, 7, 9, 10], flavor: 'glass' },
    aurora_set: { rise: [400, 3800, 0.13, 3, 'bandpass'], boom: [80, 34, 0.5, 0.75], burst: ['highpass', 5200, 0.2, 0.7], notes: [3, 5, 7, 9, 10], flavor: 'shimmer' },
    tidal_dig: { rise: [250, 2400, 0.26, 0.9, 'bandpass'], boom: [85, 28, 0.85, 0.9], burst: ['lowpass', 2400, 0.4, 0.7], notes: [2, 4, 7], flavor: 'water' },
    comet_spike: { rise: [2200, 300, 0.2, 1.5, 'lowpass'], boom: [100, 28, 0.9, 0.95], burst: ['lowpass', 2800, 0.45, 0.8], notes: [3, 5, 8], flavor: 'fire' },
    cannon: { rise: [200, 2800, 0.2, 2, 'bandpass'], boom: [90, 30, 0.9, 0.7], burst: ['lowpass', 2200, 0.4, 0.5], notes: [3, 5, 7], flavor: 'cannon' },
    wall: { rise: [180, 1200, 0.2, 1.2, 'lowpass'], boom: [70, 28, 0.9, 0.9], burst: ['bandpass', 1200, 0.34, 0.6], notes: [2, 6, 9], flavor: 'metal' },
    hunt_set: { rise: [1500, 6000, 0.12, 4, 'bandpass'], boom: [95, 40, 0.5, 0.5], burst: ['highpass', 5000, 0.22, 0.4], notes: [7, 9, 10], flavor: 'lock' },
    iron_wall_dig: { rise: [220, 1800, 0.16, 1.5, 'bandpass'], boom: [65, 26, 0.9, 1.0], burst: ['bandpass', 1500, 0.36, 0.7], notes: [1, 5, 8], flavor: 'metal' },
    hunt_exec: { rise: [800, 5200, 0.2, 2, 'bandpass'], boom: [70, 26, 0.95, 1.0], burst: ['highpass', 3200, 0.38, 0.55], notes: [3, 7, 10], flavor: 'claw' },
    // (v26) 개성 특성
    phantom_feint: { rise: [600, 4200, 0.12, 3, 'bandpass'], boom: [80, 40, 0.35, 0.5], burst: ['highpass', 5200, 0.16, 0.5], notes: [9, 7, 5, 9], flavor: 'shimmer' },
    counter_set: { rise: [2600, 700, 0.16, 3, 'bandpass'], boom: [90, 30, 0.85, 0.7], burst: ['highpass', 4200, 0.36, 0.45], notes: [5, 8, 10], flavor: 'zap' },
    riposte_dig: { rise: [300, 3600, 0.16, 2, 'bandpass'], boom: [85, 32, 0.7, 0.6], burst: ['highpass', 3800, 0.3, 0.45], notes: [4, 7, 9], flavor: 'claw' },
    life_drain: { rise: [1800, 200, 0.18, 1.2, 'lowpass'], boom: [60, 24, 0.9, 1.0], burst: ['lowpass', 1600, 0.36, 0.8], notes: [1, 3, 6], flavor: 'fire' }
  };
  function csLayers(t, key) {
    var s = CS_SND[key]; if (!s || !ctx || !noiseBuf) return;
    var p = t + 0.52, i, b = s.burst;
    cSweep(t + 0.04, 0.48, s.rise[0], s.rise[1], s.rise[2], s.rise[3], s.rise[4], 0.9); // 빌드업 스윕
    cTone(p, 'sine', s.boom[0], s.boom[1], s.boom[3], s.boom[2], 0.004, 0.2); // 서브 붐
    cTone(p, 'triangle', s.boom[0] * 2.2, s.boom[1] * 2, s.boom[3] * 0.45, s.boom[2] * 0.35, 0.003, 0.1, 900);
    cSweep(p - 0.01, b[3], b[1] * 1.4, b[1] * 0.4, b[2], 0.9, b[0], 0.12); // 피크 노이즈 폭발
    for (i = 0; i < s.notes.length; i++) cBell(p + 0.03 + i * 0.065, N[s.notes[i]], 0.075 - i * 0.008, 1.3 + i * 0.1); // 차임 꼬리
    var f = s.flavor;
    if (f === 'zap' || f === 'claw') for (i = 0; i < 5; i++) zing(p + i * 0.02, 3400 + i * 500, 0.12);
    if (f === 'freeze') { for (i = 0; i < 4; i++) cBell(p + 0.1 + i * 0.12, N[10], 0.05 / (1 + i * 0.5), 0.9); cTone(p, 'sine', 900, 180, 0.5, 0.08, 0.01, 0.5); }
    if (f === 'glass') for (i = 0; i < 7; i++) cBell(p + 0.04 + Math.random() * 0.3, 2400 + Math.random() * 2600, 0.04, 0.5);
    if (f === 'shimmer') for (i = 0; i < 8; i++) cBell(p + i * 0.05, N[Math.min(10, 3 + i)], 0.045, 0.9);
    if (f === 'water') for (i = 0; i < 7; i++) bubble(p + 0.05 + i * 0.045 + Math.random() * 0.03, 420 + i * 140, 0.14, 1.8);
    if (f === 'fire') { cSweep(p, 0.7, 900, 160, 0.2, 0.7, 'lowpass', 0.1); for (i = 0; i < 6; i++) noise(p + 0.05 + Math.random() * 0.4, 0.04, 0.14, 'highpass', 5000, 0.8, csBus()); }
    if (f === 'cannon') for (i = 1; i < 3; i++) { var q = p + i * 0.21; cTone(q, 'sine', s.boom[0], s.boom[1], 0.45, s.boom[2] * (1 - i * 0.12), 0.003, 0.15); cSweep(q - 0.01, 0.3, 3000, 600, 0.26, 0.9, 'lowpass', 0.1); }
    if (f === 'metal') for (i = 0; i < 4; i++) { cBell(p + i * 0.045, 520 + i * 410 + (i % 2) * 130, 0.08, 1.1); noise(p + i * 0.045, 0.03, 0.14, 'highpass', 5500, 1, csBus()); }
    if (f === 'lock') for (i = 0; i < 4; i++) zing(t + 0.1 + i * 0.1, 1800 + i * 350, 0.09);
  }
  Object.keys(CS_SND).forEach(function (k) {
    var base = S['cs_' + k]; if (!base) return;
    S['cs_' + k] = function (t, e) { base(t, e); try { csLayers(t, k); } catch (err) {} };
  });


  // ---- (v25) 도깨비 수호신: 컷신(2.7초) + 도깨비불(소리 없이 스며듦) / 도깨비 방망이(거대한 일격) ----
  function dkTaiko(t, p) { cTone(t, 'sine', 120, 42, 0.5, 0.75 * p, 0.003, 0.15); noise(t, 0.08, 0.25 * p, 'lowpass', 900, 0.7, master); kick(t, 0.6 * p, true); }
  function dkGong(t, vol) { cTone(t, 'sine', 110, 104, 2.4, vol, 0.01, 0.6); cTone(t, 'sine', 233, 228, 1.8, vol * 0.5, 0.01, 0.6); cTone(t, 'triangle', 347, 340, 1.4, vol * 0.3, 0.01, 0.7); cBell(t + 0.01, 690, vol * 0.25, 1.6); }
  function dkGrowl(t, d, vol) { cTone(t, 'sawtooth', 85, 62, d, vol, 0.08, 0.25, 420); cTone(t + 0.02, 'square', 58, 44, d, vol * 0.5, 0.08, 0.2, 300); noise(t, d, vol * 0.5, 'bandpass', 260, 2, master); }
  function dkWhistle(t, d, vol, f0, f1) { cTone(t, 'sine', f0, f1, d, vol, 0.12, 0.8); cTone(t, 'sine', f0 * 1.5, f1 * 1.5, d, vol * 0.35, 0.15, 0.9); }
  S.cs_dokkaebi = function (t, e) {
    var wisp = e && e.variant === 'wisp';
    duck(t); duck(t + 1.1);
    // ① 암전: 북 두 번 '둥…둥' + 낮게 깔리는 바람
    dkTaiko(t + 0.02, 0.8); dkTaiko(t + 0.42, 0.9); airSwell(t, 0.9, 0.18);
    // ② 얼굴이 솟고 눈에 불: 징 + 으르렁
    dkGong(t + 0.66, 0.3); dkGrowl(t + 0.7, 0.9, 0.16);
    if (wisp) {
      // ③ 도깨비불: 서늘한 휘파람이 맴돌다 모여듦 + 반짝이는 차임
      dkWhistle(t + 0.6, 1.4, 0.08, 520, 880); dkWhistle(t + 0.9, 1.2, 0.06, 1240, 660);
      for (var i = 0; i < 9; i++) cBell(t + 0.75 + i * 0.07, N[Math.min(10, 2 + i)], 0.035, 1.2);
      cSweep(t + 1.2, 0.6, 600, 3200, 0.16, 1.4, 'bandpass', 0.9);
      // ④ 이름: 깊은 '후웅' + 길게 남는 징
      cTone(t + 1.32, 'sine', 220, 110, 1.2, 0.3, 0.01, 0.7); dkGong(t + 1.34, 0.26); bell(t + 1.36, N[7], 0.1, 1.8, 0.95);
      dkWhistle(t + 1.6, 0.9, 0.05, 990, 1480);
    } else {
      // ③ 방망이: 치켜드는 상승음 → 피크(1.15초)에 거대한 '쾅' + 돌 부서짐
      cSweep(t + 0.8, 0.35, 300, 2600, 0.22, 1, 'lowpass', 0.95); dkTaiko(t + 0.95, 1);
      var p = t + 1.15; kick(p, 1); kick(p + 0.01, 1, true); cleanBoom(p, 1, true);
      smp(p, 'hit_spike', 0.95, 0.55, { punch: 1 }); smp(p, 'floor', 0.8, 0.6, { punch: 1 }); smp(p + 0.02, 'block', 0.6, 0.5, { punch: 1 });
      cTone(p, 'sine', 70, 26, 0.9, 0.85, 0.003, 0.15); cSweep(p, 0.9, 2400, 120, 0.45, 0.7, 'lowpass', 0.05);
      fizz(p + 0.04, 18, 0.18, 0.7, 900); dkGrowl(p + 0.05, 0.7, 0.2); dkGong(p + 0.02, 0.34);
      dkTaiko(p + 0.45, 0.7); dkTaiko(p + 0.62, 0.75);
    }
  };
  // (12/13) 도깨비 리그 4스텝 컷신 소리 + 홀림불 발동음
  S.cs_dok_gamtu = function (t) { duck(t); dkTaiko(t + 0.02, 0.7); airSwell(t, 0.5, 0.14); dkWhistle(t + 0.2, 0.9, 0.06, 660, 990); var p = t + 0.52; dkGong(p, 0.28); kick(p, 0.7, true); for (var i = 0; i < 6; i++) cBell(p + 0.04 + i * 0.07, N[Math.min(10, 4 + i)], 0.04, 1.1); };
  S.cs_dok_ttukttak = function (t) { duck(t); dkTaiko(t + 0.02, 0.7); airSwell(t, 0.5, 0.12); var p = t + 0.52; [0, 0.26].forEach(function (d) { kick(p + d, 0.8, true); smp(p + d, 'block', 0.55, 1.3, { punch: 1 }); bell(p + d + 0.01, N[d ? 8 : 6], 0.1, 0.8, 0.9); fizz(p + d + 0.02, 6, 0.12, 0.3, 1600); }); dkGong(p + 0.5, 0.18); };
  S.cs_dok_onefoot = function (t) { duck(t); dkTaiko(t + 0.02, 0.8); cSweep(t + 0.1, 0.4, 300, 2200, 0.18, 1, 'lowpass', 0.95); var p = t + 0.52; kick(p, 1); kick(p + 0.01, 1, true); cleanBoom(p, 1, true); smp(p, 'floor', 0.9, 0.6, { punch: 1 }); cTone(p, 'sine', 75, 28, 0.8, 0.8, 0.003, 0.12); fizz(p + 0.04, 14, 0.16, 0.6, 800); dkGrowl(p + 0.05, 0.5, 0.14); };
  // (v26) 개성 특성 4스텝 컷신 소리(기본 효과 + 공통 레이어 csLayers)
  S.cs_phantom_feint = function (t) { duck(t); airSwell(t, 0.5, 0.1); for (var i = 0; i < 3; i++) cTone(t + 0.1 + i * 0.12, 'sine', 900 - i * 120, 600 - i * 80, 0.35, 0.06, 0.01, 0.6); var p = t + 0.52; cTone(p + 0.25, 'sine', 520, 260, 0.25, 0.12, 0.003, 0.3); csLayers(t, 'phantom_feint'); };
  S.cs_counter_set = function (t) { duck(t); cSweep(t + 0.3, 0.2, 1200, 5200, 0.18, 2, 'bandpass', 0.9); var p = t + 0.52; kick(p, 0.9); cTone(p, 'square', 1800, 900, 0.08, 0.05, 0.002, 0.2, 3000); for (var i = 0; i < 5; i++) zing(p + 0.02 + i * 0.03, 3000 + i * 600, 0.1); csLayers(t, 'counter_set'); };
  S.cs_riposte_dig = function (t) { duck(t); var p = t + 0.52; cSweep(p - 0.12, 0.22, 400, 6000, 0.22, 1.5, 'bandpass', 0.8); kick(p, 0.8, true); zing(p + 0.05, 4200, 0.12); csLayers(t, 'riposte_dig'); };
  S.cs_life_drain = function (t) { duck(t); for (var i = 0; i < 3; i++) kick(t + 0.05 + i * 0.26, 0.5 + i * 0.15, true); var p = t + 0.52; cTone(p, 'sawtooth', 110, 55, 0.9, 0.08, 0.02, 0.4, 600); csLayers(t, 'life_drain'); };
  S.fx_dok_gamtu = function (t) { dkTaiko(t, 0.5); dkWhistle(t + 0.05, 0.6, 0.05, 700, 1050); cBell(t + 0.1, N[8], 0.05, 1); };
  S.fx_dok_ttukttak = function (t) { [0, 0.16].forEach(function (d) { kick(t + d, 0.5, true); smp(t + d, 'block', 0.4, 1.4, { punch: 1 }); bell(t + d, N[d ? 8 : 6], 0.07, 0.6, 0.9); }); };
  S.fx_dok_onefoot = function (t) { dkTaiko(t, 0.8); kick(t + 0.02, 0.7, true); fizz(t + 0.04, 8, 0.12, 0.4, 900); };
  S.fx_dok_lure = function (t) { dkWhistle(t, 0.8, 0.06, 520, 880); dkWhistle(t + 0.15, 0.7, 0.04, 990, 700); for (var i = 0; i < 3; i++) cBell(t + 0.1 + i * 0.12, N[7 + i], 0.04, 1.0); };
  S.smashWarp = function (t) { cTone(t, 'sine', 170, 38, 0.38, 0.55, 0.002, 0.2); cSweep(t, 0.32, 4200, 260, 0.2, 1.1, 'bandpass', 0.04); noise(t, 0.05, 0.3, 'highpass', 3000, 0.7, master); };
  S.dkWispHit = function (t) { dkWhistle(t, 0.5, 0.05, 700, 1100); cBell(t + 0.02, N[9], 0.04, 1.0); }; // 거의 들리지 않는 '스윽'
  S.dkWispLand = function (t) { cTone(t, 'sine', 300, 150, 0.9, 0.12, 0.02, 0.85); for (var i = 0; i < 4; i++) cBell(t + 0.05 + i * 0.09, N[Math.max(0, 8 - i * 2)], 0.035, 1.1); cheer(t + 0.25, 'cheer_big', 0.4, 2); };
  // (12/13) 땅을 흔들며 솟는 도깨비: 낮은 지진음 + 북 박동 + 으르렁 → 치켜든 방망이가 휘익 내려와요
  S.dkClubRise = function (t) { noise(t, 1.0, 0.32, 'lowpass', 140, 0.8, master); cTone(t, 'sine', 48, 36, 1.0, 0.5, 0.15, 0.2); for (var i = 0; i < 4; i++) dkTaiko(t + i * 0.13, 0.45 + i * 0.08); fizz(t + 0.05, 10, 0.12, 0.5, 500); dkGrowl(t + 0.35, 0.55, 0.16); cSweep(t + 0.55, 0.32, 300, 2800, 0.22, 1, 'lowpass', 0.9); cSweep(t + 0.84, 0.16, 2800, 500, 0.3, 1.2, 'bandpass', 0.2); };
  S.dkClubHit = function (t) { kick(t, 1); smp(t, 'hit_spike', 1, 0.6, { punch: 1 }); cTone(t, 'sine', 90, 40, 0.4, 0.5, 0.003, 0.15); dkTaiko(t + 0.01, 0.8); };
  S.dkClubLand = function (t) {
    duck(t); kick(t, 1); kick(t + 0.01, 1, true); cleanBoom(t, 1, true);
    smp(t, 'floor', 0.9, 0.6, { punch: 1 }); cTone(t, 'sine', 80, 28, 0.9, 0.9, 0.003, 0.12); cSweep(t, 0.8, 2600, 140, 0.4, 0.7, 'lowpass', 0.05);
    fizz(t + 0.04, 16, 0.18, 0.6, 800); dkGong(t + 0.03, 0.22); cheer(t + 0.12, 'cheer_big', 0.7, 2.4);
    // (12/13) 더 강렬하게: 갈라지는 굉음 + 2차 폭발 + 깊은 진동 꼬리 + 돌 무너짐
    noise(t, 0.09, 0.5, 'highpass', 2500, 0.7, master); smp(t + 0.005, 'hit_spike', 1, 0.45, { punch: 1 }); smp(t + 0.01, 'block', 0.8, 0.4, { punch: 1 });
    cTone(t, 'sine', 55, 18, 1.6, 0.9, 0.003, 0.25); cTone(t, 'triangle', 110, 30, 0.7, 0.4, 0.003, 0.2);
    kick(t + 0.16, 1); kick(t + 0.17, 1, true); cleanBoom(t + 0.16, 1, true); smp(t + 0.16, 'floor', 0.8, 0.5, { punch: 1 });
    noise(t + 0.1, 1.8, 0.35, 'lowpass', 160, 0.7, master); fizz(t + 0.25, 22, 0.16, 1.2, 400); dkGrowl(t + 0.2, 0.9, 0.22); dkGong(t + 0.2, 0.3);
  };

  // ---- (v27) 코스믹 리그: 코스믹 코트 단계 상승·빅뱅·은빛 혜성·우주 기믹 ----
  function cosPad(t, fs, d, vol) { fs.forEach(function (f, i) { cTone(t + i * 0.03, 'sine', f, f * 1.003, d, vol, 0.25, 0.85); cTone(t + i * 0.03, 'triangle', f * 2, f * 2.004, d * 0.8, vol * 0.25, 0.3, 0.9); }); }
  function cosSparkle(t, n, vol, span) { for (var i = 0; i < n; i++) cBell(t + i * (span / n), N[Math.min(10, 4 + (i * 3) % 7)], vol, 1.1); }
  S.cs_cosmos = function (t, e) {
    var lv = (e && e.level) || 1, pk = t + (e && e.len ? e.len : 1900) * 0.42 / 1000;
    duck(t); airSwell(t, 0.6 + lv * 0.15, 0.14 + lv * 0.03);
    cSweep(t + 0.05, pk - t, 300, 4200 + lv * 1200, 0.12 + lv * 0.03, 2, 'bandpass', 0.95); // 워프로 빨려 드는 바람
    cosSparkle(t + 0.1, 6 + lv * 3, 0.035, pk - t);
    var root = [0, 220, 196, 165][lv];
    cosPad(pk, lv >= 3 ? [root, root * 1.25, root * 1.5, root * 2, root * 2.5] : lv >= 2 ? [root, root * 1.25, root * 1.5, root * 2] : [root * 2, root * 2.5, root * 3], 1.6 + lv * 0.4, 0.06 + lv * 0.015);
    kick(pk, 0.5 + lv * 0.15, true); cTone(pk, 'sine', 80 + lv * 10, 28, 0.8 + lv * 0.3, 0.5 + lv * 0.12, 0.003, 0.3);
    for (var i = 0; i < 5 + lv * 2; i++) cBell(pk + 0.04 + i * 0.06, N[Math.min(10, 3 + i)], 0.06 - i * 0.004, 1.4 + lv * 0.3);
    if (lv >= 3) { cleanBoom(pk, 1, true); cSweep(pk, 1.4, 6000, 200, 0.3, 0.7, 'lowpass', 0.05); cheer(pk + 0.2, 'cheer_big', 0.5, 2.4); }
  };
  S.bangRise = function (t) { // 공이 떠올라 떨려요: 낮게 깔리는 우주의 울림 + 점점 빨라지는 맥동 + 상승 스윕
    cTone(t, 'sine', 55, 70, 2.6, 0.5, 0.8, 0.3); cTone(t, 'sawtooth', 110, 220, 2.5, 0.05, 1.2, 0.6, 700); noise(t, 2.5, 0.2, 'lowpass', 220, 0.8, master);
    cSweep(t + 0.2, 2.3, 200, 7000, 0.24, 3, 'bandpass', 0.98);
    for (var i = 0; i < 14; i++) { var q = t + 0.3 + 2.2 * (1 - Math.pow(1 - i / 14, 1.8)); kick(q, 0.2 + i * 0.03, true); }
    cosSparkle(t + 0.4, 16, 0.03, 2.0);
  };
  S.bigBang = function (t) { // 빅뱅: 모든 것이 한 번에 터지는 굉음 + 길게 울려 퍼지는 화음 + 함성
    duck(t); kick(t, 1); kick(t + 0.01, 1, true); cleanBoom(t, 1, true); cleanBoom(t + 0.08, 1, true);
    smp(t, 'hit_spike', 1, 0.4, { punch: 1 }); smp(t, 'floor', 1, 0.45, { punch: 1 }); smp(t + 0.02, 'shatter', 0.7, 0.8, { wet: 0.8 });
    cTone(t, 'sine', 60, 16, 2.4, 1, 0.003, 0.3); cTone(t, 'triangle', 120, 30, 1.2, 0.45, 0.003, 0.2); noise(t, 0.12, 0.6, 'highpass', 2500, 0.7, master);
    cSweep(t, 2.2, 8000, 120, 0.5, 0.6, 'lowpass', 0.04); fizz(t + 0.05, 30, 0.16, 1.6, 700);
    cosPad(t + 0.15, [131, 165, 196, 262, 330, 392], 3.2, 0.07); chord(t + 0.3, [0, 2, 4, 5, 7, 9, 10], 0.1, 2.8, 0.07);
    cheer(t + 0.25, 'cheer_big', 0.9, 3.2);
  };
  S.silverPre = function (t) { cSweep(t, 0.42, 600, 9000, 0.16, 4, 'bandpass', 0.98); for (var i = 0; i < 6; i++) cBell(t + i * 0.06, N[Math.min(10, 5 + i)], 0.04, 0.8); };
  S.recvHit = function (t, e) { var p = e ? Math.min(1, Math.max(0, (e.kmh - 85) / 60)) : 0.5; kick(t, 0.55 + 0.4 * p, true); noise(t, 0.12, 0.12 + 0.12 * p, 'bandpass', 1800, 0.9, master); cSweep(t + 0.01, 0.35, 3000, 500, 0.08 + 0.08 * p, 1.2, 'bandpass', 0.05); if (e && e.grade === 'perfect') zing(t + 0.02, 4200, 0.08); };
  S.exTing = function (t, e) { var n = e && e.i != null ? e.i : 0; bell(t, N[Math.min(10, 6 + n % 5)], 0.16, 1.6, 0.9); zing(t, 5600 + n * 500, 0.07); };
  S.exPour = function (t) { cSweep(t, 0.9, 9000, 700, 0.26, 1.6, 'bandpass', 0.15); for (var i = 0; i < 6; i++) cBell(t + i * 0.05, N[Math.min(10, 10 - i)], 0.05, 0.8); };
  // (12/15) 캐논 EX 바주카: 철컥 조립 → 차징(점점 높아지는 윙) → 발사 → 대폭발
  S.cnCharge = function (t) { duck(t); for (var i = 0; i < 4; i++) { var tc = t + [0.2, 0.34, 0.48, 0.6][i]; kick(tc, 0.5, true); noise(tc, 0.08, 0.3, 'bandpass', 2400 + i * 400, 3, master); cTone(tc, 'square', 900 - i * 80, 600, 0.06, 0.06, 0.002, 0.2); }
    cTone(t + 0.7, 'sawtooth', 70, 900, 1.15, 0.12, 0.2, 0.4, 2200); cTone(t + 0.7, 'sine', 140, 1800, 1.15, 0.1, 0.3, 0.5); cSweep(t + 0.7, 1.15, 300, 6000, 0.18, 2, 'bandpass', 0.95); };
  S.cnFire = function (t) { duck(t); kick(t, 1); kick(t + 0.015, 1, true); cleanBoom(t, 1, true); noise(t, 0.7, 0.45, 'lowpass', 1800, 0.8, master); cTone(t, 'sawtooth', 220, 40, 0.5, 0.25, 0.003, 0.3, 1200); };
  S.cnBoom = function (t) { duck(t); kick(t, 1); kick(t + 0.03, 1, true); cleanBoom(t, 1, true); cleanBoom(t + 0.12, 0.8, true); noise(t, 2.2, 0.5, 'lowpass', 600, 0.7, master); cTone(t, 'sine', 70, 22, 2, 0.7, 0.01, 0.5); for (var i = 0; i < 6; i++) noise(t + 0.2 + i * 0.13, 0.12, 0.12, 'bandpass', 3000 - i * 300, 2, master); };
  S.exBoom = function (t) { duck(t); kick(t, 1); kick(t + 0.02, 1, true); cleanBoom(t, 1, true); noise(t, 1.4, 0.4, 'lowpass', 700, 0.7, master); cTone(t, 'sine', 90, 28, 1.6, 0.6, 0.01, 0.5); for (var i = 0; i < 8; i++) cBell(t + 0.15 + i * 0.07, N[Math.min(10, 4 + i)], 0.05, 1.2); };
  S.silverHit = function (t) { kick(t, 1); smp(t, 'hit_spike', 1, 1.15, { punch: 1 }); zing(t, 5200, 0.2); zing(t + 0.02, 6800, 0.14); bell(t + 0.01, N[10], 0.16, 1.4, 0.95); bell(t + 0.04, N[8], 0.12, 1.4, 0.95); cSweep(t, 0.6, 9000, 1200, 0.3, 1.4, 'highpass', 0.05); };
  S.starHit = function (t, e) { var big = e && e.lv >= 3; for (var i = 0; i < (big ? 7 : 4); i++) cBell(t + 0.02 + i * 0.035, N[Math.min(10, 5 + i)], big ? 0.06 : 0.045, 0.9); if (big) zing(t, 4600, 0.1); };
  S.cosEnv = function (t, e) {
    var k = e && e.kind; duck(t);
    if (k === 'solar_wind') { cSweep(t, 2.2, 300, 2400, 0.34, 0.7, 'bandpass', 0.5); noise(t, 2.2, 0.18, 'lowpass', 900, 0.6, master); cTone(t, 'sine', 98, 104, 2, 0.2, 0.4, 0.5); }
    else if (k === 'gamma_burst') { cTone(t, 'sawtooth', 200, 1800, 0.7, 0.08, 0.05, 0.4, 3000); cSweep(t, 0.7, 800, 9000, 0.22, 4, 'bandpass', 0.98); }
    else if (k === 'black_hole') { cTone(t, 'sine', 140, 32, 2.6, 0.6, 0.1, 0.4); cTone(t, 'sawtooth', 70, 30, 2.4, 0.06, 0.3, 0.5, 400); cSweep(t, 2.4, 4000, 120, 0.28, 2, 'bandpass', 0.2); noise(t, 2.4, 0.2, 'lowpass', 180, 0.8, master); }
    else if (k === 'meteor_shower') { for (var i = 0; i < 7; i++) { var q = t + i * 0.22; cSweep(q, 0.5, 5000, 600, 0.14, 2, 'bandpass', 0.1); kick(q + 0.45, 0.35, true); } }
    for (var j = 0; j < 4; j++) cBell(t + 0.1 + j * 0.08, N[Math.min(10, 6 + j)], 0.04, 1.2);
  };
  S.cosGamma = function (t) { kick(t, 0.9); cleanBoom(t, 0.8, true); noise(t, 0.6, 0.4, 'highpass', 3000, 0.7, master); for (var i = 0; i < 10; i++) noise(t + 0.05 + i * 0.05, 0.02, 0.18, 'highpass', 6000, 1, master); cTone(t, 'square', 1500, 300, 0.5, 0.05, 0.002, 0.3, 4000); };
  S.silverLand = function (t, e) {
    duck(t); kick(t, 1); kick(t + 0.01, 1, true); cleanBoom(t, 1, true); smp(t, 'floor', 1, 0.7, { punch: 1 }); smp(t + 0.01, 'shatter', 0.8, 1.2, { wet: 0.7 });
    cTone(t, 'sine', 90, 26, 0.9, 0.8, 0.003, 0.15); cSweep(t, 0.9, 9000, 900, 0.36, 0.8, 'highpass', 0.04);
    for (var i = 0; i < 9; i++) cBell(t + 0.03 + i * 0.05, N[Math.max(0, 10 - i)], 0.06, 1.4);
    cheer(t + 0.12, 'cheer_big', 0.8, 2.6);
  };
  S.cs_comet_ex = function (t, e) { if (S.cs_comet_spike) S.cs_comet_spike(t, e); var p = t + 0.52; zing(p, 6200, 0.14); for (var i = 0; i < 6; i++) cBell(p + 0.05 + i * 0.05, N[Math.min(10, 5 + i)], 0.05, 1.2); };
  S.cs_gravity_set = function (t, e) { if (S.cs_aurora_set) S.cs_aurora_set(t, e); cTone(t + 0.5, 'sine', 160, 40, 1.0, 0.4, 0.01, 0.4); cSweep(t + 0.1, 0.9, 3000, 300, 0.14, 2, 'bandpass', 0.6); };
  S.cs_event_horizon = function (t, e) { if (S.cs_tidal_dig) S.cs_tidal_dig(t, e); cTone(t + 0.45, 'sine', 120, 30, 1.4, 0.5, 0.05, 0.4); cTone(t + 0.45, 'sawtooth', 60, 30, 1.2, 0.05, 0.2, 0.5, 300); };

  // ---- (12/17) 심해 리그: 물보라·물고기·향유고래·쓰나미·모래·소용돌이 ----
  function dsSplash(t, p) { // 물이 튀는 '촤악': 저음 퐁 + 걸러진 물 노이즈 + 물방울
    cTone(t, 'sine', 320 + 120 * p, 90, 0.18, 0.35 + 0.3 * p, 0.003, 0.3);
    cSweep(t, 0.35 + 0.4 * p, 4200, 700, 0.22 + 0.25 * p, 0.8, 'bandpass', 0.08);
    noise(t, 0.08, 0.25 + 0.2 * p, 'highpass', 3000, 0.7, master);
    fizz(t + 0.03, 6 + Math.round(10 * p), 0.1 + 0.06 * p, 0.35 + 0.3 * p, 500);
  }
  function dsUnder(t, d, vol) { // 물속 울림(낮게 웅웅)
    cTone(t, 'sine', 62, 48, d, vol, 0.2, 0.5); noise(t, d, vol * 0.6, 'lowpass', 260, 0.8, master);
  }
  function dsChomp(t, vol) { // 이빨이 닫히는 '콱'
    kick(t, 0.35, true); noise(t, 0.05, vol, 'bandpass', 1600, 2.5, master); cTone(t, 'square', 260, 120, 0.06, vol * 0.25, 0.002, 0.1, 1400);
    noise(t + 0.06, 0.04, vol * 0.7, 'bandpass', 2400, 3, master);
  }
  var DS_FISH_NOTE = { piranha: [6, 8], whiteshark: [3, 6, 8], squid: [2, 5, 7], whale: [1, 3, 5, 8] };
  S.dsFish = function (t, e) { // 샤크 발동: 물에서 튀어 오르는 물보라 + 물고기별 질감 + 짧은 차임
    var f = e && e.fish || 'piranha', big = f === 'whiteshark' ? 0.8 : f === 'squid' ? 0.7 : 0.55;
    dsSplash(t, big); cSweep(t, 0.3, 600, 3800, 0.12, 2, 'bandpass', 0.9);
    if (f === 'piranha') { for (var i = 0; i < 3; i++) dsChomp(t + 0.12 + i * 0.07, 0.16); }
    else if (f === 'whiteshark') { cTone(t + 0.05, 'sawtooth', 90, 55, 0.5, 0.08, 0.05, 0.4, 500); dsChomp(t + 0.2, 0.28); dsUnder(t, 0.6, 0.18); }
    else if (f === 'squid') { for (var j = 0; j < 4; j++) cTone(t + 0.08 + j * 0.06, 'sine', 300 - j * 30, 160, 0.12, 0.08, 0.01, 0.4); noise(t + 0.1, 0.35, 0.12, 'lowpass', 500, 2, master); }
    (DS_FISH_NOTE[f] || []).forEach(function (n, k) { cBell(t + 0.06 + k * 0.06, N[n], 0.05, 1.0); });
  };
  S.dsBleedTick = function (t) { kick(t, 0.5, true); noise(t, 0.09, 0.2, 'bandpass', 500, 2, master); cTone(t, 'sine', 150, 55, 0.22, 0.2, 0.004, 0.15); }; // 출혈 틱: 묵직한 '퍽'
  S.dsBite = function (t, e) { // 상대에게 옮겨 붙음: 물어뜯기 + 출혈 '츄왁'
    var sq = e && e.fish === 'squid';
    if (sq) { for (var i = 0; i < 3; i++) { noise(t + i * 0.09, 0.12, 0.2, 'bandpass', 700 - i * 100, 3, master); cTone(t + i * 0.09, 'sine', 220, 120, 0.15, 0.12, 0.01, 0.3); } }
    else { dsChomp(t, 0.3); dsChomp(t + 0.11, 0.22); }
    noise(t + 0.05, 0.25, 0.14, 'bandpass', 900, 1.5, master); cTone(t + 0.04, 'sine', 180, 70, 0.3, 0.2, 0.005, 0.2);
  };
  S.dsPierce = function (t) { // 블로킹 관통 히트스탑 순간: 물 칼날이 벽에 박히는 '쉭-챙'(풀릴 때 dsPierceGo가 부서지는 소리)
    cSweep(t - 0.05, 0.22, 1200, 9000, 0.22, 3, 'bandpass', 0.9); smp(t, 'shatter', 0.45, 1.3, { wet: 0.5 }); zing(t, 5200, 0.12); dsSplash(t + 0.01, 0.5);
    dsChomp(t + 0.2, 0.55); dsChomp(t + 0.26, 0.4); // (12/17) 백상아리가 블로킹을 물어뜯는 '콰직'
  };
  S.dsPierceGo = function (t) { kick(t, 1); smp(t, 'shatter', 0.8, 1.1, { wet: 0.6 }); cSweep(t, 0.5, 9000, 900, 0.32, 1, 'highpass', 0.05); cTone(t, 'sine', 120, 40, 0.5, 0.6, 0.003, 0.2); dsSplash(t + 0.02, 0.7); for (var i = 0; i < 6; i++) cBell(t + 0.03 + i * 0.03, N[Math.min(10, 4 + i)], 0.05, 0.7); };
  S.dsWhaleRise = function (t) { // 향유고래가 솟아요: 깊은 물속 굉음 + 고래 울음 + 솟구치는 물기둥
    duck(t); dsUnder(t, 1.3, 0.4); cSweep(t + 0.1, 1.0, 200, 3000, 0.3, 1.2, 'bandpass', 0.9);
    cTone(t + 0.15, 'sine', 180, 320, 0.7, 0.12, 0.2, 0.8); cTone(t + 0.6, 'sine', 300, 150, 0.6, 0.1, 0.15, 0.8); // 고래 울음(올라갔다 내려가요)
    dsSplash(t + 0.9, 1); kick(t + 0.9, 0.8, true);
  };
  S.dsWhaleBoom = function (t) { // 착수 대폭발
    duck(t); kick(t, 1); kick(t + 0.01, 1, true); cleanBoom(t, 1, true); dsSplash(t, 1); dsSplash(t + 0.08, 1);
    smp(t, 'floor', 0.8, 0.6, { punch: 1 }); cSweep(t, 1.6, 5000, 200, 0.45, 0.6, 'lowpass', 0.05); fizz(t + 0.2, 30, 0.14, 1.4, 400);
    cheer(t + 0.15, 'cheer_big', 0.7, 2.6);
  };
  S.dsTsunami = function (t) { // 쓰나미: 점점 커지는 파도 굉음
    duck(t); cSweep(t, 2.4, 250, 1800, 0.17, 0.6, 'lowpass', 0.35); noise(t, 2.6, 0.1, 'lowpass', 500, 0.7, master); // (12/17 Song) 쓰나미 소리 절반 이하로
    cSweep(t + 0.3, 1.8, 2500, 600, 0.09, 0.8, 'bandpass', 0.3); cTone(t, 'sine', 55, 45, 2.2, 0.14, 0.4, 0.4); fizz(t + 0.5, 16, 0.04, 1.8, 600);
  };
  S.dsWaveHit = function (t, e) { if (e && e.heal) { dsSplash(t, 0.35); cBell(t + 0.05, N[8], 0.05, 0.9); cBell(t + 0.12, N[10], 0.04, 0.9); } else { dsSplash(t, 0.8); kick(t, 0.5, true); } };
  S.dsTsuHit = function (t, e) { if (e && e.heal) { dsSplash(t, 0.15); cBell(t + 0.05, N[8], 0.025, 0.9); cBell(t + 0.12, N[10], 0.02, 0.9); } else { dsSplash(t, 0.35); kick(t, 0.22, true); } }; // 쓰나미 파도 닿는 소리(작게)
  S.dsSand = function (t) { // 모래 바닥: 모래가 '사악' 흩날리는 소리 + 묵직한 착지
    kick(t, 0.4, true); cSweep(t, 0.5, 6000, 2000, 0.2, 0.5, 'highpass', 0.05);
    for (var i = 0; i < 8; i++) noise(t + 0.02 + Math.random() * 0.4, 0.03, 0.08, 'highpass', 5000 + Math.random() * 3000, 1, master);
  };
  S.dsTidal = function (t) { // 타이달 디그EX: 몸을 감는 물 소용돌이
    cSweep(t, 0.9, 300, 2600, 0.22, 2, 'bandpass', 0.6); cSweep(t + 0.2, 0.9, 2600, 400, 0.16, 2, 'bandpass', 0.4); fizz(t + 0.1, 14, 0.1, 0.9, 500); cBell(t + 0.1, N[7], 0.05, 1.1);
  };
  S.cs_shark_fish = function (t, e) { // 샤크 발동 컷신(1.75초): 물속으로 + 상어가 지나가는 울림 → 물고기가 튀어나오며 물보라·차임
    duck(t); duck(t + 0.9); dsUnder(t, 1.6, 0.35); cSweep(t + 0.05, 0.9, 200, 1400, 0.25, 1, 'bandpass', 0.5);
    cTone(t + 0.2, 'sawtooth', 70, 50, 0.8, 0.06, 0.2, 0.5, 400);
    S.dsFish(t + 0.68, e); kick(t + 0.68, 0.9, true); cleanBoom(t + 0.68, 0.7, true);
    chord(t + 0.75, [3, 5, 7, 10], 0.08, 1.4, 0.05);
  };
  S.cs_sand_set = function (t) { // 4스텝 컷신: 모래 바람이 휘몰아쳐요
    duck(t); airSwell(t, 0.5, 0.14); for (var i = 0; i < 14; i++) noise(t + 0.05 + i * 0.035, 0.05, 0.08, 'highpass', 4500 + (i % 4) * 900, 1, master);
    var p = t + 0.52; kick(p, 0.9, true); cleanBoom(p, 0.7, true); cSweep(p, 0.9, 7000, 1500, 0.3, 0.5, 'highpass', 0.05); chord(p + 0.04, [2, 4, 7, 9], 0.07, 1.3, 0.06);
  };
  S.cs_tsunami = function (t) { // 4스텝 컷신: 거대한 파도가 덮쳐요
    duck(t); cSweep(t, 0.55, 200, 2200, 0.3, 0.7, 'lowpass', 0.9);
    var p = t + 0.52; kick(p, 1); cleanBoom(p, 1, true); dsSplash(p, 1); cSweep(p, 1.6, 3000, 200, 0.4, 0.6, 'lowpass', 0.1); chord(p + 0.05, [1, 3, 5, 8], 0.08, 1.5, 0.06);
  };
  S.cs_tidal_ex = function (t) { // 4스텝 컷신: 물 소용돌이
    duck(t); S.dsTidal(t + 0.05); var p = t + 0.52; kick(p, 0.8, true); cleanBoom(p, 0.8, true); fizz(p, 20, 0.12, 0.8, 500); chord(p + 0.04, [2, 4, 7, 9, 10], 0.07, 1.4, 0.05);
  };

  // 특성 컷신별 소리(기 모으기, 타격)
  var CUT_SFX = { cannon: ['cannonPre', 'cannonHit'], ace: ['masterPre', 'masterHit'], blaster: ['cannonPre', 'blasterHit'], sniper: ['sniperPre', 'sniperHit'],
    clutch: ['masterPre', 'cannonHit'], quickstep: ['guardPre', 'guardHit'], safehands: ['guardPre', 'guardHit'] };
  function cues(rp) {
    if (rp._sfx) return rp._sfx;
    var L = [], digT = {};
    (rp.superDigs || []).forEach(function (d) { digT[Math.round(d.t)] = 1; L.push({ t: d.t, fn: 'dig', e: d }); });
    (rp.powerRecvs || []).forEach(function (d) { L.push({ t: d.t, fn: 'recvHit', e: d }); }); // (12/14) 강한 스파이크 리시브 충격음(리시브 소리에 겹쳐요)
    (rp.touches || []).forEach(function (e) {
      var a = e.action;
      if (a === 'serve') L.push({ t: e.t, fn: 'serve', e: e });
      else if (a === 'receive') { if (!digT[Math.round(e.t)]) L.push({ t: e.t, fn: e.slide ? 'slide' : 'receive', e: e }); }
      else if (a === 'set') L.push({ t: e.t, fn: 'set', e: e });
      else if (a === 'spike' && e.skill === 'dokkaebi') { L.push({ t: e.t, fn: e.variant === 'wisp' ? 'dkWispHit' : 'dkClubHit', e: e }); if (e.variant !== 'wisp') L.push({ t: e.t - 1000, fn: 'dkClubRise', e: e }); } // (v25)
      else if (a === 'spike') L.push({ t: e.t, fn: 'spike', e: e });
      if (a === 'spike' && e.kmh >= 180) L.push({ t: e.t, fn: 'smashWarp', e: e }); // (12/13) 180km/h 이상 타격: 공기가 찌그러지는 '훅' 소리
      else if (a === 'free' && e.third) L.push({ t: e.t, fn: 'cover', e: e });
      else if (a === 'dump' || a === 'free') L.push({ t: e.t, fn: 'soft', e: e });
      else if (a === 'block') L.push({ t: e.t, fn: e.result === 'stuff' ? 'stuff' : 'blockTouch', e: e });
    });
    (rp.cannons || []).forEach(function (c) {
      var M = CUT_SFX[c.kind] || CUT_SFX.cannon;
      L.push({ t: c.t - 89, fn: M[0], e: c }); L.push({ t: c.t + 0.5, fn: M[1], e: c });
      if (c.landX != null && c.finT != null && c.finT - c.t > 120) L.push({ t: c.finT, fn: 'cutFin', e: c });
    });
    var megaT = (rp.megaImpacts || []).filter(function (m) { return m.ground !== false; }).map(function (m) { return m.t; });
    (rp.balls || []).forEach(function (b) {
      if (b.end !== 'ground') return;
      var tg = b.t + b.ms, v = Math.sqrt(b.vx * b.vx + b.vy * b.vy);
      if (b.kind === 'spike') {
        var dk = (rp.dokkaebi || []).filter(function (o) { return Math.abs(o.landT - tg) < 40; })[0];
        if (dk) { L.push({ t: tg, fn: dk.variant === 'wisp' ? 'dkWispLand' : 'dkClubLand', e: dk }); return; } // (v25) 도깨비 수호신 착지
        var bm = (rp.booms || []).filter(function (m) { return Math.abs(m.t - tg) < 40; })[0];
        if (bm) { L.push({ t: tg, fn: bm.key === 'silver' ? 'silverLand' : 'boom', e: { key: bm.key, p: bm.power } }); return; } // (v27) 은빛 혜성 착지는 전용 소리 // 스킬 스파이크는 스킬별 지면 폭발음이 smash·바닥음을 대신해요
        var mega = megaT.some(function (m) { return Math.abs(m - tg) < 80; });
        if (mega) { L.push({ t: tg - 300, fn: 'smashPre' }); L.push({ t: tg, fn: 'smash' }); }
        else { var kmh = v * 3.6; L.push({ t: tg, fn: 'spikeFloor', e: { t: tg, p: Math.max(0, Math.min(1, (kmh - 40) / 80)) } }); }
        return;
      }
      var bs = (rp.booms || []).filter(function (m) { return b.kind === 'serve' && Math.abs(m.t - tg) < 40; })[0];
      if (bs) { L.push({ t: tg, fn: 'boom', e: { key: bs.key, p: bs.power } }); return; }
      L.push({ t: tg, fn: 'ground', k: Math.max(0, Math.min(1, (v - 6) / 22)) });
    });
    var T = rp.touches || [];
    (rp.points || []).forEach(function (e) {
      // 서브 에이스: 마지막 서브 뒤 받기 실패로 바로 끝난 점수
      var k = -1; for (var i = T.length - 1; i >= 0; i--) if (T[i].t <= e.t && T[i].action === 'serve') { k = i; break; }
      var after = k < 0 ? 9 : T.filter(function (x, j) { return j > k && x.t <= e.t; }).length;
      var ace = k >= 0 && after <= 1 && (e.reason === 'reception_fail' || e.reason === 'ace');
      L.push({ t: e.t + 150, fn: ace ? 'ace' : 'point', e: e });
      if (e.reason === 'out' || e.reason === 'net' || e.reason === 'set_miss') L.push({ t: e.t + 20, fn: 'miss', e: e });
      // 세트·매치 포인트가 새로 생긴 순간
      try {
        var a1 = rp.stateAt(e.t + 300).gamePoint, a0 = rp.stateAt(e.t - 60).gamePoint;
        if (a1 && (!a0 || a0.team !== a1.team || !!a0.match !== !!a1.match)) L.push({ t: e.t + 900, fn: 'gamePoint', e: { match: !!a1.match } });
      } catch (err) {}
    });
    (rp.cutscenes || []).forEach(function (c) { if (S['cs_' + c.key]) L.push({ t: c.t, fn: 'cs_' + c.key, e: c }); });
    (rp.infield || []).forEach(function (f) { if ((f.step < 4 || (f.key.slice(0, 4) === 'dok_' && !(rp.cutscenes || []).some(function (q) { return Math.abs(q.t - f.t0) < 5; }))) && S['fx_' + f.key]) L.push({ t: f.t0, fn: 'fx_' + f.key, e: f }); }); // (v23) 3스텝 액티브 발동음(컷신이 없는 것만)
    (rp.effects || []).forEach(function (e) { if (e.kind === 'penetration') L.push({ t: e.t, fn: 'pierce', e: e }); });
    (rp.netHits || []).forEach(function (e) { L.push({ t: e.t, fn: 'net', e: e }); });
    (rp.downs || []).forEach(function (e) { L.push({ t: e.t, fn: 'down', e: e }); });
    // 상황 배너 소리(ACE는 아래 득점 소리에 이미 있어요). SAVED는 득점 '띵-동'과 겹치지 않게 조금 뒤에
    (rp.cues || []).forEach(function (e) {
      if (e.kind === 'rally') L.push({ t: e.t, fn: 'rally', e: e });
      else if (e.kind === 'saved') L.push({ t: e.t + 420, fn: 'saved', e: e });
      else if (e.kind === 'deuce') L.push({ t: e.t + 60, fn: 'deuce', e: e });
    });
    (rp.timeouts || []).forEach(function (e) { L.push({ t: e.t, fn: 'whistle', long: false }); });
    (rp.setEnds || []).forEach(function (e) { L.push({ t: e.t, fn: 'whistle', long: true }); if (e.t < (rp.durationMs || 1e12) - 200) L.push({ t: e.t + 1, fn: 'setWin', e: e }); });
    (rp.momentum || []).forEach(function (e) { if (e.on && e.fresh !== false) L.push({ t: e.t + 200, fn: 'momentum', e: e }); });
    (rp.comebacks || []).forEach(function (e) { if (e.on) L.push({ t: e.t + 200, fn: 'comeback', e: e }); });
    (rp.cosmicCues || []).forEach(function (q) { if (S[q.fn]) L.push(q); }); // (v27) 코스믹 리그
    if (rp.durationMs) L.push({ t: rp.durationMs - 1, fn: 'final' });
    L.sort(function (a, b) { return a.t - b.t; });
    rp._sfx = L;
    return L;
  }

  function tick(rp, prev, now) {
    if (!on || prev == null || !(now > prev) || now - prev > 1500) return;
    var a = audio(); if (!a || a.state !== 'running') return;
    load();
    var L = cues(rp), at = a.currentTime + 0.01, n = 0;
    for (var i = 0; i < L.length && n < 6; i++) {
      var c = L[i];
      if (c.t <= prev) continue;
      if (c.t > now) break;
      n++;
      try {
        if (c.fn === 'ground') S.ground(at, c.k, c.t);
        else if (c.fn === 'whistle') whistle(at, c.long);
        else S[c.fn](at, c.e || {});
      } catch (err) { /* 소리 오류는 화면에 영향 없게 */ }
    }
  }

  root.CourtSfx = {
    tick: tick,
    isOn: function () { return on; },
    toggle: function () {
      on = !on;
      try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch (e) {}
      if (on) { unlock(); if (ctx) setTimeout(function () { S.set(ctx.currentTime + 0.02, {}); }, 150); }
      else if (crowd) { try { crowd.s.stop(); } catch (e) {} crowd = null; }
      return on;
    },
    loaded: function () { return Object.keys(bufs).length; },
    play: function (name, e) { var a = audio(); if (!a) return; unlock(); if (name === 'whistle') whistle(a.currentTime + 0.02, e && e.long); else if (name === 'groundK') S.ground(a.currentTime + 0.02, e); else S[name](a.currentTime + 0.02, e || {}); }
  };
})(typeof window !== 'undefined' ? window : this);
