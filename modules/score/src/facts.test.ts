import { describe, expect, it } from "vitest";
import { readGitHub } from "../../../packages/sources/src/github";
import { readDepsDev } from "../../../packages/sources/src/depsDev";
// @ts-ignore Saved JSON is loaded by Vitest.
import githubExample from "../../../packages/sources/src/examples/github.json";
// @ts-ignore Saved JSON is loaded by Vitest.
import depsExample from "../../../packages/sources/src/examples/depsDev.json";
import { scoreAnswer, scoreFacts, type ScoreRead } from "./index";

const at = "2026-12-30T22:55:00.000Z";
const githubUrl = "https://api.github.com/repos/hashicorp/terraform";
const depsUrl = "https://api.deps.dev/v3alpha/projects/github.com%2Fexpressjs%2Fexpress:packageversions";
const project = { host: "github.com" as const, owner: "hashicorp", name: "terraform" };

async function exampleGitHub() {
  const ex = githubExample;
  return readGitHub(project, { clock: () => Date.parse(at), maxTries: 1, fetch: async address => {
    const path = address.split("?")[0]!;
    let body: unknown;
    if (path.endsWith("/graphql")) body = ex.graphql;
    else if (path.endsWith("/releases")) body = ex.releases;
    else if (path.endsWith("/community/profile")) body = ex.community_profile;
    else if (path.endsWith("/contents/.github")) body = ex.github_contents;
    else if (path.endsWith("/contents/docs")) body = ex.docs_contents;
    else if (path.endsWith("/contents")) body = ex.contents;
    else if (path.endsWith("/license")) body = ex.license;
    else if (path.endsWith("/commits")) body = [];
    else body = ex.repo;
    return { status: 200, json: async () => body };
  } });
}
async function exampleDeps() {
  return readDepsDev({ owner: "expressjs", name: "express" }, { maxTries: 1,
    fetch: async () => ({ status: 200, json: async () => depsExample.project }) });
}
const value = (facts: ReturnType<typeof scoreFacts>, id: string) => facts.find(f => f.id === id);

describe("scoreFacts", () => {
  it("adapts saved source examples (from different projects) without network access", async () => {
    const github = await exampleGitHub();
    const deps = await exampleDeps();
    const read: ScoreRead = { github: { ok: true, value: github, url: githubUrl, read_at: at }, depsDev: { ok: true, value: deps, url: depsUrl, read_at: at } };
    const facts = scoreFacts(read, at);
    expect(value(facts, "created_at")).toMatchObject({ value: "2014-03-13T22:25:48Z", source: "GitHub", url: githubUrl, read_at: at });
    expect(value(facts, "latest_version")?.value).toBe("v1.17.3");
    expect(value(facts, "has_docs")?.value).toBe(true);
    expect(value(facts, "dependents")).toBeUndefined();
  });
  it("keeps a failed source unknown without hiding the other source", async () => {
    const github = await exampleGitHub();
    const facts = scoreFacts({ github: { ok: true, value: github, url: githubUrl, read_at: at }, depsDev: { ok: false, reason: "offline", url: depsUrl, read_at: at } }, at);
    expect(value(facts, "dependents")).toBeUndefined();
    expect(value(facts, "stars")?.value).toBe(50691);
    const answer = scoreAnswer(project, facts, at);
    expect(answer.missing).not.toContain("dependents");
    expect(answer.reasons.some(reason => reason.id === "dependents" || reason.fact_ids.includes("dependents"))).toBe(false);
    expect(answer.number).not.toBeNull();
  });
  it("uses the newest dated stable release and preserves explicit zero and false", async () => {
    const github = await exampleGitHub();
    github.releases = [{ tag: "v2.0.0-rc", date: "2026-12-29", prerelease: true }, { tag: "v1.0.0", date: "2025-01-01", prerelease: false }, { tag: "v1.1.0", date: "2026-01-01", prerelease: false }];
    github.stars = 0; github.has_docs = false;
    const read: ScoreRead = { github: { ok: true, value: github, url: githubUrl, read_at: at }, depsDev: { ok: false, reason: "offline", url: depsUrl, read_at: at } };
    const facts = scoreFacts(read, at);
    expect(value(facts, "latest_version")?.value).toBe("v1.1.0");
    expect(value(facts, "stars")?.value).toBe(0);
    expect(value(facts, "has_docs")?.value).toBe(false);
    github.releases[2]!.date = null;
    expect(value(scoreFacts(read, at), "latest_version")?.value).toBeNull();
  });
  it("falls back to a known package version only when there are no releases", async () => {
    const github = await exampleGitHub();
    github.releases = []; github.releases_total = 0;
    const read: ScoreRead = { github: { ok: true, value: github, url: githubUrl, read_at: at }, depsDev: { ok: true, value: { complete: true, packages: [{ version: "1.9.0" }, { version: "1.10.0" }] }, url: depsUrl, read_at: at } };
    expect(value(scoreFacts(read, at), "latest_version")).toMatchObject({ value: "1.10.0", source: "deps.dev", url: depsUrl });
    if (read.depsDev.ok) read.depsDev.value.packages = Array.from({ length: 5 }, (_, i) => ({ version: `${i + 1}.0.0` }));
    expect(value(scoreFacts(read, at), "latest_version")?.value).toBe("5.0.0");
    if (read.depsDev.ok) read.depsDev.value.complete = false;
    expect(value(scoreFacts(read, at), "latest_version")?.value).toBeNull();
    github.releases_total = null;
    expect(value(scoreFacts(read, at), "latest_version")?.value).toBeNull();
  });
  it.each([
    ["terraform@1.2.3", "1.2.3"],
    ["@hashicorp/terraform@1.2.3", "1.2.3"],
    ["terraform-v1.2.3", "v1.2.3"],
    ["terraform-1.2.3", "1.2.3"],
    ["terraform/v1.2.3", "v1.2.3"],
    ["release-1.2.3", "1.2.3"],
    ["v1.2.3", "v1.2.3"],
    ["terraform@1.2.3-rc.1", "terraform@1.2.3-rc.1"],
    ["other text 1.2.3", "other text 1.2.3"],
    ["terraform/1.2.3", "terraform/1.2.3"],
  ])("reads release tag %s as %s", async (tag, expected) => {
    const github = await exampleGitHub();
    github.releases = [{ tag, date: "2026-01-01", prerelease: false }];
    const read: ScoreRead = { github: { ok: true, value: github, url: githubUrl, read_at: at }, depsDev: { ok: false, reason: "offline", url: depsUrl, read_at: at } };
    const facts = scoreFacts(read, at);
    expect(value(facts, "latest_version")?.value).toBe(expected);
    if (tag === "terraform@1.2.3") {
      expect(scoreAnswer(project, facts, at).reasons.find(r => r.id === "latest_version")?.text).not.toContain("has not reached");
    }
  });
  it("prefers the repository package, including names containing digits, or the newest stable release", async () => {
    const github = await exampleGitHub();
    github.releases = [
      { tag: "other@9.0.0", date: "2026-12-01", prerelease: false },
      { tag: "tool2-v1.2.3", date: "2026-01-01", prerelease: false },
      { tag: "tool2@2.0.0-rc.1", date: "2026-12-02", prerelease: true },
    ];
    const read: ScoreRead = { github: { ok: true, value: github, url: "https://api.github.com/repos/example/tool2", read_at: at }, depsDev: { ok: false, reason: "offline", url: depsUrl, read_at: at } };
    expect(value(scoreFacts(read, at), "latest_version")?.value).toBe("v1.2.3");
    read.github.url = githubUrl;
    expect(value(scoreFacts(read, at), "latest_version")?.value).toBe("9.0.0");
    read.github.url = null;
    expect(value(scoreFacts(read, at), "latest_version")?.value).toBe("9.0.0");
  });

});
