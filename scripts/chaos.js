// AWS-conditions simulator. Real DynamoDB misbehaves in ways DynamoDB Local does not, so this injects them:
//   conflict  - transaction cancelled with TransactionConflict (hot item contention), nothing written
//   throttle  - ThrottlingException before the write
//   lost-ack  - the write COMMITS, then the response is lost (timeout). The nastiest case: the caller
//               cannot tell whether it won.
//   latency   - 0-40 ms random delay on every call
// Pass condition: exactly the existing units granted, audit clean, and no caller told "failed" whose claim
// actually exists in the table... except where retries were exhausted, which is counted and reported.
// Usage: DDB_ENDPOINT=http://localhost:8000 node scripts/chaos.js [volunteers=500] [rounds=10]
import { TransactWriteCommand } from '@aws-sdk/lib-dynamodb';
import { connect, resetTable, addLot, addNeed, claim, audit, snapshot } from '../src/ledger-ddb.js';

const V = Number(process.argv[2] || 500), ROUNDS = Number(process.argv[3] || 10);
const db = connect({ endpoint: process.env.DDB_ENDPOINT || 'http://localhost:8000', table: 'kambali_chaos' });
const real = db.doc.send.bind(db.doc);
const rate = { conflict: 0.20, throttle: 0.05, lostAck: 0.10 };
const injected = { conflict: 0, throttle: 0, lostAck: 0 };
const err = (name, extra = {}) => Object.assign(new Error(name), { name, ...extra });
db.doc.send = async (cmd) => {
  await new Promise((r) => setTimeout(r, Math.random() * 40));
  if (cmd instanceof TransactWriteCommand) {
    const x = Math.random();
    if (x < rate.conflict) { injected.conflict++; throw err('TransactionCanceledException', { CancellationReasons: [{ Code: 'TransactionConflict' }, { Code: 'TransactionConflict' }, { Code: 'TransactionConflict' }] }); }
    if (x < rate.conflict + rate.throttle) { injected.throttle++; throw err('ThrottlingException'); }
    const out = await real(cmd);
    if (x < rate.conflict + rate.throttle + rate.lostAck) { injected.lostAck++; throw err('TimeoutError'); }
    return out;
  }
  return real(cmd);
};

let bad = 0; const rows = [];
for (let r = 1; r <= ROUNDS; r++) {
  await resetTable(db); await addLot(db, 'L1', 'P', 'blanket', 60); await addNeed(db, 'N1', 'S', 'blanket', 50);
  const out = await Promise.all(Array.from({ length: V }, (_, i) => claim(db, `c${i}`, `v${i}`, 'L1', 'N1', 1).catch((e) => ({ ok: false, threw: e.name }))));
  const told = out.filter((o) => o.ok).length, threw = out.filter((o) => o.threw).length;
  const items = (await snapshot(db)).filter((i) => i.pk.startsWith('claim#'));
  const inTable = items.length;
  const toldButMissing = out.map((o, i) => (o.ok && !items.some((c) => c.id === `c${i}`) ? 1 : 0)).reduce((a, b) => a + b, 0);
  const inTableNotTold = out.map((o, i) => (!o.ok && items.some((c) => c.id === `c${i}`) ? 1 : 0)).reduce((a, b) => a + b, 0);
  const a = await audit(db);
  const ok = inTable === 50 && a.ok && toldButMissing === 0 && inTableNotTold === 0;
  if (!ok) bad++;
  rows.push({ round: r, volunteers: V, 'in table': inTable, 'told yes': told, 'told yes, not in table': toldButMissing, 'in table, not told yes': inTableNotTold, 'gave up (retries exhausted)': threw, audit: a.ok ? 'ok' : 'FAIL', pass: ok });
}
console.table(rows);
console.log(`Injected faults: ${injected.conflict} conflicts, ${injected.throttle} throttles, ${injected.lostAck} lost acknowledgements (write committed, reply lost). Rounds failed: ${bad}/${ROUNDS}.`);
process.exit(bad ? 1 : 0);
