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
const { resetLeague, clearReplays } = require('../src/reset');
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

// 2) 초기화(규칙은 src/reset.js). 기본 선수를 못 찾으면 여기서 멈추고 파일은 그대로예요.
const { summary } = resetLeague(db);

// 3) 저장(임시 파일에 쓰고 바꿔치기) 후 경기 영상 삭제(백업에는 남아 있음)
fs.writeFileSync(file + '.tmp', JSON.stringify(db, null, 2));
fs.renameSync(file + '.tmp', file);
clearReplays(replayDir);

console.log('백업:', backup);
console.log(`지운 경기 ${summary.removedMatches}개, 거래 내역 ${summary.removedTx}개, 지운 선수 ${summary.removedAthletes.length}명(${summary.removedAthletes.join(', ') || '-'})`);
console.log(summary.players.map((p) => `${p.name}: 재화 ${p.currency}, 선수단 ${p.lineup.join(' / ')}`).join('\n'));
