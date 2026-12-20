// Real sign-in, end to end, on the signed-in stack: node scripts/prove-signin.mjs
// Makes three temporary Cognito users with random passwords (never printed or saved), signs them in the way the
// sign-in screen does, runs a claim and a redirect with their tokens, deletes them, and writes docs/aws-real-signin.txt.
// It resets the signed-in stack's ledger, so run it only while that ledger holds made-up data.
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export async function check(as, log) {
  let failed = 0;
  const expect = (what, ok, detail) => { log(`${ok ? 'PASS' : 'FAIL'}  ${what}${ok ? '' : `: ${JSON.stringify(detail)}`}`); if (!ok) failed++; };
  const state = async () => (await as.asha('GET', '/api/state')).body;

  let r = await as.coordinator('POST', '/api/seed');
  expect('coordinator resets the made-up ledger', r.status === 200, r);
  r = await as.asha('POST', '/api/seed');
  expect('a volunteer cannot reset it (403)', r.status === 403, r);
  r = await as.asha('POST', '/api/claim', { volunteer: 'someone else', lot: 'L1', need: 'N1', qty: 10 });
  expect('volunteer Asha takes 10', r.status === 200 && r.body.ok === true, r);
  const claim = (await state()).claims.find((c) => c.needId === 'N1' && c.qty === 10);
  expect('the load is under the signed-in name, not the name in the request', claim && claim.volunteer !== 'someone else', claim);
  r = await as.ravi('POST', '/api/release', { claim: claim?.id });
  expect('another volunteer cannot cancel it (403 not your claim)', r.status === 403 && r.body.error === 'not your claim', r);
  r = await as.coordinator('POST', '/api/need', { need: 'N1', asked: 0 });
  expect('coordinator: the night shelter now needs none', r.status === 200 && r.body.ok === true, r);
  r = await as.coordinator('POST', '/api/reassign', { claim: claim?.id, need: 'N2', from: 'N1' });
  expect('coordinator redirects the load', r.status === 200 && r.body.ok === true, r);
  expect('Asha now sees the new shelter', (await state()).claims.find((c) => c.id === claim?.id)?.needId === 'N2', claim);
  return failed;
}

async function main() {
  const region = 'ap-southeast-2', stack = 'relief-ledger-secure';
  const aws = (args, input) => execFileSync('aws', [...args, '--region', region, '--output', 'json', ...(input ? ['--cli-input-json', 'file:///dev/stdin'] : [])], { encoding: 'utf8', input: input && JSON.stringify(input), env: { ...process.env, AWS_PAGER: '' } });
  const out = Object.fromEntries(JSON.parse(aws(['cloudformation', 'describe-stacks', '--stack-name', stack])).Stacks[0].Outputs.map((o) => [o.OutputKey, o.OutputValue]));
  const tag = randomBytes(3).toString('hex'), pool = out.UserPoolId, made = [], lines = [];
  const log = (l) => { console.log(l); lines.push(l); };
  let failed = 1;
  try {
    const as = {};
    for (const [who, group] of [['coordinator', 'coordinator'], ['asha', 'volunteer'], ['ravi', 'volunteer']]) {
      const Username = `test-${who}-${tag}`, Password = `${randomBytes(18).toString('base64url')}aA1!`;
      aws(['cognito-idp', 'admin-create-user'], { UserPoolId: pool, Username, MessageAction: 'SUPPRESS' });
      made.push(Username);
      aws(['cognito-idp', 'admin-set-user-password'], { UserPoolId: pool, Username, Password, Permanent: true });
      aws(['cognito-idp', 'admin-add-user-to-group'], { UserPoolId: pool, Username, GroupName: group });
      const res = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, { method: 'POST', headers: { 'content-type': 'application/x-amz-json-1.1', 'x-amz-target': 'AWSCognitoIdentityProviderService.InitiateAuth' }, body: JSON.stringify({ ClientId: out.ClientId, AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: Username, PASSWORD: Password } }) });
      const token = (await res.json()).AuthenticationResult?.AccessToken;
      if (!token) throw new Error(`${who} could not sign in (HTTP ${res.status})`);
      log(`PASS  ${who} signs in with a password and gets a token`);
      as[who] = async (method, path, body) => {
        const x = await fetch(new URL(path, out.Url), { method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body || {}) : undefined });
        return { status: x.status, body: await x.json().catch(() => ({})) };
      };
    }
    failed = await check(as, log);
  } finally {
    for (const Username of made) { try { aws(['cognito-idp', 'admin-delete-user'], { UserPoolId: pool, Username }); } catch { console.error(`delete this test user by hand: ${Username}`); process.exitCode = 1; } }
    log(`${made.length} temporary test users deleted`);
  }
  if (failed) { process.exitCode = 1; return console.log('Not saved: something failed.'); }
  writeFileSync(new URL('../docs/aws-real-signin.txt', import.meta.url), `# node scripts/prove-signin.mjs   (${new Date().toISOString().slice(0, 10)}, ${region}, temporary test accounts, not real volunteers)\n${lines.join('\n')}\n`);
  console.log('Saved docs/aws-real-signin.txt');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
