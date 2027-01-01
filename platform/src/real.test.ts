import { expect, it } from "vitest";
import { askProjects, type AskOptions } from "./ask";
import { DEFAULT_UPKEEP_FACTS_OPTIONS } from "../../modules/upkeep/src/facts";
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
// Svelte: only four sampled issues have qualifying answers; all other
// unanswered issues are younger than the 14-day waiting period.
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
        "The project is 10 years old.",
        "It has 90679 stars.",
        "It has published 654 releases.",
        "The latest version is 5.64.0.",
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
        "No critical vulnerabilities are known in the latest version.",
        "No high-severity vulnerabilities are known in the latest version.",
        "No other vulnerabilities are known in the latest version.",
        "The median time to a fixed release could not be read.",
        "It has a security policy."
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
        "median_issue_answer_days"
      ],
      "reasons": [
        "The last commit was less than a day ago, on 1 January 2027.",
        "The last release was 2 days ago, on 30 December 2026.",
        "156 people made changes in the last 90 days.",
        "One person made 21% of the changes in the last year.",
        "How long it took to answer issues could not be read.",
        "Half of the pull requests were answered within 0.03 days."
      ]
    }
  ],
  "expressjs/express": [
    {
      "module": "score",
      "number": 95,
      "missing": [],
      "reasons": [
        "The project is 17 years old.",
        "It has 70001 stars.",
        "It has published 167 releases.",
        "The latest version is v5.3.0.",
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
        "No critical vulnerabilities are known in the latest version.",
        "No high-severity vulnerabilities are known in the latest version.",
        "No other vulnerabilities are known in the latest version.",
        "The median time to a fixed release could not be read.",
        "It has a security policy."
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
      "number": 99,
      "missing": [],
      "reasons": [
        "The last commit was 3 days ago, on 29 December 2026.",
        "The last release was 84 days ago, on 9 October 2026.",
        "21 people made changes in the last 90 days.",
        "One person made 34% of the changes in the last year.",
        "Half of the issues were answered within 6.07 days.",
        "Half of the pull requests were answered within 4.97 days."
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
        "The project is 8 years old.",
        "It has 2713 stars.",
        "It has published 21 releases.",
        "The latest version is v4.0.1.",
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
        "The count of open critical vulnerabilities could not be read.",
        "The count of open high-severity vulnerabilities could not be read.",
        "The count of other known vulnerabilities could not be read.",
        "The median time to a fixed release could not be read.",
        "It has a security policy."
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
      "number": 57,
      "missing": [],
      "reasons": [
        "The last commit was 54 days ago, on 8 November 2026.",
        "The last release was 54 days ago, on 8 November 2026.",
        "1 person made changes in the last 90 days.",
        "One person made 94% of the changes in the last year.",
        "Half of the issues were answered within 1.97 days.",
        "Half of the pull requests were answered within 116.68 days."
      ]
    }
  ]
};

it("records why the saved Svelte issues cannot produce a median at the saved time", () => {
  const request = saved.records.find(record => {
    const body = record.body as { variables?: { owner?: string; name?: string } } | undefined;
    return body?.variables?.owner === "sveltejs" && body.variables.name === "svelte";
  });
  const value = request?.value as { data: { repository: { issues: { nodes: Array<{
    createdAt: string;
    author: { id: number | string };
    comments: { pageInfo: { hasNextPage: boolean }; nodes: Array<{ author: { id: number | string; __typename: string } }> };
  }> } } } };
  const issues = value.data.repository.issues.nodes;
  const answered = issues.filter(issue => issue.comments.nodes.some(comment =>
    comment.author.__typename !== "Bot" && comment.author.id !== issue.author.id
  ));
  const unanswered = issues.filter(issue => !answered.includes(issue));
  expect(answered).toHaveLength(4);
  const dayMs = 24 * 60 * 60 * 1000;
  expect(unanswered.every(issue => !issue.comments.pageInfo.hasNextPage &&
    Date.parse(saved.at) - Date.parse(issue.createdAt) < DEFAULT_UPKEEP_FACTS_OPTIONS.unansweredAgeDays * dayMs)).toBe(true);
});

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
