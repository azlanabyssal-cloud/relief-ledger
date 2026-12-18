// A tiny key-value store with the one primitive DynamoDB gives us: an all-or-nothing transaction
// whose every item carries a condition (TransactWriteItems). The ledger below is written only
// against this interface, so moving it onto real DynamoDB changes this file and nothing else.

export class Store {
  constructor() { this.items = new Map(); }
  get(key) { const v = this.items.get(key); return v ? structuredClone(v) : undefined; }
  put(key, value) { this.items.set(key, structuredClone(value)); }
  // ops: [{ key, check(item)->bool, apply(item)->item }]. If any check fails, nothing changes.
  transact(ops) {
    for (const op of ops) if (!op.check(this.items.get(op.key))) return { ok: false, failed: op.key };
    for (const op of ops) this.items.set(op.key, structuredClone(op.apply(this.items.get(op.key))));
    return { ok: true };
  }
}
