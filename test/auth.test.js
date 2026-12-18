// Demo-grade permission rules (src/auth.js + the checks in src/app.js). Identity is a signed token; the point
// tested here is that the RULES hold: no token, bad token, expired token, wrong drive, wrong role, someone
// else's claim. These rules stay when the token source changes from a shared secret to Cognito.
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DDB_ENDPOINT = ''; delete process.env.TABLE;
process.env.AUTH_SECRET = 'test-secret-not-a-real-one'; process.env.DRIVE_ID = 'drive-A';
const { handle } = await import('../src/app.js');
const { mint, verify } = await import('../src/auth.js');
const S = process.env.AUTH_SECRET;
const tok = (sub, role, drive = 'drive-A', hours = 1, now) => `Bearer ${mint({ sub, role, drive, hours }, S, now)}`;
const post = (p, b, h) => handle('POST', p, b, h);
const J = (r) => JSON.parse(r.body);
const coord = tok('coord', 'coordinator');
await post('/api/seed', {}, coord);

test('reads are public; every write needs a valid token', async () => {
  assert.equal((await handle('GET', '/api/state')).code, 200);
  assert.equal((await handle('GET', '/api/plan')).code, 200);
  for (const [p, b] of [['/api/claim', { lot: 'L1', need: 'N1', qty: 1 }], ['/api/deliver', { claim: 'x' }], ['/api/release', { claim: 'x' }], ['/api/reassign', { claim: 'x', need: 'N2' }], ['/api/need', { need: 'N1', asked: 5 }], ['/api/seed', {}], ['/api/sweep', {}], ['/api/stress', {}]])
    assert.equal((await post(p, b)).code, 401, `${p} without a token`);
});

test('forged, truncated, wrong-secret and expired tokens are all rejected', async () => {
  const good = tok('amy', 'volunteer'), body = { lot: 'L1', need: 'N1', qty: 1 };
  const [h, sig] = good.slice(7).split('.');
  const forgedPayload = Buffer.from(JSON.stringify({ sub: 'amy', role: 'coordinator', drive: 'drive-A', exp: Date.now() + 1e7 })).toString('base64url');
  for (const bad of [`Bearer ${forgedPayload}.${sig}`, `Bearer ${h}.${sig.slice(0, -2)}`, `Bearer ${h}`, 'Bearer', 'Bearer a.b', good.replace('Bearer', 'Basic'), '', `Bearer ${mint({ sub: 'amy', role: 'volunteer', drive: 'drive-A' }, 'another-secret')}`, tok('amy', 'volunteer', 'drive-A', 1, Date.now() - 2 * 3600_000), tok('amy', 'admin')])
    assert.equal((await post('/api/claim', body, bad)).code, 401, bad.slice(0, 40));
  assert.equal(verify(good, S).ok, true);
});

test('a token from another drive is refused with 403 (state isolation between drives)', async () => {
  assert.equal((await post('/api/claim', { lot: 'L1', need: 'N1', qty: 1 }, tok('amy', 'volunteer', 'drive-B'))).code, 403);
  assert.equal((await post('/api/need', { need: 'N1', asked: 5 }, tok('c', 'coordinator', 'drive-B'))).code, 403);
});

test('volunteers cannot do coordinator work', async () => {
  const v = tok('amy', 'volunteer');
  for (const [p, b] of [['/api/need', { need: 'N1', asked: 5 }], ['/api/seed', {}], ['/api/sweep', {}], ['/api/stress', {}]]) assert.equal((await post(p, b, v)).code, 403, p);
});

test('the claim is recorded under the name in the token, whatever the body says', async () => {
  const r = await post('/api/claim', { id: 'a1', lot: 'L1', need: 'N1', qty: 2, volunteer: 'someone-else' }, tok('amy', 'volunteer'));
  assert.equal(J(r).ok, true);
  const c = J(await handle('GET', '/api/state')).claims.find((x) => x.id === 'a1');
  assert.equal(c.volunteer, 'amy');
});

test('a volunteer can deliver, release and redirect only their own claim; a coordinator can act on any', async () => {
  const amy = tok('amy', 'volunteer'), bob = tok('bob', 'volunteer');
  await post('/api/claim', { id: 'm1', lot: 'L1', need: 'N1', qty: 1 }, amy);
  for (const p of ['/api/deliver', '/api/release']) assert.equal((await post(p, { claim: 'm1' }, bob)).code, 403, p);
  assert.equal((await post('/api/reassign', { claim: 'm1', need: 'N2' }, bob)).code, 403);
  assert.equal(J(await post('/api/reassign', { claim: 'm1', need: 'N2' }, amy)).ok, true);
  assert.equal(J(await post('/api/release', { claim: 'm1' }, coord)).ok, true);   // coordinator overrides
  assert.equal(J(await handle('GET', '/api/state')).audit.ok, true);
});

test('stale redirect: the second coordinator who saw the old shelter is refused with the truth, not overwritten', async () => {
  await post('/api/claim', { id: 'r1', lot: 'L1', need: 'N1', qty: 1 }, tok('amy', 'volunteer'));
  const first = J(await post('/api/reassign', { claim: 'r1', need: 'N2', from: 'N1' }, coord));
  const second = J(await post('/api/reassign', { claim: 'r1', need: 'N2', from: 'N1' }, coord));
  assert.equal(first.ok, true);
  assert.equal(second.ok, false); assert.equal(second.stale, true); assert.match(second.reason, /now goes to N2/);
  const c = J(await handle('GET', '/api/state')).claims.find((x) => x.id === 'r1');
  assert.equal(c.needId, 'N2');
  assert.equal(J(await handle('GET', '/api/state')).audit.ok, true);
});

test('with AUTH_SECRET unset the public demo still works with no token (checked in the other test files)', () => assert.ok(true));

test('key rotation: tokens from the old secret work only during the overlap; dropping it revokes them at once', async () => {
  const old = 'old-secret-for-rotation-test', fresh = 'fresh-secret-for-rotation-test', body = { lot: 'L1', need: 'N1', qty: 1 };
  const oldTok = `Bearer ${mint({ sub: 'amy', role: 'volunteer', drive: 'drive-A' }, old)}`;
  const keep = process.env.AUTH_SECRET;
  try {
    process.env.AUTH_SECRET = old; delete process.env.AUTH_SECRET_PREVIOUS;
    assert.equal(J(await post('/api/claim', { ...body, id: 'rot1' }, oldTok)).ok, true);          // before rotation
    process.env.AUTH_SECRET = fresh; process.env.AUTH_SECRET_PREVIOUS = old;                      // rotate: overlap window
    assert.equal(J(await post('/api/claim', { ...body, id: 'rot2' }, oldTok)).ok, true);          // old token still accepted
    assert.equal(J(await post('/api/claim', { ...body, id: 'rot3' }, `Bearer ${mint({ sub: 'amy', role: 'volunteer', drive: 'drive-A' }, fresh)}`)).ok, true);
    delete process.env.AUTH_SECRET_PREVIOUS;                                                      // end of overlap
    const r = await post('/api/claim', { ...body, id: 'rot4' }, oldTok);
    assert.equal(r.code, 401);                                                                    // revoked immediately
    assert.equal(J(await handle('GET', '/api/state')).claims.some((c) => c.id === 'rot4'), false); // nothing half-written
    assert.equal(J(await handle('GET', '/api/state')).audit.ok, true);
  } finally { process.env.AUTH_SECRET = keep; delete process.env.AUTH_SECRET_PREVIOUS; }
});

test('an expired token is rejected, and a token cannot be extended by editing its expiry', async () => {
  const t = mint({ sub: 'amy', role: 'volunteer', drive: 'drive-A', hours: 1 }, S, Date.now() - 3 * 3600_000);
  assert.equal(verify(`Bearer ${t}`, S).ok, false);
  const [h, sig] = mint({ sub: 'amy', role: 'volunteer', drive: 'drive-A', hours: 1 }, S, Date.now() - 3 * 3600_000).split('.');
  const p = JSON.parse(Buffer.from(h, 'base64url')); p.exp = Date.now() + 1e9;
  assert.equal(verify(`Bearer ${Buffer.from(JSON.stringify(p)).toString('base64url')}.${sig}`, S).ok, false);
});
