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
const fixture = readFileSync("platform/src/examples/real.json", "utf8");
const saved: { at: string; records: SavedRequest[] } = JSON.parse(fixture);
const projects = ["sveltejs/svelte", "expressjs/express", "sindresorhus/slugify"];

// These explain missing facts in the replay, not necessarily the live projects.
const missingReasons: Record<string, Record<string, string>> = {
  "sveltejs/svelte": { median_fix_days: "OSV's version query does not provide enough fixed-release dates to calculate the median." },
  "expressjs/express": { median_fix_days: "OSV's version query does not provide enough fixed-release dates to calculate the median." },
  "sindresorhus/slugify": {
    has_docs: "GitHub has no homepage or docs directory in the saved responses, and the reader treats a null homepage as unknown rather than evidence of absence.",
    median_fix_days: "OSV's version query does not provide enough fixed-release dates to calculate the median.",
  },
};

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
        "The project is under the MIT license.",
        "It has OSI approval.",
        "The license has no copyleft terms.",
        "The license has not changed in the last five years.",
        "The license has not changed in the last five years, so there is no restrictive change."
      ]
    },
    {
      "module": "upkeep",
      "number": 95,
      "missing": [],
      "reasons": [
        "The last commit was less than a day ago, on 1 January 2027.",
        "The last release was 2 days ago, on 30 December 2026.",
        "17 people made changes in the last 90 days.",
        "One person made 15% of the changes in the last year.",
        "Half of the issues were answered within 16 days.",
        "Half of the pull requests were answered within 14 days."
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
        "The project is under the MIT license.",
        "It has OSI approval.",
        "The license has no copyleft terms.",
        "The license has not changed in the last five years.",
        "The license has not changed in the last five years, so there is no restrictive change."
      ]
    },
    {
      "module": "upkeep",
      "number": 98,
      "missing": [],
      "reasons": [
        "The last commit was 3 days ago, on 29 December 2026.",
        "The last release was 84 days ago, on 9 October 2026.",
        "17 people made changes in the last 90 days.",
        "One person made 15% of the changes in the last year.",
        "Half of the issues were answered within 14 days.",
        "Half of the pull requests were answered within a day."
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
      "number": 77,
      "missing": [
        "median_fix_days"
      ],
      "reasons": [
        "The OpenSSF Scorecard is 4.5 out of 10.",
        "No critical vulnerabilities are known in the 4 packages we looked at.",
        "No high-severity vulnerabilities are known in the 4 packages we looked at.",
        "No other vulnerabilities are known in the 4 packages we looked at.",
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
        "The project is under the MIT license.",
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
        "Half of the issues were answered within 2 days.",
        "Half of the pull requests were answered within 117 days."
      ]
    }
  ]
};

it("keeps the shortened fixture small and free of email addresses and login fields", () => {
  expect(readFileSync("platform/src/examples/real.json").length).toBeLessThan(300_000);
  expect(fixture).not.toMatch(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  expect(fixture).not.toMatch(/"login"\s*:/i);
});

it("samples old threads for the busy projects without retaining person identities", () => {
  for (const owner of ["sveltejs", "expressjs"]) {
    const request = saved.records.find(record => (record.body as any)?.variables?.owner === owner)!;
    const data = (request.value as any).data;
    for (const kind of ["issues", "pullRequests"]) {
      expect(data[kind].nodes).toHaveLength(50);
      expect(data[kind].nodes.every((node: any) => Date.parse(node.createdAt) < Date.parse(saved.at) - 14 * 86400000)).toBe(true);
    }
    expect(JSON.stringify(data)).not.toMatch(/"(?:login|name|email)":/);
  }
});

it("replays the saved real source answers all the way to the four answers", async () => {
  const pending = [...saved.records];
  const unexpected: string[] = [];
  const options: AskOptions = {
    clock: () => Date.parse(saved.at),
    token: "fixture-token",
    depsDev: { packagesLimit: 4 },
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
  for (const group of answers) {
    const project = `${group[0]!.project.owner}/${group[0]!.project.name}`;
    const missing = [...new Set(group.flatMap(answer => answer.missing))].sort();
    expect(Object.keys(missingReasons[project] ?? {}).sort()).toEqual(missing);
    for (const fact of missing) expect(missingReasons[project]![fact]).toMatch(/^[A-Z].*\.$/);
  }
  expect(unexpected).toEqual([]);
  expect(pending.map(request => (request.body as any)?.package?.name).sort()).toEqual([
    "@aliceo2/control>1.17.0>express",
    "@andyhite/react-scripts>0.6.0-private.1>express",
    "@andyhite/react-scripts>0.6.0-private.2>express",
    "@andyhite/react-scripts>0.6.0-private.3>express",
    "github.com/Sveltejs/svelte",
    "github.com/sveltejs/svelte",
  ].sort());
  expect(Object.fromEntries(answers.map(group => [
    `${group[0]!.project.owner}/${group[0]!.project.name}`,
    group.map(answer => ({ module: answer.module, number: answer.number, missing: answer.missing, reasons: answer.reasons.map(reason => reason.text) })),
  ]))).toEqual(expected);
});
