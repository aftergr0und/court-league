(function () {
  'use strict';

  var DAY = 24 * 60 * 60 * 1000;
  var $ = function (s) { return document.querySelector(s); };
  var view = $('#view');

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  function fmtTime(ms) { var d = new Date(ms); return pad(d.getMonth() + 1) + '.' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function fmtDur(ms) {
    var m = Math.max(0, Math.floor(ms / 60000)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
    if (d) return d + '일 ' + h + '시간';
    if (h) return h + '시간 ' + mi + '분';
    return mi + '분';
  }
  function pct(r) { return Math.round(r * 100) + '%'; }
  function signed(n) { return (n > 0 ? '+' : '') + n; }
  // 재화·노력처럼 커지는 숫자는 세 자리마다 쉼표
  function num(n) { return n == null ? '' : Number(n).toLocaleString('ko-KR'); }
  // 요청을 보내는 동안 버튼을 잠그고 글자를 바꿔요. 돌려받은 함수를 부르면 원래대로.
  function busy(b, label) {
    var old = b.textContent; b.disabled = true; b.textContent = label;
    return function () { b.disabled = false; b.textContent = old; };
  }
  /* ---------- 티어 엠블럼 v2 (12/12 Song 요청 '더 멋있게') ----------
   * 금속 테두리 + 어두운 안쪽 판 + 위쪽 광택. 단계가 오를수록 실루엣이 커지고 장식이 붙어요:
   * 브론즈(원)·실버(육각)·골드(방패) 갈매기표 1~3 → 플래티넘(마름모+작은 날개) → 다이아(보석+날개)
   * → 마스터(별+큰 날개) → 정복자(방패+금관+빛살+날개) / 챔피언(월계관+왕관). */
  var TIER_ART = { // [밝은 금속, 어두운 금속, 안쪽 판 위, 안쪽 판 아래, 강조]
    bronze: ['#F2B486', '#8A4A22', '#6B3A1E', '#3A1D0C', '#FFD3AE'],
    silver: ['#F1F5F8', '#7D8B98', '#4E5A66', '#262E36', '#FFFFFF'],
    gold: ['#FFE58A', '#B07A08', '#7A520A', '#3D2803', '#FFF4C4'],
    platinum: ['#B8FFF5', '#16897E', '#0F5C55', '#06302C', '#E9FFFB'],
    diamond: ['#D3DDFF', '#3647D8', '#24309A', '#10164F', '#F3F6FF'],
    master: ['#ECCBFF', '#7A2BC2', '#4E1585', '#240840', '#FFF0FF'],
    conqueror: ['#FFB0A0', '#A3122A', '#6E0A1B', '#33030B', '#FFE08A'],
    champion: ['#FFE58A', '#B8860B', '#1E2422', '#0A0D0C', '#FFF4C4']
  };
  var tierUid = 0;
  function tierChev(n, cx, y0) {
    var gap = 5.6, ys = [];
    for (var i = 0; i < n; i++) ys.push(y0 - (n - 1) * gap / 2 + i * gap);
    return ys.map(function (y) { return '<path d="M' + (cx - 6.2) + ' ' + (y + 2.8) + ' L' + cx + ' ' + (y - 2.4) + ' L' + (cx + 6.2) + ' ' + (y + 2.8) + '" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>'; }).join('');
  }
  // 날개(왼쪽을 그리고 거울로 오른쪽). size 1 = 작은 날개
  function tierWings(fill, s) {
    var L = '<path d="M13 14.5 C9 13.6 5.2 11 3 6.6 C6.6 8.8 9.8 9.4 13.4 9.4 Z M12.6 19.2 C8 18.8 4.2 16.6 1.8 12.6 C5.6 14.4 8.8 15 12.8 14.8 Z M13 24 C8.8 24 5.2 22.4 2.8 19.4 C6.2 20.6 9.2 21 13 20.2 Z" fill="' + fill + '"/>';
    return '<g transform="translate(20 20) scale(' + s + ') translate(-20 -20)">' + L + '<g transform="matrix(-1 0 0 1 40 0)">' + L + '</g></g>';
  }
  function tierIcon(id, name, cls) {
    var a = TIER_ART[id] || TIER_ART.bronze, u = 'tg' + (tierUid++);
    var M = 'url(#' + u + 'm)', F = 'url(#' + u + 'f)', G = 'url(#' + u + 'g)';
    var defs = '<linearGradient id="' + u + 'm" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="' + a[0] + '"/><stop offset=".55" stop-color="' + a[1] + '"/><stop offset="1" stop-color="' + a[0] + '" stop-opacity=".9"/></linearGradient>' +
      '<linearGradient id="' + u + 'f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + a[2] + '"/><stop offset="1" stop-color="' + a[3] + '"/></linearGradient>' +
      '<linearGradient id="' + u + 'g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>';
    var rim = ' stroke="' + a[3] + '" stroke-width="1" stroke-linejoin="round"';
    var body = '';
    if (id === 'silver') {
      body = '<path d="M20 2.6 L35 11.3 V28.7 L20 37.4 L5 28.7 V11.3 Z" fill="' + M + '"' + rim + '/>' +
        '<path d="M20 7.4 L30.9 13.7 V26.3 L20 32.6 L9.1 26.3 V13.7 Z" fill="' + F + '"/>' + tierChev(2, 20, 20.5) +
        '<path d="M20 7.4 L30.9 13.7 V18 C25 15.8 15 15.8 9.1 18 V13.7 Z" fill="' + G + '"/>';
    } else if (id === 'gold') {
      body = '<path d="M20 2.2 L34.5 7.4 V19 C34.5 28 28.4 33.8 20 37.8 C11.6 33.8 5.5 28 5.5 19 V7.4 Z" fill="' + M + '"' + rim + '/>' +
        '<path d="M20 6.4 L30.6 10.2 V19 C30.6 25.8 26 30.4 20 33.4 C14 30.4 9.4 25.8 9.4 19 V10.2 Z" fill="' + F + '"/>' + tierChev(3, 20, 20) +
        '<path d="M20 6.4 L30.6 10.2 V16 C24 13.6 16 13.6 9.4 16 V10.2 Z" fill="' + G + '"/>' +
        '<path d="M20 0.6 L21.2 3 L23.8 3.3 L21.9 5 L22.4 7.6 L20 6.4 L17.6 7.6 L18.1 5 L16.2 3.3 L18.8 3 Z" fill="' + a[4] + '" stroke="' + a[1] + '" stroke-width=".5"/>';
    } else if (id === 'platinum') {
      body = tierWings(M, 0.92) +
        '<path d="M20 2.4 L33.2 20 L20 37.6 L6.8 20 Z" fill="' + M + '"' + rim + '/>' +
        '<path d="M20 7.6 L29 20 L20 32.4 L11 20 Z" fill="' + F + '"/>' +
        '<path d="M20 12.6 L24.6 20 L20 27.4 L15.4 20 Z" fill="' + a[4] + '"/><path d="M20 12.6 L24.6 20 H15.4 Z" fill="#fff" opacity=".7"/>' +
        '<path d="M20 7.6 L29 20 C25 17.6 15 17.6 11 20 Z" fill="' + G + '"/>';
    } else if (id === 'diamond') {
      body = tierWings(M, 1.05) +
        '<path d="M11.6 5.5 H28.4 L35.4 14.5 L20 36.5 L4.6 14.5 Z" fill="' + M + '"' + rim + '/>' +
        '<path d="M13.2 8.8 H26.8 L31.2 14.6 L20 31 L8.8 14.6 Z" fill="' + F + '"/>' +
        '<path d="M8.8 14.6 H31.2 M13.2 8.8 L16.4 14.6 L20 31 L23.6 14.6 L26.8 8.8 M16.4 14.6 L20 8.9 L23.6 14.6" fill="none" stroke="' + a[4] + '" stroke-opacity=".85" stroke-width="1.1" stroke-linejoin="round"/>' +
        '<path d="M13.2 8.8 H26.8 L31.2 14.6 H8.8 Z" fill="' + G + '"/>';
    } else if (id === 'master') {
      body = tierWings(M, 1.18) +
        '<path d="M20 1.2 L24 10.4 L34 9.2 L28 17.4 L34 25.6 L24 24.4 L20 33.6 L16 24.4 L6 25.6 L12 17.4 L6 9.2 L16 10.4 Z" fill="' + M + '"' + rim + ' transform="translate(0 2)"/>' +
        '<path d="M20 11.4 L26.2 15 V22.2 L20 25.8 L13.8 22.2 V15 Z" fill="' + F + '" transform="translate(0 2)"/>' +
        '<path d="M20 13.8 L23.6 19.4 L20 25 L16.4 19.4 Z" fill="' + a[4] + '"/><path d="M20 13.8 L23.6 19.4 H16.4 Z" fill="#fff" opacity=".75"/>' +
        '<circle cx="20" cy="19.4" r="7" fill="' + a[0] + '" opacity=".18"/>' +
        '<path d="M20 3.2 L24 12.4 L34 11.2 L31 15.3 C25 13 15 13 9 15.3 L6 11.2 L16 12.4 Z" fill="' + G + '"/>';
    } else if (id === 'conqueror') {
      var rays = '';
      for (var r = -3; r <= 3; r++) rays += '<path d="M20 21 L18.9 2.5 L21.1 2.5 Z" fill="' + a[4] + '" opacity=".6" transform="rotate(' + (r * 26) + ' 20 21)"/>';
      body = rays + tierWings(M, 1.22) +
        '<path d="M20 9 L31.5 13 V21.6 C31.5 28.6 26.6 33.4 20 37.6 C13.4 33.4 8.5 28.6 8.5 21.6 V13 Z" fill="' + M + '"' + rim + '/>' +
        '<path d="M20 12.4 L28.2 15.2 V21.6 C28.2 26.8 24.8 30.6 20 33.6 C15.2 30.6 11.8 26.8 11.8 21.6 V15.2 Z" fill="' + F + '"/>' +
        '<path d="M20 16.2 L21.6 20.2 L25.8 20.4 L22.5 23 L23.7 27.2 L20 24.8 L16.3 27.2 L17.5 23 L14.2 20.4 L18.4 20.2 Z" fill="' + a[4] + '"/>' +
        '<path d="M12.2 9.6 L13 2.6 L16.4 5.6 L20 0.6 L23.6 5.6 L27 2.6 L27.8 9.6 Z" fill="' + a[4] + '" stroke="#8A5A00" stroke-width=".6" stroke-linejoin="round"/>' +
        '<circle cx="20" cy="6.4" r="1.2" fill="#D3263F"/>' +
        '<path d="M20 12.4 L28.2 15.2 V19 C23 17.2 17 17.2 11.8 19 V15.2 Z" fill="' + G + '"/>';
    } else if (id === 'champion') {
      var leaves = '';
      for (var k = 0; k < 6; k++) { // 왼쪽 월계수 잎(아래 → 왼쪽 위), 오른쪽은 거울
        var ang = 112 + k * 24, rad = ang * Math.PI / 180, x = 20 + 15.2 * Math.cos(rad), y = 21 + 15.2 * Math.sin(rad);
        leaves += '<ellipse cx="' + x.toFixed(2) + '" cy="' + y.toFixed(2) + '" rx="1.7" ry="3.6" fill="' + M + '" stroke="' + a[1] + '" stroke-width=".4" transform="rotate(' + (ang + 20) + ' ' + x.toFixed(2) + ' ' + y.toFixed(2) + ')"/>';
      }
      body = leaves + '<g transform="matrix(-1 0 0 1 40 0)">' + leaves + '</g>' +
        '<circle cx="20" cy="21" r="11.5" fill="' + F + '" stroke="' + a[0] + '" stroke-width="1.6"/>' +
        '<path d="M13.4 25.2 L14 16.4 L17.2 19.4 L20 14 L22.8 19.4 L26 16.4 L26.6 25.2 Z" fill="' + a[0] + '" stroke="' + a[1] + '" stroke-width=".6" stroke-linejoin="round"/><rect x="13.4" y="26.2" width="13.2" height="2" rx="1" fill="' + a[0] + '"/>' +
        '<path d="M20 9.5 A11.5 11.5 0 0 1 31 17 C25 14.8 15 14.8 9 17 A11.5 11.5 0 0 1 20 9.5 Z" fill="' + G + '"/>';
    } else { // bronze
      body = '<circle cx="20" cy="20" r="16" fill="' + M + '"' + rim + '/><circle cx="20" cy="20" r="11.8" fill="' + F + '"/>' + tierChev(1, 20, 20.5) +
        '<path d="M8.2 18 A11.8 11.8 0 0 1 31.8 18 C25 15.6 15 15.6 8.2 18 Z" fill="' + G + '"/>';
    }
    return '<svg class="temb' + (cls ? ' ' + cls : '') + '" viewBox="0 0 40 40" role="img" aria-label="' + esc(name || id) + '"><title>' + esc(name || id) + '</title><defs>' + defs + '</defs>' + body + '</svg>';
  }
  function tierBadge(t) { return '<span class="tier t-' + esc(t.id) + '">' + tierIcon(t.id, t.name) + esc(t.name) + '</span>'; }
  // 점수 기준 다음 티어(챔피언 제외)와 진행률
  function tierProgress(rating) {
    var tiers = (state.data && state.data.rules && state.data.rules.tiers) || [];
    var cur = null, next = null;
    tiers.forEach(function (t) { if (rating >= t.min) cur = t; else if (!next) next = t; });
    if (!cur || !next) return null;
    return { cur: cur, next: next, remaining: next.min - rating, f: Math.max(0, Math.min(1, 1 - (next.min - rating) / ((next.min - Math.max(cur.min, next.min - 100)) || 100))) };
  }

  var state = {
    data: null, dataError: null,
    me: null, meInfo: null, meLoading: false,
    adminToken: null, overview: null, issuedPins: null,
    confirm: null, confirmTimer: null,
    pinDraft: {}, openSig: '', autoWatched: {}, watch: null, clockOffset: 0,
    picker: { step: 'list', player: null, err: '', force: false },
    shop: null, shopErr: null, shopOffset: 0, shopLoadedAt: 0, shopLoading: false, buyConfirm: null, rerollConfirm: false,
    shopTab: 'normal', stageTab: 'normal', snackMarket: null, snackOffset: 0, snackConfirm: null, snackTransitionLoad: false,
    adminMarket: null, legends: null, legendEdit: null, legendGrant: null, traits: null,
    trainConfirm: null, trainOpen: null, adminDetail: {},
    teamSort: lsGet('court-team-sort') || '', traitPos: lsGet('court-trait-pos') || '', traitQ: '',
    matchMode: lsGet('court-match-mode') || 'friend', playSub: ['match', 'stage', 'live'].indexOf(lsGet('court-play-sub')) >= 0 ? lsGet('court-play-sub') : 'match', rbotQ: '', lastSum: null,
    tick: 0
  };
  var POS_NAME = { S: '세터', L: '리베로', WS: '윙스파이커' };
  function pinDigits() { return (state.data && state.data.rules && state.data.rules.loginPinDigits) || 4; }
  try { state.me = JSON.parse(lsGet('court-me') || 'null'); } catch (e) { state.me = null; }

  /* ---------- 통신 ---------- */
  function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    var tok = lsGet('court-token');
    if (tok) headers['x-token'] = tok;
    if (opts.admin && state.adminToken) headers['x-admin-token'] = state.adminToken;
    return fetch(path, { method: opts.method || 'GET', headers: headers, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .catch(function () { var err = new Error('서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요.'); err.code = 'network'; throw err; })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) {
          if (!res.ok) {
            var err = new Error(json.error || '요청에 실패했어요.');
            err.status = res.status; err.code = json.code; err.data = json;
            throw err;
          }
          return json;
        });
      });
  }
  function handleErr(e) {
    if (e && e.code === 'no_session') { forgetMe(); toast('이름을 다시 선택해 주세요.'); openPicker(); return; }
    if (e && e.code === 'no_admin') { state.adminToken = null; state.overview = null; render(); }
    toast(e && e.message ? e.message : '문제가 생겼어요.');
  }

  var toastTimer = null;
  function toast(msg) {
    var t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.classList.remove('show'); }, 3200);
  }

  function forgetMe() {
    lsSet('court-token', null); lsSet('court-me', null);
    state.me = null; state.meInfo = null; state.openSig = '';
    updateWho(); updateAlerts();
  }

  /* ---------- 데이터 읽기 ---------- */
  function loadState() {
    return api('/api/state').then(function (d) { state.data = d; state.dataError = null; }).catch(function (e) { state.dataError = e.message; });
  }
  // 이미 불러오는 중이면 그 요청을 그대로 돌려줘요. (예전에는 곧바로 끝난 약속을 돌려줘서,
  // 경기 탭을 새로 열면 '불러오는 중 → 다시 그리기'가 끝없이 반복되며 화면이 멈췄어요.)
  var meReq = null;
  function loadMe() {
    if (!state.me) return Promise.resolve();
    if (meReq) return meReq;
    state.meLoading = true;
    meReq = api('/api/me').then(function (info) {
      state.meInfo = info;
      state.me = { id: info.me.id, name: info.me.name };
      lsSet('court-me', JSON.stringify(state.me));
      updateAlerts();
    }).catch(handleErr).then(function () { state.meLoading = false; meReq = null; });
    return meReq;
  }

  /* ---------- 라우팅 ---------- */
  function parseHash() {
    var h = location.hash.replace(/^#/, ''), i = h.indexOf('=');
    var name = i >= 0 ? h.slice(0, i) : h, id = i >= 0 ? decodeURIComponent(h.slice(i + 1)) : '';
    if (name === 'market') name = 'shop'; // 예전 주소
    if (['ranking', 'match', 'stage', 'live', 'shop', 'team', 'player', 'traits', 'admin', 'watch', 'patch'].indexOf(name) < 0) name = 'ranking';
    return { name: name, id: id };
  }
  function updateTabs(name) {
    if (['match', 'stage', 'live'].indexOf(name) >= 0) { state.playSub = name; lsSet('court-play-sub', name); }
    var matchTab = $('#tab-match');
    if (matchTab) matchTab.href = '#' + state.playSub;
    ['ranking', 'match', 'shop', 'team', 'player', 'traits'].forEach(function (n) {
      var a = $('#tab-' + n); if (!a) return;
      if (n === name || (n === 'match' && ['stage', 'live', 'watch'].indexOf(name) >= 0)) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }
  function playNav(cur) {
    var liveCount = (state.data && state.data.live || []).length;
    return '<nav class="play-tabs" aria-label="경기 종류">' + [['match', 'PvP'], ['stage', '스테이지'], ['live', '중계']].map(function (item) {
      return '<a href="#' + item[0] + '"' + (cur === item[0] ? ' class="on" aria-current="page"' : '') + '>' + item[1] + (item[0] === 'live' && liveCount ? ' <i class="live-dot" aria-hidden="true"></i>' : '') + '</a>';
    }).join('') + '</nav>';
  }
  function updateWho() {
    var b = $('#who');
    var myRow = state.me && state.data && state.data.ranking.filter(function (r) { return r.playerId === state.me.id; })[0];
    if (state.me) b.innerHTML = (myRow ? tierIcon(myRow.tier.id, myRow.tier.name) : '') + esc(state.me.name) + '<small>변경</small>';
    else b.textContent = '로그인 / 시작하기';
  }

  function render() {
    var v = parseHash();
    stopWatch();
    document.body.classList.toggle('watching', v.name === 'watch'); // 중계 화면은 코트를 넓게
    updateTabs(v.name);
    updateWho();
    updateAlerts();
    updatePatchBar();
    if (v.name === 'patch') return renderPatch();
    if (v.name === 'watch') return renderWatch(v.id);
    if (v.name === 'admin') return renderAdmin();
    if (v.name === 'live') return renderLive();
    if (!state.data) {
      var loadingNav = v.name === 'match' ? playNav('match') : v.name === 'stage' ? playNav('stage') : '';
      view.innerHTML = loadingNav + (state.dataError
        ? '<div class="empty"><span>' + esc(state.dataError) + '</span><button type="button" class="btn" data-act="retry">다시 불러오기</button></div>'
        : '<p class="empty">불러오는 중…</p>');
      return;
    }
    if (v.name === 'match') return renderMatch();
    if (v.name === 'stage') return renderStage();
    if (v.name === 'traits') return renderTraits();
    if (v.name === 'shop') return renderShop();
    if (v.name === 'team') return renderTeam();
    if (v.name === 'player') return renderPlayer(v);
    renderRanking();
  }

  /* ---------- 패치 내역 (12/13) ----------
   * public/patch-notes.json(최신이 맨 앞). 아직 안 본 새 패치가 있으면 탭 아래에 알림 줄을 보여 줘요(본 것은 localStorage). */
  function loadPatchNotes() {
    return fetch('/patch-notes.json', { cache: 'no-cache' }).then(function (r) { return r.json(); })
      .then(function (j) { state.patch = (j && j.notes) || []; updatePatchBar(); if (parseHash().name === 'patch') renderPatch(); })
      .catch(function () { state.patch = state.patch || []; });
  }
  function updatePatchBar() {
    var bar = $('#patch-bar'); if (!bar) return;
    var latest = state.patch && state.patch[0], name = parseHash().name;
    var show = !!latest && lsGet('court-patch-seen') !== latest.id && name !== 'patch' && name !== 'watch' && name !== 'admin';
    bar.hidden = !show;
    if (show) bar.innerHTML = '<span class="pb-new">NEW</span><span class="grow">패치 노트 · ' + esc(latest.title) + '</span><span class="pb-go">보기 ›</span>';
  }
  function renderPatch() {
    if (!state.patch) { view.innerHTML = '<p class="empty">불러오는 중…</p>'; loadPatchNotes(); return; }
    if (state.patch[0]) lsSet('court-patch-seen', state.patch[0].id);
    updatePatchBar();
    view.innerHTML = '<h2 class="patch-h">패치 내역</h2>' + (state.patch.length ? state.patch.map(function (n, i) {
      return '<section class="card patch-card"><div class="patch-top"><strong>' + esc(n.title) + '</strong>' + (i === 0 ? '<span class="pb-new">최신</span>' : '') + '<time>' + esc(n.date) + '</time></div>' +
        '<ul>' + (n.items || []).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul></section>';
    }).join('') : '<p class="empty">아직 패치 내역이 없어요.</p>');
  }

  /* ---------- 순위 ---------- */
  function bannerHtml(d) {
    if (d.champion) {
      return '<section class="banner champ"><p class="eyebrow">현재 챔피언</p><p class="bn-name"><a href="#player=' + encodeURIComponent(d.champion.playerId) + '">' + esc(d.champion.name) + '</a></p>' +
        '<p class="bn-sub">1위를 ' + fmtDur(d.champion.heldMs) + ' 동안 지키는 중</p></section>';
    }
    if (d.leaderProgress) {
      var lp = d.leaderProgress, segs = '', n = Math.round(d.rules.champion.holdMs / DAY);
      for (var i = 0; i < n; i++) segs += '<i style="--f:' + Math.round(Math.min(1, Math.max(0, (lp.heldMs - i * DAY) / DAY)) * 100) + '"></i>';
      return '<section class="banner"><p class="eyebrow">챔피언 도전 중</p><p class="bn-name"><a href="#player=' + encodeURIComponent(lp.playerId) + '">' + esc(lp.name) + '</a></p>' +
        '<div class="segbar" role="img" aria-label="1위 유지 ' + fmtDur(lp.heldMs) + '">' + segs + '</div>' +
        '<p class="bn-sub muted">1위를 ' + n + '일 지키면 챔피언! 앞으로 ' + fmtDur(lp.remainingMs) + ' 남았어요.</p></section>';
    }
    return '<section class="banner"><p class="eyebrow">챔피언</p><p class="bn-sub muted">아직 1위가 없어요. 경기를 치르면 1위가 생겨요.</p></section>';
  }

  function recentMatchesHtml(d) {
    return d.recent.length
      ? '<section class="card"><h2>최근 경기</h2><ul class="recent">' + d.recent.map(function (m) {
        return '<li><strong>' + esc(m.winnerName) + '</strong> 승 · ' + esc(m.loserName) + ' 패 <span class="dl pos">+' + m.delta + '</span><time>' + fmtTime(m.at) + '</time></li>';
      }).join('') + '</ul></section>' : '';
  }
  function liveMatchesHtml(d) {
    return (d.live || []).length
      ? '<section class="card"><h2><span class="live-dot"></span>지금 중계 중</h2><ul class="recent">' + d.live.map(function (m) {
        var ft = m.featured === 'pvp' ? '<span class="lv-feat">주요 경기 · PvP</span>' : m.featured === 'stage' ? '<span class="lv-feat stg">주요 경기 · 스테이지</span>' : '';
        return '<li' + (m.featured ? ' class="lv-top"' : '') + '>' + ft + '<strong>' + esc(m.aName) + '</strong> vs <strong>' + esc(m.bName) + '</strong><a class="rp" href="#watch=' + encodeURIComponent(m.id) + '">보러 가기 ▶</a></li>';
      }).join('') + '</ul></section>' : '<div class="empty"><span>지금 중계 중인 경기가 없어요.</span></div>';
  }
  function renderLive() {
    var nav = playNav('live');
    if (!state.data) { view.innerHTML = nav + '<p class="empty">불러오는 중…</p>'; return; }
    view.innerHTML = nav + liveMatchesHtml(state.data) + recentMatchesHtml(state.data);
  }

  function renderRanking() {
    var d = state.data, meId = state.me && state.me.id;
    var list;
    if (!d.ranking.length) {
      list = '<div class="empty"><span>아직 등록된 선수가 없어요. 관리자에게 등록을 요청하세요.</span></div>';
    } else {
      list = '<ol class="rank">' + d.ranking.map(function (r) {
        var sub = r.games ? r.w + '승 ' + r.l + '패 · 승률 ' + pct(r.rate) : '아직 경기가 없어요';
        return '<li><a class="rrow' + (r.playerId === meId ? ' me' : '') + '" href="#player=' + encodeURIComponent(r.playerId) + '">' +
          '<span class="rk">' + (r.rank || '-') + '</span>' + tierIcon(r.tier.id, r.tier.name, 'rt') +
          '<span><span class="rname">' + esc(r.name) + '</span>' + (r.playerId === meId ? '<span class="mine">나</span>' : '') + '<span class="rsub">' + esc(r.tier.name) + (r.ovr != null ? ' · 팀 종합 ' + r.ovr : '') + ' · ' + sub + '</span></span>' +
          '<span class="rpt' + (r.games ? '' : ' zero') + '">' + r.rating + '</span></a></li>';
      }).join('') + '</ol>';
    }
    var recent = recentMatchesHtml(d);
    var rules = d.rules;
    var tiers = rules.tiers.map(function (t) { return '<li>' + esc(t.name) + (t.min ? ' · ' + t.min + '점 이상' : ' · ' + rules.tiers[1].min + '점 미만') + '</li>'; }).join('');
    var rulesHtml = '<details class="rules"><summary>티어와 점수 규칙</summary><ul>' +
      '<li>경기는 서버가 선수 능력치로 시뮬레이션해서 승패를 정해요. 끝나는 순간 아래 점수 규칙으로 반영돼요.</li>' +
      '<li>모두 ' + rules.startRating + '점에서 시작하고, 이기면 점수를 얻고 지면 같은 만큼 잃어요. 강한 상대를 이길수록 많이 올라요. (ELO, K=' + rules.k + ')</li>' + tiers +
      '<li>' + esc(rules.champion.name) + ' · 1위를 ' + Math.round(rules.champion.holdMs / DAY) + '일 동안 계속 지키면 얻는 최고 티어예요. 1위를 빼앗기면 사라져요.</li></ul></details>';
    view.innerHTML = bannerHtml(d) + list + recent + rulesHtml;
  }

  /* ---------- 경기 ---------- */
  function renderMatch() {
    if (!state.me) {
      view.innerHTML = playNav('match') + '<div class="empty"><span>경기를 신청하려면 먼저 로그인하세요.</span><button type="button" class="btn primary" data-act="open-picker">로그인 / 처음 시작하기</button></div>';
      return;
    }
    if (!state.meInfo) {
      view.innerHTML = '<p class="empty">불러오는 중…</p>';
      loadMe().then(function () { if (parseHash().name === 'match') render(); });
      return;
    }
    var info = state.meInfo, d = state.data;
    var others = d.ranking.filter(function (r) { return r.playerId !== state.me.id; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
    var autoIds = {};
    (d.players || []).forEach(function (p) { if (p.autoAccept) autoIds[p.id] = true; });
    var noPin = !!(state.data && state.data.rules && state.data.rules.matchPin === false); // 서버가 PIN 없이 바로 경기를 시작하는 모드
    // 프로필·결과 화면의 '경기 신청'에서 넘어오면 그 상대를, 아니면 지난번에 신청한 상대를 미리 골라 둬요.
    var want = parseHash().id || lsGet('court-last-opp');
    if (parseHash().id) state.matchMode = 'friend';
    var opts = others.map(function (r) { return '<option value="' + esc(r.playerId) + '"' + (r.playerId === want ? ' selected' : '') + '>' + esc(r.name) + ' · ' + r.rating + '점' + (r.ovr != null ? ' · 팀 종합 ' + r.ovr : '') + (!noPin && autoIds[r.playerId] ? ' · 자동 수락' : '') + '</option>'; }).join('');
    // 지금 해야 할 일(신청 받음·시작·방금 끝난 경기)을 위에, 새 경기 고르기는 아래 탭으로 나눠요.
    // (12/12 Song 요청: PvP 탭에서 가상 팀 경기(랭크 상대·연습)를 없앴어요. 혼자 하기는 스테이지 탭에서.)
    state.matchMode = 'friend';
    view.innerHTML = playNav('match') +
      '<section class="card me-card" id="me-card"></section>' +
      '<div id="open-area"></div>' +
      '<section class="card" data-panel="friend"><h2>PvP 경기 신청</h2><p class="hint">PvP는 한 번에 한 명하고만 할 수 있어요.</p>' +
      (others.length
        ? '<label class="field"><span>상대 선수</span><select id="opp">' + opts + '</select></label>' +
          (noPin
            ? '<button type="button" class="btn primary" data-act="create">경기 신청</button>' +
              '<p class="hint">신청한 뒤 "경기 시작"을 누르면 시작돼요.</p>'
            : '<button type="button" class="btn primary" data-act="create">신청하고 PIN 만들기</button>' +
              '<p class="hint">PIN을 상대에게 알려 주세요. "자동 수락" 상대는 바로 시작할 수 있어요.</p>')
        : '<p class="muted">신청할 수 있는 다른 선수가 아직 없어요.</p>') +
      '</section><section class="card stg-promo"><p><strong>혼자 하고 싶다면 스테이지</strong></p><p class="muted">가상 팀과의 경기는 스테이지 탭으로 옮겼어요. 깬 스테이지를 다시 하면 재화를 모을 수 있어요.</p><a class="btn" href="#stage">스테이지로 가기</a></section>';
    state.openSig = '';
    showMatchMode();
    updateMatchParts();
  }
  // 친구 · 랭크 상대 · 연습 중 고른 것만 보여 줘요(선택은 기억해 둬요).
  function showMatchMode() {
    if (['friend', 'rbot', 'practice'].indexOf(state.matchMode) < 0) state.matchMode = 'friend';
    Array.prototype.forEach.call(view.querySelectorAll('[data-panel]'), function (p) { p.hidden = p.dataset.panel !== state.matchMode; });
    Array.prototype.forEach.call(view.querySelectorAll('[data-act="match-mode"]'), function (b) { b.setAttribute('aria-pressed', String(b.dataset.mode === state.matchMode)); });
  }

  // 랭크 가상 상대 사다리(점수는 고정, 내 점수는 매번 다시 받아서 '줄어드는 상대' 표시를 맞춰요)
  // 티어별로 묶고(<details>) 내 티어만 펼쳐 둬요. 팀마다 테마·한 줄 소개·포지션별 특성 이름을 보여 줘요.
  // 위에는 내 점수와 가까운 상대 3팀을 '추천'으로 따로 보여 줘요(diff: 내 점수와의 차이).
  function rbotRow(t, diff) {
    var tr = ['S', 'L', 'WS'].map(function (pos) { var x = t.members[pos]; return x && x.trait ? pos + ' ' + x.trait.label : ''; }).filter(Boolean);
    var q = [t.name, t.themeName, t.tagline || t.desc].concat(tr).join(' ').toLowerCase();
    return '<div class="practice-row rbot-row" data-q="' + esc(q) + '"><div class="grow"><strong>' + esc(t.name) + '</strong> ' + gradeBadge(t.grade) + ' <span class="muted">' + t.rating + '점' + (diff != null ? ' (' + (diff === 0 ? '±0' : signed(diff)) + ')' : '') + ' · Lv ' + t.level + '</span>' +
      (t.gap ? ' <span class="chip">점수·재화 감소</span>' : '') +
      '<div class="muted rbot-sub"><b>' + esc(t.themeName || '') + '</b> · ' + esc(t.tagline || t.desc || '') + '</div>' +
      (tr.length ? '<div class="muted rbot-sub">' + esc(tr.join(' · ')) + '</div>' : '') + '</div>' +
      '<button type="button" class="btn small" data-act="rbot" data-id="' + esc(t.id) + '">도전</button></div>';
  }
  function rbotHtml(p) {
    var groups = [], idx = {};
    p.bots.forEach(function (t) {
      var k = t.tier.id || t.tier.base;
      if (idx[k] == null) { idx[k] = groups.length; groups.push({ id: k, base: t.tier.base, bots: [] }); }
      groups[idx[k]].bots.push(t);
    });
    var mine = (p.myTier && (p.myTier.id || p.myTier.base)) || null;
    var openOne = groups.some(function (g) { return g.id === mine; }) ? mine : (groups[0] && groups[0].id);
    // 추천: 점수·재화가 줄지 않는 상대 중 나보다 높은 팀 2개 + 바로 아래 팀 1개
    var fair = p.bots.filter(function (t) { return !t.gap; }).slice().sort(function (a, b) { return a.rating - b.rating; });
    var above = fair.filter(function (t) { return t.rating >= p.myRating; }), below = fair.filter(function (t) { return t.rating < p.myRating; });
    var rec = below.slice(-Math.max(1, 3 - Math.min(2, above.length))).concat(above.slice(0, 2));
    return (rec.length ? '<div class="rbot-rec"><h3>추천 상대</h3>' + rec.map(function (t) { return rbotRow(t, t.rating - p.myRating); }).join('') + '</div>' : '') +
      groups.map(function (g) {
        var lo = g.bots[0].rating, hi = g.bots[g.bots.length - 1].rating, open = g.id === openOne;
        return '<details class="rbot-tier"' + (open ? ' open data-def="1"' : '') + '><summary><strong>' + esc(g.base) + '</strong> <span class="muted">' + g.bots.length + '팀 · ' + lo + (hi !== lo ? '~' + hi : '') + '점' + (g.id === mine ? ' · 내 티어' : '') + '</span></summary>' +
          g.bots.map(function (t) { return rbotRow(t); }).join('') + '</details>';
      }).join('') + '<p class="muted rbot-none" hidden>검색한 팀이 없어요.</p>';
  }
  // 검색어에 맞는 팀만 보여 줘요. 지우면 처음처럼 내 티어만 펼쳐요.
  function filterRbots() {
    var box = $('#rbot-list'); if (!box) return;
    var q = state.rbotQ.trim().toLowerCase(), found = 0;
    var rec = box.querySelector('.rbot-rec'); if (rec) rec.hidden = !!q;
    Array.prototype.forEach.call(box.querySelectorAll('.rbot-tier'), function (d) {
      var n = 0;
      Array.prototype.forEach.call(d.querySelectorAll('.rbot-row'), function (r) { var hit = !q || r.dataset.q.indexOf(q) >= 0; r.hidden = !hit; if (hit) n += 1; });
      d.hidden = !n; d.open = q ? n > 0 : !!d.dataset.def; found += n;
    });
    var none = box.querySelector('.rbot-none'); if (none) none.hidden = !(q && !found);
  }
  function loadRbots() {
    var box = $('#rbot-list');
    if (!box) return;
    api('/api/ranked-bot').then(function (p) { state.rbots = p; var b2 = $('#rbot-list'); if (b2) { b2.innerHTML = rbotHtml(p); filterRbots(); } }).catch(function (e) {
      var b2 = $('#rbot-list'); if (b2) b2.innerHTML = '<p class="muted">랭크 상대를 불러오지 못했어요.</p>';
      handleErr(e);
    });
  }

  // 연습 상대 5팀 목록(고정이라 한 번만 불러와요)
  function practiceHtml(p) {
    var gp = (state.practice && state.practice.effort) || {};
    return p.teams.map(function (t) {
      var tr = ['S', 'L', 'WS'].map(function (pos) { var x = t.members[pos]; return x && x.trait ? x.trait.label : ''; }).filter(Boolean);
      return '<div class="practice-row"><div class="grow"><strong>' + esc(t.name) + '</strong> ' + gradeBadge(t.grade) + ' <span class="muted">Lv ' + t.level + ' · ' + esc(t.label) + ' · 종합 ' + t.ovr.team + '</span>' +
        '<div class="muted" style="font-size:.85rem">' + esc(t.desc) + (tr.length ? ' 특성: ' + esc(tr.join(', ')) : '') + '</div></div>' +
        '<button type="button" class="btn small" data-act="practice" data-id="' + esc(t.id) + '">도전</button></div>';
    }).join('') + '<p class="muted" style="font-size:.8rem">노력 보상: 승리 ' + (gp.win || 0) + ' · 패배 ' + (gp.loss || 0) + '</p>';
  }
  function loadPractice() {
    var box = $('#practice-list');
    if (!box) return;
    if (state.practice) { box.innerHTML = practiceHtml(state.practice); return; }
    api('/api/practice').then(function (p) { state.practice = p; var b2 = $('#practice-list'); if (b2) b2.innerHTML = practiceHtml(p); }).catch(handleErr);
  }

  /* ---------- 스테이지 (12/12) ----------
   * 장(브론즈~정복자)마다 카드 지도로 보여 줘요. 브론즈~골드는 갈래 길, 플래티넘·다이아는 한 줄, 마스터·정복자는 관문 → 도전 팀들 → 보스.
   * 같은 줄(layer)은 앞 줄 팀을 이겨야 열려요. 스테이지 경기는 한 번에 하나만 할 수 있어요. */
  var STAGE_MODE = { branch: '갈래 길', linear: '한 팀씩', challenge: '도전' };
  function renderStage() {
    if (!state.me) {
      view.innerHTML = playNav('stage') + '<div class="empty"><span>스테이지에 도전하려면 먼저 로그인하세요.</span><button type="button" class="btn primary" data-act="open-picker">로그인 / 처음 시작하기</button></div>';
      return;
    }
    view.innerHTML = playNav('stage') + '<div id="stage-root">' + (state.stages ? '' : '<p class="empty">불러오는 중…</p>') + '</div>';
    if (state.stages) paintStages();
    loadStages();
  }
  var stagesReq = null;
  function loadStages() {
    if (stagesReq) return stagesReq;
    stagesReq = api('/api/stages').then(function (p) { state.stages = p; if (parseHash().name === 'stage') paintStages(); })
      .catch(handleErr).then(function () { stagesReq = null; });
    return stagesReq;
  }
  // 장 안에서의 줄 번호: 앞 장에서 이어지거나 처음이면 0, 아니면 (같은 장 선행 팀 중 가장 깊은 줄 + 1)
  function stageLayers(ch) {
    var depth = {}, inCh = {};
    ch.stages.forEach(function (s) { inCh[s.id] = true; });
    ch.stages.forEach(function (s) {
      var d = 0;
      s.from.forEach(function (f) { if (inCh[f.id] && depth[f.id] != null) d = Math.max(d, depth[f.id] + 1); });
      depth[s.id] = d;
    });
    var rows = [];
    ch.stages.forEach(function (s) { (rows[depth[s.id]] = rows[depth[s.id]] || []).push(s); });
    return rows.filter(Boolean);
  }
  function stageTraits(t) {
    return ['S', 'L', 'WS'].map(function (pos) {
      var x = t.members[pos]; if (!x) return '';
      var tr = [x.trait && x.trait.label, x.extraTrait && x.extraTrait.label].filter(Boolean).join('+');
      return tr ? '<span class="stg-tr"><b>' + pos + '</b> ' + esc(tr) + '</span>' : '';
    }).join('');
  }
  function stageLockText(s) {
    var names = s.from.map(function (f) { return (f.cleared ? '✓ ' : '') + f.name; });
    if (s.from.length <= 1) return esc(names[0] || '') + '을(를) 이기면 열려요';
    if (s.need >= s.from.length) return esc(names.join(', ')) + '을(를) 모두 이기면 열려요';
    if (s.need === 1) return esc(names.join(' 또는 ')) + '을(를) 이기면 열려요';
    var got = s.from.filter(function (f) { return f.cleared; }).length;
    return esc(names.join(', ')) + ' 중 ' + s.need + '팀을 이기면 열려요 (' + got + '/' + s.need + ')';
  }
  function stageCard(s, p) {
    // 이 스테이지로 진행 중인 경기(첫 클리어 도전 또는 다시 하기 여러 개)
    var t = s.team, act = p.active, reps = p.replays || [], repMax = p.replayMax || 1;
    var running = (act && act.stage === s.id ? [act] : []).concat(reps.filter(function (m) { return m.stage === s.id; }));
    var mineActive = running.length > 0, repFull = reps.length >= repMax;
    var tag = s.final ? '<span class="stg-tag fin">FINAL</span>' : s.boss ? '<span class="stg-tag boss">BOSS</span>' : s.gate ? '<span class="stg-tag gate">관문</span>' : '';
    var head = '<div class="stg-top"><span class="stg-no">' + s.no + '</span>' + tag +
      (s.status === 'cleared' ? '<span class="stg-st ok">✓ 클리어</span>' : s.status === 'locked' ? '<span class="stg-st">🔒</span>' : mineActive ? '<span class="stg-st live">진행 중</span>' : '<span class="stg-st new">도전 가능</span>') + '</div>';
    var name = '<div class="stg-name"><strong>' + esc(t.name) + '</strong> ' + gradeBadge(t.grade) + '</div>' +
      '<div class="muted stg-meta">Lv ' + t.level + ' · 종합 ' + t.ovr.team + (t.themeName ? ' · <b>' + esc(t.themeName) + '</b>' : '') + (t.boost ? ' · <span class="stg-boost">강화 +' + t.boost + '</span>' : '') + (s.points ? ' · <span class="stg-pts">' + s.points + '점 내기</span>' : '') + '</div>';
    if (s.status === 'locked') {
      return '<article class="stg-card locked">' + head + name + '<p class="stg-lock">' + stageLockText(s) + '</p>' +
        '<p class="stg-rw">첫 클리어 <b class="money">+' + num(s.reward.currency) + '</b> · 노력 <b class="eff">+' + num(s.reward.effort) + '</b></p></article>';
    }
    var btn;
    var watchBtns = running.map(function (m, i) { return '<a class="btn primary small" href="#watch=' + encodeURIComponent(m.id) + '">경기 보기' + (running.length > 1 ? ' ' + (i + 1) : '') + '</a>'; }).join('');
    if (s.status === 'cleared') btn = watchBtns + '<button type="button" class="btn small" data-act="stage" data-id="' + esc(s.id) + '"' + (repFull ? ' disabled title="다시 하기는 동시에 ' + repMax + '경기까지예요"' : '') + '>' + (mineActive ? '하나 더 ' : '') + '다시 도전</button>';
    else if (mineActive) btn = watchBtns;
    else btn = '<button type="button" class="btn primary small" data-act="stage" data-id="' + esc(s.id) + '"' + (act ? ' disabled' : '') + '>도전</button>';
    var rw = s.status === 'cleared'
      ? '<p class="stg-rw muted">다시 깨면 +' + num(s.replayReward.currency) + (s.replayRate ? ' (' + Math.round(s.replayRate * 100) + '%)' : '') + ' · 노력 +' + num(s.replayReward.effort) + '</p>'
      : '<p class="stg-rw">첫 클리어 <b class="money">+' + num(s.reward.currency) + '</b> · 노력 <b class="eff">+' + num(s.reward.effort) + '</b></p>';
    return '<article class="stg-card ' + s.status + (s.boss ? ' boss' : '') + (mineActive ? ' live' : '') + '">' + head + name +
      '<p class="stg-tag-line muted">' + esc(t.tagline || '') + '</p><div class="stg-trs">' + stageTraits(t) + '</div>' + rw + '<div class="stg-act">' + btn + '</div></article>';
  }
  function paintStages() {
    var root = $('#stage-root'), p = state.stages; if (!root || !p) return;
    // 다시 그려도 펼쳐 둔 장은 그대로 두어요
    var openNow = state.stageOpen || {};
    Array.prototype.forEach.call(root.querySelectorAll('details[data-ch]'), function (d) { openNow[d.dataset.ch] = d.open; });
    state.stageOpen = openNow;
    var cur = null; // 지금 도전할 수 있는 스테이지가 있는 첫 장
    var normalCh = p.chapters.filter(function (ch) { return !ch.special; }), specialCh = p.chapters.filter(function (ch) { return ch.special; });
    normalCh.forEach(function (ch) { if (!cur && ch.stages.some(function (s) { return s.status === 'open'; })) cur = ch.id; });
    var nTot = 0, nClr = 0; normalCh.forEach(function (ch) { nTot += ch.total; nClr += ch.cleared; });
    var f = nTot ? nClr / nTot : 0;
    var head = '<section class="card stg-head"><div class="stg-prog"><span><b>' + nClr + '</b> / ' + nTot + ' 스테이지</span><span class="muted">' + Math.round(f * 100) + '%</span></div>' +
      '<div class="stg-bar"><i style="width:' + (f * 100).toFixed(1) + '%"></i></div>' +
      (p.active ? '<div class="stg-active"><span><span class="live-dot"></span>새 도전 · <strong>' + esc(p.active.stageName || p.active.otherName) + '</strong></span><a class="btn primary small" href="#watch=' + encodeURIComponent(p.active.id) + '">경기 보기</a></div>' : '') +
      (p.replays || []).map(function (m) { return '<div class="stg-active"><span><span class="live-dot"></span>다시 하기 · <strong>' + esc(m.stageName || m.otherName) + '</strong></span><a class="btn small" href="#watch=' + encodeURIComponent(m.id) + '">경기 보기</a></div>'; }).join('') +
      '<p class="hint">새 스테이지 도전은 한 번에 하나, 깬 스테이지 다시 하기는 동시에 ' + (p.replayMax || 1) + '경기까지 (' + (p.replays || []).length + '/' + (p.replayMax || 1) + ') 할 수 있어요. 처음 이기면 큰 보상, 다시 이기면 그 보상의 ' + Math.round(((p.replay && p.replay.currencyRateMin) || 0) * 100) + '~' + Math.round(((p.replay && p.replay.currencyRateMax) || 0) * 100) + '%(어려운 팀일수록 많이)를 받아요. 점수(ELO)는 바뀌지 않아요.</p>' +
      '</section>';
    var body = normalCh.map(function (ch) {
      var open = openNow[ch.id] != null ? openNow[ch.id] : ch.id === cur;
      var rows = stageLayers(ch);
      var inner = ch.unlocked
        ? '<p class="muted stg-desc">' + esc(ch.desc) + '</p>' + (ch.daily ? '<p class="stg-daily">↻ 매일 오전 5시에 초기화되고 팀 라인업이 바뀌어요 · <b id="conq-reset">' + esc(conqLeft(ch, p)) + '</b></p>' : '') + rows.map(function (row, i) {
          return (i ? '<div class="stg-link" aria-hidden="true">▼</div>' : '') + '<div class="stg-row n' + Math.min(row.length, 3) + '">' + row.map(function (s) { return stageCard(s, p); }).join('') + '</div>';
        }).join('')
        : '<p class="muted stg-desc">앞 장의 보스를 이기면 열려요. ' + esc(ch.desc) + '</p>';
      return '<details class="stg-ch t-' + esc(ch.tier) + (ch.unlocked ? '' : ' locked') + '" data-ch="' + esc(ch.id) + '"' + (open ? ' open' : '') + '>' +
        '<summary>' + tierIcon(ch.tier, ch.name) + '<strong>' + esc(ch.name) + '</strong><span class="chip">' + esc(STAGE_MODE[ch.mode] || '') + '</span>' + (ch.daily ? '<span class="chip stg-daily-chip">매일 초기화</span>' : '') +
        '<span class="muted stg-cnt">' + ch.cleared + '/' + ch.total + (ch.cleared === ch.total ? ' ✓' : '') + '</span></summary>' + inner + '</details>';
    }).join('');
    // (12/15 Song 요청) 도깨비 리그는 끝났어요(서버가 더 보내지 않아요). 코스믹 리그를 스테이지 맨 위에 펼쳐서 보여줘요.
    var eventHtml = specialCh.filter(function (ch) { return ch.id === 'cosmic' || ch.id === 'deepsea'; }).sort(function (a, b) { return (dkPeriod(b, p).st === 'on' ? 1 : 0) - (dkPeriod(a, p).st === 'on' ? 1 : 0); }).map(function (ch) { return ch.id === 'deepsea' ? deepseaLeagueHtml(ch, p) : csLeagueHtml(ch, p); }).join('');
    var eventLive = specialCh.some(function (ch) { return (ch.id === 'deepsea' || ch.id === 'cosmic') && dkPeriod(ch, p).st === 'on'; });
    var tabs = '<div class="mk-filter cx-tabs" role="tablist" aria-label="스테이지 종류"><button type="button" class="btn small' + (state.stageTab !== 'event' ? ' on' : '') + '" data-act="stage-tab" data-tab="normal">일반</button><button type="button" class="btn small' + (state.stageTab === 'event' ? ' on' : '') + '" data-act="stage-tab" data-tab="event">이벤트' + (eventLive ? ' <i class="live-dot" aria-hidden="true"></i>' : '') + '</button></div>';
    root.innerHTML = tabs + (state.stageTab === 'event' ? (eventHtml || '<div class="empty"><span>지금 열린 이벤트 스테이지가 없어요.</span></div>') : head + body);
    dkTick();
  }

  /* ---------- (v25) 스페셜 스테이지: 도깨비 리그(매트 블랙 테마) ---------- */
  function dkLeft(ms) {
    if (ms <= 0) return '0분';
    var d = Math.floor(ms / 86400000), h = Math.floor(ms % 86400000 / 3600000), m = Math.floor(ms % 3600000 / 60000);
    return (d ? d + '일 ' : '') + (d || h ? h + '시간 ' : '') + (d ? '' : m + '분');
  }
  function dkPeriod(ch, p) {
    var off = p.now ? p.now - Date.now() : 0, t = Date.now() + off; // 서버 시계 기준
    if (ch.from && t < ch.from) return { st: 'soon', text: '곧 열려요 · ' + dkLeft(ch.from - t) + ' 뒤' };
    if (ch.until && t >= ch.until) return { st: 'closed', text: '기간이 끝났어요' };
    return { st: 'on', text: ch.until ? '남은 기간 ' + dkLeft(ch.until - t) : '진행 중' };
  }
  // (v26) 정복자: 다음 초기화까지 남은 시간
  function conqLeft(ch, p) {
    if (!ch.resetAt) return '';
    var off = p.now ? p.now - Date.now() : 0, t = Date.now() + off;
    return '초기화까지 ' + dkLeft(ch.resetAt - t);
  }
  var dkTimer = null;
  function dkTick() { // 남은 기간 표시를 1분마다 갱신(스테이지 화면에 있을 때만)
    if (dkTimer) clearInterval(dkTimer);
    dkTimer = setInterval(function () {
      var els = document.querySelectorAll('[data-period]'), cq = $('#conq-reset'), p = state.stages;
      if ((!els.length && !cq) || !p) { clearInterval(dkTimer); dkTimer = null; return; }
      Array.prototype.forEach.call(els, function (el) { var ch = p.chapters.filter(function (c) { return c.id === el.dataset.period; })[0]; if (ch) { var pr = dkPeriod(ch, p); el.textContent = pr.text; if (el.dataset.st && el.dataset.st !== pr.st) loadStages(); } }); // (v27) 스페셜 리그마다, 열리거나 닫히는 순간 다시 불러와요
      var cc = p.chapters.filter(function (c) { return c.daily; })[0];
      if (cq && cc) { cq.textContent = conqLeft(cc, p); if (cc.resetAt && Date.now() + (p.now ? p.now - Date.now() : 0) >= cc.resetAt) loadStages(); }
    }, 30000);
  }
  /* ---------- (v27) 스페셜 스테이지: 코스믹 리그(우주 테마) ---------- */
  function csPlanetSvg() { // 코스모스 문장: 고리 행성 + 궤도 + 별
    return '<svg viewBox="0 0 96 96"><defs><radialGradient id="csp" cx=".36" cy=".32" r=".75"><stop offset="0" stop-color="#FFE7C2"/><stop offset=".45" stop-color="#B07CFF"/><stop offset="1" stop-color="#1A0A44"/></radialGradient>' +
      '<linearGradient id="csr" x1="0" x2="1"><stop offset="0" stop-color="#7FE8FF" stop-opacity="0"/><stop offset=".5" stop-color="#7FE8FF"/><stop offset="1" stop-color="#FF6BD6" stop-opacity=".2"/></linearGradient></defs>' +
      '<ellipse cx="48" cy="48" rx="44" ry="16" transform="rotate(-20 48 48)" fill="none" stroke="#5B8CFF" stroke-opacity=".35" stroke-dasharray="2 4"/>' +
      '<circle cx="48" cy="48" r="20" fill="url(#csp)"/>' +
      '<path d="M8 60 A42 13 -20 0 0 88 34" fill="none" stroke="url(#csr)" stroke-width="3"/>' +
      '<path d="M78 14 L79.6 18.4 L84 20 L79.6 21.6 L78 26 L76.4 21.6 L72 20 L76.4 18.4 Z" fill="#fff"/><circle cx="16" cy="22" r="1.6" fill="#FFD36B"/><circle cx="84" cy="74" r="1.2" fill="#7FE8FF"/><circle cx="22" cy="80" r="1" fill="#fff"/></svg>';
  }
  function csRewardHtml(R, got) {
    if (!R) return '';
    var st = R.stats || {}, bon = R.statBonus || {};
    // (12/14) 세터는 스피드·토스만 보여줘요(방어·공격은 없어진 능력치)
    var keys = R.position === 'S' ? [['speed', '스피드'], ['toss', '토스']] : [['attack', '공격'], ['speed', '스피드'], ['defense', '방어']];
    var bars = keys.map(function (r) {
      var v = st[r[0]] || 0;
      return '<span class="dkr-l">' + r[1] + '</span><span class="dkr-bar"><i style="width:' + Math.min(100, v / 2) + '%"></i></span><b class="dkr-v">' + v + (bon[r[0]] ? '<small>+' + bon[r[0]] + '</small>' : '') + '</b>';
    }).join('');
    var tr = R.trait || {};
    return '<div class="dk-reward cs-reward' + (got ? ' got' : '') + '">' +
      '<div class="dkr-art cs-art" aria-hidden="true">' + csPlanetSvg() + '<span class="dkr-sp">S+</span></div>' +
      '<div class="dkr-body"><p class="dkr-kicker">' + (got ? '획득 완료' : '최종 보상') + ' · S+ 등급 세터</p>' +
      '<h3 class="dkr-name">' + esc(R.name) + ' <span class="dkr-pos">' + esc(R.position) + ' · Lv ' + R.level + '</span></h3>' +
      '<div class="dkr-stats">' + bars + '</div>' +
      '<p class="dkr-trait"><span class="step s5" title="5스텝">' + stepMark(5, false, 'cosmos') + '</span><b>' + esc(tr.label || '코스믹 코트') + '</b></p>' +
      '<ol class="cs-levels"><li><b>1단계</b> 상대 체력을 깎을수록 게이지가 차요. 가볍게 강해지고 코트에 오로라와 별이 떠다녀요</li><li><b>2단계</b> 크게 강해지고 성운·은하가 펼쳐져요. 스파이크에서 별이 흩날려요</li><li><b>3단계</b> 아주 크게 강해지고 우주가 열려요. 3단계로 이기면 마지막 공이 <b>빅뱅</b>을 일으켜요</li></ol>' +
      '</div></div>';
  }
  function csLeagueHtml(ch, p) {
    var per = dkPeriod(ch, p), list = ch.stages, last = list[list.length - 1], R = last && last.rewardAthlete;
    if (per.st !== 'on') return '<details class="cs-fold event-fold" data-period="' + esc(ch.id) + '" data-st="' + per.st + '"><summary><span class="cs-fold-title">🌌 코스믹 리그</span><span class="muted" data-period="' + esc(ch.id) + '" data-st="' + per.st + '">' + esc(per.st === 'soon' ? '곧 열려요 · 남은 시간 ' + dkLeft(ch.from - (Date.now() + (p.now ? p.now - Date.now() : 0))) : '종료') + '</span></summary></details>';
    var got = last && last.status === 'cleared';
    var curIdx = -1; list.forEach(function (s, i) { if (curIdx < 0 && s.status === 'open') curIdx = i; });
    var lad = list.map(function (s, i) {
      var cls = s.status === 'cleared' ? 'ok' : s.status === 'open' ? 'now' : '';
      return '<li class="' + cls + (s.boss ? ' boss' : i === 8 ? ' mid' : '') + '" title="' + (i + 1) + '단계 · ' + esc(s.team.name) + '"><span>' + (s.boss ? '✦' : i === 8 ? '☄' : i + 1) + '</span></li>';
    }).join('');
    var DIFF = ['다이아', '다이아', '다이아', '다이아', '마스터', '마스터', '마스터', '마스터', '정복자', '보스'];
    var cards = list.map(function (s, i) {
      var html = stageCard(s, per.st === 'on' ? p : Object.assign({}, p, { active: p.active || { stage: '' } })); // 기간 밖이면 도전 버튼이 막혀요
      return html.replace('<article class="stg-card', '<article data-diff="' + DIFF[i] + '" class="dk-card cs-card' + (i === curIdx ? ' cur' : '') + (i === 8 ? ' mid' : '') + ' stg-card').replace('<span class="stg-no">' + s.no + '</span>', '<span class="dk-no">' + (i + 1) + '단계</span><span class="dk-diff">' + DIFF[i] + '</span>');
    }).join('');
    var lockMsg = !ch.unlocked ? '<p class="dk-lockmsg">🔒 플래티넘 보스 <b>마에스트로 오케스트라</b>를 이기면 1단계가 열려요.</p>' : '';
    var gim = '<ul class="cs-gim"><li><i class="sw"></i><b>태양풍</b> 한쪽 팀 공격이 강해지고 맞바람 팀은 범실이 늘어요</li><li><i class="gb"></i><b>감마선 폭발</b> 한쪽 코트 선수 체력이 한꺼번에 깎여요</li>' +
      '<li><i class="bh"></i><b>블랙홀</b> 한쪽 코트의 리시브가 흔들려요</li><li><i class="ms"></i><b>유성우</b> 양 팀 모든 공격이 강해져요</li></ul>';
    return '<section class="dk-league cs-league' + (per.st !== 'on' ? ' off' : '') + '" id="cs-league">' +
      '<div class="cs-stars" aria-hidden="true"></div><div class="cs-aurora" aria-hidden="true"></div>' +
      '<header class="dk-hero"><p class="dk-kick"><span class="dk-badge">SPECIAL STAGE</span><span class="dk-period" data-period="' + esc(ch.id) + '" data-st="' + per.st + '">' + esc(per.text) + '</span></p>' +
      '<h2 class="dk-title">코스믹 리그</h2><p class="dk-sub">' + esc(ch.desc) + '</p>' +
      '<div class="dk-prog"><ol class="dk-ladder">' + lad + '</ol><span class="dk-cnt"><b>' + ch.cleared + '</b>/' + ch.total + '</span></div></header>' +
      csRewardHtml(R, got) + '<details class="cs-gim-box"><summary>우주 기믹 · 경기 중 일정 확률로 일어나요</summary>' + gim + '</details>' + lockMsg +
      '<details class="dk-list"' + (ch.unlocked ? ' open' : '') + '><summary>10단계 상대 보기</summary><div class="dk-grid">' + cards + '</div></details>' +
      '</section>';
  }
  function deepseaLeagueHtml(ch, p) {
    var per = dkPeriod(ch, p);
    if (per.st !== 'on') return '<details class="cs-fold event-fold" data-period="' + esc(ch.id) + '" data-st="' + per.st + '"><summary><span class="cs-fold-title">🌊 심해 리그</span><span class="muted" data-period="' + esc(ch.id) + '" data-st="' + per.st + '">' + esc(per.st === 'soon' ? '곧 열려요 · 남은 시간 ' + dkLeft(ch.from - (Date.now() + (p.now ? p.now - Date.now() : 0))) : '종료') + '</span></summary></details>';
    var d = p.deepsea || {}, mats = d.mats || {}, recipe = d.recipe || { coral: 5, pearl: 4, scale: 3, tooth: 3 }, defs = d.matDefs || [], list = ch.stages, curIdx = list.findIndex(function (s) { return s.status === 'open'; });
    function matName(key) { var m = defs.filter(function (x) { return x.key === key; })[0]; return m ? m.name : ({ coral: '산호 조각', pearl: '흑진주', scale: '심해 비늘', tooth: '샤크 이빨' }[key] || key); }
    var inv = '<div class="ds-inventory"><b>내 재료</b>' + Object.keys(recipe).map(function (k) { return '<span><i class="ds-icon ds-' + k + '" aria-hidden="true"></i>' + esc(matName(k)) + ' <strong>' + num(mats[k] || 0) + '</strong><small> / ' + num(recipe[k]) + '</small></span>'; }).join('') + '</div>';
    var cards = list.map(function (s, i) {
      var h = stageCard(s, p), m = s.material;
      if (!m && i >= 6) m = defs.filter(function (x) { return Number(x.stage) === i + 1; })[0];
      if (m) h = h.replace('</article>', '<p class="ds-material-note"><i class="ds-icon ds-' + esc(m.key) + '" aria-hidden="true"></i> 재료 ' + esc(m.name || matName(m.key)) + ' · 승리 +' + num(m.win || 1) + (m.loss ? ' / 5점 이상 패배 +' + num(m.loss) : '') + '</p>' + (i === 9 ? '<p class="ds-material-note">샤크 이빨 — 매점에서 샤크를 조합해요.</p>' : '') + '</article>');
      return h.replace('<article class="stg-card', '<article data-diff="' + (i < 3 ? '다이아' : i < 6 ? '마스터' : i === 8 ? '정복자' : '마스터') + '" class="ds-card' + (i === curIdx ? ' cur' : '') + ' stg-card').replace('<span class="stg-no">' + s.no + '</span>', '<span class="stg-no">' + (i + 1) + '</span>');
    });
    // 심해 리그는 선형 장이라 단계 순서를 유지해요.
    var rows = cards.map(function (card, i) { return (i ? '<div class="stg-link" aria-hidden="true">▼</div>' : '') + '<div class="stg-row n1">' + card + '</div>'; });
    return '<section class="ds-league dk-league"><header class="dk-hero"><p class="dk-kick"><span class="dk-badge">DEEP SEA</span><span class="dk-period" data-period="deepsea" data-st="on">' + esc(per.text) + '</span></p><h2 class="dk-title">심해 리그</h2><p class="dk-sub">' + esc(ch.desc) + '</p></header>' + inv + (!ch.unlocked ? '<p class="dk-lockmsg">🔒 플래티넘 보스 마에스트로 오케스트라를 이기면 열려요.</p>' : '') + rows.join('') + '</section>';
  }
  // 경기 결과 카드 위쪽: 스테이지 첫 클리어·새로 열린 스테이지
  function stageResultHtml(sm) {
    var st = sm.stage; if (!st) return '';
    if (!sm.won) return '<p class="stg-res muted">스테이지 ' + st.no + ' · ' + esc(st.name) + ' 도전 실패. 선수단을 다듬고 다시 도전해 보세요.</p>';
    if (!st.firstClear) return '<p class="stg-res">스테이지 ' + st.no + ' · ' + esc(st.name) + ' 다시 클리어!</p>';
    if (st.chapter === 'cosmic' && st.rewardAthlete) return '<div class="stg-res first cs-res"><strong>🌌 코스믹 리그 정복!</strong> S+ 세터 <b>' + esc(st.rewardAthlete.name) + '</b>(Lv ' + st.rewardAthlete.level + ')이(가) 내 팀에 합류했어요! <a class="btn small" href="#team">선수단 보기</a></div>';
    if (st.chapter === 'cosmic' && st.firstClear) return '<div class="stg-res first cs-res"><strong>' + (st.step === 9 ? '☄️ 혜성EX 격파!' : '✨ 코스믹 리그 ' + st.step + '단계 돌파!') + '</strong> ' + esc(st.name) + (st.unlocked && st.unlocked.length ? '<div class="muted">다음: ' + st.unlocked.map(function (u) { return esc(u.name); }).join(', ') + '</div>' : '') + '</div>';
    if (st.rewardAthlete) return '<div class="stg-res first dk-res"><strong>👹 도깨비 리그 정복!</strong> S+ 선수 <b>' + esc(st.rewardAthlete.name) + '</b>(Lv ' + st.rewardAthlete.level + ')이(가) 내 팀에 합류했어요! <a class="btn small" href="#team">선수단 보기</a></div>';
    if (st.chapter === 'deepsea' && st.firstClear) return '<div class="stg-res first ds-res"><strong>' + (st.boss || st.step === 10 ? '🦈 심해 리그 정복!' : '🌊 심해 리그 ' + st.step + '단계 클리어!') + '</strong> ' + esc(st.name) + (st.unlocked && st.unlocked.length ? '<div class="muted">다음: ' + st.unlocked.map(function (u) { return esc(u.name); }).join(', ') + '</div>' : '') + '</div>';
    if (st.special && st.firstClear) return '<div class="stg-res first dk-res"><strong>🔥 도깨비 리그 ' + st.step + '단계 돌파!</strong> ' + esc(st.name) + (st.unlocked && st.unlocked.length ? '<div class="muted">다음: ' + st.unlocked.map(function (u) { return esc(u.name); }).join(', ') + '</div>' : '') + '</div>';
    return '<div class="stg-res first"><strong>' + (st.final ? '👑 모든 스테이지 정복!' : st.boss ? '🏆 ' + esc(st.chapterName) + ' 보스 격파!' : '🎉 첫 클리어!') + '</strong> 스테이지 ' + st.no + ' · ' + esc(st.name) +
      (st.unlocked && st.unlocked.length ? '<div class="muted">새로 열림: ' + st.unlocked.map(function (u) { return esc(u.name); }).join(', ') + '</div>' : '') + '</div>';
  }

  // (12/17 Song) 신청 뒤 1분 안에 시작하지 않으면 자동 취소: 남은 시간 표시(1초마다 갱신)
  function ttlText(exp) {
    if (!exp) return '';
    var left = Math.ceil((exp - (Date.now() + (state.clockOffset || 0))) / 1000);
    return left > 0 ? left + '초 안에 시작하지 않으면 자동으로 취소돼요.' : '시간이 지나 곧 취소돼요.';
  }
  setInterval(function () { var els = document.querySelectorAll('.om-ttl[data-exp]'); for (var i = 0; i < els.length; i++) els[i].textContent = ttlText(Number(els[i].getAttribute('data-exp'))); }, 1000);
  function openCard(m) {
    var conf = state.confirm && state.confirm.id === m.id ? state.confirm : null;
    var id = esc(m.id), other = esc(m.otherName);
    if (m.role === 'starter' && m.status === 'waiting') {
      var digits = String(m.pin || '').split('').map(function (c) { return '<span>' + esc(c) + '</span>'; }).join('');
      return '<article class="card"><div class="om-head"><span class="chip">신청함</span><strong>상대: ' + other + '</strong></div>' +
        '<p class="muted">상대에게 이 PIN을 알려 주세요. 상대가 입력하면 경기가 시작돼요.</p>' +
        '<div class="pin" role="img" aria-label="PIN ' + esc(m.pin) + '">' + digits + '</div>' +
        '<p class="muted om-ttl" data-exp="' + (m.expiresAt || '') + '">' + ttlText(m.expiresAt) + '</p>' +
        '<div class="acts"><button type="button" class="btn small" data-act="cancel" data-id="' + id + '">신청 취소</button></div></article>';
    }
    var myTeam = window.CourtReplay.teamTheme(m.id)[m.youAre === 'BLUE' ? 0 : 1];
    var teamTag = '<span class="team-chip" style="background:' + myTeam.c + ';color:' + myTeam.ink + '">' + esc(myTeam.label) + ' 팀</span>';
    if (m.status === 'playing' && m.sim) {
      var started = m.sim.startAt <= Date.now() + (state.clockOffset || 0);
      return '<article class="card"><div class="om-head"><span class="chip">' + (m.practice ? '연습 · ' : m.rbot ? '랭크 · ' : m.stage ? '스테이지 · ' : '') + (started ? '경기 중' : '곧 시작') + '</span><strong>상대: ' + other + '</strong>' + teamTag + '</div>' +
        '<p class="muted">경기는 서버가 진행해요. 끝나면 점수가 반영돼요.</p>' +
        '<div class="acts"><a class="btn primary" href="#watch=' + id + '">경기 보기</a></div></article>';
    }
    if (m.role === 'starter' && m.status === 'playing' && m.kind === 'volley') {
      return '<article class="card"><div class="om-head"><span class="chip">입장 완료</span><strong>상대: ' + other + '</strong>' + teamTag + '</div>' +
        '<p>' + other + '님이 입장했어요. 준비되면 경기를 시작하세요.</p><p class="muted" style="font-size:.85rem">시작하면 몇 초 뒤 두 사람 모두에게 같은 경기가 중계돼요. 승패는 선수 능력치로 정해져요.</p>' +
        '<p class="muted om-ttl" data-exp="' + (m.expiresAt || '') + '">' + ttlText(m.expiresAt) + '</p>' +
        '<div class="acts"><button type="button" class="btn primary" data-act="start" data-id="' + id + '">경기 시작</button>' +
        '<button type="button" class="btn small" data-act="cancel" data-id="' + id + '">경기 취소</button></div></article>';
    }
    if (m.role === 'starter' && m.status === 'playing') {
      var body;
      if (conf) {
        var wname = conf.winner === 'me' ? state.me.name : m.otherName;
        body = '<p><strong>' + esc(wname) + '</strong> 승리로 기록할까요?</p><p class="muted" style="font-size:.85rem">기록하면 바로 점수에 반영돼요. 잘못 눌렀다면 관리자에게 정정을 요청하세요.</p>' +
          '<div class="result-btns"><button type="button" class="btn primary" data-act="win-ok" data-id="' + id + '">확정</button><button type="button" class="btn" data-act="win-back">돌아가기</button></div>';
      } else {
        body = '<p class="muted">경기가 끝나면 결과를 입력하세요.</p>' +
          '<div class="result-btns"><button type="button" class="btn primary" data-act="win" data-id="' + id + '" data-who="me">내가 이겼어요</button>' +
          '<button type="button" class="btn" data-act="win" data-id="' + id + '" data-who="other">' + other + '님이 이겼어요</button></div>';
      }
      return '<article class="card"><div class="om-head"><span class="chip">경기 중</span><strong>상대: ' + other + '</strong></div>' + body +
        '<div class="acts"><button type="button" class="btn small" data-act="cancel" data-id="' + id + '">경기 취소</button></div></article>';
    }
    if (m.role === 'opponent' && m.status === 'waiting') {
      var draft = state.pinDraft[m.id] || '';
      return '<article class="card"><div class="om-head"><span class="chip">신청 받음</span><strong>' + other + '님이 경기를 신청했어요</strong></div>' +
        '<p class="muted">상대에게 받은 PIN 4자리를 입력하세요.</p>' +
        '<p class="muted om-ttl" data-exp="' + (m.expiresAt || '') + '">' + ttlText(m.expiresAt) + '</p>' +
        '<form class="row-form" data-form="join" data-id="' + id + '"><input class="pin-input" type="tel" inputmode="numeric" maxlength="4" autocomplete="off" aria-label="PIN 4자리" value="' + esc(draft) + '">' +
        '<button type="submit" class="btn primary">입장</button><button type="button" class="btn" data-act="decline" data-id="' + id + '">거절</button></form></article>';
    }
    return '<article class="card"><div class="om-head"><span class="chip">입장 완료</span><strong>상대: ' + other + '</strong>' + teamTag + '</div>' +
      '<p class="muted">' + other + '님이 경기를 시작하길 기다리고 있어요. 시작하면 자동으로 중계 화면으로 넘어가요.</p></article>';
  }

  // 폴링으로 데이터가 바뀌어도 입력 중인 칸이 지워지지 않도록, 바뀐 부분만 다시 그립니다.
  function updateMatchParts() {
    if (parseHash().name !== 'match' || !state.meInfo) return;
    var info = state.meInfo, card = $('#me-card'), area = $('#open-area');
    if (!card || !area) return;
    var me = info.me;
    var tp = tierProgress(me.rating);
    card.innerHTML = '<div class="me-top">' + tierIcon(me.tier.id, me.tier.name, 'big') +
      '<div><div class="me-rt">' + me.rating + '<small>점 · ' + (me.rank ? me.rank + '위' : '순위 없음') + '</small></div>' +
      '<div class="muted me-sub">' + esc(me.name) + ' · ' + esc(me.tier.name) + ' · ' + me.w + '승 ' + me.l + '패</div></div></div>' +
      (tp ? '<div class="tprog"><div class="ends"><span>' + tierIcon(tp.cur.id, tp.cur.name) + esc(tp.cur.name) + '</span><span>' + esc(tp.next.name) + '까지 ' + tp.remaining + '점</span><span>' + esc(tp.next.name) + tierIcon(tp.next.id, tp.next.name) + '</span></div>' +
        '<div class="tbar" role="img" aria-label="' + esc(tp.next.name) + '까지 ' + tp.remaining + '점"><i style="width:' + Math.round(tp.f * 100) + '%;--c1:var(--t-' + esc(tp.cur.id) + ');--c2:var(--t-' + esc(tp.next.id) + ')"></i></div></div>' : '') +
      '<div class="kv"><div><small>재화</small><b>' + num(me.currency) + '</b></div><div><small>노력</small><b>' + num(me.effort || 0) + '</b></div><div><small>보유 선수</small><b>' + (info.athletes || []).length + '명</b></div></div>' +
      '<div class="me-lineup">' + ['S', 'L', 'WS'].map(function (pos) {
        var id = me.lineup && me.lineup[pos], a = (info.athletes || []).filter(function (x) { return x.id === id; })[0];
        return '<span><small>' + pos + '</small>' + (a ? gradeBadge(a.grade) + esc(a.name) + ' <em>Lv ' + a.level + '</em>' : '-') + '</span>';
      }).join('') + '<a class="rp" href="#team">선수단 바꾸기</a></div>';
    var last = info.lastResult;
    // 상대가 경기를 시작하면 중계 화면으로 자동 이동(경기마다 한 번만)
    for (var oi = 0; oi < info.open.length; oi++) {
      var om = info.open[oi];
      if (om.sim && !state.autoWatched[om.id]) { state.autoWatched[om.id] = true; location.hash = '#watch=' + encodeURIComponent(om.id); return; }
    }
    var sum = state.lastSum && last && state.lastSum.id === last.matchId ? state.lastSum : null;
    var sig = JSON.stringify([info.open, last && last.matchId, state.confirm, sum && sum.html.length]);
    if (sig === state.openSig) return;
    state.openSig = sig;
    var html = '', lastHtml = '';
    if (last) {
      lastHtml = '<section class="card"><h2>방금 끝난 경기</h2><p class="lastres">vs <strong>' + esc(last.opponentName) + '</strong> · ' +(last.won ? '승리' : '패배') +
        ' <span class="dl ' + (last.won ? 'pos' : 'neg') + '">' + signed(last.delta) + '</span><span class="muted">→ ' + last.ratingAfter + '점</span></p>' +
        '<div class="acts"><button type="button" class="btn small" data-act="last-sum" data-id="' + esc(last.matchId) + '" aria-expanded="' + !!sum + '">' + (sum ? '결과 접기' : '재화·경험치 보기') + '</button>' +'</div></section>' + (sum ? sum.html : '');
    }
    // 일괄 시작: 내가 신청했고 상대가 입장해서 시작만 기다리는 배구 경기가 2개 이상이면 한 번에 시작하는 버튼을 보여요.
    var readyN = info.open.filter(function (x) { return x.role === 'starter' && x.status === 'playing' && x.kind === 'volley' && !x.sim; }).length;
    if (readyN >= 2) html += '<section class="card"><div class="arow"><strong class="grow">시작을 기다리는 경기 ' + readyN + '개</strong><button type="button" class="btn primary" data-act="start-all">모두 시작</button></div><p class="muted" style="font-size:.85rem">한 번에 모든 경기를 시작해요. 각 경기는 아래 카드의 "경기 보기"로 볼 수 있어요.</p></section>';
    // 지금 할 일이 있는 경기가 먼저, 방금 끝난 경기는 그 아래
    area.innerHTML = html + info.open.map(openCard).join('') + lastHtml;
  }

  /* ---------- 전적 ---------- */
  function ratingChart(hist) {
    var W = 320, H = 140, L = 40, R = 14, T = 14, B = 22, n = hist.length;
    var vals = hist.map(function (h) { return h.rating; });
    var lo = Math.floor((Math.min.apply(null, vals) - 10) / 10) * 10, hi = Math.ceil((Math.max.apply(null, vals) + 10) / 10) * 10;
    if (hi - lo < 60) { var mid = Math.round((hi + lo) / 2); lo = mid - 30; hi = mid + 30; }
    function x(i) { return L + (i / (n - 1)) * (W - L - R); }
    function y(v) { return T + (1 - (v - lo) / (hi - lo)) * (H - T - B); }
    var ticks = [lo, hi];
    var base = state.data.rules.startRating;
    if (base > lo + 12 && base < hi - 12) ticks.push(base);
    var grid = ticks.map(function (v) {
      return '<line class="grid' + (v === base ? ' dash' : '') + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/>' +
        '<text x="' + (L - 6) + '" y="' + (y(v) + 3).toFixed(1) + '" text-anchor="end">' + v + '</text>';
    }).join('');
    var pts = hist.map(function (h, i) { return x(i).toFixed(1) + ',' + y(h.rating).toFixed(1); }).join(' ');
    var last = hist[n - 1].rating;
    return '<svg class="chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="경기마다 변한 점수. 현재 ' + last + '점">' + grid +
      '<polyline class="ln" points="' + pts + '"/><circle class="pt" cx="' + x(n - 1).toFixed(1) + '" cy="' + y(last).toFixed(1) + '" r="4"/>' +
      '<text class="end" x="' + (W - R) + '" y="' + (y(last) - 9).toFixed(1) + '" text-anchor="end">' + last + '</text>' +
      '<text x="' + L + '" y="' + (H - 6) + '" text-anchor="start">시작</text><text x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end">' + (n - 1) + '경기 뒤</text></svg>';
  }

  function renderPlayer(v) {
    var d = state.data;
    var id = v.id || (state.me && state.me.id) || '';
    var names = d.ranking.slice().sort(function (a, b) { return a.name.localeCompare(b.name, 'ko'); });
    var sel = '<div class="field"><span class="sr">선수 선택</span><select id="psel" aria-label="선수 선택"><option value="">선수를 선택하세요</option>' +
      names.map(function (r) { return '<option value="' + esc(r.playerId) + '"' + (r.playerId === id ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') + '</select></div>';
    if (!id) {
      view.innerHTML = sel + '<div class="empty"><span>선수를 고르면 경기 기록과 승률, 티어를 볼 수 있어요.</span></div>';
      return;
    }
    view.innerHTML = sel + '<div id="profile"><p class="empty">불러오는 중…</p></div>';
    api('/api/players/' + encodeURIComponent(id)).then(function (p) {
      var cur = parseHash();
      if (cur.name !== 'player' || (cur.id || (state.me && state.me.id)) !== id) return;
      $('#profile').innerHTML = profileHtml(p);
    }).catch(function (e) {
      var box = $('#profile');
      if (box) box.innerHTML = '<div class="empty"><span>' + esc(e.message) + '</span></div>';
    });
  }

  function profileHtml(p) {
    var rules = state.data.rules, lp = state.data.leaderProgress;
    var note = '';
    if (p.isChampion) note = '<p class="bn-sub">지금 1위를 지키고 있어서 챔피언이에요.</p>';
    else if (lp && lp.playerId === p.player.id) note = '<p class="bn-sub muted">챔피언 도전 중 · 앞으로 ' + fmtDur(lp.remainingMs) + ' 동안 1위를 지키면 돼요.</p>';
    var prog = '';
    if (p.nextTier) {
      var curMin = p.ratingTier.min != null ? p.ratingTier.min : (rules.tiers.filter(function (t) { return t.id === p.ratingTier.id; })[0] || { min: 0 }).min;
      var span = p.nextTier.min - Math.max(curMin, p.nextTier.min - 100);
      var f = Math.round(Math.max(0, Math.min(1, 1 - p.nextTier.remaining / (span || 100))) * 100);
      prog = '<div class="bar" style="--f:' + f + '" role="img" aria-label="다음 티어까지 ' + p.nextTier.remaining + '점"></div><p class="muted" style="font-size:.85rem">' + esc(p.nextTier.name) + '까지 ' + p.nextTier.remaining + '점</p>';
    } else {
      prog = '<p class="muted" style="font-size:.85rem">가장 높은 점수 티어예요.</p>';
    }
    var streak = p.streak ? '<p class="muted" style="font-size:.88rem">현재 ' + p.streak.n + (p.streak.won ? '연승' : '연패') + '</p>' : '';
    var head = '<section class="card"><div class="ph"><div><h2 class="pname">' + esc(p.player.name) + '</h2>' + tierBadge(p.tier) + (p.player.active ? '' : ' <span class="chip">비활성</span>') + '</div>' +
      '<div style="text-align:right"><div class="pbig">' + p.rating + '</div><div class="muted" style="font-size:.8rem">' + (p.rank ? p.rank + '위' : '순위 없음') + '</div></div></div>' + note +
      '<div class="rec"><span class="big">' + p.w + '승 ' + p.l + '패</span><span class="rate">승률 ' + (p.games ? pct(p.rate) : '-') + '</span></div>' +
      (p.ovr ? '<p class="muted" style="font-size:.88rem;margin:4px 0">팀 종합 <strong style="color:var(--fg);font-size:1.05rem">' + p.ovr.team + '</strong> · S ' + p.ovr.S + ' · L ' + p.ovr.L + ' · WS ' + p.ovr.WS + '</p>' : '') + streak + prog +
      // 남의 프로필에서 바로 경기 신청(경기 탭으로 넘어가며 이 선수가 상대로 골라져 있어요)
      (state.me && p.player.id !== state.me.id && p.player.active ? '<div class="acts"><a class="btn primary" href="#match=' + encodeURIComponent(p.player.id) + '">이 선수에게 경기 신청</a></div>' : '') +
      '</section>';
    var chart = p.history.length >= 2 ? '<section class="card"><h2>점수 추이</h2>' + ratingChart(p.history) + '</section>' : '';
    var matches = p.matches.length
      ? '<section class="card"><h2>매치 기록</h2><ul class="mlist">' + p.matches.map(function (m) {
        return '<li><span class="res ' + (m.won ? 'w' : 'l') + '">' + (m.won ? '승' : '패') + '</span><span>vs ' + esc(m.opponentName) + '</span>' +
          '<span class="dl ' + (m.won ? 'pos' : 'neg') + '">' + signed(m.delta) + '</span><time>' + fmtTime(m.at) + '</time></li>';
      }).join('') + '</ul></section>'
      : '<div class="empty"><span>아직 치른 경기가 없어요.</span></div>';
    var h2h = p.h2h.length
      ? '<section class="card"><h2>상대 전적</h2><div class="tbl"><table><thead><tr><th>상대</th><th>경기</th><th>승</th><th>패</th></tr></thead><tbody>' +
        p.h2h.map(function (o) { return '<tr><td>' + esc(o.name) + '</td><td>' + (o.w + o.l) + '</td><td>' + o.w + '</td><td>' + o.l + '</td></tr>'; }).join('') + '</tbody></table></div></section>' : '';
    var POS = { S: '세터', L: '리베로', WS: '윙스파이커' };
    var roster = p.roster
      ? '<section class="card"><h2>선수단 능력치 (3인)</h2><div class="tbl"><table class="stat-tbl"><thead><tr><th>선수</th><th>체력</th><th>방어</th><th>스피드</th><th>공격</th><th>관통</th><th>민첩</th><th>토스</th></tr></thead><tbody>' +
        ['S', 'L', 'WS'].filter(function (k) { return p.roster[k]; }).map(function (k) {
          var r = p.roster[k];
          return '<tr><td title="' + POS[k] + '"><b>' + k + '</b>' + (r.name ?'<div class="rs-who">' + (r.grade ? gradeBadge(r.grade) + ' ' : '') + esc(r.name) + enhLv(r.enhance) + (r.level ? ' <small>Lv ' + r.level + '</small>' : '') + (r.trait ? ' <small>' + stepBadge(r.trait) + esc(r.trait.label) + '</small>' : '') + (r.extraTrait ? ' ' + lbExtraHtml(r.extraTrait) : '') + '</div>' : '') + '</td><td>' + r.hpMax + '</td>' + ['defense', 'speed', 'attack', 'penetration', 'agility', 'toss'].map(function (sk) { var has = statKeysOf(k).indexOf(sk) >= 0, rv = statFill(k, r)[sk]; return '<td>' + (has && rv != null ? rv : '-') + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div><p class="muted" style="font-size:.8rem">지금 출전 선수단의 현재 능력치예요. 상점 영입·훈련·경기 경험치로 바뀌어요. 특성 보너스도 포함돼요.</p></section>'
      : '';
    return head + roster + chart + matches + h2h;
  }

/* ---------- 상점 ---------- */
  var GRADE_ORD = { D: 0, C: 1, B: 2, A: 3, S: 4, 'S+': 5 };
  var STEP_CH = ['', '①', '②', '③', '④', '⑤'];
  // (v25) 5스텝 표시: 작은 동그라미 안에 도깨비 얼굴. inline이면 글자 사이에 들어가는 크기
  var DK_FACE = '<path d="M8 11 L5.5 3 L12 8 Z M24 11 L26.5 3 L20 8 Z" fill="#E8B44E"/>' +
    '<path d="M16 6.5 C9.5 6.5 6.5 11.5 6.5 16.5 C6.5 23 10.5 27.5 16 27.5 C21.5 27.5 25.5 23 25.5 16.5 C25.5 11.5 22.5 6.5 16 6.5 Z" fill="#121214" stroke="#E8B44E" stroke-width="1.4"/>' +
    '<path d="M9.5 13.5 L14.5 15.6 L10 17.4 Z M22.5 13.5 L17.5 15.6 L22 17.4 Z" fill="#FFCF5A"/>' +
    '<path d="M10.5 21.5 Q16 25.5 21.5 21.5 Q16 23.8 10.5 21.5 Z" fill="#C8361F"/><path d="M12.6 22 L13.6 25 L14.6 22.6 Z M19.4 22 L18.4 25 L17.4 22.6 Z" fill="#F4EEDC"/>';
  function stepMark(step, inline, key) { // (v27) 5스텝 표시는 특성마다: 코스믹 코트는 고리 행성, 나머지(도깨비 수호신)는 도깨비 얼굴
    if (step === 5 && key === 'cosmos') return '<svg class="dk-face cs-face' + (inline ? ' in' : '') + '" viewBox="0 0 32 32" aria-label="5스텝">' + CS_FACE + '</svg>';
    if (step === 5 && key === 'shark') return '<svg class="dk-face ds-face' + (inline ? ' in' : '') + '" viewBox="0 0 32 32" aria-label="5스텝">' + DS_FACE + '</svg>'; // (12/17) 샤크: 물 위로 솟은 상어 지느러미
    return step === 5 ? '<svg class="dk-face' + (inline ? ' in' : '') + '" viewBox="0 0 32 32" aria-label="5스텝">' + DK_FACE + '</svg>' : (STEP_CH[step] || step || ''); }
  var CS_FACE = '<defs><radialGradient id="csfg" cx=".38" cy=".35" r=".7"><stop offset="0" stop-color="#FFE7C2"/><stop offset=".55" stop-color="#A06BFF"/><stop offset="1" stop-color="#2A1060"/></radialGradient></defs>' +
    '<circle cx="16" cy="16" r="7.5" fill="url(#csfg)"/><ellipse cx="16" cy="16" rx="13" ry="4" transform="rotate(-22 16 16)" fill="none" stroke="#7FE8FF" stroke-width="1.6"/>' +
    '<path d="M25 4 L25.8 6.2 L28 7 L25.8 7.8 L25 10 L24.2 7.8 L22 7 L24.2 6.2 Z" fill="#FFFFFF"/><circle cx="6" cy="25" r="1" fill="#FFD36B"/>';
  var DS_FACE = '<defs><radialGradient id="dsfg" cx=".4" cy=".3" r=".75"><stop offset="0" stop-color="#5BE3E6"/><stop offset=".55" stop-color="#14869A"/><stop offset="1" stop-color="#06202E"/></radialGradient></defs>' +
    '<circle cx="16" cy="16" r="14" fill="url(#dsfg)"/><path d="M9 21 C12 19 14 12 20 6 C19.5 11 20.5 16 24 21 Z" fill="#EAF7FA" stroke="#06202E" stroke-width="1" stroke-linejoin="round"/><path d="M20 6 C19.5 11 20.5 16 24 21 L21 21 C19 17 18.6 12 20 6 Z" fill="#9FC3CF"/>' +
    '<path d="M3.5 21.5 Q7 19 10.5 21.5 T17.5 21.5 T24.5 21.5 T29 21" fill="none" stroke="#EFFFFF" stroke-width="1.8" stroke-linecap="round"/><path d="M5 25.5 Q8.5 23.5 12 25.5 T19 25.5 T26.5 25.2" fill="none" stroke="#5BE3E6" stroke-width="1.3" stroke-linecap="round" opacity=".8"/>';
  var KIND_LABEL = { stat: '능력치', passive: '패시브', active: '액티브' };
  function gradeBadge(g) { g = GRADE_ORD[g] != null ? g : 'D'; return '<span class="grade g-' + (g === 'S+' ? 'SP' : g) + '" title="' + g + '급">' + g + '</span>'; }
  // (12/14 능력치 개편) 포지션별 능력치: 세터 스피드·토스, 리베로 방어·스피드·민첩, 윙스파이커 방어·스피드·공격·관통
  var STAT_NM = { defense: '방어', speed: '스피드', attack: '공격', penetration: '관통', agility: '민첩', toss: '토스' };
  function statKeysOf(pos) { return pos === 'S' ? ['speed', 'toss'] : pos === 'L' ? ['defense', 'speed', 'agility'] : ['defense', 'speed', 'attack', 'penetration']; }
  // 토스가 없는 예전 세터 값: 예전 방어·공격 평균(서버 legacyToss와 같아요). 리베로 민첩 기본 100.
  function statFill(pos, st) { var o = {}; Object.keys(st || {}).forEach(function (k) { o[k] = st[k]; }); if (pos === 'S' && o.toss == null) o.toss = o.defense != null && o.attack != null ? Math.round((Number(o.defense) + Number(o.attack)) / 2) : 100; if (pos === 'L' && o.agility == null) o.agility = 100; return o; }
  // 보너스(특성 능력치 보너스)를 더한 값. 상한 200(관통은 4)
  function withBonus(pot, bon) {
    var o = {};
    Object.keys(pot || {}).forEach(function (k) { o[k] = Math.min(k === 'penetration' ? 4 : 200, (Number(pot[k]) || 0) + (Number((bon || {})[k]) || 0)); });
    return o;
  }
  // 현재 능력치(보너스 포함)와 잠재 능력치(레벨 최고)를 두 줄로. 특성 보너스는 다른 색의 +N으로 보여 줘요.
  function statCompare(cur, pot, bonus) {
    var ag = cur.agility != null, bon = bonus || {}, pos0 = cur.toss != null ? 'S' : ag ? 'L' : 'WS', KS = statKeysOf(pos0); // (12/14) 포지션 능력치만
    cur = statFill(pos0, cur); pot = statFill(pos0, pot);
    function cell(k, s, withB) {
      var v = s[k]; if (k === 'agility' && v == null) v = 100;
      var d = Number(bon[k]) || 0, shown = withB ? v : Math.max(0, v - d);
      return '<td>' + shown + (d > 0 ? '<em class="bn">+' + d + '</em>' : '') + (k === 'penetration' ? '단계' : '') + '</td>';
    }
    function row(label, s, cls, withB) {
      return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + label + '</td>' + KS.map(function (k) { return cell(k, s, withB); }).join('') + '</tr>';
    }
    return '<table class="mk-tbl"><thead><tr><th></th>' + KS.map(function (k) { return '<th>' + STAT_NM[k] + '</th>'; }).join('') + '</tr></thead><tbody>' +
      row('현재', cur, '', false) + row('잠재', withBonus(pot, bon), 'pot', false) + '</tbody></table>';
  }
  // 막대 능력치: 채운 막대 = 현재(기본 + 특성 보너스는 다른 색), 옅은 막대 = 잠재(Lv30). 숫자는 '현재 / 잠재'
  function statBars(a) {
    var cur = a.currentStats || {}, bon = a.statBonus || {}, base = a.baseStats || {}, pot = a.potentialStats ? statFill(a.position, a.potentialStats) : null;
    var rows = statKeysOf(a.position).filter(function (k) { return k !== 'penetration'; }).map(function (k) { return [k, STAT_NM[k]]; }); // (12/14) 포지션 능력치만
    function clamp(x) { return Math.max(0, Math.min(100, x / 2)); }
    var h = rows.map(function (r) {
      var k = r[0], c = cur[k] != null ? Number(cur[k]) : 100, d = Number(bon[k]) || 0, b = base[k] != null ? Number(base[k]) : c - d;
      var e = Math.max(0, c - b - d), pb = clamp(b), pd = Math.max(0, Math.min(100 - pb, d / 2)), pe = Math.max(0, Math.min(100 - pb - pd, e / 2)); // e: 강화로 오른 만큼(12/13)
      var em = 1 + ((a.enhance && a.enhance.bonusPct) || 0) / 100; // 강화 배율(12/13)
      var pv = pot && pot[k] != null ? (em > 1 ? Number(pot[k]) + d : Math.min(200, Number(pot[k]) + d)) + Math.round(Number(pot[k]) * (em - 1)) : null; // 강화한 선수는 200을 넘어요
      return '<span class="sb-l">' + r[1] + '</span><span class="sb-bar">' + (pv != null ? '<i class="g" style="width:' + clamp(pv) + '%"></i>' : '') +
        '<i class="b" style="width:' + pb + '%"></i><i class="d" style="width:' + pd + '%"></i>' + (pe ? '<i class="e" style="width:' + pe + '%"></i>' : '') + '</span>' +
        '<span class="sb-v"><b' + (e > 0 ? ' class="en"' : d > 0 ? ' class="bn"' : '') + '>' + (b + d + e) + '</b>' + (pv != null ? '<s>/ ' + pv + '</s>' : '') + '</span>';
    }).join('');
    if (a.position !== 'WS') return '<div class="sbars">' + h + '</div>'; // 관통력은 윙스파이커만
    var pen = cur.penetration || 0, pd2 = Number(bon.penetration) || 0, pips = '';
    var pp = pot && pot.penetration != null ? Math.min(4, Number(pot.penetration) + pd2) : pen;
    for (var k = 1; k <= 4; k++) pips += '<i class="' + (k <= pen - pd2 ? 'on' : k <= pen ? 'd' : k <= pp ? 'p' : '') + '"></i>';
    h += '<span class="sb-l">관통</span><span class="st-pips">' + pips + '</span><span class="sb-v"><b' + (pd2 > 0 ? ' class="bn"' : '') + '>' + pen + '</b>' + (pot ? '<s>/ ' + pp + '</s>' : '') + '</span>';
    return '<div class="sbars">' + h + '</div>';
  }
  // 상점 선수를 지금 그 포지션에 출전 중인 내 선수와 비교해 차이를 보여 줘요(보너스 포함 능력치 기준).
  function starterOf(pos) {
    var info = state.meInfo; if (!info || !info.me || !info.me.lineup) return null;
    var id = info.me.lineup[pos];
    return (info.athletes || []).filter(function (a) { return a.id === id; })[0] || null;
  }
  function vsStarterHtml(l) {
    if (!state.me || !state.meInfo) return '';
    var s = starterOf(l.position);
    if (!s) return '<p class="vs-line">지금 이 포지션에 출전 중인 선수가 없어요. 사면 바로 주전이 될 수 있어요.</p>';
    var F = statKeysOf(l.position).map(function (k) { return [k, STAT_NM[k]]; }); // (12/14) 포지션 능력치만
    var b = statFill(l.position, s.currentStats || {});
    function diff(a) {
      return F.map(function (f) {
        var x = a[f[0]], y = b[f[0]];
        if (f[0] === 'agility') { x = x != null ? x : 100; y = y != null ? y : 100; }
        var d = (Number(x) || 0) - (Number(y) || 0);
        return '<span class="' + (d > 0 ? 'up' : d < 0 ? 'down' : 'same') + '">' + f[1] + ' ' + (d > 0 ? '+' + d : d === 0 ? '±0' : d) + '</span>';
      }).join('');
    }
    return '<p class="vs-line"><small>내 주전 ' + esc(s.name) + ' (Lv ' + s.level + ') 대비 · 지금</small>' + diff(l.currentStats || {}) + '</p>' +
      '<p class="vs-line"><small>Lv 30(최고 레벨)까지 키우면</small>' + diff(withBonus(statFill(l.position, l.potentialStats), l.statBonus)) + '</p>';
  }
  function posChip(pos) { return '<span class="chip">' + esc(pos) + ' · ' + esc(POS_NAME[pos] || pos) + '</span>'; }
  function myCurrency() { return state.meInfo && state.meInfo.me ? state.meInfo.me.currency : null; }
  function myEffort() { return state.meInfo && state.meInfo.me && state.meInfo.me.effort != null ? state.meInfo.me.effort : null; }

  function setShop(s) {
    state.shop = s; state.shopErr = null; state.shopOffset = (s.now || Date.now()) - Date.now();
    state.buyConfirm = null; state.rerollConfirm = false; state.shopLoadedAt = Date.now();
  }
  function loadShop() {
    if (!state.me) return Promise.resolve();
    api('/api/cosmic-market').then(function (r) { state.cosMarket = r; state.dokOffset = (r.now || Date.now()) - Date.now(); if (parseHash().name === 'shop' && state.shop) drawShop(); }).catch(function () {});
    api('/api/snack-bar').then(function (r) { state.snackMarket = r; state.snackOffset = (r.now || Date.now()) - Date.now(); if (parseHash().name === 'shop' && state.shop) drawShop(); }).catch(function () {});
    return api('/api/shop').then(setShop).catch(function (e) {
      if (e && e.code === 'no_session') return handleErr(e);
      state.shopErr = e.message;
    });
  }
  function shopRemainingMs() { return state.shop ? Math.max(0, state.shop.endsAt - (Date.now() + (state.shopOffset || 0))) : 0; }
  function fmtCd(ms) { var s = Math.ceil(ms / 1000), m = Math.floor(s / 60); s = s % 60; return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s; }

  function renderShop() {
    if (!state.me) {
      view.innerHTML = '<div class="empty"><span>상점을 보려면 먼저 로그인하세요.</span><button type="button" class="btn primary" data-act="open-picker">로그인 / 처음 시작하기</button></div>';
      return;
    }
    if (state.me && !state.meInfo) loadMe().then(function () { if (parseHash().name === 'shop') drawShop(); });
    drawShop();
    loadShop().then(function () { if (parseHash().name === 'shop') drawShop(); });
  }

  function shopCardHtml(s, cur) {
    var a = s.athlete, arm = state.buyConfirm === s.slot, poor = cur != null && cur < s.price, btn;
    if (s.bought) btn = '<button type="button" class="btn small" disabled>구매 완료</button>';
    else if (poor) btn = '<button type="button" class="btn small" disabled>재화 ' + num(s.price - cur) + ' 부족</button>';
    else btn = '<button type="button" class="btn small' + (arm ? ' danger' : ' primary') + '" data-act="shop-buy" data-slot="' + s.slot + '">' + (arm ? num(s.price) + ' 재화로 구매 확정' : '구매') + '</button>';
    return '<article class="card mk-card shop-card g-' + esc(s.grade) + (s.bought ? ' bought' : '') + '"><div class="mk-head">' + gradeBadge(s.grade) + '<span class="nm">' + esc(a.name) + '</span><span class="mk-price"><small>재화</small> ' + num(s.price) + '</span></div>' +
      '<p class="mk-meta">' + esc(a.position) + ' · ' + esc(POS_NAME[a.position] || a.position) + ' · Lv ' + a.level + '</p>' +
      (a.trait ? traitHtml(a.trait, a.style) : '<p class="mk-trait muted">특성 없음</p>' + traitHtml(null, a.style)) + (a.story ? '<p class="mk-story">' + esc(a.story) + '</p>' : '') +
      statBars(a) + vsStarterHtml(a) +
      '<div class="arow"><span class="muted grow" style="font-size:.78rem">체력 ' + a.hpMax + '</span>' + (state.me ? btn : '') + '</div></article>';
  }

  // (12/13) 도깨비 시장: 도깨비 리그와 같은 기간·테마. 도깨비 특성 S급 3명을 한정 판매(계정마다 한 번)
  function dokMarketPeriod(m) {
    var t = Date.now() + (state.dokOffset || 0);
    if (m.from && t < m.from) return { st: 'soon', text: '곧 열려요 · ' + dkLeft(m.from - t) + ' 뒤' };
    if (m.until && t >= m.until) return { st: 'closed', text: '시장이 닫혔어요' };
    return { st: 'on', text: m.until ? '남은 기간 ' + dkLeft(m.until - t) : '열려 있어요' };
  }
  function limMarketHtml(kind, cur) {
    if (kind === 'snack') return snackMarketHtml(cur);
    var cos = kind === 'cos';
    var m = state.cosMarket; if (!m || !m.items || !m.items.length) return '';
    var per = dokMarketPeriod(m); if (per.st === 'closed') return '';
    var armKey = cos ? state.cosConfirm : state.dokConfirm, act = cos ? 'cos-buy' : 'dok-buy';
    var cards = m.items.map(function (it) {
      var a = it.athlete, arm = armKey === it.legendId, poor = cur != null && cur < it.price, btn;
      if (it.owned) btn = '<button type="button" class="btn small" disabled>영입 완료</button>';
      else if (per.st !== 'on') btn = '<button type="button" class="btn small" disabled>아직 닫혀 있어요</button>';
      else if (poor) btn = '<button type="button" class="btn small" disabled>재화 ' + num(it.price - cur) + ' 부족</button>';
      else btn = '<button type="button" class="btn small dkm-buy' + (arm ? ' arm' : '') + '" data-act="' + act + '" data-id="' + esc(it.legendId) + '">' + (arm ? num(it.price) + ' 재화로 영입 확정' : '영입하기') + '</button>';
      return '<article class="dkm-card' + (it.owned ? ' owned' : '') + '"><span class="dkm-lim">한정</span>' +
        '<div class="mk-head">' + gradeBadge('S') + '<span class="nm">' + esc(a.name) + '</span><span class="dkm-price">' + num(it.price) + '<small> 재화</small></span></div>' +
        '<p class="mk-meta">' + esc(a.position) + ' · ' + esc(POS_NAME[a.position] || a.position) + ' · Lv ' + a.level + '</p>' +
        traitHtml(a.trait, a.style) + (a.story ? '<p class="mk-story">' + esc(a.story) + '</p>' : '') + statBars(a) +
        '<div class="arow"><span class="grow dkm-hp">체력 ' + a.hpMax + '</span>' + btn + '</div></article>';
    }).join('');
    var title = cos ? '우주 정거장' : '도깨비 시장', pid = cos ? 'cosm-period' : 'dkm-period', cls = cos ? 'cs' : 'dk';
    var sub = cos
      ? '별과 별 사이에 떠 있는 정거장이에요. 코스믹 리그가 열린 동안만 문을 열고, 여기서만 파는 한정 선수가 있어요. 선수마다 한 번씩 영입할 수 있어요.'
      : '달 없는 밤, 도깨비 리그가 열린 동안만 서는 장터예요. 여기 선수들은 <b>일반 상점에는 나오지 않는 한정판 S급</b>이에요. 시장이 닫히면 다시 살 수 없어요. 선수마다 한 번씩 영입할 수 있어요.';
    return '<section class="dk-league dk-market' + (cos ? ' cs-market' : '') + '" id="' + (cos ? 'cosm' : 'dk') + '-market"><div class="dk-mist" aria-hidden="true"></div>' +
      '<header class="dk-hero"><p class="dk-kick"><span class="dk-badge">LIMITED</span><span id="' + pid + '" class="dk-period">' + esc(per.text) + '</span></p>' +
      '<h2 class="dk-title">' + title + '</h2>' +
      '<p class="dk-sub">' + sub + '</p></header>' +
      '<div class="dkm-grid">' + cards + '</div></section>';
  }
  function snackPeriod(m) {
    if (!m) return { st: 'soon', text: '곧 열려요' };
    var now = Date.now() + (state.snackOffset || 0);
    if (m.period === 'soon' || (m.from && now < m.from)) return { st: 'soon', text: '곧 열려요 · 남은 시간 ' + dkLeft(Math.max(0, m.from - now)) };
    if (m.period === 'closed' || (m.until && now >= m.until)) return { st: 'closed', text: '종료' };
    return { st: 'on', text: m.until ? '남은 기간 ' + dkLeft(m.until - now) : '열려 있어요' };
  }
  function snackMarketHtml(cur) {
    var m = state.snackMarket; if (!m) return '';
    var per = snackPeriod(m);
    if (per.st !== 'on') return '<details class="cs-fold event-fold" data-snack-period="' + per.st + '"><summary><span class="cs-fold-title">🏖️ 매점</span><span class="muted" id="snack-period">' + esc(per.text) + '</span></summary></details>';
    var cards = (m.items || []).map(function (it) {
      var a = it.athlete || {}, poor = cur != null && cur < it.price, btn;
      if (it.owned) btn = '<button type="button" class="btn small" disabled>영입 완료</button>';
      else if (poor) btn = '<button type="button" class="btn small" disabled>재화 ' + num(it.price - cur) + ' 부족</button>';
      else btn = '<button type="button" class="btn small primary' + (state.snackConfirm === it.legendId ? ' arm' : '') + '" data-act="snack-buy" data-id="' + esc(it.legendId) + '">' + (state.snackConfirm === it.legendId ? num(it.price) + ' 재화로 영입 확정' : '영입하기') + '</button>';
      return '<article class="dkm-card' + (it.owned ? ' owned' : '') + '"><span class="dkm-lim">매점 한정</span><div class="mk-head">' + gradeBadge('S') + '<span class="nm">' + esc(a.name || it.legendId) + '</span><span class="dkm-price">' + num(it.price) + '<small> 재화</small></span></div><p class="mk-meta">' + esc(POS_NAME[a.position] || '리베로') + ' · Lv ' + (a.level || 30) + '</p>' + traitHtml(a.trait, a.style) + (a.story ? '<p class="mk-story">' + esc(a.story) + '</p>' : '') + (a.currentStats ? statBars(a) : '') + '<div class="arow"><span class="grow dkm-hp">체력 ' + (a.hpMax || '-') + '</span>' + btn + '</div></article>';
    }).join('');
    var mats = m.mats || {}, recipe = m.recipe || {}, defs = m.matDefs || [];
    var recipeHtml = Object.keys(recipe).map(function (k) { var def = defs.filter(function (d) { return d.key === k; })[0], have = Number(mats[k]) || 0, need = recipe[k]; return '<li><i class="ds-icon ds-' + esc(k) + '" aria-hidden="true"></i><b>' + esc(def ? def.name : k) + '</b><span class="ds-count">' + num(have) + ' / ' + num(need) + '</span><small>' + (def ? def.stage + '단계 ' + esc(def.name) + ' 보상' : '') + '</small></li>'; }).join('');
    var craft = m.shark || {}, short = Object.keys(recipe).some(function (k) { return (Number(mats[k]) || 0) < recipe[k]; });
    var craftBtn = craft.crafted ? '<button class="btn small" disabled>조합 완료</button>' : '<button class="btn small primary" data-act="snack-craft"' + (short ? ' disabled' : '') + '>조합하기</button>';
    var shark = craft.athlete || {};
    var panel = '<section class="ds-craft"><div class="ds-shark"><span class="ds-shark-mark" aria-hidden="true">🦈</span><div><b>' + esc(shark.name || '샤크') + '</b><span>' + gradeBadge('S+') + ' 리베로 · Lv ' + (shark.level || 30) + '</span><small>심해 포식자 · 방어 +20, 스피드 +25 · 서브·스파이크 리시브에 성공하면 65% 확률로 바다 생물이 공에 붙고, 그 리시브의 데미지는 60% 줄어요(쿨타임 30초).</small></div></div><ul class="ds-recipe">' + recipeHtml + '</ul><div class="arow"><span class="muted grow">' + (short ? '재료를 더 모아 주세요.' : '재료를 모두 모았어요.') + '</span>' + craftBtn + '</div></section>';
    var scene = '<div class="bs-scene" aria-hidden="true"><i class="bs-sun"></i><i class="bs-gull g1"></i><i class="bs-gull g2"></i>' +
      '<svg class="bs-palm" viewBox="0 0 60 90"><path d="M30 88 C31 66 33 46 29 30" stroke="#6B4524" stroke-width="4" fill="none" stroke-linecap="round"/>' +
      '<path d="M29 30 C18 20 6 22 0 30 C10 26 20 27 29 32Z M29 30 C38 18 52 18 60 26 C50 24 40 26 30 32Z M29 30 C24 16 14 8 6 8 C16 12 24 20 28 31Z M29 30 C34 14 44 6 54 6 C44 12 36 20 30 31Z" fill="#1F7A55"/></svg>' +
      '<i class="bs-sea"></i><i class="bs-sand"></i></div>';
    return '<section class="dk-league ds-market beach-shop"><div class="bs-awning" aria-hidden="true"></div><header class="dk-hero">' + scene + '<p class="dk-kick"><span class="dk-badge">BEACH SNACK BAR</span><span class="dk-period" id="snack-period" data-period-status="' + per.st + '">' + esc(per.text) + '</span></p><h2 class="dk-title"><span class="bs-sign">매점</span></h2><p class="dk-sub">파도 소리가 들리는 바닷가 매점이에요. 심해 리그가 열리는 동안만 문을 열어요.</p></header><div class="dkm-grid bs-shelf">' + cards + '</div>' + panel + '</section>';
  }
  function drawShop() {
    if (!state.me) return renderShop();
    var cur = myCurrency(), sh = state.shop;
    if (!sh) { view.innerHTML = '<section class="card"><h2>상점</h2></section>' + (state.shopErr ? '<div class="empty"><span>' + esc(state.shopErr) + '</span></div>' : '<p class="empty">불러오는 중…</p>'); return; }
    var armR = state.rerollConfirm, poorR = cur != null && cur < sh.rerollCost;
    var top = '<section class="card"><div class="arow"><h2 class="grow">상점</h2>' + (cur != null ? '<span class="muted" style="font-size:.85rem">재화</span><span class="money">' + num(cur) + '</span>' : '') + (myEffort() != null ? '<span class="muted" style="font-size:.85rem;margin-left:8px">노력</span><span class="eff">' + num(myEffort()) + '</span>' : '') + '</div>' +
      (state.shopTab === 'event' ? '' : '<div class="arow shop-bar"><span class="grow">다음 초기화까지 <b class="cd" id="shop-cd">' + fmtCd(shopRemainingMs()) + '</b></span>' +
      '<button type="button" class="btn small' + (armR ? ' danger' : '') + '" data-act="shop-reroll"' + (poorR ? ' disabled' : '') + '>' + (armR ? '한 번 더 눌러 새로고침 (' + sh.rerollCost + ' 재화)' : '새로고침 (' + sh.rerollCost + ' 재화)') + '</button></div>' +
      '<p class="hint">산 선수는 <a href="#team">선수단</a>에서 배치해요.</p>') + '</section>';
    var eventLive = (state.snackMarket && snackPeriod(state.snackMarket).st === 'on') || !!(state.cosMarket && state.cosMarket.items && state.cosMarket.items.length && dokMarketPeriod(state.cosMarket).st === 'on');
    var tabs = '<div class="mk-filter cx-tabs" role="tablist" aria-label="상점 종류"><button type="button" class="btn small' + (state.shopTab !== 'event' ? ' on' : '') + '" data-act="shop-tab" data-tab="normal">일반</button><button type="button" class="btn small' + (state.shopTab === 'event' ? ' on' : '') + '" data-act="shop-tab" data-tab="event">이벤트' + (eventLive ? ' <i class="live-dot" aria-hidden="true"></i>' : '') + '</button></div>';
    var snack = limMarketHtml('snack', cur), cosmic = limMarketHtml('cos', cur);
    var eventSections = [{ html: snack, live: snackPeriod(state.snackMarket).st === 'on' }, { html: cosmic, live: !!(state.cosMarket && dokMarketPeriod(state.cosMarket).st === 'on') }].sort(function (a, b) { return Number(b.live) - Number(a.live); }).map(function (x) { return x.html; }).join('');
    view.innerHTML = top + tabs + (state.shopTab === 'event' ? (eventSections || '<div class="empty"><span>지금 열린 이벤트 상점이 없어요.</span></div>') : '<div class="shop-grid">' + sh.slots.map(function (s) { return shopCardHtml(s, cur); }).join('') + '</div>');
  }
  // 카운트다운(1초마다 숫자만 바꾸고, 0이 되면 상점을 다시 불러와요)
  setInterval(function () {
    if (parseHash().name !== 'shop' || !state.shop || !state.me) return;
    var left = shopRemainingMs(), el = $('#shop-cd');
    if (el) el.textContent = fmtCd(left);
    var cpe = $('#cosm-period'); if (cpe && state.cosMarket) cpe.textContent = dokMarketPeriod(state.cosMarket).text;
    var spe = $('#snack-period'); if (spe && state.snackMarket) { var sp = snackPeriod(state.snackMarket); spe.textContent = sp.text; if (spe.dataset.periodStatus !== sp.st && !state.snackTransitionLoad) { state.snackTransitionLoad = true; loadShop().then(function () { state.snackTransitionLoad = false; if (parseHash().name === 'shop') drawShop(); }); } }
    if (left <= 0 && !state.shopLoading && Date.now() - (state.shopLoadedAt || 0) > 2500) {
      state.shopLoading = true;
      loadShop().then(function () { state.shopLoading = false; if (parseHash().name === 'shop') { toast('상점이 새로 바뀌었어요.'); drawShop(); } });
    }
  }, 1000);

  /* ---------- 선수단 (덱 편집 방식) ---------- */
  // 위: 출전 덱 3칸(S·L·WS). 아래: 보유 선수 컬렉션(작은 카드 격자, 포지션 필터·정렬).
  // 카드를 누르면 아래에서 상세 시트가 올라와요(능력치·특성·훈련·주전 지정).
  // 덱 칸을 누르면 그 포지션만 걸러 보여 주는 '교체 모드'가 되고, 카드의 '넣기'로 한 번에 바꿔요.
  var TRAIN_NAME = { basic: '기본 훈련', focused: '집중 훈련', special: '특별 훈련' };
  var POS_ORDER = { S: 0, L: 1, WS: 2 };
  // 종합 능력: 방어·스피드·공격(리베로는 민첩 포함)의 평균. 카드 정렬과 한눈 비교용이에요.
  function ovrOf(a) {
    var s = statFill(a.position, a.currentStats || {}), v = statKeysOf(a.position).filter(function (k) { return k !== 'penetration'; }).map(function (k) { return s[k]; }); // (12/14) 서버 ovrOfStats와 같은 공식
    return Math.round(v.reduce(function (x, y) { return x + (Number(y) || 0); }, 0) / v.length);
  }
  function penPips(n) {
    var h = ''; for (var k = 1; k <= 4; k++) h += '<i class="' + (k <= n ? 'on' : '') + '"></i>';
    return '<span class="pen-pips" aria-label="관통 ' + n + '단계">' + h + '</span>';
  }
  function miniStats(a) {
    var s = a.currentStats || {}, bon = a.statBonus || {};
    s = statFill(a.position, s);
    var rows = statKeysOf(a.position).filter(function (k) { return k !== 'penetration'; }).map(function (k) { return [STAT_NM[k].charAt(0), s[k], bon[k]]; }); // (12/14) 포지션 능력치만(토스는 '토')
    return '<span class="dk-stats">' + rows.map(function (r) {
      return '<span><small>' + r[0] + '</small><b' + (r[2] > 0 ? ' class="bonus" title="특성 보너스 +' + r[2] + '"' : '') + '>' + r[1] + '</b></span>';
    }).join('') + (a.position === 'WS' ? '<span><small>관</small>' + penPips(s.penetration || 0) + '</span>' : '') + '</span>';
  }
  function lineupMap() { var lu = (state.meInfo && state.meInfo.me && state.meInfo.me.lineup) || {}, m = {}; ['S', 'L', 'WS'].forEach(function (p) { if (lu[p]) m[lu[p]] = p; }); return m; }

  function trainHtml(a, effort) {
    var tiers = state.data && state.data.rules && state.data.rules.training;
    if (!tiers) return '';
    if (a.maxLevel) return '<p class="muted" style="font-size:.8rem;margin:0">최고 레벨이라 더 훈련할 수 없어요.</p>';
    var btns = Object.keys(tiers).map(function (k) {
      var t = tiers[k], key = a.id + ':' + k, arm = state.trainConfirm === key, cost = t.effort != null ? t.effort : t.cost, poor = effort != null && effort < cost;
      return '<button type="button" class="btn small train-btn' + (arm ? ' danger' : '') + '" data-act="train" data-id="' + esc(a.id) + '" data-tier="' + esc(k) + '"' + (poor ? ' disabled' : '') + '>' +
        '<b>' + (arm ? '한 번 더 눌러 훈련' : esc(TRAIN_NAME[k] || k)) + '</b><small>노력 ' + cost + ' · +' + t.exp + ' EXP</small></button>';
    }).join('');
    var cheapest = Math.min.apply(null, Object.keys(tiers).map(function (k) { var t = tiers[k]; return t.effort != null ? t.effort : t.cost; }));
    var short = effort != null && effort < cheapest ? '<small class="muted">노력이 ' + (cheapest - effort) + ' 모자라요. 경기를 하면 쌓여요.</small>' : '';
    return '<div class="dk-train"><h3>훈련 <small>노력 ' + num(effort != null ? effort : 0) + ' 보유</small></h3><div class="train-row">' + btns + '</div>' + short + '</div>';
  }

  // (12/13) 선수 강화: 최고 레벨 선수만, 재화로 최대 5강. 성공·실패·하강 확률을 그대로 보여 줘요.
  function pct(x) { var v = Math.round(x * 1000) / 10; return (v % 1 ? v.toFixed(1) : String(v)) + '%'; }
  function enhHtml(a) {
    var E = a.enhance; if (!E) return '';
    var stars = ''; for (var k = 1; k <= E.max; k++) stars += '<i class="' + (k <= E.level ? 'on' : '') + '"></i>';
    var head = '<h3>강화 <small>' + (E.level ? E.level + '강 · 능력치 +' + E.bonusPct + '%' : '아직 강화하지 않았어요') + '</small></h3><div class="enh-stars" role="img" aria-label="' + E.level + ' / ' + E.max + '강">' + stars + '</div>';
    if (!E.unlocked) return '<div class="dk-enh lock">' + head + '<p class="muted enh-lock">Lv 30(최고 레벨)에 도달하면 강화할 수 있어요. 1강마다 능력치(관통 제외) +' + E.statPct + '%예요.</p></div>';
    if (!E.next) return '<div class="dk-enh max">' + head + '<p class="enh-max">최고 강화에 도달했어요!</p></div>';
    var n = E.next, cur = myCurrency(), poor = cur != null && cur < n.cost, arm = state.enhConfirm === a.id;
    var odds = '<div class="enh-odds"><span class="ok">성공 <b>' + pct(n.success) + '</b></span><span class="fl">실패 <b>' + pct(n.fail) + '</b><small>그대로</small></span>' + (n.down ? '<span class="dn">하강 <b>' + pct(n.down) + '</b><small>1단계 ↓</small></span>' : '') + '</div>';
    var btn = '<button type="button" class="btn small enh-btn' + (arm ? ' danger' : ' primary') + '" data-act="enhance" data-id="' + esc(a.id) + '"' + (poor ? ' disabled' : '') + '>' +
      (poor ? '재화 ' + num(n.cost - cur) + ' 부족' : arm ? '한 번 더 눌러 ' + num(n.cost) + ' 재화로 도전' : (E.level + 1) + '강 도전 · ' + num(n.cost) + ' 재화') + '</button>';
    return '<div class="dk-enh' + (state.enhFx && state.enhFx.id === a.id ? ' fx-' + state.enhFx.result : '') + '">' + head + odds + '<p class="muted enh-note">성공하면 ' + (E.level + 1) + '강(능력치 +' + Math.round(E.statPct * (E.level + 1) * 10) / 10 + '%). 재화는 결과와 상관없이 써요.</p>' + btn + '</div>';
  }

  // 한계 돌파(v23): 카드용 작은 표시와 선수 시트 섹션
  var LB_ERR = { grade_too_low: 'A급 이상 선수만 한계 돌파할 수 있어요.', not_ready: '아직 기록이 모자라요.', already_done: '이미 한계 돌파한 선수예요.', not_broken: '먼저 한계 돌파를 해야 해요.', insufficient_effort: '노력이 부족해요.', pending_choice: '먼저 새 특성과 기존 특성 중 하나를 골라 주세요.', no_candidates: '뽑을 수 있는 특성이 더 없어요.' };
  function lbMark(a) {
    var L = a && a.limitBreak; if (!L || !L.ready) return '';
    return ' <span class="lb-mark" title="한계 돌파 가능" aria-label="한계 돌파 가능">◆</span>';
  }
  // 이름 색: 한계 돌파를 마친 선수만 .lb-name (공용)
  function enhTag(a) { var e = a && a.enhance && a.enhance.level; return e ? ' <span class="enh-tag e' + e + '" title="' + e + '강">+' + e + '</span>' : ''; }
  // 강화 단계 숫자만으로 태그(경기 스냅샷·전적처럼 선수 객체가 없을 때)
  function enhLv(n) { n = Number(n) || 0; return n ? ' <span class="enh-tag e' + n + '" title="' + n + '강">+' + n + '</span>' : ''; }
  // (12/13 Song) 한계 돌파 추가 특성: 다이아 표시 + 색 띠로 눈에 띄게
  function lbExtraHtml(x, cls) { return x ? '<span class="lb-x' + (cls || '') + ' r' + (x.step || 1) + '" title="한계 돌파 추가 특성 · ' + esc(x.label) + '"><i aria-hidden="true">◆</i>' + esc(x.label) + '</span>' : ''; }
  function lbNameCls(a) { var L = a && a.limitBreak; return L && L.done ? ' lb-name' : ''; }
  function lbNameAttr(a) { var L = a && a.limitBreak; return L && L.done ? ' title="한계 돌파 완료"' : ''; }
  function lbPct(L) { return Math.max(0, Math.min(100, Math.round((L.count || 0) / (L.need || 1) * 100))); }
  // 카드·덱 칸 아래 얇은 진행 줄(자격 있는 선수만, 돌파 전까지)
  function lbProg(a) {
    var L = a && a.limitBreak; if (!L || L.done || L.eligible === false) return '';
    return '<i class="lb-prog' + (L.ready ? ' full' : '') + '" style="--f:' + lbPct(L) + '" role="img" aria-label="한계 돌파 ' + L.count + ' / ' + L.need + '"></i>';
  }
  function lbCls(a) { var L = a && a.limitBreak; return L && L.ready ? ' lb-rdy' : ''; }
  function lbStripHtml(list, on) {
    var ready = list.filter(function (a) { return a.limitBreak && a.limitBreak.ready; });
    if (!ready.length) return '';
    ready.sort(function (x, y) { return (on[y.id] ? 1 : 0) - (on[x.id] ? 1 : 0); });
    var f = ready[0];
    return '<p class="lb-strip"><span class="lb-gem" aria-hidden="true">◆</span><span>한계 돌파 가능 <b>' + ready.length + '명</b></span>' +
      '<button type="button" class="lb-go" data-act="ath-open" data-id="' + esc(f.id) + '"><span class="' + lbNameCls(f).trim() + '">' + esc(f.name) + '</span> 열기 ›</button></p>';
  }
  function lbTrait(t, cls) {
    return stepBadge(t) + '<span class="lb-tr r' + t.step + (cls || '') + '">' + esc(t.label) + '</span> <span class="muted">' + esc(t.desc) + '</span>';
  }
  function lbHtml(a, effort) {
    var L = a.limitBreak; if (!L) return '';
    var id = esc(a.id);
    if (!L.done && L.eligible === false) {
      return '<div class="dk-lb lock"><h3>한계 돌파</h3><p class="muted lb-lock">' + esc(L.reason || ((L.minGrade || 'A') + '급 이상부터 한계 돌파 가능')) + '</p></div>';
    }
    var burst = state.lbBurst === a.id ? ' lb-burst' : '';
    var h = '<div class="dk-lb' + (L.done ? ' done' : L.ready ? ' ready' : '') + burst + '"><h3><span class="lb-gem" aria-hidden="true">◆</span>한계 돌파' + (L.done ? ' <small>완료</small>' : '') + '</h3>';
    if (!L.done) {
      var pct = lbPct(L), left = Math.max(0, (L.need || 0) - (L.count || 0));
      h += '<div class="lb-meter"><div class="lb-top"><span>' + esc(L.label) + '</span><span class="lb-n"><b>' + L.count + '</b> / ' + L.need + '</span></div>' +
        '<div class="lb-bar" style="--f:' + pct + '" role="img" aria-label="' + esc(L.label) + ' ' + L.count + ' / ' + L.need + '">' +
        [25, 50, 75].map(function (m) { return '<i class="tick' + (pct >= m ? ' hit' : '') + '" style="left:' + m + '%"></i>'; }).join('') + '</div>' +
        '<small class="muted">' + (L.ready ? '기록을 모두 채웠어요. 노력 없이 한 번만 돌파할 수 있어요.' : '앞으로 ' + left + '번 더') + '</small></div>';
      if (L.ready) {
        var arm = state.lbConfirm === a.id;
        h += '<button type="button" class="btn primary lb-cta" data-act="lb-break" data-id="' + id + '">' + (arm ? '한 번 더 눌러 한계 돌파' : '한계 돌파') + '</button>';
      }
      return h + '</div>';
    }
    var flash = state.lbFlash && L.extra && state.lbFlash === L.extra.key ? ' lb-new' : '';
    if (!L.pending) h += '<p class="mk-trait lb-extra"><small class="lb-k">추가 특성</small> ' + (L.extra ? lbTrait(L.extra, flash) : '<span class="muted">아직 없음</span>') + '</p>';
    if (L.pending) {
      var pf = state.lbFlash && state.lbFlash === L.pending.key ? ' lb-new' : '';
      h += '<div class="lb-pick"><p class="lb-opt"><small class="lb-k">새 특성</small> ' + lbTrait(L.pending, pf) + '</p>' +
        (L.extra ? '<p class="lb-opt"><small class="lb-k">기존 특성</small> ' + lbTrait(L.extra, '') + '</p>' : '') +
        '<div class="acts"><button type="button" class="btn primary" data-act="lb-pick" data-id="' + id + '" data-choice="new">새 특성으로</button>' +
        '<button type="button" class="btn" data-act="lb-pick" data-id="' + id + '" data-choice="old">기존 특성 유지</button></div></div>';
      return h + '</div>';
    }
    var cost = L.drawCost, poor = effort != null && effort < cost;
    h += '<button type="button" class="btn" data-act="lb-draw" data-id="' + id + '"' + (poor ? ' disabled' : '') + '>' + (L.extra ? '다시 뽑기' : '특성 뽑기') + ' (노력 ' + cost + ')</button>' +
      (poor ? '<small class="muted">노력이 ' + (cost - effort) + ' 모자라요.</small>' : '') +
      '<small class="muted lb-note">※ 특성 뽑기에는 스텝 3 패시브 능력까지만 등장해요.</small>'; // (12/13 Song)
    return h + '</div>';
  }

  function slotHtml(pos, a) {
    var on = state.teamPos === pos;
    if (!a) {
      return '<button type="button" class="dk-slot empty p-' + pos + (on ? ' on' : '') + '" data-act="team-slot" data-pos="' + pos + '">' +
        '<span class="dk-pos">' + pos + '</span><span class="dk-empty">+<small>' + POS_NAME[pos] + ' 넣기</small></span></button>';
    }
    return '<button type="button" class="dk-slot p-' + pos + (on ? ' on' : '') + lbCls(a) + '" data-act="team-slot" data-pos="' + pos + '" aria-label="' + POS_NAME[pos] + ' ' + esc(a.name) + ', 눌러서 교체">' +
      '<span class="dk-pos">' + pos + '</span><span class="dk-ovr">' + gradeBadge(a.grade) + ovrOf(a) + '</span>' +
      '<span class="dk-nm' + lbNameCls(a) + '"' + lbNameAttr(a) + '>' + esc(a.name) + enhTag(a) + '</span><span class="dk-lv">Lv ' + a.level + (a.trait ? ' · ' + stepMark(a.trait.step, true, a.trait.key) + esc(a.trait.label) : '') + lbMark(a) + '</span>' +
      lbExtraHtml(a.extraTrait, ' dk-x') +
      '<span class="dk-swap">' + (on ? '교체할 선수를 고르세요' : '눌러서 교체') + '</span>' + lbProg(a) + '</button>';
  }

  function collCardHtml(a, starterPos, starter) {
    var isOn = !!starterPos, swap = state.teamPos && state.teamPos === a.position && !isOn;
    var diff = '';
    if (swap && starter) {
      var d = ovrOf(a) - ovrOf(starter);
      diff = '<span class="dk-diff ' + (d > 0 ? 'up' : d < 0 ? 'down' : '') + '">' + (d > 0 ? '+' + d : d === 0 ? '±0' : d) + '</span>';
    }
    return '<div class="dk-card p-' + a.position + (isOn ? ' is-on' : '') + lbCls(a) + '">' +
      '<button type="button" class="dk-open" data-act="ath-open" data-id="' + esc(a.id) + '">' +
      '<span class="dk-top"><span class="dk-pos">' + a.position + '</span><span class="dk-ovr">' + gradeBadge(a.grade) + ovrOf(a) + diff + '</span></span>' +
      '<span class="dk-nm' + lbNameCls(a) + '"' + lbNameAttr(a) + '>' + esc(a.name) + enhTag(a) + '</span>' +
      '<span class="dk-lv">Lv ' + a.level + (isOn ? ' · <b>출전 중</b>' : '') + lbMark(a) + '</span>' +
      (a.trait ? '<span class="dk-trait">' + stepBadge(a.trait) + esc(a.trait.label) + '</span>' : '') +
      lbExtraHtml(a.extraTrait, ' dk-x') +
      (a.style ? '<span class="dk-trait">' + esc(a.style.label) + '</span>' : '') +
      miniStats(a) + lbProg(a) + '</button>' +
      (swap ? '<button type="button" class="btn small primary dk-put" data-act="set-starter" data-id="' + esc(a.id) + '" data-pos="' + esc(a.position) + '">넣기</button>' : '') +
      '</div>';
  }

  function renderTeam() {
    if (!state.me) {
      view.innerHTML = '<div class="empty"><span>선수단을 보려면 먼저 로그인하세요.</span><button type="button" class="btn primary" data-act="open-picker">로그인 / 처음 시작하기</button></div>';
      return;
    }
    if (!state.meInfo) {
      view.innerHTML = '<p class="empty">불러오는 중…</p>';
      loadMe().then(function () { if (parseHash().name === 'team' && state.meInfo) renderTeam(); });
      return;
    }
    var info = state.meInfo, me = info.me, list = info.athletes || [], lineup = me.lineup || {}, on = lineupMap();
    var byId = {}; list.forEach(function (a) { byId[a.id] = a; });
    var starters = ['S', 'L', 'WS'].map(function (p) { return byId[lineup[p]] || null; });
    var filled = starters.filter(Boolean);
    var teamOvr = filled.length ? Math.round(filled.reduce(function (x, a) { return x + ovrOf(a); }, 0) / filled.length) : 0;

    var deck = '<section class="card dk-deck"><h2>출전 덱</h2>' +
      '<div class="dk-wallet"><span><small>팀 종합</small><b class="money">' + (filled.length ? teamOvr : '-') + '</b></span>' +
      '<span><small>재화</small><b class="money">' + num(me.currency) + '</b></span>' +
      (me.effort != null ? '<span><small>노력</small><b class="eff">' + num(me.effort) + '</b></span>' : '') + '</div>' +
      lbStripHtml(list, on) + '<div class="dk-slots">' + ['S', 'L', 'WS'].map(function (p, i) { return slotHtml(p, starters[i]); }).join('') + '</div>' +
      (filled.length < 3 ? '<p class="hint">세 칸이 다 차야 경기에 나갈 수 있어요.</p>' : '') +
      (filled.filter(function (a) { return a.grade === 'S+'; }).length > 1 ? '<p class="hint warn">S+ 선수는 한 팀에 한 명만 출전할 수 있어요. 한 명을 다른 선수로 바꿔야 경기를 할 수 있어요.</p>' : '') + '</section>';

    var pos = state.teamPos || '', sort = state.teamSort || 'grade';
    var shown = list.filter(function (a) { return !pos || a.position === pos; }).sort(function (a, b) {
      if (sort === 'grade') return ((GRADE_ORD[b.grade] || 0) - (GRADE_ORD[a.grade] || 0)) || (ovrOf(b) - ovrOf(a)) || (b.level - a.level);
      if (sort === 'name') return a.name.localeCompare(b.name, 'ko');
      if (sort === 'level') return (b.level - a.level) || (ovrOf(b) - ovrOf(a));
      if (sort === 'pos') return (POS_ORDER[a.position] - POS_ORDER[b.position]) || (ovrOf(b) - ovrOf(a));
      return (ovrOf(b) - ovrOf(a)) || (b.level - a.level);
    });
    var counts = { '': list.length, S: 0, L: 0, WS: 0 }; list.forEach(function (a) { counts[a.position] += 1; });
    var tools = '<div class="dk-tools"><div class="mk-filter" role="tablist" aria-label="포지션">' + [['', '전체'], ['S', 'S'], ['L', 'L'], ['WS', 'WS']].map(function (f) {
        return '<button type="button" class="btn small' + (pos === f[0] ? ' on' : '') + '" data-act="team-filter" data-pos="' + f[0] + '">' + f[1] + ' <small>' + counts[f[0]] + '</small></button>';
      }).join('') + '</div>' +
      '<label class="dk-sort"><span class="sr">정렬</span><select data-team-sort>' + [['grade', '등급순'], ['ovr', '종합순'], ['level', '레벨순'], ['pos', '포지션순'], ['name', '이름순']].map(function (o) {
        return '<option value="' + o[0] + '"' + (sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
      }).join('') + '</select></label></div>';
    var swapNote = pos && state.teamSwap ? '<p class="dk-note">' + POS_NAME[pos] + ' 교체 중 · 넣을 선수의 "넣기"를 누르세요 <button type="button" class="btn small" data-act="team-filter" data-pos="">그만두기</button></p>' : '';
    var starterForPos = pos ? byId[lineup[pos]] : null;
    var coll = '<section class="card"><div class="arow"><h2 class="grow">보유 선수 ' + list.length + '명</h2><a class="btn small" href="#shop">상점</a></div>' + tools + swapNote +
      (shown.length ? '<div class="dk-grid">' + shown.map(function (a) { return collCardHtml(a, on[a.id], starterForPos); }).join('') + '</div>'
        : '<div class="empty"><span>' + (list.length ? '이 포지션 선수가 없어요. 상점에서 영입해 보세요.' : '아직 보유한 선수가 없어요.') + '</span></div>') + '</section>';

    view.innerHTML = deck + coll + tacticHtml(info);
    renderAthSheet();
  }

  // 선수 상세 시트
  function athSheet() {
    var el = $('#ath-sheet');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ath-sheet'; el.className = 'sheet'; el.hidden = true;
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
      el.innerHTML = '<div class="sheet-card"></div>';
      el.addEventListener('click', function (e) { if (e.target === el) closeAthSheet(); });
      document.body.appendChild(el);
    }
    return el;
  }
  function closeAthSheet() {
    state.teamDetail = null; state.trainConfirm = null;
    var el = $('#ath-sheet'); if (el) el.hidden = true;
    document.body.classList.remove('sheet-open');
  }
  function renderAthSheet() {
    var id = state.teamDetail, info = state.meInfo;
    var a = id && info && parseHash().name === 'team' ? (info.athletes || []).filter(function (x) { return x.id === id; })[0] : null;
    if (!a) { closeAthSheet(); return; }
    var el = athSheet(), on = lineupMap()[a.id];
    var f = a.maxLevel ? 100 : Math.round(Math.min(1, a.exp / (a.expToNext || 1)) * 100);
    var starter = !on ? starterOf(a.position) : null;
    var cmp = starter ? '<p class="vs-line"><small>지금 주전 ' + esc(starter.name) + ' (종합 ' + ovrOf(starter) + ')보다</small><span class="' + (ovrOf(a) >= ovrOf(starter) ? 'up' : 'down') + '">종합 ' + signed(ovrOf(a) - ovrOf(starter)) + '</span></p>' : '';
    var effort = info.me.effort != null ? info.me.effort : 0, opening = el.hidden;
    el.querySelector('.sheet-card').innerHTML =
      '<div class="arow sheet-head"><span class="dk-pos big p-' + a.position + '">' + a.position + '</span>' + gradeBadge(a.grade) + '<h2 class="grow" style="margin:0"><span class="' + lbNameCls(a).trim() + '">' + esc(a.name) + '</span>' + enhTag(a) + '</h2><span class="dk-ovr big">' + ovrOf(a) + '</span><button type="button" class="sheet-x" data-act="ath-close" aria-label="닫기">✕</button></div>' +
      '<div class="xp-row"><strong style="color:var(--fg)">Lv ' + a.level + '</strong><div class="bar" style="--f:' + f + '" role="img" aria-label="경험치 ' + a.exp + ' / ' + a.expToNext + '"></div><span>' + (a.maxLevel ? '최고 레벨' : a.exp + ' / ' + a.expToNext) + '</span></div>' +
      traitHtml(a.trait, a.style) + (a.story ? '<p class="mk-story">' + esc(a.story) + '</p>' : '') +
      statBars(a) + cmp +
      (on ? '<p class="starting">' + POS_NAME[on] + ' 주전으로 출전 중</p>'
        : '<button type="button" class="btn primary" data-act="set-starter" data-id="' + esc(a.id) + '" data-pos="' + esc(a.position) + '">' + POS_NAME[a.position] + ' 주전으로 넣기</button>') +
      lbHtml(a, effort) +
      trainHtml(a, effort) +
      enhHtml(a) +
      '<div class="dk-release"><button type="button" class="btn danger-o" data-act="ath-release" data-id="' + esc(a.id) + '"' + (on ? ' disabled' : '') + '>방출 (+' + (a.releasePrice || 0) + ' 재화' + (a.releaseEffort != null ? ', +' + a.releaseEffort + ' 노력' : '') + ')</button>' +
      (on ? '<small class="muted">출전 중인 선수는 방출할 수 없어요. 먼저 다른 선수로 바꿔 주세요.</small>' : '') + '</div>';
    el.hidden = false;
    document.body.classList.add('sheet-open');
    if (opening) { el.querySelector('.sheet-card').scrollTop = 0; el.querySelector('.sheet-x').focus({ preventScroll: true }); }
  }

  // 선수단 자동 저장: 칸을 바꾸면 바로 서버에 저장해요(세 포지션이 모두 골라져 있을 때만).
  function lineupFromSelects() {
    var lineup = {};
    Array.prototype.forEach.call(document.querySelectorAll('[data-lineup]'), function (s) { lineup[s.dataset.lineup] = s.disabled ? '' : s.value; });
    return lineup;
  }
  function saveLineup(lineup, changedPos) {
    var missing = ['S', 'L', 'WS'].filter(function (p) { return !lineup[p]; });
    if (missing.length) {
      toast(missing.map(function (p) { return POS_NAME[p]; }).join(', ') + '까지 고르면 저장돼요.');
      return Promise.resolve();
    }
    var athl = (state.meInfo && state.meInfo.athletes) || [], spN = ['S', 'L', 'WS'].filter(function (p) { return athl.some(function (x) { return x.id === lineup[p] && x.grade === 'S+'; }); }).length;
    if (spN > 1) { toast('S+ 선수는 한 팀에 한 명만 출전할 수 있어요. 다른 S+ 선수를 먼저 빼 주세요.'); if (parseHash().name === 'team') renderTeam(); return Promise.resolve(); } // (12/14)
    return api('/api/me/lineup', { method: 'PUT', body: { lineup: lineup } }).then(function () {
      var a = changedPos && state.meInfo && (state.meInfo.athletes || []).filter(function (x) { return x.id === lineup[changedPos]; })[0];
      toast(a ? a.name + ' 선수가 ' + POS_NAME[changedPos] + ' 주전이 됐어요.' : '선수단을 저장했어요. 다음 경기부터 이 선수들이 출전해요.');
      state.meInfo = null; return loadMe();
    }).catch(handleErr).then(function () { if (parseHash().name === 'team') renderTeam(); });
  }

  // 경기 알림: 다른 탭에 있어도 내가 할 일이 생기면 경기 탭에 숫자 배지, 화면 위에 알림 줄을 띄워요.
  function alertBar() {
    var el = $('#alert-bar');
    if (!el) {
      el = document.createElement('div');
      el.id = 'alert-bar'; el.className = 'alert-bar'; el.setAttribute('role', 'status'); el.hidden = true;
      var nav = $('.tabs'); nav.parentNode.insertBefore(el, nav.nextSibling);
    }
    return el;
  }
  function pendingItems() {
    var info = state.meInfo; if (!state.me || !info || !info.open) return [];
    var now = Date.now() + (state.clockOffset || 0), out = [];
    info.open.forEach(function (m) {
      var nm = esc(m.otherName), href = '#watch=' + encodeURIComponent(m.id);
      if (m.sim && m.sim.endsAt > now) out.push({ id: m.id, text: '<span class="live-dot"></span>' + nm + '님과의 경기가 ' + (m.sim.startAt > now ? '곧 시작해요' : '진행 중이에요'), href: href, btn: '보러 가기', live: true });
      else if (m.role === 'opponent' && m.status === 'waiting') out.push({ id: m.id, text: nm + '님이 경기를 신청했어요', href: '#match', btn: '확인하기' });
      else if (m.role === 'opponent' && !m.sim) out.push({ id: m.id, text: nm + '님이 경기를 신청했어요. 상대가 시작하면 중계가 열려요', href: '#match', btn: '확인하기' });
      else if (m.role === 'starter' && m.status === 'playing' && !m.sim && m.kind === 'volley') out.push({ id: m.id, text: nm + '님이 준비됐어요. 경기를 시작하세요', href: '#match', btn: '시작하러 가기' });
    });
    return out;
  }
  function updateAlerts() {
    var items = pendingItems(), name = parseHash().name, tab = $('#tab-match');
    var badge = tab.querySelector('.tab-badge');
    if (items.length) {
      if (!badge) { badge = document.createElement('span'); badge.className = 'tab-badge'; tab.appendChild(badge); }
      badge.textContent = items.length;
      tab.setAttribute('aria-label', '경기, 확인할 일 ' + items.length + '개');
    } else {
      if (badge) badge.remove();
      tab.removeAttribute('aria-label');
    }
    document.title = (items.length ? '(' + items.length + ') ' : '') + '코트 리그';
    // 알림 줄은 경기·중계 화면에서는 이미 보이니 숨겨요. 진행 중인 경기가 있으면 그것을 먼저 보여 줘요.
    var bar = alertBar(), top = items.filter(function (x) { return x.live; })[0] || items[0];
    if (!top || name === 'match' || name === 'watch' || name === 'admin') { bar.hidden = true; return; }
    bar.hidden = false;
    bar.innerHTML = '<span class="grow">' + top.text + (items.length > 1 ? ' <small>외 ' + (items.length - 1) + '건</small>' : '') + '</span><a class="btn small primary" href="' + top.href + '">' + top.btn + '</a>';
  }

  // 팀 전술 고르기(누르면 바로 저장, 다음 경기부터 적용)
  // 선수 특성(v8): 선수마다 하나씩 붙는 고유 특성. 이름과 효과 설명을 한 줄로 보여 줘요.
  // 윙스파이커 성격(v11)도 같은 모양으로 한 줄 더 보여 줘요.
function traitHtml(t, s) {
    var out = '';
    if (t) {
      out += '<p class="mk-trait">' + stepBadge(t) + '<span class="chip tr-name">' + esc(t.label) + '</span>' + (t.kind ? '<small class="tr-kind">' + esc(KIND_LABEL[t.kind] || t.kind) + '</small>' : '') + ' <span class="muted">' + esc(t.desc) + '</span></p>';
    }
    if (s) out += '<p class="mk-trait"><span class="chip">성격 · ' + esc(s.label) + '</span> <span class="muted">' + esc(s.desc) + '</span></p>';
    return out;
  }
  function stepBadge(t) { return t && t.step ? '<span class="step s' + t.step + '" title="' + t.step + '스텝">' + stepMark(t.step, false, t.key) + '</span>' : ''; }

  function tacticHtml(info) {
    var list = info.tactics || [], cur = (info.me && info.me.tactic) || 'balanced';
    if (!list.length) return '';
    return '<section class="card"><h2>팀 전술</h2><p class="hint">누르면 바로 저장되고 다음 경기부터 적용돼요.</p>' +
      '<div class="acts" role="radiogroup" aria-label="팀 전술">' + list.map(function (t) {
        var on = t.key === cur;
        return '<button type="button" class="btn' + (on ? ' primary' : '') + '" role="radio" aria-checked="' + on + '" data-act="set-tactic" data-tactic="' + esc(t.key) + '">' + esc(t.label) + '</button>';
      }).join('') + '</div>' +
      '<p class="muted" style="font-size:.85rem;margin-top:.5rem">' + esc((list.filter(function (t) { return t.key === cur; })[0] || {}).desc || '') + '</p></section>';
  }

  /* ---------- 관리자 ---------- */
function loadTraits() {
    if (state.traits) return Promise.resolve();
    return api('/api/traits').then(function (r) { state.traits = r.traits || []; }).catch(function () { state.traits = state.traits || []; });
  }
  /* ---------- 특성 도감 ---------- */
  var STAT_KO = { defense: '방어', speed: '스피드', attack: '공격', penetration: '관통', agility: '민첩', toss: '토스' };
  function secs(ms) { var s = ms / 1000; return (s % 1 ? s.toFixed(1) : s) + '초'; }
  function traitRowHtml(t) {
    var meta = [];
    if (t.cdMs != null) meta.push('쿨타임 <b>' + secs(t.cdMs) + '</b>');
    if (t.firstMs != null) meta.push('첫 사용 <b>' + secs(t.firstMs) + '</b>');
    if (t.durationMs != null) meta.push('지속 <b>' + secs(t.durationMs) + '</b>');
    if (t.statBonus && t.kind !== 'stat') Object.keys(t.statBonus).forEach(function (k) {
      var pv = t.statBonus[k]; if (pv && typeof pv === 'object') return;
      meta.push((STAT_KO[k] || esc(k)) + ' <b class="bn">' + signed(Number(pv)) + '</b>');
    });
    return '<li class="tr-row s' + t.step + '"><div class="tr-h">' + stepBadge(t) + '<b class="tr-n">' + esc(t.label) + '</b><small>' + esc(KIND_LABEL[t.kind] || t.kind || '') + ' · ' + (t.pos || []).map(esc).join(' ') + '</small></div>' +
      '<p class="tr-d">' + esc(t.desc) + '</p>' + (meta.length ? '<p class="tr-m">' + meta.map(function (m) { return '<span>' + m + '</span>'; }).join('') + '</p>' : '') + '</li>';
  }
  // (12/13) 도감: 특성 도감 / 선수 도감(상점 S급 + S+) 탭
  function codexTabs(cur) {
    return '<div class="mk-filter cx-tabs" role="tablist" aria-label="도감 종류">' + [['traits', '특성 도감'], ['players', '선수 도감']].map(function (f) {
      return '<button type="button" class="btn small' + (cur === f[0] ? ' on' : '') + '" data-act="codex-tab" data-tab="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>';
  }
  var CX_POS = { S: '세터', L: '리베로', WS: '윙스파이커' }, CX_STYLE = { power: '파워 히터', allround: '올라운더', tempo: '템포 스트라이커' };
  function renderPlayerCodex() {
    if (!state.traits || !state.codex) {
      view.innerHTML = '<p class="empty">불러오는 중…</p>';
      Promise.all([loadTraits(), state.codex ? null : api('/api/codex').then(function (r) { state.codex = r; }).catch(function () { state.codex = { s: [], dok: [], sPlus: [], cosmic: [] }; })])
        .then(function () { if (parseHash().name === 'traits' && state.codexTab === 'players') renderPlayerCodex(); });
      return;
    }
    var pos = state.traitPos || '';
    var filt = '<div class="mk-filter" role="tablist" aria-label="포지션">' + [['', '전체'], ['S', 'S'], ['L', 'L'], ['WS', 'WS']].map(function (f) {
      return '<button type="button" class="btn small' + (pos === f[0] ? ' on' : '') + '" data-act="traits-pos" data-pos="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>';
    var tmap = {}; state.traits.forEach(function (t) { tmap[t.key] = t; });
    function card(l) {
      var t = tmap[l.traitKey] || { label: l.traitKey, desc: '' }, ps = l.potentialStats || {};
      ps = statFill(l.position, ps);
      var st = statKeysOf(l.position).filter(function (k) { return k !== 'penetration'; }).map(function (k) { return [k, STAT_NM[k]]; }); // (12/14) 포지션 능력치만
      var bars = st.map(function (k) { var v = ps[k[0]] != null ? ps[k[0]] : 100, w = Math.max(4, Math.min(100, v / 2)); return '<div class="cx-st"><span>' + k[1] + '</span><i><b style="width:' + w + '%"></b></i><em>' + v + '</em></div>'; }).join('') +
        (l.position === 'WS' ? '<div class="cx-st"><span>관통</span><em class="cx-pen">' + (ps.penetration || 0) + '단계</em></div>' : '');
      return '<li class="cx-card' + (l.grade === 'S+' ? ' sp' : '') + '"><div class="cx-h">' + gradeBadge(l.grade) + '<b class="cx-n">' + esc(l.name) + '</b><small>' + esc(CX_POS[l.position] || l.position) + (l.wsStyle ? ' · ' + esc(CX_STYLE[l.wsStyle] || l.wsStyle) : '') + '</small></div>' +
        (l.source && l.source !== 'shop' && l.source !== 'dok_market' && l.source !== 'cosmic_market' ? '<p class="cx-src">' + esc(l.source) + '</p>' : '') +
        '<div class="cx-stats">' + bars + '</div>' +
        '<div class="cx-tr">' + stepBadge(t) + '<b>' + esc(t.label) + '</b><small>' + esc(KIND_LABEL[t.kind] || t.kind || '') + '</small></div><p class="tr-d">' + esc(t.desc || '') + '</p>' +
        (l.story ? '<p class="cx-story">' + esc(l.story) + '</p>' : '') + '</li>';
    }
    function sect(title, list, foot) {
      list = list.filter(function (l) { return !pos || l.position === pos; });
      if (!list.length) return '';
      list = list.slice().sort(function (a, b) { return ['S', 'L', 'WS'].indexOf(a.position) - ['S', 'L', 'WS'].indexOf(b.position); });
      return '<section class="tr-grp"><h3>' + title + ' <small>' + list.length + '</small></h3>' + (foot ? '<p class="tr-foot">' + foot + '</p>' : '') + '<ul class="cx-list">' + list.map(card).join('') + '</ul></section>';
    }
    // (12/14) 기본 선수(상점 S급)와 리그 전용 선수(도깨비 리그·코스믹 리그)를 구역을 나눠 보여줘요.
    var sPlus = state.codex.sPlus || [];
    var dokPlus = sPlus.filter(function (l) { return (l.source || '').indexOf('도깨비') >= 0; });
    var cosPlus = sPlus.filter(function (l) { return (l.source || '').indexOf('코스믹') >= 0; });
    var sharkPlus = state.codex.shark ? [state.codex.shark] : sPlus.filter(function (l) { return (l.source || '').indexOf('심해') >= 0; });
    view.innerHTML = '<section class="card tr-page"><div class="arow"><h2 class="grow">선수 도감</h2>' + filt + '</div>' + codexTabs('players') +
      sect('기본 S급', state.codex.s || [], '상점 S급 슬롯에 나오는 선수예요. 특성마다 한 명씩이고, 능력치는 Lv30 최대치예요.') +
      '<h2 class="cx-league-h dk">👹 도깨비 리그 선수</h2>' +
      sect('도깨비 리그 S+', dokPlus, '도깨비 리그 10단계 보상이었어요. 도깨비 리그는 12/15에 끝났어요.') +
      sect('도깨비 리그 S급 · 도깨비 시장 한정', state.codex.dok || [], '도깨비 시장에서만 팔던 한정 선수예요. 도깨비 시장은 12/15에 문을 닫았어요.') +
      '<h2 class="cx-league-h cs">🌌 코스믹 리그 선수</h2>' +
      sect('코스믹 리그 S+', cosPlus, '코스믹 리그 10단계 보상이에요. 상점에는 나오지 않아요.') +
      sect('코스믹 리그 S급 · 우주 정거장 한정', state.codex.cosmic || [], '우주 정거장에서만 파는 한정 선수예요. 코스믹 리그가 열린 동안만 영입할 수 있어요.') +
      '<h2 class="cx-league-h ds">🌊 심해 리그 선수</h2>' +
      sect('심해 리그 S급 · 매점 한정', state.codex.deepsea || [], '심해 리그 매점에서만 영입할 수 있는 S급 선수예요.') +
      sect('S+ 리베로 샤크', sharkPlus, '심해 리그 7~10단계에서 산호 조각 13·흑진주 10·심해 비늘 8·샤크 이빨 8개를 모아 매점에서 조합해요. 7~9단계는 이기면 1개, 10단계(보스 샤크)는 이기면 3개, 져도 5점 이상 따면 1개를 얻어요. 리시브할 때 65% 확률(쿨타임 30초)로 공에 물고기를 붙여요: 피라냐·백상아리·거대 오징어는 스파이크를 받은 상대에게 출혈(체력이 계속 줄어요)과 리시브 약화를 걸어요. 백상아리가 붙은 공은 블로킹을 이빨로 물어뜯으며 뚫고, 그때 백상아리는 사라져요. 향유고래는 공과 함께 상대 코트로 날아가 득점해요. 서브와 스파이크 리시브 모두에서 발동하고, 발동한 리시브는 받는 데미지가 60% 줄어요. 빠른 공을 받을수록 더 센 물고기가 나와요.') + '</section>';
  }
  function renderTraits() {
    if (state.codexTab === 'players') return renderPlayerCodex();
    if (!state.traits) {
      view.innerHTML = '<p class="empty">불러오는 중…</p>';
      loadTraits().then(function () { if (parseHash().name === 'traits') renderTraits(); });
      return;
    }
    var pos = state.traitPos || '';
    var filt = '<div class="mk-filter" role="tablist" aria-label="포지션">' + [['', '전체'], ['S', 'S'], ['L', 'L'], ['WS', 'WS']].map(function (f) {
      return '<button type="button" class="btn small' + (pos === f[0] ? ' on' : '') + '" data-act="traits-pos" data-pos="' + f[0] + '">' + f[1] + '</button>';
    }).join('') + '</div>';
    view.innerHTML = '<section class="card tr-page"><div class="arow"><h2 class="grow">특성 도감</h2>' + filt + '</div>' + codexTabs('traits') +
      '<input type="search" id="tr-q" placeholder="이름·효과 검색" aria-label="특성 검색" value="' + esc(state.traitQ) + '"><div id="tr-body"></div></section>';
    drawTraitList();
  }
  // 검색 중에도 입력 칸이 그대로 있도록 목록만 다시 그려요.
  function drawTraitList() {
    var body = $('#tr-body'); if (!body) return;
    var pos = state.traitPos || '', q = state.traitQ.trim().toLowerCase();
    var list = state.traits.filter(function (t) {
      return (!pos || (t.pos || []).indexOf(pos) >= 0) && (!q || (t.label + ' ' + t.desc).toLowerCase().indexOf(q) >= 0);
    });
    // (12/14) 기본 특성은 스텝별로, 도깨비 리그·코스믹 리그 특성은 따로 묶어서 보여줘요.
    var basic = list.filter(function (t) { return !t.theme; });
    var groups = [1, 2, 3, 4, 5].map(function (st) {
      var g = basic.filter(function (t) { return t.step === st; });
      if (!g.length) return '';
      var lbT = st <= 3 && g.some(function (t) { return t.kind === 'stat' || t.kind === 'passive'; });
      return '<section class="tr-grp"><h3>' + st + '스텝 <small>' + g.length + '</small></h3>' + (lbT ? '<p class="tr-foot">패시브·스탯 특성은 한계 돌파 뽑기 대상</p>' : '') + '<ul class="tr-list">' + g.map(traitRowHtml).join('') + '</ul></section>';
    }).join('');
    [['dokkaebi', '도깨비 리그 특성', '도깨비 리그 전용이에요. 상점·한계 돌파 뽑기에는 나오지 않아요.'], ['cosmic', '코스믹 리그 특성', '코스믹 리그 전용이에요. 상점·한계 돌파 뽑기에는 나오지 않아요.'], ['deepsea', '심해 리그 특성', '모래사장·쓰나미·타이달 디그EX는 심해 리그 매점 선수 특성이고, 샤크와 3스텝 바다 특성은 심해 리그 전용이에요. 상점·한계 돌파 뽑기에는 나오지 않아요.']].forEach(function (th) {
      var g = list.filter(function (t) { return t.theme === th[0]; }).sort(function (a, b) { return a.step - b.step; });
      if (g.length) groups += '<section class="tr-grp tr-theme ' + th[0] + '"><h3>' + th[1] + ' <small>' + g.length + '</small></h3><p class="tr-foot">' + th[2] + '</p><ul class="tr-list">' + g.map(traitRowHtml).join('') + '</ul></section>';
    });
    body.innerHTML = groups || '<div class="empty"><span>' + (q ? '검색한 특성이 없어요.' : '표시할 특성이 없어요.') + '</span></div>';
  }
  // S급 캐릭터는 포지션에 맞는 3~4스텝 특성만 가질 수 있어요.
  function legendTraitOpts(pos, cur) {
    var list = (state.traits || []).filter(function (t) { return t.step === 4 && (t.pos || []).indexOf(pos) >= 0; });
    return '<option value="">특성을 고르세요</option>' + list.map(function (t) {
      return '<option value="' + esc(t.key) + '"' + (t.key === cur ? ' selected' : '') + '>' + STEP_CH[t.step] + ' ' + esc(t.label) + ' · ' + esc(KIND_LABEL[t.kind] || t.kind) + '</option>';
    }).join('');
  }
  function syncLegendForm(f) {
    var pos = f.querySelector('[name="position"]').value, ts = f.querySelector('[name="traitKey"]');
    var cur = ts.value; ts.innerHTML = legendTraitOpts(pos, cur);
    f.querySelector('[name="agility"]').disabled = pos !== 'L';
    f.querySelector('[name="toss"]').disabled = pos !== 'S'; // (12/14)
    f.querySelector('[name="defense"]').disabled = pos === 'S'; f.querySelector('[name="attack"]').disabled = pos !== 'WS'; f.querySelector('[name="penetration"]').disabled = pos !== 'WS';
    f.querySelector('[name="wsStyle"]').disabled = pos !== 'WS';
  }
  function legendBody(f) {
    var val = function (n) { return f.querySelector('[name="' + n + '"]').value; };
    var num = function (n) { var x = val(n); return x === '' ? null : Number(x); };
    var pos = val('position');
    var ps = { defense: num('defense'), speed: num('speed'), attack: num('attack'), penetration: num('penetration') };
    if (pos === 'L') ps.agility = num('agility');
    if (pos === 'S') ps.toss = num('toss'); // (12/14) 세터 방어·공격, 리베로 공격·관통은 서버가 고정값으로 채워요
    return { name: val('name'), story: val('story'), position: pos, potentialStats: ps, traitKey: val('traitKey'), wsStyle: pos === 'WS' ? (val('wsStyle') || null) : null, price: val('price') === '' ? null : Number(val('price')) };
  }
  function legendForm(kind, l) {
    var ps = (l && l.potentialStats) || {}, pos = l ? l.position : 'S';
    var nf = function (name, label, v, min, max, dis) { return '<label class="field"><span>' + label + ' (' + min + '~' + max + ')</span><input type="number" name="' + name + '" min="' + min + '" max="' + max + '" step="1" value="' + (v != null ? v : '') + '"' + (dis ? ' disabled' : '') + '></label>'; };
    return '<form class="mk-form' + (l ? ' mk-edit' : '') + '" data-form="' + kind + '" data-legend="1"' + (l ? ' data-id="' + esc(l.id) + '"' : '') + '>' +
      '<div class="two"><label class="field"><span>캐릭터 이름</span><input type="text" name="name" maxlength="20" autocomplete="off" value="' + esc(l ? l.name : '') + '"></label>' +
      '<label class="field"><span>포지션</span><select name="position">' + [['S', 'S 세터'], ['L', 'L 리베로'], ['WS', 'WS 윙스파이커']].map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === pos ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>가격 (비우면 자동)</span><input type="number" name="price" min="0" step="1" placeholder="자동" value="' + (l && l.price != null ? l.price : '') + '"></label></div>' +
      '<label class="field"><span>스토리 (2~3줄)</span><textarea name="story" maxlength="200">' + esc(l ? l.story || '' : '') + '</textarea></label>' +
      '<div class="two">' + nf('defense', '잠재 방어 (세터 없음)', ps.defense != null ? ps.defense : 150, 0, 200, pos === 'S') + nf('speed', '잠재 스피드', ps.speed != null ? ps.speed : 150, 0, 200) + nf('attack', '잠재 공격 (윙스파이커)', ps.attack != null ? ps.attack : 150, 0, 200, pos !== 'WS') + nf('toss', '잠재 토스 (세터)', statFill('S', ps).toss, 0, 200, pos !== 'S') + '</div>' +
      '<div class="two">' + nf('penetration', '관통력 (윙스파이커)', ps.penetration != null ? ps.penetration : 2, 0, 4, pos !== 'WS') + nf('agility', '잠재 민첩 (리베로)', ps.agility != null ? ps.agility : 150, 0, 200, pos !== 'L') +
      '<label class="field"><span>성격 (윙스파이커)</span>' + styleSelect('wsStyle', l && l.wsStyle ? l.wsStyle : '').replace('<select', '<select' + (pos !== 'WS' ? ' disabled' : '')) + '</label></div>' +
      '<label class="field"><span>특성 (4스텝, 포지션에 맞는 것만)</span><select name="traitKey">' + legendTraitOpts(pos, l ? l.traitKey : '') + '</select></label>' +
      '<div class="arow"><button type="submit" class="btn primary small">' + (l ? '수정 저장' : 'S급 풀에 등록') + '</button>' + (l ? '<button type="button" class="btn small" data-act="lg-edit" data-id="' + esc(l.id) + '">취소</button>' : '') + '</div></form>';
  }
  function legendGrantForm(l) {
    var ps = (state.overview && state.overview.players) || [];
    if (!ps.length) return '<p class="muted" style="font-size:.78rem">선수 목록을 불러오는 중…</p>';
    return '<form class="mk-form mk-edit" data-form="lg-grant" data-id="' + esc(l.id) + '">' +
      '<label class="field"><span>받을 선수</span><select name="playerId">' + ps.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</select></label>' +
      '<label class="field"><span>레벨 (1~30)</span><input type="number" name="level" value="30" min="1" max="30" step="1"></label>' +
      '<div class="arow"><button type="submit" class="btn primary small">지급 확정</button></div></form>';
  }
  function adminLegendsHtml() {
    var ls = state.legends;
    var list = !ls ? '<p class="muted">불러오는 중…</p>' : !ls.length ? '<p class="muted">등록된 캐릭터가 없어요.</p>' : '<ul class="alist">' + ls.map(function (l) {
      var ps = l.potentialStats || {}, editing = state.legendEdit === l.id;
      return '<li class="' + (l.active ? '' : 'off') + '"><div class="arow"><strong class="grow">' + gradeBadge(l.grade || 'S') + ' ' + esc(l.name) + ' ' + posChip(l.position) + (l.active ? '' : ' <span class="chip">비활성</span>') + '</strong>' +
        '<span class="money" style="font-size:.95rem">' + (l.price != null ? l.price : '자동') + '</span></div>' +
        '<div class="muted" style="font-size:.78rem">잠재 ' + statKeysOf(l.position).map(function (k) { var v2 = statFill(l.position, ps)[k]; return STAT_NM[k] + ' ' + v2 + (k === 'penetration' ? '단계' : ''); }).join(' · ') + (l.wsStyle ? ' · 성격 ' + esc(l.wsStyle) : '') + '</div>' +
        (l.trait ? traitHtml(l.trait) : '<p class="muted" style="font-size:.78rem;margin:0">특성: ' + esc(l.traitKey || '-') + '</p>') +
        (l.warning ? '<p class="lg-warn">' + esc(l.warning) + '</p>' : '') +
        '<div class="arow"><button type="button" class="btn small' + (editing ? ' primary' : '') + '" data-act="lg-edit" data-id="' + esc(l.id) + '">' + (editing ? '수정 닫기' : '수정') + '</button>' +
        '<button type="button" class="btn small" data-act="lg-toggle" data-id="' + esc(l.id) + '" data-to="' + (l.active ? '0' : '1') + '">' + (l.active ? '비활성화' : '활성화') + '</button>' +
        '<button type="button" class="btn small' + (state.legendGrant === l.id ? ' primary' : '') + '" data-act="lg-grant" data-id="' + esc(l.id) + '">' + (state.legendGrant === l.id ? '지급 닫기' : '지급') + '</button>' +
        mkCbtn('lg-del', l.id, '삭제') + '</div>' + (state.legendGrant === l.id ? legendGrantForm(l) : '') + (editing ? legendForm('lg-edit', l) : '') + '</li>';
    }).join('') + '</ul>';
    var legacy = state.adminMarket;
    var legacyHtml = '<details class="fold"><summary>예전 시장 매물 ' + (legacy ? legacy.length + '개 ' : '') + '(읽기 전용)</summary>' +
      (!legacy ? '<p class="muted">불러오는 중…</p>' : !legacy.length ? '<p class="muted">남은 매물이 없어요.</p>' : '<ul class="alist">' + legacy.map(function (l) {
        var ps = l.potentialStats || {};
        return '<li><div class="arow"><strong class="grow">' + esc(l.name) + ' ' + posChip(l.position) + ' <span class="chip">Lv ' + l.level + '</span> <span class="chip">' + esc(l.statusLabel || l.status) + '</span></strong><span class="money" style="font-size:.95rem">' + l.price + '</span></div>' +
          '<div class="muted" style="font-size:.78rem">잠재 방어 ' + ps.defense + ' · 스피드 ' + ps.speed + ' · 공격 ' + ps.attack + ' · 관통 ' + ps.penetration + '단계' + (l.soldToName ? ' · 구매자 ' + esc(l.soldToName) : '') + '</div></li>';
      }).join('') + '</ul>') + '</details>';
    return '<section class="card"><h2>S급 캐릭터 풀</h2><p class="muted" style="font-size:.8rem">상점에서 S급 슬롯이 나올 때 이 목록에서 뽑혀요. 활성 상태인 캐릭터만 나와요.</p>' + list + '</section>' +
      '<section class="card"><h2>S급 캐릭터 추가</h2>' + legendForm('lg-add', null) + '</section>' +
      '<section class="card">' + legacyHtml + '</section>';
  }
  // 두 번 눌러 확정하는 버튼(삭제용)
  function mkCbtn(act, id, label) {
    var on = isConfirmed(act, id);
    return '<button type="button" class="btn small' + (on ? ' danger' : '') + '" data-act="' + act + '" data-id="' + esc(id) + '">' + (on ? '한 번 더 눌러 확정' : label) + '</button>';
  }
  // 윙스파이커 성격 고르기(v11)
  var WS_STYLES = [['', '자동 (선수마다 정해짐)'], ['power', '파워 히터 · 오픈 90 / 속공 10'], ['allround', '올라운더 · 오픈 60 / 속공 40'], ['tempo', '템포 스트라이커 · 오픈 30 / 속공 70']];
  function styleSelect(name, cur) {
    return '<select' + (name ? ' name="' + name + '"' : '') + '>' +
      WS_STYLES.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === cur ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>';
  }
  function loadAdminMarket() {
    return api('/api/admin/market', { admin: true }).then(function (r) { state.adminMarket = r.listings; if (parseHash().name === 'admin' && state.overview) renderAdmin(); }).catch(function () { state.adminMarket = []; });
  }
  function loadLegends() {
    return api('/api/admin/legends', { admin: true }).then(function (r) { state.legends = r.legends; if (parseHash().name === 'admin' && state.overview) renderAdmin(); }).catch(handleErr);
  }
  function pinPanel() {
    if (!state.issuedPins || !state.issuedPins.length) return '';
    var rows = state.issuedPins.map(function (x) {
      return '<li><span class="grow">' + esc(x.name) + '</span><code>' + esc(x.tempPin) + '</code></li>';
    }).join('');
    return '<section class="card"><div class="arow"><h2 class="grow">방금 발급한 임시 PIN</h2><button type="button" class="btn small" data-act="dismiss-pins">닫기</button></div>' +
      '<p class="muted">한 번만 보여 드려요. 선수에게 바로 전달하세요. (처음 로그인하면 본인이 PIN을 새로 바꿔야 해요)</p>' +
      '<ul class="alist">' + rows + '</ul></section>';
  }
  function renderAdmin() {
    if (!state.adminToken) {
      view.innerHTML = '<section class="card"><h2>관리자 로그인</h2><form data-form="admin-login" style="display:grid;gap:10px">' +
        '<label class="field"><span>관리자 비밀번호</span><input type="password" id="admin-pw" autocomplete="current-password"></label>' +
        '<button type="submit" class="btn primary">로그인</button></form></section>';
      return;
    }
    var panel = pinPanel();
    if (!state.overview) {
      view.innerHTML = panel + '<p class="empty">불러오는 중…</p>';
      loadOverview();
      return;
    }
    var o = state.overview;
    function cbtn(act, id, label, extra) {
      var on = state.confirm && state.confirm.act === act && state.confirm.id === id;
      return '<button type="button" class="btn small' + (on ? ' danger' : '') + '" data-act="' + act + '" data-id="' + esc(id) + '"' + (extra || '') + '>' + (on ? '한 번 더 눌러 확정' : label) + '</button>';
    }
    function rosterEditor(p) {
      var F = [['defense', '방어'], ['speed', '스피드'], ['attack', '공격'], ['penetration', '관통']];
      var rows = '<span></span>' + F.map(function (f) { return '<span class="h">' + f[1] + '</span>'; }).join('');
      ['S', 'L', 'WS'].forEach(function (pos) {
        rows += '<b>' + pos + '</b>' + F.map(function (f) {
          var max = f[0] === 'penetration' ? 4 : 200, min = 0;
          return '<input type="number" inputmode="numeric" name="' + pos + '.' + f[0] + '" min="' + min + '" max="' + max + '" value="' + esc((p.roster[pos] || {})[f[0]]) + '" aria-label="' + pos + ' ' + f[1] + '">';
        }).join('');
      });
      var lAg = (p.roster.L || {}).agility;
      return '<details class="fold"><summary>능력치 편집 (방어·스피드·공격·민첩 0~200, 관통 0~4단계)</summary><form class="roster-form" data-form="roster" data-id="' + esc(p.id) + '"><div class="roster-grid">' + rows + '</div>' +
        '<label class="field" style="max-width:14rem"><span>L 민첩 (리베로 전용, 0~200)</span><input type="number" inputmode="numeric" name="L.agility" min="0" max="200" value="' + esc(lAg != null ? lAg : 100) + '"></label>' +
        '<div><button type="submit" class="btn small primary">능력치 저장</button></div></form></details>';
    }
    // 재화 지급·차감, 거래 내역, 보유 선수(구매·소유 현황)
    function econEditor(p) {
      var det = state.adminDetail[p.id] || {};
      var TXK = { match_win_reward: '승리 보상', match_loss_reward: '패배 보상', match_win_reward_reversal: '승리 보상 취소', match_loss_reward_reversal: '패배 보상 취소',
        athlete_purchase: '선수 구매', athlete_training: '선수 훈련', admin_grant: '관리자 지급', admin_deduct: '관리자 차감', stage_reward: '스테이지 보상', stage_athlete: '스테이지 보상 선수' };
      var txs = det.txs ? (det.txs.length ? '<ul class="tx-list">' + det.txs.map(function (t) {
        return '<li><span class="grow">' + esc(TXK[t.kind] || t.kind) + (t.note ? ' <span class="muted">· ' + esc(t.note) + '</span>' : '') + '</span><span class="dl ' + (t.amount >= 0 ? 'pos' : 'neg') + '">' + signed(t.amount) + (t.unit === 'effort' ? ' 노력' : '') + '</span><span class="muted">' + t.balanceBefore + '→' + t.balanceAfter + '</span><time>' + fmtTime(t.at) + '</time></li>';
      }).join('') + '</ul>' : '<p class="muted" style="font-size:.8rem">거래 내역이 없어요.</p>') : '';
      var ath = det.athletes ? (det.athletes.length ? '<ul class="tx-list">' + det.athletes.map(function (a) {
        var on = det.lineup && det.lineup[a.position] === a.id;
        return '<li><span class="grow">' + esc(a.name) + ' <span class="chip">' + esc(a.position) + '</span>' + (on ? ' <span class="chip">출전</span>' : '') + '</span><span>Lv ' + a.level + '</span><span class="muted">' + statKeysOf(a.position).map(function (k) { return STAT_NM[k].charAt(0) + statFill(a.position, a.currentStats)[k]; }).join(' ') + '</span></li>'; // (12/14) 포지션 능력치만
      }).join('') + '</ul>' : '<p class="muted" style="font-size:.8rem">보유 선수가 없어요.</p>') : '';
      return '<details class="fold"' + (det.open ? ' open' : '') + ' data-econ-fold="' + esc(p.id) + '"><summary>재화 · 거래 내역 · 보유 선수 (재화 ' + p.currency + ')</summary>' +
        '<form class="mk-price-form" data-form="currency" data-id="' + esc(p.id) + '" style="margin-top:8px;flex-wrap:wrap"><select name="unit" aria-label="종류"><option value="currency">재화</option><option value="effort">노력</option></select><input type="number" step="1" placeholder="+지급 / -차감" aria-label="변동량"><input type="text" maxlength="200" placeholder="메모(선택)" aria-label="메모" style="max-width:12rem;height:34px"><button type="submit" class="btn small">적용</button></form>' +
        '<div class="arow" style="margin-top:6px"><button type="button" class="btn small" data-act="adm-tx" data-id="' + esc(p.id) + '">거래 내역 보기</button><button type="button" class="btn small" data-act="adm-ath" data-id="' + esc(p.id) + '">보유 선수 보기</button></div>' +
        txs + ath + '</details>';
    }
    var players = o.players.length ? '<ul class="alist">' + o.players.map(function (p) {
      var pinStatus = !p.hasPin ? ' · PIN 없음' : (p.mustChangePin ? ' · PIN 변경 전' : '');
      return '<li class="' + (p.active ? '' : 'off') + '"><form class="arow" data-form="rename" data-id="' + esc(p.id) + '"><input class="grow" type="text" maxlength="12" value="' + esc(p.name) + '" aria-label="이름">' +
        '<button type="submit" class="btn small">이름 저장</button></form>' +
        '<div class="arow"><span class="muted" style="font-size:.82rem">' + p.rating + '점 · ' + p.games + '경기 · 재화 ' + p.currency + (p.effort != null ? ' · 노력 ' + p.effort : '') + ' · 선수 ' + (p.athleteCount || 0) + '명' + (p.active ? '' : ' · 비활성') + (p.autoAccept ? ' · 자동 수락' : '') + pinStatus + '</span>' +
        '<button type="button" class="btn small" data-act="auto-accept" data-id="' + esc(p.id) + '" data-on="' + (p.autoAccept ? '0' : '1') + '">' + (p.autoAccept ? '자동 수락 끄기' : '자동 수락 켜기') + '</button>' +
        cbtn('toggle', p.id, p.active ? '비활성화' : '다시 활성화', ' data-active="' + (p.active ? '0' : '1') + '"') +
        cbtn('reset-pin', p.id, p.hasPin ? '임시 PIN 재발급' : 'PIN 발급') + '</div>' + econEditor(p) + rosterEditor(p) + '</li>';
    }).join('') + '</ul>' : '<p class="muted">등록된 선수가 없어요.</p>';
    var open = o.open.length ? '<ul class="alist">' + o.open.map(function (m) {
      return '<li><div class="arow"><span class="grow">' + esc(m.aName) + ' → ' + esc(m.bName) + ' <span class="chip">' + (m.status === 'waiting' ? '입장 대기' : '경기 중') + '</span></span>' + cbtn('acancel', m.id, '취소') + '</div></li>';
    }).join('') + '</ul>' : '<p class="muted">진행 중인 경기가 없어요.</p>';
    var done = o.done.length ? '<ul class="alist">' + o.done.map(function (m) {
      return '<li><div class="arow"><span class="grow"><strong>' + esc(m.winnerName) + '</strong> 승 · ' + esc(m.loserName) + ' 패 <span class="dl pos">+' + m.delta + '</span></span><time class="muted" style="font-size:.75rem">' + fmtTime(m.at) + '</time></div>' +
        '<div class="arow">' + cbtn('aflip', m.id, '승자 바꾸기', ' data-w="' + esc(m.loserId) + '"') + cbtn('avoid', m.id, '무효 처리') + '</div></li>';
    }).join('') + '</ul>' : '<p class="muted">끝난 경기가 없어요.</p>';
    view.innerHTML = panel +
      '<section class="card"><div class="arow"><h2 class="grow">선수 등록</h2><button type="button" class="btn small" data-act="admin-logout">로그아웃</button></div>' +
      '<form class="row-form" data-form="add-player"><input type="text" id="new-name" maxlength="12" placeholder="이름 (12자까지)" aria-label="새 선수 이름" autocomplete="off"><button type="submit" class="btn primary">등록</button></form></section>' +
      '<section class="card"><div class="arow"><h2 class="grow">선수 관리 (' + o.players.length + '명)</h2>' + cbtn('issue-pins-all', 'all', '선수 전원 임시 PIN 일괄 발급') + '</div>' + players + '</section>' +
      adminLegendsHtml() +
      '<section class="card"><h2>진행 중인 경기</h2>' + open + '</section>' +
      '<section class="card"><h2>최근 끝난 경기 (정정)</h2>' + done + '</section>' +
      '<section class="card"><h2>위험 구역</h2>' +
      '<p class="muted"><strong>남기는 것</strong>: 선수 계정(이름·PIN·자동 수락), 로그인 세션, 관리자 비밀번호, S급 캐릭터 풀, 예전 시장 매물 목록(팔린 매물은 다시 판매 중)<br>' +
      '<strong>지우는 것</strong>: 모든 경기 기록과 영상, 재화 거래 내역, 상점·시장에서 산 선수, 관리자가 지급한 선수, 방출한 선수<br>' +
      '<strong>되돌리는 것</strong>: 재화는 처음 지급액, 선수단은 기본 선수 3명(C급, 시작 레벨), 전술·상점 상태는 처음 상태</p>' +
      '<p class="muted">되돌릴 수 없어요. 아래 버튼은 먼저 전체 백업 파일을 내려받은 다음 초기화를 진행해요.</p>' +
      '<div class="arow"><span class="grow"><strong>리그 초기화 (계정만 남기기)</strong></span>' +
      '<button type="button" class="btn small danger" data-act="reset-league">백업 받고 초기화</button></div></section>';
  }
  function downloadAdminBackup() {
    return fetch('/api/admin/export', { headers: { 'x-admin-token': state.adminToken || '' } }).then(function (res) {
      if (!res.ok) return res.json().catch(function () { return {}; }).then(function (j) { var err = new Error(j.error || '백업을 받지 못했어요.'); err.code = j.code; throw err; });
      var cd = res.headers.get('Content-Disposition') || '';
      var m = /filename="([^"]+)"/.exec(cd);
      var fname = m ? m[1] : 'court-league-backup.json';
      return res.blob().then(function (blob) {
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url; a.download = fname;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
      });
    });
  }
  function resetLeagueFlow() {
    downloadAdminBackup().then(function () {
      toast('백업 파일을 내려받았어요.');
      var typed = window.prompt('정말 리그를 초기화할까요? 되돌릴 수 없어요.\n계속하려면 초기화 라고 입력하세요.');
      if (typed == null) { toast('초기화를 취소했어요. (백업 파일만 받았어요)'); return null; }
      if (typed.trim() !== '초기화') { toast('문구가 달라서 취소했어요.'); return null; }
      return api('/api/admin/reset-league', { method: 'POST', admin: true, body: { confirm: '초기화' } }).then(function (r) {
        var s = r.summary || {};
        toast('초기화했어요. 경기 ' + s.removedMatches + '개, 거래 ' + s.removedTx + '개, 선수 ' + (s.removedAthletes || []).length + '명을 지웠어요. (계정 ' + (s.players || []).length + '개 유지)');
        state.overview = null; state.adminDetail = {}; state.adminMarket = null;
        return Promise.all([loadState(), state.me ? loadMe() : null]).then(function () { render(); });
      });
    }).catch(handleErr);
  }
  function loadOverview() {
    loadTraits().then(function () { return loadLegends(); });
    loadAdminMarket();
    return api('/api/admin/overview', { admin: true }).then(function (o) { state.overview = o; if (parseHash().name === 'admin') renderAdmin(); }).catch(handleErr);
  }

  /* ---------- 경기 중계 ---------- */
  var watchSeq = 0;
  function stopWatch() { watchSeq += 1; if (state.watch) { state.watch.dead = true; state.watch = null; } }

  function renderWatch(id) {
    if (!id) { view.innerHTML = '<div class="empty"><span>볼 경기를 고르세요.</span><a class="btn" href="#ranking">순위로 가기</a></div>'; return; }
    view.innerHTML = '<p class="empty">경기를 불러오는 중…</p>';
    var token = watchSeq;
    api('/api/matches/' + encodeURIComponent(id) + '/replay').then(function (r) {
      if (token !== watchSeq || parseHash().name !== 'watch') return;
      startWatch(r);
    }).catch(function (e) {
      if (token !== watchSeq) return;
      view.innerHTML = '<div class="empty"><span>' + esc(e.status === 404 ? '아직 시작되지 않은 경기예요.' : e.message) + '</span><a class="btn" href="#match">돌아가기</a></div>';
    });
  }

  function startWatch(r) {
    var rp = new CourtReplay.Replay(r.events), M = r.match, rules = rp.start.rules;
    var w = {
      rp: rp, M: M, dead: false, offset: r.serverNow - Date.now(),
      mode: M.finished ? 'ended' : 'live', playing: false, speed: 1, t: M.finished ? rp.durationMs : -6000, // (12/13) 다시 보기 없음: 끝난 경기는 마지막 장면에 멈춰요
      sig: '', resultShown: false
    };
    state.watch = w; state.clockOffset = w.offset;
    var names = [M.aName, M.bName];
    // 이 경기의 팀 색 조합(경기 id로 정해져 누구에게나 같아요). 서버 기록의 BLUE/RED 이름도 이 색 이름으로 바꿔 보여 줘요.
    var TH = CourtReplay.teamTheme(M.id), LB = [TH[0].label, TH[1].label];
    var relabel = function (s) { return CourtReplay.relabel(s, TH); };
    // 출전 선수 이름(서버가 준 스냅샷)과, 이름에 마우스를 올리면(또는 탭·포커스) 보이는 능력치 툴팁.
    // 능력치는 이 경기에 실제로 쓰인 값(경기 시작 이벤트)이라 나중에 선수가 성장해도 그대로예요.
    var athInfo = r.athletes || [];
    var POS_FULL = { S: '세터', L: '리베로', WS: '윙스파이커' };
    function athTip(p, info) {
      var s = p.stats || {};
      // [이름, 값, 최대값(막대 길이 기준), 색 클래스]. 체력 최대치는 방어 200일 때 120.
      var KC = { defense: 'def', speed: 'spd', attack: 'atk', agility: 'agi', toss: 'atk' };
      var rows = [['체력', Math.round(p.hpMax), 120, 'hp']].concat(statKeysOf(p.pos).filter(function (k) { return k !== 'penetration'; }).map(function (k) { return [STAT_NM[k], statFill(p.pos, s)[k], 200, KC[k]]; })); // (12/14) 포지션 능력치만
      var bars = rows.map(function (x) {
        var pct = x[1] == null ? 0 : Math.max(0, Math.min(100, Math.round(x[1] / x[2] * 100)));
        return '<span class="st-l">' + x[0] + '</span><span class="st-bar"><i class="' + x[3] + '" style="width:' + pct + '%"></i></span><span class="st-v">' + (x[1] == null ? '-' : esc(x[1])) + '</span>';
      }).join('');
      // 관통력은 0~4단계라 칸 4개로 보여 줘요.
      var pen = s.penetration || 0, pips = '';
      for (var k = 1; k <= 4; k++) pips += '<i class="' + (k <= pen ? 'on' : '') + '"></i>';
      if (p.pos === 'WS') bars += '<span class="st-l">관통</span><span class="st-pips">' + pips + '</span><span class="st-v">' + pen + '단계</span>';
      var si = p.trait && rp.skillInfo ? rp.skillInfo(p.id) : null, skLine = si ? '<span class="muted">⏱ 쿨타임 ' + Math.round(si.cd / 1000) + '초' + (si.first > 0 ? ' · 첫 사용 ' + Math.round(si.first / 1000) + '초 뒤' : '') + (si.dur > 0 ? ' · 지속 ' + Math.round(si.dur / 1000) + '초' : '') + '</span>' : '';
      return '<span class="ath-tip" role="tooltip"><b>' + (info && info.grade ? gradeBadge(info.grade) + ' ' : '') + esc(info && info.name ? info.name : POS_FULL[p.pos] || p.pos) + enhLv(info && info.enhance) + '</b>' + skLine +
        '<span class="muted">' + esc(POS_FULL[p.pos] || p.pos) + (info && info.level ? ' · Lv ' + info.level : '') + (p.trait ? ' · ' + stepMark(p.trait.step, true, p.trait.key) + esc(p.trait.label) : '') + (p.style ? ' · ' + esc(p.style.label) : '') + '</span>' +
        '<span class="ath-stats">' + bars + '</span></span>';
    }
    // 액티브(및 쿨타임 있는 패시브) 스킬 칩: 단계 배지(고리가 쿨타임 진행) + 이름 + 남은 시간/READY. 칸은 항상 만들고 값은 재생 시각으로 채워요.
    function skChipHtml(p) {
      var x = p.extraTrait, ex = '';
      if (x) ex = '<div class="sk-chip pass extra s' + x.step + '" title="' + esc(x.label) + ' · 추가 특성"><i class="sk-ic"><b>' + stepMark(x.step, false, x.key) + '</b></i><span class="sk-n">+ ' + esc(x.label) + '</span></div>';
      return skChipMain(p) + ex;
    }
    function skChipMain(p) {
      if (!p.trait) return '';
      var inf = rp.skillInfo(p.id);
      if (!inf) { // 패시브·스탯 특성: 쿨타임 없이 단계 배지 + 이름만 정적으로 표시(id 없음 → paintSkills 대상 아님)
        var T = p.trait, tk = T.kind === 'stat' ? '스탯' : '패시브';
        return '<div class="sk-chip pass s' + T.step + (T.key === 'cosmos' ? ' cs' : '') + '" title="' + esc(T.label) + ' · ' + tk + '"><i class="sk-ic"><b>' + stepMark(T.step, false, T.key) + '</b></i><span class="sk-n">' + esc(T.label) + '</span></div>';
      }
      var cdTxt = Math.round(inf.cd / 1000) + '초';
      return '<div class="sk-chip s' + inf.step + (inf.key === 'shark' ? ' ds' : '') + ' cd" id="sk-' + p.id + '" title="' + esc(inf.label) + ' · ' + (inf.kind === 'active' ? '액티브' : '패시브') + ' · 쿨타임 ' + cdTxt + '">' +
        '<i class="sk-ic"><b>' + stepMark(inf.step, false, inf.key) + '</b></i><span class="sk-n">' + esc(inf.label) + '</span><span class="sk-t"></span></div>';
    }
    function hudTeam(ti) {
      var rows = rp.teams[ti].players.map(function (p) {
        var info = athInfo[ti] && athInfo[ti][p.pos];
        var nm = info && info.name ? info.name : POS_FULL[p.pos] || p.pos;
        return '<div class="pc"><div class="pc-h"><b>' + esc(p.pos) + '</b>' +
          '<span class="ath-name" tabindex="0">' + esc(nm) + enhLv(info && info.enhance) + athTip(p, info) + '</span><em id="hpn-' + p.id + '"></em></div>' +
          '<div class="hp-bar" role="img" aria-label="' + esc(nm) + ' 체력"><i id="hp-' + p.id + '"></i></div>' + skChipHtml(p) + '</div>';
      }).join('');
      // 팀 종합 능력치: 경기 시작 때 능력치로 계산(출전 3명의 종합 평균)
      var tps = rp.teams[ti].players, tov = Math.round(tps.reduce(function (x, p) { return x + ovrOf({ currentStats: p.stats, position: p.pos }); }, 0) / (tps.length || 1));
      return '<div class="hud-team t' + ti + '"><h3>' + esc(LB[ti]) + ' · ' + esc(names[ti]) + ' <span class="muted" style="font-weight:600;font-size:.85em">· 팀 종합 ' + tov + '</span></h3><div class="pcs">' + rows + '</div></div>';
    }
    var stw = (rules && rules.setsToWin) || 1;
    function pips(ti) { var h = ''; for (var i = 0; i < stw; i++) h += '<i id="pip' + ti + '-' + i + '"></i>'; return '<span class="pips">' + h + '</span>'; }
    view.innerHTML =
      '<section class="arena" style="--t0:' + TH[0].glow + ';--t1:' + TH[1].glow + '">' +
      '<div class="ar-top"><span id="w-mode"></span><span id="w-sub"></span><span>COURT LEAGUE</span></div>' +
      '<div class="stage"><canvas id="w-canvas" role="img" aria-label="배구 경기 중계 화면"></canvas>' +
      '<div class="sb">' +
      '<div class="sb-tm s0"><span class="sb-id"><span class="lab">' + esc(LB[0]) + '<i class="srv" id="srv0"></i></span><span class="nm">' + esc(names[0]) + '</span></span><span class="sc" id="sc0">0</span></div>' +
      '<div class="sb-mid"><small id="w-setno">SET 1</small><span class="pipr">' + pips(0) + pips(1) + '</span></div>' +
      '<div class="sb-tm s1"><span class="sc" id="sc1">0</span><span class="sb-id"><span class="lab"><i class="srv" id="srv1"></i>' + esc(LB[1]) + '</span><span class="nm">' + esc(names[1]) + '</span></span></div>' +
      '<div class="sb-st s0" id="sbst0"></div><div class="sb-st mid"></div><div class="sb-st s1" id="sbst1"></div>' + // 기세·역전·전술: 스코어보드 바로 아래 얇은 한 줄(팀별)
      '</div>' +
      '<span class="plus" id="w-plus"></span><span class="tagl" id="w-rally"></span><span class="tagr" id="w-gp"></span>' +
      '<div class="overlay" id="w-ov" hidden></div></div>' +
      '<div class="hud">' + hudTeam(0) + hudTeam(1) + '</div>' +
      '<ul class="feed" id="w-feed"></ul>' +
      '<div class="ctl" id="w-ctl"></div></section>' +
      '<div id="w-result" class="w-result"></div>';
    var canvas = $('#w-canvas'), rend = new CourtReplay.Renderer(canvas, rp, TH);
    // 보기 방식: 저장된 선택(없으면 자동 — 휴대폰 세로에서는 공을 따라가는 확대 보기)
    if (rend.setView) rend.setView(lsGet('court-view') || 'auto');
    w.rend = rend;

    // 확대/전체 코트 전환, 전체 화면 버튼
    function viewBtns() {
      var snd = window.CourtSfx ? '<button type="button" class="cb' + (CourtSfx.isOn() ? ' on' : '') + '" data-act="w-sfx" aria-label="' + (CourtSfx.isOn() ? '효과음 끄기' : '효과음 켜기') + '">' + (CourtSfx.isOn() ? '🔊' : '🔇') + '</button>' : '';
      if (!rend.setView) return snd;
      return snd + '<button type="button" class="cb" data-act="w-view" aria-label="' + (rend.follow ? '코트 전체 보기' : '크게 보기(공 따라가기)') + '">' + (rend.follow ? '전체 코트' : '크게 보기') + '</button>' +
        (fsSupported() ? '<button type="button" class="cb" data-act="w-fs" aria-label="전체 화면">' + (fsElement() ? '창으로' : '전체 화면') + '</button>' : '');
    }
    function ctlHtml() {
      $('#w-mode').innerHTML = w.mode === 'live' ? '<span class="live-dot"></span>LIVE' : 'FINAL';
      if (w.mode === 'live') {
        return '<span class="grow muted">실시간 중계</span>' + viewBtns() +
          (state.adminToken ? '<button type="button" class="cb" data-act="w-skip">결과로 →</button>' : ''); // 결과로 건너뛰기는 관리자만
      }
      return '<span class="grow muted">경기 종료</span>' + viewBtns(); // (12/13) 다시 보기(되감기·배속) 기능은 없앴어요
    }
    w.refreshCtl = function () { var el = $('#w-ctl'); if (el) el.innerHTML = ctlHtml(); };
    w.clearResult = function () { w.resultShown = false; var b = $('#w-result'); if (b) b.innerHTML = ''; };
    w.refreshCtl();

    var last = performance.now();
    function frame(now) {
      if (w.dead) return;
      requestAnimationFrame(frame); // (12/14) 그리다가 오류가 나도 다음 프레임은 꼭 이어서 화면이 멈추지 않게 먼저 예약해요
      var dt = Math.min(200, now - last); last = now;
      try { frameBody(now, dt); } catch (err) { if (!w.errLogged) { w.errLogged = true; console.error('watch frame', err); } }
    }
    function frameBody(now, dt) {
      if (w.mode === 'live' && rp.playAt) {
        // (12/14 Song) 실시간: 서버가 슬로우·컷신·히트스탑 시간을 미리 넣은 연출 시간표(rp.playAt)를 1배속으로 따라가요.
        //   서버의 경기 끝 시각도 같은 시간표로 정해져서, 배속·건너뛰기 없이 항상 서버와 같은 박자예요.
        //   컷신·히트스탑은 시간표 안의 멈춤이라 끝나면 바로 다음 장면으로 이어져요.
        var wall = Date.now() + w.offset - M.startAt, pa = rp.playAt(wall);
        w.t = pa.e; w.natural = true;
        if (window.CourtSfx && w.sfxT != null && w.t > w.sfxT && w.t - w.sfxT < 1500) CourtSfx.tick(rp, w.sfxT, w.t); // 크게 건너뛴 구간(탭을 내려 둔 뒤)은 소리를 한꺼번에 내지 않아요
        w.sfxT = w.t;
        var st0 = rp.stateAt(w.t);
        rend.draw(st0, pa.cs);
        paintHud(st0);
        if (w.t >= rp.durationMs && !w.resultShown) showResult();
        return;
      }
      rp.hsNow = null;
      // (v17) 4스텝 컷신: 재생 시계 자체를 rp.csLen(ms) 동안 멈춰요. 예전엔 그리는 시각만 붙잡았다가 빨리 따라잡아서
      // 컷신 직후 경기가 건너뛰듯 보였어요. 탐색(seek)으로 넘어간 컷신은 멈추지 않아요(이 프레임에서 시계가 흘러 지나친 것만).
      var t0 = w.t;
      if (w.csHold && now - w.csHold.start >= (w.csHold.c.len || rp.csLen || 900)) w.csHold = null; // (v25) 도깨비 수호신 컷신은 더 길어요(c.len)
      if (w.csHold) {
        if (w.mode === 'live') w.liveT = w.t; // 멈춘 만큼 실시간보다 늦어져요(마지막 득점 슬로우와 같음)
      } else if (w.mode === 'live') {
        // 실시간: 서버 시계를 따라가요. 스매시의 히트스탑은 시계를 늦추지 않고 '그리는 시각'만 잠깐 붙잡아요(rp.displayT, 아래 stateAt).
        // 경기를 끝내는 마지막 득점 직전만 슬로우 모션이라, 그 구간에서만 실제 경기보다 조금 늦어져요(경기 결과·점수 반영에는 영향 없음).
        // (12/14) 컷신·슬로우로 밀린 시간은 평범한 랠리 구간에서 조금 빠르게(최대 1.6배) 재생해 천천히 따라잡아요.
        //   예전엔 15초 넘게 밀리면 한 번에 건너뛰어서 경기가 점프하거나 결과로 바로 넘어갔어요. 이제 탭을 오래 내려 둔 경우(60초 넘게)만 바로 맞춰요.
        var realT = Date.now() + w.offset - M.startAt;
        if (w.liveT == null || realT - w.liveT > 60000 || w.liveT > realT) { w.liveT = realT; w.sfxT = null; }
        var lag = realT - w.liveT, sl = rp.slowAt(w.liveT), boost = sl >= 0.999 && lag > 800 ? 1 + Math.min(0.6, lag / 12000) : 1;
        w.liveT = Math.min(realT, w.liveT + dt * sl * boost);
        w.t = w.liveT;
        w.natural = true;
      } else if (w.playing) {
        w.t += dt * w.speed * rp.slowAt(w.t); // 마지막 득점 직전만 슬로우 모션(스매시는 히트스탑)
        if (w.t >= rp.durationMs) { w.t = rp.durationMs; w.playing = false; w.natural = true; w.refreshCtl(); }
      }
      if (!w.csHold && rp.cutsceneCross && t0 != null && w.t > t0 && w.t - t0 < 1000) {
        var csx = rp.cutsceneCross(t0, w.t);
        if (csx) { w.t = csx.t; if (w.mode === 'live') w.liveT = csx.t; w.csHold = { c: csx, start: now }; }
      }
      if (window.CourtSfx && w.sfxT != null && w.t > w.sfxT && w.t - w.sfxT < 1500) CourtSfx.tick(rp, w.sfxT, w.t); // 효과음(지난 프레임 이후 장면). (12/14) 크게 건너뛴 구간은 소리를 한꺼번에 내지 않아요(소리가 몰려 화면이 멈추던 문제)
      w.sfxT = w.t;
      var st = rp.stateAt(rp.displayT(w.t)); // 히트스탑: 임팩트 순간 화면 시각만 잠깐 멈춤(w.t는 그대로 흘러 서버 시각과 어긋나지 않아요)
      rend.draw(st, w.csHold ? { c: w.csHold.c, u: now - w.csHold.start } : null); // 4스텝 컷신은 멈춘 동안 실제 시간으로 진행
      paintHud(st);
      if (w.t >= rp.durationMs && !w.resultShown) showResult();
    }

    // 스킬 칩: 재생 시각(st.t)만으로 상태를 정해요(탐색·배속 안전). 값이 바뀔 때만 DOM을 건드려요.
    var skChips = [];
    rp.teams.forEach(function (tm) { tm.players.forEach(function (p) { var el = $('#sk-' + p.id); if (el) skChips.push({ id: p.id, el: el, tx: el.querySelector('.sk-t'), sig: '', step: el.className.match(/s(\d)/)[1], th: / ds\b/.test(el.className) ? ' ds' : '' }); }); });
    function paintSkills(t) {
      for (var i = 0; i < skChips.length; i++) {
        var ch = skChips[i], h = rp.skillHud(ch.id, t); if (!h) continue;
        var secs = Math.ceil(h.rem / 1000), pct = Math.round(h.frac * 50), fl = Math.round(h.flash * 10), sig = h.state + '|' + secs + '|' + pct + '|' + fl;
        if (sig === ch.sig) continue;
        ch.sig = sig;
        ch.el.className = 'sk-chip s' + ch.step + ch.th + ' ' + h.state + (fl ? ' fl' : '');
        ch.el.style.setProperty('--p', (pct * 7.2) + 'deg');
        ch.el.style.setProperty('--fl', (fl / 10).toFixed(1));
        ch.tx.textContent = h.state === 'ready' ? 'READY' : h.state === 'on' ? '발동 중 ' + secs + 's' : secs + 's';
      }
    }
    // 팀별 상태 한 줄: 전술 · 연속 득점(기세) · 역전의 흐름. 재생 시각(st)만으로 정해져요.
    function stLine(st, k) {
      var parts = [], tac = rp.tactics && rp.tactics[k], m = st.momentum && st.momentum[k], cb = st.comeback && st.comeback[k];
      if (tac && tac.label) parts.push('<span class="tc">' + esc(tac.label) + '</span>');
      if (m && m.on && m.streak >= 2) parts.push('<b>' + m.streak + '연속 득점</b>');
      if (cb) parts.push('<b class="cbk">역전의 흐름' + (cb.dmgMul != null ? ' ×' + cb.dmgMul : '') + '</b>');
      return parts.join(' · ');
    }
    // 체력 막대: 선수별로 값이 바뀐 것만 건드려요(요소는 처음 한 번만 찾아 둬요).
    var hpEls = {};
    function paintHp(st) {
      for (var id in st.players) {
        var p = st.players[id], e = hpEls[id];
        if (!e) { e = hpEls[id] = { bar: $('#hp-' + id), num: $('#hpn-' + id), w: -1, c: null, n: -1 }; }
        if (!e.bar) continue;
        var f = Math.max(0, Math.min(1, p.hp / p.hpMax)), wv = Math.round(f * 100), cl = f > 0.5 ? '' : f > 0.2 ? 'mid' : 'low', n = Math.round(p.hp);
        if (wv !== e.w) { e.w = wv; e.bar.style.transform = 'scaleX(' + (wv / 100) + ')'; }
        if (cl !== e.c) { e.c = cl; e.bar.className = cl; }
        if (n !== e.n && e.num) { e.n = n; e.num.textContent = n; }
      }
    }
    function paintHud(st) {
      paintSkills(st.t);
      paintHp(st);
      var hp = ''; // (v18) 체력은 paintHp가 선수별로 따로 갱신해요(체력이 1 바뀔 때마다 HUD 전체를 다시 쓰던 게 끊김 원인 중 하나)
      var pop = st.pointFx && st.pointFx.age < 650 ? st.pointFx.team : -1;
      var rally = st.phase === 'play' && !st.setFx && st.rally >= 3 ? st.rally : 0;
      var gp = st.gamePoint ? st.gamePoint.team + (st.gamePoint.match ? 'm' : 's') : '';
      var sl0 = stLine(st, 0), sl1 = stLine(st, 1);
      var sig = [st.score.join(':'), st.sets.join(':'), hp, sl0, sl1, st.logs.length && st.logs[0].seq, st.phase, st.phase === 'pre' ? Math.ceil(-st.t / 1000) : 0, pop, rally, gp, st.server, st.setNo].join('|');
      if (sig === w.sig) return;
      w.sig = sig;
      [0, 1].forEach(function (k) {
        var sc = $('#sc' + k); sc.textContent = st.score[k]; sc.classList.toggle('pop', pop === k);
        $('#srv' + k).classList.toggle('on', st.phase === 'play' && st.server === k);
        for (var i = 0; i < stw; i++) { var pp = $('#pip' + k + '-' + i); if (pp) pp.className = i < st.sets[k] ? 'on' : ''; }
      });
      $('#sbst0').innerHTML = sl0; $('#sbst1').innerHTML = sl1;
      var plus = $('#w-plus');
      plus.className = 'plus' + (pop >= 0 ? ' show p' + pop : '');
      plus.textContent = '+1';
      var rl = $('#w-rally');
      rl.className = 'tagl' + (rally ? ' show' : '') + (rally >= 8 ? ' hot' : '');
      rl.innerHTML = rally ? 'RALLY<b>' + rally + '</b>' : '';
      var gpe = $('#w-gp');
      gpe.className = 'tagr' + (gp ? ' show' : '');
      gpe.textContent = st.gamePoint ? (st.gamePoint.match ? 'MATCH POINT' : 'SET POINT') : '';
      if (st.gamePoint) gpe.style.cssText = 'color:' + TH[st.gamePoint.team].glow + ';--g:' + TH[st.gamePoint.team].glow;
      $('#w-setno').textContent = 'SET ' + st.setNo;
      $('#w-sub').textContent = st.phase === 'pre' ? '곧 시작해요' : st.phase === 'end' ? '경기 종료'
        : st.setNo + '세트 · ' + rules.setPoints + '점 선취 · ' + LB[st.server] + ' 서브';
      $('#w-feed').innerHTML = st.logs.slice(0, 3).map(function (l) { return '<li class="' + esc(l.level) + '">' + esc(relabel(l.text)) + '</li>'; }).join('');
      var ov = $('#w-ov');
      if (st.phase === 'pre') { ov.hidden = false; ov.innerHTML = '<div><span class="cd">' + Math.max(1, Math.ceil(-st.t / 1000)) + '</span><small><b style="color:' + TH[0].glow + '">' + esc(LB[0]) + '</b> ' + esc(names[0]) + ' &nbsp;vs&nbsp; <b style="color:' + TH[1].glow + '">' + esc(LB[1]) + '</b> ' + esc(names[1]) + '</small></div>'; }
      else ov.hidden = true;
    }

    // 결과 카드 뒤로 터지는 색종이(연출용, 움직임 줄이기 설정이면 CSS에서 멈춤)
    function confettiHtml(cols) {
      var h = '';
      for (var i = 0; i < 70; i++) {
        var x = (Math.random() * 100).toFixed(1), d = (Math.random() * 0.9).toFixed(2), dur = (1.8 + Math.random() * 1.6).toFixed(2), r = Math.round(Math.random() * 360);
        h += '<i style="left:' + x + '%;background:' + cols[i % cols.length] + ';animation-delay:' + d + 's;animation-duration:' + dur + 's;--r:' + r + 'deg"></i>';
      }
      return '<span class="confetti" aria-hidden="true">' + h + '</span>';
    }
    function showResult() {
      w.resultShown = true;
      var winTeam = rp.winner, winName = names[winTeam], wt = TH[winTeam];
      var box = $('#w-result'); if (!box) return;
      var sc = rp.setScores && rp.setScores.length ? rp.setScores.map(function (s) { return s[0] + ':' + s[1]; }).join('  ') : '';
      var realOver = Date.now() + w.offset >= M.endsAt;
      var mine = state.me && (state.me.id === M.aId || state.me.id === M.bId), myTeam = mine ? (state.me.id === M.aId ? 0 : 1) : -1;
      var lost = mine && myTeam !== winTeam;
      var title = mine ? (lost ? 'DEFEAT' : 'VICTORY') : wt.label + ' WIN';
      var sets = rp.finalSets ? rp.finalSets[0] + ' : ' + rp.finalSets[1] : '';
      box.innerHTML = '<section class="vict' + (lost ? ' lost' : '') + '" style="--wc:' + (wt.card || wt.c) + ';--wg:' + wt.glow + '">' +
        (lost ? '' : confettiHtml([wt.glow, '#FFFFFF', '#FFD866', wt.c])) +
        '<span class="ey">' + esc(wt.label) + ' · ' + esc(winName) + ' 승리</span><h2>' + title + '</h2>' +
        '<span class="sets">' + esc(sets) + (sc ? ' &nbsp;·&nbsp; ' + esc(sc) : '') + '</span>' +
        '<p class="elo" id="w-elo">' + (realOver ? '점수를 반영하는 중…' : '실제 경기는 아직 진행 중이에요. 점수는 경기가 끝나면 반영돼요.') + '</p></section>' +
        '<div class="acts">' +
        // 내가 뛴 경기면 같은 상대에게 바로 다시 신청할 수 있어요.
        (M.stage ? (mine ? (lost ? '<button type="button" class="btn primary" data-act="stage" data-id="' + esc(M.stage) + '">다시 도전</button>' : '') + '<a class="btn' + (lost ? '' : ' primary') + '" href="#stage">스테이지로</a>' : '') :
        (M.rbot || M.practice) ? (mine ? '<a class="btn primary" href="#stage">스테이지로</a>' : '') : // 가상 팀 경기는 없어졌어요(예전 기록만)
          state.me && (state.me.id === M.aId || state.me.id === M.bId) ? '<a class="btn primary" href="#match=' + encodeURIComponent(state.me.id === M.aId ? M.bId : M.aId) + '">같은 상대와 다시 경기</a>' : '') +
        '<a class="btn" href="#match">경기 화면으로</a><a class="btn" href="#ranking">순위 보기</a></div>';
      // 랭크 상대를 이겼으면 사다리에서 바로 위 팀에게 이어서 도전할 수 있어요.
      // (예전) 랭크 상대 다음 팀 제안은 가상 팀 경기를 없애면서 뺐어요.
      // 끝까지 보고 있었다면 결과가 화면에 들어오게 살짝 내려 줘요(직접 스크롤했으면 그대로).
      if (w.natural && !fsElement()) {
        var y0 = window.scrollY;
        setTimeout(function () { if (!w.dead && w.resultShown && window.scrollY === y0) box.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, 1800);
      }
      if (realOver) {
        // 경기가 끝났으면 '실시간' 표시를 내리고 다시 보기 버튼으로 바꿔요.
        if (w.mode === 'live') { w.mode = 'ended'; w.playing = false; w.refreshCtl(); }
        loadState().then(function () {
          var rec = state.data && state.data.recent.filter(function (x) { return x.id === M.id; })[0];
          var el = $('#w-elo');
          if (el && M.rbot) return; // 가상 상대 경기는 아래 경기 요약(summary)의 ELO로 채워요
          if (el) el.textContent = M.practice ? '연습 경기 · ELO는 그대로예요' : M.stage ? '스테이지 경기 · ELO는 그대로예요' : rec ?rec.winnerName + ' +' + rec.delta + '점 · ' + rec.loserName + ' -' + (rec.loss != null ? rec.loss : rec.delta) + '점 (ELO)' : '점수가 반영됐어요.';
          if (state.me) loadMe();
        });
        if (state.me && (state.me.id === M.aId || state.me.id === M.bId)) {
          api('/api/matches/' + encodeURIComponent(M.id) + '/summary').then(function (sm) {
            if (w.dead || !w.resultShown) return;
            var box2 = $('#w-result'); if (!box2) return;
            var eloEl = $('#w-elo'); // 가상 상대 경기는 recent 목록에 없으니 요약의 ELO로 한 줄을 채워요
            if (eloEl && sm.rbot) eloEl.textContent = sm.elo ? '내 ELO ' + signed(sm.elo.delta) + '점 → ' + sm.elo.ratingAfter + '점' : '점수가 반영됐어요.';
            if (eloEl && sm.tierGap) eloEl.textContent += ' · 티어 차이가 커서 점수·재화가 줄었어요';
            var holder = document.createElement('div');
            holder.innerHTML = summaryHtml(sm);
            box2.appendChild(holder.firstChild); // 버튼은 승패 카드 바로 아래, 자세한 결과는 그 아래
          }).catch(function () {});
        }
      }
    }
    function offerNextBot(box) {
      api('/api/ranked-bot').then(function (p) {
        if (w.dead || !w.resultShown) return;
        var bots = p.bots.slice().sort(function (a, b) { return a.rating - b.rating; }), at = -1;
        bots.forEach(function (t, i) { if (t.id === M.rbot) at = i; });
        var next = at >= 0 ? bots[at + 1] : null, acts = box.querySelector('.acts');
        if (!next || !acts) return;
        var again = acts.querySelector('[data-act="rbot"]'); if (again) again.classList.remove('primary');
        acts.insertAdjacentHTML('afterbegin', '<button type="button" class="btn primary" data-act="rbot" data-id="' + esc(next.id) + '">다음 상대 ' + esc(next.name) + ' · ' + next.rating + '점</button>');
      }).catch(function () {});
    }
    requestAnimationFrame(frame);
  }
  // 내 경기 결과(승패·점수·ELO·재화·선수별 기여도와 경험치·레벨업)
  function effGain(sm) { var v = sm.effortGained != null ? sm.effortGained : sm.effortReward != null ? sm.effortReward : sm.effort; return typeof v === 'number' ? v : 0; }
  function summaryHtml(sm) {
    if (!sm.finished) return '<section class="card"><p class="muted">결과를 확정하는 중이에요.</p></section>';
    if (sm.voided) return '<section class="card"><h2>내 경기 결과</h2><p class="muted">관리자가 무효 처리한 경기예요. 보상과 경험치는 되돌려졌어요.</p></section>';
    var rows = sm.players.map(function (p) {
      var lv = p.levelsGained ? '<span class="dl pos">Lv ' + p.levelBefore + ' → ' + p.levelAfter + ' ▲</span>' : '<span class="muted">Lv ' + p.levelAfter + '</span>';
      // 서버가 주는 값: p.gain(이번 경기로 늘어난 기록 수), p.limitBreak = {label,count,need,ready,done,becameReady}
      var lbL = p.limitBreak, ugTxt = '', readyNow = !!(lbL && lbL.becameReady);
      if (p.gain > 0) ugTxt = (lbL && lbL.label ? lbL.label + ' ' : '') + '+' + p.gain + (lbL && !lbL.done ? ' (' + lbL.count + '/' + lbL.need + ')' : '');
      var nameCell = '<span class="' + (lbL && lbL.done ? 'lb-name' : '') + '">' + esc(p.name) + '</span>' + (ugTxt && ugTxt !== '+0' ? '<small class="muted lb-gain">' + esc(ugTxt) + '</small>' : '') + (readyNow ? '<small class="lb-ready">◆ 한계 돌파 가능!</small>' : '');
      return '<tr><td>' + esc(p.pos) + '</td><td class="nm">' + nameCell + '</td><td>' + p.contrib + '</td><td>+' + p.exp + '</td><td>' + lv + '</td></tr>';
    }).join('');
    var matsLine = sm.stage && sm.stage.materials && sm.stage.materials.length ? '<p class="ds-earned"><b>재료 획득</b> · ' + sm.stage.materials.map(function (m) { return '<span><i class="ds-icon ds-' + esc(m.key) + '" aria-hidden="true"></i>' + esc(m.name) + ' ×' + num(m.n) + '</span>'; }).join(' · ') + '</p>' : '';
    return '<section class="card"><h2>내 경기 결과</h2>' + stageResultHtml(sm) + matsLine +
      '<p class="lastres"><strong>' + (sm.won ? '승리' : '패배') + '</strong> · ' + sm.score[0] + ' : ' + sm.score[1] + ' (vs ' + esc(sm.opponentName) + ')</p>' +
      '<div class="me-stats">' +
      (sm.elo ? '<span><small>ELO</small><b class="dl ' + (sm.elo.delta >= 0 ? 'pos' : 'neg') + '">' + signed(sm.elo.delta) + '</b> <em class="muted">→ ' + sm.elo.ratingAfter + '</em></span>' : '') +
      (sm.practice ? '' : '<span><small>획득 재화</small><b class="money">+' + num(sm.reward) + '</b></span>') +
      (effGain(sm) ? '<span><small>획득 노력</small><b class="eff">+' + num(effGain(sm)) + '</b></span>' : '') + '</div>' +
      (sm.tierGap ? '<p class="muted" style="font-size:.85rem">티어 차이가 커서 점수·재화가 줄어요.</p>' : '') +
      (sm.mvp ? '<p class="muted" style="font-size:.9rem">🏅 경기 MVP: <strong style="color:var(--fg)">' + esc(sm.mvp.name || sm.mvp.pos) + '</strong> (' + esc(sm.mvp.pos) + ', 기여도 ' + sm.mvp.contrib + ')' + (sm.mvp.mine ? ' · 우리 팀!' : '') + '</p>' : '') +
      (rows ? '<div class="tbl"><table class="mk-tbl sum-tbl"><thead><tr><th></th><th class="nm">선수</th><th>기여도</th><th>경험치</th><th>레벨</th></tr></thead><tbody>' + rows + '</tbody></table></div>' : '') +
      '</section>';
  }

  function watchAction(act, b) {
    var w = state.watch; if (!w) return;
    if (act === 'w-sfx') { if (window.CourtSfx) CourtSfx.toggle(); w.refreshCtl(); return; }
    if (act === 'w-skip' && !state.adminToken) return;
    if (act === 'w-skip') { w.csHold = null; w.mode = 'ended'; w.playing = false; w.t = w.rp.durationMs; w.refreshCtl(); return; }
    if (act === 'w-view' && w.rend) {
      // 지금 확대 중이면 전체 코트로, 아니면 확대로. 선택은 기억해 둬요.
      var v = w.rend.follow ? 'full' : 'zoom';
      w.rend.setView(v); lsSet('court-view', v); w.refreshCtl(); return;
    }
    if (act === 'w-fs') { toggleFullscreen(); return; }
  }
  // 전체 화면: 중계 영역만 화면에 꽉 차게. 지원하는 휴대폰(안드로이드 등)에서는 가로로 돌려요.
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() { var el = document.documentElement; return !!(el.requestFullscreen || el.webkitRequestFullscreen); }
  function toggleFullscreen() {
    if (fsElement()) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      return;
    }
    var el = document.querySelector('.arena') || document.querySelector('.stage');
    if (!el) return;
    var req = el.requestFullscreen || el.webkitRequestFullscreen;
    var p = req.call(el);
    var lock = function () { try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {}); } catch (e) {} };
    if (p && p.then) p.then(lock).catch(function () { toast('이 브라우저는 전체 화면을 지원하지 않아요. 휴대폰을 가로로 돌려 보세요.'); }); else lock();
  }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
    document.addEventListener(ev, function () {
      if (!fsElement()) { try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (e) {} }
      if (state.watch && state.watch.refreshCtl) state.watch.refreshCtl();
    });
  });

  /* ---------- 이름 + PIN 로그인 / 처음 시작(가입) ---------- */
  function openPicker() {
    var run = function () {
      state.picker = { step: state.me || lsGet('court-last-name') ? 'login' : 'signup', player: null, err: '', force: false };
      $('#picker').hidden = false;
      renderPicker();
    };
    if (state.data) run(); else loadState().then(function () { run(); });
  }
  function pickerLocked() { return state.picker.step === 'changepin' && state.picker.force; }
  function renderPicker() {
    var card = $('#picker .sheet-card');
    var s = state.picker, d = pinDigits();
    if (s.step === 'signup') {
      card.innerHTML =
        '<h2 id="picker-title">처음 시작하기</h2>' +
        '<p class="muted">내 이름을 적고, 로그인할 때 쓸 PIN 숫자 ' + d + '자리를 직접 정하세요. 다음부터는 이름과 PIN으로 들어와요.</p>' +
        (s.err ? '<p class="err">' + esc(s.err) + '</p>' : '') +
        '<form data-form="signup" style="display:grid;gap:10px">' +
        '<label class="field"><span>이름 (최대 12자)</span><input type="text" id="su-name" maxlength="12" autocomplete="off" value="' + esc(s.name || '') + '"></label>' +
        '<label class="field"><span>PIN (' + d + '자리 숫자)</span>' + '<input class="pin-input" type="password" inputmode="numeric" pattern="\\d*" maxlength="' + d + '" id="su-pin" autocomplete="off">' + '</label>' +
        '<label class="field"><span>PIN 한 번 더</span>' + '<input class="pin-input" type="password" inputmode="numeric" pattern="\\d*" maxlength="' + d + '" id="su-pin2" autocomplete="off">' + '</label>' +
        '<p class="muted" style="margin:0">PIN은 잊으면 관리자만 다시 정해 줄 수 있어요. 잘 기억해 두세요.</p>' +
        '<div class="acts"><button type="submit" class="btn primary">시작하기</button>' +
        '<button type="button" class="btn small" data-act="picker-login">이미 계정이 있어요</button></div></form>' +
        '<button type="button" class="btn" data-act="close-picker">닫기</button>';
      var sn = $('#su-name'); if (sn) { if (sn.value) $('#su-pin').focus(); else sn.focus(); }
    } else if (s.step === 'changepin') {
      card.innerHTML =
        '<h2 id="picker-title">PIN 변경' + (s.force ? ' (처음 로그인이라 PIN을 바꿔야 해요)' : '') + '</h2>' +
        (s.err ? '<p class="err">' + esc(s.err) + '</p>' : '') +
        '<form data-form="change-pin" style="display:grid;gap:10px">' +
        '<label class="field"><span>현재 PIN</span><input class="pin-input" type="password" inputmode="numeric" pattern="\\d*" maxlength="' + d + '" name="currentPin" autocomplete="off"></label>' +
        '<label class="field"><span>새 PIN (' + d + '자리)</span><input class="pin-input" type="password" inputmode="numeric" pattern="\\d*" maxlength="' + d + '" name="newPin" autocomplete="off"></label>' +
        '<label class="field"><span>새 PIN 확인</span><input class="pin-input" type="password" inputmode="numeric" pattern="\\d*" maxlength="' + d + '" name="newPin2" autocomplete="off"></label>' +
        '<div class="acts"><button type="submit" class="btn primary">PIN 바꾸기</button>' +
        (s.force ? '' : '<button type="button" class="btn small" data-act="close-picker">취소</button>') + '</div></form>';
    } else {
      var lastName = s.name != null ? s.name : (state.me ? state.me.name : (lsGet('court-last-name') || ''));
      card.innerHTML =
        '<h2 id="picker-title">로그인</h2>' +
        (state.me ? '<p class="muted">지금 ' + esc(state.me.name) + '(으)로 들어와 있어요.</p>' : '') +
        (s.err ? '<p class="err">' + esc(s.err) + '</p>' : '') +
        '<form data-form="pin-login" style="display:grid;gap:10px">' +
        '<label class="field"><span>이름</span><input type="text" id="login-name" maxlength="12" autocomplete="off" value="' + esc(lastName) + '"></label>' +
        '<label class="field"><span>PIN (' + d + '자리 숫자)</span>' + '<input class="pin-input" type="password" inputmode="numeric" pattern="\\d*" maxlength="' + d + '" id="login-pin" autocomplete="off">' + '</label>' +
        '<div class="acts"><button type="submit" class="btn primary">로그인</button>' +
        '<button type="button" class="btn small" data-act="picker-signup">처음이에요 (새로 시작)</button></div></form>' +
        (state.me ? '<div class="acts"><button type="button" class="btn small" data-act="open-change-pin">내 PIN 변경</button>' +
          '<button type="button" class="btn small" data-act="player-logout">로그아웃</button></div>' : '') +
        '<button type="button" class="btn" data-act="close-picker">닫기</button>';
      var ln = $('#login-name'); if (ln) { if (ln.value) $('#login-pin').focus(); else ln.focus(); }
    }
  }

  /* ---------- 동작 ---------- */
  function armConfirm(act, id) {
    state.confirm = { act: act, id: id };
    clearTimeout(state.confirmTimer);
    state.confirmTimer = setTimeout(function () { state.confirm = null; if (parseHash().name === 'admin') renderAdmin(); }, 4000);
    renderAdmin();
  }
  function isConfirmed(act, id) { return state.confirm && state.confirm.act === act && state.confirm.id === id; }
  function adminDo(path, body, okMsg, method) {
    state.confirm = null;
    return api(path, { method: method || 'POST', admin: true, body: body || {} })
      .then(function () { toast(okMsg); return loadState(); })
      .then(function () { state.overview = null; render(); })
      .catch(handleErr);
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var act = b.dataset.act, id = b.dataset.id;
    if (act === 'open-picker') return openPicker();
    if (act === 'close-picker') { if (pickerLocked()) return; $('#picker').hidden = true; return; }
    if (act === 'picker-back' || act === 'picker-login') { state.picker = { step: 'login', player: null, err: '', force: false }; renderPicker(); return; }
    if (act === 'picker-signup') { state.picker = { step: 'signup', player: null, err: '', force: false }; renderPicker(); return; }
    if (act === 'player-logout') {
      var tk = lsGet('court-token');
      if (tk) fetch('/api/logout', { method: 'POST', headers: { 'x-token': tk } }).catch(function () {});
      forgetMe(); $('#picker').hidden = true; toast('로그아웃했어요.'); render(); return;
    }
    if (act === 'open-change-pin') { state.picker = { step: 'changepin', player: null, err: '', force: false }; renderPicker(); return; }
    if (act === 'retry') { loadState().then(render); return; }
    if (act === 'stage') {
      var doneS = busy(b, '준비 중…');
      api('/api/stages/' + encodeURIComponent(id) + '/start', { method: 'POST' }).then(function (r) {
        state.autoWatched[r.match.id] = true; state.meInfo = null;
        // 다시 하기는 여러 개를 연달아 걸 수 있게 스테이지 화면에 남아요. 새 도전은 바로 중계로.
        if (!r.firstClear && parseHash().name === 'stage') { toast('다시 하기 경기를 시작했어요.'); doneS(); return loadStages(); }
        location.hash = '#watch=' + encodeURIComponent(r.match.id);
      }).catch(function (err) { doneS(); handleErr(err); if (err.code === 'stage_in_progress' || err.code === 'stage_replay_full') loadStages(); });
      return;
    }
    if (act === 'match-mode') { state.matchMode = b.dataset.mode; lsSet('court-match-mode', state.matchMode); showMatchMode(); return; }
    if (act === 'last-sum') {
      if (state.lastSum && state.lastSum.id === id) { state.lastSum = null; updateMatchParts(); return; }
      var done = busy(b, '불러오는 중…');
      api('/api/matches/' + encodeURIComponent(id) + '/summary').then(function (sm) {
        state.lastSum = { id: id, html: summaryHtml(sm) }; updateMatchParts();
      }).catch(function (err) { done(); handleErr(err); });
      return;
    }
    if (act === 'snack-buy') {
      if (state.snackConfirm !== id) { state.snackConfirm = id; drawShop(); clearTimeout(state.snackTimer); state.snackTimer = setTimeout(function () { state.snackConfirm = null; if (parseHash().name === 'shop') drawShop(); }, 4000); return; }
      state.snackConfirm = null; b.disabled = true;
      api('/api/snack-bar/buy', { method: 'POST', body: { legendId: id } }).then(function (r) {
        toast((r.athlete && r.athlete.name || id) + ' 선수를 영입했어요! 선수단에서 배치해요.');
        if (state.meInfo && state.meInfo.me && typeof r.currency === 'number') state.meInfo.me.currency = r.currency;
        state.meInfo = null; return Promise.all([loadMe(), loadShop()]);
      }).catch(handleErr).then(function () { if (parseHash().name === 'shop') drawShop(); });
      return;
    }
    if (act === 'snack-craft') {
      b.disabled = true;
      api('/api/snack-bar/craft', { method: 'POST', body: {} }).then(function (r) {
        var a = r.athlete || (r.shark && r.shark.athlete);
        toast('🦈 S+ 리베로 ' + (a && a.name || '샤크') + '를 조합했어요! 선수단에서 확인해요.');
        state.meInfo = null; return Promise.all([loadMe(), loadShop()]);
      }).catch(handleErr).then(function () { if (parseHash().name === 'shop') drawShop(); });
      return;
    }
if (act === 'cos-buy') {
      if (state.cosConfirm !== id) {
        state.cosConfirm = id; drawShop();
        clearTimeout(state.cosTimer); state.cosTimer = setTimeout(function () { state.cosConfirm = null; if (parseHash().name === 'shop') drawShop(); }, 4000);
        return;
      }
      state.cosConfirm = null; b.disabled = true;
      api('/api/cosmic-market/buy', { method: 'POST', body: { legendId: id } }).then(function (r) {
        toast('🛰️ ' + r.athlete.name + ' 선수를 영입했어요! 선수단에서 배치하세요.');
        if (state.meInfo && state.meInfo.me) state.meInfo.me.currency = r.currency;
        state.cosMarket = r.market; state.meInfo = null; return loadMe();
      }).catch(handleErr).then(function () { if (parseHash().name === 'shop') drawShop(); });
      return;
    }
    if (act === 'shop-buy' || act === 'shop-reroll') {
      var isBuy = act === 'shop-buy', slotN = Number(b.dataset.slot);
      if (!state.shop) return;
      // 두 번 눌러 실행(실수 방지). 4초 안에 다시 누르지 않으면 원래대로.
      if (isBuy ? state.buyConfirm !== slotN : !state.rerollConfirm) {
        if (isBuy) { state.buyConfirm = slotN; state.rerollConfirm = false; } else { state.rerollConfirm = true; state.buyConfirm = null; }
        drawShop();
        clearTimeout(state.confirmTimer);
        state.confirmTimer = setTimeout(function () { state.buyConfirm = null; state.rerollConfirm = false; if (parseHash().name === 'shop') drawShop(); }, 4000);
        return;
      }
      state.buyConfirm = null; state.rerollConfirm = false; b.disabled = true;
      var sbody = isBuy ? { slot: slotN, window: state.shop.window, rerolls: state.shop.rerolls } : { window: state.shop.window, rerolls: state.shop.rerolls };
      api(isBuy ? '/api/shop/buy' : '/api/shop/reroll', { method: 'POST', body: sbody }).then(function (r) {
        toast(isBuy ? r.athlete.name + ' 선수를 영입했어요! 선수단에서 배치하세요.' : '상점을 새로 고쳤어요.');
        if (state.meInfo && state.meInfo.me && typeof r.currency === 'number') state.meInfo.me.currency = r.currency;
        setShop(r.shop);
        if (isBuy) { state.meInfo = null; return loadMe(); }
      }).catch(function (err) {
        if (err && err.code === 'shop_changed') toast('상점이 바뀌었어요. 새로 불러왔어요.'); else handleErr(err);
        return loadShop();
      }).then(function () { if (parseHash().name === 'shop') drawShop(); });
      return;
    }
    if (act === 'ath-release') {
      var ra = ((state.meInfo && state.meInfo.athletes) || []).filter(function (x) { return x.id === id; })[0];
      if (!ra) return;
      if (!window.confirm(ra.name + ' 선수를 방출할까요?\n' + ra.releasePrice + ' 재화' + (ra.releaseEffort != null ? '와 노력 ' + ra.releaseEffort : '') + '를 돌려받고, 선수는 사라져요. 되돌릴 수 없어요.')) return;
      b.disabled = true;
      api('/api/me/athletes/' + encodeURIComponent(id) + '/release', { method: 'POST' }).then(function (r) {
        toast(ra.name + ' 선수를 방출했어요. +' + r.refund + ' 재화' + (r.effortGained ? ', +' + r.effortGained + ' 노력' : ''));
        state.teamDetail = null; state.meInfo = null; return loadMe();
      }).catch(handleErr).then(function () { if (parseHash().name === 'team') renderTeam(); });
      return;
    }
    if (act === 'enhance') {
      var ea = ((state.meInfo && state.meInfo.athletes) || []).filter(function (x) { return x.id === id; })[0];
      if (!ea) return;
      if (state.enhConfirm !== id) {
        state.enhConfirm = id; renderAthSheet();
        clearTimeout(state.enhTimer); state.enhTimer = setTimeout(function () { state.enhConfirm = null; if (state.teamDetail === id) renderAthSheet(); }, 4000);
        return;
      }
      state.enhConfirm = null; b.disabled = true;
      api('/api/me/athletes/' + encodeURIComponent(id) + '/enhance', { method: 'POST' }).then(function (r) {
        toast(r.result === 'success' ? '강화 성공! ' + r.athlete.name + ' +' + r.to + '강' : r.result === 'down' ? '강화 실패… 한 단계 내려가 +' + r.to + '강이 됐어요.' : '강화 실패. 단계는 그대로예요.');
        if (state.meInfo && state.meInfo.me) state.meInfo.me.currency = r.currency;
        state.meInfo.athletes = state.meInfo.athletes.map(function (x) { return x.id === r.athlete.id ? r.athlete : x; });
        state.enhFx = { id: id, result: r.result }; setTimeout(function () { state.enhFx = null; }, 900);
        renderAthSheet(); if (parseHash().name === 'team') renderTeam();
      }).catch(function (err) { handleErr(err); renderAthSheet(); });
      return;
    }
    if (act === 'train') {
      var tkey = id + ':' + b.dataset.tier;
      state.trainOpen = id;
      if (state.trainConfirm !== tkey) {
        state.trainConfirm = tkey; renderTeam();
        clearTimeout(state.confirmTimer);
        state.confirmTimer = setTimeout(function () { state.trainConfirm = null; if (parseHash().name === 'team') renderTeam(); }, 4000);
        return;
      }
      state.trainConfirm = null; b.disabled = true;
      api('/api/me/athletes/' + encodeURIComponent(id) + '/train', { method: 'POST', body: { tier: b.dataset.tier } }).then(function (r) {
        toast(r.athlete.name + ' 훈련 완료 · ' + (r.leveledUp ? '레벨 ' + r.athlete.level + '로 올랐어요!' : '경험치 ' + r.athlete.exp + ' / ' + r.athlete.expToNext));
        state.meInfo = null; return loadMe();
      }).catch(function (e) { if (e && e.code === 'insufficient_effort') { toast('노력이 부족해요.'); state.meInfo = null; return loadMe(); } handleErr(e); }).then(function () { if (parseHash().name === 'team') renderTeam(); });
      return;
    }
    if (act === 'lb-break' || act === 'lb-draw' || act === 'lb-pick') {
      var lbUrl = '/api/me/athletes/' + encodeURIComponent(id) + '/limit-break' + (act === 'lb-draw' ? '/draw' : act === 'lb-pick' ? '/pick' : '');
      if (act === 'lb-break' && state.lbConfirm !== id) {
        state.lbConfirm = id; renderTeam();
        clearTimeout(state.confirmTimer);
        state.confirmTimer = setTimeout(function () { state.lbConfirm = null; if (parseHash().name === 'team') renderTeam(); }, 4000);
        return;
      }
      state.lbConfirm = null; b.disabled = true;
      api(lbUrl, { method: 'POST', body: act === 'lb-pick' ? { choice: b.dataset.choice } : {} }).then(function (r) {
        var nm = r.athlete && r.athlete.name ? r.athlete.name : '선수';
        if (act === 'lb-break') { state.lbBurst = id; clearTimeout(state.lbBurstTimer); state.lbBurstTimer = setTimeout(function () { state.lbBurst = null; }, 2000); }
        if (act === 'lb-break') toast(nm + ' 선수가 한계 돌파했어요! 이제 특성을 뽑을 수 있어요.');
        else if (act === 'lb-draw') {
          if (r.drew) { state.lbFlash = r.drew.key; clearTimeout(state.lbFlashTimer); state.lbFlashTimer = setTimeout(function () { state.lbFlash = null; }, 2500); }
          toast(r.applied ? '추가 특성 ' + (r.drew ? r.drew.label : '') + ' 획득!' : '새 특성 ' + (r.drew ? r.drew.label : '') + '이(가) 나왔어요. 고르면 적용돼요.');
        } else toast(b.dataset.choice === 'new' ? '새 특성으로 바꿨어요.' : '기존 특성을 유지했어요.');
        state.meInfo = null; return loadMe();
      }).catch(function (e) {
        if (e && LB_ERR[e.code]) { toast(LB_ERR[e.code]); state.meInfo = null; return loadMe(); }
        handleErr(e);
      }).then(function () { if (parseHash().name === 'team') renderTeam(); });
      return;
    }
    if (act === 'set-tactic') {
      b.disabled = true;
      api('/api/me/tactic', { method: 'PUT', body: { tactic: b.dataset.tactic } }).then(function (r) {
        if (state.meInfo && state.meInfo.me) state.meInfo.me.tactic = r.tactic;
        toast('전술을 바꿨어요. 다음 경기부터 적용돼요.');
      }).catch(handleErr).then(function () { if (parseHash().name === 'team') renderTeam(); });
      return;
    }
    if (act === 'set-starter') {
      // 덱의 해당 포지션 칸만 바꿔서 저장. 저장되면 교체 모드와 상세 시트를 닫아요.
      var cur = Object.assign({}, (state.meInfo && state.meInfo.me && state.meInfo.me.lineup) || {});
      cur[b.dataset.pos] = id;
      b.disabled = true;
      state.teamSwap = false; state.teamPos = ''; state.teamDetail = null;
      saveLineup(cur, b.dataset.pos);
      return;
    }
    if (act === 'team-slot') {
      // 덱 칸을 누르면 그 포지션 교체 모드(다시 누르면 해제)
      var sp = b.dataset.pos;
      if (state.teamPos === sp && state.teamSwap) { state.teamPos = ''; state.teamSwap = false; }
      else { state.teamPos = sp; state.teamSwap = true; }
      renderTeam();
      if (state.teamSwap) { var g = document.querySelector('.dk-tools'); if (g) g.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      return;
    }
    if (act === 'codex-tab') { state.codexTab = b.dataset.tab === 'players' ? 'players' : 'traits'; renderTraits(); return; }
    if (act === 'shop-tab') { state.shopTab = b.dataset.tab === 'event' ? 'event' : 'normal'; drawShop(); return; }
    if (act === 'stage-tab') { state.stageTab = b.dataset.tab === 'event' ? 'event' : 'normal'; paintStages(); return; }
    if (act === 'traits-pos') { state.traitPos = b.dataset.pos || ''; lsSet('court-trait-pos', state.traitPos); renderTraits(); return; }
    if (act === 'team-filter') { state.teamPos = b.dataset.pos || ''; state.teamSwap = false; renderTeam(); return; }
    if (act === 'ath-open') { state.teamDetail = id; state.trainConfirm = null; renderAthSheet(); return; }
    if (act === 'ath-close') { closeAthSheet(); return; }
    if (act === 'adm-tx' || act === 'adm-ath') {
      var url = '/api/admin/players/' + encodeURIComponent(id) + (act === 'adm-tx' ? '/transactions' : '/athletes');
      api(url, { admin: true }).then(function (r) {
        var det = state.adminDetail[id] = state.adminDetail[id] || {};
        det.open = true;
        if (act === 'adm-tx') det.txs = r.transactions; else { det.athletes = r.athletes; det.lineup = r.lineup; }
        renderAdmin();
      }).catch(handleErr);
      return;
    }
if (act === 'lg-grant') { state.legendGrant = state.legendGrant === id ? null : id; renderAdmin(); return; }
if (act === 'lg-edit') { state.legendEdit = state.legendEdit === id ? null : id; renderAdmin(); return; }
    if (act === 'lg-del') {
      if (!isConfirmed(act, id)) return armConfirm(act, id);
      state.confirm = null;
      api('/api/admin/legends/' + encodeURIComponent(id), { method: 'DELETE', admin: true }).then(function () { toast('캐릭터를 지웠어요. 이미 판매된 선수는 그대로 남아요.'); return loadLegends(); }).catch(handleErr);
      return;
    }
    if (act === 'lg-toggle') {
      api('/api/admin/legends/' + encodeURIComponent(id), { method: 'PATCH', admin: true, body: { active: b.dataset.to === '1' } }).then(function () {
        toast(b.dataset.to === '1' ? '상점 후보에 다시 넣었어요.' : '상점 후보에서 뺐어요.'); return loadLegends();
      }).catch(handleErr);
      return;
    }
    if (act === 'create') {
      var opp = $('#opp') && $('#opp').value;
      if (!opp) return toast('상대를 선택하세요.');
      var doneC = busy(b, '신청하는 중…');
      lsSet('court-last-opp', opp);
      api('/api/matches', { method: 'POST', body: { opponentId: opp } }).then(function () {
        var noPin = state.data && state.data.rules && state.data.rules.matchPin === false;
        toast(noPin ? '경기를 신청했어요.' : 'PIN을 만들었어요. 상대에게 알려 주세요.');
        state.meInfo = null; return loadMe();
      }).then(function () { state.openSig = ''; updateMatchParts(); window.scrollTo({ top: 0, behavior: 'smooth' }); }).catch(handleErr).then(doneC);
      return;
    }
    if (act === 'practice') {
      var doneP = busy(b, '준비 중…');
      api('/api/practice', { method: 'POST', body: { teamId: id } }).then(function (r) {
        state.autoWatched[r.match.id] = true; state.meInfo = null;
        location.hash = '#watch=' + encodeURIComponent(r.match.id);
      }).catch(function (err) { doneP(); handleErr(err); });
      return;
    }
    if (act === 'rbot') {
      var doneR = busy(b, '준비 중…');
      api('/api/ranked-bot', { method: 'POST', body: { botId: id } }).then(function (r) {
        state.autoWatched[r.match.id] = true; state.meInfo = null;
        location.hash = '#watch=' + encodeURIComponent(r.match.id);
      }).catch(function (err) { doneR(); handleErr(err); });
      return;
    }
    if (act === 'cancel' || act === 'decline') {
      api('/api/matches/' + encodeURIComponent(id) + '/cancel', { method: 'POST' }).then(function () {
        toast(act === 'cancel' ? '취소했어요.' : '거절했어요.'); return loadMe();
      }).then(function () { updateMatchParts(); }).catch(handleErr);
      return;
    }
    if (act === 'start-all') {
      b.disabled = true;
      api('/api/matches/start-all', { method: 'POST' }).then(function (r) {
        // 시작한 경기들로 자동 이동하지 않고 이 화면에 남아요(카드마다 "경기 보기").
        (r.matches || []).forEach(function (x) { state.autoWatched[x.id] = true; });
        toast(r.started ? '경기 ' + r.started + '개를 시작했어요.' : '시작할 경기가 없어요.');
        return loadMe();
      }).then(function () { state.openSig = ''; updateMatchParts(); }).catch(function (err) { b.disabled = false; handleErr(err); });
      return;
    }
    if (act === 'start') {
      b.disabled = true;
      api('/api/matches/' + encodeURIComponent(id) + '/start', { method: 'POST' }).then(function () {
        state.autoWatched[id] = true; state.meInfo = null;
        location.hash = '#watch=' + encodeURIComponent(id);
      }).catch(function (err) { b.disabled = false; handleErr(err); loadMe().then(function () { state.openSig = ''; updateMatchParts(); }); });
      return;
    }
    if (act.indexOf('w-') === 0) return watchAction(act, b);
    if (act === 'win') { state.confirm = { id: id, winner: b.dataset.who }; state.openSig = ''; updateMatchParts(); return; }
    if (act === 'win-back') { state.confirm = null; state.openSig = ''; updateMatchParts(); return; }
    if (act === 'win-ok') {
      var m = state.meInfo.open.filter(function (x) { return x.id === id; })[0];
      var winnerId = m ? (state.confirm && state.confirm.winner === 'me' ? state.me.id : m.otherId) : null;
      if (!winnerId) return;
      b.disabled = true;
      api('/api/matches/' + encodeURIComponent(id) + '/result', { method: 'POST', body: { winnerId: winnerId } }).then(function (r) {
        state.confirm = null;
        toast((r.you.won ? '승리 ' : '패배 ') + signed(r.you.delta) + ' → ' + r.you.rating + '점');
        return Promise.all([loadMe(), loadState()]);
      }).then(function () { state.openSig = ''; updateMatchParts(); }).catch(function (err) { state.confirm = null; handleErr(err); state.openSig = ''; updateMatchParts(); });
      return;
    }
    if (act === 'admin-logout') { state.adminToken = null; state.overview = null; render(); return; }
    if (act === 'reset-league') { resetLeagueFlow(); return; }
    if (act === 'dismiss-pins') { state.issuedPins = null; renderAdmin(); return; }
    // 관리자: 두 번 눌러 실행
    if (act === 'toggle') { if (!isConfirmed(act, id)) return armConfirm(act, id); adminDo('/api/admin/players/' + encodeURIComponent(id), { active: b.dataset.active === '1' }, '바꿨어요.', 'PATCH'); return; }
    if (act === 'auto-accept') { adminDo('/api/admin/players/' + encodeURIComponent(id), { autoAccept: b.dataset.on === '1' }, b.dataset.on === '1' ? '자동 수락을 켰어요. 이 선수에게 신청하면 PIN 없이 바로 입장해요.' : '자동 수락을 껐어요.', 'PATCH'); return; }
    if (act === 'acancel') { if (!isConfirmed(act, id)) return armConfirm(act, id); adminDo('/api/admin/matches/' + encodeURIComponent(id) + '/cancel', {}, '경기를 취소했어요.'); return; }
    if (act === 'avoid') { if (!isConfirmed(act, id)) return armConfirm(act, id); adminDo('/api/admin/matches/' + encodeURIComponent(id) + '/void', {}, '무효 처리했어요. 점수를 다시 계산했어요.'); return; }
    if (act === 'aflip') { if (!isConfirmed(act, id)) return armConfirm(act, id); adminDo('/api/admin/matches/' + encodeURIComponent(id) + '/winner', { winnerId: b.dataset.w }, '승자를 바꿨어요. 점수를 다시 계산했어요.'); return; }
    if (act === 'reset-pin') {
      if (!isConfirmed(act, id)) return armConfirm(act, id);
      state.confirm = null;
      api('/api/admin/players/' + encodeURIComponent(id) + '/reset-pin', { method: 'POST', admin: true }).then(function (r) {
        state.issuedPins = [{ id: r.player.id, name: r.player.name, tempPin: r.tempPin }];
        if (state.overview) {
          var row = state.overview.players.filter(function (x) { return x.id === r.player.id; })[0];
          if (row) { row.hasPin = true; row.mustChangePin = true; }
        }
        toast('임시 PIN을 발급했어요.');
        renderAdmin();
      }).catch(handleErr);
      return;
    }
    if (act === 'issue-pins-all') {
      if (!isConfirmed(act, id)) return armConfirm(act, id);
      state.confirm = null;
      api('/api/admin/players/issue-pins', { method: 'POST', admin: true, body: {} }).then(function (r) {
        state.issuedPins = r.issued;
        if (state.overview && r.issued.length) {
          var byId = {}; r.issued.forEach(function (x) { byId[x.id] = true; });
          state.overview.players.forEach(function (p) { if (byId[p.id]) { p.hasPin = true; p.mustChangePin = true; } });
        }
        toast(r.issued.length ? r.issued.length + '명에게 임시 PIN을 발급했어요.' : 'PIN이 없는 선수가 없어요.');
        renderAdmin();
      }).catch(handleErr);
      return;
    }
  });

  document.addEventListener('submit', function (e) {
    var f = e.target.closest('[data-form]');
    if (!f) return;
    e.preventDefault();
    var kind = f.dataset.form;
    if (kind === 'join') {
      var input = f.querySelector('.pin-input'), pin = input.value.trim();
      if (pin.length !== 4) return toast('PIN 4자리를 입력하세요.');
      api('/api/matches/' + encodeURIComponent(f.dataset.id) + '/join', { method: 'POST', body: { pin: pin } }).then(function () {
        delete state.pinDraft[f.dataset.id];
        toast('입장했어요. 상대가 경기를 시작하면 중계가 나와요.');
        return loadMe();
      }).then(function () { state.openSig = ''; updateMatchParts(); }).catch(function (err) {
        handleErr(err);
        if (err.code === 'pin_locked') loadMe().then(function () { state.openSig = ''; updateMatchParts(); });
      });
    } else if (kind === 'admin-login') {
      api('/api/admin/login', { method: 'POST', body: { password: $('#admin-pw').value } }).then(function (r) {
        state.adminToken = r.adminToken; state.overview = null; render();
      }).catch(handleErr);
    } else if (kind === 'add-player') {
      var name = $('#new-name').value;
      api('/api/admin/players', { method: 'POST', admin: true, body: { name: name } }).then(function (r) {
        state.issuedPins = [{ id: r.player.id, name: r.player.name, tempPin: r.tempPin }];
        toast('등록했어요. 임시 PIN을 전달하세요.'); return loadState();
      }).then(function () { state.overview = null; render(); }).catch(handleErr);
    } else if (kind === 'pin-login') {
      var pinEl = $('#login-pin'), pinVal = pinEl ? pinEl.value.trim() : '';
      var nameVal = ($('#login-name') || {}).value || '';
      state.picker.name = nameVal;
      if (!nameVal.trim()) { state.picker.err = '이름을 입력하세요.'; return renderPicker(); }
      if (!pinVal) { state.picker.err = 'PIN을 입력하세요.'; return renderPicker(); }
      var lb = f.querySelector('[type="submit"]'); if (lb.disabled) return; busy(lb, '확인 중…');
      api('/api/login', { method: 'POST', body: { name: nameVal, pin: pinVal } }).then(function (r) {
        lsSet('court-token', r.token); lsSet('court-me', JSON.stringify(r.player)); lsSet('court-last-name', r.player.name);
        state.me = r.player; state.meInfo = null; state.openSig = '';
        if (r.mustChangePin) {
          state.picker = { step: 'changepin', player: null, err: '', force: true };
          renderPicker();
          return loadMe();
        }
        $('#picker').hidden = true;
        toast(r.player.name + '님, 반가워요!');
        return loadMe();
      }).then(render).catch(function (e) { state.picker.err = e.message; renderPicker(); });
    } else if (kind === 'signup') {
      var suName = $('#su-name').value, suPin = $('#su-pin').value.trim(), suPin2 = $('#su-pin2').value.trim();
      state.picker.name = suName;
      if (!suName.trim()) { state.picker.err = '이름을 입력하세요.'; return renderPicker(); }
      if (suPin.length !== pinDigits()) { state.picker.err = 'PIN은 숫자 ' + pinDigits() + '자리로 정해 주세요.'; return renderPicker(); }
      if (suPin !== suPin2) { state.picker.err = '두 PIN이 서로 달라요.'; return renderPicker(); }
      var sb = f.querySelector('[type="submit"]'); if (sb.disabled) return; busy(sb, '만드는 중…');
      api('/api/signup', { method: 'POST', body: { name: suName, pin: suPin } }).then(function (r) {
        lsSet('court-token', r.token); lsSet('court-me', JSON.stringify(r.player)); lsSet('court-last-name', r.player.name);
        state.me = r.player; state.meInfo = null; state.openSig = '';
        $('#picker').hidden = true;
        toast(r.player.name + '님, 환영해요! 기본 선수 3명으로 시작해요.');
        return loadState().then(loadMe);
      }).then(render).catch(function (e) { state.picker.err = e.message; renderPicker(); });
    } else if (kind === 'change-pin') {
      var cur = f.querySelector('[name="currentPin"]').value.trim();
      var np = f.querySelector('[name="newPin"]').value.trim();
      var np2 = f.querySelector('[name="newPin2"]').value.trim();
      if (np !== np2) { state.picker.err = '새 PIN이 서로 달라요.'; return renderPicker(); }
      api('/api/me/pin', { method: 'POST', body: { currentPin: cur, newPin: np } }).then(function () {
        var wasForce = state.picker.force;
        $('#picker').hidden = true;
        state.picker = { step: 'list', player: null, err: '', force: false };
        toast(wasForce ? '새 PIN으로 바꿨어요. 반가워요!' : 'PIN을 바꿨어요.');
        if (wasForce) return loadMe().then(render); else render();
      }).catch(function (e) { state.picker.err = e.message; renderPicker(); });
    } else if (kind === 'roster') {
      var roster = {};
      Array.prototype.forEach.call(f.querySelectorAll('input[name]'), function (inp) {
        var parts = inp.name.split('.');
        roster[parts[0]] = roster[parts[0]] || {};
        roster[parts[0]][parts[1]] = inp.value === '' ? NaN : Number(inp.value);
      });
      api('/api/admin/players/' + encodeURIComponent(f.dataset.id), { method: 'PATCH', admin: true, body: { roster: roster } }).then(function () {
        toast('능력치를 저장했어요. 다음 경기부터 적용돼요.'); state.overview = null; return loadOverview();
      }).catch(handleErr);
} else if (kind === 'lg-add') {
      api('/api/admin/legends', { method: 'POST', admin: true, body: legendBody(f) }).then(function (r) {
        toast(r.warning ? '등록했어요. ' + r.warning : (r.legend.name + ' 캐릭터를 S급 풀에 등록했어요.'));
        f.querySelector('[name="name"]').value = ''; f.querySelector('[name="story"]').value = '';
        return loadLegends();
      }).catch(handleErr);
    } else if (kind === 'currency') {
      var ins = f.querySelectorAll('input'), amt = ins[0].value === '' ? NaN : Number(ins[0].value);
      if (!amt) return toast('0이 아닌 숫자를 입력하세요.');
      var pid = f.dataset.id, isEff = f.querySelector('[name="unit"]').value === 'effort';
      var cbody = { amount: amt, note: ins[1].value };
      if (isEff) cbody.unit = 'effort';
      api('/api/admin/players/' + encodeURIComponent(pid) + '/currency', { method: 'POST', admin: true, body: cbody }).then(function (r) {
        toast((amt > 0 ? '지급' : '차감') + '했어요. ' + (isEff ? '노력 잔액 ' + (r.player.effort || 0) : '잔액 ' + r.player.currency));
        var det = state.adminDetail[pid] = state.adminDetail[pid] || {};
        det.open = true;
        return api('/api/admin/players/' + encodeURIComponent(pid) + '/transactions', { admin: true }).then(function (t) { det.txs = t.transactions; });
      }).then(function () { return loadOverview(); }).catch(handleErr);
} else if (kind === 'lg-grant') {
      var gSel = f.querySelector('[name="playerId"]'), gLv = Number(f.querySelector('[name="level"]').value);
      if (!Number.isInteger(gLv) || gLv < 1 || gLv > 30) return toast('레벨은 1~30 사이의 정수예요.');
      var gName = gSel.options[gSel.selectedIndex].text;
      api('/api/admin/players/' + encodeURIComponent(gSel.value) + '/athletes', { method: 'POST', admin: true, body: { legendId: f.dataset.id, level: gLv } }).then(function (r) {
        toast(gName + '에게 ' + r.athlete.name + ' Lv' + gLv + ' 지급했어요'); state.legendGrant = null; state.overview = null; return loadOverview();
      }).catch(handleErr);
    } else if (kind === 'lg-edit') {
      api('/api/admin/legends/' + encodeURIComponent(f.dataset.id), { method: 'PATCH', admin: true, body: legendBody(f) }).then(function (r) {
        toast(r.warning ? '수정했어요. ' + r.warning : (r.legend.name + ' 정보를 수정했어요.')); state.legendEdit = null; return loadLegends();
      }).catch(handleErr);
    } else if (kind === 'rename') {
      var nm = f.querySelector('input').value;
      api('/api/admin/players/' + encodeURIComponent(f.dataset.id), { method: 'PATCH', admin: true, body: { name: nm } }).then(function () {
        toast('이름을 바꿨어요.'); return loadState();
      }).then(function () { state.overview = null; render(); }).catch(handleErr);
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t.classList && t.classList.contains('pin-input')) {
      t.value = t.value.replace(/\D/g, '').slice(0, t.maxLength > 0 ? t.maxLength : 4);
      var form = t.closest('[data-form="join"]');
      if (form) state.pinDraft[form.dataset.id] = t.value;
      // 로그인·경기 입장 PIN은 자리 수를 다 채우면 버튼을 누르지 않아도 바로 보내요.
      var auto = t.closest('[data-form="join"], [data-form="pin-login"]');
      if (auto && t.maxLength > 0 && t.value.length === t.maxLength && auto.requestSubmit && !auto.dataset.sent) {
        auto.dataset.sent = '1';
        setTimeout(function () { delete auto.dataset.sent; }, 1500);
        auto.requestSubmit();
      }
    }
    if (t.id === 'rbot-q') { state.rbotQ = t.value; filterRbots(); }
    if (t.id === 'tr-q') { state.traitQ = t.value; drawTraitList(); }
  });
  document.addEventListener('change', function (e) {
    if (e.target.id === 'psel') location.hash = e.target.value ? '#player=' + encodeURIComponent(e.target.value) : '#player';
    if (e.target.dataset && e.target.dataset.lineup) saveLineup(lineupFromSelects(), e.target.dataset.lineup);
    if (e.target.hasAttribute && e.target.hasAttribute('data-team-sort')) { state.teamSort = e.target.value; lsSet('court-team-sort', state.teamSort); renderTeam(); }
    if (e.target.id === 'opp') lsSet('court-last-opp', e.target.value);
    // 관리자: S급 캐릭터 폼에서 포지션을 바꾸면 그 포지션에 맞는 특성·민첩·성격 칸만 켜요.
    if (e.target.name === 'position' && e.target.closest && e.target.closest('form[data-legend]')) syncLegendForm(e.target.closest('form'));
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !$('#picker').hidden && !pickerLocked()) $('#picker').hidden = true;
    if (e.key === 'Escape' && state.teamDetail) closeAthSheet();
  });
  $('#picker').addEventListener('click', function (e) { if (e.target === $('#picker') && !pickerLocked()) $('#picker').hidden = true; });
  window.addEventListener('hashchange', function () { state.confirm = null; closeAthSheet(); render(); window.scrollTo(0, 0); });

  /* ---------- 주기적 새로고침 ---------- */
  // 스테이지 목록(/api/stages)은 커서, 진행 중인 스테이지 경기가 끝날 시각이 지났을 때만 다시 받아요.
  function stageMatchEnded() {
    var p = state.stages; if (!p) return false;
    var t = Date.now() + (state.clockOffset || 0);
    return [p.active].concat(p.replays || []).some(function (m) { return m && (!m.sim || m.sim.endsAt <= t); });
  }
  setInterval(function () {
    if (document.hidden) return;
    state.tick += 1;
    var name = parseHash().name;
    if (name === 'stage' && state.me && stageMatchEnded() && state.tick % 2 === 0) loadStages(); // 진행 중인 스테이지가 끝나면 바로 반영(끝날 시각이 지났을 때만 다시 받아요, 12/13)
    if (name === 'match' && state.me) {
      loadMe().then(function () { updateMatchParts(); });
    } else if (state.me && name !== 'admin' && name !== 'watch' && state.tick % 2 === 0) {
      // 다른 탭에서도 8초마다 내 경기 상태를 확인해서 알림 배지를 갱신해요.
      loadMe();
    }
    if (state.tick % 4 === 0 && name !== 'admin') {
      var before = JSON.stringify(state.data && [state.data.ranking, state.data.champion, state.data.leaderProgress && state.data.leaderProgress.playerId, state.data.recent.length, (state.data.live || []).map(function (l) { return l.id; })]);
      loadState().then(function () {
        var after = JSON.stringify(state.data && [state.data.ranking, state.data.champion, state.data.leaderProgress && state.data.leaderProgress.playerId, state.data.recent.length, (state.data.live || []).map(function (l) { return l.id; })]);
        if (before !== after) { var current = parseHash().name; if (current === 'ranking') renderRanking(); else if (current === 'live') renderLive(); }
      });
    }
  }, 4000);

  /* ---------- 시작 ---------- */
  render();
  loadTraits();
  loadPatchNotes();
  loadState().then(function () {
    render();
    if (state.me) loadMe().then(function () { if (parseHash().name === 'match') render(); });
    else if (parseHash().name === 'match') render();
  });
})();
