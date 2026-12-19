// Visitor sandboxes: one visitor's claims and reset must not touch another's data or the shared data.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.LOG_REQUESTS = '0'; process.env.MAX_SANDBOXES_PER_DAY = '1000000000';   // the daily cap has its own test
delete process.env.AUTH_SECRET; delete process.env.TABLE;
const local = 'http://localhost:8000';
const up = await fetch(local).then(() => true, () => false);
process.env.DDB_ENDPOINT = up ? local : '';           // DynamoDB Local when it runs, else in-memory

const { handle } = await import('../src/app.js');
const call = async (sid, method, path, body) => JSON.parse((await handle(method, path, body, undefined, undefined, sid)).body);
const state = (sid) => call(sid, 'GET', '/api/state');
const units = (s) => s.lots.reduce((t, l) => t + l.available, 0);
const A = 'aaaaaaaa1111', B = 'bbbbbbbb2222';

test(`visitor sandboxes are isolated (${up ? 'DynamoDB Local' : 'in-memory'})`, async () => {
  await call(undefined, 'POST', '/api/seed', {}); await call(A, 'POST', '/api/seed', {}); await call(B, 'POST', '/api/seed', {});
  const start = units(await state(B));
  assert.equal((await call(A, 'POST', '/api/claim', { lot: 'L1', need: 'N1', qty: 7 })).ok, true);
  assert.equal(units(await state(A)), start - 7);
  assert.equal(units(await state(B)), start, 'B unchanged');
  assert.equal(units(await state(undefined)), start, 'shared data unchanged');
  assert.equal((await state(B)).claims.length, 0);
  await call(B, 'POST', '/api/seed', {});
  assert.equal(units(await state(A)), start - 7, "B's reset leaves A alone");
  await call(undefined, 'POST', '/api/seed', {});
  assert.equal(units(await state(A)), start - 7, 'a shared reset leaves A alone');
  for (const s of [A, B, undefined]) assert.equal((await state(s)).audit.ok, true);
});

test('a new visitor is given fresh data; a malformed sandbox id falls back to the shared data', async () => {
  const fresh = await state('cccccccc3333');
  assert.equal(fresh.lots.length, 4); assert.equal(fresh.audit.ok, true);
  assert.deepEqual((await state('../x y')).lots.length, 4);
});
