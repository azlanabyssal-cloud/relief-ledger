// Reads the table's change stream and publishes one EventBridge event for every redirected load. The request
// path does not know this exists: a claim's transaction commits, DynamoDB emits the change, and anything that
// should tell a driver subscribes to the event. Delivery is at least once, so a consumer must tolerate repeats.
const text = (a) => a?.S, num = (a) => Number(a?.N);

export function redirects(records, source) {
  return records.flatMap((r) => {
    const was = r.dynamodb?.OldImage, now = r.dynamodb?.NewImage;
    if (r.eventName !== 'MODIFY' || !text(now?.sk ?? now?.pk)?.startsWith('claim#') || !text(was?.needId) || text(was.needId) === text(now.needId)) return [];
    return [{ Source: source, DetailType: 'ClaimRedirected', Detail: JSON.stringify({ drive: String(text(now.pk) ?? 'root').split('#g')[0], claim: text(now.sk ?? now.pk).slice(6), volunteer: text(now.volunteer), qty: num(now.qty), from: text(was.needId), to: text(now.needId) }) }];
  });
}

let bus;
async function publish(Entries) {
  const { EventBridgeClient, PutEventsCommand } = await import('@aws-sdk/client-eventbridge');   // part of the Lambda runtime
  bus ||= new EventBridgeClient({});
  return bus.send(new PutEventsCommand({ Entries }));
}

// Lambda hands a handler a third argument of its own (a callback), so the sender cannot be a parameter of it.
export async function forward(event, send) {
  const entries = redirects(event.Records || [], process.env.EVENT_SOURCE || 'relief-ledger');
  for (let i = 0; i < entries.length; i += 10) {   // PutEvents takes ten at a time
    const out = await send(entries.slice(i, i + 10));
    if (out?.FailedEntryCount) throw new Error(`${out.FailedEntryCount} events not accepted`);   // Lambda retries the batch
  }
  console.log(JSON.stringify({ redirected: entries.length }));
  return { redirected: entries.length };
}
export const handler = (event) => forward(event, publish);
