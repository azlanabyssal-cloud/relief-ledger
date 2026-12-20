// A phone notification for a volunteer whose load was redirected (Web Push). The message carries no data: the
// push service learns only that something changed, and the volunteer opens the page to see what.
// VAPID (RFC 8292) needs one signed token per send, which node:crypto does without any dependency.
import { generateKeyPairSync, createPrivateKey, sign } from 'node:crypto';

// The server will POST to this address, so it must be a browser vendor's push service and nothing else.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/];
export function isPushEndpoint(x) {
  if (typeof x !== 'string' || x.length > 600) return false;
  try { const u = new URL(x); return u.protocol === 'https:' && !u.port && !u.username && PUSH_HOSTS.some((h) => h.test(u.hostname)); } catch { return false; }
}

export function newKeys() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const p = publicKey.export({ format: 'jwk' });
  return { pub: Buffer.concat([Buffer.from([4]), Buffer.from(p.x, 'base64url'), Buffer.from(p.y, 'base64url')]).toString('base64url'), jwk: privateKey.export({ format: 'jwk' }) };
}

const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
export function vapid(endpoint, keys, now = Date.now()) {
  const data = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 3600, sub: 'https://github.com/azlanabyssal-cloud/relief-ledger' })}`;
  const sig = sign('sha256', Buffer.from(data), { key: createPrivateKey({ key: keys.jwk, format: 'jwk' }), dsaEncoding: 'ieee-p1363' });
  return `vapid t=${data}.${sig.toString('base64url')}, k=${keys.pub}`;
}

// 'sent', or 'gone' when the push service will never accept this subscription (dropped, rejected or made up).
// Only a busy or broken service, or the network, throws, so the queue retries those and nothing else.
export async function push(endpoint, keys, post = fetch) {
  const r = await post(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000), headers: { authorization: vapid(endpoint, keys), ttl: '7200', urgency: 'high', 'content-length': '0' } });
  if ([400, 401, 403, 404, 410, 413].includes(r.status)) { if (r.status !== 404 && r.status !== 410) console.warn(`push rejected with ${r.status}, subscription dropped`); return 'gone'; }
  if (!r.ok) throw new Error(`push service answered ${r.status}`);
  return 'sent';
}
