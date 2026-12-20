// The sender that subscribes to the redirect event: EventBridge puts it on a queue, this reads the queue.
// Only the failed messages go back (ReportBatchItemFailures); after three tries the queue moves one to the
// dead-letter queue, which has an alarm.
import { connect } from './ledger-ddb.js';
import { pushStore } from './push-store.js';
import { push } from './push.js';

export async function deliver(event, store, send = push) {
  const batchItemFailures = [];
  let sent = 0;
  await Promise.all((event.Records || []).map(async (m) => {   // at once: five slow sends one by one would outlive the function
    try {
      const { drive, volunteer } = JSON.parse(m.body).detail;
      const endpoint = await store.find(drive, volunteer);
      if (!endpoint) return;   // this volunteer never asked to be alerted
      if ((await send(endpoint, await store.keys())) === 'gone') await store.drop(drive, volunteer);
      else sent++;
    } catch (e) { console.error(e.message); batchItemFailures.push({ itemIdentifier: m.messageId }); }
  }));
  console.log(JSON.stringify({ received: event.Records?.length || 0, sent, failed: batchItemFailures.length }));
  return { batchItemFailures };
}

let store;
export const handler = (event) => deliver(event, (store ||= pushStore(connect())));
