import test from 'node:test';
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { isPushEndpoint, newKeys, vapid, push } from '../src/push.js';
import { memPushStore } from '../src/push-store.js';
import { deliver } from '../src/push-job.js';
import { redirects } from '../src/notice-job.js';
import { handle } from '../src/app.js';

const ENDPOINT = 'https://fcm.googleapis.com/fcm/send/abc';

test('only a browser vendor push service is accepted as an address', () => {
  for (const ok of [ENDPOINT, 'https://web.push.apple.com/x', 'https://updates.push.services.mozilla.com/wpush/v2/x']) assert.ok(isPushEndpoint(ok), ok);
  for (const no of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com.evil.test/x', 'https://evil.test/?fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://u@fcm.googleapis.com/x', 5]) assert.ok(!isPushEndpoint(no), String(no));
});

test('the VAPID header is signed by the key it names, for that push service only', () => {
  const keys = newKeys();
  const [, jwt, k] = vapid(ENDPOINT, keys).match(/^vapid t=(\S+), k=(\S+)$/);
  const [head, body, sig] = jwt.split('.');
  const pub = Buffer.from(k, 'base64url');
  const key = createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') } });
  assert.ok(verify('sha256', Buffer.from(`${head}.${body}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(body, 'base64url')).aud, 'https://fcm.googleapis.com');
});

test('a dropped subscription is forgotten; a failing push service sends only that message back to the queue', async () => {
  const store = memPushStore();
  await store.save('sbx#a', 'Asha', ENDPOINT);
  await store.save('sbx#a', 'Ravi', ENDPOINT + '2');
  const msg = (id, volunteer) => ({ messageId: id, body: JSON.stringify({ detail: { drive: 'sbx#a', volunteer } }) });
  const send = async (url) => { if (url.endsWith('2')) return push(url, await store.keys(), async () => ({ status: 503, ok: false })); return push(url, await store.keys(), async () => ({ status: 410 })); };
  const out = await deliver({ Records: [msg('1', 'Asha'), msg('2', 'Ravi'), msg('3', 'nobody')] }, store, send);
  assert.deepEqual(out.batchItemFailures, [{ itemIdentifier: '2' }]);
  assert.equal(await store.find('sbx#a', 'Asha'), undefined);
});

test('the notice names the drive the load belongs to, without its data generation', () => {
  const image = (needId) => ({ pk: { S: 'sbx#abc12345#g0123' }, sk: { S: 'claim#c1' }, needId: { S: needId }, volunteer: { S: 'Asha' }, qty: { N: '10' } });
  const [e] = redirects([{ eventName: 'MODIFY', dynamodb: { OldImage: image('N1'), NewImage: image('N2') } }], 's');
  assert.equal(JSON.parse(e.Detail).drive, 'sbx#abc12345');
});

test('subscribe refuses an address that is not a push service, and the page gets the public key only', async () => {
  const post = async (b) => (await handle('POST', '/api/subscribe', b, undefined, undefined, 'cccccccccccc')).code;
  assert.equal(await post({ volunteer: 'Asha', endpoint: 'https://evil.test/x' }), 400);
  assert.equal(await post({ volunteer: 'Asha', endpoint: ENDPOINT }), 200);
  const state = JSON.parse((await handle('GET', '/api/state')).body);
  assert.match(state.pushKey, /^B[\w-]{86}$/);
  assert.ok(!JSON.stringify(state).includes('"d":'));
});

test('a rejected address is dropped; only a busy service is retried', async () => {
  const keys = newKeys();
  for (const status of [400, 401, 403, 404, 410, 413]) assert.equal(await push(ENDPOINT, keys, async () => ({ status, ok: false })), 'gone');
  for (const status of [429, 500, 503]) await assert.rejects(push(ENDPOINT, keys, async () => ({ status, ok: false })));
});
