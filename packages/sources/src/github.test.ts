import { describe, expect, it } from "vitest";
// @ts-ignore The saved example is JSON read by Vitest.
import githubExample from "./examples/github.json";
import { readGitHub, type GitHubOptions, type GitHubProject } from "./github";
import type { FetchResponse } from "./reader";

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-30T22:55:00.000Z");

interface ExampleCommit {
  sha?: string;
  author?: { id?: number } | null;
  commit?: {
    author?: { date?: string };
    committer?: { date?: string };
  };
}

interface ExampleSnapshot {
  project: GitHubProject;
  captured_at: string;
  repo: Record<string, unknown>;
  releases: unknown[];
  community_profile: unknown;
  contents: unknown[];
  github_contents: unknown[];
  docs_contents: unknown[];
  license: unknown;
  license_history_commits: ExampleCommit[];
  licenses_at: Record<string, unknown>;
  commits_90d: ExampleCommit[];
  commits_1y: ExampleCommit[];
  graphql: unknown;
}

const example = githubExample as ExampleSnapshot;

interface SimpleUrl {
  pathname: string;
  searchParams: {
    has(name: string): boolean;
    get(name: string): string | null;
  };
}

function urlOf(address: string): SimpleUrl {
  const UrlClass = (globalThis as unknown as {
    URL: new (input: string) => SimpleUrl;
  }).URL;
  return new UrlClass(address);
}

type Route =
  | "repo"
  | "releases"
  | "community"
  | "contents"
  | "github_contents"
  | "docs_contents"
  | "license"
  | "license_ref"
  | "commits_before"
  | "commits_latest"
  | "commits_license"
  | "commits_90"
  | "commits_1y"
  | "graphql";

interface RecordedCall {
  address: string;
  headers: Record<string, string>;
  method: string;
  body?: string;
}

interface FakeConfig {
  status?: Partial<Record<Route, number>>;
  body?: Partial<Record<Route, unknown>>;
  transform?: Partial<Record<Route, (body: unknown, url: SimpleUrl) => unknown>>;
}

function jsonResponse(body: unknown, status = 200): FetchResponse {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    status,
    headers: { "content-type": "application/json" },
    text: async () => text,
  };
}

function routeOf(url: SimpleUrl): Route {
  const { owner, name } = example.project;
  const base = `/repos/${owner}/${name}`;
  const path = url.pathname;
  if (path === base) return "repo";
  if (path === `${base}/releases`) return "releases";
  if (path === `${base}/community/profile`) return "community";
  if (path === `${base}/contents`) return "contents";
  if (path === `${base}/contents/.github`) return "github_contents";
  if (path === `${base}/contents/docs`) return "docs_contents";
  if (path === `${base}/license`) {
    return url.searchParams.has("ref") ? "license_ref" : "license";
  }
  if (path === `${base}/commits`) {
    if (url.searchParams.has("path")) return url.searchParams.has("until") ? "commits_before" : "commits_license";
    if (!url.searchParams.has("since")) return "commits_latest";
    const since = Date.parse(url.searchParams.get("since") ?? "");
    return since >= NOW - 180 * DAY_MS ? "commits_90" : "commits_1y";
  }
  if (path === "/graphql") return "graphql";
  return "repo";
}

function defaultBody(route: Route, url: SimpleUrl): { status: number; body: unknown } {
  switch (route) {
    case "repo":
      return { status: 200, body: example.repo };
    case "releases":
      return { status: 200, body: example.releases };
    case "community":
      return { status: 200, body: example.community_profile };
    case "contents":
      return { status: 200, body: example.contents };
    case "github_contents":
      return { status: 200, body: example.github_contents };
    case "docs_contents":
      return { status: 200, body: example.docs_contents };
    case "license":
      return { status: 200, body: example.license };
    case "license_ref": {
      const ref = url.searchParams.get("ref") ?? "";
      const value = example.licenses_at[ref];
      return value === undefined
        ? { status: 404, body: { message: "Not Found" } }
        : { status: 200, body: value };
    }
    case "commits_before":
      return { status: 200, body: [] };
    case "commits_latest":
      return { status: 200, body: example.commits_1y.slice(0, 1) };
    case "commits_license":
      return { status: 200, body: example.license_history_commits };
    case "commits_90":
      return { status: 200, body: example.commits_90d };
    case "commits_1y":
      return { status: 200, body: example.commits_1y };
    case "graphql":
      return { status: 200, body: example.graphql };
  }
}

function makeFetch(config: FakeConfig = {}) {
  const calls: RecordedCall[] = [];
  const fetch: GitHubOptions["fetch"] = async (address, init) => {
    calls.push({ address, headers: { ...init.headers }, method: init.method, body: init.body });
    const url = urlOf(address);
    const route = routeOf(url);
    if (route === "graphql" && (init.method !== "POST" || !init.body || !JSON.parse(init.body).query)) return jsonResponse({}, 405);
    const fallback = defaultBody(route, url);
    let body: unknown = config.body?.[route] ?? fallback.body;
    let status = config.status?.[route] ?? fallback.status;
    if (config.body?.[route] !== undefined) status = config.status?.[route] ?? 200;
    const transform = config.transform?.[route];
    if (transform !== undefined) body = transform(body, url);
    if (route === "graphql" && config.body?.graphql && typeof body === "object" && body !== null && "data" in body) {
      const data = (body as any).data;
      if (data?.repository?.issues) data.issues = data.repository.issues;
      if (data?.repository?.pullRequests) data.pullRequests = data.repository.pullRequests;
    }
    return jsonResponse(body, status);
  };
  return { fetch, calls };
}

function optionsFor(
  fetch: GitHubOptions["fetch"],
  extra: Partial<GitHubOptions> = {},
): GitHubOptions {
  return {
    fetch,
    clock: () => NOW,
    token: "ghp_test_token",
    maxTries: 1,
    wait: async () => undefined,
    ...extra,
  };
}

function keysOf(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) keysOf(item, found);
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      found.add(key);
      keysOf(item, found);
    }
  }
  return found;
}

describe("readGitHub", () => {
  it("reads everything from the saved example without keeping people", async () => {
    const { fetch, calls } = makeFetch();
    const result = await readGitHub(example.project, optionsFor(fetch));

    expect(result.created_at).toBe("2014-03-13T22:25:48Z");
    expect(result.pushed_at).toBe("2026-12-30T00:05:24Z");
    expect(result.last_commit_at).toBe("2026-12-08T14:01:36Z");
    expect(result.archived).toBe(false);
    expect(result.stars).toBe(50691);
    expect(result.default_branch).toBe("main");

    expect(result.releases).toEqual([
      { tag: "v1.17.3", date: "2026-12-02T13:43:10Z", prerelease: false },
      { tag: "v1.17.2", date: "2026-11-11T11:56:51Z", prerelease: false },
      { tag: "v1.17.1", date: "2026-10-28T18:02:22Z", prerelease: false },
      { tag: "v1.16.7", date: "2026-10-22T09:30:19Z", prerelease: false },
      { tag: "v1.17.0", date: "2026-10-21T17:32:54Z", prerelease: false },
    ]);
    expect(result.releases_total).toBe(454);

    expect(result.has_readme).toBe(true);
    expect(result.has_docs).toBe(true);
    expect(result.has_contributing).toBe(true);
    expect(result.has_governance).toBe(false);
    expect(result.has_changelog).toBe(true);
    expect(result.has_security_policy).toBe(false);
    expect(result.has_license_file).toBe(true);

    expect(result.spdx_id).toBe("NOASSERTION");
    expect(result.license_changes).toEqual([
      {
        date: "2026-03-17T12:16:03Z",
        spdx_id: "NOASSERTION",
      },
      {
        date: "2023-11-28T16:14:14Z",
        spdx_id: "NOASSERTION",
      },
      {
        date: "2022-10-12T17:36:01Z",
        spdx_id: "MPL-2.0",
      },
      { date: null, spdx_id: null, before_period: true },
    ]);

    expect(result.active_maintainers_90d).toBe(6);
    expect(result.top_maintainer_share).toBeCloseTo(21 / 40, 10);

    expect(result.issue_answer_days).toHaveLength(5);
    expect(result.issue_answer_days?.[0]).toBeCloseTo(0.02621527777777778, 10);
    expect(result.issue_answer_days?.[2]).toBeCloseTo(0.029791666666666668, 10);
    expect(result.issue_answer_days?.[3]).toBeCloseTo(1.9683449074074073, 10);

    expect(result.pr_answer_days).toHaveLength(5);
    expect(result.pr_answer_days?.[0]).toEqual({ unanswered_at: "2026-12-30T20:38:07Z" });
    expect(result.pr_answer_days?.[1]).toBeCloseTo(0.19265046296296295, 10);
    expect(result.pr_answer_days?.[4]).toBeCloseTo(0.5703356481481482, 10);

    const text = JSON.stringify(result);
    expect(text).not.toContain("15078782");
    expect(text).not.toContain("167797052");
    expect(text).not.toContain("ghp_test_token");

    const graphqlCall = calls.find((call) =>
      call.address === "https://api.github.com/graphql?",
    );
    expect(graphqlCall).toBeDefined();
    expect(graphqlCall?.method).toBe("POST");
    expect(JSON.parse(graphqlCall?.body ?? "{}").variables).toMatchObject({ owner: example.project.owner, name: example.project.name,
      issueSearch: `repo:${example.project.owner}/${example.project.name} created:<${new Date(NOW - 14 * 86400000).toISOString()} sort:created-desc is:issue`,
      prSearch: `repo:${example.project.owner}/${example.project.name} created:<${new Date(NOW - 14 * 86400000).toISOString()} sort:created-desc is:pr` });
    expect(JSON.parse(graphqlCall?.body ?? "{}").query).toContain("issues: search(query: $issueSearch, type: ISSUE, first: 50)");
    expect(JSON.parse(graphqlCall?.body ?? "{}").query).toContain("repository(owner: $owner, name: $name)");
    expect(JSON.parse(graphqlCall?.body ?? "{}").query).toContain("isSecurityPolicyEnabled releases { totalCount }");
    expect(calls.filter(call => call.address.endsWith("/graphql?"))).toHaveLength(1);
    expect(graphqlCall?.headers.authorization).toBe("Bearer ghp_test_token");
    expect(graphqlCall?.address).not.toContain("ghp_test_token");
    for (const call of calls) {
      expect(call.address.startsWith("https://api.github.com/")).toBe(true);
    }
  });

  it("does not request packages when the root has a changelog", async () => {
    const { fetch, calls } = makeFetch();
    expect((await readGitHub(example.project, optionsFor(fetch))).has_changelog).toBe(true);
    expect(calls.some((call) => call.address.includes("/contents/packages"))).toBe(false);
  });

  it("checks the repository-named package in preference to other folders", async () => {
    const base = makeFetch({ body: { contents: [{ name: "packages", type: "dir" }], github_contents: [], docs_contents: [] } });
    const paths: string[] = [];
    const fetch: GitHubOptions["fetch"] = async (address, init) => {
      const path = urlOf(address).pathname;
      if (path.includes("/contents/packages")) {
        paths.push(path);
        if (path.endsWith("/packages")) return jsonResponse([
          { name: "other", type: "dir" }, { name: "terraform", type: "dir" },
        ]);
        return jsonResponse([{ name: "CHANGELOG.md", type: "file" }]);
      }
      return base.fetch!(address, init);
    };
    expect((await readGitHub(example.project, optionsFor(fetch))).has_changelog).toBe(true);
    expect(paths).toEqual(["/repos/hashicorp/terraform/contents/packages", "/repos/hashicorp/terraform/contents/packages/terraform"]);
  });

  it.each([
    { found: true, failure: false, expected: true },
    { found: false, failure: false, expected: false },
    { found: false, failure: true, expected: null },
  ])("checks at most three other packages: $expected", async ({ found, failure, expected }) => {
    const base = makeFetch({ body: { contents: [{ name: "packages", type: "dir" }], github_contents: [], docs_contents: [] } });
    const paths: string[] = [];
    const fetch: GitHubOptions["fetch"] = async (address, init) => {
      const path = urlOf(address).pathname;
      if (path.includes("/contents/packages")) {
        paths.push(path);
        if (path.endsWith("/packages")) return jsonResponse(["a", "b", "c", "d"].map(name => ({ name, type: "dir" })));
        if (failure && path.endsWith("/b")) return jsonResponse({}, 500);
        return jsonResponse(found && path.endsWith("/c") ? [{ name: "HISTORY.md", type: "file" }] : []);
      }
      return base.fetch!(address, init);
    };
    expect((await readGitHub(example.project, optionsFor(fetch))).has_changelog).toBe(expected);
    expect(paths).toHaveLength(4);
    expect(paths.some(path => path.endsWith("/d"))).toBe(false);
  });

  it("keeps an unreadable packages directory unknown", async () => {
    const base = makeFetch({ body: { contents: [{ name: "packages", type: "dir" }], github_contents: [], docs_contents: [] } });
    const fetch: GitHubOptions["fetch"] = async (address, init) =>
      urlOf(address).pathname.endsWith("/contents/packages") ? jsonResponse({}, 500) : base.fetch!(address, init);
    expect((await readGitHub(example.project, optionsFor(fetch))).has_changelog).toBeNull();
  });

  it("uses a configurable cutoff and refuses search syntax in project names", async () => {
    const { fetch, calls } = makeFetch();
    await readGitHub(example.project, optionsFor(fetch, { answerAgeDays: 30 }));
    const graphql = calls.filter(call => call.address.endsWith("/graphql?"));
    expect(graphql).toHaveLength(1);
    const variables = JSON.parse(graphql[0]!.body!).variables;
    expect(variables.issueSearch).toContain(`created:<${new Date(NOW - 30 * 86400000).toISOString()}`);
    const invalid = makeFetch();
    await readGitHub({ owner: "owner", name: "repo is:pr" }, optionsFor(invalid.fetch));
    expect(invalid.calls).toHaveLength(0);
  });

  it("handles organisation policy, bots, and known unanswered issues", async () => {
    const node = (comments: unknown[]) => ({
      createdAt: "2026-01-01T00:00:00Z", author: { __typename: "User", id: "author" },
      comments: { pageInfo: { hasNextPage: false }, nodes: comments },
    });
    const { fetch } = makeFetch({ body: { graphql: { data: { repository: {
      isSecurityPolicyEnabled: true, releases: { totalCount: 200 },
      issues: { nodes: [node([
        { createdAt: "2026-01-02T00:00:00Z", author: { __typename: "Bot", id: "bot" } },
        { createdAt: "2026-01-03T00:00:00Z", author: { __typename: "User", id: "other" } },
      ]), node([])] }, pullRequests: { nodes: [] },
    } } } } });
    const result = await readGitHub(example.project, optionsFor(fetch));
    expect(result.has_security_policy).toBe(true);
    expect(result.issue_answer_days).toEqual([2, { unanswered_at: "2026-01-01T00:00:00Z" }]);
  });

  it("does not mistake truncated comments for an unanswered issue", async () => {
    const { fetch } = makeFetch({ body: { graphql: { data: { repository: {
      issues: { nodes: [{ createdAt: "2026-01-01T00:00:00Z", author: { id: "a" },
        comments: { nodes: [], pageInfo: { hasNextPage: true } } }] },
      pullRequests: { nodes: [] },
    } } } } });
    expect((await readGitHub(example.project, optionsFor(fetch))).issue_answer_days).toEqual([null]);
  });

  it("falls back when GraphQL has errors or no token", async () => {
    const bad = makeFetch({ body: { graphql: { errors: [{ message: "denied" }], data: example.graphql } } });
    const result = await readGitHub(example.project, optionsFor(bad.fetch));
    expect(result.issue_answer_days).toBeNull();
    expect(result.releases_total).toBe(5);
    expect(result.has_security_policy).toBe(false);
    const noToken = makeFetch({ status: { graphql: 401 } });
    const without = await readGitHub(example.project, optionsFor(noToken.fetch, { token: undefined }));
    expect(without.issue_answer_days).toBeNull();
    expect(noToken.calls.find((call) => call.address.endsWith("/graphql?"))?.headers.authorization).toBeUndefined();
  });

  it("keeps the saved example free of people's names and email addresses", () => {
    const raw = JSON.stringify(example);
    expect(raw).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/);
    const keys = keysOf(example);
    expect(keys.has("email")).toBe(false);
    expect(keys.has("login")).toBe(false);
    expect(keys.has("name")).toBe(true);
    for (const entry of example.repo ? example.contents : []) {
      if (
        typeof entry === "object" &&
        entry !== null &&
        "name" in entry
      ) {
        const name = (entry as { name?: unknown }).name;
        if (typeof name === "string") {
          expect(name.includes("@")).toBe(false);
        }
      }
    }
  });

  it("gives null for a missing field and for a field of another kind", async () => {
    const { fetch } = makeFetch({
      body: {
        repo: {
          created_at: { when: "yesterday" },
          pushed_at: false,
          archived: "no",
          stargazers_count: "many",
          default_branch: 7,
          homepage: 12,
        },
        releases: [
          {
            tag_name: 5,
            published_at: true,
            prerelease: "yes",
          },
          {
            tag_name: "v1.0.0",
            created_at: "2026-01-02T03:04:05Z",
          },
        ],
        license: {
          path: "LICENSE",
          license: { spdx_id: 42 },
        },
        graphql: {
          data: {
            repository: {
              releases: { totalCount: "many" },
              issues: {
                nodes: [
                  {
                    createdAt: { at: "now" },
                    author: { id: "person-1" },
                    comments: {
                      nodes: [
                        { createdAt: "2026-01-02T00:00:00Z", author: { id: "person-2" } },
                      ],
                    },
                  },
                  {
                    createdAt: "2026-01-02T00:00:00Z",
                    author: { id: "person-1" },
                    comments: {
                      nodes: [
                        { createdAt: "bad-date", author: { id: "person-2" } },
                      ],
                    },
                  },
                ],
              },
              pullRequests: { nodes: "none" },
            },
          },
        },
      },
      transform: {
        license_ref: () => ({ path: "LICENSE", license: { spdx_id: null } }),
      },
    });

    const result = await readGitHub(example.project, optionsFor(fetch));

    expect(result.created_at).toBeNull();
    expect(result.pushed_at).toBeNull();
    expect(result.archived).toBeNull();
    expect(result.stars).toBeNull();
    expect(result.default_branch).toBeNull();

    expect(result.releases).toEqual([
      { tag: null, date: null, prerelease: null },
      { tag: "v1.0.0", date: "2026-01-02T03:04:05Z", prerelease: null },
    ]);
    expect(result.releases_total).toBe(2);
    expect(result.spdx_id).toBeNull();
    expect(result.has_license_file).toBe(true);
    expect(result.license_changes?.[0]?.spdx_id).toBeNull();
    expect(result.issue_answer_days).toEqual([null, null]);
    expect(result.pr_answer_days).toBeNull();
    expect(result.has_docs).toBe(true);
  });

  it("gives null for missing sources while the other facts stay", async () => {
    const { fetch } = makeFetch({
      status: { repo: 500, releases: 500, community: 404 },
      body: { releases: undefined },
    });

    const result = await readGitHub(example.project, optionsFor(fetch));

    expect(result.created_at).toBeNull();
    expect(result.pushed_at).toBeNull();
    expect(result.archived).toBeNull();
    expect(result.stars).toBeNull();
    expect(result.default_branch).toBeNull();
    expect(result.releases).toBeNull();
    expect(result.releases_total).toBe(454);
    expect(result.spdx_id).toBe("NOASSERTION");
    expect(result.license_changes).toHaveLength(4);
    expect(result.active_maintainers_90d).toBe(6);
    expect(result.top_maintainer_share).toBeCloseTo(0.525, 10);
    expect(result.issue_answer_days).toHaveLength(5);
    expect(result.has_readme).toBe(true);
    expect(result.has_docs).toBe(true);
  });

  it("takes the release total from the list when GraphQL fails", async () => {
    const { fetch } = makeFetch({
      status: { graphql: 500 },
    });

    const result = await readGitHub(example.project, optionsFor(fetch));

    expect(result.issue_answer_days).toBeNull();
    expect(result.pr_answer_days).toBeNull();
    expect(result.releases_total).toBe(5);
    expect(result.releases).toHaveLength(5);
    expect(result.active_maintainers_90d).toBe(6);
  });

  it("keeps commits and license history apart from each other", async () => {
    const { fetch } = makeFetch({
      status: { commits_90: 500, commits_license: 500, license: 500 },
    });

    const result = await readGitHub(example.project, optionsFor(fetch));

    expect(result.active_maintainers_90d).toBeNull();
    expect(result.top_maintainer_share).toBeCloseTo(0.525, 10);
    expect(result.license_changes).toBeNull();
    expect(result.spdx_id).toBeNull();
    expect(result.has_license_file).toBe(true);
    expect(result.releases_total).toBe(454);
  });

  it("reads GitHub through the limits in options and settings", async () => {
    const { fetch, calls } = makeFetch();
    const result = await readGitHub(
      example.project,
      optionsFor(fetch, {
        releasesLimit: 2,
        settings: {
          licenseChangesLimit: 1,
          licenseWindowYears: 10,
          issuesLimit: 2,
          pullRequestsLimit: 1,
          maintainersDays: 30,
          shareDays: 60,
          commentsLimit: 5,
        },
      }),
    );

    expect(result.releases).toHaveLength(2);
    expect(result.releases_total).toBe(454);
    expect(result.issue_answer_days).toHaveLength(2);
    expect(result.pr_answer_days).toHaveLength(1);
    expect(result.license_changes).toBeNull();

    const releasesCall = calls.find((call) =>
      call.address.includes("/releases?"),
    );
    expect(releasesCall?.address).toContain("per_page=2");
    const licenseCall = calls.find((call) =>
      call.address.includes("/commits?path=LICENSE"),
    );
    expect(licenseCall?.address).toContain("per_page=2");
    expect(licenseCall?.address).toContain("since=2017-01-01");
    const maintainersCall = calls.find((call) => {
      if (!call.address.includes("/commits?since=")) return false;
      const since = Date.parse(urlOf(call.address).searchParams.get("since") ?? "");
      return since >= NOW - 40 * DAY_MS;
    });
    expect(maintainersCall?.address).toContain("per_page=100");
    expect(maintainersCall?.address).toContain("page=1");
  });

  it("reads a baseline and uses a separate newest commit for quiet projects", async () => {
    const old = { sha: "old", commit: { committer: { date: "2020-01-01T00:00:00Z" } } };
    const { fetch, calls } = makeFetch({ body: { commits_before: [old], commits_90: [], commits_1y: [], commits_latest: [old], license_ref: { license: { spdx_id: "MIT" } } } });
    const result = await readGitHub(example.project, optionsFor(fetch));
    expect(result.last_commit_at).toBe("2020-01-01T00:00:00Z");
    expect(result.license_changes?.at(-1)).toEqual({ date: "2020-01-01T00:00:00Z", spdx_id: "MIT", before_period: true });
    expect(calls.some(c => c.address.includes("/commits?per_page=1"))).toBe(true);
  });

  it("reads a license changed only before the window", async () => {
    const old = { sha: "old", commit: { committer: { date: "2020-01-01T00:00:00Z" } } };
    const { fetch } = makeFetch({ body: { commits_license: [], commits_before: [old], license_ref: { license: { spdx_id: "MIT" } } } });
    const result = await readGitHub(example.project, optionsFor(fetch));
    expect(result.license_changes).toEqual([{ date: "2020-01-01T00:00:00Z", spdx_id: "MIT", before_period: true }]);
  });

  it("keeps failed baseline and newest requests unknown", async () => {
    const { fetch } = makeFetch({ body: { commits_90: [], commits_1y: [] }, status: { commits_before: 500, commits_latest: 500 } });
    const result = await readGitHub(example.project, optionsFor(fetch));
    expect(result.last_commit_at).toBeNull();
    expect(result.license_changes).toBeNull();
  });

  it("treats a 404 license as no license and still reads the contents", async () => {
    const { fetch } = makeFetch({
      status: { license: 404 },
      body: {
        contents: [],
        github_contents: [],
        docs_contents: [],
      },
      transform: {
        community: () => ({ files: { readme: null, contributing: null, license: null } }),
      },
    });

    const result = await readGitHub(example.project, optionsFor(fetch));

    expect(result.spdx_id).toBeNull();
    expect(result.has_license_file).toBe(false);
    expect(result.license_changes).toEqual([]);
  });
});
