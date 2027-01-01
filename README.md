# Well Used

Is this open source project mature, safe, free to use, and still looked after?

Well Used answers these questions about projects on GitHub through one free API. You get an API key, and each answer comes with a number, its reasons and what changed since last time.

| Part | The question |
|---|---|
| `modules/score` | How mature is this project? |
| `modules/security` | What is its security standing today? |
| `modules/license` | Can we use it, and did the terms change? |
| `modules/upkeep` | Is somebody still looking after it? |
| `platform` | Sign-in, API keys, rate limits and the API itself |
| `packages/contract` | The shape of an answer, shared by all parts |

Status: just started. Nothing is live yet.

The rules everything follows are in [docs/decisions](docs/decisions).

## Ask about a project

Install dependencies with `npm install`, then run:

```sh
GITHUB_TOKEN=your_token npm run ask -- owner/name
npm run ask -- owner/name another/project --json
```

Up to five GitHub projects can be asked about at once. The command prints
maturity (`score`), security, license and upkeep separately, including reasons,
missing facts and source attribution. When not all points could be looked at,
the command shows the known percentage; JSON always includes `known_share` (0 to 1). `--json` prints an array of four answer
objects for one project, or an array of these arrays for several projects.
A missing `GITHUB_TOKEN` is reported; unauthenticated GitHub requests may be
rate-limited or unable to access data. JSON remains on stdout and warnings go
to stderr. License information is not legal advice.

The reusable `platform/src/ask.ts` exports `readProject` and
`calculateAnswers` separately, plus `askProjects` and `runCommand`. Callers
provide fetch and a clock; options allow overriding the project limit, source
reader limits and addresses, and fact thresholds. Sources restrict addresses
to their permitted HTTPS hosts. deps.dev data © Google LLC, CC BY 4.0:
https://docs.deps.dev/api/ and https://creativecommons.org/licenses/by/4.0/.

## Saved real-project regression

`platform/src/examples/real.json` contains source responses read on 1 January
2027 for Svelte, Express and slugify. They are reduced to reader fields; person
names and email addresses are excluded and person IDs are replaced consistently.
Commit histories, release lists and package versions have been shortened; the
replayed numbers describe these samples, not the live projects.
`platform/src/real.test.ts` replays only the recorded method, address and body,
without network access, and records the numbers, sentences and missing facts.
The capture uses `gh auth token` only in memory; the token is not in the fixture.

The regression also exposes limitations: security facts currently ignore
incomplete deps.dev mappings, so some vulnerability counts can appear complete
when they are not (shortening the fixture can also hide that incompleteness); and license text calls the default-branch license the latest
release's license without reading that release's tag. Do not rely on those
claims as complete evidence. The shortened commit histories are also treated
as complete windows by the reader, so contributor counts and maintainer shares
represent only the saved sample.
