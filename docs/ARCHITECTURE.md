# Architecture, as built

![Architecture](architecture.svg)

## One request
Browser page → Lambda Function URL → `src/app.js` → ledger (`src/ledger-ddb.js`) → one DynamoDB table.
A claim is ONE `TransactWriteItems` call with three conditions: the collection point still has the units, the shelter still wants them, and the claim id is new. If any fails, nothing is written. A claim that already cannot succeed is refused from a consistent read, without a transaction.

## Data
One table, key `pk` + `sk`. `pk` is one space: the shared demo ledger, or one visitor's private copy. `sk` is the item: `lot#…`, `need#…`, `claim#…`. Donation receipts (`gift#…`, so a repeat counts once) sit in a separate `<space>#gifts` partition that page reads never load, and they expire. Each shelter keeps `asked`, `claimed`, `delivered` and `remaining`. Reset writes a complete new generation and moves one pointer to it, so a claim in flight cannot mix with fresh stock. Visitor copies expire by DynamoDB TTL.

## Around it
- A claim is `claimed` (promised, expires in 2 hours), `picked` (in hand, never expires), `delivered` or `released`.
- A scheduled Lambda (every 5 minutes) releases expired claims and reconciles every ledger. It is the only reader that scans the table.
- Four CloudWatch alarms (audit failure, server errors, throttles, function errors) publish to an SNS topic; email needs the `AlertEmail` parameter.
- GitHub Actions runs the tests, the two-engine comparison, the planted bugs and a small exhaustive check on every push. One structured log line per request, and X-Ray tracing.
- Reserved concurrency bounds the cost of the public URL.
- The public demo has no API Gateway: fewer moving parts.
- DynamoDB Streams → a Lambda → EventBridge (`ClaimRedirected`) → SQS. At least once, so a consumer must tolerate repeats.
- A second stack (`template-secure.yaml`): HTTP API with a Cognito JWT authorizer on every write, roles from Cognito groups, one shared ledger.

## Not built
Sign-in for the public demo or a sign-in screen for the secure stack, push updates to open pages, SMS or automatic WhatsApp messages (the page only opens WhatsApp with a ready message), collection points at new places, road routing, and any AI step.
