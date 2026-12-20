# Submission writeup (paste into the form)

**Relief Ledger: every blanket, counted once.** Built for the Blanket Run brief.

**Who it is for.** A volunteer coordinator running a winter blanket and jacket drive: several collection points, several shelters, and volunteers carrying loads between them.

**The problem.** A shelter says "we have enough" while a load is already on the way. Or two volunteers set out for the same blankets. Either way a trip is wasted while another shelter still waits. (This is the scenario we design for; no coordinator has been interviewed.)

**Measured.** On the live AWS deployment, 500 simulated volunteers each asked for one blanket for a shelter that needed 50: exactly 50 got one (`docs/aws-mechanisms.txt`). In a separate local test with 200 volunteers, a check-then-save tracker promised 200 of 50 (`docs/EVIDENCE.md`). A separate check on the live deployment replayed 40 small concurrent histories (1,960 requests, 8 clients): all 40 fit a one-at-a-time order (`docs/aws-linearizability.txt`, 19 December).

**Try it.** Open https://6k4aiiipulh3jcowa563lsy6nu0qgqfm.lambda-url.ap-southeast-2.on.aws/?v=Asha and, in a second window of the same browser (not a private window), the same address ending `?v=Ravi`. Tap **Reset demo data** twice. Under **What shelters need**, choose **Night shelter, Bus stand**, type **10** and tap **Update request**, so there is only enough for one of you. Then tap **I'll take 10** on the **Night shelter** load in both, within two seconds of each other: only one is granted. (If you are slower, the load simply disappears from the second window.) Then, in the window that got it, tap **Demo: now the shelter needs none**, then **Redirect**.

**What it does.** Shows the stock at each collection point, what each shelter asks for, and who is carrying what. When a shelter cuts its request, the page shows which loads are now extra and redirects a whole load to a shelter that still needs it. When there is only enough for one of two volunteers, one gets it and the other is told why. A delivery aimed at a shelter the load no longer goes to is refused.

**How AWS is used.** One Lambda function serves the page and the API. DynamoDB holds the counts; each granted claim, delivery, cancel and redirect is one transaction with conditions, so the database decides. A second Lambda function audits the counts every 5 minutes, with CloudWatch logs, metrics and alarms. The table's stream feeds a third function that publishes a redirect event to EventBridge and SQS, and a fourth sends a Web Push notification to the volunteer who asked for it, even with the page closed (measured in desktop Chrome, also checked by hand on an Android phone). A second stack adds a sign-in screen, with API Gateway and Cognito in front of every API call. Deployed with AWS SAM.

**What is not done.** No real shelter has used it; stock, shelters and priorities are made up. The public demo is open; the signed-in stack's accounts are made by the coordinator, and no real person has signed in to a drive yet. English only. Alerts reach a volunteer who tapped the alert button (Web Push); they are measured in desktop Chrome and checked by hand on one Android phone, and do not work on iPhone. The AWS account's policy blocked the Mumbai region, so it runs in Sydney.

**Cost and next step.** Estimated, not measured: about US$1 of AWS usage for one 20-phone, 4-hour drive, plus about US$0.50 a month for alarms. Next: one real drive, counting double trips.

**AI tools.** Built with Claude Code (Anthropic): it wrote much of the code, tests and documents under my direction, and separate AI reviewers attacked them.

**Demo video (1:45).** https://youtu.be/dJWPA2pL_y8

**Live demo.** https://6k4aiiipulh3jcowa563lsy6nu0qgqfm.lambda-url.ap-southeast-2.on.aws/

**Repository.** https://github.com/azlanabyssal-cloud/relief-ledger
