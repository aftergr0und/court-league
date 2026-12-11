'use strict';
// 이 컴퓨터의 리그 데이터(data/league.json)를 Supabase에 올립니다. 기존 기록을 Render 서버로 옮길 때 한 번 씁니다.
//
//   npm run cloud-upload            → Supabase가 비어 있을 때만 올림
//   npm run cloud-upload -- --force → Supabase에 이미 있는 데이터를 이 파일로 덮어씀(되돌릴 수 없어요)
//
// SUPABASE_URL, SUPABASE_SERVICE_KEY는 badminton-league/.env 파일에 적어 두면 됩니다(.env는 GitHub에 올라가지 않아요).
const fs = require('node:fs');
const path = require('node:path');
const cloud = require('../src/cloud-sync');

async function main() {
  const cfg = cloud.configFromEnv();
  if (!cfg) throw new Error('.env에 SUPABASE_URL, SUPABASE_SERVICE_KEY를 넣어 주세요.');
  const file = path.resolve(process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'league.json'));
  const text = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(text);
  const existing = await cloud.download(cfg);
  if (existing != null && !process.argv.includes('--force')) {
    throw new Error('Supabase에 이미 데이터가 있어서 멈췄어요. 덮어쓰려면 --force를 붙여 주세요.');
  }
  await cloud.upload(cfg, text);
  console.log(`올렸어요: ${file} (${Math.round(text.length / 1024)}KB, 플레이어 ${(data.players || []).length}명, 경기 ${(data.matches || []).length}개)`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
