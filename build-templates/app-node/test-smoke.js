'use strict';
// Smoke test for the {{NAME}} app — run by `npm test`.
// Starts the real server on a free port, checks /api/health,
// POSTs one note, checks it comes back in GET /api/notes,
// then stops the server. Exit 0 = pass, exit 1 = fail.
const { spawn } = require('node:child_process');
const http = require('node:http');

const PORT = 18711;

function get(path) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    }).on('error', reject);
  });
}

function post(path, obj) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(obj);
    const req = http.request({ host: '127.0.0.1', port: PORT, path, method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      let data = '';
      res.on('data', (c) => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function main() {
  const child = spawn(process.execPath, ['server.js'], {
    env: { ...process.env, PORT: String(PORT), DATA_DIR: require('node:path').join(__dirname, '.smoke-data') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const fail = (msg) => { console.error('SMOKE FAIL:', msg, '\nserver output:', out); child.kill('SIGKILL'); process.exit(1); };
  try {
    let health = null;
    for (let i = 0; i < 30; i++) {
      try { health = await get('/api/health'); break; } catch { await new Promise((r) => setTimeout(r, 500)); }
    }
    if (!health || health.status !== 200) fail('health check did not answer 200');
    const created = await post('/api/notes', { title: 'smoke-note', body: 'smoke' });
    if (created.status !== 201) fail(`POST /api/notes returned ${created.status}: ${created.body}`);
    const list = await get('/api/notes');
    if (list.status !== 200 || !list.body.includes('smoke-note')) fail('GET /api/notes did not contain the created note');
    const page = await get('/');
    if (page.status !== 200 || !page.body.includes('{{TITLE}}')) fail('GET / did not return the app page');
    console.log('smoke test passed: health 200, note created + listed, page 200');
  } catch (err) {
    fail(String(err.message || err));
  } finally {
    child.kill('SIGKILL');
  }
  process.exit(0);
}

main();
