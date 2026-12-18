// One async interface, two engines: real DynamoDB (Local or AWS) or an in-memory store with the same
// rules, so the app still runs on a laptop with no Docker. The UI and API cannot tell which is which.
import * as mem from './ledger.js';
import { Store } from './store.js';
import * as ddb from './ledger-ddb.js';
import { scopeDb } from './sandbox.js';

export const KM = { GPREC: { lat: 15.8281, lon: 78.0373 }, 'Budhwarpet': { lat: 15.8346, lon: 78.0451 }, 'Balaji Nagar': { lat: 15.8142, lon: 78.0545 }, 'Kallur': { lat: 15.7931, lon: 78.0211 }, 'Nandyal Road': { lat: 15.8575, lon: 78.0702 }, 'Bus stand': { lat: 15.8450, lon: 78.0120 } };

export async function open() {
  // DDB_ENDPOINT = DynamoDB Local; TABLE (set by the SAM template) = real DynamoDB in an AWS account.
  if (process.env.DDB_ENDPOINT || process.env.TABLE) {
    const db = ddb.connect({ endpoint: process.env.DDB_ENDPOINT });
    await ddb.createTable(db);
    // Sandboxes never drop the table: their reset only clears their own items.
    return { name: 'DynamoDB', ...wrapDdb(scopeDb(db, ''), () => ddb.clearItems(scopeDb(db, ''))),
      scope: (sid) => ({ name: 'DynamoDB', ...wrapDdb(scopeDb(db, sid), () => ddb.clearItems(scopeDb(db, sid))) }) };
  }
  const stores = new Map();
  const make = () => ({ name: 'in-memory', ...wrapMem(new Store()) });
  return { ...make(), scope: (sid) => { if (!stores.has(sid)) stores.set(sid, make()); return stores.get(sid); } };
}

// Seed coordinates (synthetic) for demo shelters, kept next to the collection points.
const view = (items) => {
  const by = (p) => items.filter((i) => i.pk.startsWith(p));
  return { lots: by('lot#'), needs: by('need#').map((n) => ({ ...n, remaining: n.asked - n.claimed - n.delivered })), claims: by('claim#') };
};

function wrapDdb(db, reset) {
  return {
    addLot: (...a) => ddb.addLot(db, ...a), addNeed: (...a) => ddb.addNeed(db, ...a),
    claim: (...a) => ddb.claim(db, ...a), deliver: (...a) => ddb.deliver(db, ...a), release: (...a) => ddb.release(db, ...a),
    changeNeed: (...a) => ddb.changeNeed(db, ...a), reassign: (...a) => ddb.reassign(db, ...a), sweep: (...a) => ddb.sweep(db, ...a), audit: () => ddb.audit(db),
    snapshot: async () => view(await ddb.snapshot(db)), reset,
  };
}
function wrapMem(s) {
  return {
    addLot: async (...a) => mem.addLot(s, ...a), addNeed: async (...a) => mem.addNeed(s, ...a),
    claim: async (...a) => mem.claim(s, ...a), deliver: async (...a) => mem.deliver(s, ...a), release: async (...a) => mem.release(s, ...a),
    changeNeed: async (...a) => mem.changeNeed(s, ...a), reassign: async (...a) => mem.reassign(s, ...a), sweep: async (...a) => mem.sweep(s, ...a), audit: async () => mem.audit(s),
    snapshot: async () => view([...s.items].map(([pk, v]) => ({ pk, ...v }))), reset: async () => s.items.clear(),
  };
}
