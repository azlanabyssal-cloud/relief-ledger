# Video script (under 3:00)

Read the **Say** column aloud in your own voice. Everything in it was true of the deployed app on 18 December.
If you deploy a change before recording, check these claims again.

## Before you record
- Open the live link in **two narrow windows side by side** (same browser, so they share one demo ledger). They are "volunteer 1" and "volunteer 2".
- Press **Reset demo data**. In "Shelter requests", set the Night shelter to **10** and apply. Now only one volunteer can take that load.
- Rehearse the double tap: tap **I'll take 10** in window 1, then in window 2 within a second (the page refreshes every 2 seconds).
- Have AWS console tabs ready: the Lambda function, the DynamoDB table items, the CloudWatch alarms. Hide the account number and email.
- Record at 1080p. Speak slower than feels natural.

## Script

| Time | Show | Say |
|---|---|---|
| 0:00 | Two windows side by side | "A night shelter in Kurnool needs ten blankets. Two volunteers see that at the same moment, and both say: I'll take it." |
| 0:12 | Tap in window 1, then window 2 | "One gets it. The other is told why not, right away. Without this, two people drive across town and another shelter gets nothing." |
| 0:27 | Phone view, header totals | "This is Relief Ledger. Every blanket, counted once. On hand, plus on the way, plus delivered, always equals what was donated." |
| 0:42 | Tap Delivered | "A volunteer sees what is needed and where to pick it up, takes a load, and taps Delivered. That is the whole job." |
| 0:57 | New claim, then lower that shelter's request, tap Redirect | "Plans change mid-route. A shelter now needs less while blankets are already travelling. The app says how many, and redirects them." |
| 1:17 | Generate plan | "For the coordinator, one button plans what is left: highest need first, then the least driving." |
| 1:30 | Architecture diagram, then console: Lambda, DynamoDB | "It runs on AWS. One Lambda function behind a function URL, and DynamoDB. Each claim is a single transaction with conditions, so the database decides who wins, not my code." |
| 1:50 | CloudWatch alarms | "Structured logs, traces and alarms are part of the template." |
| 1:56 | `test/unique-ids.test.js` | "Testing on real AWS broke it twice. First: two copies of my function created the same claim ID. The replies said fifty-two grants for fifty blankets, while the database stayed at fifty. A random ID fixed it." |
| 2:14 | `test/reset-race.test.js` | "Second: pressing Reset while claims were arriving left the books wrong, three times out of three. Now Reset builds a fresh copy and switches to it in one write. Three out of three clean." |
| 2:31 | `scripts/modelcheck.js` output | "A model checker also tried every move from every reachable state of a small ledger: seventy-seven million transitions, no violations. It did not cover Reset, which is why that bug got through." |
| 2:46 | README limits, then the app | "The data is synthetic and sign-in is not on yet. Next is a pilot with one real drive. Built with Claude Code." |

Spoken words: about 330, which is under three minutes at a calm pace.

## Do not say
- "Fully secure", "never fails" or "zero bugs".
- Any latency figure: the measured ones are from before the latest changes.
