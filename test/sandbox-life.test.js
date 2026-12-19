// A visitor's data can vanish (24 h TTL) while the server still remembers them, and nobody may create
// sandboxes without limit: each one costs writes.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.LOG_REQUESTS = '0';
process.env.MAX_SANDBOXES_PER_DAY = '3';
const endpoint = 'http://localhost:8000';
const up = await fetch(endpoint).then(() => true, () => false);
if (up) { process.env.DDB_ENDPOINT = endpoint; process.env.TABLE = `life-${Date.now()}`; }
const { handle } = await import('../src/app.js');
const { connect, clearItems } = await import('../src/ledger-ddb.js');
const { scopeDb } = await import('../src/sandbox.js');
const { GetCommand } = await import('@aws-sdk/lib-dynamodb');
const call = async (sid, path = '/api/state', body) => JSON.parse((await handle(body ? 'POST' : 'GET', path, body, undefined, undefined, sid)).body);

test('expired visitor data is seeded again instead of showing an empty page', { skip: !up && 'DynamoDB Local not running' }, async () => {
  const sid = 'expiring0001';
  assert.equal((await call(sid)).lots.length, 4);
  const db = connect();
  const gen = (await scopeDb(db, sid).doc.send(new GetCommand({ TableName: db.table, Key: { pk: 'meta#gen' } }))).Item.gen;
  await clearItems(scopeDb(db, sid, gen));   // what TTL does
  assert.equal((await call(sid)).lots.length, 4);
});

test('the page shows what the scheduled audit last found', async () => {
  assert.equal((await call(undefined)).lastAudit, null);
  const { handler } = await import('../src/audit-job.js');
  await handler();
  const s = await call(undefined);
  assert.equal(s.lastAudit.broken, 0);
  assert.ok(s.lastAudit.ledgers >= 1);
});

test('past the daily limit a new visitor gets the shared ledger, and existing visitors keep theirs', async () => {
  const mine = 'limited00001';
  for (const s of [mine, 'limited00002', 'limited00003']) await call(s);
  await call(mine, '/api/claim', { lot: 'L1', need: 'N1', qty: 5 });
  const late = 'limited00009';
  assert.equal((await call(late)).lots.length, 4);
  await call(late, '/api/claim', { lot: 'L1', need: 'N1', qty: 2 });
  assert.equal((await call(undefined)).claims.length, 1);   // it landed in the shared ledger
  assert.equal((await call(mine)).claims.length, 1);
});
