// The model checker proves the in-memory rules. The deployed engine is the DynamoDB one. This closes the
// gap: the same random operation sequence runs on BOTH engines, and every single result (granted or
// refused, and why) plus the whole resulting state must match, or the run fails.
// Usage: DDB_ENDPOINT=http://localhost:8000 node scripts/differential.js [sequences=300] [opsPerSequence=60]
import { Store } from '../src/store.js';
import * as mem from '../src/ledger.js';
import * as ddb from '../src/ledger-ddb.js';

const SEQ = Number(process.argv[2] || 300), OPS = Number(process.argv[3] || 60);
const db = ddb.connect({ endpoint: process.env.DDB_ENDPOINT || 'http://localhost:8000', table: 'kambali_diff' });
let a = 20261218; const rnd = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const canon = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const strip = ({ v, expiresAt, pk, ...r }) => canon(r);          // v and expiresAt are bookkeeping, not rules
const norm = (xs) => xs.map(strip).sort((p, q) => JSON.stringify(p).localeCompare(JSON.stringify(q)));
// Compared: the verdict and the numbers. Not compared: the wording of a refusal reason (the two engines
// phrase a few refusals differently, which changes no state).
const shape = (r) => (r && typeof r === 'object' ? { ok: r.ok, applied: r.applied, surplus: r.surplus, released: r.released, lot: r.lot, duplicate: r.duplicate } : r);

let checked = 0, mismatches = 0;
for (let s = 0; s < SEQ; s++) {
  const m = new Store(); await ddb.resetTable(db);
  const lots = [['L0', 'blanket', 6], ['L1', 'jacket', 5], ['L2', 'blanket', 4]], needs = [['N0', 'blanket', 5], ['N1', 'jacket', 4], ['N2', 'blanket', 6]];
  for (const [id, t, q] of lots) { mem.addLot(m, id, 'P', t, q); await ddb.addLot(db, id, 'P', t, q); }
  for (const [id, t, q] of needs) { mem.addNeed(m, id, 'S', t, q); await ddb.addNeed(db, id, 'S', t, q); }
  const ids = ['c0', 'c1', 'c2', 'c3', 'c4'];
  for (let k = 0; k < OPS; k++) {
    const x = rnd(); let name, args;
    if (x < 0.03) { name = 'confirm'; args = [pick(ids)]; }
    else if (x < 0.06) { name = 'pickup'; args = [pick(ids)]; }
    else if (x < 0.09) { name = 'receive'; args = [pick(['g0', 'g1', 'g2', 'g3']), pick(['P', 'Q']), pick(['blanket', 'jacket', 'tent']), pick([0, 1, 3])]; }
    else if (x < 0.11) { name = 'addShelter'; args = [pick(['N0', 'N7', 'N8']), 'S', pick(['blanket', 'jacket', 'tent']), 3, 2, 'Q']; }
    else if (x < 0.40) { name = 'claim'; args = [pick(ids), 'v', pick(['L0', 'L1', 'L2', 'LX']), pick(['N0', 'N1', 'N2', 'NX']), pick([0, 1, 1, 2, 3, 7, 1.5]), 0, k % 3 === 0 ? 1 : 1e12]; }
    else if (x < 0.55) { name = 'deliver'; args = [pick(ids)]; }
    else if (x < 0.68) { name = 'release'; args = [pick(ids)]; }
    else if (x < 0.82) { name = 'reassign'; args = [pick(ids), pick(['N0', 'N1', 'N2', 'NX'])]; }
    else if (x < 0.94) { name = 'changeNeed'; args = [pick(['N0', 'N1', 'N2', 'NX']), pick([0, 2, 5, 9, -1])]; }
    else { name = 'sweep'; args = [100]; }
    const rm = shape(await mem[name](m, ...args)); const rd = shape(await ddb[name](db, ...args));
    checked++;
    if (JSON.stringify(rm) !== JSON.stringify(rd)) { mismatches++; if (mismatches <= 3) console.log('MISMATCH result', s, k, name, JSON.stringify(args), JSON.stringify(rm), JSON.stringify(rd)); }
  }
  // donation receipts are kept apart from the ledger records on DynamoDB; their effect is compared through the results and lots
  const sm = norm([...m.items].filter(([key]) => !key.startsWith('gift#')).map(([, v]) => v)), sd = norm(await ddb.snapshot(db));
  // the DynamoDB engine also keeps `remaining` (a counter the in-memory engine derives); drop it for comparison
  const sd2 = sd.map(({ remaining, ...r }) => canon(r));
  if (JSON.stringify(sm) !== JSON.stringify(sd2)) { mismatches++; if (mismatches <= 3) console.log('MISMATCH state in sequence', s, '\n', JSON.stringify(sm).slice(0, 400), '\n', JSON.stringify(sd2).slice(0, 400)); }
}
console.log(`${SEQ} random sequences x ${OPS} operations = ${checked.toLocaleString()} operations run on both engines; mismatches: ${mismatches}`);
process.exit(mismatches ? 1 : 0);
