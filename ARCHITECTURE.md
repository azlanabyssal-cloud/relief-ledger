# Relief Ledger: whole-picture plan, 18 Dec 2026

Contest facts (read from the event rules, 18 Dec): build window 17 Dec 8:00 to 20 Dec 23:59 IST; the repo history must match those dates; the demo video must show AWS; judges score only the repo, video and writeup; AI tools must be listed; fast-track is for 2028/2027 students (Azlan qualifies); the panel is mostly working engineers, so correctness and honesty beat buzzwords.

## 1. Problem (the contest's own "Blanket Run" brief)
A volunteer group has donated blankets and jackets spread over collection points. Shelters ask for specific things. Volunteers claim pickups. Stock goes wrong when **two volunteers claim the same bundle** or **a shelter's need changes mid-route**.

**Person and moment:** an NSS/volunteer coordinator on a cold night with a car boot of blankets and three shelter calls coming in. [Real quote needed: one question to GPREC's NSS programme officer, see section 8.]

## 2. Solution in one line
One trustworthy ledger (nothing double-claimed, nothing lost), a planner that sends the right units to the right shelter with the least distance, and an AI step that only turns messy messages into structured requests.

## 3. The three parts and how each is proven
| Part | What it does | How it is checked | Status |
|---|---|---|---|
| Ledger (`src/ledger.js` in memory, `src/ledger-ddb.js` on DynamoDB) | Every claim, delivery, release, redirect and need change is ONE conditional transaction | tests (17 total): race for the last units, no over-claim, units conserved, audit catches corruption, 50 random interleavings x 600 steps | **built, passing** |
| Planner (`src/planner.js`) | Min-cost flow: first maximise priority-weighted need met, then minimise km | Matches exhaustive search on 200 tiny drives; measured against a 'highest priority first, then nearest' baseline on 1,000 synthetic drives per row | **built, passing** |
| Parser | Bedrock Nova turns "20 blankets, 5 kids jackets, tonight" into a structured need. Code verifies every quoted phrase exists in the message; if not, the field is shown for a human to confirm | Accuracy on 30 hand-written messages (English, Telugu, mixed), reported with the misses | not built |

**Rule that matches how AWS judges think:** the model reads language; deterministic code decides stock and assignments. The model can never move a unit.

## 4. AWS architecture (all in one CDK or Amplify repo)
- **Amplify Hosting + Cognito:** coordinator and volunteer sign-in, one web page.
- **Lambda behind a Function URL (no API Gateway, by choice: cheaper, simpler; add API Gateway only if throttling or usage plans are needed):** `claim`, `deliver`, `release`, `change-need`, `plan`.
- **DynamoDB with TransactWriteItems:** the ledger. Conditions live in `src/ledger-ddb.js`.
- **DynamoDB Streams to Lambda to SNS:** when a need changes mid-route, volunteers already carrying that item are alerted.
- **EventBridge Scheduler:** claims not delivered in 45 minutes are released automatically.
- **Step Functions:** pickup, deliver, confirm workflow with a timeout path (visible going green in the video).
- **Bedrock (Nova):** the parser only.
- **CloudWatch:** the "stock conserved" audit as a scheduled alarm.
The list above is the full plan (11 services); only DynamoDB is built and tested today, and Lambda has a deploy template (`template.yaml`, validated, not deployed). Cut if short on time: Step Functions first, then SNS.

## 5. Feasibility (2.5 days, 2 people)
- Done: ledger on memory and on DynamoDB Local, planner, redirect of stranded claims, web page, Lambda handler and SAM template.
- Remaining: `sam deploy` once an AWS account exists, console shots for the video, architecture diagram.
- Sun: video, writeup, submit when the form opens at 08:00 (do not wait for midnight).
- Cut list in order: Step Functions, SNS alerts, parser, Cognito (use a coordinator code).
- Hard dependency: an AWS account. Without it the video cannot show AWS, and the entry is invalid. Local emulation (LocalStack, SAM) is allowed but weaker.

## 6. Long-term value (honest)
The same ledger fits any drive where donations meet requests: winter blankets now, school kits, flood relief, Ramzan food kits. A campus NSS unit could reuse it every year. No claim of real users until someone uses it; the writeup will say "tested on synthetic drives".

## 7. Risks and open items
1. Not yet deployed to an AWS account, so AWS-side throughput, latency and cost are unmeasured. 2. The idea is one of six briefs on the contest page, so depth and honesty must carry it. 3. Planner is v1: straight-line distance, no vehicle routing, only supply-to-need flow. 4. No real users yet: validated on synthetic drives only.

## 8. Validation still needed
Talk to one NSS or relief coordinator about what goes wrong when two volunteers take the same stock, and record the answer with permission. Run the load test on the deployed URL.

## 9. Tools used (required in the writeup)
Claude Code for pair programming and test review. Every line must be explainable by the team.
