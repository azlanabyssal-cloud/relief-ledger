// Per-visitor sandboxes: every key a visitor reads or writes is prefixed with their sandbox id, so one person's
// reset or claims cannot touch another's. The ledger code is unchanged; this wraps the DynamoDB document client.
// No sandbox id = the shared "root" data, which in turn never sees (or deletes) sandbox items.
// This is separation of demo data, NOT security: whoever knows a sandbox id can use it.
export const SANDBOX_ID = /^[a-z0-9]{8,32}$/;
const ROOT = 'sbx#';
const TTL_HOURS = 24;

export function scopeDb(db, sid) {
  const pre = sid ? `${ROOT}${sid}#` : '';
  const key = (k) => ({ ...k, pk: pre + k.pk });
  const item = (i) => (sid ? { ...i, pk: pre + i.pk, ttl: Math.floor(Date.now() / 1000) + TTL_HOURS * 3600 } : i);
  const op = (x) => ({ ...x, ...(x.Key ? { Key: key(x.Key) } : {}), ...(x.Item ? { Item: item(x.Item) } : {}) });
  const send = async (cmd) => {
    const input = cmd.input;
    if (cmd.constructor.name === 'ScanCommand') {
      const r = await db.doc.send(new cmd.constructor({
        ...input,
        FilterExpression: sid ? 'begins_with(pk, :pre)' : 'NOT begins_with(pk, :pre)',
        ExpressionAttributeValues: { ':pre': sid ? pre : ROOT },
      }));
      return { ...r, Items: r.Items.map((i) => ({ ...i, pk: i.pk.slice(pre.length) })) };
    }
    if (input.TransactItems) {   // a new object each time: the caller may retry with the same input
      const TransactItems = input.TransactItems.map((t) => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, op(v)])));
      return db.doc.send(new cmd.constructor({ ...input, TransactItems }));
    }
    return db.doc.send(new cmd.constructor(op(input)));
  };
  return { ...db, doc: { send } };
}
