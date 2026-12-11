// 효과음 미리 듣기 페이지(sfx-test.html)
var G = [
    ['스파이크', [['오픈 60km/h', 'spike', { kmh: 60 }], ['오픈 90km/h', 'spike', { kmh: 90 }], ['오픈 120km/h 초강력', 'spike', { kmh: 120, strong: true }],
      ['속공 50km/h', 'spike', { kmh: 50, quick: true }], ['속공 90km/h', 'spike', { kmh: 90, quick: true }],
      ['스파이크 바닥 꽂힘(보통)', 'spikeFloor', { p: 0.4 }], ['스파이크 바닥 꽂힘(강)', 'spikeFloor', { p: 1 }], ['SMASH 착지', 'smash', {}], ['캐논 스파이크 컷신(기 모으기)', 'cannonPre', {}], ['캐논 스파이크 타격', 'cannonHit', {}], ['서브 마스터 컷신(기 모으기)', 'masterPre', {}], ['서브 마스터 타격', 'masterHit', {}], ['파괴자 타격', 'blasterHit', {}], ['스나이퍼(조준)', 'sniperPre', {}], ['스나이퍼 타격', 'sniperHit', {}], ['수비 컷신(기 모으기)', 'guardPre', {}], ['수비 컷신 받기', 'guardHit', {}], ['컷신 득점 확정', 'cutFin', {}]]],
    ['서브', [['스파이크 서브', 'serve', { serveType: 'spike' }], ['플로터 서브', 'serve', { serveType: 'float' }], ['스탠딩 서브', 'serve', { serveType: 'standing' }]]],
    ['수비·연결', [['리시브', 'receive', {}], ['리시브(퍼펙트)', 'receive', { grade: 'perfect' }], ['토스', 'set', {}], ['속공 토스', 'set', { quick: true }],
      ['SUPER DIG', 'dig', {}], ['SAVE', 'dig', { save: true }], ['블록 터치', 'blockTouch', {}], ['킬 블록', 'stuff', {}]]],
    ['특수 상황', [['서브 에이스', 'ace', {}], ['슬라이딩 리시브', 'slide', {}], ['관통 1단계', 'pierce', { stage: 1 }], ['관통 3단계', 'pierce', { stage: 3 }],
      ['네트에 걸림', 'net', {}], ['선수 다운', 'down', {}], ['긴 랠리', 'rally', { n: 14 }], ['세트 포인트', 'gamePoint', {}], ['매치 포인트', 'gamePoint', { match: true }],
      ['역전 기세', 'comeback', {}], ['리베로 커버', 'cover', {}], ['범실', 'miss', {}], ['세트 승리', 'setWin', {}]]],
    ['기타', [['공 바닥(약)', 'ground', 0.2], ['공 바닥(강)', 'ground', 1], ['득점', 'point', {}], ['기세', 'momentum', {}], ['타임아웃 휘슬', 'whistle', {}], ['세트 종료 휘슬', 'whistle', { long: true }], ['경기 종료', 'final', {}]]]
  ];
  var h = '';
  G.forEach(function (g, gi) { h += '<h2>' + g[0] + '</h2><div class="g">' + g[1].map(function (x, i) { return '<button data-g="' + gi + '" data-i="' + i + '">' + x[0] + '</button>'; }).join('') + '</div>'; });
  document.getElementById('b').innerHTML = h;
  document.addEventListener('click', function (ev) {
    var b = ev.target.closest('button'); if (!b) return;
    var x = G[b.dataset.g][1][b.dataset.i];
    if (x[1] === 'ground') CourtSfx.play('groundK', x[2]); else CourtSfx.play(x[1], x[2]);
  });
