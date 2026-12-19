# Video script (under 3:00)

Read the **Say** column in your own voice. About 299 spoken words; the video ends near 2:46.
Every label and number was checked against the app's code. Check them once more on the live page while rehearsing.

## Script

| Time | Show (exact clicks) | Say |
|---|---|---|
| 0:00 | Two windows, `?v=Asha` left and `?v=Ravi` right, with the `on.aws` address visible. Point at "Night shelter, Bus stand needs 10 blankets" in each | A winter night in Kurnool. A night shelter needs ten blankets. Asha and Ravi both want to help. The story and data are made up. |
| 0:13 | Night shelter row: **I'll take 10** in Asha's window, then in Ravi's. Hold on "It is yours. Tap Delivered after you hand it over." and "Not taken: shelter no longer needs that many" | Asha taps first. Then Ravi, on an old screen. Asha gets the load. Ravi is told no, and why. |
| 0:23 | Asha's header: "Running on DynamoDB", "Every item is accounted for", "140 in stock + 10 on the way + 0 delivered = 150 of 150" | So he does not drive for nothing. This is Relief Ledger. It counts blankets and jackets. In stock, on the way and delivered must add up. |
| 0:36 | Asha: **What shelters need**, Night shelter selected, type **0**, **Update request**. Hold on "10 already on the way" | Now the plan changes. The shelter needs no more blankets. But Asha is already on the way. |
| 0:45 | **Redirect to Old-age home, Nandyal Road**. Hold on "Sent to the new shelter. Every item is still accounted for." | The app warns me. One tap sends her to the old-age home. |
| 0:52 | Ravi: in "Old-age home, Nandyal Road needs 20 blankets", **I'll take 10**. Header: 130 + 20 + 0 | Ravi is not left out. He takes ten for the same home. |
| 0:59 | Asha: in "You are carrying 10 from GPREC to Old-age home, Nandyal Road", **Delivered**. Header: 130 + 10 + 10 = 150 of 150 | Asha delivers. The numbers still add up. |
| 1:05 | Asha: **Delivery plan**, **Plan deliveries**. Frame the four rows, including both rows to "Children's home, Kallur" (20 and 15 jackets) | One button plans the rest. Jackets are short, so the children's home gets all it needs. |
| 1:15 | Lambda console, function overview, Sydney region, Function URL visible | This runs on AWS. One Lambda function serves the page and the API. |
| 1:23 | DynamoDB, Explore items, Scan with `volunteer` = `Asha` and `state` = `delivered`. Open the item: `needId N2`, `qty 10` | Here is Asha's delivery in DynamoDB. New shelter, N two. State, delivered. |
| 1:32 | CloudWatch, app log group, Search all log streams, `"refused"` (with quotes). Open the event from this take | Here is the refused tap in CloudWatch. Every saved claim is one DynamoDB transaction. The database itself checks the stock. |
| 1:43 | App line "Last scheduled audit ... 0 broken", then CloudWatch alarms (four) | A job checks the books every five minutes. Four alarms watch for failures. |
| 1:51 | `docs/aws-mechanisms.txt`: the six PASS lines. Caption: "Live AWS, 19 December. One laptop, at most 200 requests in flight." | On the live app, five hundred claims went for fifty blankets. At most two hundred at once, from my laptop. Exactly fifty got yes. Five more tests like this passed. |
| 2:07 | `test/unique-ids.test.js`, top comment | Testing broke my app too. On AWS, two copies of my function could make the same claim ID. |
| 2:16 | Same file, highlight "so they are random" | One person could hear yes and get nothing. Random IDs fixed it. |
| 2:24 | `test/reset-race.test.js`, the comment and test name | Reset during claims also broke the count. Now Reset switches to a fresh copy in one write. |
| 2:33 | App: tap "How we tested the counting" open, show "Next, in order", then the footer "Demo data is synthetic..." End at 2:46 | No real shelter has used this, and there is no sign-in yet. Next is one real drive. The goal: on a cold night, nobody drives for nothing. |

## Before recording
**Must be true**
- [ ] The two windows show different volunteers: a load taken in Asha's window does not appear under "You are carrying" in Ravi's.
- [ ] The header says "Running on DynamoDB".
- [ ] All four CloudWatch alarms are OK (the throttle alarm fires for a while after a load test), and the audit line says 0 broken.

**Set up**
- [ ] Two windows in the same browser profile, one ending `?v=Asha`, one `?v=Ravi`, each wider than 600 px.
- [ ] In Asha's window: **Reset demo data**, then Night shelter **10**, **Update request** ("Updated to 10."). Reload both windows.
- [ ] Rehearse the double tap. Ravi's tap must land within 2 seconds, before his page refreshes. If his row has vanished, set up again.
- [ ] Rehearse the DynamoDB filter. If nothing shows, use "Retrieve next page".

**Recording**
- [ ] Record the app first, then the AWS console. Do not press Reset in between: it removes that take's items.
- [ ] Hide the account ID (also inside the function ARN), email, bookmarks and notifications.
- [ ] Record the voice after the screen, add subtitles, cut loading waits, keep it under 3:00. Upload to YouTube and open the link signed out.
- [ ] Claim no driving saving: on this demo data the plan is no shorter, so the grey line shows only runs and item-km.

## Do not say
- "Fully secure", "never fails", "zero bugs", "first", or that anyone real has used it.
- Any speed figure without its scope.

## 3 alternative openings
Each replaces the 0:00 line.
1. "Two volunteers. One load of blankets. Both tap. What happens? The story and data are made up."
2. "Imagine you cross town on a cold night, and nobody needs your blankets. This story and data are made up."
3. "A night shelter needs ten blankets. Two people are ready to go. Only one should. The story and data are made up."

