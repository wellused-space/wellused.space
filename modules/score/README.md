# Score: how mature is this project?

The score is a number from 0 to 100 that says how mature an open source project looks: it has grown over time, other people use it, it is released with care, and it is explained well. Every point comes with a reason, and a missing fact is named as missing instead of being counted as bad.

It does **not** say whether the project is secure, whether you may use its license, or whether somebody is still looking after it. Those are separate questions with their own answers.

## The table

All limits and points live in one table in [`src/rules.ts`](src/rules.ts).

| Rule | Fact | Points | How points grow |
|---|---|---:|---|
| Age | `created_at` | 20 | None at 0 years, all at 5 years, evenly in between |
| Dependents | `dependents` | 20 | Even across powers of ten, all at 10,000 |
| Stars | `stars` | 10 | Even across powers of ten, all at 10,000 |
| Releases | `releases_total` | 15 | Even from 0 to 20 releases, then all |
| Stable release | `latest_version` | 10 | All for a stable 1.0.0 or later (two or three version parts, optional `v`), none before |
| README | `has_readme` | 5 | All for true, none for false |
| Docs | `has_docs` | 8 | All for true, none for false |
| Contributing | `has_contributing` | 4 | All for true, none for false |
| Governance | `has_governance` | 4 | All for true, none for false |
| Changelog | `has_changelog` | 4 | All for true, none for false |
| **Total** | | **100** | |

If less than half of all points can be reached because facts are missing, the answer has no number (`null`) and lists what is missing.

## Use

```ts
import { scoreAnswer } from "@wellused/score";

const answer = scoreAnswer(project, facts, as_of);
```

The function is pure: the same facts and the same `as_of` date always give the same answer, and `as_of` is the only date it knows.
