// (12/14) 연출 시간표: 화면(public/court.js + cosmic-fx.js)과 똑같은 계산으로 슬로우·컷신·히트스탑을 넣은 경기 길이(ms)를 구해요.
//   서버는 이 값으로 경기 끝 시각(sim.endsAt)을 정해요. 그래서 중계 화면은 배속 없이 1배속으로 서버와 같은 박자로 재생돼요.
//   화면 코드를 그대로 쓰니 연출을 바꾸면 서버 시간표도 자동으로 같이 바뀌어요.
const fs = require('fs'), path = require('path'), vm = require('vm');
let lib = null;
function load() {
  if (lib) return lib;
  const win = {}; win.window = win;
  const ctx = vm.createContext(Object.assign(win, { Math, console, location: { search: '' } }));
  for (const f of ['court.js', 'cosmic-fx.js', 'cannon-fx.js', 'ocean-fx.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8'), ctx, { filename: f });
  lib = win.CourtReplay;
  return lib;
}
// 엔진 이벤트 → 연출 시간표 길이(ms). 계산에 실패하면 엔진 길이 그대로(예전 방식)로 돌아가요.
function presentationMs(events, durationMs) {
  try {
    const rp = new (load().Replay)(structuredClone(events)); // 화면 코드가 이벤트에 표시를 붙여서, 원본(중계로 보낼 이벤트)은 건드리지 않게 복사해요
    const ms = rp.presentationMs();
    if (Number.isFinite(ms) && ms >= durationMs) return ms;
  } catch (e) { console.error('presentationMs', e && e.message); }
  return durationMs;
}
module.exports = { presentationMs };
