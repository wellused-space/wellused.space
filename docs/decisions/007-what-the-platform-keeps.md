# 007: What the platform keeps

The platform is one Cloudflare Worker with one D1 database and one Durable Object class. It answers from what it has kept and reads a project at most once a day.

**Tables**

- `accounts`: id, sign_in, sign_in_id, created_at. Who has keys. There is no name and no email address in it.
- `keys`: id, account_id, hash, label, modules, per_minute, per_day, created_at, last_used_on, revoked_at. Only the hash of a key is stored. `per_minute` and `per_day` are empty for the usual limits.
- `answers`: owner, name, module, as_of (a date), answer (JSON), formula_version. The newest answer and the ones before it, so that "what changed" has something to compare with. They are kept for 400 days.
- `reads`: owner, name, day, state (`running`, `done`, `failed`), started_at. It makes sure that two requests don't read the same project twice on a day.

**Limits**

- `KeyMeter`, one Durable Object for each key, counts the requests of the minute and of the day (UTC). It decides before anything else is done.
- One more limit protects the sources: the number of projects read on a day for everyone together, 2,000 to start with. When it is reached, projects that were read before are still answered, with their date. New ones get 503 with "try again tomorrow".
- All of these are settings.

**Keys**

- A key looks like `wu_` and 40 letters and digits. A wrong form is refused without asking the database.
- Until there is a page to sign in, the operator makes keys with a command.

**Answers**

- `GET /v1/projects/{owner}/{name}` gives the four answers side by side, and `GET /v1/projects/{owner}/{name}/{module}` gives one. An answer has its date and what changed since the one before.
- A project that isn't on GitHub, or is private, is 404.
