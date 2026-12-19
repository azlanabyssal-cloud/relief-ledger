// The page and a JSON API as one function, handle(method, path, body). The local server and the Lambda
// handler both call it, so the code that runs on a laptop is the code that runs on AWS (see template.yaml).
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { open, KM } from './backend.js';
import { plan, greedy } from './planner.js';
import { verify } from './auth.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { SANDBOX_ID } from './sandbox.js';

const root = await open();
const current = new AsyncLocalStorage();   // which visitor's data this request works on
export const be = new Proxy({}, { get: (_, k) => (current.getStore() || root)[k] });
const seeded = new Set();
const MAX_SANDBOXES = Number(process.env.MAX_SANDBOXES_PER_DAY) || 500;
console.log(`Relief Ledger backend: ${be.name}`);
const page = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');

// Demo data (synthetic). Priority and location are fixed facts about each shelter, so they live here,
// not in the database: a server restart against existing data must still know them.
const LOTS = [['L1', 'GPREC', 'blanket', 60], ['L2', 'Budhwarpet', 'blanket', 35], ['L3', 'Balaji Nagar', 'jacket', 40], ['L4', 'Kallur', 'jacket', 15]];
const NEEDS = [['N1', 'Night shelter, Bus stand', 'blanket', 50, 5, 'Bus stand'], ['N2', 'Old-age home, Nandyal Road', 'blanket', 30, 4, 'Nandyal Road'], ['N3', 'Children\'s home, Kallur', 'jacket', 35, 5, 'Kallur'], ['N4', 'Pavement families, Budhwarpet', 'jacket', 25, 3, 'Budhwarpet']];
const PRIORITY = Object.fromEntries(NEEDS.map((n) => [n[0], n[4]]));
const WHERE = Object.fromEntries(NEEDS.map((n) => [n[0], KM[n[5]]]));

async function seed(reset = true) {
  await be.replace(async (to) => {
    for (const [id, pt, type, q] of LOTS) await to.addLot(id, pt, type, q);
    for (const [id, who, type, q] of NEEDS) await to.addNeed(id, who, type, q);
  }, !reset);
}

// Booting never wipes data: seed only when the table is empty. Reset is an explicit button.
if (!(await be.snapshot()).lots.length) await seed(false);


async function state() {
  let s = await be.state();
  if (!s.lots.length) { await seed(false); s = await be.state(); }   // a visitor's data expires after 24 h
  return { engine: be.name, publicDemo: process.env.PUBLIC_DEMO === '1', sandboxed: Boolean(current.getStore()), lastAudit: await root.lastAudit(), ...s, where: { lots: Object.fromEntries(s.lots.map((l) => [l.id, KM[l.point]])), needs: WHERE } };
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
const bad = (msg) => json(400, { ok: false, error: msg });
const isId = (x) => typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(x);
const isQty = (x) => Number.isInteger(x) && x > 0 && x <= 1_000_000;
const isName = (x) => x === undefined || (typeof x === 'string' && x.length >= 1 && x.length <= 40);

const DRIVE = process.env.DRIVE_ID || 'kurnool-2026';
const COORD_ONLY = new Set(['/api/seed', '/api/need', '/api/sweep', '/api/stress']);

// Permission rules (only when AUTH_SECRET is set). Reading the page, the state and the plan is public.
// Writing needs a valid token for THIS drive. Volunteers claim in their own name (the name comes from the token,
// never from the request body) and may deliver, release or redirect only their own claims. Coordinators may do
// everything, including changing a shelter's request, sweeping, resetting and stress-testing.
async function authorize(method, pathname, b, header) {
  const secret = process.env.AUTH_SECRET;
  if (!secret || method !== 'POST') return { ok: true };
  const who = verify(header, [secret, process.env.AUTH_SECRET_PREVIOUS]);
  if (!who.ok) return { ok: false, code: 401, error: 'sign in required' };
  if (who.drive !== DRIVE) return { ok: false, code: 403, error: 'this token is for another drive' };
  if (COORD_ONLY.has(pathname) && who.role !== 'coordinator') return { ok: false, code: 403, error: 'coordinators only' };
  if (['/api/deliver', '/api/release', '/api/reassign'].includes(pathname) && who.role !== 'coordinator' && isId(b.claim)) {
    const c = (await be.snapshot()).claims.find((x) => x.id === b.claim);
    if (c && c.volunteer !== who.sub) return { ok: false, code: 403, error: 'not your claim' };
  }
  return { ok: true, who };
}

async function route(method, pathname, b = {}, authHeader) {
  try {
    if (b === null || typeof b !== 'object' || Array.isArray(b)) return bad('body must be a JSON object');
    const az = await authorize(method, pathname, b, authHeader);
    if (!az.ok) return json(az.code, { ok: false, error: az.error });
    // The public demo link has no sign-in, so it may not spend money in bulk or fake the clock.
    const open_ = process.env.PUBLIC_DEMO === '1';
    if (open_ && pathname === '/api/stress') return json(403, { ok: false, error: 'the stress test is turned off on the public link' });
    if (open_ && pathname === '/api/sweep') b = {};   // sweep uses the server's time only
    if (az.who && pathname === '/api/claim') b = { ...b, volunteer: az.who.sub };   // identity comes from the token
    if (method === 'GET' && pathname === '/') return { code: 200, type: 'text/html; charset=utf-8', body: page };
    if (method === 'GET' && pathname === '/api/state') return json(200, await state());
    if (method === 'GET' && pathname === '/api/plan') return json(200, await planNow());
    if (method !== 'POST') return json(404, { error: 'not found' });
    if (pathname === '/api/seed') { await seed(); return json(200, await state()); }
    if (pathname === '/api/claim' && !((b.id === undefined || isId(b.id)) && isId(b.lot) && isId(b.need) && isQty(b.qty) && isName(b.volunteer))) return bad('claim needs lot, need (ids), qty (whole number > 0) and an optional volunteer name up to 40 characters');
    if ((pathname === '/api/deliver' || pathname === '/api/release') && !isId(b.claim)) return bad('claim id required');
    if (pathname === '/api/reassign' && !(isId(b.claim) && isId(b.need) && (b.from === undefined || isId(b.from)))) return bad('claim and need ids required');
    if (pathname === '/api/need' && !(isId(b.need) && Number.isInteger(b.asked) && b.asked >= 0 && b.asked <= 1_000_000)) return bad('need id and asked (whole number >= 0) required');
    if (pathname === '/api/claim') return json(200, await be.claim(b.id || `c-${randomUUID()}`, b.volunteer || 'volunteer', b.lot, b.need, b.qty));
    if (pathname === '/api/deliver') return json(200, await be.deliver(b.claim));
    if (pathname === '/api/release') return json(200, await be.release(b.claim));
    if (pathname === '/api/sweep') return json(200, await be.sweep(b.now));
    if (pathname === '/api/reassign') return json(200, await be.reassign(b.claim, b.need, b.from));
    if (pathname === '/api/need') return json(200, await be.changeNeed(b.need, b.asked));
    if (pathname === '/api/stress') {
      // N volunteers all try to take 1 unit of the same lot for the same shelter at the same instant.
      const n = Math.max(1, Math.min(Math.floor(Number(b.volunteers)) || 200, 500));
      const t0 = Date.now(), run = randomUUID();
      const rs = await Promise.all(Array.from({ length: n }, (_, i) => be.claim(`s${run}-${i}`, `volunteer-${i + 1}`, b.lot || 'L1', b.need || 'N1', 1)));
      return json(200, { engine: be.name, volunteers: n, won: rs.filter((r) => r.ok).length, refused: rs.filter((r) => !r.ok).length, ms: Date.now() - t0, audit: await be.audit() });
    }
    return json(404, { error: 'not found' });
  } catch (e) { return json(500, { error: String(e.message || e) }); }
}
const ROUTES = new Set(['state', 'plan', 'seed', 'claim', 'deliver', 'release', 'sweep', 'reassign', 'need', 'stress'].map((r) => `/api/${r}`));
const json = (code, body) => ({ code, type: 'application/json', body: JSON.stringify(body) });

// Observability: every request gets an id (the caller's x-request-id, else a new one), is timed, and writes ONE
// structured log line in CloudWatch Embedded Metric Format. On Lambda that line becomes searchable logs AND
// metrics (latency, 5xx, refused claims, stale redirects) with no agent and no extra service. The same id is
// returned in the x-request-id response header so one claim can be followed from the page to the log line.
let logger = (line) => { if (process.env.LOG_REQUESTS !== '0') console.log(line); };
export const setLogger = (fn) => { logger = fn; };
export async function handle(method, pathname, b = {}, authHeader, requestId, sandbox) {
  const id = typeof requestId === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(requestId) ? requestId : randomUUID();
  const t0 = performance.now();
  const sid = typeof sandbox === 'string' && SANDBOX_ID.test(sandbox) ? sandbox : null;
  let mine = null, out;
  try {   // a new visitor starts with their own copy of the demo data, up to a daily limit
    if (sid && pathname.startsWith('/api/')) {
      const ledger = root.scope(sid);
      if (seeded.has(sid)) mine = ledger;
      else if ((await ledger.snapshot()).lots.length || await root.admit(MAX_SANDBOXES)) {
        mine = ledger; await current.run(ledger, async () => { if (!(await be.snapshot()).lots.length) await seed(false); }); seeded.add(sid);
      }   // over the limit: they see the shared ledger, so the page still works
    }
    out = mine ? await current.run(mine, () => route(method, pathname, b, authHeader)) : await route(method, pathname, b, authHeader);
  } catch (e) { out = json(500, { error: String(e.message || e) }); }
  const ms = Math.round((performance.now() - t0) * 10) / 10;
  let verdict; try { const j = JSON.parse(out.body); verdict = out.code === 200 && j && typeof j === 'object' && 'ok' in j ? (j.ok ? 'ok' : j.stale ? 'stale' : 'refused') : undefined; } catch { /* page or non-json */ }
  if (pathname.startsWith('/api/')) logger(JSON.stringify({
    _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: 'ReliefLedger', Dimensions: [['Route']], Metrics: [{ Name: 'LatencyMs', Unit: 'Milliseconds' }, { Name: 'Errors5xx', Unit: 'Count' }, { Name: 'Refused', Unit: 'Count' }, { Name: 'Stale', Unit: 'Count' }] }] },
    Route: ROUTES.has(pathname) ? pathname : 'other', path: pathname.slice(0, 200), method, status: out.code, requestId: id, verdict, LatencyMs: ms, Errors5xx: out.code >= 500 ? 1 : 0, Refused: verdict === 'refused' ? 1 : 0, Stale: verdict === 'stale' ? 1 : 0 }));
  return { ...out, headers: { 'x-request-id': id } };
}

// Every ledger there is: the shared one and each visitor's. Used by the scheduled audit.
export async function everyLedger() {
  const top = root;
  return [top, ...(await top.visitors()).map((sid) => top.scope(sid))];
}
export const recordAudit = (r) => root.saveAudit(r);
