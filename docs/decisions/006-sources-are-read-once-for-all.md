# 006: Sources are read once for all modules

Several modules need the same facts from GitHub. Each source is therefore read once a day for a project, and all modules use what was read.

- `packages/sources` has one file for each source. It reads and checks the answer of the source and gives back plain data. It knows nothing about points.
- A module may import `packages/contract` and `packages/sources`. In its file `facts.ts` it turns what was read into its facts. That is a pure function.
- A source that does not answer gives null for its facts, with the reason. The other facts are used as usual.
- A token for GitHub comes from the environment. The address of a source, the time limit and the number of tries are settings.
- Tests use real answers that were saved once, cut down to what is needed, and never the network. Names and email addresses of people are removed from them.
- The addresses in use: api.github.com, api.scorecard.dev, api.deps.dev, api.osv.dev and the feed of exploited vulnerabilities on www.cisa.gov.
