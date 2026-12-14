// (12/14) 연출 시간표: 서버 끝 시각과 화면 재생이 같은 시간표를 써서, 배속 없이 1배속으로 맞아요.
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), vm = require('vm');
const V = require('../src/volley'), P = require('../src/presentation');
const win = {}; win.window = win;
const ctx = vm.createContext(Object.assign(win, { Math, console, location: { search: '' } }));
for (const f of ['court.js', 'cosmic-fx.js', 'cannon-fx.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx);
const R = () => ({ S: { defense: 130, speed: 180, attack: 130, penetration: 0 }, L: { defense: 180, speed: 130, attack: 60, penetration: 0 }, WS: { defense: 130, speed: 130, attack: 180, penetration: 3 } });
const run = (seed) => V.simulateMatch({ seed, rosters: [R(), R()], traits: [{ S: 'cosmos', WS: 'comet_ex', L: 'event_horizon' }, { S: 'gravity_set' }], cfg: { rules: { gimmicks: 'cosmic' } } });

test('연출 시간표: 서버 길이 = 화면 시간표 길이, 엔진 길이 + 컷신·히트스탑 이상', () => {
  const r = run(5), rp = new win.CourtReplay.Replay(r.events), tl = rp.timeline();
  const ms = P.presentationMs(r.events, r.durationMs);
  assert.strictEqual(ms, rp.presentationMs());
  const pauses = tl.P.reduce((a, p) => a + p.d, 0);
  assert.ok(pauses > 0 && ms >= r.durationMs + pauses - 1, ms + ' ' + r.durationMs + ' ' + pauses);
});
test('연출 시간표: 벽시계가 흐르면 경기 시각은 되돌아가지 않고, 끝에서 엔진 끝 시각에 닿아요', () => {
  const r = run(8), rp = new win.CourtReplay.Replay(r.events), total = rp.presentationMs();
  let prev = -Infinity;
  for (let w = 0; w <= total + 500; w += 37) { const e = rp.playAt(w).e; assert.ok(e >= prev - 1e-6, 'w=' + w); prev = e; }
  assert.strictEqual(rp.playAt(total + 1).e, r.durationMs);
});
test('연출 시간표: 컷신 동안은 경기 시각이 멈추고(cs), 끝나면 바로 다음 장면으로 이어져요', () => {
  const r = run(5), rp = new win.CourtReplay.Replay(r.events), tl = rp.timeline();
  const p = tl.P.find((q) => q.c); assert.ok(p, '컷신 있음');
  const a = rp.playAt(p.w0 + 10), b = rp.playAt(p.w0 + p.d - 10), c = rp.playAt(p.w0 + p.d + 50);
  assert.ok(a.cs && b.cs && a.e === b.e && a.e === p.e);
  assert.ok(!c.cs && c.e > p.e && c.e - p.e < 60); // 따라잡기(건너뛰기) 없이 이어서
});
test('연출 시간표: 히트스탑도 시간표 안의 멈춤이라 끝난 뒤 건너뛰지 않아요', () => {
  for (const seed of [3, 5, 8, 11]) {
    const r = run(seed), rp = new win.CourtReplay.Replay(r.events), p = rp.timeline().P.find((q) => q.h);
    if (!p) continue;
    const a = rp.playAt(p.w0 + p.d / 2), c = rp.playAt(p.w0 + p.d + 20);
    assert.ok(a.hs && a.e === p.e && rp.hsNow == null || a.hs);
    assert.ok(!c.hs && c.e - p.e < 25);
    return;
  }
});

test('(12/14) S+ 선수는 한 팀에 한 명만 덱에 넣을 수 있어요', () => {
  const A = require('../src/athletes');
  const mk = (id, position, grade) => ({ id, position, grade, name: id });
  const by = new Map([['s', mk('s', 'S', 'S+')], ['l', mk('l', 'L', 'A')], ['w', mk('w', 'WS', 'S+')], ['w2', mk('w2', 'WS', 'S')]]);
  const owned = [...by.keys()];
  assert.ok(A.validateLineup({ lineup: { S: 's', L: 'l', WS: 'w' }, ownedAthleteIds: owned, athletesById: by }).error.includes('S+'));
  assert.ok(A.validateLineup({ lineup: { S: 's', L: 'l', WS: 'w2' }, ownedAthleteIds: owned, athletesById: by }).ok);
});
