# Submission writeup (paste into the form)

**Relief Ledger: every blanket, counted once.** Built for the Blanket Run brief.

**Who it is for.** A volunteer coordinator running a winter blanket and jacket drive: several collection points, several shelters, and volunteers carrying loads between them.

**The problem.** A shelter says "we have enough" while a load is already on the way. Or two volunteers set out for the same blankets.

**What it does.** Shows the stock at each collection point, what each shelter asks for, and who is carrying what. When a shelter cuts its request, the page shows which loads are now extra and redirects a whole load to a shelter that still needs it. When there is only enough for one of two volunteers, one gets it and the other is told why. A delivery aimed at a shelter the load no longer goes to is refused.

**How AWS is used.** One Lambda function serves the page and the API. DynamoDB holds the counts; each granted claim, delivery, cancel and redirect is one transaction with conditions, so the database decides. A second Lambda function audits the counts every 5 minutes, with CloudWatch logs, metrics and alarms. Deployed with AWS SAM.

**What is not done.** No real shelter has used it; stock, shelters and priorities are made up. No sign-in on the public demo. English only. No automatic messages.

**AI tools.** Built with Claude Code (Anthropic): it wrote much of the code, tests and documents under my direction, and separate AI reviewers attacked them.

**Live demo.** https://6k4aiiipulh3jcowa563lsy6nu0qgqfm.lambda-url.ap-southeast-2.on.aws/

**Repository.** https://github.com/azlanabyssal-cloud/relief-ledger
