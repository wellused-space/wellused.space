import { describe, expect, it } from "vitest";
import { checkAnswer } from "@wellused/contract";
import { securityAnswer, securityFacts } from "./index";
import { readScorecard } from "../../../packages/sources/src/scorecard";
import { readDepsDev } from "../../../packages/sources/src/depsDev";
import { readGitHub } from "../../../packages/sources/src/github";
import { readVulnerabilities } from "../../../packages/sources/src/vulnerabilities";
import type { SecurityRead } from "./facts";
// @ts-expect-error Node is available in Vitest.
import { readFileSync } from "node:fs";

const example = (name: string) => JSON.parse(readFileSync(`packages/sources/src/examples/${name}.json`, "utf8"));
const at = "2026-12-30T22:55:00.000Z";
const project = { host: "github.com" as const, owner: "expressjs", name: "express" };
const clock = () => Date.parse(at);
const response = (value: unknown) => ({ status: 200, json: async () => value });

async function savedRead(): Promise<SecurityRead> {
  const github = example("github");
  const githubData = await readGitHub(project, { clock, fetch: async address => {
    if (address.endsWith("/contents")) return response(github.contents);
    if (address.endsWith("/contents/.github")) return response(github.github_contents);
    if (address.endsWith("/contents/docs")) return response(github.docs_contents);
    return response({});
  } });
  const deps = example("depsDev");
  const depsDev = await readDepsDev(project, { clock, fetch: async () => response(deps.project) });
  const scorecard = await readScorecard(project, { clock, fetch: async () => response(example("scorecard")) });
  const packages = (depsDev.packages ?? []).flatMap(p => p.system && p.name && p.version ? [{ system: p.system, name: p.name, version: p.version }] : []);
  const vulnerabilities = await readVulnerabilities(packages, { clock, fetch: async () => response(example("vulnerabilities")), cisa: { ok: true, value: [], read_at: at } });
  return { project, github: { value: githubData, read_at: at }, scorecard, depsDev: { value: depsDev, read_at: at }, vulnerabilities: { value: vulnerabilities, packages, read_at: at } };
}
const get = (read: SecurityRead, id: string) => securityFacts(read, at).find(f => f.id === id)!;

function withPackageScenario(
  read: SecurityRead,
  count: number,
  complete: boolean,
  severities: Array<"critical" | "high" | "other"> = [],
): SecurityRead {
  const packages = Array.from({ length: count }, (_, i) => ({
    system: "NPM",
    name: `package-${i}`,
    version: "1.0.0",
    reason: null,
  }));
  const queried = packages.map(({ system, name, version }) => ({ system, name, version }));
  read.depsDev = { value: { packages, reason: null, complete }, read_at: at };
  read.vulnerabilities = {
    value: {
      vulnerabilities: severities.map((severity, i) => ({
        id: `OSV-${i}`,
        cves: null,
        severity: severity === "other" ? "medium" : severity,
        reported_at: null,
        fixed_at: null,
        exploited: false,
      })),
      failures: [],
      unsupported: [],
      cisa: { ok: true, value: [], read_at: at },
    },
    packages: queried,
    read_at: at,
  };
  return read;
}

const answerText = (read: SecurityRead, id: string) =>
  securityAnswer(project, securityFacts(read, at), at).reasons.find(r => r.id === id)?.text;

describe("securityFacts", () => {
  it("uses saved source examples through the readers and produces an answer", async () => {
    const read = await savedRead();
    const facts = securityFacts(read, at);
    expect(get(read, "open_high").value).toBe(2);
    expect(get(read, "open_other").value).toBe(2);
    expect(get(read, "open_critical").value).toBe(0);
    expect(get(read, "median_fix_days").value).toBeNull();
    expect(facts.every(f => f.url && f.read_at === at)).toBe(true);
    expect(securityAnswer(project, facts, at).number).not.toBeNull();
  });
  it("preserves security facts for a saved project with fewer packages than the limit", async () => {
    const read = await savedRead();
    const versions = example("depsDev").project.versions.filter((v: { versionKey: { name: string } }) => v.versionKey.name === "express");
    const depsDev = await readDepsDev(project, { clock, fetch: async () => response({ versions }) });
    expect(depsDev.complete).toBe(true);
    expect(depsDev.packages).toHaveLength(1);
    const packages = depsDev.packages!.map(p => ({ system: p.system!, name: p.name!, version: p.version! }));
    const vulnerabilities = await readVulnerabilities(packages, { clock, fetch: async () => response(example("vulnerabilities")), cisa: { ok: true, value: [], read_at: at } });
    read.depsDev = { value: depsDev, read_at: at };
    read.vulnerabilities = { value: vulnerabilities, packages, read_at: at };
    expect(get(read, "open_high").value).toBe(2);
    expect(get(read, "open_other").value).toBe(2);
    expect(get(read, "open_critical").value).toBe(0);
  });
  it("does not turn a failed source or unqueried packages into zero", async () => {
    const read = await savedRead();
    read.scorecard = { ok: false, reason: "offline", read_at: at };
    read.vulnerabilities!.value.failures.push({ package: read.vulnerabilities!.packages[0]!, reason: "offline", read_at: at });
    expect(get(read, "scorecard")).toMatchObject({ value: null, source: "OpenSSF Scorecard: offline" });
    expect(get(read, "open_high")).toMatchObject({ value: null, source: "OSV: offline" });
    read.vulnerabilities!.value.failures = [];
    read.vulnerabilities!.packages = [];
    expect(get(read, "open_other").value).toBeNull();
  });
  it("records how many packages were looked at and keeps complete sentences unchanged", async () => {
    const read = withPackageScenario(await savedRead(), 5, true);
    const facts = securityFacts(read, at);
    expect(get(read, "packages_looked_at").value).toBe(5);
    expect(get(read, "packages_complete").value).toBe(true);
    expect(securityFacts(read, at, { depsDevBaseUrl: "https://example.org/" }).find(f => f.id === "packages_complete")?.url).toBe("https://example.org/projects/github.com%2Fexpressjs%2Fexpress:packageversions");
    const answer = securityAnswer(project, facts, at);
    expect(answer.reasons.find(r => r.id === "open_critical")?.text).toBe("No critical vulnerabilities are known in the latest version.");
    expect(answer.reasons.find(r => r.id === "open_high")?.text).toBe("No high-severity vulnerabilities are known in the latest version.");
    expect(answer.reasons.find(r => r.id === "open_other")?.text).toBe("No other vulnerabilities are known in the latest version.");
    expect(answer.missing).not.toContain("packages_looked_at");
    expect(answer.missing).not.toContain("packages_complete");
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });
  it("says how many packages were looked at when the list is incomplete", async () => {
    const read = withPackageScenario(await savedRead(), 5, false);
    const facts = securityFacts(read, at);
    expect(get(read, "packages_looked_at").value).toBe(5);
    expect(get(read, "packages_complete").value).toBe(false);
    const answer = securityAnswer(project, facts, at);
    expect(answer.reasons.find(r => r.id === "open_critical")?.text).toBe("No critical vulnerabilities are known in the 5 packages we looked at.");
    expect(answer.reasons.find(r => r.id === "open_high")?.text).toBe("No high-severity vulnerabilities are known in the 5 packages we looked at.");
    expect(answer.reasons.find(r => r.id === "open_other")?.text).toBe("No other vulnerabilities are known in the 5 packages we looked at.");
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });
  it("uses singular wording for an incomplete list of one package", async () => {
    const read = withPackageScenario(await savedRead(), 1, false);
    expect(answerText(read, "open_critical")).toBe("No critical vulnerabilities are known in the 1 package we looked at.");
    const withOne = withPackageScenario(await savedRead(), 1, false, ["critical"]);
    expect(answerText(withOne, "open_critical")).toBe("1 critical vulnerability is known in the 1 package we looked at.");
    expect(checkAnswer(securityAnswer(project, securityFacts(withOne, at), at))).toEqual({ ok: true, valid: true });
  });
  it("keeps exact sentences for zero, one and two vulnerabilities in an incomplete list", async () => {
    const none = answerText(withPackageScenario(await savedRead(), 5, false), "open_high");
    expect(none).toBe("No high-severity vulnerabilities are known in the 5 packages we looked at.");
    const one = answerText(withPackageScenario(await savedRead(), 5, false, ["critical", "high", "other"]), "open_critical");
    expect(one).toBe("1 critical vulnerability is known in the 5 packages we looked at.");
    const oneEach = withPackageScenario(await savedRead(), 5, false, ["critical", "high", "other"]);
    expect(answerText(oneEach, "open_high")).toBe("1 high-severity vulnerability is known in the 5 packages we looked at.");
    expect(answerText(oneEach, "open_other")).toBe("1 other vulnerability is known in the 5 packages we looked at.");
    expect(checkAnswer(securityAnswer(project, securityFacts(oneEach, at), at))).toEqual({ ok: true, valid: true });
    const twoEach = withPackageScenario(await savedRead(), 5, false, ["critical", "critical", "high", "high", "other", "other"]);
    expect(answerText(twoEach, "open_critical")).toBe("2 critical vulnerabilities are known in the 5 packages we looked at.");
    expect(answerText(twoEach, "open_high")).toBe("2 high-severity vulnerabilities are known in the 5 packages we looked at.");
    expect(answerText(twoEach, "open_other")).toBe("2 other vulnerabilities are known in the 5 packages we looked at.");
    expect(checkAnswer(securityAnswer(project, securityFacts(twoEach, at), at))).toEqual({ ok: true, valid: true });
  });
  it("keeps counts, points and the number when the package list is incomplete", async () => {
    const complete = securityAnswer(project, securityFacts(withPackageScenario(await savedRead(), 5, true, ["high"]), at), at);
    const incomplete = securityAnswer(project, securityFacts(withPackageScenario(await savedRead(), 5, false, ["high"]), at), at);
    expect(incomplete.number).toBe(complete.number);
    expect(incomplete.known_share).toBe(complete.known_share);
    expect(incomplete.reasons.map(r => [r.id, r.points])).toEqual(complete.reasons.map(r => [r.id, r.points]));
  });
  it("still reports missing counts when an OSV question failed", async () => {
    const read = withPackageScenario(await savedRead(), 5, false, ["high"]);
    read.vulnerabilities!.value.failures.push({ package: read.vulnerabilities!.packages[0]!, reason: "offline", read_at: at });
    const answer = securityAnswer(project, securityFacts(read, at), at);
    expect(answer.facts.find(f => f.id === "open_critical")?.value).toBeNull();
    expect(answer.facts.find(f => f.id === "open_high")?.value).toBeNull();
    expect(answer.facts.find(f => f.id === "open_other")?.value).toBeNull();
    expect(answer.facts.find(f => f.id === "packages_looked_at")?.value).toBe(5);
    expect(answer.facts.find(f => f.id === "packages_complete")?.value).toBe(false);
    expect(answer.missing).toEqual(expect.arrayContaining(["open_critical", "open_high", "open_other"]));
    expect(answer.reasons.find(r => r.id === "open_critical")?.text).toBe("The count of open critical vulnerabilities could not be read.");
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });

    const unanswered = withPackageScenario(await savedRead(), 5, false, ["high"]);
    delete unanswered.vulnerabilities;
    const unansweredAnswer = securityAnswer(project, securityFacts(unanswered, at), at);
    expect(unansweredAnswer.facts.find(f => f.id === "open_high")?.value).toBeNull();
    expect(unansweredAnswer.missing).toEqual(expect.arrayContaining(["open_critical", "open_high", "open_other"]));
    expect(checkAnswer(unansweredAnswer)).toEqual({ ok: true, valid: true });
  });
  it("handles unknown severity, missing CISA and median fix thresholds", async () => {
    const read = await savedRead();
    const result = read.vulnerabilities!.value;
    result.vulnerabilities[0]!.severity = null;
    result.cisa = { ok: false, reason: "offline", read_at: at };
    expect(get(read, "exploited").value).toBeNull();
    for (const [i, v] of result.vulnerabilities.entries()) {
      v.reported_at = "2026-01-01T00:00:00Z";
      v.fixed_at = i < 3 ? `2026-01-0${i + 2}T00:00:00Z` : null;
    }
    expect(get(read, "median_fix_days").value).toBe(2);
    expect(securityFacts(read, at, { minKnownFixes: 4, osvUrl: "https://example.org/query" }).find(f => f.id === "median_fix_days")).toMatchObject({ value: null, url: "https://example.org/query" });
    read.depsDev!.value.packages = [];
    expect(get(read, "open_other").value).toBeNull();
  });
});
