# Relief Ledger: every blanket, counted once

**Demo video (1:45):** https://youtu.be/dJWPA2pL_y8

**Try it live:** https://6k4aiiipulh3jcowa563lsy6nu0qgqfm.lambda-url.ap-southeast-2.on.aws/ (made-up data; you get your own copy. A demo link, taken down after judging.)

For volunteer coordinators who run winter blanket and jacket drives. Relief Ledger shows what each collection point holds, what each shelter asks for, and which volunteer is carrying what. When two volunteers want the same blankets and there is only enough for one, only one gets them. When a shelter asks for fewer while a volunteer is on the way, the page offers another shelter for that load, if one can take it.

**What AWS does:** one Lambda function serves the page and the API. Each claim is one DynamoDB transaction with conditions, so the database decides who gets the stock. A second Lambda job audits the counts every 5 minutes. A redirect also leaves the table's stream as an EventBridge event on an SQS queue. A second stack puts API Gateway and Cognito in front of every write. In a local test with 200 volunteers and 50 blankets, a check-then-save tracker promised all 200.

A prototype on made-up data: no real shelter has used it yet. [What it does not do](#limits).

Built for Winter Hacks 2026 (the "Blanket Run" brief).

[![tests](https://github.com/azlanabyssal-cloud/relief-ledger/actions/workflows/test.yml/badge.svg)](https://github.com/azlanabyssal-cloud/relief-ledger/actions/workflows/test.yml)

![A shelter has cut its request while blankets are on the way; the page offers another shelter for that load](docs/screenshot.png)

## Try it in 90 seconds (nothing to install)
1. Open [the live demo](https://6k4aiiipulh3jcowa563lsy6nu0qgqfm.lambda-url.ap-southeast-2.on.aws/?v=Asha) and, in a second window of the same browser, [the same page as Ravi](https://6k4aiiipulh3jcowa563lsy6nu0qgqfm.lambda-url.ap-southeast-2.on.aws/?v=Ravi).
2. Tap **Reset demo data** twice. Under **What shelters need**, choose **Night shelter, Bus stand**, type **10** and tap **Update request**, so there is only enough for one of you. Wait two seconds until both windows show the shelter needing 10.
3. Tap **I'll take 10** on the Night shelter load in one window, then in the other **within two seconds**: the second is told "Not taken: Asha already has it covered for Night shelter, Bus stand". If you are slower, the load has already left the second window's list (the page re-reads every two seconds), which is the same rule at work.
4. Where the load is listed, tap **Demo: now the shelter needs none**, then **Redirect to …**. The other window shows the change within about two seconds.

## What the brief asks for, and where it is

The brief asks for three things and names one hard part. Where each lives:

| The brief says | In Relief Ledger |
|---|---|
| Show what each collection point has | Network map and stock per point, live (2 s refresh) |
| Show what nearby shelters asked for | "What shelters need" with delivered / on the way / asked for bars |
| Show which pickups volunteers claimed | "Who is carrying what", with Delivered and Cancel |
| **Hard part:** two volunteers claim the same bundle | 500 volunteers each claim 1 blanket for a shelter that asked for 50: 50 granted, 450 refused |
| **Hard part:** a shelter's needs change mid-route | "Update request" reports units already on the way that are no longer wanted; one tap redirects a load, if another shelter can take all of it |
| A drive that keeps moving | "Add to the drive": a donation arrives, another shelter asks (each sent twice still counts once) |
| A volunteer already on the road | "Picked up": the 2-hour hold no longer applies to that load |
| Two people, two phones | "Copy drive link" opens the same ledger on both |
| Suggested stack: Amplify, Lambda, DynamoDB | Lambda + DynamoDB transactions deployed; Amplify not used |

## Six tests on the live AWS deployment
We ran all six from one laptop. To repeat them, run `node scripts/prove.js <url>`. The raw output, with date and commit, is in [`docs/aws-mechanisms.txt`](docs/aws-mechanisms.txt). Heavier load from inside AWS is in [Evidence](docs/EVIDENCE.md).

| Mechanism | Test | Result |
|---|---|---|
| One conditional transaction per claim | 500 volunteers want the same 50 blankets | 50 granted, 450 refused |
| One claim id per request | the same request sent 100 times | answered yes 100 times, stock taken once |
| Input checks | 300 bad requests | 0 accepted, 0 units moved |
| A cut request stays cut | 20 on the way, request lowered to 5, redirected | shelter still asks for 5 |
| Reset writes a new copy | reset pressed among 200 claims | books balance |
| Consistent page reads | 1,000 mixed actions, 80 reads | 0 reads saw wrong books |

![Architecture](docs/architecture.svg)

Scaling and roadmap: see [SCALING.md](docs/SCALING.md). Edge cases: [EDGE_CASES.md](docs/EDGE_CASES.md). Customer narrative: [PRFAQ.md](docs/PRFAQ.md). Deploy: [DEPLOY.md](docs/DEPLOY.md).

**On a phone:** the first panel is the volunteer's job: tap **I'll take 10**, then **Picked up**, **Delivered** or **Cancel**. A claim that is only promised goes back to the shelf after 2 hours; a picked-up load never does. Add `?v=Asha` to the address to give a window its own volunteer name.

**Reset is safe under load:** it writes a complete new copy of the data and moves one pointer to it, so a claim in flight can never mix with fresh stock (`test/reset-race.test.js`).

A separate check on the live deployment replayed 40 small concurrent histories (1,960 requests, 8 clients): all 40 fit a one-at-a-time order ([aws-linearizability.txt](docs/aws-linearizability.txt), 19 December).

## Run it locally
1. `npm install`
2. `node src/server.js`, then open http://localhost:3000. This runs the same rules on an in-memory store and needs nothing else. For real DynamoDB transactions, first run `docker run -d -p 8000:8000 amazon/dynamodb-local -jar DynamoDBLocal.jar -inMemory`, then start with `DDB_ENDPOINT=http://localhost:8000 node src/server.js`.
3. Follow the four steps above on http://localhost:3000. Then tap **Reset demo data** twice and press **Run test**: 200 claims fire at once; expect exactly 50 to win and 150 to be refused.
On the in-memory store the page says so, and its "race" is not a true race because JavaScript runs those calls one after another. `npm test` runs 113 tests; every push also runs them in GitHub Actions. Locally, the DynamoDB tests are skipped if DynamoDB Local is not running.

## How it works
- `src/ledger-ddb.js`: each action (claim, deliver, release) is ONE `TransactWriteItems` call with conditions, so the database, not our code, decides who wins a race. DynamoDB conditions cannot do arithmetic, so each shelter keeps a maintained `remaining` counter.
- `src/planner.js`: exact minimum-cost flow. First maximise priority-weighted need met, then minimise distance.
- A shelter that cuts its request can never take units back from a volunteer already driving; the difference is reported as surplus, and one tap redirects that volunteer's load, if another shelter still needs all of it (`reassign`, one transaction).
- Nothing here uses an AI model to decide stock. (Planned, not built: a language step to read shelters' messy messages, which would only propose a request for a person to confirm.)

## AWS, honestly
**Deployed and checked on AWS** (Sydney, `ap-southeast-2`): one Lambda function behind a Function URL, one DynamoDB table, both from `template.yaml` with the SAM CLI. Each granted claim, delivery, cancel and redirect is a single DynamoDB transaction with conditions; transactions cancelled with `TransactionConflict` are retried with jitter. The template also gives least-privilege IAM, 14-day retention for the app's logs, point-in-time recovery, a retained table, an audit job every 5 minutes over every ledger, and five CloudWatch alarms (audit failure, server errors, throttles, function errors, undelivered notices) that publish to an SNS topic. Email is sent only if the stack is deployed with `AlertEmail` and that address confirms. The running stack reserves 50 concurrent executions for the app (`MaxConcurrency=50`) to bound the cost of a public URL; the page retries a throttled request with backoff. The URL is public so that judges can open it (`UrlAuth=NONE`), with synthetic data only. The public demo uses a Function URL, not API Gateway: one fewer moving part. Amplify, Step Functions and Bedrock are **not used**.

**Redirect notices, with the page closed.** While carrying a load, a volunteer can tap **Alert this phone if my load is redirected**. The table's change stream feeds a Lambda that publishes a `ClaimRedirected` event to EventBridge; a rule puts it on an SQS queue; a sender Lambda reads the queue and sends a Web Push notification, which arrives with the page closed. The push carries no data. A notice that fails three times goes to a dead-letter queue with an alarm. Proved on the live demo with `node scripts/prove-push.mjs <url>`: [aws-push.txt](docs/aws-push.txt). Measured in Chrome on a Mac; also checked by hand on an Android phone (Redmi Note 14 Pro, 20 December, not logged); iPhones get no alert from this page (iOS needs an installed web app). The request path does not know any of this exists.

**Signed-in drive.** [template-secure.yaml](template-secure.yaml) runs the same code as a real drive would: API Gateway checks a Cognito token before any write reaches the app, and the volunteer or coordinator role comes from the Cognito group. It is deployed as a second stack; writes with no token or a forged one get `401` ([aws-signin.txt](docs/aws-signin.txt)). The role rules are covered by tests and were exercised on the deployed function ([aws-roles-direct.txt](docs/aws-roles-direct.txt), invoked directly, not through a real sign-in). This stack's page starts with a [sign-in screen](https://o6wn5i3vi4.execute-api.ap-southeast-2.amazonaws.com/): the password goes from the browser straight to Cognito, and a volunteer does not see the coordinator's controls. Accounts are made by the coordinator, so no public test account exists. [How to deploy it and add people](docs/DEPLOY.md#signed-in-stack).

## Feasibility
- **Cost of one drive, estimated not measured:** 20 phones open for 4 hours, refreshing every 2 s, is 144,000 page reads: about US$0.75 of DynamoDB reads, US$0.15 of Lambda and US$0.08 of logs, so **about US$1**. Plus five alarms (US$0.50 a month) and custom metrics. List prices for Sydney as looked up on 19 December; assumes 100 ms per request at 512 MB and a short claim list (long lists cost more, because every claim is re-read). Push updates instead of polling are the first saving.
- **Size:** DynamoDB reads at most 100 items in one consistent transaction. Larger drives are read in groups of 100, checked by version before and after (tested with 240 items). The page itself allows 20 shelter requests.
- **Who would run it (a plan, not a fact):** the host organisation owns the AWS account and the bill, a coordinator adds shelters and confirms each one by phone, one named person receives the alarms (`AlertEmail`), and paper or the group chat is the fallback when the app is down.
- **Why not the group chat or a shared sheet?** A group chat does not reserve stock. A sheet lets two people act on the same free row unless someone polices it. The narrow thing added here: a 2-hour hold on a bundle, and redirecting a load mid-route, from a link.
- **Before a real drive:** a shelter role (so that only the shelter can confirm receipt), your own drive instead of a demo copy, collection points outside the built-in list, Telugu and Urdu text checked by native readers, a privacy review, and one coordinator who will try it.
- **Why no queue for claims?** A volunteer needs yes or no at once, and the stock check happens inside the one transaction that takes the stock.

## Limits
- The phone alert is sent when a load is **redirected**, not when a shelter only cuts its request: if no other shelter can take the load, the coordinator has to message the volunteer. It reaches the last phone that asked under that name, for 24 hours.
- Demo data is synthetic: the collection points, shelters and priorities are invented. No real shelter has used this.
- The planner moves units to shelters; it does not plan vehicle routes.
- The public demo has no sign-in, so anyone with a drive's link can do everything on it. The signed-in stack above has a sign-in screen and enforces roles. A script that sends no visitor id cannot reset the shared ledger. The signed-in stack runs in the same Sydney region: this AWS account's policy blocked Mumbai.
- **Confirmation is not proof of identity.** The shelter can tap "received" on a delivered load, but without sign-in anyone with the link can tap it. The audit proves the arithmetic, not that goods arrived.
- You cannot set up your own drive: every visitor gets a copy of the made-up one, for 24 hours (up to 3,000 new copies a day on the deployed demo; after that visitors share one).
- English only, and it needs a connection to claim. It says when its numbers are old.
- Names are free text and visible to anyone with the link: see [PRIVACY.md](docs/PRIVACY.md).
- Place names are real; the stock, requests and priorities are invented, and no organisation named is involved.

## Tools used
Built with Claude Code (Anthropic's AI coding tool): it wrote much of the code, tests and documents under my direction, and separate AI reviewers attacked them. I choose what ships and answer for it.

## Evidence
Every measured claim, with the command that reproduces it and where it ran: [docs/EVIDENCE.md](docs/EVIDENCE.md).

## License
[MIT](LICENSE).
