# Score: how mature is this project?

The score is a number from 0 to 100 that says how mature an open source project looks: it has grown over time, it is released with care, and it is explained well. Every point comes with a reason, and a missing fact is named as missing instead of being counted as bad.

It does **not** say whether the project is secure, whether you may use its license, or whether somebody is still looking after it. Those are separate questions with their own answers.

## The table

All limits and points live in one table in [`src/rules.ts`](src/rules.ts).

| Rule | Fact | Points | How points grow |
|---|---|---:|---|
| Age | `created_at` | 20 | None at 0 years, all at 5 years, evenly in between |
| Stars | `stars` | 10 | Even across powers of ten, all at 10,000 |
| Releases | `releases_total` | 15 | Even from 0 to 20 releases, then all |
| Stable release | `latest_version` | 10 | All for a stable 1.0.0 or later (two or three version parts, optional `v`), none before |
| README | `has_readme` | 5 | All for true, none for false |
| Docs | `has_docs` | 8 | All for true, none for false |
| Contributing | `has_contributing` | 4 | All for true, none for false |
| Governance | `has_governance` | 4 | All for true, none for false |
| Changelog | `has_changelog` | 4 | All for true, none for false |
| **Total** | | **80** | |

The score is points earned divided by points that can be looked at, multiplied by 100.

The number of dependent packages is not included because deps.dev counts dependents per version, and new versions can have no count for days. These counts do not reliably show project usage; see [the decision](../../docs/decisions/008-no-number-of-dependents.md).

If less than half of all points can be reached because facts are missing, the answer has no number (`null`) and lists what is missing.

## Use

```ts
import { scoreAnswer } from "@wellused/score";

const answer = scoreAnswer(project, facts, as_of);
```

The function is pure: the same facts and the same `as_of` date always give the same answer, and `as_of` is the only date it knows.

## Facts from shared reads

`scoreFacts(read, as_of, options?)` is a pure adapter; it does not fetch or
read a clock. Supply the GitHub and deps.dev results for the **same project**
with the actual `read_at` and a checkable `url` for each read. The GitHub and
deps.dev readers currently return plain data without timestamps or URLs, so the
caller must retain this provenance when it runs them. Wrap each result as
`{ ok: true, value, url, read_at }`, or a failed read as
`{ ok: false, reason, url, read_at }`. `as_of` is not substituted for a read
time. A failed read produces null facts from that source; the contract's `Fact`
shape does not carry the failure reason, so retain the source result if the
reason is needed.

```ts
import { scoreFacts, scoreAnswer } from "@wellused/score";

const facts = scoreFacts({ github: githubRead, depsDev: depsDevRead }, as_of);
const answer = scoreAnswer(project, facts, as_of);
```

GitHub supplies the repository facts, including docs presence (a docs folder
or homepage). The newest dated non-prerelease
GitHub release supplies the version. When GitHub confirms there are no
releases, the adapter can use the greatest known stable numeric package
version instead. It does not guess if dates, prerelease flags, package versions,
or the full package list are unknown. Since deps.dev retains at most
`packagesLimit` packages, a list at that limit may be truncated and cannot
establish the newest package version. Pass `options.packagesLimit` to match
the reader's configured limit (default 5). Versions from different ecosystems
are compared numerically, not by publication date, which deps.dev's result does
not contain.

The `url` should identify the data behind each read; for derived data involving
multiple endpoints it can be the source's project-level address. Generated
deps.dev data © Google LLC, CC BY 4.0; see <https://docs.deps.dev/api/> and
<https://creativecommons.org/licenses/by/4.0/>.
