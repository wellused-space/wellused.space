import { describe, expect, it } from "vitest";
import { DEFAULT_CISA_URL, DEFAULT_OSV_URL, readCisa, readVulnerabilities } from "./vulnerabilities";
import type { FetchLike } from "./reader";
// @ts-expect-error Node is available in Vitest, but not Workers types.
import { readFileSync } from "node:fs";

const example = JSON.parse(readFileSync("packages/sources/src/examples/vulnerabilities.json", "utf8"));
const pkg = { system: "NPM", name: "lodash", version: "4.17.20" };
const clock = () => Date.parse("2026-05-01T00:00:00Z");
const reply = (value: unknown) => ({ status: 200, text: async () => JSON.stringify(value) });

describe("vulnerability sources", () => {
  it("reads the CISA feed once and POSTs the version to OSV", async () => {
    const calls: Array<{ address: string; init: unknown }> = [];
    const fetch: FetchLike = async (address, init) => {
      calls.push({ address, init });
      return reply(address === DEFAULT_CISA_URL ? { vulnerabilities: [{ cveID: "CVE-2021-23337" }] } : example);
    };
    const cisa = await readCisa({ fetch, clock });
    const result = await readVulnerabilities([pkg, pkg], { fetch, clock, cisa });
    expect(calls.filter((call) => call.address === DEFAULT_CISA_URL)).toHaveLength(1);
    expect(calls[1]).toMatchObject({ address: DEFAULT_OSV_URL, init: { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ package: { ecosystem: "npm", name: "lodash" }, version: "4.17.20" }) } });
    expect(result.vulnerabilities).toHaveLength(example.vulns.length);
    expect(result.vulnerabilities.find((v) => v.id === "GHSA-35jh-r3h4-6jhm")).toEqual({ id: "GHSA-35jh-r3h4-6jhm", cves: ["CVE-2021-23337"], severity: "high", reported_at: "2021-05-06T16:05:51Z", fixed_at: null, exploited: true });
  });
  it("isolates failed requests, unsupported systems, missing and wrong fields", async () => {
    const fetch: FetchLike = async (_address, init) => {
      const data = JSON.parse((init as typeof init & { body: string }).body);
      if (data.package.name === "bad") return { status: 500 };
      return reply({ vulns: [{ id: "GHSA-test", aliases: 3, published: {}, database_specific: { severity: 9 } }] });
    };
    const cisa = { ok: true as const, value: [], read_at: "now" };
    const result = await readVulnerabilities([{ ...pkg, name: "bad" }, pkg, { ...pkg, system: "unknown" }], { fetch, clock, cisa, maxTries: 1 });
    expect(result.failures[0]?.reason).toBe("http 500");
    expect(result.unsupported[0]?.system).toBe("unknown");
    expect(result.vulnerabilities).toEqual([{ id: "GHSA-test", cves: null, severity: null, reported_at: null, fixed_at: null, exploited: null }]);
  });
  it("keeps failed CISA distinct from a negative match and handles empty OSV results", async () => {
    const cisa = await readCisa({ fetch: async () => ({ status: 500 }), clock, maxTries: 1 });
    const result = await readVulnerabilities([pkg], { fetch: async () => reply({}), clock, cisa });
    expect(cisa.ok).toBe(false);
    expect(result.vulnerabilities).toEqual([]);
    expect(result.cisa).toEqual(cisa);
  });
});
