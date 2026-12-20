#!/bin/sh
# Create one person on the signed-in drive and put them in a role. You type the password; it is never stored.
#   sh scripts/add-user.sh <name> <coordinator|volunteer>
set -eu
region=${AWS_REGION:-ap-southeast-2}
pool=$(aws cloudformation describe-stacks --stack-name relief-ledger-secure --region "$region" --query "Stacks[0].Outputs[?OutputKey=='UserPoolId'].OutputValue" --output text)
printf 'Password for %s (12+ characters): ' "$1"; stty -echo; read -r pw; stty echo; echo
aws cognito-idp admin-create-user --region "$region" --user-pool-id "$pool" --username "$1" --message-action SUPPRESS >/dev/null
aws cognito-idp admin-set-user-password --region "$region" --user-pool-id "$pool" --username "$1" --password "$pw" --permanent
aws cognito-idp admin-add-user-to-group --region "$region" --user-pool-id "$pool" --username "$1" --group-name "$2"
echo "$1 is a $2."
