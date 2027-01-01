import { describe, expect, it } from "vitest";
import { askProjects, formatAnswers, runCommand, type AskOptions } from "./ask";
// @ts-expect-error Node is available in Vitest.
import { readFileSync } from "node:fs";

const example = (name: string) => JSON.parse(readFileSync(`packages/sources/src/examples/${name}.json`, "utf8"));
const github = example("github"), deps = example("depsDev"), scorecard = example("scorecard"), vulnerabilities = example("vulnerabilities");
const at = "2026-12-30T22:55:00.000Z";
function setup(fail = "") {
  const calls: Array<{ address: string; headers: Record<string, string> }> = [];
  const options: AskOptions = { clock: () => Date.parse(at), token: "secret-token", read: { maxTries: 1 }, fetch: async (address, init) => {
    calls.push({ address, headers: init.headers });
    if (address.includes(fail) && fail !== "") return { status: fail === "/repos/missing/repo" ? 404 : 500 };
    let body: unknown = {};
    const path = address.split("?")[0]!;
    if (address.includes("cisa.gov")) body = { vulnerabilities: [] };
    else if (address.includes("scorecard.dev")) body = scorecard;
    else if (address.includes("deps.dev")) body = deps.project;
    else if (address.includes("osv.dev")) body = vulnerabilities;
    else if (path.endsWith("/graphql")) body = github.graphql;
    else if (path.endsWith("/releases")) body = github.releases;
    else if (path.endsWith("/community/profile")) body = github.community_profile;
    else if (path.endsWith("/contents/.github")) body = github.github_contents;
    else if (path.endsWith("/contents/docs")) body = github.docs_contents;
    else if (path.endsWith("/contents")) body = github.contents;
    else if (path.endsWith("/license")) body = github.license;
    else if (path.endsWith("/commits")) body = [];
    else body = github.repo;
    return { status: 200, json: async () => body };
  } };
  return { options, calls };
}

describe("ask", () => {
  it("shows coverage beside incomplete answers, including when there is no number", async () => {
    const { options } = setup();
    const answer = (await askProjects(["hashicorp/terraform"], options))[0]![3]!;
    const partial = { ...answer, number: 100, known_share: 0.55 };
    expect(formatAnswers([[partial]], true)).toContain("upkeep: 100, from 55% of what we look at");
    expect(formatAnswers([[{ ...partial, known_share: 1 }]], true)).toContain("upkeep: 100\nReasons:");
    expect(formatAnswers([[{ ...partial, number: null, known_share: 0.25 }]], true)).toContain("upkeep: not enough known, from 25% of what we look at");
  });
  it("reads saved examples once and shows independent answers with credit", async () => {
    const { options, calls } = setup();
    const result = await runCommand(["hashicorp/terraform"], options);
    expect(result.code).toBe(0);
    for (const name of ["score", "security", "license", "upkeep"]) expect(result.stdout).toContain(`${name}:`);
    expect(result.stdout).toContain("Sources:");
    expect(result.stdout).toContain("CC BY 4.0");
    expect(result.stdout).not.toContain(options.token);
    expect(calls.filter(c => c.address === "https://api.github.com/repos/hashicorp/terraform")).toHaveLength(1);
    expect(calls.filter(c => c.address.includes("cisa.gov"))).toHaveLength(1);
    expect(calls.filter(c => c.address.includes("deps.dev")).map(c => c.address)).toEqual(["https://api.deps.dev/v3alpha/projects/github.com%2Fhashicorp%2Fterraform:packageversions"]);
    expect(calls.filter(c => !c.address.includes("api.github.com")).every(c => !c.headers.authorization)).toBe(true);
  });
  it("preserves missing facts when a source fails", async () => {
    const { options } = setup("scorecard.dev");
    const answers = await askProjects(["hashicorp/terraform"], options);
    expect(answers[0]?.[1]?.missing).toContain("scorecard");
    expect(answers[0]?.[0]?.number).not.toBeNull();
  });
  it("does not include dependents in the score when deps.dev is unavailable", async () => {
    const { options } = setup("deps.dev");
    const answers = await askProjects(["hashicorp/terraform"], options);
    const score = answers[0]![0]!;
    expect(score.formula_version).toBe("2");
    expect(score.facts.some(fact => fact.id === "dependents")).toBe(false);
    expect(score.missing).not.toContain("dependents");
    expect(score.reasons.some(reason => reason.id === "dependents" || reason.fact_ids.includes("dependents"))).toBe(false);
    expect(score.number).not.toBeNull();
  });
  it("rejects invalid and unknown projects", async () => {
    expect((await runCommand(["bad name"], setup().options)).code).toBe(1);
    const result = await runCommand(["missing/repo"], setup("/repos/missing/repo").options);
    expect(result).toEqual({ code: 1, stdout: "", stderr: "Project not found or not accessible on GitHub." });
  });
  it("prints parseable JSON and warns without a token", async () => {
    const { options } = setup(); delete options.token;
    const result = await runCommand(["--json", "hashicorp/terraform"], options);
    expect(JSON.parse(result.stdout).map((a: { module: string }) => a.module)).toEqual(["score", "security", "license", "upkeep"]);
    expect(result.stderr).toContain("GITHUB_TOKEN");
  });
  it("shares CISA across projects and enforces configurable limits", async () => {
    const { options, calls } = setup();
    expect(await askProjects(["one/repo", "two/repo"], options)).toHaveLength(2);
    expect(calls.filter(c => c.address.includes("cisa.gov"))).toHaveLength(1);
    expect((await runCommand(["one/repo", "two/repo"], { ...options, maxProjects: 1 })).code).toBe(1);
  });
});
