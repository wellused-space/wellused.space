# Security

The security number says how well an open source project protects itself today: what is open now, whether any of it is known to be exploited, and how well the project scores on OpenSSF Scorecard and its own security policy.

It is not a guarantee that the project is safe. It does not audit the code, predict future vulnerabilities, or judge maturity, license or upkeep. Those are separate questions.

## The formula (version 1)

All limits and points are in [`src/rules.ts`](src/rules.ts).

| Fact | Points | Rule |
|---|---:|---|
| `scorecard` | 35 | Evenly from 0 at 0 to 35 at 10 (OpenSSF Scorecard). |
| `open_critical` | 20 | 20 for none, 0 for one or more. |
| `open_high` | 15 | 15 for none, 5 for one, 0 for two or more. |
| `open_other` | 5 | 5 for none, evenly to 0 at 5. |
| `median_fix_days` | 15 | 15 at 7 days or fewer, evenly to 0 at 90 days. |
| `has_security_policy` | 10 | 10 if true, 0 if false. |

The points add up to 100. Between two steps points grow evenly.

If `exploited` is greater than 0, the number is capped at 20, and the first reason says so.

A fact with a null or absent value is listed as missing, and its points are not counted. When less than half of all points are reachable, the answer has no number (`null`).
