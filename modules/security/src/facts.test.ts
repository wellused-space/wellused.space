import { describe, expect, it } from "vitest";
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
