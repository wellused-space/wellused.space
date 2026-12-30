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
