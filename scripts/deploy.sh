#!/usr/bin/env bash
# One command from "AWS credentials work" to "live URL plus measured numbers".
# Needs: aws CLI logged in (aws sts get-caller-identity works), sam CLI, node.
# Usage: scripts/deploy.sh [region=ap-south-1]
set -euo pipefail
REGION="${1:-ap-south-1}"; STACK=relief-ledger
cd "$(dirname "$0")/.."

echo "== Who am I deploying as?"; aws sts get-caller-identity --query Arn --output text --region "$REGION"
echo "== Validate and build"; sam validate --lint; sam build
echo "== Deploy (Lambda, DynamoDB, alarms, audit job)"
sam deploy --stack-name "$STACK" --region "$REGION" --resolve-s3 --capabilities CAPABILITY_IAM \
  --no-confirm-changeset --no-fail-on-empty-changeset
URL=$(aws cloudformation describe-stacks --stack-name "$STACK" --region "$REGION" \
  --query "Stacks[0].Outputs[?OutputKey=='Url'].OutputValue" --output text)
echo "== Live at: $URL"
echo "== Smoke test"; curl -fsS "${URL}api/state" | head -c 200; echo
echo "== Load test against the real deployment (results saved to docs/aws-loadtest.txt)"
node scripts/loadtest.js "$URL" 3 | tee docs/aws-loadtest.txt
echo "== Consistency job (audit metric) is scheduled every 5 minutes; alarms: $STACK"
echo "Tear down when judging is over:  sam delete --stack-name $STACK --region $REGION --no-prompts"
