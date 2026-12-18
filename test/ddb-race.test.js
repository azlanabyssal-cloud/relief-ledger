// Needs DynamoDB Local: docker run -d -p 8000:8000 amazon/dynamodb-local -jar DynamoDBLocal.jar -inMemory
// Skipped automatically if it is not running, so `npm test` never hangs for someone without Docker.
import test from 'node:test';
import assert from 'node:assert/strict';
import { connect, resetTable as createTable, addLot, addNeed, claim, deliver, release, reassign, sweep, audit } from '../src/ledger-ddb.js';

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

test('expiry on DynamoDB: sweep hands back an expired claim and leaves a live one', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await createTable(db);
  await addLot(db, 'L1', 'P', 'blanket', 10); await addNeed(db, 'N1', 'S', 'blanket', 10);
  await claim(db, 'old', 'v', 'L1', 'N1', 3, 1000, 1000); await claim(db, 'fresh', 'v', 'L1', 'N1', 2, 1000, 100000);
  assert.deepEqual(await sweep(db, 5000), { released: 1 });
  assert.ok((await audit(db)).ok);
});

test('race: deliver, release and sweep fired at the same claim at once: exactly one wins, books balance', { skip: !up && 'DynamoDB Local not running' }, async () => {
  for (let round = 0; round < 15; round++) {
    await createTable(db);
    await addLot(db, 'L1', 'P', 'blanket', 10); await addNeed(db, 'N1', 'S', 'blanket', 10);
    await claim(db, 'c', 'v', 'L1', 'N1', 4, 0, 1);       // already expired, so sweep competes too
    const rs = await Promise.all([deliver(db, 'c'), release(db, 'c'), sweep(db, 10), deliver(db, 'c'), release(db, 'c')]);
    const winners = [rs[0].ok, rs[1].ok, rs[2].released === 1, rs[3].ok, rs[4].ok].filter(Boolean).length;
    assert.equal(winners, 1, `round ${round}: exactly one operation may win`);
    assert.ok((await audit(db)).ok, `round ${round}: audit`);
  }
});

test('race: redirecting the same claim to two shelters at once: only one redirect wins', { skip: !up && 'DynamoDB Local not running' }, async () => {
  for (let round = 0; round < 15; round++) {
    await createTable(db);
    await addLot(db, 'L1', 'P', 'blanket', 20); await addNeed(db, 'N1', 'A', 'blanket', 10); await addNeed(db, 'N2', 'B', 'blanket', 10); await addNeed(db, 'N3', 'C', 'blanket', 10);
    await claim(db, 'c', 'v', 'L1', 'N1', 5);
    const [a, b] = await Promise.all([reassign(db, 'c', 'N2', 'N1'), reassign(db, 'c', 'N3', 'N1')]);
    assert.equal([a.ok, b.ok].filter(Boolean).length, 1, `round ${round}`);
    assert.ok((await audit(db)).ok, `round ${round}: audit`);
  }
});

test('idempotent retry on DynamoDB: 50 concurrent identical requests with one claim id take stock exactly once', { skip: !up && 'DynamoDB Local not running' }, async () => {
  await createTable(db);
  await addLot(db, 'L1', 'P', 'blanket', 10); await addNeed(db, 'N1', 'S', 'blanket', 10);
  const rs = await Promise.all(Array.from({ length: 50 }, () => claim(db, 'same', 'v', 'L1', 'N1', 3)));
  assert.equal(rs.filter((r) => r.ok).length, 50, 'every copy of the request is told yes');
  const snap = await db.doc.send(new (await import('@aws-sdk/lib-dynamodb')).GetCommand({ TableName: db.table, Key: { pk: 'lot#L1' }, ConsistentRead: true }));
  assert.equal(snap.Item.available, 7, 'stock taken once');
  assert.ok((await audit(db)).ok);
});

test('race: redirecting a claim while it is delivered or released keeps every shelter counter right (found by the soak test)', { skip: !up && 'DynamoDB Local not running' }, async () => {
  for (let round = 0; round < 40; round++) {
    await createTable(db);
    await addLot(db, 'L1', 'P', 'blanket', 20); await addNeed(db, 'N1', 'A', 'blanket', 10); await addNeed(db, 'N2', 'B', 'blanket', 10); await addNeed(db, 'N3', 'C', 'blanket', 10);
    await claim(db, 'c', 'v', 'L1', 'N1', 4);
    await Promise.all([reassign(db, 'c', 'N2'), round % 2 ? release(db, 'c') : deliver(db, 'c'), reassign(db, 'c', 'N3')]);
    const a = await audit(db);
    assert.ok(a.ok, `round ${round}: ${a.problems.join('; ')}`);
  }
});

test('race: two coordinators redirect the same claim from the same shelter; exactly one wins, the other is told it is stale', { skip: !up && 'DynamoDB Local not running' }, async () => {
  for (let round = 0; round < 40; round++) {
    await createTable(db);
    await addLot(db, 'L1', 'P', 'blanket', 20); for (const n of ['N1', 'N2', 'N3']) await addNeed(db, n, n, 'blanket', 10);
    await claim(db, 'c', 'v', 'L1', 'N1', 4);
    const [a, b] = await Promise.all([reassign(db, 'c', 'N2', 'N1'), reassign(db, 'c', 'N3', 'N1')]);
    assert.equal([a, b].filter((r) => r.ok).length, 1, `round ${round}: exactly one redirect wins`);
    const loser = a.ok ? b : a; assert.equal(loser.stale, true, `round ${round}: loser is told the claim moved`);
    const au = await audit(db); assert.ok(au.ok, `round ${round}: ${au.problems.join('; ')}`);
  }
});
