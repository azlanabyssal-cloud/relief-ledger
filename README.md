# Relief Ledger: every blanket, counted once

For volunteer coordinators who run winter blanket and jacket drives. Relief Ledger shows what each collection point holds, what each shelter asks for, and which volunteer is carrying what. When two volunteers want the same blankets and there is only enough for one, only one gets them. When a shelter asks for fewer while a volunteer is on the way, the page offers another shelter for that load, if one can take it.

**What AWS does:** one Lambda function serves the page and the API. Each claim is one DynamoDB transaction with conditions, so the database decides who gets the stock. A second Lambda job audits the counts every 5 minutes.

**Not done:** no real shelter has used it, and all stock, requests and priorities are made up. The public demo has no sign-in. It is English only and sends no SMS or WhatsApp notifications.

Built for Winter Hacks 2026 (the "Blanket Run" brief).

## Six tests on the live AWS deployment
We ran all six from one laptop. To repeat them, run `node scripts/prove.js <url>`. The raw output, with date and commit, is in [`docs/aws-mechanisms.txt`](docs/aws-mechanisms.txt). Heavier load from inside AWS is under [Numbers](#numbers-synthetic-data-each-row-says-where-it-ran).

| Mechanism | Test | Result |
|---|---|---|
| One conditional transaction per claim | 500 volunteers want the same 50 blankets | 50 granted, 450 refused |
| One claim id per request | the same request sent 100 times | answered yes 100 times, stock taken once |
| Input checks | 300 bad requests | 0 accepted, 0 units moved |
| A cut request stays cut | 20 on the way, request lowered to 5, redirected | shelter still asks for 5 |
| Reset writes a new copy | reset pressed among 200 claims | books balance |
| Consistent page reads | 1,000 mixed actions, 80 reads | 0 reads saw wrong books |

## What the brief asks for, and where it is

The brief asks for three things and names one hard part. Where each lives:

| The brief says | In Relief Ledger |
|---|---|
| Show what each collection point has | Network map and stock per point, live (2 s refresh) |
| Show what nearby shelters asked for | "What shelters need" with delivered / on the way / asked for bars |
| Show which pickups volunteers claimed | "Who is carrying what", with Delivered and Cancel |
| **Hard part:** two volunteers claim the same bundle | 500 volunteers for one pile (at most 200 requests in flight): exactly 50 granted, the number the shelter asked for (60 in the pile) |
| **Hard part:** a shelter's needs change mid-route | "Update request" reports units already on the way that are no longer wanted; one tap redirects a load, if another shelter can take all of it |
| A drive that keeps moving | "Add to the drive": a donation arrives, another shelter asks (each sent twice still counts once) |
| A volunteer already on the road | "Picked up": the 2-hour hold no longer applies to that load |
| Two people, two phones | "Copy drive link" opens the same ledger on both |
| Suggested stack: Amplify, Lambda, DynamoDB | Lambda + DynamoDB transactions deployed; Amplify not used |

![Architecture](docs/architecture.svg)

Scaling and roadmap: see [SCALING.md](SCALING.md). Edge cases: [EDGE_CASES.md](EDGE_CASES.md). Customer narrative: [PRFAQ.md](PRFAQ.md). Deploy: [DEPLOY.md](DEPLOY.md).

**On a phone:** the first panel is the volunteer's job: tap **I'll take 10**, then **Picked up**, **Delivered** or **Cancel**. A claim that is only promised goes back to the shelf after 2 hours; a picked-up load never does. Add `?v=Asha` to the address to give a window its own volunteer name.

**Reset is safe under load:** it writes a complete new copy of the data and moves one pointer to it, so a claim in flight can never mix with fresh stock (`test/reset-race.test.js`).

## Judge this in 90 seconds
1. `npm install`
2. `node src/server.js`, then open http://localhost:3000. This runs the same rules on an in-memory store and needs nothing else. For real DynamoDB transactions, first run `docker run -d -p 8000:8000 amazon/dynamodb-local -jar DynamoDBLocal.jar -inMemory`, then start with `DDB_ENDPOINT=http://localhost:8000 node src/server.js`.
3. Open a second window at http://localhost:3000/?v=Ravi (the first can be `/?v=Asha`). In "What shelters need", pick the Night shelter, enter 10, press **Update request**. Tap **I'll take 10** for the Night shelter in both, the second within 2 seconds (before that page refreshes): one gets it, the other is told why not.
4. Now set the Night shelter to 0 and press **Update request**: it says 10 are already on the way. Press **Redirect to …**; the page then offers a ready WhatsApp message to tell the driver. Then **Plan deliveries**. Last, press **Reset demo data** and then **Run test** (200 claims at once; this button is turned off on the public AWS link). Expect exactly 50 to win and 150 to be refused.
On the in-memory store the page says so, and its "race" is not a true race because JavaScript runs those calls one after another. `npm test` runs 100 tests (every push also runs them in GitHub Actions) (the DynamoDB tests skip if DynamoDB Local is not running).

## What is real, measured
| Claim | Evidence |
|---|---|
| 200 simultaneous claims for one lot did not oversell | Run against real DynamoDB (Local): exactly 50 win, audit clean (`test/ddb-race.test.js`) |
| No count goes negative, no unit is created or lost | 21 ledger tests incl. 50 random 600-step interleavings, and a test that proves the audit catches corruption |
| The planner is optimal on what it models | Matches exhaustive search on 200 tiny drives (2 collection points, 2 shelters, one item type) and on 600 random 3 x 3 drives with mixed item types (`test/planner-exhaustive.test.js`, every possible assignment enumerated), and is never worse than a 'highest priority first, then nearest' rule on 500 random drives. Distances are rounded to 0.01 km inside the solver |
| What the planner gains | On 2,000 synthetic drives per row: same weighted need met as greedy-by-priority, and 6.3% (plenty), 9.6% (tight), 11.3% (scarce) fewer unit-km. The gain is distance, not coverage (`npm run eval`) |

## How it works
- `src/ledger-ddb.js`: each action (claim, deliver, release) is ONE `TransactWriteItems` call with conditions, so the database, not our code, decides who wins a race. DynamoDB conditions cannot do arithmetic, so each shelter keeps a maintained `remaining` counter.
- `src/planner.js`: exact minimum-cost flow. First maximise priority-weighted need met, then minimise distance.
- A shelter that cuts its request can never take units back from a volunteer already driving; the difference is reported as surplus, and one tap redirects that volunteer's load, if another shelter still needs all of it (`reassign`, one transaction).
- Nothing here uses an AI model to decide stock. (Planned, not built: a language step to read shelters' messy messages, which would only propose a request for a person to confirm.)

## AWS, honestly
**Deployed and checked on AWS** (Sydney, `ap-southeast-2`): one Lambda function behind a Function URL, one DynamoDB table, both from `template.yaml` with the SAM CLI. Each granted claim, delivery, cancel and redirect is a single DynamoDB transaction with conditions; transactions cancelled with `TransactionConflict` are retried with jitter. The template also gives least-privilege IAM, 14-day retention for the app's logs, point-in-time recovery, a retained table, an audit job every 5 minutes over every ledger, and four CloudWatch alarms (audit failure, server errors, throttles, function errors) that publish to an SNS topic. Email is sent only if the stack is deployed with `AlertEmail` and that address confirms. The running stack reserves 50 concurrent executions for the app (`MaxConcurrency=50`) to bound the cost of a public URL; the page retries a throttled request with backoff. The URL is public so that judges can open it (`UrlAuth=NONE`), with synthetic data only. No API Gateway, on purpose: one fewer moving part, at the price of no built-in usage plans, which a public production API would need. Amplify, Step Functions, Cognito and Bedrock are **not used**.

## Feasibility
- **Cost of one drive, estimated not measured:** 20 phones open for 4 hours, refreshing every 2 s, is 144,000 page reads: about US$0.75 of DynamoDB reads, US$0.15 of Lambda and US$0.08 of logs, so **about US$1**. Plus four alarms (US$0.40 a month) and custom metrics. List prices for Sydney as looked up on 19 December; assumes 100 ms per request at 512 MB and a short claim list (long lists cost more, because every claim is re-read). Push updates instead of polling are the first saving.
- **Size:** DynamoDB reads at most 100 items in one consistent transaction. Larger drives are read in groups of 100, checked by version before and after (tested with 240 items). The page itself allows 20 shelter requests.
- **Who would run it (a plan, not a fact):** the host organisation owns the AWS account and the bill, a coordinator adds shelters and confirms each one by phone, one named person receives the alarms (`AlertEmail`), and paper or the group chat is the fallback when the app is down.
- **Why not the group chat or a shared sheet?** A group chat does not reserve stock. A sheet lets two people act on the same free row unless someone polices it. The narrow thing added here: a 2-hour hold on a bundle, and redirecting a load mid-route, from a link.
- **Before a real drive:** sign-in (so that only the shelter can confirm receipt), your own drive instead of a demo copy, collection points outside the built-in list, Telugu and Urdu text checked by native readers, a privacy review, and one coordinator who will try it.
- **Why no queue for claims?** A volunteer needs yes or no at once, and the stock check happens inside the one transaction that takes the stock.

## Limits
- Demo data is synthetic: the collection points, shelters and priorities are invented. No real shelter has used this.
- The planner moves units to shelters; it does not plan vehicle routes.
- The public demo has no sign-in, so anyone with a drive's link can do everything on it. The token rules are tested in code but the page has no way to sign in.
- **Confirmation is not proof of identity.** The shelter can tap "received" on a delivered load, but without sign-in anyone with the link can tap it. The audit proves the arithmetic, not that goods arrived.
- You cannot set up your own drive: every visitor gets a copy of the made-up one, for 24 hours (up to 500 new copies a day; after that visitors share one).
- English only, and it needs a connection to claim. It says when its numbers are old.
- Names are free text and visible to anyone with the link: see [PRIVACY.md](PRIVACY.md).
- Place names are real; the stock, requests and priorities are invented, and no organisation named is involved.

## Tools used
Built with Claude Code (Anthropic's AI coding tool): it wrote much of the code, tests and documents under my direction, and separate AI reviewers attacked them. I choose what ships and answer for it.


## Numbers (synthetic data; each row says where it ran)

| Claim | How to reproduce | Result |
|---|---|---|
| A read-check-write tracker oversells under a rush | `node scripts/benchmark.js` (200 volunteers, 50 blankets, 20 trials) | Naive tracker handed out **200 of 50** in 20/20 trials. This ledger: **exactly 50** in 20/20 trials |
| Over HTTP, through the real API | `node scripts/loadtest.js <url> 3` (works on the deployed Function URL too): 100 / 200 / 500 / 1,000 volunteers for 50 units, 3 rounds each | **5,400 claim requests, 12 rounds, 0 oversold, every round granted exactly 50**, audit clean each time. At 1,000 volunteers: p95 about 180 ms, p99 about 210 ms (DynamoDB Local on a laptop, at most 200 requests in flight; the AWS figures are in the live rows) |
| Survives the failures real DynamoDB produces (fault injection: 20% transaction conflicts, 5% throttles, 10% lost acknowledgements where the write commits but the reply is lost, plus 0-40 ms latency) | `node scripts/chaos.js 1000 10` | **10 rounds x 1,000 volunteers: thousands of conflicts, hundreds of throttles and dozens of lost acknowledgements injected (random per run); every round exactly 50 granted, nobody holding a claim they were told they lost, audit clean.** Control: with the idempotency token removed, 5 to 9 volunteers per round lose a claim they actually hold, and the test fails 3 of 3 rounds. Faults are simulated, not real AWS |
| The DynamoDB engine (what AWS runs) behaves exactly like the in-memory engine the model checker proves | `node scripts/differential.js 400 80`: same random operation sequences on both, every verdict and the final state compared | **32,000 operations, 0 mismatches.** Control: a deliberately broken redirect condition in the DynamoDB engine is caught (4 mismatches in 6,000 operations) |
| Sustained realistic traffic through the real API, including mistakes (bad JSON, unknown ids, duplicate deliveries) | `node scripts/soak.js http://localhost:3000 60 150` | **150 actors for 61 s: 96,993 requests (1,582/s), p50 74 ms, p95 214 ms, p99 709 ms, 0 server errors, audit checked every 2 s (30 checks) and clean at the end.** The first run of this soak **found a real bug**: delivering or releasing a claim at the same moment it was redirected credited the wrong shelter's counters (audit failed 30 of 30 checks). Fixed by making the claim write conditional on the shelter it points at; a regression test and the soak now guard it. DynamoDB Local on a laptop, not AWS |
| Lambda concurrency cap (the 26th request is rejected) | `node scripts/throttle.js http://localhost:3000 25 1000`: a gate in front of the server rejects request N+1 with 429 before it reaches the ledger; 1,000 volunteers retry with backoff and one claim id each | **Cap 25: hundreds to about a thousand rejections, varying per run; 1,000 of 1,000 volunteers answered, exactly the 35 units on the lot granted, audit clean. Cap 5: same result. Cap 1 (extreme): safety held (35 granted, audit clean) but a few of 1,000 gave up after 12 tries, so availability, not correctness, is what a hard cap costs.** The gate simulates Lambda; real throttling was seen in the AWS load run below |
| Permission rules and versioned redirects (demo-grade identity) | `test/auth.test.js` (10 tests) + `test/ddb-race.test.js` (two coordinators redirect one claim, 40 rounds) | **No token → 401 on every write; forged, truncated, wrong-secret, expired tokens → 401; token for another drive → 403; volunteers cannot touch coordinator routes or other people's claims; the claim name comes from the token, not the request. Each rule has a negative control: removing it fails the suite. Two simultaneous redirects: exactly one wins, the loser is told where the claim now is, audit clean in 40/40 rounds.** Key rotation is tested too: tokens signed by the old secret work only during an overlap (`AUTH_SECRET_PREVIOUS`) and are refused the moment it is removed, with nothing half-written. Revoking one person without rotating the key needs a denylist in DynamoDB (planned, not built). The token is HMAC-signed with a shared secret: this is **not** real identity (Cognito replaces the minting step later; the rules stay). Off by default so the public demo needs no sign-in |
| Observability: follow one request end to end | `test/observability.test.js` (3 tests); `Tracing: Active` in `template.yaml` | Every API call writes one structured CloudWatch log line (route, status, verdict, latency, request id) that doubles as metrics (`LatencyMs`, `Errors5xx`, `Refused`, `Stale`); the id is echoed in `x-request-id`, and a hostile id is replaced so logs cannot be forged. X-Ray traces are arriving on the deployed stack (checked 19 December) |
| **Load from inside AWS** (19 Dec, app limit raised to 500 for the run, then back to 50) | `scripts/loadgen.yaml` + `scripts/cloudload.js`, raw output in `docs/aws-cloudload.txt` | **15,000 requests from up to 20 concurrent copies of a generator function, up to 2,000 in flight, a fresh ledger per run: 0 server errors, books balanced in all 5 runs, each of the 3 races granted exactly 50 of 50.** The cost shows in the tail: p99 was 5.9 to 7.7 s for claim races at 2,000 in flight and 9.3 s for mixed traffic at 1,000 in flight, retries after throttling included |
| **Measured on real AWS** (19 Dec, cap 50) | `scripts/loadtest.js <url> 3`, raw output in `docs/aws-loadtest.txt` | **Measured before donations, pickup and new shelters were added.** **5,400 claims, 12 of 12 rounds: exactly 50 units granted, 0 oversold, audit clean.** At 1,000 volunteers p99 is 1.6 to 1.7 s (it was 9.7 to 11.0 s when every request sent a transaction, even with no stock left), seen from a laptop in India with 200 requests in flight; 2,453 throttled requests were retried |
| Visitor sandboxes (one judge's reset cannot touch another's data) | `test/sandbox.test.js`; checked on the live deployment | **Each browser gets its own partition (`sbx#<id>`), with a fresh copy after 24 h; the old items are deleted within about 8 days by DynamoDB TTL. Live check: a claim in sandbox A left B at 150 units; B's reset left A at 143; audits clean.** This separates demo data; it is not security (whoever knows an id can use it). A page reads only its own partition with Query; the 5-minute audit job checks every ledger |
| **Linearizability of the live deployment** (19 Dec): every answer, including page reads and a last read of every load, fits one real-time order replayed on the reference ledger | `node scripts/linearize.js <url> 40 8 6`, raw output in `docs/aws-linearizability.txt` | **40 of 40 histories linearizable: 1,960 requests from 8 concurrent clients, 1,919 overlapping another; stock and shelter limits both hit. Controls rejected: one unit added to a final count 40 of 40, a granted claim reported as refused 14 of 14.** The first version of this check passed a server with the stock condition removed; this one fails it (11 of 30 histories pass, and the run is marked too thin). Histories are small by design (49 requests), because the search grows fast |
| Rules hold under mixed load | `node scripts/benchmark.js`: 50 points, 80 shelters, 5,000 concurrent claim/deliver/release/redirect/need-change ops, 10 trials | 50,000 operations, **0 audit failures**, units conserved in 10/10 (about 800 ops/s on a laptop) |
| Every reachable state of a small world keeps the books balanced (19 Dec) | `node scripts/modelcheck.js 4 2 2` (about 17 min): applies claim, deliver, cancel, redirect and request change from every reachable state, audit in each. `PICKUP=1 ... 3 2 2` adds pickup and expiry | **98,096,256 transitions across 1,362,448 states, 0 violations**; with pickup and expiry, 11,696,672 transitions, 0 violations. 2 collection points, 2 shelters, 4 claims (3 with pickup). Donations, new shelters and reset are covered by tests, not by this check |
| The tests would notice a broken rule | `node scripts/mutation.js` (36 deliberate bugs in both engines and the planner; needs DynamoDB Local) | **36/36 caught.** 4 survived the first run of the memory engine and 3 the first run of the DynamoDB engine; tests were written for each. Also runs on every push (GitHub Actions) |
| Planner vs. no coordination | `npm run eval` (2,000 drives per row) | Tight supply: unmet weighted need **10.0% to 4.8%**, 9.3% fewer unit-km. Scarce: **40.0% to 25.0%**, 11.2% fewer unit-km |
| Planner scale | same script | 200 points x 400 shelters in about 0.4 s |

Limits: rows that name DynamoDB Local were measured on a laptop, not AWS. AWS load was driven from one laptop (`docs/aws-loadtest.txt`) and from up to 20 generator functions inside the same region (`docs/aws-cloudload.txt`); no real users and no other region. Drives are synthetic.
