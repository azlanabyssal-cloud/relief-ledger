// Donations, new shelters, "picked up", and a drive too big for one consistent read. Both engines.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as mem from '../src/ledger.js';
import { Store } from '../src/store.js';
import * as ddb from '../src/ledger-ddb.js';
process.env.LOG_REQUESTS = '0';
const endpoint = 'http://localhost:8000';
const up = await fetch(endpoint).then(() => true, () => false);
const skip = !up && 'DynamoDB Local not running';

const methods = ['claim', 'confirm', 'pickup', 'deliver', 'release', 'reassign', 'receive', 'addShelter', 'changeNeed', 'sweep', 'audit'];
const engines = {
  memory: async () => { const s = new Store(); mem.addLot(s, 'L1', 'GPREC', 'blanket', 60); mem.addNeed(s, 'N1', 'A', 'blanket', 50);
    return { ...Object.fromEntries(methods.map((m) => [m, async (...a) => mem[m](s, ...a)])), get: async (k) => s.get(k) }; },
  dynamodb: async () => { const db = ddb.connect({ endpoint, table: `feat-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }); await ddb.createTable(db);
    await ddb.addLot(db, 'L1', 'GPREC', 'blanket', 60); await ddb.addNeed(db, 'N1', 'A', 'blanket', 50);
    return { ...Object.fromEntries(methods.map((m) => [m, (...a) => ddb[m](db, ...a)])), get: async (k) => (await ddb.snapshot(db)).find((i) => i.pk === k) }; },
};

for (const [name, make] of Object.entries(engines)) {
  const opts = { skip: name === 'dynamodb' && skip };

  test(`a timer never takes back what is already in someone's hands (${name})`, opts, async () => {
    const e = await make();
    await e.claim('promised', 'a', 'L1', 'N1', 10, 0, 1); await e.claim('inhand', 'b', 'L1', 'N1', 10, 0, 1);
    assert.equal((await e.pickup('inhand')).ok, true);
    assert.equal((await e.pickup('inhand')).duplicate, true);
    assert.equal((await e.sweep(1000)).released, 1);
    assert.equal((await e.get('claim#inhand')).state, 'picked');
    assert.equal((await e.get('lot#L1')).available, 50);
    const a = await e.audit(); assert.deepEqual([a.ok, a.claimed], [true, 10]);
    assert.equal((await e.deliver('inhand')).ok, true);
    assert.equal((await e.pickup('inhand')).ok, false);
    assert.equal((await e.release('inhand')).ok, false);
    assert.equal((await e.audit()).ok, true);
  });

  test(`a picked load can still be redirected or brought back (${name})`, opts, async () => {
    const e = await make();
    await e.addShelter('N2', 'B', 'blanket', 20, 3, 'Kallur');
    await e.claim('c1', 'a', 'L1', 'N1', 10); await e.pickup('c1');
    assert.equal((await e.reassign('c1', 'N2')).ok, true);
    assert.equal((await e.get('claim#c1')).state, 'picked');
    assert.equal((await e.release('c1')).ok, true);
    assert.equal((await e.get('lot#L1')).available, 60);
    assert.equal((await e.audit()).ok, true);
  });

  test(`a donation counts once however often it is sent (${name})`, opts, async () => {
    const e = await make();
    const sent = await Promise.all(Array.from({ length: 20 }, () => e.receive('g1', 'GPREC', 'blanket', 25)));
    assert.ok(sent.some((r) => r.ok), JSON.stringify(sent[0]));
    assert.equal((await e.get('lot#L1')).total, 85);
    assert.equal((await e.receive('g1', 'GPREC', 'blanket', 99)).ok, false);
    const fresh = await e.receive('g2', 'Nandyal Road', 'jacket', 5);
    assert.equal(fresh.ok, true);
    assert.equal((await e.get(`lot#${fresh.lot}`)).available, 5);
    assert.equal((await e.receive('g3', 'GPREC', 'tent', 5)).ok, false);
    assert.equal((await e.receive('g4', 'GPREC', 'blanket', 0)).ok, false);
    const a = await e.audit(); assert.deepEqual([a.ok, a.lotTotal], [true, 90]);
  });

  test(`a new shelter can be claimed for, and there is a limit (${name})`, opts, async () => {
    const e = await make();
    assert.equal((await e.addShelter('N2', 'B', 'blanket', 7, 4, 'Kallur')).ok, true);
    assert.equal((await e.addShelter('N2', 'B', 'blanket', 7, 4, 'Kallur')).duplicate, true);
    assert.equal((await e.addShelter('N2', 'Other', 'blanket', 7, 4, 'Kallur')).ok, false);
    assert.equal((await e.claim('c1', 'a', 'L1', 'N2', 8)).ok, false);
    assert.equal((await e.claim('c2', 'a', 'L1', 'N2', 7)).ok, true);
    for (let i = 3; i <= 20; i++) assert.equal((await e.addShelter(`N${i}`, 'x', 'jacket', 1, 1, 'Kallur')).ok, true);
    assert.equal((await e.addShelter('N21', 'x', 'jacket', 1, 1, 'Kallur')).ok, false);
    assert.equal((await e.audit()).ok, true);
  });
}

test('150 collection points and 90 shelters still give one checked picture', { skip }, async () => {
  const db = ddb.connect({ endpoint, table: `big-${Date.now()}` }); await ddb.createTable(db);
  for (let i = 0; i < 150; i++) await ddb.addLot(db, `L${i}`, `P${i}`, 'blanket', 2);
  for (let i = 0; i < 90; i++) await ddb.addNeed(db, `N${i}`, `S${i}`, 'blanket', 2);
  await ddb.claim(db, 'c1', 'v', 'L149', 'N89', 2);
  const a = await ddb.audit(db);
  assert.deepEqual([a.ok, a.lotTotal, a.claimed], [true, 300, 2]);
});

test('the page and its script are both served', async () => {
  const { handle } = await import('../src/app.js');
  const page = await handle('GET', '/'), script = await handle('GET', '/app.js');
  assert.match(page.body, /<script src="\/app\.js"><\/script>/);
  assert.equal(script.code, 200); assert.match(script.type, /javascript/); new Function(script.body);
});

test('the API takes a donation and a new shelter, and refuses bad ones', async () => {
  const { handle } = await import('../src/app.js');
  const sid = `feat${Date.now().toString(36)}00000000`.slice(0, 24);
  const call = async (path, body) => { const r = await handle(body ? 'POST' : 'GET', path, body, undefined, undefined, sid); return { code: r.code, ...JSON.parse(r.body) }; };
  const before = (await call('/api/state')).audit.lotTotal;
  assert.equal((await call('/api/receive', { point: 'Kallur', type: 'blanket', qty: 12 })).ok, true);
  assert.equal((await call('/api/shelter', { shelter: 'Bus depot night shelter', type: 'blanket', asked: 8, priority: 5, place: 'Bus stand' })).ok, true);
  for (const bad of [{ point: 'Mars', type: 'blanket', qty: 1 }, { point: 'Kallur', type: 'blanket', qty: 1001 }, { point: '__proto__', type: 'blanket', qty: 1 }]) assert.equal((await call('/api/receive', bad)).code, 400);
  assert.equal((await call('/api/shelter', { shelter: ' ', type: 'blanket', asked: 1, priority: 1, place: 'Kallur' })).code, 400);
  const s = await call('/api/state');
  assert.equal(s.audit.lotTotal, before + 12);
  const added = s.needs.find((n) => n.shelter === 'Bus depot night shelter');
  assert.ok(s.where.needs[added.id].lat);
  const plan = await call('/api/plan');
  assert.ok(plan.plan.moves.some((m) => m.need === added.id), 'the planner sends units to the new shelter');
});

// Races made deterministic: `act` runs right after the engine's first matching read, before its write.
const between = (db, matches, act) => { let done = false; return { ...db, doc: { send: async (cmd) => { const r = await db.doc.send(cmd); if (!done && matches(cmd)) { done = true; await act(); } return r; } } }; };
const small = async (asked) => { const db = ddb.connect({ endpoint, table: `race-${Date.now()}-${asked}` }); await ddb.createTable(db);
  await ddb.addLot(db, 'L1', 'GPREC', 'blanket', 60); await ddb.addNeed(db, 'N1', 'A', 'blanket', asked); await ddb.addNeed(db, 'N2', 'B', 'blanket', 40); return db; };
const item = async (db, pk) => (await ddb.snapshot(db)).find((i) => i.pk === pk);

test('40 claims at once for a shelter that wants 10 from a lot of 60 grant exactly 10 (dynamodb)', { skip }, async () => {
  const db = await small(10);
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => ddb.claim(db, `n${i}`, 'v', 'L1', 'N1', 1)));
  assert.equal(rs.filter((r) => r.ok).length, 10);
  assert.equal((await ddb.audit(db)).ok, true);
});

test('a load redirected while it is being cancelled frees the shelter it now points at (dynamodb)', { skip }, async () => {
  const db = await small(30);
  await ddb.claim(db, 'c1', 'v', 'L1', 'N1', 10); await ddb.claim(db, 'c2', 'v', 'L1', 'N1', 10);
  const racing = between(db, (c) => c.input.Key?.pk === 'claim#c1', () => ddb.reassign(db, 'c1', 'N2'));
  assert.equal((await ddb.release(racing, 'c1')).ok, true);
  assert.deepEqual([(await item(db, 'need#N1')).claimed, (await item(db, 'need#N2')).claimed], [10, 0]);
  assert.equal((await ddb.audit(db)).ok, true);
});

test('a load picked up while the timer is running is not taken back (dynamodb)', { skip }, async () => {
  const db = await small(30);
  await ddb.claim(db, 'c1', 'v', 'L1', 'N1', 10, 0, 1);
  const racing = between(db, (c) => c.constructor.name === 'QueryCommand', () => ddb.pickup(db, 'c1'));
  assert.equal((await ddb.sweep(racing, 1000)).released, 0);
  assert.equal((await item(db, 'claim#c1')).state, 'picked');
  assert.equal((await ddb.audit(db)).ok, true);
});

// The set of records can now grow while the books are being read.
test('a shelter and a point added while the books are being read do not look like a miscount (dynamodb)', { skip }, async () => {
  const db = await small(30);
  const racing = between(db, (c) => c.constructor.name === 'QueryCommand', async () => {
    await ddb.addShelter(db, 'N9', 'new', 'blanket', 9, 2, 'Kallur'); await ddb.claim(db, 'c9', 'v', 'L1', 'N9', 5);
    const { lot } = await ddb.receive(db, 'g9', 'Kallur', 'blanket', 4); await ddb.claim(db, 'c10', 'v', lot, 'N1', 3);
  });
  const a = await ddb.audit(racing);
  assert.deepEqual([a.ok, a.lotTotal, a.claimed], [true, 64, 8]);
});

test('40 shelters asking at the same instant still stop at the limit (dynamodb)', { skip }, async () => {
  const db = await small(31);
  const rs = await Promise.all(Array.from({ length: 40 }, (_, i) => ddb.addShelter(db, `S${i}`, 's', 'jacket', 1, 1, 'Kallur')));
  assert.equal(rs.filter((r) => r.ok).length, 18);
});

test("a visitor's donation expires with their copy and is not re-read on every page refresh (dynamodb)", { skip }, async () => {
  const { scopeDb } = await import('../src/sandbox.js');
  const { ScanCommand } = await import('@aws-sdk/lib-dynamodb');
  const db = ddb.connect({ endpoint, table: `ttl-${Date.now()}` }); await ddb.createTable(db);
  const mine = scopeDb(db, 'visitor000000001');
  await ddb.addLot(mine, 'L1', 'GPREC', 'blanket', 1);
  await ddb.receive(mine, 'g1', 'Kallur', 'jacket', 2);
  const items = (await db.base.send(new ScanCommand({ TableName: db.table }))).Items;
  assert.equal(items.length, 3);
  assert.ok(items.every((i) => i.ttl > 0), JSON.stringify(items));
  assert.ok(!(await ddb.snapshot(mine)).some((i) => i.pk.startsWith('gift#')));
});

test('a value that only looks like a place is a bad request, never a server error', async () => {
  const { handle } = await import('../src/app.js');
  const post = (path, body) => handle('POST', path, body);
  for (const point of [['GPREC'], { toString: 1 }, 5, null]) assert.equal((await post('/api/receive', { point, type: 'blanket', qty: 1 })).code, 400);
  assert.equal((await post('/api/shelter', { shelter: 'x', type: 'blanket', asked: 1, priority: 1, place: ['Kallur'] })).code, 400);
  const sid = `surrogate${Date.now().toString(36)}00000000`.slice(0, 24);
  await handle('POST', '/api/shelter', { id: 'N-half', shelter: 'Half \ud800 name', type: 'blanket', asked: 1, priority: 1, place: 'Kallur' }, undefined, undefined, sid);
  const s = JSON.parse((await handle('GET', '/api/state', {}, undefined, undefined, sid)).body);
  assert.ok(s.needs.find((n) => n.id === 'N-half').shelter.isWellFormed());
});

for (const [name, make] of Object.entries(engines)) {
  test(`a shelter can confirm only what a volunteer says was delivered (${name})`, { skip: name === 'dynamodb' && skip }, async () => {
    const e = await make();
    await e.claim('c1', 'a', 'L1', 'N1', 10);
    assert.equal((await e.confirm('c1')).ok, false);
    await e.deliver('c1');
    assert.equal((await e.confirm('c1')).ok, true);
    assert.equal((await e.confirm('c1')).duplicate, true);
    assert.equal((await e.get('claim#c1')).confirmed, true);
    assert.equal((await e.release('c1')).ok, false);
    assert.equal((await e.confirm('nope')).ok, false);
    const a = await e.audit(); assert.deepEqual([a.ok, a.delivered], [true, 10]);
  });
}

for (const [name, make] of Object.entries(engines)) {
  test(`two confirmations at the same instant: one records it, the other is told it was done (${name})`, { skip: name === 'dynamodb' && skip }, async () => {
    const e = await make();
    await e.claim('c1', 'a', 'L1', 'N1', 5); await e.deliver('c1');
    const rs = await Promise.all([e.confirm('c1'), e.confirm('c1'), e.confirm('c1')]);
    assert.equal(rs.filter((r) => r.ok && !r.duplicate).length, 1, JSON.stringify(rs));
    assert.equal(rs.filter((r) => r.duplicate).length, 2);
  });
  test(`finishing a load that is already finished says so in words (${name})`, { skip: name === 'dynamodb' && skip }, async () => {
    const e = await make();
    await e.claim('c1', 'a', 'L1', 'N1', 5); await e.deliver('c1');
    assert.equal((await e.release('c1')).reason, 'not in claimed state');
    assert.equal((await e.deliver('c1')).reason, 'not in claimed state');
  });
}

test('a strange address does not stop the local server', async () => {
  const { spawn } = await import('node:child_process');
  const port = 41000 + Math.floor(Math.random() * 500);
  const env = { ...process.env, PORT: String(port) }; delete env.DDB_ENDPOINT; delete env.TABLE;
  const child = spawn('node', ['src/server.js'], { env, stdio: 'ignore' });
  try {
    let up = false; for (let i = 0; i < 50 && !up; i++) up = await fetch(`http://127.0.0.1:${port}/api/state`).then(() => true, () => new Promise((r) => setTimeout(() => r(false), 100)));
    await fetch(`http://127.0.0.1:${port}//`).catch(() => {});
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/state`)).status, 200);
  } finally { child.kill(); }
});

// Racing two requests only sometimes makes both miss the first read, so this forces it.
test('the database itself refuses a second copy of a donation when the request saw none (dynamodb)', { skip }, async () => {
  const db = ddb.connect({ endpoint, table: `gift-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }); await ddb.createTable(db);
  await ddb.addLot(db, 'L1', 'GPREC', 'blanket', 60);
  assert.equal((await ddb.receive(db, 'g1', 'GPREC', 'blanket', 25)).ok, true);
  let blind = true;   // the first look for this gift finds nothing, as it would for a request sent at the same instant
  const doc = { send: (cmd) => (blind && cmd.input?.Key?.pk === 'gift#g1' ? ((blind = false), Promise.resolve({})) : db.doc.send(cmd)) };
  const again = await ddb.receive({ ...db, doc }, 'g1', 'GPREC', 'blanket', 25);
  assert.equal(blind, false);
  assert.deepEqual([again.ok, again.duplicate], [true, true]);
  assert.equal((await ddb.snapshot(db)).find((i) => i.pk === 'lot#L1').total, 85);
});

// Reset throws away the old copy of the data while claims against it are still running.
test('a claim whose data is reset under it gets an answer, not a server error (dynamodb)', { skip }, async () => {
  const db = ddb.connect({ endpoint, table: `gone-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }); await ddb.createTable(db);
  await ddb.addLot(db, 'L1', 'GPREC', 'blanket', 60); await ddb.addNeed(db, 'N1', 'A', 'blanket', 50);
  let wipe = true;   // the reset lands after the claim has read the data and before it writes
  const doc = { send: async (cmd) => { if (wipe && cmd.input?.TransactItems) { wipe = false; await ddb.clearItems(db); } return db.doc.send(cmd); } };
  assert.deepEqual(await ddb.claim({ ...db, doc }, 'c1', 'v', 'L1', 'N1', 5), { ok: false, reason: 'the demo data was reset, try again' });
  assert.equal((await ddb.snapshot(db)).length, 0);
});

// DynamoDB refuses a delete while a transaction holds the item; Reset has to try again, not fail.
test('a reset that collides with a running claim still finishes (dynamodb)', { skip }, async () => {
  const db = ddb.connect({ endpoint, table: `busy-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` }); await ddb.createTable(db);
  await ddb.addLot(db, 'L1', 'GPREC', 'blanket', 60);
  let refuse = 3;
  const doc = { send: async (cmd) => { if (cmd.constructor.name === 'DeleteCommand' && refuse > 0) { refuse--; throw Object.assign(new Error('Transaction is ongoing for the item'), { name: 'TransactionConflictException' }); } return db.doc.send(cmd); } };
  await ddb.clearItems({ ...db, doc });
  assert.equal(refuse, 0);
  assert.equal((await ddb.snapshot(db)).length, 0);
});

for (const [name, make] of Object.entries(engines)) {
  // A phone that missed a redirect must not record its delivery at the shelter it was never told about.
  test(`delivering to a shelter the load no longer goes to is refused (${name})`, { skip: name === 'dynamodb' && skip }, async () => {
    const e = await make(); await e.addShelter('N2', 'B', 'blanket', 20, 3, 'Kallur');
    await e.claim('c1', 'a', 'L1', 'N1', 5); await e.reassign('c1', 'N2');
    const stale = await e.deliver('c1', 'N1');
    assert.deepEqual([stale.ok, stale.stale], [false, true], JSON.stringify(stale));
    assert.equal((await e.get('claim#c1')).state, 'claimed');
    assert.equal((await e.deliver('c1', 'N2')).ok, true);
  });
}
