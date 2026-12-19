// One async interface, two engines: real DynamoDB (Local or AWS) or an in-memory store with the same
// rules, so the app still runs on a laptop with no Docker. The UI and API cannot tell which is which.
import * as mem from './ledger.js';
import { Store } from './store.js';
import * as ddb from './ledger-ddb.js';
import { scopeDb } from './sandbox.js';
import { randomUUID } from 'node:crypto';
import { GetCommand, PutCommand, ScanCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';

export const KM = { GPREC: { lat: 15.8281, lon: 78.0373 }, 'Budhwarpet': { lat: 15.8346, lon: 78.0451 }, 'Balaji Nagar': { lat: 15.8142, lon: 78.0545 }, 'Kallur': { lat: 15.7931, lon: 78.0211 }, 'Nandyal Road': { lat: 15.8575, lon: 78.0702 }, 'Bus stand': { lat: 15.8450, lon: 78.0120 } };

export async function open() {
  // DDB_ENDPOINT = DynamoDB Local; TABLE (set by the SAM template) = real DynamoDB in an AWS account.
  if (process.env.DDB_ENDPOINT || process.env.TABLE) {
    const db = ddb.connect({ endpoint: process.env.DDB_ENDPOINT });
    await ddb.createTable(db);
    return { name: 'DynamoDB', ...ddbLedger(db, ''), scope: (sid) => ({ name: 'DynamoDB', ...ddbLedger(db, sid) }),
      // what the scheduled audit found last time, so the page can show it
      saveAudit: (r) => db.doc.send(new PutCommand({ TableName: db.table, Item: { pk: 'meta#lastaudit', ...r } })),
      async lastAudit() { const i = (await db.doc.send(new GetCommand({ TableName: db.table, Key: { pk: 'meta#lastaudit' } }))).Item; return i ? { at: i.at, ledgers: i.ledgers, broken: i.broken } : null; },
      // one atomic counter per day: the database refuses visitor number limit+1
      async admit(limit) {
        try {
          await db.doc.send(new UpdateCommand({ TableName: db.table, Key: { pk: `meta#visitors#${new Date().toISOString().slice(0, 10)}` }, UpdateExpression: 'ADD n :one', ConditionExpression: 'attribute_not_exists(n) OR n < :max', ExpressionAttributeValues: { ':one': 1, ':max': limit } }));
          return true;
        } catch (e) { if (e.name !== 'ConditionalCheckFailedException') throw e; return false; }
      },
      // every visitor who has data right now; the scheduled audit is the only thing that scans the table
      async visitors() {
        const ids = []; let key;
        do {
          const r = await db.base.send(new ScanCommand({ TableName: db.table, ExclusiveStartKey: key, FilterExpression: 'sk = :m AND begins_with(pk, :p) AND #t > :soon', ExpressionAttributeNames: { '#t': 'ttl' },
            ExpressionAttributeValues: { ':m': 'meta#gen', ':p': 'sbx#', ':soon': Math.floor(Date.now() / 1000) + 600 } }));
          ids.push(...r.Items.map((i) => i.pk.slice(4))); key = r.LastEvaluatedKey;
        } while (key);
        return ids;
      } };
  }
  const stores = new Map();
  const make = () => ({ name: 'in-memory', ...memLedger() });
  let admitted = 0, checked = null;
  return { ...make(), saveAudit: async (r) => { checked = r; }, lastAudit: async () => checked, admit: async (limit) => admitted < limit && ++admitted > 0, visitors: async () => [...stores.keys()], scope: (sid) => { if (!stores.has(sid)) stores.set(sid, make()); return stores.get(sid); } };
}

// Seed coordinates (synthetic) for demo shelters, kept next to the collection points.
const view = (items) => {
  const by = (p) => items.filter((i) => i.pk.startsWith(p));
  return { lots: by('lot#'), needs: by('need#').map((n) => ({ ...n, remaining: n.asked - n.claimed - n.delivered })), claims: by('claim#') };
};

// One visitor's (or the shared) ledger on DynamoDB. `meta#gen` points at the live generation of its data.
// Every write goes to the generation that was live when the request arrived. replace() fills a new one
// completely and then swaps the pointer with a compare-and-set, so nobody ever sees half-seeded data and a
// claim caught by a Reset lands in the old generation, which is thrown away.
function ddbLedger(db, sid) {
  const home = scopeDb(db, sid);
  const at = (g) => scopeDb(db, sid, g);
  const live = async () => (await home.doc.send(new GetCommand({ TableName: db.table, Key: { pk: 'meta#gen' }, ConsistentRead: true }))).Item?.gen || '';
  const run = (op) => async (...a) => op(at(await live()), ...a);
  const read = (op) => async () => {   // a read that straddled a Reset is taken again
    for (let i = 0; ; i++) { const g = await live(); const out = await op(at(g)); if (i >= 3 || (await live()) === g) return out; }
  };
  return {
    claim: run(ddb.claim), confirm: run(ddb.confirm), pickup: run(ddb.pickup), receive: run(ddb.receive), addShelter: run(ddb.addShelter), deliver: run(ddb.deliver), release: run(ddb.release),
    changeNeed: run(ddb.changeNeed), reassign: run(ddb.reassign), sweep: run(ddb.sweep),
    audit: read(ddb.audit), snapshot: read(async (d) => view(await ddb.snapshot(d))),
    state: read(async (d) => { const { items, audit } = await ddb.inspect(d); return { ...view(items), audit }; }),
    // onlyIfEmpty: first-visit seeding, which must not overwrite data that someone else has just seeded.
    async replace(fill, onlyIfEmpty) {
      const old = await live();
      if (onlyIfEmpty && view(await ddb.snapshot(at(old))).lots.length) return;
      const gen = randomUUID().replace(/-/g, '').slice(0, 12), next = at(gen);
      await fill({ addLot: (...a) => ddb.addLot(next, ...a), addNeed: (...a) => ddb.addNeed(next, ...a) });
      for (let from = old; ; from = await live()) {
        try {
          await home.doc.send(new PutCommand({ TableName: db.table, Item: { pk: 'meta#gen', gen },
            ...(from ? { ConditionExpression: 'gen = :from', ExpressionAttributeValues: { ':from': from } } : { ConditionExpression: 'attribute_not_exists(pk)' }) }));
          await ddb.clearItems(at(from));
          return;
        } catch (e) {
          if (e.name !== 'ConditionalCheckFailedException') throw e;
          if (onlyIfEmpty) return ddb.clearItems(next);   // another request got there first: keep theirs
        }
      }
    },
  };
}
function memLedger() {
  let s = new Store();
  const use = (op) => async (...a) => op(s, ...a);
  return {
    claim: use(mem.claim), confirm: use(mem.confirm), pickup: use(mem.pickup), receive: use(mem.receive), addShelter: use(mem.addShelter), deliver: use(mem.deliver), release: use(mem.release),
    changeNeed: use(mem.changeNeed), reassign: use(mem.reassign), sweep: use(mem.sweep), audit: use(mem.audit),
    snapshot: async () => view([...s.items].map(([pk, v]) => ({ pk, ...v }))),
    state: async () => ({ ...view([...s.items].map(([pk, v]) => ({ pk, ...v }))), audit: mem.audit(s) }),
    async replace(fill, onlyIfEmpty) {
      const next = new Store();
      await fill({ addLot: async (...a) => mem.addLot(next, ...a), addNeed: async (...a) => mem.addNeed(next, ...a) });
      if (!onlyIfEmpty || !s.items.size) s = next;
    },
  };
}
