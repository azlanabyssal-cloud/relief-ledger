# Deploy runbook (the day AWS access exists)

**Only the account owner can do steps 1 to 3.** After that it is one command.

1. Create or sign in to the AWS account (free plan is enough). Redeem the credit codes in *Billing and Cost Management > Credits*: the Winter Hacks $25 code (WeMakeDevs email) and the Builder Center $10 code.
2. Make credentials available to the terminal: `aws login` (or `aws configure`). Check: `aws sts get-caller-identity` prints an ARN.
3. Set a billing alarm or budget (Billing > Budgets) so the demo cannot surprise you.
4. Run: `scripts/deploy.sh` (default region `ap-south-1`).

It validates the template, builds, deploys (Lambda, Function URL, DynamoDB table, audit job, CloudWatch alarms), prints the live URL, smoke-tests it, and runs `scripts/loadtest.js` against the real deployment, saving the table to `docs/aws-loadtest.txt`.

## What to record for the video (needs the AWS console open)
- CloudFormation: the `relief-ledger` stack, all resources green.
- Lambda: the function, its Function URL, concurrency limit 25.
- DynamoDB: the table with items after the concurrency test.
- CloudWatch: the `AuditFailures` metric at 0 and the three alarms in OK state.
- The page at the Function URL running the concurrency test.

## After judging
`sam delete --stack-name relief-ledger --region ap-south-1 --no-prompts` removes everything except the DynamoDB table (retained on purpose); delete that in the console if the data is no longer needed.

## Not verified yet
Everything above is validated with `sam validate --lint` and `sam build` only. Real-AWS behaviour (cold-start time, latency, cost per run, whether `ClientRequestToken` and retries behave as simulated) is untested until step 4 runs.
