# What this demo stores

The collection points, shelters and priorities are invented. You can type two things: your name and a shelter's name. Both are visible to anyone with the drive's link and kept as below.

| What | Where | Who can see it | How long |
|---|---|---|---|
| The name you type (or a random `Volunteer-1a2b`) on each load | DynamoDB, Sydney (`ap-southeast-2`) | Anyone with that drive's link | A visitor's copy is deleted by DynamoDB expiry within about 8 days; point-in-time backups keep it up to 35 days |
| Loads on the shared ledger (used only when a browser sends no drive id, or past the daily limit) | Same table | Anyone using the public link | Until the table is deleted |
| Volunteer name on a redirect notice | SQS, Sydney | The AWS account owner | 1 day; up to 14 days if delivery failed |
| Signed-in stack only: username, password hash, group | Cognito, Sydney | The AWS account owner | Until the user pool is deleted |
| Only if you tap the alert button: your browser's push address, with your name | DynamoDB, Sydney. The push service (Google, Mozilla, Apple or Microsoft) delivers an empty message | The AWS account owner | 1 day |
| Request logs: route, result, timing, request id. No names | CloudWatch | The AWS account owner | 14 days |

Use a first name or a nickname. Do not type phone numbers or anything about another person.

This has **not** been reviewed against India's Digital Personal Data Protection Act. Before a real drive it needs: a named person who deletes on request, deletion of names a set time after the drive, an age rule, and shelters shown by area rather than address.
