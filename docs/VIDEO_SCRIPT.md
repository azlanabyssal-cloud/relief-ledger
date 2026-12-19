# Video script (about 2:15, must stay under 3:00)

A shelter changes its mind, then two volunteers want the same blankets. Eight short clips. Speak while you record.
Organisers' rules, read on 19 December (wemakedevs.org/aws/winter/rules): under three minutes, on YouTube (public or unlisted), AWS shown in the video, link must open signed out.

| Clip | Show (exact clicks) | Say |
|---|---|---|
| 1 (12 s) | Two windows side by side. Asha is already carrying 10 to the Night shelter. In Ravi's window, under "What shelters need": Night shelter, Bus stand, type 0, "Update request". | Winter blanket drive. A volunteer is on the way with ten blankets. Then the shelter says: we have enough. |
| 2 (16 s) | Press "Redirect to Old-age home, Nandyal Road". Point at "Tell Asha on WhatsApp" (do not tap). Then point at Asha's red "Changed" box. | One tap sends her to an old-age home that still needs them. Her open page shows it in red, and I can send her a WhatsApp message. |
| 3 (10 s) | Both windows, the header: "of 150". | This is Relief Ledger. Every item is in stock, on the way, or delivered. The data is made up. |
| 4 (12 s) | Asha: "OK", then "Delivered". Ravi: "Shelter: received". | She delivers. The shelter confirms. All one hundred and fifty are still counted. |
| 5 (20 s) | Before recording this clip: Night shelter 10, "Update request", reload both windows. Then Asha taps "I'll take 10" in the Night shelter row and Ravi taps the same at once. Stay on Ravi's "Not taken" message. | Two volunteers tap for the same ten. Only one gets them. Ravi knows before he leaves home. |
| 6 (18 s) | [The saved live run](https://github.com/azlanabyssal-cloud/relief-ledger/blob/main/docs/aws-mechanisms.txt), zoomed, first block: "granted 50, refused 450, books balance". | And in a crowd? We sent five hundred claims for fifty blankets to the live app. Fifty got yes. The books balance. |
| 7 (30 s) | [The architecture picture](https://github.com/azlanabyssal-cloud/relief-ledger/blob/main/docs/architecture.svg), full screen (20 s). Then AWS console: Lambda "Functions" list, then CloudWatch "All alarms" (10 s). | It runs on AWS. Lambda receives each tap. DynamoDB checks and saves it together, or saves nothing. A second Lambda rechecks every five minutes, and CloudWatch raises an alarm if something breaks. |
| 8 (13 s) | Two windows, header balanced, the on.aws address visible. | No real shelter has used it yet, and there is no sign-in. Next: sign-in, alerts and one real drive. No wasted trips. |

## Before recording
- [ ] Two windows in one browser, `?v=Asha` and `?v=Ravi`, side by side, each wider than 600 px. In Asha's: **Reset demo data** (two taps), Night shelter **10**, **Update request**, **I'll take 10** in the Night shelter row. Reload both.
- [ ] Open the three other pages in tabs first: the saved run, the architecture picture, the AWS console.
- [ ] CloudWatch alarms show OK and the app's audit line says 0 broken.
- [ ] Hide the account menu, account ID, email, bookmarks and notifications: record only the part of the screen below them.
- [ ] Clip 5: if Ravi's row has gone before he taps, tap Cancel twice in Asha's window, reload both, and try again.

## How to record on a Mac
1. Press **Cmd+Shift+5**, choose **Record Selected Portion**, and under **Options** pick your microphone.
2. One clip at a time. Stop with the button in the menu bar. A bad take: just record it again.
3. Join them in QuickTime Player: open clip 1, then **Edit > Add Clip to End** for each next clip. **Cmd+T** trims.
4. **File > Export As > 1080p**, upload to YouTube (public or unlisted), and open the link while signed out.

## Do not say
"Fully secure", "never fails", "zero bugs", "first", that anyone real has used it, or that the app sends an alert by itself.
