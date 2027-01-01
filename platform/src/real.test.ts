import { expect, it } from "vitest";
import { askProjects, type AskOptions } from "./ask";
// @ts-expect-error Node is available in Vitest.
import { readFileSync } from "node:fs";

interface SavedRequest {
  address: string;
  method: string;
  body?: unknown;
  status: number;
  value: unknown;
}
const saved: { at: string; records: SavedRequest[] } = JSON.parse(readFileSync("platform/src/examples/real.json", "utf8"));
const projects = ["sveltejs/svelte", "expressjs/express", "sindresorhus/slugify"];

// Missing facts and their causes in the saved responses:
// All projects: median_fix_days: OSV's version query does not supply the
// fixed-release dates needed for the minimum number of known fixes.
// All projects: median_issue_answer_days and median_pr_answer_days: the
// sampled threads include unanswered or unreadable first answers, so a
// complete, unbiased median cannot be calculated by the current reader.
// slugify: has_docs: GitHub has no homepage and no docs directory; the reader
// treats a null homepage as unknown rather than evidence of absence.
// slugify: open_critical, open_high, open_other and exploited: the selected
// deps.dev packages include unsupported ecosystems, so coverage is incomplete.
// The deps.dev project-version results for svelte and express reach the 1500
// entry limit, and slugify has more than five mapped packages. The security
// module currently ignores that completeness flag: its svelte/express counts
// must not be interpreted as complete. The license module's "latest release"
// sentence uses the current default-branch license, not a release-tag read.
// Svelte fills all ten pages of the one-year commit window, but the GitHub
// reader still reports a share as though the window were complete.
const expected =
{
  "sveltejs/svelte": [
    {
      "module": "score",
      "number": 95,
      "missing": [],
      "reasons": [
        "The project is 3694 days old.",
        "It has 90679 stars.",
        "It has published 654 releases.",
        "The latest release is stable and has reached its first major version.",
        "It has a README.",
        "It has documentation.",
        "It has a contributing guide.",
        "It does not have a governance document yet.",
        "It has a changelog."
      ]
    },
    {
      "module": "security",
      "number": 91,
      "missing": [
        "median_fix_days"
      ],
      "reasons": [
        "The OpenSSF Scorecard is 7.8 out of 10.",
        "There are 0 open critical vulnerabilities in the latest version.",
        "There are 0 open high-severity vulnerabilities in the latest version.",
        "There are 0 other known vulnerabilities in the latest version.",
        "The median time to a fixed release is not available yet.",
        "The project has a security policy: true."
      ]
    },
    {
      "module": "license",
      "number": 100,
      "missing": [],
      "reasons": [
        "It has a license file.",
        "The latest release is under the MIT license.",
        "It has OSI approval.",
        "The license has no copyleft terms.",
        "The license has not changed in the last five years.",
        "The license has not changed in the last five years, so there is no restrictive change."
      ]
    },
    {
      "module": "upkeep",
      "number": 100,
      "missing": [
        "median_issue_answer_days",
        "median_pr_answer_days"
      ],
      "reasons": [
        "The last commit was 0.01 days ago, on 2027-01-01T22:43:22Z.",
        "The last release was 2.38 days ago, on 2026-12-30T13:53:45Z.",
        "There were 156 active maintainers in the last 90 days.",
        "One person made 21.1% of the changes in the last year (share 0.21).",
        "The median time to answer an issue is not known yet (missing).",
        "The median time to answer a pull request is not known yet (missing)."
      ]
    }
  ],
  "expressjs/express": [
    {
      "module": "score",
      "number": 95,
      "missing": [],
      "reasons": [
        "The project is 6398 days old.",
        "It has 70001 stars.",
        "It has published 167 releases.",
        "The latest release is stable and has reached its first major version.",
        "It has a README.",
        "It has documentation.",
        "It has a contributing guide.",
        "It does not have a governance document yet.",
        "It has a changelog."
      ]
    },
    {
      "module": "security",
      "number": 95,
      "missing": [
        "median_fix_days"
      ],
      "reasons": [
        "The OpenSSF Scorecard is 8.8 out of 10.",
        "There are 0 open critical vulnerabilities in the latest version.",
        "There are 0 open high-severity vulnerabilities in the latest version.",
        "There are 0 other known vulnerabilities in the latest version.",
        "The median time to a fixed release is not available yet.",
        "The project has a security policy: true."
      ]
    },
    {
      "module": "license",
      "number": 100,
      "missing": [],
      "reasons": [
        "It has a license file.",
        "The latest release is under the MIT license.",
        "It has OSI approval.",
        "The license has no copyleft terms.",
        "The license has not changed in the last five years.",
        "The license has not changed in the last five years, so there is no restrictive change."
      ]
    },
    {
      "module": "upkeep",
      "number": 100,
      "missing": [
        "median_issue_answer_days",
        "median_pr_answer_days"
      ],
      "reasons": [
        "The last commit was 3.82 days ago, on 2026-12-29T03:25:14Z.",
        "The last release was 84.42 days ago, on 2026-10-09T12:50:31Z.",
        "There were 21 active maintainers in the last 90 days.",
        "One person made 34.4% of the changes in the last year (share 0.34).",
        "The median time to answer an issue is not known yet (missing).",
        "The median time to answer a pull request is not known yet (missing)."
      ]
    }
  ],
  "sindresorhus/slugify": [
    {
      "module": "score",
      "number": 87,
      "missing": [
        "has_docs"
      ],
      "reasons": [
        "The project is 3180 days old.",
        "It has 2713 stars.",
        "It has published 21 releases.",
        "The latest release is stable and has reached its first major version.",
        "It has a README.",
        "Whether it has documentation could not be read.",
        "It has a contributing guide.",
        "It does not have a governance document yet.",
        "It does not have a changelog yet."
      ]
    },
    {
      "module": "security",
      "number": null,
      "missing": [
        "open_critical",
        "open_high",
        "open_other",
        "exploited",
        "median_fix_days"
      ],
      "reasons": [
        "The OpenSSF Scorecard is 4.5 out of 10.",
        "The count of open critical vulnerabilities is not available yet.",
        "The count of open high-severity vulnerabilities is not available yet.",
        "The count of other known vulnerabilities is not available yet.",
        "The median time to a fixed release is not available yet.",
        "The project has a security policy: true."
      ]
    },
    {
      "module": "license",
      "number": 100,
      "missing": [],
      "reasons": [
        "It has a license file.",
        "The latest release is under the MIT license.",
        "It has OSI approval.",
        "The license has no copyleft terms.",
        "The license has not changed in the last five years.",
        "The license has not changed in the last five years, so there is no restrictive change."
      ]
    },
    {
      "module": "upkeep",
      "number": 60,
      "missing": [
        "median_issue_answer_days",
        "median_pr_answer_days"
      ],
      "reasons": [
        "The last commit was 54.2 days ago, on 2026-11-08T18:07:19Z.",
        "The last release was 54.2 days ago, on 2026-11-08T18:07:59Z.",
        "There was 1 active maintainer in the last 90 days.",
        "One person made 94.4% of the changes in the last year (share 0.94).",
        "The median time to answer an issue is not known yet (missing).",
        "The median time to answer a pull request is not known yet (missing)."
      ]
    }
  ]
};

it("replays the saved real source answers all the way to the four answers", async () => {
  const pending = [...saved.records];
  const unexpected: string[] = [];
  const options: AskOptions = {
    clock: () => Date.parse(saved.at),
    token: "fixture-token",
    read: { maxTries: 1, timeoutMs: 30_000 },
    fetch: async (address, init) => {
      const body = init.body === undefined ? undefined : JSON.parse(init.body);
      const index = pending.findIndex(request => request.address === address && request.method === init.method && JSON.stringify(request.body) === JSON.stringify(body));
      if (index < 0) {
        unexpected.push(`${init.method} ${address} ${init.body ?? ""}`);
        throw new Error("Unexpected source request");
      }
      const [request] = pending.splice(index, 1);
      return { status: request!.status, json: async () => request!.value };
    },
  };
  const answers = await askProjects(projects, options);
  expect(unexpected).toEqual([]);
  expect(pending).toEqual([]);
  expect(Object.fromEntries(answers.map(group => [
    `${group[0]!.project.owner}/${group[0]!.project.name}`,
    group.map(answer => ({ module: answer.module, number: answer.number, missing: answer.missing, reasons: answer.reasons.map(reason => reason.text) })),
  ]))).toEqual(expected);
});
