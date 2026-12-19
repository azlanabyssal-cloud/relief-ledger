// Load from inside AWS, many generators at once, against one ledger. Needs the temporary stack from
// scripts/loadgen.yaml and a signed-in AWS CLI.
//   node scripts/cloudload.js <app-url/> <generator-function-name> [workers=20] [requestsPerWorker=100] [parallel=50] [race|mixed]
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = promisify(execFile);
const [url, fn, workers = 20, count = 100, parallel = 50, mode = 'race'] = process.argv.slice(2);
if (!url || !fn) { console.error('usage: node scripts/cloudload.js <app-url/> <function> [workers] [count] [parallel] [race|mixed]'); process.exit(2); }
const region = process.env.AWS_REGION || 'ap-southeast-2';
const sandbox = randomUUID().replace(/-/g, '');
const api = async (path, body) => (await fetch(url + 'api/' + path, { method: body ? 'POST' : 'GET', headers: { 'x-sandbox': sandbox, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
await api('seed', {});
const before = (await api('state')).audit;
const dir = mkdtempSync(join(tmpdir(), 'load-'));
const t0 = Date.now();
const parts = await Promise.all(Array.from({ length: Number(workers) }, async (_, worker) => {
  const file = join(dir, `${worker}.json`);
  const { stdout } = await run('aws', ['lambda', 'invoke', '--region', region, '--function-name', fn, '--cli-read-timeout', '310', '--cli-binary-format', 'raw-in-base64-out',
    '--payload', JSON.stringify({ url, sandbox, worker, count: Number(count), parallel: Number(parallel), mode }), file]);
  if (JSON.parse(stdout).FunctionError) throw new Error(readFileSync(file, 'utf8'));
  return JSON.parse(readFileSync(file, 'utf8'));
}));
const seconds = (Date.now() - t0) / 1000;
rmSync(dir, { recursive: true });
const sum = (k) => parts.reduce((s, p) => s + p[k], 0);
const ms = parts.flatMap((p) => p.ms).sort((a, b) => a - b);
const pct = (p) => ms[Math.min(ms.length - 1, Math.floor((p / 100) * ms.length))];
const after = await api('state');
const n1 = after.needs.find((n) => n.id === 'N1');
const sent = Number(workers) * Number(count);
console.log(`${mode}: ${sent.toLocaleString()} requests from ${workers} generators x ${parallel} in flight, ${seconds.toFixed(1)} s`);
console.log(`yes ${sum('granted')}, no ${sum('refused')}, failed ${sum('failed')}, 5xx ${sum('server5xx')}, throttled and retried ${sum('throttled')}`);
console.log(`latency inside the region: p50 ${pct(50)} ms, p95 ${pct(95)} ms, p99 ${pct(99)} ms, max ${ms.at(-1)} ms`);
console.log(`books: ${after.audit.ok ? 'ok' : 'BROKEN ' + after.audit.problems.join('; ')}; ${after.audit.available} + ${after.audit.claimed} + ${after.audit.delivered} = ${after.audit.lotTotal} (started at ${before.lotTotal})`);
const good = after.audit.ok && (mode !== 'race' || (sum('granted') === 50 && n1.claimed === 50));
console.log(good ? 'PASS' : 'FAIL');
process.exit(good ? 0 : 1);
