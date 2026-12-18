// Planner vs the greedy "nearest first" rule on synthetic drives. Synthetic means: random points in
// a 10 km box and random needs. It shows the method, not how Kurnool's real shelters behave.
import { plan, greedy } from '../src/planner.js';
import { instance } from '../src/synth.js';

const rows = [];
for (const [label, scarcity] of [['plenty (supply 120% of need)', 1.2], ['tight (supply 90%)', 0.9], ['scarce (supply 60%)', 0.6]]) {
  let n = 0, gU = 0, pU = 0, gK = 0, pK = 0, pWins = 0, ties = 0;
  for (let s = 1; s <= 1000; s++) {
    const { lots, needs } = instance(s * 101, 6, 10, scarcity);
    const p = plan(lots, needs), g = greedy(lots, needs);
    n++; gU += g.unmetWeighted / g.totalWeighted; pU += p.unmetWeighted / p.totalWeighted; gK += g.unitKm; pK += p.unitKm;
    if (p.unmetWeighted < g.unmetWeighted - 1e-9) pWins++; else if (Math.abs(p.unmetWeighted - g.unmetWeighted) < 1e-9) ties++;
  }
  rows.push({ supply: label, 'greedy unmet need': `${((gU / n) * 100).toFixed(1)}%`, 'planner unmet need': `${((pU / n) * 100).toFixed(1)}%`, 'greedy unit-km': Math.round(gK / n), 'planner unit-km': Math.round(pK / n), 'km saved': `${((1 - pK / gK) * 100).toFixed(1)}%` });
}
console.table(rows);
