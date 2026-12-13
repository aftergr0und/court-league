'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cloud = require('../src/cloud-sync');

// Supabase(PostgREST)의 court_league 테이블 흉내
function fakeSupabase({ failFirst = 0, failStatus = 525 } = {}) {
  let fails = failFirst;
  const rows = new Map();
  const calls = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, apikey: req.headers.apikey });
      if (fails > 0) { fails--; res.writeHead(failStatus, { 'Content-Type': 'text/html' }); return res.end('<!DOCTYPE html><html><head><title>525: SSL handshake failed</title></head><body>'+'x'.repeat(2000)+'</body></html>'); }
      if (req.headers.apikey !== 'k') { res.writeHead(401); return res.end('{"message":"bad key"}'); }
      const u = new URL(req.url, 'http://x');
      if (req.method === 'GET') {
        const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(rows.has(id) ? [{ data: rows.get(id) }] : []));
      }
      const row = JSON.parse(body);
      rows.set(row.id, row.data);
      res.writeHead(201); res.end();
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, rows, calls, url: `http://127.0.0.1:${server.address().port}` })));
}

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cl-cloud-')), 'league.json');

test('configFromEnv: 둘 다 없으면 null, 하나만 있으면 오류', () => {
  assert.equal(cloud.configFromEnv({}), null);
  assert.throws(() => cloud.configFromEnv({ SUPABASE_URL: 'https://a.supabase.co' }));
  assert.equal(cloud.configFromEnv({ SUPABASE_URL: 'https://a.supabase.co/', SUPABASE_SERVICE_KEY: 'k' }).url, 'https://a.supabase.co');
});

test('restore: 클라우드에 있으면 로컬 파일로 내려받는다', async () => {
  const fake = await fakeSupabase();
  try {
    const cfg = { url: fake.url, key: 'k', table: 'court_league', rowId: 'league' };
    fake.rows.set('league', '{"players":[{"id":"p1"}]}');
    const f = tmpFile();
    assert.equal(await cloud.restore(cfg, f), 'restored');
    assert.equal(fs.readFileSync(f, 'utf8'), '{"players":[{"id":"p1"}]}');
  } finally { fake.server.close(); }
});

test('restore: 클라우드가 비었으면 로컬 데이터를 올리고, 둘 다 없으면 빈 리그', async () => {
  const fake = await fakeSupabase();
  try {
    const cfg = { url: fake.url, key: 'k', table: 'court_league', rowId: 'league' };
    assert.equal(await cloud.restore(cfg, tmpFile()), 'empty');
    const f = tmpFile();
    fs.writeFileSync(f, '{"players":[]}');
    assert.equal(await cloud.restore(cfg, f), 'uploaded-local');
    assert.equal(cloud.decode(fake.rows.get('league')), '{"players":[]}');
    assert.ok(fake.rows.get('league').startsWith('gz:'));
  } finally { fake.server.close(); }
});

test('restore: 연결 오류면 멈추고 로컬 파일을 건드리지 않는다', async () => {
  const fake = await fakeSupabase();
  try {
    const f = tmpFile();
    fs.writeFileSync(f, '{"keep":1}');
    await assert.rejects(cloud.restore({ url: fake.url, key: 'wrong', table: 'court_league', rowId: 'league' }, f), /401/);
    assert.equal(fs.readFileSync(f, 'utf8'), '{"keep":1}');
  } finally { fake.server.close(); }
});

test('uploader: 여러 번 저장해도 모아서 한 번 올리고, flush는 남은 변경을 바로 올린다', async () => {
  const fake = await fakeSupabase();
  try {
    const cfg = { url: fake.url, key: 'k', table: 'court_league', rowId: 'league' };
    const f = tmpFile();
    const up = cloud.createUploader(cfg, f, { delayMs: 50 });
    for (let i = 1; i <= 5; i++) { fs.writeFileSync(f, `{"n":${i}}`); up.schedule(); }
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(fake.calls.filter((c) => c.method === 'POST').length, 1);
    assert.equal(cloud.decode(fake.rows.get('league')), '{"n":5}');

    fs.writeFileSync(f, '{"n":6}'); up.schedule();
    await up.flush();
    assert.equal(cloud.decode(fake.rows.get('league')), '{"n":6}');
    assert.equal(up.pending, false);
  } finally { fake.server.close(); }
});

test('restore: 예전처럼 압축 안 된 데이터도 그대로 읽는다', async () => {
  const fake = await fakeSupabase();
  try {
    const cfg = { url: fake.url, key: 'k', table: 'court_league', rowId: 'league' };
    fake.rows.set('league', '{"old":true}');
    assert.equal(await cloud.download(cfg), '{"old":true}');
    fake.rows.set('league', cloud.encode('{"new":true}'));
    assert.equal(await cloud.download(cfg), '{"new":true}');
  } finally { fake.server.close(); }
});

test('restore: Supabase가 잠깐 525/5xx면 다시 시도해서 켜진다, 오류 HTML은 제목만 남긴다', async () => {
  const fake = await fakeSupabase({ failFirst: 2 });
  try {
    const cfg = { url: fake.url, key: 'k', table: 'court_league', rowId: 'league' };
    fake.rows.set('league', cloud.encode('{"players":[]}'));
    const logs = [];
    const f = tmpFile();
    assert.equal(await cloud.restore(cfg, f, { retry: { attempts: 3, waitMs: [1] }, log: { error: (m) => logs.push(m) } }), 'restored');
    assert.equal(fs.readFileSync(f, 'utf8'), '{"players":[]}');
    assert.equal(logs.length, 2);
    assert.match(logs[0], /525: SSL handshake failed/);
    assert.ok(logs[0].length < 200);
  } finally { fake.server.close(); }
});

test('restore: 계속 실패하면 정해진 횟수 뒤 멈춘다(로컬 파일 그대로)', async () => {
  const fake = await fakeSupabase({ failFirst: 10, failStatus: 504 });
  try {
    const f = tmpFile();
    fs.writeFileSync(f, '{"keep":1}');
    const cfg = { url: fake.url, key: 'k', table: 'court_league', rowId: 'league' };
    await assert.rejects(cloud.restore(cfg, f, { retry: { attempts: 3, waitMs: [1] }, log: { error() {} } }), /504/);
    assert.equal(fake.calls.length, 3);
    assert.equal(fs.readFileSync(f, 'utf8'), '{"keep":1}');
  } finally { fake.server.close(); }
});

test('uploader: 내용이 그대로면 다시 올리지 않는다', async () => {
  const fake = await fakeSupabase();
  try {
    const cfg = { url: fake.url, key: 'k', table: 'court_league', rowId: 'league' };
    const f = tmpFile();
    const up = cloud.createUploader(cfg, f, { delayMs: 10 });
    fs.writeFileSync(f, '{"n":1}'); up.schedule(); await up.flush();
    up.schedule(); await up.flush();
    assert.equal(fake.calls.filter((c) => c.method === 'POST').length, 1);
  } finally { fake.server.close(); }
});
