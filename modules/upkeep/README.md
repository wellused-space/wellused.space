# Upkeep

The upkeep number says whether somebody is still looking after an open source project: how recently it changed and released, how many people are active, whether one person carries most of the work, and how quickly issues and pull requests get an answer.

It is not a guarantee that the project will keep going. It does not judge whether the code is good, safe or free to use, and it does not name any person. Those are separate questions.

## The formula (version 1)

All limits and points are in [`src/rules.ts`](src/rules.ts).

| Fact | Points | Rule |
|---|---:|---|
| `last_commit_at` | 20 | 20 at 30 days or fewer, evenly to 0 at 365 days. |
| `last_release_at` | 15 | 15 at 180 days or fewer, evenly to 0 at 730 days. |
| `active_maintainers_90d` | 25 | 0 for none, 10 for one, 18 for two, 25 at three or more. |
| `top_maintainer_share` | 15 | 15 at 0.5 or less, evenly to 0 at 1. |
| `median_issue_answer_days` | 12 | 12 at 3 days or fewer, evenly to 0 at 60 days. |
| `median_pr_answer_days` | 13 | 13 at 3 days or fewer, evenly to 0 at 60 days. |

The points add up to 100. Between two steps points grow evenly. The people count includes everyone with a commit, not just maintainers. Reason sentences describe the default source windows (90 days and one year); the facts do not carry custom source window settings. Dates use UTC and elapsed time is measured against `as_of`, not the clock.

If `archived` is true, the number is 0 and the first reason says so.

A fact with a null or absent value is listed as missing, and its points are not counted. When less than half of all points are reachable, the answer has no number (`null`).

## Facts from sources

`upkeepFacts(read, as_of, options)` converts already-read GitHub data to facts;
it does not read a source or the clock. Supply `read.project` and optionally
`read.github` as `{ value, read_at }`, or `{ ok: false, reason, read_at }`.
The caller captures `read_at` when calling `readGitHub`, which does not return
it. A missing read uses `as_of` as its timestamp. Each fact links to the
relevant GitHub API endpoint. `githubApiBaseUrl`, `githubGraphqlUrl`, and
`minAnswerSamples` can be configured; their defaults are exported as
`DEFAULT_UPKEEP_FACTS_OPTIONS`.

For issues and pull requests, we take the 50 newest created more than 14 days ago and measure the time to the first answer from someone other than the author or a bot; those without an answer count their wait so far. At least five readable threads are needed, and the median is unknown if more than a tenth could not be read.

Release dates are taken from the latest dated release; if any release has an unknown date, the latest is unknown. When GitHub confirms there are no releases, the reason says "It has no release on GitHub.", while `last_release_at` stays null and missing and a non-null `releases_state` fact tells that apart from a release that could not be read without adding points.
