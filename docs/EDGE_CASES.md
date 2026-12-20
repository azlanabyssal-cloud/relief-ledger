# Edge cases: what happens, and where it is checked

| Case | Behaviour | Checked in |
|---|---|---|
| Two volunteers claim the last unit | One granted, one refused, atomically | `test/ddb-race.test.js`, `scripts/loadtest.js` |
| Unknown lot or shelter id | Refused, nothing changes | `ledger.test.js` (edge: unknown ids...) |
| Quantity 0, negative, fractional, NaN | Refused | same, plus mutation "accepts zero or fractional" |
| More than the lot holds / the shelter still needs | Refused | same, `scripts/modelcheck.js` |
| Item mismatch (jackets to a blanket request) | Refused, also on redirect | mutation tests for claim and reassign |
| Same claim id sent twice (client retry) | Granted once | `ledger.test.js` (edge: same claim id...) |
| Delivering or releasing twice, or an unknown claim | Refused | `ledger.test.js` (edge: delivering...), mutation tests |
| Shelter cuts request below what is already committed | Clamped to the committed amount; surplus reported, no stock taken back | `ledger.test.js` (edge: cut below...) |
| Load for a cut request is redirected or cancelled | The request shrinks with it, so the shelter is not asked for again | `test/review-fixes.test.js`, `scripts/modelcheck.js` |
| Shelter raises request after being full | New claims allowed again | `ledger.test.js` (edge: wants more later) |
| Redirect where the new shelter is full or another item | Refused, nothing moves | `ledger.test.js` reassign tests |
| DynamoDB `TransactionConflict` on a hot item | Retried up to 12 times with jitter; not mistaken for "lost" | `ledger-ddb.js` `send()`; fault injection in `scripts/chaos.js` |
| Volunteer vanishes after claiming | Claim expires after 2 hours; `sweep()` hands the units back through the same release conditions, and the audit job runs it every 5 minutes. A claim delivered just before the sweep stays delivered | `ledger.test.js` (expiry), `ddb-race.test.js` (expiry on DynamoDB) |
| Write commits but the reply is lost (timeout) | Retry reuses one `ClientRequestToken`, so DynamoDB does not apply it twice; the caller is told the truth | `scripts/chaos.js` (with a control that fails when the token is removed) |
| Malformed request: bad JSON, wrong types, string quantity, array body, 200 KB body, unknown route or method | 400 or 404 with a reason, never a crash or a 500; stock unchanged (the body size limit applies to the local server) | `test/api.test.js` (includes a real server process that must stay alive) |
| Hostile volunteer name (script tag) | Stored as data (max 40 chars), escaped on output | `test/api.test.js` |
| Client retries a claim after a lost reply or a throttle (429) | The page sends one claim id for all attempts; the ledger answers a repeat with yes and takes stock once. The page backs off with jitter | `ledger.test.js`, `ddb-race.test.js` (50 identical concurrent requests take stock once) |
| A claim is redirected while being delivered or released | The claim write is conditional on the shelter it points at; on a mismatch it re-reads and retries, so no shelter counter is credited wrongly | `ddb-race.test.js` (40 rounds), `scripts/soak.js` |
| Server restarts against existing data | Seeds only if the table is empty | `src/app.js` |
| Demo reset on a real table | Deletes items, never the table | `clearItems()` in `ledger-ddb.js` |

## Known gaps (stated, not hidden)
- On the public demo there is no identity: any caller can claim as any volunteer name. (The signed-in stack, `template-secure.yaml`, takes the name from the Cognito token.)
- Public demo URL has no authentication; protected only by a concurrency cap. Synthetic data only.
- Units are whole numbers of one item type per shelter request; mixed bundles are modelled as separate requests.
- Planner distances are straight-line, not road distance.

**Reset while claims are in flight.** Found by testing: the old reset deleted and rewrote items one by one, so a claim arriving in between survived while stock was refilled and the books stopped adding up. Reset now writes a new generation of the data and moves one pointer to it with a conditional write. Proof: `test/reset-race.test.js`.

**Reading while claims are written.** Found on AWS: a Scan is not a snapshot, and 1 read in 80 reported broken books that were correct. The lot and need counters are now read in one transaction before and after the claims (`test/consistency.test.js`). Each visitor's data is its own DynamoDB partition, read with Query.

**A visitor returning after their data expired** gets a freshly seeded copy, not an empty page. **New sandboxes are capped a day (3,000 on the deployed demo)** by one atomic counter, which limits new copies only; total writes are not capped, only the request rate (reserved concurrency); later visitors use the shared ledger (`test/sandbox-life.test.js`).
