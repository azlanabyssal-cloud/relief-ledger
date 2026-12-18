// Synthetic drives for tests and the simulation: random points in a ~10 km box around Kurnool.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pt = (r) => ({ lat: 15.83 + r() * 0.09, lon: 78.03 + r() * 0.09 });

export function instance(seed, lotsN, needsN, scarcity) {
  const r = rng(seed), types = ['blanket', 'jacket'];
  const needs = Array.from({ length: needsN }, (_, i) => ({ id: `N${i}`, type: types[Math.floor(r() * 2)], remaining: 5 + Math.floor(r() * 40), priority: 1 + Math.floor(r() * 5), at: pt(r) }));
  const demand = { blanket: 0, jacket: 0 }; needs.forEach((n) => (demand[n.type] += n.remaining));
  const lots = Array.from({ length: lotsN }, (_, i) => { const type = types[i % 2]; return { id: `L${i}`, type, available: 0, at: pt(r) }; });
  for (const t of types) { const mine = lots.filter((l) => l.type === t); const total = Math.round(demand[t] * scarcity); mine.forEach((l, k) => (l.available = Math.floor(total / mine.length) + (k < total % mine.length ? 1 : 0))); }
  return { lots, needs };
}

