import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.js';
import { addLot, addNeed, claim, deliver, release, reassign, changeNeed, audit, sweep, needKey, lotKey, claimKey } from '../src/ledger.js';

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

test('two volunteers racing for the last 5 blankets: exactly one wins', () => {
  const s = new Store(); addLot(s, 'L1', 'GPREC', 'blanket', 5); addNeed(s, 'N1', 'Shelter A', 'blanket', 10); addNeed(s, 'N2', 'Shelter B', 'blanket', 10);
  const a = claim(s, 'c1', 'ravi', 'L1', 'N1', 5);
  const b = claim(s, 'c2', 'sita', 'L1', 'N2', 5);
  assert.equal(a.ok, true); assert.equal(b.ok, false); assert.match(b.reason, /lot no longer/);
  assert.equal(audit(s).ok, true);
});

test('cannot claim more than the shelter still needs, or a zero/negative/fractional amount', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 50); addNeed(s, 'N1', 'S', 'blanket', 4);
  assert.equal(claim(s, 'c1', 'v', 'L1', 'N1', 5).ok, false);
  for (const q of [0, -1, 1.5, NaN]) assert.equal(claim(s, 'c', 'v', 'L1', 'N1', q).ok, false);
  assert.equal(claim(s, 'c2', 'v', 'L1', 'N1', 4).ok, true);
  assert.equal(audit(s).ok, true);
});

test('item types must match', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'jacket', 5); addNeed(s, 'N1', 'S', 'blanket', 5);
  assert.equal(claim(s, 'c1', 'v', 'L1', 'N1', 1).ok, false);
});

test('reusing a claim id cannot double-take stock', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 10); addNeed(s, 'N1', 'S', 'blanket', 10);
  assert.equal(claim(s, 'same', 'v', 'L1', 'N1', 3).ok, true);
  assert.equal(claim(s, 'same', 'v', 'L1', 'N1', 3).duplicate, true);   // a repeat is answered, not applied again
  assert.equal(claim(s, 'same', 'v', 'L1', 'N1', 5).ok, false);          // same id, different details: refused
  assert.equal(s.get(lotKey('L1')).available, 7);
});

test('release puts units back; deliver moves them to delivered; no double release or deliver', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 10); addNeed(s, 'N1', 'S', 'blanket', 10);
  claim(s, 'c1', 'v', 'L1', 'N1', 4); claim(s, 'c2', 'v', 'L1', 'N1', 3);
  assert.equal(release(s, 'c1').ok, true); assert.equal(release(s, 'c1').ok, false);
  assert.equal(deliver(s, 'c2').ok, true); assert.equal(deliver(s, 'c2').ok, false);
  assert.equal(release(s, 'c2').ok, false); // already delivered, cannot be taken back
  const n = s.get(needKey('N1')); assert.deepEqual([n.claimed, n.delivered], [0, 3]);
  assert.equal(audit(s).ok, true);
});

test('shelter cuts its request mid-route: never below what is already committed, surplus reported', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 30); addNeed(s, 'N1', 'S', 'blanket', 20);
  claim(s, 'c1', 'v', 'L1', 'N1', 12);
  const r = changeNeed(s, 'N1', 5);
  assert.deepEqual([r.applied, r.surplus], [12, 7]);
  assert.equal(audit(s).ok, true);
  assert.equal(changeNeed(s, 'N1', 40).applied, 40);
});

test('the audit really catches corruption (it is not vacuous)', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 10); addNeed(s, 'N1', 'S', 'blanket', 10);
  claim(s, 'c1', 'v', 'L1', 'N1', 4);
  const bad = s.get(lotKey('L1')); bad.available += 1; s.put(lotKey('L1'), bad);
  assert.equal(audit(s).ok, false);
});

test('50 random interleavings of 60 volunteers: stock conserved, nothing over-claimed, no negatives', () => {
  for (let seed = 1; seed <= 50; seed++) {
    const r = rng(seed); const s = new Store();
    for (let i = 0; i < 4; i++) addLot(s, `L${i}`, `P${i}`, i % 2 ? 'jacket' : 'blanket', 20 + Math.floor(r() * 30));
    for (let i = 0; i < 5; i++) addNeed(s, `N${i}`, `S${i}`, i % 2 ? 'jacket' : 'blanket', 10 + Math.floor(r() * 40));
    const live = [];
    for (let step = 0; step < 600; step++) {
      const x = r();
      if (x < 0.55) { const L = `L${Math.floor(r() * 4)}`, N = `N${Math.floor(r() * 5)}`, id = `c${step}`; if (claim(s, id, `v${step % 60}`, L, N, 1 + Math.floor(r() * 8)).ok) live.push(id); }
      else if (x < 0.7 && live.length) release(s, live.splice(Math.floor(r() * live.length), 1)[0]);
      else if (x < 0.85 && live.length) deliver(s, live.splice(Math.floor(r() * live.length), 1)[0]);
      else changeNeed(s, `N${Math.floor(r() * 5)}`, Math.floor(r() * 60));
      const a = audit(s); assert.ok(a.ok, `seed ${seed} step ${step}: ${a.problems.join('; ')}`);
    }
  }
});

test('reassign moves a stranded claim to another shelter in one step and the audit stays clean', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 40); addNeed(s, 'N1', 'A', 'blanket', 20); addNeed(s, 'N2', 'B', 'blanket', 15);
  claim(s, 'c1', 'v', 'L1', 'N1', 12);
  changeNeed(s, 'N1', 5); // shelter A cut its request: 12 units are now surplus
  assert.equal(reassign(s, 'c1', 'N2').ok, true);
  const [a, b] = [s.get(needKey('N1')), s.get(needKey('N2'))];
  assert.deepEqual([a.claimed, b.claimed], [0, 12]);
  assert.equal(audit(s).ok, true);
  assert.equal(reassign(s, 'c1', 'N2').ok, false); // already there
  claim(s, 'c2', 'v', 'L1', 'N2', 3);
  assert.equal(reassign(s, 'c2', 'N1').ok, true); // N1 needs 5 now, 3 fits
  assert.equal(audit(s).ok, true);
});

test('reassign refuses when the new shelter cannot take that many, or the item differs', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 40); addLot(s, 'L2', 'P', 'jacket', 10); addNeed(s, 'N1', 'A', 'blanket', 20); addNeed(s, 'N2', 'B', 'blanket', 5); addNeed(s, 'N3', 'C', 'jacket', 10);
  claim(s, 'c1', 'v', 'L1', 'N1', 12);
  assert.equal(reassign(s, 'c1', 'N2').ok, false); // only wants 5
  assert.equal(reassign(s, 'c1', 'N3').ok, false); // jackets
  assert.equal(audit(s).ok, true);
});

test('a delivered or released claim cannot be acted on again, even when other claims keep the shelter busy', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 40); addNeed(s, 'N1', 'S', 'blanket', 30);
  claim(s, 'a', 'v', 'L1', 'N1', 5); claim(s, 'b', 'v', 'L1', 'N1', 5); claim(s, 'c', 'v', 'L1', 'N1', 5);
  release(s, 'a'); deliver(s, 'b');
  const before = JSON.stringify([...s.items]);
  assert.equal(deliver(s, 'a').ok, false); // released, then "delivered"
  assert.equal(release(s, 'b').ok, false); // delivered, then "released"
  assert.equal(JSON.stringify([...s.items]), before, 'a refused action must change nothing');
  assert.equal(audit(s).ok, true);
});

test('reassign refuses a different item even when the other shelter has room', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 40); addNeed(s, 'N1', 'A', 'blanket', 20); addNeed(s, 'N3', 'C', 'jacket', 50);
  claim(s, 'c1', 'v', 'L1', 'N1', 12);
  assert.equal(reassign(s, 'c1', 'N3').ok, false);
  assert.equal(s.get(needKey('N3')).claimed, 0);
});

test('the audit flags a shelter holding more than it asked for, even when total units still balance', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 40); addNeed(s, 'N1', 'S', 'blanket', 20);
  claim(s, 'c1', 'v', 'L1', 'N1', 12);
  const n = s.get(needKey('N1')); n.asked = 5; s.put(needKey('N1'), n); // asked 5, but 12 are committed
  const a = audit(s);
  assert.equal(a.ok, false); assert.ok(a.problems.some((p) => /over-claimed/.test(p)));
});

// Edge cases (each one is a row in EDGE_CASES.md)
test('edge: unknown ids, zero, negative, fractional and over-stock claims are refused and change nothing', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 5); addNeed(s, 'N1', 'S', 'blanket', 9);
  const before = JSON.stringify([...s.items]);
  for (const [id, lot, need, q] of [['a', 'LX', 'N1', 1], ['b', 'L1', 'NX', 1], ['c', 'L1', 'N1', 0], ['d', 'L1', 'N1', -2], ['e', 'L1', 'N1', 1.5], ['f', 'L1', 'N1', 6], ['g', 'L1', 'N1', NaN]]) {
    assert.equal(claim(s, id, 'v', lot, need, q).ok, false, `${id} should be refused`);
  }
  assert.equal(JSON.stringify([...s.items]), before);
});

test('edge: the same claim id sent twice (a retried request) grants only once', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 5); addNeed(s, 'N1', 'S', 'blanket', 9);
  assert.equal(claim(s, 'dup', 'v', 'L1', 'N1', 2).ok, true);
  assert.equal(claim(s, 'dup', 'v', 'L1', 'N1', 2).duplicate, true);
  assert.equal(s.get(lotKey('L1')).available, 3);
});

test('edge: delivering or releasing an unknown claim is refused; double delivery is refused', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 5); addNeed(s, 'N1', 'S', 'blanket', 9);
  assert.equal(deliver(s, 'ghost').ok, false); assert.equal(release(s, 'ghost').ok, false);
  claim(s, 'a', 'v', 'L1', 'N1', 2);
  assert.equal(deliver(s, 'a').ok, true); assert.equal(deliver(s, 'a').ok, false);
  assert.equal(audit(s).ok, true);
});

test('edge: a request cut below what is already committed is clamped, never negative', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 20); addNeed(s, 'N1', 'S', 'blanket', 10);
  claim(s, 'a', 'v', 'L1', 'N1', 6); deliver(s, 'a'); claim(s, 'b', 'v', 'L1', 'N1', 3);
  const r = changeNeed(s, 'N1', 0);
  assert.equal(r.applied, 9); assert.equal(r.surplus, 9);
  assert.equal(audit(s).ok, true);
});

test('edge: a shelter that wants more later can be claimed again after releases', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 10); addNeed(s, 'N1', 'S', 'blanket', 4);
  claim(s, 'a', 'v', 'L1', 'N1', 4); assert.equal(claim(s, 'b', 'v', 'L1', 'N1', 1).ok, false);
  changeNeed(s, 'N1', 8); assert.equal(claim(s, 'b', 'v', 'L1', 'N1', 4).ok, true);
  release(s, 'a'); assert.equal(claim(s, 'c', 'v', 'L1', 'N1', 4).ok, true);
  assert.equal(audit(s).ok, true);
});

test('expiry: a claim whose volunteer vanished is handed back by sweep; others are untouched', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 10); addNeed(s, 'N1', 'S', 'blanket', 10);
  const t0 = 1_000_000;
  claim(s, 'old', 'v', 'L1', 'N1', 3, t0, 1000);        // expires at t0+1000
  claim(s, 'fresh', 'v', 'L1', 'N1', 2, t0, 10_000);    // still valid
  claim(s, 'done', 'v', 'L1', 'N1', 1, t0, 1000); deliver(s, 'done'); // delivered before it could expire
  assert.deepEqual(sweep(s, t0 + 5000), { released: 1 });
  assert.equal(s.get(claimKey('old')).state, 'released');
  assert.equal(s.get(claimKey('fresh')).state, 'claimed');
  assert.equal(s.get(claimKey('done')).state, 'delivered');
  assert.equal(s.get(lotKey('L1')).available, 10 - 2 - 1);   // 3 came back
  assert.equal(audit(s).ok, true);
  assert.deepEqual(sweep(s, t0 + 5000), { released: 0 });     // running it again changes nothing
});

test('idempotent retry: the same claim id with the same details answers yes again and takes stock once', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 10); addNeed(s, 'N1', 'S', 'blanket', 10);
  assert.deepEqual(claim(s, 'k1', 'v', 'L1', 'N1', 3), { ok: true });
  assert.deepEqual(claim(s, 'k1', 'v', 'L1', 'N1', 3), { ok: true, duplicate: true });
  assert.equal(s.get(lotKey('L1')).available, 7);                 // 3 taken once, not twice
  assert.equal(claim(s, 'k1', 'v', 'L1', 'N1', 4).ok, false);     // same id, different quantity: refused
  assert.equal(claim(s, 'k1', 'other', 'L1', 'N1', 3).ok, false); // same id, different volunteer: refused
  deliver(s, 'k1');
  assert.equal(claim(s, 'k1', 'v', 'L1', 'N1', 3).duplicate, true); // still answers truthfully after delivery
  assert.equal(audit(s).ok, true);
});

test('reassign with a "from" shelter: a stale view is refused and told where the claim really is', () => {
  const s = new Store(); addLot(s, 'L1', 'P', 'blanket', 10); for (const n of ['N1', 'N2', 'N3']) addNeed(s, n, n, 'blanket', 10);
  claim(s, 'c', 'v', 'L1', 'N1', 4);
  assert.equal(reassign(s, 'c', 'N2', 'N1').ok, true);                  // saw N1, claim was at N1: fine
  const stale = reassign(s, 'c', 'N3', 'N1');                           // still thinks it is at N1
  assert.deepEqual([stale.ok, stale.stale], [false, true]);
  assert.match(stale.reason, /now goes to N2/);
  assert.equal(s.get(claimKey('c')).needId, 'N2');                       // nothing was overwritten
  assert.equal(s.get(needKey('N3')).claimed, 0);
  assert.equal(reassign(s, 'c', 'N3').ok, true);                         // no "from" given: old behaviour
  assert.equal(audit(s).ok, true);
});
