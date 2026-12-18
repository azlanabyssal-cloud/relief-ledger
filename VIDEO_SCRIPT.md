# Demo video script (target 2:40, hard limit 3:00)

Voice: calm, plain, specific. No adjectives that need proof. Every claim on screen is a number the viewer can re-run.
Narrative: **one concrete failure, show it breaking, show the fix, show it holding, then say what is not done.** Curiosity comes from the opening question, trust from admitting limits.

| Time | On screen | Say (English) |
|---|---|---|
| 0:00 | Black. One line: "200 volunteers. 50 blankets." | "Two hundred volunteers tap 'I'll take one' on the same pile of fifty blankets, in the same second. How many get promised a blanket?" |
| 0:12 | Terminal: `node scripts/benchmark.js` section 1, naive result | "With the tracker most of us would write first, the answer is two hundred. Twenty trials, twenty times oversold. A hundred and fifty people drive to a pile that is empty." |
| 0:30 | Page, header green: "Every unit accounted for" | "This is Relief Ledger. Every blanket, counted once. Collection points, shelter requests and volunteer claims, in one ledger." |
| 0:36 | Terminal: `node scripts/loadtest.js` table, `oversold` column all 0 | (voiceover continues) "Through the real API, a thousand volunteers for fifty units: fifty granted, nine hundred fifty refused, zero oversold, every round." |
| 0:42 | Click "Race them" (200). Big "50 won, 150 refused", audit green | "Same rush, same two hundred. Exactly fifty win. A hundred and fifty are told no, instantly. And the stock still adds up." |
| 1:00 | AWS console: DynamoDB table, then Lambda function. Page URL is the Function URL | "This is real AWS. Lambda behind a function URL, one DynamoDB table. Every claim is a single transaction with conditions, so two people cannot take the same unit." |
| 1:25 | Edit a shelter: Night shelter 50 to 20. Alert appears | "Now the hard part of the brief. A shelter cuts its request while volunteers are already driving. The ledger will not take units back from a moving volunteer. It tells you: thirty units are on the road to nowhere." |
| 1:45 | Click "Redirect to ..." Map line swings to another shelter. Audit green | "One tap. The load moves to a shelter that still needs it, in one transaction. Nothing is lost, nothing counted twice." |
| 2:00 | Plan it, then numbers table in README | "The planner is exact, not a heuristic. On two thousand synthetic drives with tight supply it cuts unmet priority need from ten percent to under five, and saves nine percent of the driving." |
| 2:20 | `node scripts/mutation.js`: 21/21; stress line: 50,000 operations, 0 failures | "Don't take my word for it. A model checker applied every possible operation to every reachable state of a small world: seventy-eight million transitions, over a million states, and the books balanced in every one. Then I broke the code twenty-one ways on purpose. All caught." |
| 2:35 | README "Limits" section | "What is not done: throughput on real AWS is unmeasured, the data is synthetic, and there is no sign-in yet. Built with Claude Code. Repo link below. Thank you." |

## Rules for recording
- Show real AWS (console + Function URL in the address bar). If it is not on screen, it does not count.
- Never claim anything not in the README table. If a number is not re-runnable, do not say it.
- Record the voice in one calm take per segment; subtitles on (judges often watch muted).
- Test the YouTube link signed out before submitting.

## Tone rules (AWS-style, calm, not cringe, not dull)
- Pace: about 140 words per minute, one idea per sentence, short pauses after each number.
- Order inside every segment: problem, what the system does, measured result. Same shape AWS uses in its own case studies.
- Plain active verbs: "claims", "refuses", "reconciles", "redirects". No "revolutionary", "game-changing", "seamless", "powerful".
- Every number is spoken once, with its unit and what it was measured on. Say "synthetic" out loud when data is synthetic.
- Spend the last 15 seconds on limits. Engineers trust a builder who names what is not done.
- Avoid pitch theatre: no rhetorical filler ("imagine a world"), no claims about impact on real shelters, since none were tested.
