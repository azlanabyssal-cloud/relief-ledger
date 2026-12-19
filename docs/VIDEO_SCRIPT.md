# Video script (under 3:00)

A shelter changes its mind, two volunteers want the same blankets. Read the **Say** column in your own voice, slowly. Rehearse once on the live page and fix any label that differs.
Organisers' rules, read on 19 December (wemakedevs.org/aws/winter/rules): under three minutes, on YouTube (public or unlisted), AWS shown in the video, link must open signed out.

| Time | Show (exact clicks) | Say |
|---|---|---|
| 0:00-0:13 | No title card. Two windows already loaded; Asha is already carrying 10 to the Night shelter. In Ravi's window, under "What shelters need": pick Night shelter, Bus stand, type 0, press "Update request". Hold on "10 already on the way to Night shelter, Bus stand, which now needs fewer." | A volunteer is carrying ten blankets to a night shelter. Then the shelter says: we have enough. She is already on the way. |
| 0:13-0:27 | Press "Redirect to Old-age home, Nandyal Road". Cut to Asha's window: the red box "Changed: take these 10 to Old-age home, Nandyal Road, not to Night shelter, Bus stand." | One tap sends her load to an old-age home that still needs it. Her open page shows the change in red. It cannot send a phone alert yet. |
| 0:27-0:38 | Pull back to both windows. Header reads "140 in stock + 10 on the way + 0 delivered = 150 of 150". | This is Relief Ledger, for winter blanket drives. Every item is in stock, on the way, or delivered. The data is made up. |
| 0:38-0:48 | Asha taps "OK", then "Picked up", then "Delivered". | She taps Picked up, so the two-hour timer cannot take the load back. Then she delivers. |
| 0:48-0:58 | In Ravi's window, Old-age home: "Asha says 10 arrived", press "Shelter: received". Zoom on "Every item is accounted for". | As the shelter, I tap received. All hundred and fifty items are still counted. |
| 0:58-1:17 | Set Night shelter to 10, "Update request", reload both windows. Asha taps "I'll take 10" in the Night shelter row; Ravi taps the same within 2 seconds. Ravi sees "Not taken: shelter no longer needs that many". Then freeze on the dark bar: "DynamoDB · refused … nothing was written · … request …". | The second problem: two volunteers tap for the same ten. Only one gets them. Ravi is told before leaving home. AWS Lambda checked the count in DynamoDB. |
| 1:17-1:27 | Browser: [the saved live run](https://github.com/azlanabyssal-cloud/relief-ledger/blob/main/docs/aws-mechanisms.txt), zoomed in, the first block on screen. | Two taps are easy. So we sent five hundred claims for fifty blankets to the live app on AWS. |
| 1:27-1:43 | Same page: hold on "PASS 500 volunteers want the same 50 blankets / granted 50, refused 450, books balance", then "one request sent 100 times … 100 of 100 answered yes, 10 blankets taken (10 is right)". | Fifty yes. Four hundred and fifty no. The books balance. One request sent a hundred times takes its blankets only once. |
| 1:43-1:58 | First 5 seconds: AWS console, DynamoDB, "Explore items" on the app table. Then [the claim code](https://github.com/azlanabyssal-cloud/relief-ledger/blob/main/src/ledger-ddb.js#L76-L81) with "Wrap lines" on, pointing at "available >= :q", "remaining >= :q" and "attribute_not_exists(pk)". | Each granted claim is one DynamoDB transaction. It checks the stock and the shelter's need. Both counts and the claim change together, or nothing changes. |
| 1:58-2:08 | CloudWatch, app log group, "Search log group", the 8-character id from Ravi's bar typed in double quotes. Highlight "verdict":"refused". No navigation on camera. | Ravi's refusal is in CloudWatch, under the same request ID. |
| 2:08-2:17 | AWS console, Lambda "Functions" list showing both functions (not a function's own page), then the app's line "Last scheduled audit … 0 broken". | A second Lambda function rechecks every ledger every five minutes. |
| 2:17-2:33 | docs/aws-cloudload.txt, only the "== 20 250 100 race" block: "yes 50, no 4950", "p99 7723 ms", "books: ok". | From inside AWS, with the Lambda limit raised from fifty to five hundred: five thousand claims, exactly fifty granted. One in a hundred took over seven seconds. |
| 2:33-2:43 | Open "How we tested the counting" and hold on "Next, in order". | No real shelter has used this, and there is no sign-in yet. Next come sign-in, alerts and one real drive. |
| 2:43-2:48 | The two windows, still, header balanced. The on.aws address stays visible. | The goal: no wasted trips for volunteers. |

## Before recording
- [ ] All four CloudWatch alarms are OK (the throttle alarm stays on for a while after a load test) and the audit line says 0 broken.
- [ ] Two windows in one browser profile, `?v=Asha` and `?v=Ravi`, each wider than 600 px. In Asha's: **Reset demo data** (two taps), Night shelter **10**, **Update request**, then **I'll take 10** in the Night shelter row. Reload both.
- [ ] At 0:58 tap in Asha's window, then in Ravi's, as fast as you can (under 1 second; expect 2 or 3 tries). If Ravi's row has gone: in Asha's window tap Cancel, then Tap again to cancel, reload both windows, try again.
- [ ] Copy the request id from Ravi's dark bar during that take (it stays 9 seconds).
- [ ] No terminal is needed: the 500-claim run is shown from its saved file on GitHub.
- [ ] Record the app first, then the GitHub pages and the AWS console. Do not press Reset in between.
- [ ] Hide the account ID (also inside ARNs), email, bookmarks and notifications.
- [ ] Record the voice after the screen, add subtitles, cut waits, keep it under 3:00. Upload to YouTube and open the link signed out.

## Do not say
"Fully secure", "never fails", "zero bugs", "first", or that anyone real has used it, or that a redirect sends an alert (the driver sees it while the page is open). No speed figure without where it was measured.
