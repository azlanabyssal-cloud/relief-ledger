# What past winners did, and what we must match (read 18 Dec 2026 from First Commit winners' public READMEs)

The two winners whose READMEs I read in full (Suraksha, Beacon Night Shift) share these habits. Ours is built to match each.

| Winner habit | Our answer | State |
|---|---|---|
| Live URL a judge can open | Deployed page + a local mode | needs AWS account |
| "Judge this in 90 seconds" block at the top of the README | Same, with 3 numbered steps | to write |
| Architecture diagram image in the repo | SVG in `docs/architecture.svg` | see docs/ |
| Model reads language, code decides (Cedar consent, Step Functions, CloudWatch verification) | Model only parses; ledger, planner and Cedar decide | ledger and planner built |
| 8-15 AWS services, each with a job | 8-9 in ARCHITECTURE.md | planned |
| Evaluation table with numbers and misses | `npm run eval` table | built |
| Honest limits section | Already in README style | keep |
| Video that SHOWS AWS (rule: if the video does not show it, it does not count) | 15 s console shots | Azlan records |

Common mistakes to avoid: claims only in the writeup (do not count); a repo whose history predates 17 Dec (disqualifies); an old project reused; fake or unverifiable data; submitting at 11:50 PM; video link not opening signed-out; no list of AI tools.

Honest planner finding (so we never oversell): on 1,000 synthetic drives per row, the planner met exactly the same weighted need as greedy-by-priority (24.9% unmet when scarce), and drove 6.5% to 11.4% fewer unit-km. The gain is distance, not coverage.
