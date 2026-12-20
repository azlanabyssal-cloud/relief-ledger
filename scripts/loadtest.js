// HTTP load test: many volunteers claim from the same pile for the same shelter at the same moment.
// Works against the local server or the deployed Function URL:  node scripts/loadtest.js [baseUrl] [rounds=5]
// In-flight cap INFLIGHT (default 200). Pass condition every round: units granted == units that exist for that claim (50), 0 oversold, audit clean.
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const rounds = Number(process.argv[3] || 5);
const sandbox = `load${Date.now().toString(36)}`;   // our own ledger: the public link will not reset the shared one
// A 429 is the platform's throttle: the request never reached the ledger, so it is safe to send again
// (backoff with jitter, as the web page does). Throttles are counted and reported, not hidden.
let throttled = 0;
async function post(p, b) {
  for (let i = 0; ; i++) {
    const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sandbox': sandbox }, body: JSON.stringify(b || {}) });
    if (r.status === 429 && i < 40) { throttled++; await new Promise((s) => setTimeout(s, Math.random() * 100 * 2 ** Math.min(i, 5))); continue; }
    const out = await r.json();
    if (r.status !== 200) { out.ok = false; out.httpStatus = r.status; }
    return out;
  }
}
// A laptop cannot open 1,000 sockets at the exact same instant (the OS resets them), so at most INFLIGHT
// requests are in flight at once; the rest start the moment a slot frees. 200 simultaneous requests all
// racing for the same item is still far past any real donation drive.
const INFLIGHT = Number(process.env.INFLIGHT || 200);
let active = 0; const waiting = [];
const slot = async () => { if (active >= INFLIGHT) await new Promise((r) => waiting.push(r)); active++; };
const free = () => { active--; waiting.shift()?.(); };
const pct = (a, p) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor((p / 100) * a.length))];

let failures = 0;
const rows = [];
for (const volunteers of [100, 200, 500, 1000]) {
  for (let r = 1; r <= rounds; r++) {
    await post('/api/seed');                         // L1 holds 60 blankets; N1 asks for 50
    const lat = [];
    const t0 = Date.now();
    const res = await Promise.all(Array.from({ length: volunteers }, async () => {
      await slot();
      const s = performance.now();
      let out; try { out = await post('/api/claim', { volunteer: 'load', lot: 'L1', need: 'N1', qty: 1 }); } finally { free(); }
      lat.push(performance.now() - s);
      return out;
    }));
    const wall = Date.now() - t0;
    const won = res.filter((x) => x.ok).length;
    const st = await (await fetch(base + '/api/state', { headers: { 'x-sandbox': sandbox } })).json();
    const n1 = st.needs.find((n) => n.id === 'N1');
    const ok = won === 50 && n1.claimed === 50 && st.audit.ok;
    if (!ok) failures++;
    rows.push({ volunteers, round: r, granted: won, refused: volunteers - won, oversold: Math.max(0, won - 50), 'p50 ms': Math.round(pct(lat, 50)), 'p95 ms': Math.round(pct(lat, 95)), 'p99 ms': Math.round(pct(lat, 99)), 'wall ms': wall, 'audit': st.audit.ok ? 'ok' : 'FAIL', pass: ok });
  }
}
console.table(rows);
const total = rows.reduce((s, r) => s + r.volunteers, 0);
console.log(`${total.toLocaleString()} claim requests over ${rows.length} rounds against ${base}. Rounds failed: ${failures}. Oversold units: ${rows.reduce((s, r) => s + r.oversold, 0)}. Throttled (429) and retried: ${throttled.toLocaleString()}.`);
process.exit(failures ? 1 : 0);
