// Needs DynamoDB Local: docker run -d -p 8000:8000 amazon/dynamodb-local -jar DynamoDBLocal.jar -inMemory
// Skipped automatically if it is not running, so `npm test` never hangs for someone without Docker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, resetTable as createTable, addLot, addNeed, claim, deliver, release, reassign, audit } from '../src/ledger-ddb.js';

const endpoint = process.env.DDB_ENDPOINT || 'http://localhost:8000';
const up = await fetch(endpoint).then(() => true, () => false);
const db = connect({ endpoint, table: 'kambali_test' });

test('200 volunteers at once for 50 blankets: exactly 50 win, the database never over-sells', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await createTable(db);
  await addLot(db, 'L1', 'GPREC', 'blanket', 50);
  await addNeed(db, 'N1', 'Shelter A', 'blanket', 500);
  const results = await Promise.all(Array.from({ length: 200 }, (_, i) => claim(db, `c${i}`, `v${i}`, 'L1', 'N1', 1)));
  const wins = results.filter((r) => r.ok).length;
  assert.equal(wins, 50);
  assert.ok(results.filter((r) => !r.ok).every((r) => /lot no longer/.test(r.reason)));
  const a = await audit(db);
  assert.ok(a.ok, a.problems.join('; ')); assert.equal(a.available, 0); assert.equal(a.claimed, 50);
});

test('two shelters and one lot: racing claims of 7 against 20 units never oversell, units conserved', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await createTable(db);
  await addLot(db, 'L1', 'P', 'jacket', 20); await addNeed(db, 'N1', 'A', 'jacket', 15); await addNeed(db, 'N2', 'B', 'jacket', 15);
  const rs = await Promise.all(Array.from({ length: 30 }, (_, i) => claim(db, `c${i}`, `v${i}`, 'L1', i % 2 ? 'N1' : 'N2', 7)));
  assert.equal(rs.filter((r) => r.ok).length, 2); // 7+7 fits in 20, a third 7 does not
  assert.ok((await audit(db)).ok);
});

test('release and deliver through the database keep the audit clean; a delivered claim cannot be released', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await createTable(db);
  await addLot(db, 'L1', 'P', 'blanket', 10); await addNeed(db, 'N1', 'S', 'blanket', 10);
  await claim(db, 'a', 'v', 'L1', 'N1', 4); await claim(db, 'b', 'v', 'L1', 'N1', 3);
  assert.equal((await release(db, 'a')).ok, true); assert.equal((await release(db, 'a')).ok, false);
  assert.equal((await deliver(db, 'b')).ok, true); assert.equal((await release(db, 'b')).ok, false);
  assert.ok((await audit(db)).ok);
});

test('reassign on DynamoDB moves a claim between shelters and the audit stays clean', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await createTable(db);
  await addLot(db, 'L1', 'P', 'blanket', 30); await addNeed(db, 'N1', 'A', 'blanket', 20); await addNeed(db, 'N2', 'B', 'blanket', 15);
  await claim(db, 'c1', 'v', 'L1', 'N1', 12);
  assert.equal((await reassign(db, 'c1', 'N2')).ok, true);
  assert.equal((await reassign(db, 'c1', 'N2')).ok, false);
  assert.ok((await audit(db)).ok);
});
