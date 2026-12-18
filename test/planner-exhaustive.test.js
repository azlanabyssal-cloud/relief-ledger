// Exhaustive check of the planner on every drive of a bigger size: 3 collection points x 3 shelters, mixed item
// types, small whole-number stock. For each random drive, every possible assignment of units is enumerated and
// the planner must reach the same two-level optimum: (1) most priority-weighted need met, (2) least cost,
// where cost is the rounded distance the solver actually optimises (km x 100, as integers).
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, km } from '../src/planner.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pt = (r) => ({ lat: 15.83 + r() * 0.09, lon: 78.03 + r() * 0.09 });

function best(lots, needs) {
  const c = lots.map((l) => needs.map((n) => (l.type === n.type ? Math.round(km(l.at, n.at) * 100) : null)));
  let top = { met: -1, cost: Infinity };
  const got = needs.map(() => 0);
  const lotRec = (i, cost) => {
    if (i === lots.length) {
      const met = needs.reduce((t, n, j) => t + n.priority * got[j], 0);
      if (met > top.met || (met === top.met && cost < top.cost)) top = { met, cost };
      return;
    }
    const shelterRec = (j, left, cst) => {
      if (j === needs.length) { lotRec(i + 1, cst); return; }
      if (c[i][j] === null) { shelterRec(j + 1, left, cst); return; }
      const room = needs[j].remaining - got[j];
      for (let q = 0; q <= Math.min(left, room); q++) { got[j] += q; shelterRec(j + 1, left - q, cst + q * c[i][j]); got[j] -= q; }
    };
    shelterRec(0, lots[i].available, cost);
  };
  lotRec(0, 0);
  return top;
}

test('planner equals exhaustive search on 600 random 3x3 drives with mixed item types', () => {
  let checked = 0;
  for (let s = 1; s <= 600; s++) {
    const r = rng(s * 7919);
    const types = ['blanket', 'jacket'];
    const lots = [0, 1, 2].map((i) => ({ id: `L${i}`, type: types[Math.floor(r() * 2)], available: Math.floor(r() * 5), at: pt(r) }));
    const needs = [0, 1, 2].map((i) => ({ id: `N${i}`, type: types[Math.floor(r() * 2)], remaining: 1 + Math.floor(r() * 4), priority: 1 + Math.floor(r() * 5), at: pt(r) }));
    const b = best(lots, needs);
    const p = plan(lots, needs);
    const met = p.totalWeighted - p.unmetWeighted;
    const cost = p.moves.reduce((t, m) => t + m.qty * Math.round(m.km * 100), 0);
    assert.equal(met, b.met, `seed ${s}: weighted need met`);
    assert.equal(cost, b.cost, `seed ${s}: cost at that level`);
    // a plan must never ship more than exists or than is wanted, nor mix item types
    for (const l of lots) assert.ok(p.moves.filter((m) => m.lot === l.id).reduce((t, m) => t + m.qty, 0) <= l.available);
    for (const n of needs) assert.ok(p.moves.filter((m) => m.need === n.id).reduce((t, m) => t + m.qty, 0) <= n.remaining);
    for (const m of p.moves) assert.equal(lots.find((l) => l.id === m.lot).type, needs.find((n) => n.id === m.need).type);
    checked++;
  }
  assert.equal(checked, 600);
});
