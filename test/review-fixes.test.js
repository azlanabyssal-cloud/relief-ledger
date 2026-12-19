// Defects found by an adversarial review on 19 Dec. Each test failed before its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as mem from '../src/ledger.js';
import { Store } from '../src/store.js';
import * as ddb from '../src/ledger-ddb.js';
process.env.LOG_REQUESTS = '0';
const endpoint = 'http://localhost:8000';
const up = await fetch(endpoint).then(() => true, () => false);
const skip = !up && 'DynamoDB Local not running';

const engines = {
  memory: async () => { const s = new Store(); mem.addLot(s, 'L1', 'P', 'blanket', 60); mem.addNeed(s, 'N1', 'A', 'blanket', 50); mem.addNeed(s, 'N2', 'B', 'blanket', 50);
    return { claim: (...a) => mem.claim(s, ...a), release: (id) => mem.release(s, id), reassign: (...a) => mem.reassign(s, ...a), changeNeed: (...a) => mem.changeNeed(s, ...a), need: () => s.get('need#N1'), audit: () => mem.audit(s) }; },
  dynamodb: async () => { const db = ddb.connect({ endpoint, table: `fixes-${Date.now()}` }); await ddb.createTable(db); await ddb.addLot(db, 'L1', 'P', 'blanket', 60); await ddb.addNeed(db, 'N1', 'A', 'blanket', 50); await ddb.addNeed(db, 'N2', 'B', 'blanket', 50);
    return { claim: (...a) => ddb.claim(db, ...a), release: (id) => ddb.release(db, id), reassign: (...a) => ddb.reassign(db, ...a), changeNeed: (...a) => ddb.changeNeed(db, ...a), need: async () => (await ddb.snapshot(db)).find((i) => i.pk === 'need#N1'), audit: () => ddb.audit(db) }; },
};
for (const [name, make] of Object.entries(engines)) {
  for (const how of ['redirect', 'cancel']) {
    test(`a shelter that cut its request does not ask again after a ${how} (${name})`, { skip: name === 'dynamodb' && skip }, async () => {
      const e = await make();
      await e.claim('c1', 'v', 'L1', 'N1', 20);
      assert.equal((await e.changeNeed('N1', 5)).surplus, 15);
      assert.equal((how === 'redirect' ? await e.reassign('c1', 'N2') : await e.release('c1')).ok, true);
      const n = await e.need();
      assert.deepEqual([n.asked, n.claimed], [5, 0]);
      assert.equal((await e.audit()).ok, true);
      assert.equal((await e.claim('c2', 'v', 'L1', 'N1', 6)).ok, false);
      assert.equal((await e.claim('c3', 'v', 'L1', 'N1', 5)).ok, true);
    });
  }
}

test('an unknown path does not become a new metric', async () => {
  const { handle, setLogger } = await import('../src/app.js');
  let line; setLogger((l) => { line = JSON.parse(l); });
  await handle('GET', '/api/zzz-123');
  assert.equal(line.Route, 'other');
  assert.equal(line.path, '/api/zzz-123');
});

test('a throttled transaction is reported as busy, never as a false refusal', async () => {
  const items = { 'lot#L1': { type: 'blanket', available: 9 }, 'need#N1': { type: 'blanket', remaining: 9, claimed: 1 }, 'claim#c0': { id: 'c0', state: 'claimed', lotId: 'L1', needId: 'N1', qty: 1 } };
  const doc = { async send(cmd) {
    if (cmd.constructor.name === 'GetCommand') return { Item: items[cmd.input.Key.pk] };
    throw Object.assign(new Error('cancelled'), { name: 'TransactionCanceledException', CancellationReasons: [{ Code: 'ThrottlingError' }, { Code: 'None' }, { Code: 'None' }] });
  } };
  const db = { doc, table: 't' };
  assert.deepEqual(await ddb.claim(db, 'c1', 'v', 'L1', 'N1', 1), { ok: false, reason: 'busy, try again' });
  assert.deepEqual(await ddb.release(db, 'c0'), { ok: false, reason: 'busy, try again' });
});

test('30 expired claims on a cut request are all handed back in one sweep', { skip }, async () => {
  const db = ddb.connect({ endpoint, table: `fixes-sweep-${Date.now()}` }); await ddb.createTable(db);
  await ddb.addLot(db, 'L1', 'P', 'blanket', 60); await ddb.addNeed(db, 'N1', 'A', 'blanket', 50);
  for (let i = 0; i < 30; i++) await ddb.claim(db, `s${i}`, 'v', 'L1', 'N1', 1, 0, 1);
  await ddb.changeNeed(db, 'N1', 0);
  assert.equal((await ddb.sweep(db, 100)).released, 30);
  const n = (await ddb.snapshot(db)).find((i) => i.pk === 'need#N1');
  assert.deepEqual([n.asked, n.claimed], [0, 0]);
});
