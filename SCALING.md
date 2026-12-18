# Scaling and roadmap (design, not built; no AWS measurements exist yet)

## Where it breaks first, in order
1. **One hot item.** A lot and a shelter request are each one DynamoDB item. A single item sustains about 1,000 writes per second, and a transaction costs double. So one pile that everyone claims from is the ceiling (order of hundreds of claims per second per item). A real donation drive is far below this; a viral national drive is not.
2. **`Scan` for the page and the audit.** Fine for hundreds of items, wrong for millions. It reads the whole table.
3. **Single table keyed only by `pk`.** No way to ask "open claims for drive X" or "claims expiring soon" without scanning.
4. **Polling.** The page refreshes every 2 s; the sweep and audit poll on a timer.

## Fixes, cheapest first
| Problem | Change | Cost of the change |
|---|---|---|
| Cross-drive contention | Key by drive: `pk = DRIVE#<id>`, `sk = LOT#..`, `NEED#..`, `CLAIM#..`. Drives never touch each other's items | Key change; ledger logic unchanged |
| Scan | `Query` on one drive's partition. Add a sparse GSI on open claims (`expiresAt`) so the sweep reads only what is due | Small |
| One hot lot | **Stock sharding**: split a lot of 5,000 into k sub-lots; a claim picks a shard at random and falls back to the next. Each shard is still an exact conditional update, so no oversell; contention drops about k times. Trade-off: a large claim may need to span shards | Medium; needs new tests and model-check rerun |
| Hot shelter counter | Same idea, or cap per-shelter claim rate and queue the overflow | Medium |
| Polling | DynamoDB Streams → Lambda → push (WebSocket via API Gateway or AppSync) to open pages; EventBridge Scheduler for per-claim expiry instead of a periodic scan | Medium |

## Decoupling (event-driven)
The write path stays one synchronous transaction (it must, because the answer is "you got it or you did not"). Everything else hangs off the stream:
`DynamoDB Streams → Lambda → EventBridge` → (a) alerts when a request changes or stock runs low, (b) SMS/WhatsApp to volunteers through SNS or a messaging provider, (c) the audit job, (d) the archive pipeline. A new consumer is added without touching the ledger.

## Archiving and history
- Delivered and released claims get a DynamoDB **TTL**; before they expire, the stream writes them to S3 (Firehose, Parquet, partitioned by drive and date).
- Athena queries the history (what was delivered where, how long claims sat in transit).
- Live counters stay in DynamoDB; history never slows the hot path.

## What this project can truthfully claim today
Exact accounting under concurrency (verified), idempotent retries, claim expiry, a stream already enabled on the table, and an engine behind one interface so the key schema above can change without touching the rules. It cannot claim measured throughput on AWS, sharding, push updates or archiving: none exist yet.

## Order I would build them
1. Drive-scoped keys and `Query` (removes the scan, isolates drives). 2. Measure on AWS: find the real per-item ceiling. 3. Streams consumer for alerts. 4. Cognito roles. 5. Archive pipeline. 6. Sharding only if step 2 shows a drive that needs it.
