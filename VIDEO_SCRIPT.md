# Video script (under 3:00)

One winter night, two volunteers, one shelter. Read the **Say** column in your own voice, slowly; leave the silences.
About 300 spoken words, ending near 2:45. Rehearse once on the live page and fix any label that differs.

## Script

| Time | Show (exact clicks) | Say |
|---|---|---|
| 0:00 | Black screen, one line of text: "Night shelter, Bus stand. 10 blankets needed." | It is a cold night. A shelter needs ten blankets. |
| 0:07 | Two windows side by side, `?v=Asha` left, `?v=Ravi` right, `on.aws` address visible | Two people see the same message and both want to help. In a group chat, both of them go. One makes the trip for nothing. |
| 0:18 | Asha taps **I'll take 10** on the Night shelter. Then Ravi taps the same. Hold on Ravi's "Not taken: shelter no longer needs that many" | Asha taps. Then Ravi. Only one of them can have it, and Ravi is told before he leaves home. |
| 0:30 | Zoom into the dark bar at the bottom of Ravi's window: "DynamoDB · refused … nothing was written · … ms · request …" | That answer did not come from the page. DynamoDB refused it, and wrote nothing. The names and places here are made up. |
| 0:42 | Ravi's window now plays the shelter: **What shelters need**, Night shelter, type **0**, **Update request**. Hold on "10 already on the way" | Then the plan changes, as plans do. The shelter has found blankets elsewhere. Asha is already on the road. |
| 0:54 | Ravi taps **Redirect to Old-age home, Nandyal Road**. Cut to Asha's window: the red box "Changed: take these 10 to …" | One tap. And Asha does not find out at the door. She sees it now. |
| 1:05 | Asha: **Picked up**, then **Delivered** | She picks them up, so no timer can take them back, and she delivers. |
| 1:13 | In the shelter list, Old-age home: "Asha says 10 arrived" → **Shelter: received**. Then the header: 140 + 0 + 10 = 150 of 150 | The shelter confirms. A hundred and fifty items at the start. A hundred and fifty accounted for. |
| 1:25 | Lambda console: function overview, Sydney, Function URL | It runs on AWS: one Lambda function and one DynamoDB table. |
| 1:32 | DynamoDB, Explore items: open Asha's claim: `needId N2`, `state delivered`, `confirmed true` | Every load is one item. Taking stock, moving it and cancelling it are conditional transactions, so the database decides who wins. |
| 1:45 | CloudWatch, app log group, filter `{ $.requestId = "XXXXXXXX*" }` with the id from the dark bar in Ravi's take | The request number on Ravi's screen is the same one in CloudWatch. |
| 1:55 | `docs/aws-linearizability.txt` | Then I tried to catch it lying. Eight people hitting the live app at once, nearly two thousand requests. Every answer fits one true order of events. When I planted a false reading, the check caught it, every time. |
| 2:12 | `docs/aws-cloudload.txt` | From inside AWS, two thousand requests at once for fifty blankets: exactly fifty. The slowest waited several seconds. That is the price, and I measured it. |
| 2:25 | App: open **How we tested the counting**, show **Next, in order**, then the footer | No real shelter has used this yet, and there is no sign-in. Next is one real drive, with one real coordinator. |
| 2:36 | Back to the two windows, still | So that on a cold night, nobody goes for nothing. |

## Before recording
- [ ] All four CloudWatch alarms are OK (the throttle alarm stays on for a while after a load test) and the audit line says 0 broken.
- [ ] Two windows in the same browser profile, each wider than 600 px. In Asha's: **Reset demo data** (two taps), Night shelter **10**, **Update request**. Reload both.
- [ ] Ravi's tap must land within 2 seconds of Asha's, before his page refreshes. If his row has gone, set up again.
- [ ] Copy the request id from Ravi's dark bar during that take (the bar stays 9 seconds).
- [ ] Record the app first, then the console. Do not press Reset in between.
- [ ] Hide the account ID (also inside ARNs), email, bookmarks and notifications.
- [ ] Record the voice after the screen, add subtitles, cut waits, keep it under 3:00. Upload to YouTube and open the link signed out.

## Do not say
"Fully secure", "never fails", "zero bugs", "first", or that anyone real has used it. No speed figure without where it was measured.
