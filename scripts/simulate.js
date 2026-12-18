// Planner vs two baselines on synthetic drives. Synthetic = random points in a 10 km box and random needs.
// It shows the method, not how Kurnool's real shelters behave.
import { plan, greedy, uncoordinated } from '../src/planner.js';
import { instance } from '../src/synth.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rows = [];
for (const [label, scarcity] of [['plenty (supply 120% of need)', 1.2], ['tight (supply 90%)', 0.9], ['scarce (supply 60%)', 0.6]]) {
  const m = { n: 0, uU: 0, gU: 0, pU: 0, uK: 0, gK: 0, pK: 0 };
  for (let s = 1; s <= 2000; s++) {
    const { lots, needs } = instance(s * 101, 6, 10, scarcity);
    const p = plan(lots, needs), g = greedy(lots, needs), u = uncoordinated(lots, needs, rng(s));
    m.n++; m.uU += u.unmetWeighted / u.totalWeighted; m.gU += g.unmetWeighted / g.totalWeighted; m.pU += p.unmetWeighted / p.totalWeighted; m.uK += u.unitKm; m.gK += g.unitKm; m.pK += p.unitKm;
  }
  const pct = (x) => `${((x / m.n) * 100).toFixed(1)}%`;
  rows.push({ supply: label, 'uncoordinated: need unmet': pct(m.uU), 'planner: need unmet': pct(m.pU), 'uncoordinated km': Math.round(m.uK / m.n), 'priority-greedy km': Math.round(m.gK / m.n), 'planner km': Math.round(m.pK / m.n), 'km saved vs uncoordinated': `${((1 - m.pK / m.uK) * 100).toFixed(1)}%`, 'km saved vs priority-greedy': `${((1 - m.pK / m.gK) * 100).toFixed(1)}%` });
}
console.log('2,000 synthetic drives per row, 6 collection points, 10 shelters');
console.table(rows);
for (const [L, N] of [[50, 100], [200, 400]]) {
  const { lots, needs } = instance(7, L, N, 0.9); const t0 = performance.now(); const p = plan(lots, needs); const ms = performance.now() - t0;
  console.log(`scale: ${L} collection points x ${N} shelters planned in ${ms.toFixed(0)} ms (${p.moves.length} moves)`);
}
