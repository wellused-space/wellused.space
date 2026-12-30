# Upkeep

The upkeep number says whether somebody is still looking after an open source project: how recently it changed and released, how many people are active, whether one person carries most of the work, and how quickly issues and pull requests get an answer.

It is not a guarantee that the project will keep going. It does not judge whether the code is good, safe or free to use, and it does not name any person. Those are separate questions.

## The formula (version 1)

All limits and points are in [`src/rules.ts`](src/rules.ts).

| Fact | Points | Rule |
|---|---:|---|
| `last_commit_at` | 20 | 20 at 30 days or fewer, evenly to 0 at 365 days. |
| `last_release_at` | 15 | 15 at 180 days or fewer, evenly to 0 at 730 days. |
| `active_maintainers_90d` | 25 | 0 for none, 10 for one, 18 for two, 25 at three or more. |
| `top_maintainer_share` | 15 | 15 at 0.5 or less, evenly to 0 at 1. |
| `median_issue_answer_days` | 12 | 12 at 3 days or fewer, evenly to 0 at 60 days. |
| `median_pr_answer_days` | 13 | 13 at 3 days or fewer, evenly to 0 at 60 days. |

The points add up to 100. Between two steps points grow evenly.

If `archived` is true, the number is 0 and the first reason says so.

A fact with a null or absent value is listed as missing, and its points are not counted. When less than half of all points are reachable, the answer has no number (`null`).
