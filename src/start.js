'use strict';

// 서버 실행 진입점(npm start). SUPABASE_URL, SUPABASE_SERVICE_KEY가 있으면 데이터를 Supabase에 보관하고,
// 없으면 예전과 똑같이 data/league.json 파일만 씁니다. (자세한 설명: src/cloud-sync.js, docs/render-supabase.md)

const path = require('node:path');
const { Store } = require('./store');
const cloud = require('./cloud-sync');
const { createApp, resolveAdminPassword } = require('./server');

async function main() {
  const dataFile = process.env.DATA_FILE || path.join(__dirname, '..', 'data', 'league.json');
  const cfg = cloud.configFromEnv();

  if (cfg) {
    const how = await cloud.restore(cfg, dataFile);
    console.log({
      restored: '[Supabase] 저장된 리그 데이터를 불러왔어요.',
      'uploaded-local': '[Supabase] 처음 연결이라 이 컴퓨터의 리그 데이터를 올렸어요.',
      empty: '[Supabase] 저장된 데이터가 없어 빈 리그로 시작해요.',
    }[how]);

    const uploader = cloud.createUploader(cfg, dataFile);
    const origSave = Store.prototype.save;
    Store.prototype.save = function () {
      const r = origSave.apply(this, arguments);
      if (path.resolve(this.file) === path.resolve(dataFile)) uploader.schedule();
      return r;
    };

    let stopping = false;
    const stop = async (sig) => {
      if (stopping) return;
      stopping = true;
      console.log(`[Supabase] ${sig}: 남은 저장을 마치고 끌게요.`);
      try { await uploader.flush(); } catch (e) { console.error(`[Supabase] 마지막 저장 실패: ${e.message}`); process.exit(1); }
      process.exit(0);
    };
    process.on('SIGTERM', () => stop('SIGTERM'));
    process.on('SIGINT', () => stop('SIGINT'));
  }

  // 아래는 src/server.js 맨 아래 실행 부분과 같습니다. 그쪽을 바꾸면 여기도 맞춰 주세요.
  const adminPassword = resolveAdminPassword(dataFile);
  const app = createApp({ dataFile, adminPassword, trustProxy: process.env.TRUST_PROXY === '1', noMatchPin: process.env.MATCH_PIN !== '1' });
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  app.server.listen(port, host, () => console.log(`코트 리그 서버가 켜졌어요: http://localhost:${port}  (관리자: /#admin)`));
}

main().catch((e) => {
  console.error(`서버를 켜지 못했어요: ${e.message}`);
  process.exit(1);
});
