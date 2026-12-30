# 005: How it is built

One repository with TypeScript, npm workspaces and Vitest. It runs on Cloudflare Workers with D1.

- `packages/contract` holds the types of a fact, a reason and an answer, and the check for them.
- A module exports plain functions: facts in, answer out. Reading facts from a source is a separate file with the source behind an interface, so tests use saved examples and no network.
- `platform` is the only part with routes, keys and a database.
- `npm test` at the top runs everything. It needs no network and no account.
- New tables are written down in a decision first.
