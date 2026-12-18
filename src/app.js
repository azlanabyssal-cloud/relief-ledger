// Tiny HTTP server: serves the page and a JSON API. The backend functions are plain async functions, so the
// backend, so the same code can run behind API Gateway + Lambda (see template.yaml).
import { readFileSync } from 'node:fs';
import { open, KM } from './backend.js';
import { plan, greedy } from './planner.js';

export const be = await open();
console.log(`Relief Ledger backend: ${be.name}`);
const page = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
let seq = 0;

// Demo data (synthetic). Priority and location are fixed facts about each shelter, so they live here,
// not in the database: a server restart against existing data must still know them.
const LOTS = [['L1', 'GPREC', 'blanket', 60], ['L2', 'Budhwarpet', 'blanket', 35], ['L3', 'Balaji Nagar', 'jacket', 40], ['L4', 'Kallur', 'jacket', 15]];
const NEEDS = [['N1', 'Night shelter, Bus stand', 'blanket', 50, 5, 'Bus stand'], ['N2', 'Old-age home, Nandyal Road', 'blanket', 30, 4, 'Nandyal Road'], ['N3', 'Children\'s home, Kallur', 'jacket', 35, 5, 'Kallur'], ['N4', 'Pavement families, Budhwarpet', 'jacket', 25, 3, 'Budhwarpet']];
const PRIORITY = Object.fromEntries(NEEDS.map((n) => [n[0], n[4]]));
const WHERE = Object.fromEntries(NEEDS.map((n) => [n[0], KM[n[5]]]));

async function seed(reset = true) {
  if (reset) await be.reset();
  for (const [id, pt, type, q] of LOTS) await be.addLot(id, pt, type, q);
  for (const [id, who, type, q] of NEEDS) await be.addNeed(id, who, type, q);
  seq = 0;
}

// Booting never wipes data: seed only when the table is empty. Reset is an explicit button.
if (!(await be.snapshot()).lots.length) await seed(false);


async function state() {
  const s = await be.snapshot();
  return { engine: be.name, ...s, audit: await be.audit(), where: { lots: Object.fromEntries(s.lots.map((l) => [l.id, KM[l.point]])), needs: WHERE } };
}

async function planNow() {
  const s = await be.snapshot();
  const lots = s.lots.map((l) => ({ id: l.id, type: l.type, available: l.available, at: KM[l.point] }));
  const needs = s.needs.map((n) => ({ id: n.id, type: n.type, remaining: n.remaining, priority: PRIORITY[n.id] || 1, at: WHERE[n.id] }));
  const p = plan(lots, needs), g = greedy(lots, needs);
  return { plan: p, greedy: { unitKm: g.unitKm, unmetWeighted: g.unmetWeighted } };
}


// One function for every route. The local server and the Lambda handler both call it, so what runs
// on a laptop is what runs behind API Gateway.
export async function handle(method, pathname, b = {}) {
  try {
    if (method === 'GET' && pathname === '/') return { code: 200, type: 'text/html; charset=utf-8', body: page };
    if (method === 'GET' && pathname === '/api/state') return json(200, await state());
    if (method === 'GET' && pathname === '/api/plan') return json(200, await planNow());
    if (method !== 'POST') return json(404, { error: 'not found' });
    if (pathname === '/api/seed') { await seed(); return json(200, await state()); }
    if (pathname === '/api/claim') return json(200, await be.claim(`c${++seq}-${Date.now()}`, b.volunteer || 'volunteer', b.lot, b.need, b.qty));
    if (pathname === '/api/deliver') return json(200, await be.deliver(b.claim));
    if (pathname === '/api/release') return json(200, await be.release(b.claim));
    if (pathname === '/api/sweep') return json(200, await be.sweep(b.now));
    if (pathname === '/api/reassign') return json(200, await be.reassign(b.claim, b.need));
    if (pathname === '/api/need') return json(200, await be.changeNeed(b.need, b.asked));
    if (pathname === '/api/stress') {
      // N volunteers all try to take 1 unit of the same lot for the same shelter at the same instant.
      const n = Math.min(Number(b.volunteers) || 200, 500);
      const t0 = Date.now(), run = Date.now();
      const rs = await Promise.all(Array.from({ length: n }, (_, i) => be.claim(`s${run}-${i}`, `volunteer-${i + 1}`, b.lot || 'L1', b.need || 'N1', 1)));
      return json(200, { engine: be.name, volunteers: n, won: rs.filter((r) => r.ok).length, refused: rs.filter((r) => !r.ok).length, ms: Date.now() - t0, audit: await be.audit() });
    }
    return json(404, { error: 'not found' });
  } catch (e) { return json(500, { error: String(e.message || e) }); }
}
const json = (code, body) => ({ code, type: 'application/json', body: JSON.stringify(body) });
