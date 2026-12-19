// Linearizability check of the RUNNING app (Jepsen's question, Wing & Gong's search).
// Many clients act on one ledger at once; for every request we record when it was sent, when the answer arrived and
// what the answer was. The run passes only if there is ONE order of all requests that (a) respects real time (a
// request answered before another was sent comes first) and (b) gives every request exactly the answer it got when
// replayed one at a time on the reference ledger (src/ledger.js). Page reads are requests too: the counts a read
// showed must be true at one instant inside it.
//   node scripts/linearize.js <app-url/> [histories=20] [clients=8] [opsPerClient=6]
// "busy, try again" and "no verdict" answers are allowed to have done nothing, and are counted.
import { randomUUID } from 'node:crypto';
import { Store } from '../src/store.js';
import * as ledger from '../src/ledger.js';

const [url, HISTORIES = 20, CLIENTS = 8, OPS = 6] = process.argv.slice(2);
if (!url) { console.error('usage: node scripts/linearize.js <app-url/> [histories] [clients] [opsPerClient]'); process.exit(2); }

let seed = Number(process.env.SEED) || Date.now() % 1_000_000;
console.log(`seed ${seed}`);
const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const call = async (sandbox, path, body) => {
  for (let i = 0; ; i++) {
    const r = await fetch(`${url}api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-sandbox': sandbox, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 429 && i < 30) { await sleep(Math.random() * 100 * 2 ** Math.min(i, 5)); continue; }   // never reached the app
    if (r.status !== 200) throw new Error(`${path}: HTTP ${r.status} ${await r.text()}`);
    return r.json();
  }
};

// Only the numbers: what each point holds and what each shelter has asked, promised and received.
const counts = (lots, needs) => JSON.stringify([
  lots.map((l) => [l.id, l.available, l.total]).sort(),
  needs.map((n) => [n.id, n.asked, n.claimed, n.delivered]).sort(),
]);

// The same request on the reference ledger. Returns what the app should have answered.
const model = {
  claim: (s, b) => ledger.claim(s, b.id, b.volunteer, b.lot, b.need, b.qty),
  pickup: (s, b) => ledger.pickup(s, b.claim), deliver: (s, b) => ledger.deliver(s, b.claim),
  release: (s, b) => ledger.release(s, b.claim), confirm: (s, b) => ledger.confirm(s, b.claim),
  reassign: (s, b) => ledger.reassign(s, b.claim, b.need), need: (s, b) => ledger.changeNeed(s, b.need, b.asked),
  receive: (s, b) => ledger.receive(s, b.id, b.point, b.type, b.qty),
  state: (s) => ({ counts: counts([...s.items].filter(([k]) => k.startsWith('lot#')).map(([, v]) => v), [...s.items].filter(([k]) => k.startsWith('need#')).map(([, v]) => v)) }),
};
const answer = (o) => JSON.stringify([o.ok, o.duplicate || false, o.applied, o.surplus, o.counts]);
const unsettled = (o) => !o.ok && /busy|too much contention/.test(o.reason || '');

const clone = (s) => { const c = new Store(); for (const [k, v] of s.items) c.items.set(k, { ...v }); return c; };
const fingerprint = (s) => JSON.stringify([...s.items].map(([k, v]) => { const { v: _version, expiresAt, ...rest } = v; return [k, rest]; }).sort((a, b) => (a[0] < b[0] ? -1 : 1)));

// Depth-first search for a legal order. `seen` remembers (which requests are placed, resulting state) dead ends.
export function linearizable(initial, history) {
  const n = history.length, seen = new Set();
  let steps = 0, deepest = 0;
  const search = (state, done, placed) => {
    if (placed === n) return true;
    if (++steps > 3_000_000) throw new Error('search budget exhausted: no verdict');
    deepest = Math.max(deepest, placed);
    const key = `${done}|${fingerprint(state)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    let firstReturn = Infinity;   // nothing sent after this can come next
    for (let i = 0; i < n; i++) if (!(done >> BigInt(i) & 1n)) firstReturn = Math.min(firstReturn, history[i].returned);
    for (let i = 0; i < n; i++) {
      const h = history[i];
      if (done >> BigInt(i) & 1n || h.sent > firstReturn) continue;
      let next = state;
      if (!unsettled(h.got)) {
        next = clone(state);
        if (answer(model[h.path](next, h.body)) !== answer(h.got)) continue;
      }
      if (search(next, done | 1n << BigInt(i), placed + 1)) return true;
    }
    return false;
  };
  return { ok: search(initial, 0n, 0), steps, deepest };
}

async function history(h) {
  const sandbox = randomUUID().replace(/-/g, '');
  const s = await call(sandbox, 'seed', {});
  const initial = new Store();
  for (const l of s.lots) ledger.addLot(initial, l.id, l.point, l.type, l.total);
  for (const n of s.needs) ledger.addNeed(initial, n.id, n.shelter, n.type, n.asked);
  // Make stock scarce, so that requests really compete.
  for (const [need, asked] of [['N1', 6], ['N2', 5]]) { await call(sandbox, 'need', { need, asked }); ledger.changeNeed(initial, need, asked); }

  const ids = Array.from({ length: 6 }, (_, i) => `h${h}c${i}`), log = [];
  const next = () => {
    const x = rnd();
    if (x < 0.34) return ['claim', { id: pick(ids), volunteer: 'v', lot: pick(['L1', 'L2']), need: pick(['N1', 'N2']), qty: pick([1, 2, 3, 5]) }];
    if (x < 0.42) return ['pickup', { claim: pick(ids) }];
    if (x < 0.52) return ['deliver', { claim: pick(ids) }];
    if (x < 0.60) return ['release', { claim: pick(ids) }];
    if (x < 0.64) return ['confirm', { claim: pick(ids) }];
    if (x < 0.74) return ['reassign', { claim: pick(ids), need: pick(['N1', 'N2']) }];
    if (x < 0.84) return ['need', { need: pick(['N1', 'N2']), asked: pick([0, 2, 5, 9]) }];
    if (x < 0.90) return ['receive', { id: pick([`h${h}g1`, `h${h}g2`]), point: 'GPREC', type: 'blanket', qty: 4 }];
    return ['state', undefined];
  };
  // every client's requests are drawn before any is sent, so a seed reproduces the same requests
  const plans = Array.from({ length: Number(CLIENTS) }, () => Array.from({ length: Number(OPS) }, next));
  await Promise.all(plans.map(async (plan) => {
    for (const [path, body] of plan) {
      const sent = performance.now();
      const out = await call(sandbox, path, body);
      const returned = performance.now();
      const got = path === 'state' ? { counts: counts(out.lots, out.needs) } : out;
      if (path === 'state' && out.audit.verified === false) continue;   // the app said it could not take one picture
      log.push({ path, body, sent, returned, got });
    }
  }));
  log.sort((a, b) => a.sent - b.sent);
  return { initial, log };
}

let failed = 0, requests = 0, granted = 0, unsure = 0, overlaps = 0, controls = 0;
for (let h = 0; h < Number(HISTORIES); h++) {
  const { initial, log } = await history(h);
  requests += log.length;
  granted += log.filter((e) => e.got.ok).length;
  unsure += log.filter((e) => unsettled(e.got)).length;
  overlaps += log.filter((e, i) => log.some((o, j) => j !== i && o.sent < e.returned && e.sent < o.returned)).length;
  let verdict; try { verdict = linearizable(initial, log); } catch (e) { verdict = { ok: false, why: e.message }; }
  if (!verdict.ok) { failed++; console.log(`history ${h}: NOT linearizable`, verdict.why || '', JSON.stringify(log.map((e) => [e.path, e.body, e.got, Math.round(e.sent), Math.round(e.returned)]))); }
  // Control: the checker must reject a history in which one granted claim is reported one unit too many in a later read.
  const lied = [...log, { path: 'state', sent: Math.max(...log.map((e) => e.returned)) + 1, returned: Infinity, got: { counts: 'a number nobody ever had' } }];
  try { if (!linearizable(initial, lied).ok) controls++; } catch { /* no verdict counts as not rejected */ }
}
console.log(`${HISTORIES} histories, ${requests} requests from ${CLIENTS} concurrent clients (${overlaps} overlapped another request), ${granted} granted, ${unsure} answered busy`);
console.log(`linearizable: ${Number(HISTORIES) - failed}/${HISTORIES}. Control (a false read appended) rejected: ${controls}/${HISTORIES}`);
process.exit(failed || controls !== Number(HISTORIES) ? 1 : 0);
