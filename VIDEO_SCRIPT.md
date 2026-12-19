# Video script (under 3:00)

Two volunteers, one shelter, one winter night. Read the **Say** column in your own voice, slowly. Rehearse once on the live page and fix any label that differs.
Organisers' rules, read on 19 December (wemakedevs.org/aws/winter/rules): under three minutes, on YouTube (public or unlisted), AWS shown in the video, link must open signed out.

| Time | Show (exact clicks) | Say |
|---|---|---|
| 0:00-0:08 | No title card. Both windows are already loaded. Asha taps "I'll take 10" in the Night shelter, Bus stand row (the last row, though every row has this label); Ravi taps the same within 2 seconds. Ravi's window shows "Not taken: shelter no longer needs that many". | A winter drive. One shelter needs ten blankets. Two volunteers tap to take them. Only one should go. |
| 0:08-0:17 | Zoom on the dark bar at the bottom of Ravi's window (use a freeze frame: the bar hides 9 seconds after the tap): "DynamoDB · refused (shelter no longer needs that many): nothing was written · … ms · request …". | Ravi is told no before he leaves home. AWS Lambda checked the count in DynamoDB. |
| 0:17-0:29 | Pull back to both windows. Header reads "140 in stock + 10 on the way + 0 delivered = 150 of 150". Asha's card reads "You are carrying 10 from GPREC to Night shelter, Bus stand". | This is Relief Ledger. A group chat cannot reserve blankets. This holds them for two hours. The shelters and numbers are made up. |
| 0:29-0:43 | In Ravi's window, under "What shelters need": pick Night shelter, Bus stand, type 0, press "Update request". Hold on "10 already on the way to Night shelter, Bus stand, which now needs fewer." and "Asha is carrying 10 units". | Now the hard part. I'll play the shelter. We found blankets somewhere else, so we need none. But Asha is already carrying ten. |
| 0:43-0:55 | Press "Redirect to Old-age home, Nandyal Road". Cut to Asha's window: the red box "Changed: take these 10 to Old-age home, Nandyal Road, not to Night shelter, Bus stand." | One tap sends her load to the old-age home. Her open page shows the change in red. It cannot send a phone alert yet. |
| 0:55-1:05 | Asha taps "OK", then "Picked up" (hold on "Picked up: it stays yours until you deliver or cancel."), then "Delivered". | She taps Picked up, so the two-hour timer cannot take the load back. Then she delivers. |
| 1:05-1:17 | In Ravi's window, Old-age home: "Asha says 10 arrived", press "Shelter: received". Zoom on the header: "Every item is accounted for" and "140 in stock + 0 on the way + 10 delivered = 150 of 150". | As the shelter, I tap received. One hundred and forty in stock, ten delivered. All hundred and fifty are counted. |
| 1:17-1:27 | Terminal with the on.aws URL visible: run "node scripts/prove.js <live-url>" and let the first step start. | Two taps are easy. Now five hundred claims for fifty blankets, sent to the live app on AWS. |
| 1:27-1:43 | Real output, waits trimmed: "PASS 500 volunteers want the same 50 blankets / granted 50, refused 450, books balance", then "one request sent 100 times … 100 of 100 answered yes, 10 blankets taken (10 is right)". | Fifty yes. Four hundred and fifty no. The books balance. One request sent a hundred times takes its blankets only once. |
| 1:43-1:58 | src/ledger-ddb.js, claim(): large text, only the three TransactWriteItems operations, highlighting "available >= :q", "remaining >= :q" and "attribute_not_exists(pk)". | Each granted claim is one DynamoDB transaction. It checks the stock and the shelter's need. Both counts and the claim change together, or nothing changes. |
| 1:58-2:08 | One prepared CloudWatch view of the app log group, filtered with { $.requestId = "XXXXXXXX*" } using Ravi's id. Highlight requestId and "verdict":"refused". No navigation on camera. | Ravi's refusal is in CloudWatch, under the same request ID. |
| 2:08-2:17 | Back in the app, zoom on "Last scheduled audit … ago: … ledgers checked, 0 broken". | A second Lambda function rechecks every ledger every five minutes. |
| 2:17-2:33 | docs/aws-cloudload.txt, only the "== 20 250 100 race" block: "yes 50, no 4950", "p99 7723 ms", "books: ok". | From inside AWS, with the Lambda limit raised from fifty to five hundred: five thousand claims, exactly fifty granted. One in a hundred took over seven seconds. |
| 2:33-2:43 | Open "How we tested the counting" and hold on "Next, in order". | No real shelter has used this, and there is no sign-in yet. Next come sign-in, alerts and one real drive. |
| 2:43-2:48 | The two windows, still, header balanced. The on.aws address stays visible. | The goal: no wasted trips for volunteers. |

## Before recording
- [ ] All four CloudWatch alarms are OK (the throttle alarm stays on for a while after a load test) and the audit line says 0 broken.
- [ ] Two windows in one browser profile, `?v=Asha` and `?v=Ravi`, each wider than 600 px. In Asha's: **Reset demo data** (two taps), Night shelter **10**, **Update request**. Reload both.
- [ ] Ravi's tap must land within 2 seconds of Asha's, before his page refreshes. If his row has gone, set up again.
- [ ] Copy the request id from Ravi's dark bar during that take (it stays 9 seconds).
- [ ] Run `node scripts/prove.js <live-url>` once beforehand so you know how long the first step takes.
- [ ] Record the app first, then the terminal and CloudWatch. Do not press Reset in between.
- [ ] Hide the account ID (also inside ARNs), email, bookmarks and notifications.
- [ ] Record the voice after the screen, add subtitles, cut waits, keep it under 3:00. Upload to YouTube and open the link signed out.

## Do not say
"Fully secure", "never fails", "zero bugs", "first", or that anyone real has used it, or that a redirect sends an alert (the driver sees it while the page is open). No speed figure without where it was measured.
