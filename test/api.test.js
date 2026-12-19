// The API layer under hostile input: nothing here may crash the process, change stock, or return a 500.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
process.env.DDB_ENDPOINT = ''; delete process.env.TABLE;           // force the in-memory engine
const { handle } = await import('../src/app.js');
const post = (p, b) => handle('POST', p, b);
const parse = (r) => JSON.parse(r.body);

test('api: every malformed claim is a 400 and leaves stock untouched', async () => {
  await post('/api/seed', {});
  const before = JSON.stringify(parse(await handle('GET', '/api/state')).lots);
  const bads = [{}, { lot: 'L1' }, { lot: 'L1', need: 'N1' }, { lot: 'L1', need: 'N1', qty: '5' }, { lot: 'L1', need: 'N1', qty: 0 }, { lot: 'L1', need: 'N1', qty: -3 },
    { lot: 'L1', need: 'N1', qty: 1.5 }, { lot: 'L1', need: 'N1', qty: 1e12 }, { lot: 'L1', need: 'N1', qty: null }, { lot: ['L1'], need: 'N1', qty: 1 }, { lot: 'L1', need: { $gt: '' }, qty: 1 },
    { lot: 'L1', need: 'N1', qty: 1, volunteer: 'x'.repeat(41) }, { lot: 'L1', need: 'N1', qty: 1, volunteer: 5 }, { lot: "L1'; DROP", need: 'N1', qty: 1 }, { lot: '', need: 'N1', qty: 1 }];
  for (const b of bads) { const r = await post('/api/claim', b); assert.equal(r.code, 400, JSON.stringify(b)); }
  assert.equal(JSON.stringify(parse(await handle('GET', '/api/state')).lots), before);
});

test('api: non-object bodies, unknown routes and wrong methods never 500', async () => {
  for (const b of [null, 'str', 7, [1, 2], true]) assert.equal((await post('/api/claim', b)).code, 400);
  assert.equal((await handle('GET', '/api/nope')).code, 404);
  assert.equal((await post('/api/nope', {})).code, 404);
  assert.equal((await handle('DELETE', '/api/state')).code, 404);
  assert.equal((await handle('PUT', '/api/claim')).code, 404);
});

test('api: deliver, release, reassign and need changes validate their inputs', async () => {
  for (const [p, b] of [['/api/deliver', {}], ['/api/deliver', { claim: 5 }], ['/api/release', { claim: '' }], ['/api/reassign', { claim: 'c' }], ['/api/need', { need: 'N1' }], ['/api/need', { need: 'N1', asked: -1 }], ['/api/need', { need: 'N1', asked: 'ten' }]]) {
    assert.equal((await post(p, b)).code, 400, p + JSON.stringify(b));
  }
});

test('api: a script-tag volunteer name is rejected or stored as plain data, and the page escapes names', async () => {
  const r = await post('/api/claim', { volunteer: '<img src=x onerror=alert(1)>', lot: 'L1', need: 'N1', qty: 1 });
  assert.ok([200].includes(r.code));                      // allowed as data (<= 40 chars) ...
  const script = (await handle('GET', '/app.js')).body;    // ... so the page's script must escape it on output
  assert.match(script, /const esc = /);
  // every free-text value put into HTML goes through esc(); a bare one of these would run what a stranger typed
  for (const bare of ['${c.volunteer}', '${n.shelter}', '${l.point}', '${r.reason}', '${r.error}']) assert.ok(!script.includes(bare), `${bare} must go through esc()`);
});

test('server: bad JSON and oversized bodies get a 400 and the process keeps serving', async () => {
  const { spawn } = await import('node:child_process');
  const port = 39000 + Math.floor(Math.random() * 500);
  const env = { ...process.env, PORT: String(port) }; delete env.DDB_ENDPOINT; delete env.TABLE;
  const child = spawn('node', ['src/server.js'], { env, stdio: 'ignore' });
  try {
    const base = `http://127.0.0.1:${port}`;
    for (let i = 0; i < 40; i++) { try { await fetch(base + '/api/state'); break; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    const send = (body) => fetch(base + '/api/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body });
    assert.equal((await send('{not json')).status, 400);
    assert.equal((await send('')).status, 400);                         // empty body: claim needs fields
    assert.equal((await send('x'.repeat(200_000))).status, 400);        // over the 100 KB cap
    assert.equal((await send('[1,2,3]')).status, 400);
    assert.equal((await fetch(base + '/api/state')).status, 200);       // still alive
    assert.equal(child.exitCode, null);
  } finally { child.kill(); }
});
