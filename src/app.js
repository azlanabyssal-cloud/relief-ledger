// The page and a JSON API as one function, handle(method, path, body). The local server and the Lambda
// handler both call it, so the code that runs on a laptop is the code that runs on AWS (see template.yaml).
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { open, KM } from './backend.js';
import { plan, greedy } from './planner.js';
import { verify } from './auth.js';
import { ITEM_TYPES } from './ledger.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { SANDBOX_ID } from './sandbox.js';
import { connect } from './ledger-ddb.js';
import { pushStore, memPushStore } from './push-store.js';
import { isPushEndpoint } from './push.js';

const root = await open();
const alerts = process.env.TABLE || process.env.DDB_ENDPOINT ? pushStore(connect()) : memPushStore();
const driveOf = new AsyncLocalStorage();   // whose ledger this request is on, as the notice sender names it
const current = new AsyncLocalStorage();   // which visitor's data this request works on
export const be = new Proxy({}, { get: (_, k) => (current.getStore() || root)[k] });
const seeded = new Set();
const MAX_SANDBOXES = Number(process.env.MAX_SANDBOXES_PER_DAY) || 500;
console.log(`Relief Ledger backend: ${be.name}`);
const asset = (name) => readFileSync(new URL(`../web/${name}`, import.meta.url), 'utf8');
const page = asset('index.html'), script = asset('app.js'), signin = asset('signin.js'), worker = asset('sw.js');
// With sign-in on, the same script file also carries the sign-in screen and the two public ids it needs.
const scriptFor = () => (process.env.SIGN_IN !== 'cognito' ? script : `window.RL_AUTH = ${JSON.stringify({ clientId: process.env.CLIENT_ID, endpoint: `https://cognito-idp.${process.env.AWS_REGION}.amazonaws.com/` })};\n${signin}\n${script}`);

// Demo data (synthetic). Priority and location are fixed facts about each shelter, so they live here,
// not in the database: a server restart against existing data must still know them.
const LOTS = [['L1', 'GPREC', 'blanket', 60], ['L2', 'Budhwarpet', 'blanket', 35], ['L3', 'Balaji Nagar', 'jacket', 40], ['L4', 'Kallur', 'jacket', 15]];
const NEEDS = [['N1', 'Night shelter, Bus stand', 'blanket', 50, 5, 'Bus stand'], ['N2', 'Old-age home, Nandyal Road', 'blanket', 30, 4, 'Nandyal Road'], ['N3', 'Children\'s home, Kallur', 'jacket', 35, 5, 'Kallur'], ['N4', 'Pavement families, Budhwarpet', 'jacket', 25, 3, 'Budhwarpet']];
const PRIORITY = Object.fromEntries(NEEDS.map((n) => [n[0], n[4]]));
const WHERE = Object.fromEntries(NEEDS.map((n) => [n[0], KM[n[5]]]));
// A shelter added from the page carries its own place and priority; older seeded data is looked up by id.
const whereIs = (n) => KM[n.place] || WHERE[n.id];

async function seed(reset = true) {
  await be.replace(async (to) => {
    for (const [id, pt, type, q] of LOTS) await to.addLot(id, pt, type, q);
    for (const [id, who, type, q, priority, place] of NEEDS) await to.addNeed(id, who, type, q, { priority, place });
  }, !reset);
}

// Booting never wipes data: seed only when the table is empty. Reset is an explicit button.
if (!(await be.snapshot()).lots.length) await seed(false);


// Every load still on the way, and the latest 200 finished ones: a long drive must not grow each refresh without end.
const recent = (claims) => {
  const open = [], done = [];
  for (const c of claims) (c.state === 'claimed' || c.state === 'picked' ? open : done).push(c);
  return open.concat(done.sort((a, b) => b.expiresAt - a.expiresAt).slice(0, 200));
};

async function state() {
  let s = await be.state();
  if (!s.lots.length) { await seed(false); s = await be.state(); }   // a visitor's data expires after 24 h
  return { engine: be.name, publicDemo: process.env.PUBLIC_DEMO === '1', sandboxed: Boolean(current.getStore()), lastAudit: await root.lastAudit(), ...s, claims: recent(s.claims), places: Object.keys(KM), pushKey: (await alerts.keys()).pub, where: { lots: Object.fromEntries(s.lots.map((l) => [l.id, KM[l.point]])), needs: Object.fromEntries(s.needs.map((n) => [n.id, whereIs(n)])) } };
}

async function planNow() {
  const s = await be.snapshot();
  const lots = s.lots.map((l) => ({ id: l.id, type: l.type, available: l.available, at: KM[l.point] }));
  const needs = s.needs.map((n) => ({ id: n.id, type: n.type, remaining: n.remaining, priority: n.priority || PRIORITY[n.id] || 1, at: whereIs(n) }));
  const p = plan(lots, needs), g = greedy(lots, needs);
  return { plan: p, greedy: { unitKm: g.unitKm, unmetWeighted: g.unmetWeighted } };
}


// One function for every route. The local server and the Lambda handler both call it, so what runs
// on a laptop is what runs behind API Gateway.
const bad = (msg) => json(400, { ok: false, error: msg });
const isId = (x) => typeof x === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(x);
const isQty = (x) => Number.isInteger(x) && x > 0 && x <= 1_000_000;
const isName = (x) => x === undefined || (typeof x === 'string' && x.length >= 1 && x.length <= 40);

const isPlace = (x) => typeof x === 'string' && Object.hasOwn(KM, x);
const isText = (x, max) => typeof x === 'string' && x.trim().length >= 1 && x.length <= max;
const optionalId = (x) => x === undefined || isId(x);
const upTo = (x, max) => isQty(x) && x <= max;

// What each route accepts. A rule returns why a body is refused, or nothing.
const needsClaim = (b) => !isId(b.claim) && 'claim id required';
const REFUSE = {
  '/api/claim': (b) => !(optionalId(b.id) && isId(b.lot) && isId(b.need) && isQty(b.qty) && isName(b.volunteer))
    && 'claim needs lot, need (ids), qty (whole number > 0) and an optional volunteer name up to 40 characters',
  '/api/pickup': needsClaim, '/api/confirm': needsClaim, '/api/deliver': needsClaim, '/api/release': needsClaim,
  '/api/reassign': (b) => !(isId(b.claim) && isId(b.need) && optionalId(b.from)) && 'claim and need ids required',
  '/api/need': (b) => !(isId(b.need) && Number.isInteger(b.asked) && b.asked >= 0 && b.asked <= 1_000_000) && 'asked must be a whole number from 0 to 1,000,000, for a known shelter',
  '/api/receive': (b) => !(optionalId(b.id) && isPlace(b.point) && ITEM_TYPES.includes(b.type) && upTo(b.qty, 1000))
    && 'donation needs a known collection point, an item type and 1 to 1000 items',
  '/api/shelter': (b) => !(optionalId(b.id) && isText(b.shelter, 40) && ITEM_TYPES.includes(b.type) && isPlace(b.place) && upTo(b.asked, 1000) && upTo(b.priority, 5))
    && 'shelter needs a name, an item type, a known place, 1 to 1000 items and priority 1 to 5',
};

const DRIVE = process.env.DRIVE_ID || 'kurnool-2026';
const COORD_ONLY = new Set(['/api/seed', '/api/need', '/api/sweep', '/api/stress', '/api/receive', '/api/shelter', '/api/confirm']);

// Permission rules (only when AUTH_SECRET is set). Reading the page, the state and the plan is public.
// Writing needs a valid token for THIS drive. Volunteers claim in their own name (the name comes from the token,
// never from the request body) and may deliver, release or redirect only their own claims. Coordinators may do
// everything, including changing a shelter's request, sweeping, resetting and stress-testing.
// With SIGN_IN=cognito (template-secure.yaml) the caller is whoever API Gateway's JWT authorizer verified; the
// app never reads a token itself. Otherwise a signed demo token applies when AUTH_SECRET is set.
const cognitoUser = (identity) => {
  const groups = String(identity?.['cognito:groups'] ?? '').replace(/^\[|\]$/g, '').split(/[\s,]+/);
  const role = ['coordinator', 'volunteer'].find((r) => groups.includes(r)), sub = identity?.username;
  return role && sub ? { ok: true, sub, role, drive: DRIVE } : { ok: false };
};
async function authorize(method, pathname, b, header, identity) {
  const secret = process.env.AUTH_SECRET, cognito = process.env.SIGN_IN === 'cognito';
  if ((!secret && !cognito) || method !== 'POST') return { ok: true };
  const who = cognito ? cognitoUser(identity) : verify(header, [secret, process.env.AUTH_SECRET_PREVIOUS]);
  if (!who.ok) return identity ? { ok: false, code: 403, error: 'your account has no role on this drive' } : { ok: false, code: 401, error: 'sign in required' };
  if (who.drive !== DRIVE) return { ok: false, code: 403, error: 'this token is for another drive' };
  if (COORD_ONLY.has(pathname) && who.role !== 'coordinator') return { ok: false, code: 403, error: 'coordinators only' };
  if (['/api/pickup', '/api/deliver', '/api/release', '/api/reassign'].includes(pathname) && who.role !== 'coordinator' && isId(b.claim)) {
    const c = (await be.snapshot()).claims.find((x) => x.id === b.claim);
    if (c && c.volunteer !== who.sub) return { ok: false, code: 403, error: 'not your claim' };
  }
  return { ok: true, who };
}

async function route(method, pathname, b = {}, authHeader, identity) {
  try {
    if (b === null || typeof b !== 'object' || Array.isArray(b)) return bad('body must be a JSON object');
    const az = await authorize(method, pathname, b, authHeader, identity);
    if (!az.ok) return json(az.code, { ok: false, error: az.error });
    // The public demo link has no sign-in, so it may not spend money in bulk or fake the clock.
    const open_ = process.env.PUBLIC_DEMO === '1';
    if (open_ && pathname === '/api/stress') return json(403, { ok: false, error: 'the stress test is turned off on the public link' });
    if (open_ && pathname === '/api/sweep') b = {};   // sweep uses the server's time only
    if (az.who && pathname === '/api/claim') b = { ...b, volunteer: az.who.sub };   // identity comes from the token
    // The copy nobody owns: a browser always sends its own sandbox id, so only a script lands here. No wiping it.
    if (open_ && !az.who && pathname === '/api/seed' && !current.getStore()) return json(403, { ok: false, error: 'the shared demo data cannot be reset from the public link' });
    if (method === 'GET' && pathname === '/') return { code: 200, type: 'text/html; charset=utf-8', body: page };
    if (method === 'GET' && pathname === '/app.js') return { code: 200, type: 'text/javascript; charset=utf-8', body: scriptFor() };
    if (method === 'GET' && pathname === '/sw.js') return { code: 200, type: 'text/javascript; charset=utf-8', body: worker };
    if (method === 'GET' && pathname === '/api/state') return json(200, await state());
    if (method === 'GET' && pathname === '/api/plan') return json(200, await planNow());
    if (method !== 'POST') return json(404, { error: 'not found' });
    if (pathname === '/api/seed') { await seed(); return json(200, await state()); }
    if (pathname === '/api/claim' && b.volunteer === undefined) b = { ...b, volunteer: 'volunteer' };
    if (pathname === '/api/subscribe') {
      const name = az.who ? az.who.sub : b.volunteer;
      if (!isText(name, 40) || !isPushEndpoint(b.endpoint)) return bad('subscribe needs a volunteer name and a browser push address');
      await alerts.save(driveOf.getStore() || 'root', name.toWellFormed(), b.endpoint);
      return json(200, { ok: true });
    }
    const refusal = REFUSE[pathname]?.(b);
    if (refusal) return bad(refusal);
    if (pathname === '/api/claim') return json(200, await be.claim(b.id || `c-${randomUUID()}`, b.volunteer.toWellFormed(), b.lot, b.need, b.qty));
    if (pathname === '/api/receive') return json(200, await be.receive(b.id || `g-${randomUUID()}`, b.point, b.type, b.qty));
    if (pathname === '/api/shelter') return json(200, await be.addShelter(b.id || `N-${randomUUID().slice(0, 8)}`, b.shelter.trim().toWellFormed(), b.type, b.asked, b.priority, b.place));
    if (pathname === '/api/confirm') return json(200, await be.confirm(b.claim));
    if (pathname === '/api/pickup') return json(200, await be.pickup(b.claim));
    if (pathname === '/api/deliver') return json(200, await be.deliver(b.claim, typeof b.to === 'string' ? b.to : undefined));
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
  } catch (e) { return failure(e); }
}
const ROUTES = new Set(['state', 'plan', 'seed', 'claim', 'confirm', 'pickup', 'receive', 'shelter', 'deliver', 'release', 'sweep', 'reassign', 'need', 'stress', 'subscribe'].map((r) => `/api/${r}`));
// The cause goes to the log, never to the visitor.
const failure = (e) => ({ ...json(500, { ok: false, reason: 'server error, try again', error: 'server error' }), cause: `${e?.name}: ${e?.message}`.slice(0, 300) });
const json = (code, body) => ({ code, type: 'application/json', body: JSON.stringify(body) });

// Observability: every request gets an id (the caller's x-request-id, else a new one), is timed, and writes ONE
// structured log line in CloudWatch Embedded Metric Format. On Lambda that line becomes searchable logs AND
// metrics (latency, 5xx, refused claims, stale redirects) with no agent and no extra service. The same id is
// returned in the x-request-id response header so one claim can be followed from the page to the log line.
let logger = (line) => { if (process.env.LOG_REQUESTS !== '0') console.log(line); };
export const setLogger = (fn) => { logger = fn; };
export async function handle(method, pathname, b = {}, authHeader, requestId, sandbox, identity) {
  const id = typeof requestId === 'string' && /^[A-Za-z0-9_.:-]{1,64}$/.test(requestId) ? requestId : randomUUID();
  const t0 = performance.now();
  // A signed-in drive is one shared ledger: a header must not open a fresh copy beside it.
  const sid = process.env.SIGN_IN !== 'cognito' && typeof sandbox === 'string' && SANDBOX_ID.test(sandbox) ? sandbox : null;
  let mine = null, out;
  try {   // a new visitor starts with their own copy of the demo data, up to a daily limit
    if (sid && pathname.startsWith('/api/')) {
      const ledger = root.scope(sid);
      if (seeded.has(sid)) mine = ledger;
      else if ((await ledger.snapshot()).lots.length || await root.admit(MAX_SANDBOXES)) {
        mine = ledger; await current.run(ledger, async () => { if (!(await be.snapshot()).lots.length) await seed(false); }); seeded.add(sid);
      }   // over the limit: they see the shared ledger, so the page still works
    }
    out = mine ? await driveOf.run(`sbx#${sid}`, () => current.run(mine, () => route(method, pathname, b, authHeader, identity))) : await route(method, pathname, b, authHeader, identity);
  } catch (e) { out = failure(e); }
  const ms = Math.round((performance.now() - t0) * 10) / 10;
  let verdict; try { const j = JSON.parse(out.body); verdict = out.code === 200 && j && typeof j === 'object' && 'ok' in j ? (j.ok ? 'ok' : j.stale ? 'stale' : 'refused') : undefined; } catch { /* page or non-json */ }
  if (pathname.startsWith('/api/')) logger(JSON.stringify({
    _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: process.env.METRIC_NS || 'ReliefLedger', Dimensions: [['Route'], []], Metrics: [{ Name: 'LatencyMs', Unit: 'Milliseconds' }, { Name: 'Errors5xx', Unit: 'Count' }, { Name: 'Refused', Unit: 'Count' }, { Name: 'Stale', Unit: 'Count' }] }] },
    Route: ROUTES.has(pathname) ? pathname : 'other', path: pathname.slice(0, 200), method, status: out.code, requestId: id, verdict, error: out.cause, LatencyMs: ms, Errors5xx: out.code >= 500 ? 1 : 0, Refused: verdict === 'refused' ? 1 : 0, Stale: verdict === 'stale' ? 1 : 0 }));
  const { cause, ...answer } = out;
  return { ...answer, headers: { 'x-request-id': id } };
}

// Every ledger there is: the shared one and each visitor's. Used by the scheduled audit.
export async function everyLedger() {
  const top = root;
  return [top, ...(await top.visitors()).map((sid) => top.scope(sid))];
}
export const recordAudit = (r) => root.saveAudit(r);
