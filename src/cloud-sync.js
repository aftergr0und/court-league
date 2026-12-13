'use strict';

// Supabase 백업 저장소: 리그 데이터(league.json 전체)를 Supabase 테이블의 한 줄에 글자 그대로 보관합니다.
// Render 무료 서버처럼 재시작하면 파일이 사라지는 곳에서 쓰려는 것입니다.
//  - 켤 때: Supabase에 있는 데이터를 내려받아 로컬 파일로 씁니다(그 뒤로는 평소처럼 파일로 동작).
//  - 저장할 때마다: 잠깐(기본 15초) 모았다가 최신 파일을 Supabase에 올립니다.
//  - 끌 때(SIGTERM): 남은 업로드를 끝내고 꺼집니다.
// 경기 영상(replays)은 올리지 않습니다. 파일이 없으면 서버가 시드로 똑같이 다시 만들어요.
//
// 필요한 테이블(Supabase SQL Editor에서 한 번 실행):
//   create table public.court_league (id text primary key, data text not null, updated_at timestamptz not null default now());
//   alter table public.court_league enable row level security;
//   grant select, insert, update on public.court_league to service_role;

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const TABLE = 'court_league';
const ROW_ID = 'league';
// 데이터가 커지면(경기 수천 개 → 수 MB) Supabase 무료 DB가 3초마다 큰 줄을 덮어쓰다 느려져서
// 읽기마저 statement timeout(57014)이 나고 서버가 켜지지 않았어요(12/13). 그래서
//  - gzip으로 줄여서(약 1/8) 올리고, 예전처럼 압축 안 된 데이터도 그대로 읽습니다.
//  - 올리는 간격을 넉넉히 두고(기본 15초), 내용이 같으면 올리지 않습니다.
//  - 켤 때 Supabase가 잠깐 응답이 없으면(5xx, 525, 연결 오류) 몇 번 다시 시도합니다.
const GZ_PREFIX = 'gz:';
const REQUEST_TIMEOUT_MS = 60000;

function encode(text) {
  return GZ_PREFIX + zlib.gzipSync(Buffer.from(text, 'utf8')).toString('base64');
}

function decode(stored) {
  if (typeof stored !== 'string' || !stored.startsWith(GZ_PREFIX)) return stored;
  return zlib.gunzipSync(Buffer.from(stored.slice(GZ_PREFIX.length), 'base64')).toString('utf8');
}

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
  // Cloudflare 오류 페이지(HTML)가 길게 찍히지 않도록 제목만 남깁니다.
  const title = /<title>([^<]*)<\/title>/i.exec(body);
  if (title) body = title[1].trim();
  else if (/^\s*</.test(body)) body = body.replace(/\s+/g, ' ').slice(0, 120);
  const err = new Error(`Supabase ${what} 실패 (${res.status}): ${body}`);
  err.status = res.status;
  throw err;
}

// 다시 시도해 볼 만한 오류인지: 연결 오류(status 없음), 408/429, 5xx(Cloudflare 52x 포함).
function retryable(e) {
  if (!e || e.status == null) return true;
  return e.status === 408 || e.status === 429 || e.status >= 500;
}

async function withRetry(fn, { attempts = 1, waitMs = [], log = console, what = '' } = {}) {
  for (let i = 1; ; i++) {
    try { return await fn(); } catch (e) {
      if (i >= attempts || !retryable(e)) throw e;
      const ms = waitMs[Math.min(i - 1, waitMs.length - 1)] || 0;
      log.error(`[Supabase] ${what} 실패(${i}/${attempts}), ${Math.round(ms / 1000)}초 뒤 다시 시도해요: ${e.message}`);
      await new Promise((r) => setTimeout(r, ms));
    }
  }
}

// 저장된 데이터 문자열(압축 풀린 JSON 글자)을 돌려줍니다. 아직 한 번도 올린 적이 없으면 null.
async function download(cfg) {
  const res = await fetch(`${cfg.url}/rest/v1/${cfg.table}?id=eq.${encodeURIComponent(cfg.rowId)}&select=data`, { headers: headers(cfg.key), signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  await check(res, '내려받기');
  const rows = await res.json();
  return rows.length ? decode(rows[0].data) : null;
}

async function upload(cfg, text) {
  const res = await fetch(`${cfg.url}/rest/v1/${cfg.table}?on_conflict=id`, {
    method: 'POST',
    headers: headers(cfg.key, { Prefer: 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ id: cfg.rowId, data: cfg.raw ? text : encode(text), updated_at: new Date().toISOString() }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  await check(res, '올리기');
}

// 켤 때 한 번: Supabase → 로컬 파일. 연결이 안 되면 서버를 켜지 않습니다(빈 리그로 켜져서 클라우드를 덮어쓰지 않도록).
// retry: 켤 때 Supabase가 잠깐 안 될 때 다시 시도하는 횟수와 간격(기본 약 2분 동안 6번).
async function restore(cfg, dataFile, { retry = { attempts: 6, waitMs: [5000, 10000, 20000, 30000, 40000] }, log = console } = {}) {
  const text = await withRetry(() => download(cfg), Object.assign({ log, what: '내려받기' }, retry));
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
function createUploader(cfg, dataFile, { delayMs = 15000, retryMs = 30000, log = console } = {}) {
  let timer = null;
  let running = null;
  let dirty = false;
  let lastSent = null; // 마지막으로 올린 내용(같으면 다시 올리지 않음)

  async function send() {
    const text = fs.readFileSync(dataFile, 'utf8');
    if (text === lastSent) return;
    await upload(cfg, text);
    lastSent = text;
  }

  async function runOnce() {
    dirty = false;
    try {
      await send();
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
        await send();
      }
    },
    get pending() { return dirty || !!timer || !!running; },
  };
}

module.exports = { configFromEnv, download, upload, restore, createUploader, encode, decode, TABLE, ROW_ID };
