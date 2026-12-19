// The stock ledger for a blanket drive. Three kinds of record:
//   lot:   `available` units of one item type at one collection point
//   need:  a shelter's request for one item type: `asked`, `claimed`, `delivered`
//   claim: a volunteer has taken `qty` from a lot to carry to a need
// The rule that makes it trustworthy: every change is ONE conditional transaction, so two
// volunteers racing for the same bundle cannot both win, and no count can go below zero.

export const lotKey = (id) => `lot#${id}`;
export const needKey = (id) => `need#${id}`;
export const claimKey = (id) => `claim#${id}`;

export function addLot(store, id, point, type, qty) { store.put(lotKey(id), { id, point, type, available: qty, total: qty, v: 0 }); }
export function addNeed(store, id, shelter, type, asked, extra = {}) { store.put(needKey(id), { id, shelter, type, asked, claimed: 0, delivered: 0, v: 0, ...extra }); }

// Volunteer takes `qty` from a lot for a need. Succeeds only if, at the instant of writing, the lot
// still has the units and the need still wants them. Otherwise nothing changes and the caller gets
// the reason, so the app can re-plan instead of sending someone to an empty shelf.
// ttlMs: a volunteer who vanishes must not hold stock forever. Default 2 hours; sweep() hands expired claims back.
export const sameClaim = (c, volunteer, lotId, needId, qty) => c.volunteer === volunteer && c.lotId === lotId && c.needId === needId && c.qty === qty;
export const CLAIM_TTL_MS = 2 * 60 * 60 * 1000;
// A claim holds stock while it is `claimed` (promised) or `picked` (the volunteer has the items in hand).
// Only a promise can expire: what is already in someone's car is never handed to another volunteer by a timer.
export const isOpen = (state) => state === 'claimed' || state === 'picked';
export const ITEM_TYPES = ['blanket', 'jacket'];
export const MAX_SHELTERS = 20;
export const lotIdFor = (lots, point, type) => lots.find((l) => l.point === point && l.type === type)?.id || `L-${point.replace(/\W+/g, '')}-${type}`;
export function claim(store, claimId, volunteer, lotId, needId, qty, now = Date.now(), ttlMs = CLAIM_TTL_MS) {
  if (!(qty > 0) || !Number.isInteger(qty)) return { ok: false, reason: 'bad quantity' };
  // Idempotent retry: the same claim id with the same details is the SAME request arriving again (a lost
  // reply, a client retry), so answer yes again without taking stock twice. Different details = refused.
  const prior = store.get(claimKey(claimId));
  if (prior) return sameClaim(prior, volunteer, lotId, needId, qty) ? { ok: true, duplicate: true } : { ok: false, reason: 'duplicate claim id' };
  const lot = store.get(lotKey(lotId));
  const need = store.get(needKey(needId));
  if (!lot || !need) return { ok: false, reason: 'unknown lot or need' };
  if (lot.type !== need.type) return { ok: false, reason: 'item types differ' };
  const r = store.transact([
    { key: lotKey(lotId), check: (l) => l && l.available >= qty, apply: (l) => ({ ...l, available: l.available - qty, v: l.v + 1 }) },
    { key: needKey(needId), check: (n) => n && n.asked - n.claimed - n.delivered >= qty, apply: (n) => ({ ...n, claimed: n.claimed + qty, v: n.v + 1 }) },
    { key: claimKey(claimId), check: (c) => c === undefined, apply: () => ({ id: claimId, volunteer, lotId, needId, qty, state: 'claimed', expiresAt: now + ttlMs }) },
  ]);
  if (r.ok) return { ok: true };
  return { ok: false, reason: r.failed.startsWith('lot') ? 'lot no longer has that many' : r.failed.startsWith('need') ? 'shelter no longer needs that many' : 'duplicate claim id' };
}

// The volunteer has the items. From now on the claim does not expire.
export function pickup(store, claimId) {
  const c = store.get(claimKey(claimId));
  if (!c) return { ok: false, reason: 'unknown claim' };
  if (c.state === 'picked') return { ok: true, duplicate: true };
  const r = store.transact([{ key: claimKey(claimId), check: (x) => x && x.state === 'claimed', apply: (x) => ({ ...x, state: 'picked' }) }]);
  return r.ok ? { ok: true } : { ok: false, reason: 'not in claimed state' };
}

// The shelter says the items reached it. It moves no stock: it records that a second party agrees with "delivered".
export function confirm(store, claimId) {
  const c = store.get(claimKey(claimId));
  if (!c) return { ok: false, reason: 'unknown claim' };
  if (c.confirmed) return { ok: true, duplicate: true };
  const r = store.transact([{ key: claimKey(claimId), check: (x) => x && x.state === 'delivered', apply: (x) => ({ ...x, confirmed: true }) }]);
  return r.ok ? { ok: true } : { ok: false, reason: 'not marked delivered yet' };
}

// A donation arrives at a collection point. The gift id makes a repeat (double tap, lost reply) count once.
export function receive(store, giftId, point, type, qty) {
  if (!(qty > 0) || !Number.isInteger(qty)) return { ok: false, reason: 'bad quantity' };
  if (!ITEM_TYPES.includes(type)) return { ok: false, reason: 'unknown item type' };
  const prior = store.get(`gift#${giftId}`);
  if (prior) return prior.point === point && prior.type === type && prior.qty === qty ? { ok: true, duplicate: true, lot: prior.lotId } : { ok: false, reason: 'duplicate gift id' };
  const id = lotIdFor([...store.items].filter(([k]) => k.startsWith('lot#')).map(([, v]) => v), point, type);
  store.transact([
    { key: lotKey(id), check: () => true, apply: (l = { id, point, type, available: 0, total: 0, v: 0 }) => ({ ...l, available: l.available + qty, total: l.total + qty, v: l.v + 1 }) },
    { key: `gift#${giftId}`, check: (g) => g === undefined, apply: () => ({ id: giftId, lotId: id, point, type, qty }) },
  ]);
  return { ok: true, lot: id };
}

// A new shelter asks for something.
export function addShelter(store, id, shelter, type, asked, priority, place) {
  if (!ITEM_TYPES.includes(type)) return { ok: false, reason: 'unknown item type' };
  const prior = store.get(needKey(id));
  if (prior) return prior.shelter === shelter && prior.type === type && prior.place === place ? { ok: true, duplicate: true } : { ok: false, reason: 'duplicate shelter id' };
  if ([...store.items.keys()].filter((k) => k.startsWith('need#')).length >= MAX_SHELTERS) return { ok: false, reason: `this drive already has ${MAX_SHELTERS} shelter requests` };
  store.put(needKey(id), { id, shelter, type, asked, claimed: 0, delivered: 0, v: 0, priority, place });
  return { ok: true };
}

// Delivered: the units leave `claimed` and become `delivered`.
// The transaction is the rule; this only puts a refusal into the same words both engines use.
const closed = (r, claimId) => (r.ok || r.failed !== claimKey(claimId) ? r : { ...r, reason: 'not in claimed state' });
// `to` is the shelter the person tapping believes the load is for; it is refused if the load has been redirected.
export function deliver(store, claimId, to) {
  const c = store.get(claimKey(claimId));
  if (!c) return { ok: false, reason: 'unknown claim' };
  if (to !== undefined && isOpen(c.state) && c.needId !== to) return { ok: false, stale: true, reason: 'this load was redirected: check where it goes now' };
  return closed(store.transact([
    { key: claimKey(claimId), check: (x) => x && isOpen(x.state), apply: (x) => ({ ...x, state: 'delivered' }) },
    { key: needKey(c.needId), check: (n) => n && n.claimed >= c.qty, apply: (n) => ({ ...n, claimed: n.claimed - c.qty, delivered: n.delivered + c.qty, v: n.v + 1 }) },
  ]), claimId);
}

// Units leave a shelter's in-transit count. If it had cut its request below what was on the road, the
// request shrinks with them, so it does not start asking again for what it said it no longer wants.
// `wanted` is kept only while the shelter still has more on the road than it now wants.
const settle = (n) => { const { wanted, ...rest } = n; return wanted !== undefined && n.asked > wanted ? n : rest; };
const freed = (n, q) => {
  const next = { ...n, claimed: n.claimed - q, v: n.v + 1 };
  if (n.wanted !== undefined) next.asked = Math.max(n.wanted, next.claimed + next.delivered);
  return settle(next);
};

// Release: a volunteer drops out or a claim expires. Units go back to the lot and to the need.
export function release(store, claimId) {
  const c = store.get(claimKey(claimId));
  if (!c) return { ok: false, reason: 'unknown claim' };
  return closed(store.transact([
    { key: claimKey(claimId), check: (x) => x && isOpen(x.state), apply: (x) => ({ ...x, state: 'released' }) },
    { key: lotKey(c.lotId), check: (l) => !!l, apply: (l) => ({ ...l, available: l.available + c.qty, v: l.v + 1 }) },
    { key: needKey(c.needId), check: (n) => n && n.claimed >= c.qty, apply: (n) => freed(n, c.qty) },
  ]), claimId);
}

// A shelter cut its request, so a volunteer already carrying units can be sent to another shelter that
// still needs that item. One transaction: the claim moves, the old shelter frees the units, the new one
// takes them only if it still wants that many right now.
export function reassign(store, claimId, newNeedId, from) {
  const c = store.get(claimKey(claimId)), n2 = store.get(needKey(newNeedId));
  if (!c || !n2) return { ok: false, reason: 'unknown claim or need' };
  if (!isOpen(c.state)) return { ok: false, reason: 'claim is not in flight' };
  // Optimistic check: the caller says which shelter it SAW the claim going to. If someone else redirected it
  // first, refuse and tell the truth instead of silently overwriting their decision.
  if (from !== undefined && c.needId !== from) return { ok: false, stale: true, reason: `claim has moved: it now goes to ${c.needId}` };
  if (c.needId === newNeedId) return { ok: false, reason: 'already going there' };
  const n1 = store.get(needKey(c.needId));
  if (n1.type !== n2.type) return { ok: false, reason: 'item types differ' };
  const r = store.transact([
    { key: claimKey(claimId), check: (x) => x && isOpen(x.state) && x.needId === c.needId, apply: (x) => ({ ...x, needId: newNeedId }) },
    { key: needKey(c.needId), check: (n) => n && n.claimed >= c.qty, apply: (n) => freed(n, c.qty) },
    { key: needKey(newNeedId), check: (n) => n && n.asked - n.claimed - n.delivered >= c.qty, apply: (n) => ({ ...n, claimed: n.claimed + c.qty, v: n.v + 1 }) },
  ]);
  return r.ok ? { ok: true } : { ok: false, reason: 'that shelter no longer needs that many' };
}

// A shelter changes its request mid-route. We never silently take units away from a volunteer who
// is already driving: the need can only shrink down to what is already committed, and the
// difference is reported as `surplus` so the planner can send those units to another shelter.
export function changeNeed(store, needId, newAsked) {
  const n = store.get(needKey(needId));
  if (!n) return { ok: false, reason: 'unknown need' };
  const committed = n.claimed + n.delivered;
  const applied = Math.max(newAsked, committed);
  const r = store.transact([{ key: needKey(needId), check: (x) => x && x.v === n.v, apply: (x) => settle({ ...x, asked: applied, wanted: newAsked, v: x.v + 1 }) }]);
  if (!r.ok) return changeNeed(store, needId, newAsked); // someone else wrote first: re-read and retry
  return { ok: true, applied, surplus: Math.max(0, committed - newAsked) };
}

// The invariant that must hold at every moment: units are neither created nor lost.
export function audit(store) {
  const problems = [];
  const sums = { lotTotal: 0, available: 0, claimed: 0, delivered: 0 };
  const byNeedClaims = new Map();
  for (const [k, v] of store.items) {
    if (k.startsWith('lot#')) { sums.lotTotal += v.total; sums.available += v.available; if (v.available < 0) problems.push(`${k} negative`); }
    if (k.startsWith('need#')) {
      sums.claimed += v.claimed; sums.delivered += v.delivered;
      if (v.claimed < 0 || v.delivered < 0) problems.push(`${k} negative`);
      if (v.claimed + v.delivered > v.asked) problems.push(`${k} over-claimed`);
    }
    if (k.startsWith('claim#') && isOpen(v.state)) byNeedClaims.set(v.needId, (byNeedClaims.get(v.needId) || 0) + v.qty);
  }
  if (sums.available + sums.claimed + sums.delivered !== sums.lotTotal) problems.push('units not conserved');
  for (const [k, v] of store.items) if (k.startsWith('need#') && (byNeedClaims.get(v.id) || 0) !== v.claimed) problems.push(`${k} claims do not add up`);
  return { ok: problems.length === 0, problems, ...sums };
}

// Hands back every in-flight claim whose time ran out. Each one goes through release(), so the same
// conditions apply: a claim delivered a moment ago cannot be released by a late sweep.
export function sweep(store, now = Date.now()) {
  let released = 0;
  for (const [k, c] of [...store.items]) {
    if (k.startsWith('claim#') && c.state === 'claimed' && c.expiresAt <= now && release(store, c.id).ok) released++;
  }
  return { released };
}
