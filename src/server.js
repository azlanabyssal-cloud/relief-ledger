// Tiny HTTP server: serves the page and a JSON API. The handlers are plain async functions on the
// backend, so the same code can run behind API Gateway + Lambda (see template.yaml).
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { open, KM } from './backend.js';
import { plan, greedy } from './planner.js';

const be = await open();
const page = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
let seq = 0;

async function seed() {
  await be.reset();
  const lots = [['L1', 'GPREC', 'blanket', 60], ['L2', 'Budhwarpet', 'blanket', 35], ['L3', 'Balaji Nagar', 'jacket', 40], ['L4', 'Kallur', 'jacket', 15]];
  for (const [id, pt, type, q] of lots) await be.addLot(id, pt, type, q);
  const needs = [['N1', 'Night shelter, Bus stand', 'blanket', 50, 5], ['N2', 'Old-age home, Nandyal Road', 'blanket', 30, 4], ['N3', 'Children\'s home, Kallur', 'jacket', 35, 5], ['N4', 'Pavement families, Budhwarpet', 'jacket', 25, 3]];
  for (const [id, who, type, q] of needs) await be.addNeed(id, who, type, q);
  PRIORITY = Object.fromEntries(needs.map((n) => [n[0], n[4]]));
  WHERE = { N1: KM['Nandyal Road'], N2: KM['Nandyal Road'], N3: KM.Kallur, N4: KM.Budhwarpet };
  seq = 0;
}
let PRIORITY = {}, WHERE = {};
await seed();

const send = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
const readBody = (req) => new Promise((r) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => r(b ? JSON.parse(b) : {})); });

async function state() {
  const s = await be.snapshot();
  return { engine: be.name, ...s, audit: await be.audit() };
}

async function planNow() {
  const s = await be.snapshot();
  const lots = s.lots.map((l) => ({ id: l.id, type: l.type, available: l.available, at: KM[l.point] }));
  const needs = s.needs.map((n) => ({ id: n.id, type: n.type, remaining: n.remaining, priority: PRIORITY[n.id] || 1, at: WHERE[n.id] }));
  const p = plan(lots, needs), g = greedy(lots, needs);
  return { plan: p, greedy: { unitKm: g.unitKm, unmetWeighted: g.unmetWeighted } };
}

http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, 'http://x');
    if (req.method === 'GET' && u.pathname === '/') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(page); }
    if (req.method === 'GET' && u.pathname === '/api/state') return send(res, 200, await state());
    if (req.method === 'GET' && u.pathname === '/api/plan') return send(res, 200, await planNow());
    if (req.method !== 'POST') return send(res, 404, { error: 'not found' });
    const b = await readBody(req);
    if (u.pathname === '/api/seed') { await seed(); return send(res, 200, await state()); }
    if (u.pathname === '/api/claim') return send(res, 200, await be.claim(`c${++seq}`, b.volunteer || 'volunteer', b.lot, b.need, b.qty));
    if (u.pathname === '/api/deliver') return send(res, 200, await be.deliver(b.claim));
    if (u.pathname === '/api/release') return send(res, 200, await be.release(b.claim));
    if (u.pathname === '/api/need') return send(res, 200, await be.changeNeed(b.need, b.asked));
    if (u.pathname === '/api/stress') {
      // N volunteers all try to take 1 unit of the same lot for the same shelter at the same instant.
      const n = Math.min(Number(b.volunteers) || 200, 500);
      const t0 = Date.now();
      const rs = await Promise.all(Array.from({ length: n }, (_, i) => be.claim(`s${++seq}`, `volunteer-${i + 1}`, b.lot || 'L1', b.need || 'N1', 1)));
      return send(res, 200, { volunteers: n, won: rs.filter((r) => r.ok).length, refused: rs.filter((r) => !r.ok).length, ms: Date.now() - t0, audit: await be.audit() });
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) { return send(res, 500, { error: String(e.message || e) }); }
}).listen(Number(process.env.PORT) || 3000, () => console.log(`Relief Ledger on http://localhost:${process.env.PORT || 3000} using ${be.name}`));
