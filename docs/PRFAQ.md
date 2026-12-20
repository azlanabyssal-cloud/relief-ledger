# Relief Ledger: Working Backwards (PR/FAQ)

*Working backwards: the customer first, then the press release, then the hard questions. **Built** means it runs and is tested. **Planned** means it is not built.*

## Press release (the day it ships)

**Winter donation drives can stop promising the same blanket twice.**

Relief Ledger gives volunteer coordinators one live record of what each collection point holds, what each shelter has asked for, and who is carrying what. When two volunteers reach for the same pile and there is only enough for one, one gets it and the other is told no. When a shelter asks for fewer while volunteers are on the way, the page shows which loads are no longer wanted. If another shelter can take a load, one tap redirects it. Every unit stays accounted for: on hand, in transit, or delivered.

> "We never ran out of blankets. We ran out of *accurate counts*. By evening three volunteers had been promised the same bundle and a shelter that had asked for fifty got none." *(Illustrative scenario for the customer we are designing for; not a quoted real person. No coordinator has been interviewed yet.)*

## Customer
A volunteer coordinator at a winter donation drive in an Indian city: dozens of collection points, a handful of shelters, volunteers on WhatsApp. Their worst day is not low donations; it is wrong promises.

## Customer problem, in measurable terms
A tracker that reads a count, checks it, then writes it back lets every concurrent volunteer succeed. We measured this on DynamoDB Local on a laptop, with 200 volunteers, 50 blankets and 20 trials. **The simple tracker promised 200 blankets out of 50 in every trial** (`node scripts/benchmark.js`).

## Mechanism, not intention
Asking volunteers to be careful does not stop a double promise. These three things do the work:
1. Every granted claim, delivery, release, redirect and request change is **one transaction with conditions** (DynamoDB `TransactWriteItems`). The condition is the rule, and the database checks it at the moment of the write.
2. An **audit** checks that in stock + on the way + delivered = total donated. It runs on each page refresh and every 5 minutes over every ledger. If records keep changing during a refresh, the page says it is still counting.
3. **Tests** of the audit and rules. A model check of the in-memory engine covered every reachable state of a small world (2 collection points, 2 shelters, 4 claims): 98,096,256 transitions, 0 violations. A separate comparison of 32,000 operations found 0 mismatches between that engine and the DynamoDB engine. The tests caught all 36 bugs we planted in both engines and the planner. 50,000 mixed operations on DynamoDB Local had 0 audit failures.

## Customer FAQ
**Does it replace WhatsApp?** No. The group chat stays. A volunteer can tap "Share on WhatsApp" to post a load and the drive link there.
**What if a shelter cuts its request mid-route?** The ledger never takes items from a volunteer who is on the way. It reports the extra items. It offers a redirect if another shelter needs that item and can take the whole load (built).
**What does a coordinator not get yet?** Sign-in on the public demo, SMS or WhatsApp messages (a browser notification exists; checked by hand on one Android phone, not on iPhone), and a way to set up their own drive. (The volunteer phone view and the 2-hour hold are built.)

## Internal FAQ (the hard questions)
**Why will this matter in 2027 and beyond?** Winter drives are seasonal. We expect flood relief, food banks and school-kit drives to have the same problem: two people claim the same thing. The counting rules do not depend on the item. This build accepts blankets and jackets; adding a type is a small code change. *(Reasoned, not yet validated with a second use case.)*
**Why DynamoDB and not a SQL database?** A claim must check the stock, the shelter's request and the claim id, and write them in one step. A DynamoDB transaction does this, is billed per request, and leaves no server to patch. A SQL database could also do the check. Between drives some costs remain: alarms, the 5-minute audit job, logs, metrics and stored data.
**What is the cost on AWS?** Estimated, not measured: about US$1 for a drive of 20 phones over 4 hours (arithmetic in the README). Lambda and DynamoDB bill per request. The five alarms cost about US$0.50 a month even when nobody uses the app.
**What is not proven?** Real shelter data, real users, delivery actually reaching the shelter, and traffic from outside the AWS region at scale. Planner savings are on synthetic drives.
**What would we build next, in order?** (1) a shelter role on the signed-in stack, so that only the shelter can confirm receipt (the button exists), (2) an alert when a shelter changes its request, (3) a pilot with one real drive, (4) your own drive with your own places. Donations and new shelter requests are built.
**What did we decide not to build?** A route optimiser over real roads (straight-line km is enough to rank plans), and any AI step in the counting path. Code decides; a model may later read messy donation messages, but never moves stock.

## Principles we applied
Customer obsession: we started from the wrong promise. Ownership: we list the limits above. Frugality: one table, billed per request.
