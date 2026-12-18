// Numbers for the README, all re-runnable: `DDB_ENDPOINT=http://localhost:8000 node scripts/benchmark.js`
// 1) A naive "read, check, write" tracker vs this ledger, same database, same volunteers.
// 2) Large mixed-operation stress with the audit run at the end of every trial.
import { GetCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { connect, resetTable, addLot, addNeed, claim, deliver, release, reassign, changeNeed, audit } from '../src/ledger-ddb.js';

const db = connect({ endpoint: process.env.DDB_ENDPOINT || 'http://localhost:8000', table: 'kambali_bench' });
const rnd = (() => { let a = 12345; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();

// The tracker most people write first: read the count, check it, write the new count.
async function naiveClaim(lotId) {
  const { Item } = await db.doc.send(new GetCommand({ TableName: db.table, Key: { pk: `lot#${lotId}` } }));
  if (Item.available < 1) return false;
  await db.doc.send(new UpdateCommand({ TableName: db.table, Key: { pk: `lot#${lotId}` }, UpdateExpression: 'SET available = :n', ExpressionAttributeValues: { ':n': Item.available - 1 } }));
  return true;
}

console.log('1) Oversell: 200 volunteers at once, 50 blankets, 20 trials each');
let nWon = [], oWon = [], oBad = 0;
for (let t = 0; t < 20; t++) {
  await resetTable(db); await addLot(db, 'L', 'P', 'blanket', 50); await addNeed(db, 'N', 'S', 'blanket', 500);
  const a = await Promise.all(Array.from({ length: 200 }, () => naiveClaim('L'))); nWon.push(a.filter(Boolean).length);
  await resetTable(db); await addLot(db, 'L', 'P', 'blanket', 50); await addNeed(db, 'N', 'S', 'blanket', 500);
  const b = await Promise.all(Array.from({ length: 200 }, (_, i) => claim(db, `c${i}`, `v${i}`, 'L', 'N', 1))); oWon.push(b.filter((r) => r.ok).length);
  if (!(await audit(db)).ok) oBad++;
}
const mean = (x) => x.reduce((s, v) => s + v, 0) / x.length;
console.log(`   naive tracker handed out: mean ${mean(nWon).toFixed(1)}, max ${Math.max(...nWon)} blankets (only 50 exist; oversold in ${nWon.filter((v) => v > 50).length}/20 trials)`);
console.log(`   this ledger handed out:   min ${Math.min(...oWon)}, max ${Math.max(...oWon)} blankets in all 20 trials; audit failures: ${oBad}`);

console.log('\n2) Mixed stress: 50 collection points, 80 shelters, 5,000 concurrent operations per trial, 10 trials');
let ops = 0, bad = 0, ms = 0, cons = 0;
for (let t = 0; t < 10; t++) {
  await resetTable(db);
  for (let i = 0; i < 50; i++) await addLot(db, `L${i}`, `P${i}`, i % 2 ? 'jacket' : 'blanket', 40 + Math.floor(rnd() * 80));
  for (let i = 0; i < 80; i++) await addNeed(db, `N${i}`, `S${i}`, i % 2 ? 'jacket' : 'blanket', 20 + Math.floor(rnd() * 60));
  const t0 = Date.now(); const live = [];
  const jobs = Array.from({ length: 5000 }, (_, k) => async () => {
    const x = rnd();
    if (x < 0.7) { const l = Math.floor(rnd() * 25) * 2 + (k % 2), n = Math.floor(rnd() * 40) * 2 + (k % 2); const r = await claim(db, `c${t}-${k}`, `v${k}`, `L${l}`, `N${n}`, 1 + Math.floor(rnd() * 6)); if (r.ok) live.push(`c${t}-${k}`); }
    else if (x < 0.8 && live.length) await release(db, live[Math.floor(rnd() * live.length)]);
    else if (x < 0.9 && live.length) await deliver(db, live[Math.floor(rnd() * live.length)]);
    else if (x < 0.95 && live.length) { const c = live[Math.floor(rnd() * live.length)]; await reassign(db, c, `N${Math.floor(rnd() * 40) * 2 + (k % 2)}`); }
    else await changeNeed(db, `N${Math.floor(rnd() * 80)}`, Math.floor(rnd() * 90));
  });
  await Promise.all(jobs.map((j) => j()));
  ms += Date.now() - t0; ops += 5000;
  const a = await audit(db); if (!a.ok) { bad++; console.log('   AUDIT FAILED', a.problems.slice(0, 3)); }
  cons += a.available + a.claimed + a.delivered === a.lotTotal ? 1 : 0;
}
console.log(`   ${ops.toLocaleString()} operations, ${(ops / (ms / 1000)).toFixed(0)} ops/s against DynamoDB Local; trials with a failed audit: ${bad}/10; units conserved in ${cons}/10 trials`);
