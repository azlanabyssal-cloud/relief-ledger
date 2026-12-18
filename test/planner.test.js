import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, greedy, km } from '../src/planner.js';
import { instance } from '../src/synth.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pt = (r) => ({ lat: 15.83 + r() * 0.09, lon: 78.03 + r() * 0.09 }); // about 10 km box, synthetic

const check = (lots, needs, res) => {
  const out = new Map(), inn = new Map();
  for (const m of res.moves) { assert.ok(m.qty > 0 && Number.isInteger(m.qty)); out.set(m.lot, (out.get(m.lot) || 0) + m.qty); inn.set(m.need, (inn.get(m.need) || 0) + m.qty); }
  for (const l of lots) assert.ok((out.get(l.id) || 0) <= l.available, 'lot oversent');
  for (const n of needs) assert.ok((inn.get(n.id) || 0) <= n.remaining, 'need oversupplied');
  for (const m of res.moves) assert.equal(lots.find((l) => l.id === m.lot).type, needs.find((n) => n.id === m.need).type);
};

test('plans never send more than a lot has or a shelter wants, and never mix item types (500 random drives)', () => {
  for (let s = 1; s <= 500; s++) { const { lots, needs } = instance(s, 4 + (s % 5), 4 + (s % 8), 0.6 + (s % 7) * 0.1); check(lots, needs, plan(lots, needs)); check(lots, needs, greedy(lots, needs)); }
});

test('never worse than greedy on priority-weighted unmet need, and never more km for the same unmet need', () => {
  for (let s = 1; s <= 500; s++) {
    const { lots, needs } = instance(s * 7, 4 + (s % 5), 4 + (s % 8), 0.5 + (s % 8) * 0.1);
    const p = plan(lots, needs), g = greedy(lots, needs);
    assert.ok(p.unmetWeighted <= g.unmetWeighted + 1e-9, `seed ${s}: optimal left more weighted need unmet`);
    if (p.unmetWeighted === g.unmetWeighted) assert.ok(p.unitKm <= g.unitKm + 1e-6, `seed ${s}: optimal drove further`);
  }
});

test('matches exhaustive search on tiny drives (2 lots, 2 shelters, one type)', () => {
  for (let s = 1; s <= 200; s++) {
    const r = rng(s * 13);
    const lots = [0, 1].map((i) => ({ id: `L${i}`, type: 'blanket', available: Math.floor(r() * 7), at: pt(r) }));
    const needs = [0, 1].map((i) => ({ id: `N${i}`, type: 'blanket', remaining: 1 + Math.floor(r() * 7), priority: 1 + Math.floor(r() * 5), at: pt(r) }));
    const score = (x) => -x.unmetWeighted * 1e6 - x.unitKm; let best = -Infinity;
    const f = (i, j, q) => ({ lot: lots[i].id, need: needs[j].id, qty: q, km: km(lots[i].at, needs[j].at) });
    for (let f00 = 0; f00 <= lots[0].available; f00++) for (let f01 = 0; f00 + f01 <= lots[0].available; f01++)
      for (let f10 = 0; f10 <= lots[1].available; f10++) for (let f11 = 0; f10 + f11 <= lots[1].available; f11++) {
        if (f00 + f10 > needs[0].remaining || f01 + f11 > needs[1].remaining) continue;
        const moves = [f(0, 0, f00), f(0, 1, f01), f(1, 0, f10), f(1, 1, f11)];
        const got0 = f00 + f10, got1 = f01 + f11;
        const unmet = needs[0].priority * (needs[0].remaining - got0) + needs[1].priority * (needs[1].remaining - got1);
        const unitKm = moves.reduce((t, m) => t + m.qty * m.km, 0);
        best = Math.max(best, score({ unmetWeighted: unmet, unitKm }));
      }
    const p = plan(lots, needs);
    assert.ok(Math.abs(score(p) - best) < 1e-3, `seed ${s}: planner ${score(p)} vs best ${best}`);
  }
});
