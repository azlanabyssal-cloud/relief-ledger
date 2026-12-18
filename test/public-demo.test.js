import test from 'node:test';
import assert from 'node:assert/strict';
import { handle, be } from '../src/app.js';

const post = async (p, b) => { const r = await handle('POST', p, b); return { code: r.code, ...JSON.parse(r.body) }; };

test('public demo: stress is refused and a future sweep time releases nothing', async () => {
  process.env.PUBLIC_DEMO = '1';
  try {
    await post('/api/seed', {});
    assert.equal((await post('/api/claim', { lot: 'L1', need: 'N1', qty: 2 })).ok, true);
    assert.equal(JSON.parse((await handle('GET', '/api/state')).body).publicDemo, true);
    assert.equal((await post('/api/stress', { volunteers: 5 })).code, 403);
    assert.deepEqual((await post('/api/sweep', { now: Date.now() + 1e10 })), { code: 200, released: 0 });
    assert.equal((await be.snapshot()).claims.length, 1);
  } finally { delete process.env.PUBLIC_DEMO; }
});
