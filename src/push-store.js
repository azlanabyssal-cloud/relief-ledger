// Who asked to be alerted, and the one key pair that signs the alerts. The keys are made on first use and stay in
// the table. A real drive would keep the private key in Secrets Manager.
import { GetCommand, PutCommand, DeleteCommand } from '@aws-sdk/lib-dynamodb';
import { newKeys } from './push.js';

export function pushStore(db) {
  const send = (Command, input) => db.base.send(new Command({ TableName: db.table, ...input }));
  const get = async (pk, sk) => (await send(GetCommand, { Key: { pk, sk }, ConsistentRead: true })).Item;
  const key = (drive, volunteer) => ({ pk: `push#${drive}`, sk: `sub#${volunteer}` });
  let cached;
  return {
    async keys() {
      if (cached) return cached;
      const have = await get('meta#vapid', 'key');
      if (have) return (cached = have);
      try { await send(PutCommand, { Item: { pk: 'meta#vapid', sk: 'key', ...newKeys() }, ConditionExpression: 'attribute_not_exists(pk)' }); }
      catch (e) { if (e.name !== 'ConditionalCheckFailedException') throw e; }   // another instance made it first
      return (cached = await get('meta#vapid', 'key'));
    },
    save: (drive, volunteer, endpoint) => send(PutCommand, { Item: { ...key(drive, volunteer), endpoint, ttl: Math.floor(Date.now() / 1000) + 86400 } }),
    async find(drive, volunteer) { const k = key(drive, volunteer); return (await get(k.pk, k.sk))?.endpoint; },
    drop: (drive, volunteer) => send(DeleteCommand, { Key: key(drive, volunteer) }),
  };
}

export function memPushStore() {
  const subs = new Map();
  let keys;
  return {
    keys: async () => (keys ||= newKeys()),
    save: async (drive, volunteer, endpoint) => { subs.set(`${drive}\n${volunteer}`, endpoint); },
    find: async (drive, volunteer) => subs.get(`${drive}\n${volunteer}`),
    drop: async (drive, volunteer) => { subs.delete(`${drive}\n${volunteer}`); },
  };
}
