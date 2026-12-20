# Deploy runbook

**Only the account owner can do steps 1 to 3.** After that it is one command.

1. Create or sign in to the AWS account (free plan is enough). Redeem the credit codes in *Billing and Cost Management > Credits*: the Winter Hacks $25 code (WeMakeDevs email) and the Builder Center $10 code.
2. Make credentials available to the terminal: `aws login` (or `aws configure`). Check: `aws sts get-caller-identity` prints an ARN.
3. Set a billing alarm or budget (Billing > Budgets) so the demo cannot surprise you.
4. Run: `scripts/deploy.sh` (default region `ap-southeast-2`, reserved concurrency 50). A brand-new AWS account allows only 10 concurrent Lambdas: ask for an increase first, or deploy with `MaxConcurrency=0`.

It validates the template, builds, deploys (Lambda, Function URL, DynamoDB table, audit job, four CloudWatch alarms, SNS topic), prints the live URL, smoke-tests it, and runs `scripts/loadtest.js` against the real deployment, saving the table to a new dated file in `docs/`.

## After judging
`sam delete --stack-name relief-ledger --region ap-southeast-2 --no-prompts` removes everything except the DynamoDB table (retained on purpose); delete that in the console if the data is no longer needed.

## Verified, and not
Deployed and load-checked on AWS on 19 December (`docs/aws-loadtest.txt` from a laptop, `docs/aws-cloudload.txt` from inside the region). Not measured: the real bill, and real users.

## Signed-in stack
```
sam build -t template-secure.yaml && sam deploy --stack-name relief-ledger-secure --region ap-southeast-2 --resolve-s3 --capabilities CAPABILITY_IAM
sh scripts/add-user.sh ravi coordinator
aws cognito-idp initiate-auth --region ap-southeast-2 --auth-flow USER_PASSWORD_AUTH --client-id <ClientId output> --auth-parameters USERNAME=ravi,PASSWORD=<password>
```
Send the **AccessToken** (not the IdToken) as `Authorization: Bearer <token>`: the app reads the `username` claim, which the ID token does not carry. Remove with `sam delete --stack-name relief-ledger-secure`; its table is retained.
