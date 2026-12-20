# Scaling and roadmap (design; what is already built is marked)

## Where it breaks first, in order
0. **One drive is one partition key.** A claim writes three items in a transaction (about 6 write units), so before DynamoDB splits a partition, expect the low hundreds of claims per second per drive (an estimate, not measured). Separate drives already use separate keys. Page reads share the partition: one refresh is about 35 read units, so roughly 170 phones polling every 2 s would reach it first (estimate).
1. **One hot item.** A lot and a shelter request are each one DynamoDB item. A single item sustains about 1,000 writes per second, and a transaction costs double. So one pile that everyone claims from is the ceiling (order of hundreds of claims per second per item). A real donation drive is far below this; a viral national drive is not.
2. **One partition per space (built).** The page and the sweep `Query` only their own partition; only the 5-minute audit job scans, to find the visitors.
3. **No index on expiry.** The sweep reads all of a space's claims to find the expired ones.
4. **Polling.** The page refreshes every 2 s; the sweep and audit poll on a timer.

## Fixes, cheapest first
| Problem | Change | Cost of the change |
|---|---|---|
| Sweep reads every claim | Add a sparse GSI on open claims (`expiresAt`) so it reads only what is due | Small |
| One hot lot | **Stock sharding**: split a lot of 5,000 into k sub-lots; a claim picks a shard at random and falls back to the next. Each shard is still an exact conditional update, so no oversell; contention drops about k times. Trade-off: a large claim may need to span shards | Medium; needs new tests and model-check rerun |
| Hot shelter counter | Same idea, or cap per-shelter claim rate and queue the overflow | Medium |
| Polling | DynamoDB Streams → Lambda → push (WebSocket via API Gateway or AppSync) to open pages; EventBridge Scheduler for per-claim expiry instead of a periodic scan | Medium |

## Decoupling (event-driven)
The write path stays one synchronous transaction (it must, because the answer is "you got it or you did not"). Everything else hangs off the stream:
Built: the stream, one Lambda, an EventBridge `ClaimRedirected` event onto a queue, and a sender that turns it into a Web Push notification. Planned on the same path, `DynamoDB Streams → Lambda → EventBridge` → (a) alerts when a request changes or stock runs low, (b) SMS/WhatsApp for phones without Web Push through SNS or a messaging provider, (c) the audit job, (d) the archive pipeline. A new consumer is added without touching the ledger.

## Archiving and history
- Delivered and released claims get a DynamoDB **TTL**; before they expire, the stream writes them to S3 (Firehose, Parquet, partitioned by drive and date).
- Athena queries the history (what was delivered where, how long claims sat in transit).
- Live counters stay in DynamoDB; history never slows the hot path.

## What this project can truthfully claim today
Exact accounting under concurrency (verified), idempotent retries, claim expiry, and an engine behind one interface so the key schema above can change without touching the rules. It cannot claim a per-item ceiling on AWS, sharding, push updates to open pages or archiving: none exist yet.

## Order I would build them
1. A shelter role on the signed-in stack. 2. Alerts on iPhone (an installable page). 3. A pilot with one real drive. 4. Named drives a coordinator creates (the keys already separate them). 5. Push load until one item becomes the ceiling (2,000 requests in flight has been run; the limit has not been found). 6. Archive pipeline, and sharding only if step 5 shows a drive that needs it.
