// Observability: one structured line per API request, with an id that is echoed back, a verdict, a latency and
// CloudWatch metric directives. This is what lets a judge (or an on-call person) follow one claim end to end.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DDB_ENDPOINT = ''; delete process.env.TABLE; delete process.env.AUTH_SECRET;
const { handle, setLogger } = await import('../src/app.js');
const lines = []; setLogger((l) => lines.push(JSON.parse(l)));
const last = () => lines[lines.length - 1];

test('every API request logs one line with route, status, verdict, latency and an echoed request id', async () => {
  await handle('POST', '/api/seed', {});
  lines.length = 0;
  const r = await handle('POST', '/api/claim', { id: 'o1', lot: 'L1', need: 'N1', qty: 2 }, undefined, 'trace-abc-1');
  assert.equal(r.headers['x-request-id'], 'trace-abc-1');
  assert.equal(lines.length, 1);
  assert.deepEqual([last().Route, last().status, last().requestId, last().verdict], ['/api/claim', 200, 'trace-abc-1', 'ok']);
  assert.ok(last().LatencyMs >= 0);
  assert.equal(last()._aws.CloudWatchMetrics[0].Namespace, 'ReliefLedger');
});

test('refused, stale and bad requests are counted as such; a missing id is generated; a hostile id is replaced', async () => {
  lines.length = 0;
  await handle('POST', '/api/claim', { id: 'o2', lot: 'L1', need: 'N1', qty: 999999 });
  assert.equal(last().Refused, 1); assert.equal(last().Errors5xx, 0);
  await handle('POST', '/api/claim', { lot: 'L1' });                                  // 400
  assert.equal(last().status, 400);
  await handle('POST', '/api/claim', { id: 'o3', lot: 'L1', need: 'N1', qty: 1 });
  await handle('POST', '/api/reassign', { claim: 'o3', need: 'N2' });
  const stale = await handle('POST', '/api/reassign', { claim: 'o3', need: 'N2', from: 'N1' });
  assert.equal(JSON.parse(stale.body).stale, true); assert.equal(last().Stale, 1);
  const gen = await handle('GET', '/api/state');
  assert.match(gen.headers['x-request-id'], /^[0-9a-f-]{36}$/);
  const hostile = await handle('GET', '/api/state', {}, undefined, 'x\nINJECT {"a":1}');
  assert.match(hostile.headers['x-request-id'], /^[0-9a-f-]{36}$/);                 // never echoed, so logs cannot be forged
  assert.equal(lines.every((l) => typeof l.requestId === 'string'), true);
});

test('the page itself and unknown routes do not break logging', async () => {
  assert.equal((await handle('GET', '/')).code, 200);
  assert.equal((await handle('GET', '/api/nope')).code, 404);
  assert.equal(last().status, 404);
});
