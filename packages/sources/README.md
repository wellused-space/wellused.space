# Sources

`@wellused/sources` reads JSON answers from the open sources named in
[decision 006](../../docs/decisions/006-sources-are-read-once-for-all.md), in
the same careful way for every module.

```ts
import { readJson } from "@wellused/sources/reader";

const result = await readJson("https://api.github.com/repos/owner/name", {
  fetch,
  wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  clock: () => Date.now(),
  timeoutMs: 10_000,
  maxTries: 3,
  maxBytes: 1_000_000,
  token: "the GitHub token",
});
```

`readJson` gives `{ ok: true, value, read_at }` or
`{ ok: false, reason, read_at }`. It never throws for a source that fails.

- Only `https` addresses on the hosts from decision 006 are read:
  `api.github.com`, `api.scorecard.dev`, `api.deps.dev`, `api.osv.dev` and
  `www.cisa.gov`.
- A token is sent in the `Authorization` header and never in an address, a
  reason or an error.
- `429`, `502`, `503`, `504` and a lost connection are tried again up to
  `maxTries`. `Retry-After` is respected while it fits in the time limit.
- A `404` is `not found` and is not tried again.
- The answer must fit in `maxBytes` and must be JSON.
- The network, the clock, the wait function and all limits come from the
  caller, so tests need no network.

The `nullable` helpers turn an unknown value into a number, text, yes or no,
or date, and give `null` when the value is something else.

## deps.dev project packages

`readDepsDev` makes one project package-versions request (without retries or
dependent-count requests). It returns the newest recognized stable version for
each package, with the exact repository name first and remaining packages
sorted by name. At most `packagesLimit` packages are returned (default 5).
`complete` is true only if the response contains fewer than
`projectVersionsLimit` versions (default 1500), at least one package is returned,
and all eligible packages fit in the returned list. Bundled copies written as `a>1.2.3>b` are not packages of the project and are ignored without counting toward `packagesLimit` or affecting `complete`. Packages without a recognized stable version are omitted without affecting completeness, and Go names differing only in capitalization are treated as one package.

GitHub searches for the newest 50 issues and 50 pull requests created more than 14 days before the caller-supplied time; `answerAgeDays`, `issuesLimit`, and `pullRequestsLimit` are configurable. Answer-time samples contain elapsed days for answered threads, `{ unanswered_at: date }` for known unanswered threads, and `null` for unreadable threads. A null sample array means the collection itself could not be read; no person identifiers are retained.
