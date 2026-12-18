// Found on real AWS: claim ids came from a per-process counter plus the time, so two Lambda instances could
// mint the same id and the second volunteer was told "yes" (as a duplicate) without getting anything.
// Ids must be unique across processes, so they are random.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DDB_ENDPOINT = ''; delete process.env.TABLE; delete process.env.AUTH_SECRET; process.env.LOG_REQUESTS = '0';

test('two separate instances answering in the same millisecond never reuse a claim id', async () => {
  const real = Date.now; Date.now = () => 1_800_000_000_000;
  try {
    const a = await import('../src/app.js?instance=a'), b = await import('../src/app.js?instance=b');
    await a.handle('POST', '/api/seed', {});
    for (const inst of [a, b]) await inst.handle('POST', '/api/claim', { volunteer: 'load', lot: 'L1', need: 'N1', qty: 1 });
    const ids = [a, b].map(async (i) => JSON.parse((await i.handle('GET', '/api/state')).body).claims.map((c) => c.id));
    const [x, y] = await Promise.all(ids);
    const all = [...x, ...y];
    assert.equal(all.length, 2);
    assert.equal(new Set(all).size, 2, `ids collide: ${all}`);
  } finally { Date.now = real; }
});
