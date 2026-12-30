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
