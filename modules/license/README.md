# License: can we use it, and did the terms change?

The license number is a number from 0 to 100 that says how clear and easy it is to use an open source project under its license: there is a license file, the license is named and approved, its copyleft terms are light, and the terms have not tightened recently. Every point comes with a reason, and a missing fact is named as missing instead of being counted as bad.

It is **information and no legal advice**. It does not say whether the project is secure, whether it is mature, or whether somebody is still looking after it. Those are separate questions with their own answers.

## The table

All limits and points live in one table in [`src/rules.ts`](src/rules.ts).

| Rule | Fact | Points | How points grow |
|---|---|---:|---|
| License file | `has_license_file` | 20 | All for true, none for false |
| Known license | `spdx_id` | 15 | All for a known SPDX id, none for `NOASSERTION` |
| OSI approved | `osi_approved` | 25 | All for true, none for false |
| Copyleft | `copyleft` | 20 | 20 for none, 14 for weak, 7 for strong, 3 for network |
| License changes | `license_changes_5y` | 10 | 10 for 0, 5 for 1, 0 for 2 or more, evenly in between |
| Restrictive change | `last_change_restrictive` | 10 | All for false; also all for `null` when the license did not change in the last five years |
| **Total** | | **100** | |

If less than half of all points can be reached because facts are missing, the answer has no number (`null`) and lists what is missing.

## Use

```ts
import { licenseAnswer } from "@wellused/license";

const answer = licenseAnswer(project, facts, as_of);
```

The function is pure: the same facts and the same `as_of` date always give the same answer, and `as_of` is the only date it knows.

## Facts from sources

`licenseFacts(read, as_of, options)` converts the already-read GitHub data into facts; it does not make requests. Pass `project` and `github: { value, read_at }`, or a failed `github: { ok: false, reason, read_at }`. The caller records the GitHub read time. Facts contain source, API address and read time; missing data remains null. The SPDX table is deliberately small and does not interpret license expressions. Source-available terms that cannot be compared with copyleft categories remain unknown.

History counts changes between known SPDX identifiers, not edits to the license file. An empty history gives zero; otherwise a known baseline at or before the window is required. Missing identifiers, ambiguous ordering, future dates, and a history reaching the reader's limit make the count unknown. The reader's bounded history normally does not include a baseline, so history facts can remain unknown even when current license facts are available. A restrictive change means loss of OSI approval or stronger copyleft; incomparable terms remain unknown.

The license read is the one of the project's default branch today; an older release can have another one. Options `githubApiBaseUrl`, `licenseYears`, and `licenseChangesLimit` default to `https://api.github.com`, 5 years (365 days each), and 10 entries. Set the period and limit to match the settings used by the GitHub reader. The fact id `license_changes_5y` is fixed by the formula even when the period is overridden.
