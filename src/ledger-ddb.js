import { randomUUID } from 'node:crypto';
import { scopeDb } from './sandbox.js';
// DynamoDB conditions cannot do arithmetic ("asked - claimed" is a syntax error), so each need keeps
// a maintained `remaining` counter, updated in the same transaction as claimed/delivered.
// The same ledger, on real DynamoDB. Each operation is ONE TransactWriteItems call whose
// conditions are the same checks as src/ledger.js, so the database (not our code) decides who wins
// a race. Works unchanged against DynamoDB Local (no account) and against AWS.
import { DynamoDBClient, CreateTableCommand, DeleteTableCommand, DescribeTableCommand } from '@aws-sdk/client-dynamodb';
import { isOpen, lotIdFor, ITEM_TYPES, MAX_SHELTERS } from './ledger.js';
import { DynamoDBDocumentClient, TransactWriteCommand, PutCommand, GetCommand, QueryCommand, TransactGetCommand } from '@aws-sdk/lib-dynamodb';

export function connect({ endpoint = process.env.DDB_ENDPOINT, region = process.env.AWS_REGION || 'ap-south-1', table = process.env.TABLE || 'kambali' } = {}) {
  const raw = new DynamoDBClient({ region, ...(endpoint ? { endpoint, credentials: { accessKeyId: 'local', secretAccessKey: 'local' } } : {}) });
  return scopeDb({ raw, doc: DynamoDBDocumentClient.from(raw), table, local: Boolean(endpoint) }, '');
}

// Creates the table only if it is missing. Never deletes anything, so booting against a real account is safe.
export async function createTable(db) {
  try { await db.raw.send(new DescribeTableCommand({ TableName: db.table })); return; } catch { /* missing: create it */ }
  await db.raw.send(new CreateTableCommand({ TableName: db.table, BillingMode: 'PAY_PER_REQUEST', KeySchema: [{ AttributeName: 'pk', KeyType: 'HASH' }, { AttributeName: 'sk', KeyType: 'RANGE' }], AttributeDefinitions: [{ AttributeName: 'pk', AttributeType: 'S' }, { AttributeName: 'sk', AttributeType: 'S' }] }));
  for (;;) { const d = await db.raw.send(new DescribeTableCommand({ TableName: db.table })); if (d.Table.TableStatus === 'ACTIVE') return; await new Promise((r) => setTimeout(r, 100)); }
}

// Deletes and recreates the table. Only for tests and the demo's Reset button against DynamoDB Local.
export async function resetTable(db) {
  try { await db.raw.send(new DeleteTableCommand({ TableName: db.table })); } catch { /* not there yet */ }
  await createTable(db);
}

const put = (db, item) => db.doc.send(new PutCommand({ TableName: db.table, Item: item }));
export const addLot = (db, id, point, type, qty) => put(db, { pk: `lot#${id}`, id, point, type, available: qty, total: qty, v: 0 });
export const addNeed = (db, id, shelter, type, asked, extra = {}) => put(db, { pk: `need#${id}`, id, shelter, type, asked, remaining: asked, claimed: 0, delivered: 0, v: 0, ...extra });
const get = async (db, pk) => (await db.doc.send(new GetCommand({ TableName: db.table, Key: { pk }, ConsistentRead: true }))).Item;

const sameClaim = (c, volunteer, lotId, needId, qty) => c.volunteer === volunteer && c.lotId === lotId && c.needId === needId && c.qty === qty;
const RESET = 'the demo data was reset, try again';   // Reset discards the old copy while requests are in flight
const isCancel = (e) => e.name === 'TransactionCanceledException';
// On real DynamoDB, two transactions touching the same item at the same moment can be cancelled with
// TransactionConflict (not a failed condition). That is "try again", not "you lost": retry with jitter.
// Cancelled with no condition failing: the database collided or throttled, so there is no verdict yet.
const NO_VERDICT = ['TransactionConflict', 'ThrottlingError', 'ProvisionedThroughputExceeded'];
const isConflict = (e) => isCancel(e) && (e.CancellationReasons || []).some((r) => NO_VERDICT.includes(r.Code)) && !(e.CancellationReasons || []).some((r) => r.Code === 'ConditionalCheckFailed');
// Errors that mean "no verdict yet": the call may or may not have committed. Retrying is only safe because
// every attempt of one logical write carries the same ClientRequestToken: DynamoDB treats a repeat of a
// finished transaction with the same token as already done instead of applying it twice.
const isTransient = (e) => ['TimeoutError', 'RequestTimeout', 'ThrottlingException', 'ProvisionedThroughputExceededException', 'InternalServerError', 'ServiceUnavailable', 'TransactionInProgressException'].includes(e.name) || ['ECONNRESET', 'ETIMEDOUT', 'EPIPE'].includes(e.code);
// `givenUp` lets a caller stop retrying a collision once the answer can only be no.
async function send(db, items, givenUp) {
  const token = randomUUID();
  for (let i = 0; ; i++) {
    try { return await db.doc.send(new TransactWriteCommand({ TransactItems: items, ClientRequestToken: token })); }
    catch (e) {
      if (!(isConflict(e) || isTransient(e)) || i >= 12 || (isConflict(e) && givenUp && await givenUp())) throw e;
      await new Promise((r) => setTimeout(r, Math.random() * 20 * (i + 1)));
    }
  }
}

export const CLAIM_TTL_MS = 2 * 60 * 60 * 1000;
export async function claim(db, claimId, volunteer, lotId, needId, qty, now = Date.now(), ttlMs = CLAIM_TTL_MS) {
  if (!(qty > 0) || !Number.isInteger(qty)) return { ok: false, reason: 'bad quantity' };
  const prior = await get(db, `claim#${claimId}`);
  if (prior) return sameClaim(prior, volunteer, lotId, needId, qty) ? { ok: true, duplicate: true } : { ok: false, reason: 'duplicate claim id' };
  const [lot, need] = await Promise.all([get(db, `lot#${lotId}`), get(db, `need#${needId}`)]);
  if (!lot || !need) return { ok: false, reason: 'unknown lot or need' };
  if (lot.type !== need.type) return { ok: false, reason: 'item types differ' };
  // Say no from the read when there is already not enough: a doomed transaction costs double and collides with
  // the winners. The read is only a shortcut; the conditions below still decide every claim that is granted.
  const reasonFor = (l, n) => (!l || !n ? RESET : l.available < qty ? 'lot no longer has that many' : n.remaining < qty ? 'shelter no longer needs that many' : null);
  const short = async () => reasonFor(...await Promise.all([get(db, `lot#${lotId}`), get(db, `need#${needId}`)]));
  if (reasonFor(lot, need)) {
    const twin = await get(db, `claim#${claimId}`);   // our own earlier attempt may be what used up the stock
    if (twin && sameClaim(twin, volunteer, lotId, needId, qty)) return { ok: true, duplicate: true };
    return { ok: false, reason: reasonFor(lot, need) };
  }
  try {
    await send(db, [
      { Update: { TableName: db.table, Key: { pk: `lot#${lotId}` }, UpdateExpression: 'SET available = available - :q, v = v + :one', ConditionExpression: 'available >= :q', ExpressionAttributeValues: { ':q': qty, ':one': 1 } } },
      { Update: { TableName: db.table, Key: { pk: `need#${needId}` }, UpdateExpression: 'SET claimed = claimed + :q, remaining = remaining - :q, v = v + :one', ConditionExpression: 'remaining >= :q', ExpressionAttributeValues: { ':q': qty, ':one': 1 } } },
      { Put: { TableName: db.table, Item: { pk: `claim#${claimId}`, id: claimId, volunteer, lotId, needId, qty, state: 'claimed', expiresAt: now + ttlMs }, ConditionExpression: 'attribute_not_exists(pk)' } },
    ], async () => Boolean(await short()));
    return { ok: true };
  } catch (e) {
    if (!isCancel(e)) throw e;
    const r = e.CancellationReasons || [];
    const again = await get(db, `claim#${claimId}`);   // a twin request of ours may have won a moment ago
    if (again && sameClaim(again, volunteer, lotId, needId, qty)) return { ok: true, duplicate: true };
    if (isConflict(e)) return { ok: false, reason: (await short()) || 'busy, try again' };
    if (!(await get(db, `lot#${lotId}`))) return { ok: false, reason: RESET };
    return { ok: false, reason: r[0]?.Code === 'ConditionalCheckFailed' ? 'lot no longer has that many' : r[1]?.Code === 'ConditionalCheckFailed' ? 'shelter no longer needs that many' : 'duplicate claim id' };
  }
}

// A claim can be redirected (reassign changes its needId) at the same moment someone delivers or releases it.
// The counters to update depend on which shelter the claim points at, so the claim write must also be
// conditional on needId being what we read; if it moved, read again and retry. (A soak test found this race:
// without the needId condition a release could credit the OLD shelter's counters after a redirect.)
async function onClaim(db, claimId, build, allowed = isOpen) {
  for (let attempt = 0; attempt < 10; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, Math.random() * 20 * attempt));
    const c = await get(db, `claim#${claimId}`); if (!c) return { ok: false, reason: 'unknown claim' };
    if (!allowed(c.state)) break;   // the guard below pins the state we read, so it must be a legal one to leave
    const ops = await build(c);
    if (!ops) return { ok: false, reason: 'unknown claim or need' };
    if (!Array.isArray(ops)) return ops;   // a refusal decided from the claim as it is now
    try { await send(db, ops); return { ok: true }; }
    catch (e) {
      if (!isCancel(e)) throw e;
      const again = await get(db, `claim#${claimId}`);
      if (!again || !allowed(again.state)) break;
      if (isConflict(e)) return { ok: false, reason: 'busy, try again' };
      // still claimed: it was redirected, or the shelter's record changed under us. Read again and retry.
    }
  }
  const last = await get(db, `claim#${claimId}`);
  return { ok: false, reason: last && allowed(last.state) ? 'busy, try again' : 'not in claimed state' };
}

// Units leave a shelter's in-transit count. If it had cut its request below what was on the road, the request
// shrinks with them (same rule as src/ledger.js). Without a cut there is no version check, so releases do not
// collide with each other; with one, the version pins the numbers the sum was made from.
const freeNeed = (db, n, q) => {
  const cut = n.wanted !== undefined && n.asked > n.wanted;
  const give = cut ? Math.max(0, Math.min(q, n.asked - Math.max(n.wanted, n.claimed - q + n.delivered))) : 0;
  return { Update: { TableName: db.table, Key: { pk: n.pk }, UpdateExpression: `SET claimed = claimed - :q, asked = asked - :g, remaining = remaining + :k, v = v + :one${cut && n.asked - give <= n.wanted ? ' REMOVE wanted' : ''}`,
    ConditionExpression: cut ? 'v = :v' : 'claimed >= :q AND (attribute_not_exists(wanted) OR asked <= wanted)',
    ExpressionAttributeValues: { ':q': q, ':g': give, ':k': q - give, ':one': 1, ...(cut ? { ':v': n.v } : {}) } } };
};

const withTable = (db, item) => { item.Update.TableName = db.table; return item; };
const claimGuard = (claimId, c, to) => ({ Update: { TableName: null, Key: { pk: `claim#${claimId}` }, UpdateExpression: 'SET #s = :to', ConditionExpression: '#s = :c AND needId = :n', ExpressionAttributeNames: { '#s': 'state' }, ExpressionAttributeValues: { ':to': to, ':c': c.state, ':n': c.needId } } });

// `to`: the shelter the person tapping believes the load is for (the write is also conditional on needId).
export const deliver = (db, claimId, to) => onClaim(db, claimId, (c) => (to !== undefined && c.needId !== to ? { ok: false, stale: true, reason: 'this load was redirected: check where it goes now' } : [
  withTable(db, claimGuard(claimId, c, 'delivered')),
  { Update: { TableName: db.table, Key: { pk: `need#${c.needId}` }, UpdateExpression: 'SET claimed = claimed - :q, delivered = delivered + :q, v = v + :one', ConditionExpression: 'claimed >= :q', ExpressionAttributeValues: { ':q': c.qty, ':one': 1 } } },
]));

export const release = (db, claimId, allowed = isOpen) => onClaim(db, claimId, async (c) => {
  const need = await get(db, `need#${c.needId}`);
  return need && [
    withTable(db, claimGuard(claimId, c, 'released')),
    { Update: { TableName: db.table, Key: { pk: `lot#${c.lotId}` }, UpdateExpression: 'SET available = available + :q, v = v + :one', ConditionExpression: 'attribute_exists(pk)', ExpressionAttributeValues: { ':q': c.qty, ':one': 1 } } },
    freeNeed(db, need, c.qty),
  ];
}, allowed);

export async function pickup(db, claimId) {
  const c = await get(db, `claim#${claimId}`);
  if (c && c.state === 'picked') return { ok: true, duplicate: true };
  const r = await onClaim(db, claimId, (x) => [withTable(db, claimGuard(claimId, x, 'picked'))], (s) => s === 'claimed');
  // two taps at once: the other one may have done it
  return r.ok || (await get(db, `claim#${claimId}`))?.state !== 'picked' ? r : { ok: true, duplicate: true };
}

export async function confirm(db, claimId) {
  const c = await get(db, `claim#${claimId}`);
  if (!c) return { ok: false, reason: 'unknown claim' };
  if (c.confirmed) return { ok: true, duplicate: true };
  // `delivered` is a final state. The second condition makes exactly one of two simultaneous taps the first.
  try {
    await send(db, [{ Update: { TableName: db.table, Key: { pk: `claim#${claimId}` }, UpdateExpression: 'SET confirmed = :y', ConditionExpression: '#s = :d AND attribute_not_exists(confirmed)', ExpressionAttributeNames: { '#s': 'state' }, ExpressionAttributeValues: { ':y': true, ':d': 'delivered' } } }]);
    return { ok: true };
  } catch (e) {
    if (!isCancel(e)) throw e;
    const now = await get(db, `claim#${claimId}`);
    if (now?.confirmed) return { ok: true, duplicate: true };
    return { ok: false, reason: now?.state === 'delivered' ? 'busy, try again' : 'not marked delivered yet' };
  }
}

export async function receive(db, giftId, point, type, qty) {
  if (!(qty > 0) || !Number.isInteger(qty)) return { ok: false, reason: 'bad quantity' };
  if (!ITEM_TYPES.includes(type)) return { ok: false, reason: 'unknown item type' };
  const same = (g) => (g.point === point && g.type === type && g.qty === qty ? { ok: true, duplicate: true, lot: g.lotId } : { ok: false, reason: 'duplicate gift id' });
  const prior = await get(db, `gift#${giftId}`);
  if (prior) return same(prior);
  const id = lotIdFor((await snapshot(db)).filter((i) => i.pk.startsWith('lot#')), point, type);
  try {
    await send(db, [
      { Update: { TableName: db.table, Key: { pk: `lot#${id}` }, UpdateExpression: 'SET id = :id, #p = :p, #t = :t, #n = if_not_exists(#n, :z) + :q, available = if_not_exists(available, :z) + :q, v = if_not_exists(v, :z) + :one' + (db.ttl ? ', #ttl = if_not_exists(#ttl, :ttl)' : ''), ExpressionAttributeNames: { '#p': 'point', '#t': 'type', '#n': 'total', ...(db.ttl ? { '#ttl': 'ttl' } : {}) }, ExpressionAttributeValues: { ':id': id, ':p': point, ':t': type, ':q': qty, ':z': 0, ':one': 1, ...(db.ttl ? { ':ttl': db.ttl } : {}) } } },
      { Put: { TableName: db.table, Item: { pk: `gift#${giftId}`, id: giftId, lotId: id, point, type, qty }, ConditionExpression: 'attribute_not_exists(pk)' } },
    ]);
    return { ok: true, lot: id };
  } catch (e) {
    if (!isCancel(e)) throw e;
    const twin = await get(db, `gift#${giftId}`);
    return twin ? same(twin) : { ok: false, reason: 'busy, try again' };
  }
}

export async function addShelter(db, id, shelter, type, asked, priority, place) {
  if (!ITEM_TYPES.includes(type)) return { ok: false, reason: 'unknown item type' };
  const same = (n) => (n.shelter === shelter && n.type === type && n.place === place ? { ok: true, duplicate: true } : { ok: false, reason: 'duplicate shelter id' });
  const full = { ok: false, reason: `this drive already has ${MAX_SHELTERS} shelter requests` };
  const prior = await get(db, `need#${id}`);
  if (prior) return same(prior);
  const have = (await snapshot(db)).filter((i) => i.pk.startsWith('need#')).length;
  if (have >= MAX_SHELTERS) return full;
  try {
    await send(db, [
      { Put: { TableName: db.table, Item: { pk: `need#${id}`, id, shelter, type, asked, remaining: asked, claimed: 0, delivered: 0, v: 0, priority, place }, ConditionExpression: 'attribute_not_exists(pk)' } },
      // The count lives in one item written with the request, so requests arriving together cannot pass the limit.
      { Update: { TableName: db.table, Key: { pk: 'meta#shelters' }, UpdateExpression: 'SET n = if_not_exists(n, :have) + :one' + (db.ttl ? ', #ttl = if_not_exists(#ttl, :ttl)' : ''), ConditionExpression: 'attribute_not_exists(n) OR n < :max', ...(db.ttl ? { ExpressionAttributeNames: { '#ttl': 'ttl' } } : {}), ExpressionAttributeValues: { ':have': have, ':one': 1, ':max': MAX_SHELTERS, ...(db.ttl ? { ':ttl': db.ttl } : {}) } } },
    ]);
    return { ok: true };
  } catch (e) {
    if (!isCancel(e)) throw e;
    const twin = await get(db, `need#${id}`);
    if (twin) return same(twin);
    return e.CancellationReasons?.[1]?.Code === 'ConditionalCheckFailed' ? full : { ok: false, reason: 'busy, try again' };
  }
}

// Same checks as the in-memory ledger. `claimsToo` is false when the claims could not be read at the same
// instant as the counters; `whole` is false when not even the counters were one complete picture.
function judge(items, claimsToo, whole) {
  const problems = []; const s = { lotTotal: 0, available: 0, claimed: 0, delivered: 0 }; const open = new Map();
  for (const v of items) {
    if (v.pk.startsWith('lot#')) { s.lotTotal += v.total; s.available += v.available; if (v.available < 0) problems.push(`${v.pk} negative`); }
    if (v.pk.startsWith('need#')) { s.claimed += v.claimed; s.delivered += v.delivered; if (v.claimed + v.delivered > v.asked) problems.push(`${v.pk} over-claimed`); }
    if (v.pk.startsWith('claim#') && isOpen(v.state)) open.set(v.needId, (open.get(v.needId) || 0) + v.qty);
  }
  if (whole && s.available + s.claimed + s.delivered !== s.lotTotal) problems.push('units not conserved');
  if (claimsToo) for (const v of items) if (v.pk.startsWith('need#') && (open.get(v.id) || 0) !== v.claimed) problems.push(`${v.pk} claims do not add up`);
  // `verified: false` = the records kept changing; only the per-record rules were checked, and nothing is claimed.
  return { ok: problems.length === 0, verified: whole, problems, ...s };
}

// A consistent picture while writes are going on. A Query is not a snapshot: it can see half of a claim.
// So the lot and need counters are read in ONE transaction, before and after reading the claims. Every
// write bumps a counter's version, so unchanged versions prove nothing moved in between.
export async function inspect(db) {
  const read = async (group) => {
    for (let i = 0; ; i++) {
      try { return (await db.doc.send(new TransactGetCommand({ TransactItems: group.map((pk) => ({ Get: { TableName: db.table, Key: { pk } } })) }))).Responses.map((r) => r.Item).filter(Boolean); }
      catch (e) { if (!(isCancel(e) || isTransient(e)) || i >= 12) throw e; await new Promise((r) => setTimeout(r, Math.random() * 20 * (i + 1))); }
    }
  };
  const counted = (items) => items.filter((i) => /^(lot|need)#/.test(i.pk)).map((i) => i.pk).sort();
  const mark = (xs) => xs.map((x) => `${x.pk}:${x.v}`).join();
  let keys = counted(await snapshot(db));
  for (let i = 0; ; i++) {
    const groups = Array.from({ length: Math.ceil(keys.length / 100) }, (_, g) => keys.slice(100 * g, 100 * g + 100));   // one transaction reads at most 100
    const counters = async () => (await Promise.all(groups.map(read))).flat();
    const before = await counters();
    const now = await snapshot(db);
    const after = await counters();
    const same = counted(now).join() === keys.join();   // nothing was added while we were reading
    const still = same && mark(before) === mark(after);
    // Conservation needs every record, read at one instant: unchanged versions, or a single transaction over all of them.
    const whole = still || (same && groups.length <= 1);
    if (still || i >= (whole ? 3 : 8)) {
      const items = [...after, ...now.filter((x) => x.pk.startsWith('claim#'))];
      return { items, audit: judge(items, still, whole) };
    }
    keys = counted(now);
  }
}
export const audit = async (db) => (await inspect(db)).audit;

export async function changeNeed(db, needId, newAsked) {
  for (let attempt = 0; attempt < 10; attempt++) {
    const n = await get(db, `need#${needId}`); if (!n) return { ok: false, reason: 'unknown need' };
    const committed = n.claimed + n.delivered, applied = Math.max(newAsked, committed);
    try {
      // `wanted` is stored only while more is committed than the shelter now wants, as in src/ledger.js.
      const cut = applied > newAsked;
      await send(db, [{ Update: { TableName: db.table, Key: { pk: `need#${needId}` }, UpdateExpression: `SET asked = :a, remaining = :r, v = v + :one${cut ? ', wanted = :w' : ' REMOVE wanted'}`, ConditionExpression: 'v = :v', ExpressionAttributeValues: { ':a': applied, ':r': applied - committed, ':v': n.v, ':one': 1, ...(cut ? { ':w': newAsked } : {}) } } }]);
      return { ok: true, applied, surplus: Math.max(0, committed - newAsked) };
    } catch (e) { if (!isCancel(e)) throw e; }
  }
  return { ok: false, reason: 'too much contention, try again' };
}

export async function snapshot(db) {
  const items = []; let key;
  do { const r = await db.doc.send(new QueryCommand({ TableName: db.table, ExclusiveStartKey: key, ConsistentRead: true })); items.push(...r.Items); key = r.LastEvaluatedKey; } while (key);
  return items;
}

export async function reassign(db, claimId, newNeedId, from, tries = 0) {
  const c = await get(db, `claim#${claimId}`), n2 = await get(db, `need#${newNeedId}`);
  if (!c || !n2) return { ok: false, reason: 'unknown claim or need' };
  if (!isOpen(c.state)) return { ok: false, reason: 'claim is not in flight' };
  if (from !== undefined && c.needId !== from) return { ok: false, stale: true, reason: `claim has moved: it now goes to ${c.needId}` };
  if (c.needId === newNeedId) return { ok: false, reason: 'already going there' };
  const n1 = await get(db, `need#${c.needId}`);
  if (!n1) return { ok: false, reason: 'unknown claim or need' };
  if (n1.type !== n2.type) return { ok: false, reason: 'item types differ' };
  try {
    await send(db, [
      { Update: { TableName: db.table, Key: { pk: `claim#${claimId}` }, UpdateExpression: 'SET needId = :n', ConditionExpression: '#s = :c AND needId = :o', ExpressionAttributeNames: { '#s': 'state' }, ExpressionAttributeValues: { ':n': newNeedId, ':c': c.state, ':o': c.needId } } },
      freeNeed(db, n1, c.qty),
      { Update: { TableName: db.table, Key: { pk: `need#${newNeedId}` }, UpdateExpression: 'SET claimed = claimed + :q, remaining = remaining - :q, v = v + :one', ConditionExpression: 'remaining >= :q', ExpressionAttributeValues: { ':q': c.qty, ':one': 1 } } },
    ]);
    return { ok: true };
  } catch (e) {
    if (!isCancel(e)) throw e;
    const now = await get(db, `claim#${claimId}`);      // lost a race: say whether the claim moved or the shelter filled up
    if (from !== undefined && now && isOpen(now.state) && now.needId !== from) return { ok: false, stale: true, reason: `claim has moved: it now goes to ${now.needId}` };
    const old = await get(db, `need#${c.needId}`);
    if (now && isOpen(now.state) && now.needId === c.needId && old && (old.v !== n1.v || now.state !== c.state) && tries < 8) return reassign(db, claimId, newNeedId, from, tries + 1);
    return { ok: false, reason: isConflict(e) ? 'busy, try again' : 'that shelter no longer needs that many' };
  }
}

// Demo reset on a real AWS table: delete every item but keep the table (never drop a real table).
export async function clearItems(db) {
  const { DeleteCommand } = await import('@aws-sdk/lib-dynamodb');
  let key;
  do {
    const r = await db.doc.send(new QueryCommand({ TableName: db.table, ConsistentRead: true, ExclusiveStartKey: key }));
    await Promise.all(r.Items.map(async (i) => {
      for (let t = 0; ; t++) {   // a claim still in flight may hold the item for a moment
        try { return await db.doc.send(new DeleteCommand({ TableName: db.table, Key: { pk: i.pk } })); }
        catch (e) { if (!(e.name === 'TransactionConflictException' || isTransient(e)) || t >= 12) throw e; await new Promise((ok) => setTimeout(ok, Math.random() * 20 * (t + 1))); }
      }
    }));
    key = r.LastEvaluatedKey;
  } while (key);
}

export async function sweep(db, now = Date.now()) {
  const expired = (await snapshot(db)).filter((i) => i.pk.startsWith('claim#') && i.state === 'claimed' && i.expiresAt <= now);
  expired.splice(500);   // one call stays well inside the function timeout; the 5-minute job takes the rest
  // One shelter's claims are released in turn (they write the same record); different shelters in parallel.
  const byNeed = Map.groupBy(expired, (c) => c.needId);
  const counts = await Promise.all([...byNeed.values()].map(async (cs) => { let n = 0; for (const c of cs) if ((await release(db, c.id, (s) => s === 'claimed')).ok) n++; return n; }));
  return { released: counts.reduce((a, b) => a + b, 0) };
}
