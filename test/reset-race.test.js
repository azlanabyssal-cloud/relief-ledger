// Reset must never mix old claims with new stock, even while claims are in flight.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.LOG_REQUESTS = '0'; process.env.MAX_SANDBOXES_PER_DAY = '1000000000';   // the daily cap has its own test delete process.env.AUTH_SECRET; delete process.env.TABLE;
const local = 'http://localhost:8000';
const up = await fetch(local).then(() => true, () => false);
process.env.DDB_ENDPOINT = up ? local : '';

const { handle } = await import('../src/app.js');
const call = async (sid, method, path, body) => JSON.parse((await handle(method, path, body, undefined, undefined, sid)).body);
const rid = () => `r${Math.random().toString(36).slice(2, 10)}abcdefgh`;
const claim = (s) => call(s, 'POST', '/api/claim', { lot: 'L1', need: 'N1', qty: 3 });

for (const [name, sid] of [['a visitor sandbox', rid], ['the shared data', () => undefined]]) {
  test(`reset while claims are in flight keeps the books right: ${name}`, async () => {
    for (let round = 0; round < 10; round++) {
      const s = sid(); await call(s, 'POST', '/api/seed', {});
      await Promise.all([claim(s), claim(s), call(s, 'POST', '/api/seed', {}), claim(s), claim(s), claim(s), call(s, 'GET', '/api/state'), claim(s)]);
      const st = await call(s, 'GET', '/api/state');
      assert.deepEqual(st.audit.problems, [], `round ${round}`);
      assert.equal(st.lots.length, 4);
    }
  });
}

test('a first visit with many requests at once is seeded exactly once', async () => {
  for (let round = 0; round < 10; round++) {
    const s = rid();
    const rs = await Promise.all([call(s, 'GET', '/api/state'), claim(s), call(s, 'GET', '/api/state'), claim(s)]);
    const st = await call(s, 'GET', '/api/state');
    assert.equal(st.audit.ok, true, `round ${round}`);
    assert.equal(st.claims.length, [rs[1], rs[3]].filter((r) => r.ok).length, 'no accepted claim is lost');
  }
});
