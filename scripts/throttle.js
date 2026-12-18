// Lambda concurrency-cap test. A gate in front of the real server behaves like a Lambda with reserved
// concurrency N: request N+1 while N are running is REJECTED with 429 and never reaches the ledger.
// 1,000 volunteers then fight over 50 units using the same retry rule as the web page (exponential backoff with
// jitter, ONE claim id per volunteer for all attempts). Pass: every volunteer gets a final answer, exactly 50
// are granted, nobody is granted twice, the ledger audit is clean.
// Usage: node scripts/throttle.js [baseUrl] [cap=25] [volunteers=1000]
import http from 'node:http';
const target = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const CAP = Number(process.argv[3] || 25), VOL = Number(process.argv[4] || 1000);
let running = 0, rejected = 0, served = 0, peak = 0;
const gate = http.createServer(async (req, res) => {
  if (running >= CAP) { rejected++; res.writeHead(429, { 'content-type': 'application/json' }); res.end('{"message":"Rate Exceeded."}'); return; }
  running++; peak = Math.max(peak, running);
  try {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await fetch(target + req.url, { method: req.method, headers: { 'content-type': 'application/json' }, body: req.method === 'POST' ? Buffer.concat(chunks) : undefined });
    res.writeHead(r.status, { 'content-type': 'application/json' }); res.end(await r.text()); served++;
  } catch { res.writeHead(502); res.end('{}'); } finally { running--; }
});
await new Promise((r) => gate.listen(0, r));
const base = `http://localhost:${gate.address().port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (p, b) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

async function call(p, b) {            // same rule as web/index.html
  for (let i = 0; ; i++) {
    try { const r = await post(p, b); if ([429, 502, 503, 504].includes(r.status) && i < 12) { await sleep(Math.random() * 60 * 2 ** Math.min(i, 6)); continue; } return { status: r.status, out: await r.json().catch(() => null), tries: i + 1 }; }
    catch { if (i >= 12) return { status: 0, out: null, tries: i + 1 }; await sleep(Math.random() * 60 * 2 ** Math.min(i, 6)); }
  }
}
await fetch(target + '/api/seed', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
await fetch(target + '/api/need', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ need: 'N1', asked: 52 }) });
const before = (await (await fetch(target + '/api/state')).json());
const t0 = Date.now();
const results = await Promise.all(Array.from({ length: VOL }, (_, i) => call('/api/claim', { id: `t${i}`, volunteer: `vol${i}`, lot: 'L2', need: 'N1', qty: 1 })));
const secs = (Date.now() - t0) / 1000;
const answered = results.filter((r) => r.status === 200).length, granted = results.filter((r) => r.out?.ok).length;
const lost = results.filter((r) => r.status !== 200).length;
const st = await (await fetch(target + '/api/state')).json();
const lot = st.lots.find((l) => l.id === 'L2'), onHand0 = before.lots.find((l) => l.id === 'L2').available;
const takenFromLot = onHand0 - lot.available;
const retries = results.reduce((t, r) => t + r.tries - 1, 0);
console.log(`cap ${CAP}, ${VOL} volunteers, ${onHand0} units on the lot: ${secs.toFixed(1)} s, gate rejected ${rejected} requests (429), peak concurrent ${peak}, retries ${retries}`);
console.log(`answered ${answered}/${VOL}, never answered ${lost}, granted ${granted}, units taken from the lot ${takenFromLot}, audit ${st.audit.ok ? 'ok' : 'FAIL ' + st.audit.problems}`);
gate.close();
const pass = lost === 0 && granted === Math.min(onHand0, 52) && takenFromLot === granted && st.audit.ok && peak <= CAP;
console.log(pass ? 'PASS' : 'FAIL'); process.exit(pass ? 0 : 1);
