// Every mechanism, one step at a time, under load, against a running server (local or the deployed URL).
//   node scripts/prove.js <base-url>
// Each step uses its own private sandbox, so it never touches anyone else's data. A step passes only on the
// numbers it prints. Latency is as seen from this machine, with at most INFLIGHT requests in flight.
import { randomUUID } from 'node:crypto';
const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/, '');
const INFLIGHT = Number(process.env.INFLIGHT || 200);
let dropped = 0, active = 0, throttled = 0, serverErrors = 0; const waiting = [], times = [];
const slot = async () => { while (active >= INFLIGHT) await new Promise((r) => waiting.push(r)); active++; };
const free = () => { active--; waiting.shift()?.(); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function visitor() {
  const headers = { 'content-type': 'application/json', 'x-sandbox': randomUUID().replace(/-/g, '') };
  const call = async (path, body) => {
    await slot();
    const t0 = performance.now();
    try {
      for (let i = 0; ; i++) {
        let r;
        // A dropped connection is sent again, as a browser would. Claims carry one id, so a repeat cannot take stock twice.
        try { r = await fetch(`${base}/api/${path}`, body === undefined ? { headers } : { method: 'POST', headers, body: JSON.stringify(body) }); }
        catch (e) { if (i >= 8) throw e; dropped++; await sleep(50 * (i + 1)); continue; }
        if (r.status === 429 && i < 40) { throttled++; await sleep(Math.random() * 100 * 2 ** Math.min(i, 5)); continue; }
        if (r.status >= 500) serverErrors++;
        return await r.json();
      }
    } finally { times.push(performance.now() - t0); free(); }
  };
  return { call, state: () => call('state'), claim: (lot, need, qty, id = `p${randomUUID().slice(0, 20)}`) => call('claim', { id, volunteer: 'load', lot, need, qty }) };
}
const many = (n, f) => Promise.all(Array.from({ length: n }, (_, i) => f(i)));
const lot = (s, id) => s.lots.find((x) => x.id === id), need = (s, id) => s.needs.find((x) => x.id === id);

const steps = [
  ['500 volunteers want the same 50 blankets', async (v) => {
    const got = (await many(500, () => v.claim('L1', 'N1', 1))).filter((r) => r.ok).length, s = await v.state();
    return [got === 50 && need(s, 'N1').claimed === 50 && s.audit.ok, `granted ${got}, refused ${500 - got}, books ${s.audit.ok ? 'balance' : 'BROKEN'}`];
  }],
  ['one request sent 100 times (lost replies, double taps)', async (v) => {
    const id = `same${randomUUID().slice(0, 16)}`;
    const yes = (await many(100, () => v.claim('L1', 'N1', 10, id))).filter((r) => r.ok).length, s = await v.state();
    return [need(s, 'N1').claimed === 10 && s.audit.ok, `${yes} of 100 answered yes, ${need(s, 'N1').claimed} blankets taken (10 is right)`];
  }],
  ['300 bad requests', async (v) => {
    const bad = [['L1', 'N1', 0], ['L1', 'N1', -5], ['L1', 'N1', 1.5], ['L1', 'N1', 1e9], ['nope', 'N1', 1], ['L1', 'nope', 1]];
    const got = (await many(300, (i) => v.claim(...bad[i % bad.length]))).filter((r) => r.ok).length, s = await v.state();
    return [got === 0 && s.audit.ok && s.audit.claimed === 0, `${got} accepted, ${s.audit.claimed} units moved`];
  }],
  ['shelter cuts its request while the load is travelling', async (v) => {
    await v.claim('L1', 'N1', 20, 'trip1'.padEnd(12, 'x'));
    const cut = await v.call('need', { need: 'N1', asked: 5 });
    const moved = await v.call('reassign', { claim: 'trip1'.padEnd(12, 'x'), need: 'N2' });
    const s = await v.state(), n = need(s, 'N1');
    return [moved.ok && cut.surplus === 15 && n.asked === 5 && n.claimed === 0 && s.audit.ok, `${cut.surplus} no longer wanted, redirected; shelter now asks ${n.asked} (5 is right)`];
  }],
  ['reset pressed while 200 claims are arriving', async (v) => {
    await v.state();
    await Promise.all([many(100, () => v.claim('L1', 'N1', 1)), sleep(150).then(() => v.call('seed', {})), sleep(200).then(() => many(100, () => v.claim('L1', 'N1', 1)))]);
    const s = await v.state();
    return [s.audit.ok, `after reset: ${lot(s, 'L1').available} in stock, ${need(s, 'N1').claimed} on the way, books ${s.audit.ok ? 'balance' : 'BROKEN'}`];
  }],
  ['1,000 mixed actions with 80 page reads in between', async (v) => {
    const ids = [], lots = ['L1', 'L2', 'L3', 'L4'], needs = ['N1', 'N2', 'N3', 'N4'];
    const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
    let broken = 0, reads = 0;
    await v.state();
    await many(1000, async (i) => {
      if (i % 12 === 0 && reads < 80) { reads++; const s = await v.state(); if (!s.audit.ok) broken++; return; }
      const x = Math.random();
      if (x < 0.5 || !ids.length) { const id = `m${i}-${randomUUID().slice(0, 12)}`; if ((await v.claim(pick(lots), pick(needs), 1 + (i % 5), id)).ok) ids.push(id); }
      else if (x < 0.65) await v.call('deliver', { claim: pick(ids) });
      else if (x < 0.8) await v.call('release', { claim: pick(ids) });
      else if (x < 0.9) await v.call('reassign', { claim: pick(ids), need: pick(needs) });
      else await v.call('need', { need: pick(needs), asked: Math.floor(Math.random() * 60) });
    });
    const s = await v.state();
    return [broken === 0 && s.audit.ok, `${reads} reads, ${broken} saw wrong books; end: ${s.audit.available} + ${s.audit.claimed} + ${s.audit.delivered} = ${s.audit.lotTotal}`];
  }],
];

const rows = [];
for (const [name, run] of steps) {
  times.length = 0; throttled = 0; serverErrors = 0;
  const t0 = performance.now();
  const v = visitor();
  // Stop at once if the server did not give this step its own copy: the numbers would mean nothing.
  if (!(await v.state()).sandboxed && !/^http:\/\/localhost/.test(base)) throw new Error('no private sandbox from this server');
  times.length = 0;
  const [ok, proof] = await run(v);
  const sorted = times.slice().sort((a, b) => a - b), pct = (p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]);
  rows.push({ step: name, result: ok && !serverErrors ? 'PASS' : 'FAIL', proof, requests: times.length, 'p50 ms': pct(0.5), 'p99 ms': pct(0.99), '5xx': serverErrors, 'retried 429': throttled, seconds: +((performance.now() - t0) / 1000).toFixed(1) });
  console.log(`${rows.at(-1).result}  ${name}\n      ${proof}`);
}
console.table(rows.map(({ proof, ...r }) => r));
console.log(`dropped connections resent: ${dropped}`);
process.exit(rows.every((r) => r.result === 'PASS') ? 0 : 1);
