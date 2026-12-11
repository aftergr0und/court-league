'use strict';

// Supabase 백업 저장소: 리그 데이터(league.json 전체)를 Supabase 테이블의 한 줄에 글자 그대로 보관합니다.
// Render 무료 서버처럼 재시작하면 파일이 사라지는 곳에서 쓰려는 것입니다.
//  - 켤 때: Supabase에 있는 데이터를 내려받아 로컬 파일로 씁니다(그 뒤로는 평소처럼 파일로 동작).
//  - 저장할 때마다: 잠깐(기본 3초) 모았다가 최신 파일을 Supabase에 올립니다.
//  - 끌 때(SIGTERM): 남은 업로드를 끝내고 꺼집니다.
// 경기 영상(replays)은 올리지 않습니다. 파일이 없으면 서버가 시드로 똑같이 다시 만들어요.
//
// 필요한 테이블(Supabase SQL Editor에서 한 번 실행):
//   create table public.court_league (id text primary key, data text not null, updated_at timestamptz not null default now());
//   alter table public.court_league enable row level security;
//   grant select, insert, update on public.court_league to service_role;

const fs = require('node:fs');
const path = require('node:path');

const TABLE = 'court_league';
const ROW_ID = 'league';

function configFromEnv(env = process.env) {
  const url = (env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const key = (env.SUPABASE_SERVICE_KEY || '').trim();
  if (!url && !key) return null;
  if (!url || !key) throw new Error('SUPABASE_URL과 SUPABASE_SERVICE_KEY를 둘 다 넣어 주세요.');
  return { url, key, table: env.SUPABASE_TABLE || TABLE, rowId: env.SUPABASE_ROW_ID || ROW_ID };
}

function headers(key, extra) {
  const h = Object.assign({ apikey: key, 'Content-Type': 'application/json' }, extra);
  // 예전 형식 키(JWT, eyJ...)는 Authorization에도 넣어야 하고, 새 형식 키(sb_secret_...)는 apikey만 씁니다.
  if (key.startsWith('eyJ')) h.Authorization = `Bearer ${key}`;
  return h;
}

async function check(res, what) {
  if (res.ok) return;
  let body = '';
  try { body = (await res.text()).slice(0, 300); } catch (e) { /* 무시 */ }
  throw new Error(`Supabase ${what} 실패 (${res.status}): ${body}`);
}

// 저장된 데이터 문자열을 돌려줍니다. 아직 한 번도 올린 적이 없으면 null.
async function download(cfg) {
  const res = await fetch(`${cfg.url}/rest/v1/${cfg.table}?id=eq.${encodeURIComponent(cfg.rowId)}&select=data`, { headers: headers(cfg.key) });
  await check(res, '내려받기');
  const rows = await res.json();
  return rows.length ? rows[0].data : null;
}

async function upload(cfg, text) {
  const res = await fetch(`${cfg.url}/rest/v1/${cfg.table}?on_conflict=id`, {
    method: 'POST',
    headers: headers(cfg.key, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ id: cfg.rowId, data: text, updated_at: new Date().toISOString() }),
  });
  await check(res, '올리기');
}

// 켤 때 한 번: Supabase → 로컬 파일. 연결이 안 되면 서버를 켜지 않습니다(빈 리그로 켜져서 클라우드를 덮어쓰지 않도록).
async function restore(cfg, dataFile) {
  const text = await download(cfg);
  if (text == null) {
    if (fs.existsSync(dataFile)) {
      await upload(cfg, fs.readFileSync(dataFile, 'utf8'));
      return 'uploaded-local';
    }
    return 'empty';
  }
  JSON.parse(text); // 깨진 데이터면 여기서 멈춥니다.
  fs.mkdirSync(path.dirname(dataFile), { recursive: true });
  const tmp = dataFile + '.tmp';
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, dataFile);
  return 'restored';
}

// 저장이 일어날 때마다 schedule()을 부르면, delayMs 동안 모았다가 파일 내용을 올립니다.
// 올리는 도중 또 저장되면 끝난 뒤 한 번 더 올리고, 실패하면 잠시 뒤 다시 시도합니다.
function createUploader(cfg, dataFile, { delayMs = 3000, retryMs = 10000, log = console } = {}) {
  let timer = null;
  let running = null;
  let dirty = false;

  async function runOnce() {
    dirty = false;
    try {
      await upload(cfg, fs.readFileSync(dataFile, 'utf8'));
    } catch (e) {
      dirty = true;
      log.error(`[Supabase] 저장 실패, ${Math.round(retryMs / 1000)}초 뒤 다시 시도해요: ${e.message}`);
      arm(retryMs);
    }
  }

  function arm(ms) {
    if (timer) return;
    timer = setTimeout(() => { timer = null; kick(); }, ms);
    if (timer.unref) timer.unref();
  }

  function kick() {
    if (running) { dirty = true; return running; }
    running = runOnce().finally(() => {
      running = null;
      if (dirty && !timer) arm(delayMs);
    });
    return running;
  }

  return {
    schedule() { dirty = true; arm(delayMs); },
    // 남은 변경을 지금 바로 올립니다(끌 때 사용).
    async flush() {
      if (timer) { clearTimeout(timer); timer = null; }
      if (running) await running;
      if (dirty) {
        dirty = false;
        await upload(cfg, fs.readFileSync(dataFile, 'utf8'));
      }
    },
    get pending() { return dirty || !!timer || !!running; },
  };
}

module.exports = { configFromEnv, download, upload, restore, createUploader, TABLE, ROW_ID };
