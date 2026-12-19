// One DynamoDB partition per space: pk = who (the shared data, or a visitor, plus its data generation),
// sk = what (lot#, need#, claim#, meta#gen). So reading one visitor's ledger is a Query of their own items,
// not a Scan of everybody's. The ledger code keeps saying { pk: 'lot#L1' }; this wrapper does the mapping.
// This is separation of demo data, NOT security: whoever knows a sandbox id can use it.
// Per-visitor sandboxes: every key a visitor reads or writes is prefixed with their sandbox id, so one person's
// reset or claims cannot touch another's. The ledger code is unchanged; this wraps the DynamoDB document client.
// No sandbox id = the shared "root" data, which in turn never sees (or deletes) sandbox items.
// This is separation of demo data, NOT security: whoever knows a sandbox id can use it.
export const SANDBOX_ID = /^[a-z0-9]{8,32}$/;
const DATA = /^(lot|need|claim)#/;
// A donation receipt only stops a repeat from counting twice. It lives in its own partition, so page reads never
// load it, and it always expires.
const GIFT = /^gift#/;
const TTL_HOURS = 24;

export function scopeDb(db, sid, gen = '') {
  const base = db.base || db.doc;
  const space = `${sid ? `sbx#${sid}` : 'root'}${gen ? `#g${gen}` : ''}`;
  const home = (pk) => (GIFT.test(pk) ? `${space}#gifts` : space);
  const key = (k) => ({ pk: home(k.pk), sk: k.pk });
  // Only visitor data expires. The clock is read once, so a retried write is byte-identical (same idempotency
  // token). The pointer expires first and the data much later, so TTL never deletes half of a live ledger.
  const now = Math.floor(Date.now() / 1000);
  const expires = (pk) => now + TTL_HOURS * 3600 * (pk.startsWith('meta#') ? 1 : 8);
  const item = (i) => ({ ...i, pk: home(i.pk), sk: i.pk, ...(sid || GIFT.test(i.pk) ? { ttl: expires(i.pk) } : {}) });
  const back = (i) => { if (!i) return i; const { sk, ...rest } = i; return { ...rest, pk: sk }; };
  const op = (x) => ({ ...x, ...(x.Key ? { Key: key(x.Key) } : {}), ...(x.Item ? { Item: item(x.Item) } : {}) });
  const send = async (cmd) => {
    const input = cmd.input, Cmd = cmd.constructor;
    if (Cmd.name === 'QueryCommand') {
      const r = await base.send(new Cmd({ ...input, KeyConditionExpression: 'pk = :space', ExpressionAttributeValues: { ':space': space } }));
      return { ...r, Items: r.Items.map(back).filter((i) => DATA.test(i.pk)) };
    }
    if (input.TransactItems) {   // a new object each time: the caller may retry with the same input
      const TransactItems = input.TransactItems.map((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, op(v)])));
      const r = await base.send(new Cmd({ ...input, TransactItems }));
      return r.Responses ? { ...r, Responses: r.Responses.map((x) => ({ Item: back(x.Item) })) } : r;
    }
    const r = await base.send(new Cmd(op(input)));
    return r.Item ? { ...r, Item: back(r.Item) } : r;
  };
  // `ttl`: for items created by an Update, which item() never sees.
  return { ...db, base, ttl: sid ? expires('') : undefined, doc: { send } };
}
