import test from 'node:test';
import assert from 'node:assert/strict';
import { handle } from '../src/app.js';
import { handler as lambda } from '../src/lambda.js';
import { forward, handler, redirects } from '../src/notice-job.js';

const as = (username, group) => ({ username, 'cognito:groups': `[${group}]` });
const post = async (p, b, identity, sandbox) => { const r = await handle('POST', p, b, undefined, undefined, sandbox, identity); return { code: r.code, ...JSON.parse(r.body) }; };

test('cognito drive: no identity 401, no role 403, volunteers cannot coordinate, names come from the token', async () => {
  process.env.SIGN_IN = 'cognito';
  try {
    assert.equal((await post('/api/seed', {})).code, 401);
    assert.equal((await post('/api/seed', {}, as('x', 'stranger'))).code, 403);
    assert.equal((await post('/api/seed', {}, as('asha', 'volunteer'))).code, 403);
    assert.equal((await post('/api/seed', {}, as('ravi', 'coordinator'))).code, 200);
    assert.equal((await post('/api/claim', { id: 'own-claim-1', lot: 'L1', need: 'N1', qty: 2, volunteer: 'someone else' }, as('asha', 'volunteer'), 'aaaaaaaaaaaa')).ok, true);
    const state = JSON.parse((await handle('GET', '/api/state')).body);   // the sandbox header did not open a second ledger
    assert.equal(state.claims.find((c) => c.id === 'own-claim-1').volunteer, 'asha');
    assert.equal((await post('/api/deliver', { claim: 'own-claim-1' }, as('kiran', 'volunteer'))).code, 403);
  } finally { delete process.env.SIGN_IN; }
});

test('a client cannot forge an identity in headers or body', async () => {
  process.env.SIGN_IN = 'cognito';
  try {
    const out = await lambda({ requestContext: { http: { method: 'POST' } }, rawPath: '/api/seed', headers: { authorization: 'Bearer anything' }, body: JSON.stringify({ identity: as('ravi', 'coordinator') }) });
    assert.equal(out.statusCode, 401);
  } finally { delete process.env.SIGN_IN; }
});

test('public demo: a script without a sandbox cannot reset the shared ledger, a visitor can reset their own', async () => {
  process.env.PUBLIC_DEMO = '1';
  try {
    assert.equal((await post('/api/seed', {})).code, 403);
    assert.equal((await post('/api/seed', {}, undefined, 'bbbbbbbbbbbb')).code, 200);
  } finally { delete process.env.PUBLIC_DEMO; }
});

const image = (needId) => ({ sk: { S: 'claim#c1' }, needId: { S: needId }, volunteer: { S: 'Asha' }, qty: { N: '10' } });
const moved = { eventName: 'MODIFY', dynamodb: { OldImage: image('N1'), NewImage: image('N2') } };

test('only a change of shelter becomes a ClaimRedirected event, and a rejected event is retried', async () => {
  const same = { eventName: 'MODIFY', dynamodb: { OldImage: image('N1'), NewImage: image('N1') } };
  const [e, ...rest] = redirects([same, { eventName: 'INSERT', dynamodb: { NewImage: image('N1') } }, moved], 's');
  assert.equal(rest.length, 0);
  assert.deepEqual(JSON.parse(e.Detail), { drive: 'root', claim: 'c1', volunteer: 'Asha', qty: 10, from: 'N1', to: 'N2' });
  await assert.rejects(forward({ Records: [moved] }, async () => ({ FailedEntryCount: 1 })));
  // as Lambda calls it (event, context, callback): the callback must never be mistaken for the sender
  assert.deepEqual(await handler({ Records: [] }, {}, () => assert.fail('callback used as sender')), { redirected: 0 });
  assert.equal(handler.length, 1);
});

test('the sign-in screen is served only by the signed-in drive', async () => {
  const script = async () => (await handle('GET', '/app.js')).body;
  assert.ok(!(await script()).includes('RL_AUTH ='));
  Object.assign(process.env, { SIGN_IN: 'cognito', CLIENT_ID: 'client-1' });
  try {
    const out = await script();
    assert.match(out, /^window\.RL_AUTH = \{"clientId":"client-1"/);
    new Function(out);   // the two files joined still parse
  } finally { delete process.env.SIGN_IN; delete process.env.CLIENT_ID; }
});
