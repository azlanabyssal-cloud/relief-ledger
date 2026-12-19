# Relief Ledger: Working Backwards (PR/FAQ)

*Written the Amazon way: start from the customer, write the press release first, then answer the hard questions. Status labels are honest: **built** means it runs and is tested, **planned** means it is not built.*

## Press release (the day it ships)

**Winter donation drives can now promise every blanket exactly once.**

Relief Ledger gives volunteer coordinators one live record of what each collection point holds, what each shelter has asked for, and who is carrying what. When two volunteers reach for the same pile, one gets it and the other is told no. When a shelter changes its request while volunteers are already driving, the coordinator sees which loads are now stranded and redirects them in one tap. Every unit stays accounted for: on hand, in transit, or delivered.

> "We never ran out of blankets. We ran out of *accurate counts*. By evening three volunteers had been promised the same bundle and a shelter that had asked for fifty got none." *(Illustrative scenario for the customer we are designing for; not a quoted real person. No coordinator has been interviewed yet.)*

## Customer
A volunteer coordinator at a winter donation drive in an Indian city: dozens of collection points, a handful of shelters, volunteers on WhatsApp. Their worst day is not low donations; it is wrong promises.

## Customer problem, in measurable terms
A tracker that reads a count, checks it, then writes it back lets every concurrent volunteer succeed. Measured: **200 volunteers, 50 blankets, 20 trials: the naive tracker promised 200 of 50 every time** (`node scripts/benchmark.js`).

## Mechanism, not intention
Amazon's rule: good intentions do not count; mechanisms do. The mechanism here:
1. Every claim, delivery, release, redirect and request change is **one transaction with conditions** (DynamoDB `TransactWriteItems`). The condition is the rule; there is no code path that skips it.
2. An **audit** reconciles on hand + in transit + delivered = total donated on every page refresh, and every 5 minutes over every ledger.
3. The audit and rules are **verified, not asserted**: exhaustive model check (98,096,256 transitions across 1,362,448 reachable states, 0 violations), 36 deliberate bugs in both engines and the planner all caught, 50,000 mixed concurrent operations with 0 audit failures.

## Customer FAQ
**Does it replace WhatsApp?** No. It is the record the group chat points to.
**What if a shelter cuts its request mid-route?** The ledger never takes units from a moving volunteer; it reports the surplus and offers a redirect to a shelter that still needs that item (built).
**What does a coordinator not get yet?** Sign-in on the public demo and SMS/WhatsApp notifications. (The volunteer phone view and claim expiry are built.)

## Internal FAQ (the hard questions)
**Why will this matter in 2027 and beyond?** Winter drives are seasonal, but the problem is not: any many-to-many allocation of scarce physical goods (flood relief, food banks, vaccine camps, school-kit drives) has the same "two people claimed the same thing" failure. The counting rules do not depend on the item. This build accepts blankets and jackets; adding a type is a small code change. *(Reasoned, not yet validated with a second use case.)*
**Why DynamoDB and not a SQL database?** One hot item contended by hundreds of clients needs conditional writes at the item, per-request billing, and no server to patch. Cost scales to zero between drives (frugality).
**What is the cost on AWS?** Estimated, not measured: about US$1 for a drive of 20 phones over 4 hours (arithmetic in the README). Lambda and DynamoDB are pay-per-request, so an idle deployment costs very little.
**What is not proven?** Real shelter data, real users, delivery actually reaching the shelter, and traffic from outside the AWS region at scale. Planner savings are on synthetic drives.
**What would we build next, in order?** (1) Cognito sign-in with a role for coordinators, volunteers and shelters, (2) an alert when a shelter changes its request, (3) a sign-in so that only the shelter can confirm receipt (the button exists), (4) a pilot with one real drive, (5) your own drive with your own places. Donations and new shelter requests are built.
**What did we decide not to build?** A route optimiser over real roads (straight-line km is enough to rank plans), and any AI step in the counting path. Code decides; a model may later read messy donation messages, but never moves stock.

## Principles we applied
Customer obsession (the wrong-promise failure), ownership (stated limits up front), bias for action (shipped the ledger before the polish), frugality (pay-per-request, one table), insist on the highest standards (exhaustive checking, not sampling).
