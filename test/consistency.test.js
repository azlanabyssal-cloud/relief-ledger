// Reading while writing: the page must never report broken books that are not broken, and one visitor's
// read must not touch anyone else's items.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, resetTable, addLot, addNeed, claim, release, inspect, snapshot } from '../src/ledger-ddb.js';
import { scopeDb } from '../src/sandbox.js';
const endpoint = 'http://localhost:8000';
const up = await fetch(endpoint).then(() => true, () => false);
const db = connect({ endpoint, table: 'kambali_consistency' });

test('reads taken during claims and releases always balance', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await resetTable(db);
  await addLot(db, 'L1', 'P', 'blanket', 1000); await addNeed(db, 'N1', 'S', 'blanket', 1000);
  let stop = false;
  const writers = Array.from({ length: 10 }, async (_, w) => { for (let i = 0; !stop; i++) { await claim(db, `c${w}-${i}`, 'v', 'L1', 'N1', 1); if (i % 2) await release(db, `c${w}-${i}`); } });
  for (let i = 0; i < 100; i++) assert.deepEqual((await inspect(db)).audit.problems, []);
  stop = true; await Promise.all(writers);
});

test('one space never sees another space, or another generation', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await resetTable(db);
  const a = scopeDb(db, 'aaaaaaaa'), b = scopeDb(db, 'bbbbbbbb'), a2 = scopeDb(db, 'aaaaaaaa', 'g2');
  await addLot(a, 'L1', 'P', 'blanket', 5); await addLot(b, 'L9', 'P', 'blanket', 7); await addLot(a2, 'L2', 'P', 'blanket', 9);
  assert.deepEqual((await snapshot(a)).map((i) => i.pk), ['lot#L1']);
  assert.deepEqual((await snapshot(a2)).map((i) => i.pk), ['lot#L2']);
  assert.deepEqual((await snapshot(db)).map((i) => i.pk), []);
});
