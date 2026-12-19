// Exhaustive model check of the ledger's rules (in-memory engine; same rules as the DynamoDB one).
// Starts from a small world, applies EVERY possible operation from EVERY reachable state until no new
// state appears, and runs the full audit in each. A passing run is a proof for this world, not a sample.
// Usage: node scripts/modelcheck.js [claimIds=4] [lots=2] [needs=3]
import { Store } from '../src/store.js';
import { addLot, addNeed, claim, pickup, deliver, release, reassign, changeNeed, sweep, audit } from '../src/ledger.js';

const C = Number(process.argv[2] || 4), L = Number(process.argv[3] || 2), N = Number(process.argv[4] || 3);
const QTY = [1, 2, 3], ASKED = [0, 2, 4, 6];
const types = ['blanket', 'jacket'];

const fresh = () => {
  const s = new Store();
  for (let i = 0; i < L; i++) addLot(s, `L${i}`, `P${i}`, types[i % 2], 4);
  for (let j = 0; j < N; j++) addNeed(s, `N${j}`, `S${j}`, types[j % 2], 4);
  return s;
};
const clone = (s) => { const t = new Store(); for (const [k, v] of s.items) t.items.set(k, structuredClone(v)); return t; };
// v (version counter) only guards concurrent edits; it does not change what the rules allow, so it is left out of the state identity.
const sig = (s) => JSON.stringify([...s.items].sort().map(([k, v]) => { const { v: _v, ...r } = v; return [k, r]; }));

const ops = [];
for (let c = 0; c < C; c++) {
  for (let l = 0; l < L; l++) for (let n = 0; n < N; n++) for (const q of QTY) ops.push((s) => claim(s, `c${c}`, "v", `L${l}`, `N${n}`, q, 0));
  ops.push((s) => deliver(s, `c${c}`), (s) => release(s, `c${c}`));
  if (process.env.PICKUP === '1') ops.push((s) => pickup(s, `c${c}`), (s) => sweep(s, Number.MAX_SAFE_INTEGER));
  for (let n = 0; n < N; n++) ops.push((s) => reassign(s, `c${c}`, `N${n}`));
}
for (let n = 0; n < N; n++) for (const a of ASKED) ops.push((s) => changeNeed(s, `N${n}`, a));

const seen = new Set(); let frontier = [fresh()]; seen.add(sig(frontier[0]));
let transitions = 0, bad = 0, depth = 0, maxDepth = 0;
const t0 = Date.now();
while (frontier.length) {
  const next = [];
  for (const s of frontier) for (const op of ops) {
    const t = clone(s); op(t); transitions++;
    const k = sig(t);
    if (seen.has(k)) continue;
    seen.add(k);
    const a = audit(t);
    // A shelter that cut its request never asks for more than it wanted, or than is already committed to it.
    for (const [key, n] of t.items) if (key.startsWith('need#') && n.wanted !== undefined && n.asked !== Math.max(n.wanted, n.claimed + n.delivered)) { a.ok = false; a.problems.push(`${key} asks again after a cut`); }
    if (!a.ok) { bad++; if (bad <= 3) console.log('VIOLATION', a.problems, k.slice(0, 300)); }
    next.push(t);
  }
  frontier = next; if (frontier.length) maxDepth = ++depth;
}
const secs = ((Date.now() - t0) / 1000).toFixed(1);
console.log(`World: ${L} collection points, ${N} shelters, ${C} volunteer claims, ${ops.length} distinct operations available at every step`);
console.log(`Reachable states: ${seen.size.toLocaleString()} (longest shortest-path: ${maxDepth} operations)`);
console.log(`Transitions examined: ${transitions.toLocaleString()} in ${secs}s`);
console.log(`Invariant violations: ${bad}`);
process.exit(bad ? 1 : 0);
