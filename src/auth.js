// Demo-grade authentication: a signed token (HMAC-SHA256) carrying who the caller is, their role and the drive
// they belong to. This is NOT a real identity system: whoever holds AUTH_SECRET can mint any token. It exists so
// the permission rules can be built and tested now; Cognito replaces the minting step later and the rules stay.
// Off unless AUTH_SECRET is set, so the public demo keeps working with no sign-in.
import { createHmac, timingSafeEqual } from 'node:crypto';

const b64 = (x) => Buffer.from(x).toString('base64url');
const mac = (body, secret) => createHmac('sha256', secret).update(body).digest();

export function mint({ sub, role, drive, hours = 12 }, secret, now = Date.now()) {
  const body = b64(JSON.stringify({ sub, role, drive, exp: now + hours * 3600_000 }));
  return `${body}.${mac(body, secret).toString('base64url')}`;
}

// Returns { ok: true, sub, role, drive } or { ok: false } (any defect is the same answer: not signed in).
// `secret` may be one secret or a list: during key rotation the new secret signs and the previous one is still
// accepted for a short overlap (AUTH_SECRET_PREVIOUS). Removing the previous secret revokes every token it signed.
export function verify(header, secrets, now = Date.now()) {
  const list = [].concat(secrets).filter(Boolean);
  const m = /^Bearer ([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)$/.exec(header || '');
  if (!m) return { ok: false };
  const got = Buffer.from(m[2], 'base64url');
  const signedByOne = list.some((secret) => { const want = mac(m[1], secret); return got.length === want.length && timingSafeEqual(got, want); });
  if (!signedByOne) return { ok: false };
  let p; try { p = JSON.parse(Buffer.from(m[1], 'base64url').toString()); } catch { return { ok: false }; }
  if (!p || typeof p.sub !== 'string' || !['volunteer', 'coordinator'].includes(p.role) || typeof p.drive !== 'string' || !(p.exp > now)) return { ok: false };
  return { ok: true, sub: p.sub, role: p.role, drive: p.drive };
}
