// Sustained mixed-traffic soak through the real HTTP API: many virtual volunteers and coordinators, each
// looping through realistic actions for a fixed time, with random mistakes mixed in (bad bodies, unknown ids,
// duplicate deliveries). Pass: zero 5xx, zero crashes, audit clean at the end and at every check.
// Usage: node scripts/soak.js [baseUrl] [seconds=60] [actors=150]
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const SECS = Number(process.argv[3] || 60), ACTORS = Number(process.argv[4] || 150);
const j = async (path, body) => { const t = performance.now(); const r = await fetch(base + path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: typeof body === 'string' ? body : JSON.stringify(body) }); let out = null; try { out = await r.json(); } catch { /* non-json */ } return { status: r.status, out, ms: performance.now() - t }; };
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const lat = [], codes = {}, verdicts = { granted: 0, refused: 0 }; let ops = 0, auditBad = 0, checks = 0;
const rec = (r) => { ops++; lat.push(r.ms); codes[r.status] = (codes[r.status] || 0) + 1; return r; };

await j('/api/seed', {});
const end = Date.now() + SECS * 1000;
const lots = ['L1', 'L2', 'L3', 'L4'], needs = ['N1', 'N2', 'N3', 'N4'];
async function actor(id) {
  const mine = [];
  while (Date.now() < end) {
    const x = Math.random();
    if (x < 0.45) { const r = rec(await j('/api/claim', { volunteer: `v${id}`, lot: pick(lots), need: pick(needs), qty: 1 + Math.floor(Math.random() * 4) })); if (r.out?.ok) { verdicts.granted++; } else if (r.status === 200) verdicts.refused++; }
    else if (x < 0.55) { const s = rec(await j('/api/state')); const c = s.out?.claims?.filter((k) => k.state === 'claimed'); if (c?.length) mine.push(pick(c).id); }
    else if (x < 0.70 && mine.length) rec(await j('/api/deliver', { claim: pick(mine) }));
    else if (x < 0.80 && mine.length) rec(await j('/api/release', { claim: pick(mine) }));
    else if (x < 0.86 && mine.length) rec(await j('/api/reassign', { claim: pick(mine), need: pick(needs) }));
    else if (x < 0.90) rec(await j('/api/need', { need: pick(needs), asked: Math.floor(Math.random() * 60) }));
    else if (x < 0.93) rec(await j('/api/plan'));
    else if (x < 0.97) rec(await j('/api/claim', pick(['{broken', '[]', { lot: 'L1' }, { lot: 'L1', need: 'N1', qty: 'lots' }, { lot: 'ZZ', need: 'N1', qty: 1 }])));
    else rec(await j('/api/sweep', { now: Date.now() + 3 * 3600 * 1000 * (Math.random() < 0.02 ? 1 : 0) }));
  }
}
const monitor = (async () => { while (Date.now() < end) { await new Promise((r) => setTimeout(r, 2000)); const s = await j('/api/state'); checks++; if (!s.out?.audit?.ok) { auditBad++; console.log('AUDIT FAILED', s.out?.audit?.problems); } } })();
const t0 = Date.now();
await Promise.all([...Array.from({ length: ACTORS }, (_, i) => actor(i)), monitor]);
const secs = (Date.now() - t0) / 1000;
const final = (await j('/api/state')).out.audit;
const pct = (p) => Math.round(lat.slice().sort((a, b) => a - b)[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))]);
const fiveXX = Object.entries(codes).filter(([c]) => c >= 500).reduce((t, [, n]) => t + n, 0);
console.log(`${ACTORS} actors for ${secs.toFixed(0)} s: ${ops.toLocaleString()} requests (${Math.round(ops / secs)}/s), latency p50 ${pct(50)} ms, p95 ${pct(95)} ms, p99 ${pct(99)} ms`);
console.log('status codes:', JSON.stringify(codes), `| claims granted ${verdicts.granted}, refused ${verdicts.refused}`);
console.log(`5xx: ${fiveXX} | audit checks during run: ${checks}, failed: ${auditBad} | final audit: ${final.ok ? 'ok' : 'FAIL'} (on hand ${final.available} + in transit ${final.claimed} + delivered ${final.delivered} = ${final.available + final.claimed + final.delivered} of ${final.lotTotal})`);
process.exit(fiveXX || auditBad || !final.ok ? 1 : 0);
