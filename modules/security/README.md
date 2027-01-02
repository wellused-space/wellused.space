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

## Facts from source reads

`securityFacts(read, as_of, options?)` converts already-read source data to
contract facts without network or clock access. Pass the project, the
`readScorecard` result, and the results of `readGitHub`, `readDepsDev`, and
`readVulnerabilities`. Wrap the latter three as `{ value, read_at }`; for
vulnerabilities also supply `packages`, the exact list passed to the OSV reader.
The caller supplies timestamps because those readers do not return a timestamp
for the whole operation. A missing read uses `as_of` as its timestamp.

Packages without a recognized stable version are omitted by deps.dev without making the mapping incomplete, and Go names differing only in capitalization are treated as one package.

OSV counts are null if there are no mapped packages, a package has no known
version, any package was not queried, or a query failed or was unsupported.
When deps.dev returns only some of a project's packages, the counts still
describe the packages we looked at, and the reason sentences say how many.
The facts `packages_looked_at` and `packages_complete` record that count and
whether it is all; they earn no points and are never listed as missing.
Exploited is null if CISA or
any vulnerability's CVE match is unknown. The median uses known nonnegative
report-to-fix intervals ending by `as_of`, and needs three by default. Current
OSV reader results have no fix dates, so it will normally be null. Sources and
read timestamps accompany each fact; failures are included in the source label
where the readers expose a reason. `options` can override `minKnownFixes`,
`githubApiBaseUrl`, `scorecardBaseUrl`, `depsDevBaseUrl`, `osvUrl`, and `cisaUrl`.

Generated deps.dev data © Google LLC, CC BY 4.0; see
https://docs.deps.dev/api/ and https://creativecommons.org/licenses/by/4.0/.
