'use strict';
// 리그 기록 초기화(계정 유지). 서버를 끈 상태에서 실행하세요(켜 둔 서버는 메모리의 예전 데이터로 다시 덮어씁니다).
//
//   node scripts/reset-records.js            → data/league.json 초기화(먼저 data/backup-<시각>/ 에 전체 백업)
//   node scripts/reset-records.js <파일>     → 그 파일을 초기화(테스트용, 백업 폴더는 그 파일 옆에 생김)
//
// 남기는 것: 플레이어 계정(이름·PIN·자동 수락·활성 여부), 로그인 세션, 관리자 비밀번호, 예전 시장 매물 목록(가격·특성·성격 그대로),
//           S급 캐릭터 풀(db.legends)
// 지우는 것: 경기 기록(ELO·전적·챔피언 기록은 경기에서 계산되므로 함께 초기화), 경기 영상, 재화 거래 내역
// 되돌리는 것: 재화 → 처음 지급액, 선수단 → 계정을 만들 때 받은 기본 선수 3명(레벨 progression.START_LEVEL=10, 경험치 0),
//             팀 전술 → 균형형,
//             기본 선수 → C급 + 1스텝 특성, 상점 상태(player.shop) 초기화,
//             시장·상점에서 산 선수와 방출한 선수 → 삭제하고 예전 시장 매물은 다시 '판매 중'으로
const fs = require('fs');
const path = require('path');
const cfg = require('../src/config');
const progression = require('../src/progression');
const athletesLib = require('../src/athletes');
const { migrateToCurrent } = require('../src/migrate');

const file = path.resolve(process.argv[2] || path.join(__dirname, '..', 'data', 'league.json'));
const dir = path.dirname(file);
// 데이터 버전을 먼저 최신으로 맞춰 둬요(서버가 다시 열 때 또 바꾸지 않도록).
const db = migrateToCurrent(JSON.parse(fs.readFileSync(file, 'utf8')));

// 1) 전체 백업(데이터 파일 + 경기 영상)
const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const backup = path.join(dir, 'backup-' + stamp);
fs.mkdirSync(backup, { recursive: true });
fs.copyFileSync(file, path.join(backup, path.basename(file)));
const replayDir = path.join(dir, 'replays');
if (fs.existsSync(replayDir)) fs.cpSync(replayDir, path.join(backup, 'replays'), { recursive: true });

// 2) 시장·상점에서 산 선수와 그 매물(예전 시장 매물은 다시 '판매 중'으로, 상점 구매·방출한 선수는 전부 삭제)
const market = Array.isArray(db.market) ? db.market : [];
const boughtIds = new Set(market.map((l) => l.athleteId).filter(Boolean));
for (const a of db.athletes) if (a.traitSeed || a.origin === 'shop') boughtIds.add(a.id);
for (const l of market) {
  if (l.status === 'sold') {
    l.status = 'on_sale';
    delete l.soldTo; delete l.soldAt; delete l.athleteId;
    l.updatedAt = Date.now();
  }
}

// 3) 플레이어별 기본 선수 3명(계정을 만들 때 받은 선수: 시장에서 산 선수가 아니고, 포지션마다 가장 먼저 만들어진 선수)
const POS = ['S', 'L', 'WS'];
const keep = new Set();
const report = [];
for (const p of db.players) {
  const mine = db.athletes
    .filter((a) => (a.ownerId === p.id || a.releasedFrom === p.id) && !boughtIds.has(a.id)) // 덱에서 빠져 방출된 기본 선수도 되살려요
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const lineup = {};
  for (const pos of POS) {
    const a = mine.find((x) => x.position === pos);
    if (!a) throw new Error(`${p.name}: 기본 ${pos} 선수를 찾지 못했어요. 초기화를 멈춥니다(파일은 바뀌지 않았어요).`);
    a.level = progression.START_LEVEL; a.exp = 0;
    // v15: 기본 선수는 C급 + 그 포지션 1스텝 특성(선수 ID 해시). 방출 표시는 지우고 다시 내 선수로.
    a.grade = 'C'; a.traitKey = athletesLib.starterTraitKey(a.id, pos);
    a.ownerId = p.id; delete a.releasedAt; delete a.releasedFrom;
    keep.add(a.id);
    lineup[pos] = a.id;
  }
  p.lineup = lineup;
  p.ownedAthleteIds = [lineup.S, lineup.L, lineup.WS];
  p.currency = cfg.ECONOMY.startCurrency;
  delete p.tactic;
  delete p.shop; // 상점 상태(새로고침 횟수·산 슬롯) 초기화
  report.push(`${p.name}: 재화 ${p.currency}, 선수단 ${POS.map((k) => db.athletes.find((a) => a.id === lineup[k]).name).join(' / ')}`);
}
const removed = db.athletes.filter((a) => !keep.has(a.id)).map((a) => a.name);
db.athletes = db.athletes.filter((a) => keep.has(a.id));

// 4) 경기·거래 기록
const nMatches = (db.matches || []).length, nTx = (db.transactions || []).length;
db.matches = [];
db.transactions = [];

// 5) 저장(임시 파일에 쓰고 바꿔치기) 후 경기 영상 삭제(백업에는 남아 있음)
fs.writeFileSync(file + '.tmp', JSON.stringify(db, null, 2));
fs.renameSync(file + '.tmp', file);
if (fs.existsSync(replayDir)) for (const f of fs.readdirSync(replayDir)) if (f.endsWith('.json')) fs.unlinkSync(path.join(replayDir, f));

console.log('백업:', backup);
console.log(`지운 경기 ${nMatches}개, 거래 내역 ${nTx}개, 시장에서 산 선수 ${removed.length}명(${removed.join(', ') || '-'})`);
console.log(report.join('\n'));
