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

describe("vulnerability pagination and unreadable entries", () => {
  const cisa = { ok: true as const, value: [], read_at: "now" };
  const bodyOf = (init: unknown) => JSON.parse((init as typeof init & { body: string }).body);
  const request = (id: string) => ({ id, aliases: [], published: "2026-01-01T00:00:00Z", database_specific: { severity: "LOW" } });

  it("reads one page with the unchanged request body", async () => {
    const bodies: unknown[] = [];
    const fetch: FetchLike = async (_address, init) => {
      bodies.push(bodyOf(init));
      return reply({ vulns: [request("GHSA-one")] });
    };
    const result = await readVulnerabilities([pkg], { fetch, clock, cisa });
    expect(bodies).toEqual([{ package: { ecosystem: "npm", name: "lodash" }, version: "4.17.20" }]);
    expect(result.failures).toEqual([]);
    expect(result.vulnerabilities.map(v => v.id)).toEqual(["GHSA-one"]);
  });

  it("reads a second page with the next_page_token as page_token", async () => {
    const bodies: unknown[] = [];
    const fetch: FetchLike = async (_address, init) => {
      const body = bodyOf(init);
      bodies.push(body);
      return bodies.length === 1
        ? reply({ vulns: [request("GHSA-one")], next_page_token: "page-2" })
        : reply({ vulns: [request("GHSA-two")] });
    };
    const result = await readVulnerabilities([pkg], { fetch, clock, cisa });
    expect(bodies).toEqual([
      { package: { ecosystem: "npm", name: "lodash" }, version: "4.17.20" },
      { package: { ecosystem: "npm", name: "lodash" }, version: "4.17.20", page_token: "page-2" },
    ]);
    expect(result.failures).toEqual([]);
    expect(result.vulnerabilities.map(v => v.id)).toEqual(["GHSA-one", "GHSA-two"]);
  });

  it("keeps the first page and names a failed second page", async () => {
    let calls = 0;
    const fetch: FetchLike = async () => {
      calls += 1;
      return calls === 1 ? reply({ vulns: [request("GHSA-one")], next_page_token: "page-2" }) : { status: 500 };
    };
    const result = await readVulnerabilities([pkg], { fetch, clock, cisa, maxTries: 1 });
    expect(result.vulnerabilities.map(v => v.id)).toEqual(["GHSA-one"]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toMatchObject({ package: pkg, reason: "http 500" });
  });

  it("stops at the page setting and names the package", async () => {
    let calls = 0;
    const fetch: FetchLike = async () => {
      calls += 1;
      return reply({ vulns: [request(`GHSA-${calls}`)], next_page_token: `page-${calls + 1}` });
    };
    const result = await readVulnerabilities([pkg], { fetch, clock, cisa, maxPages: 2 });
    expect(calls).toBe(2);
    expect(result.vulnerabilities.map(v => v.id)).toEqual(["GHSA-1", "GHSA-2"]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toMatchObject({ package: pkg, reason: "too many pages" });
  });

  it("reads the page setting from settings too", async () => {
    let calls = 0;
    const fetch: FetchLike = async () => {
      calls += 1;
      return reply({ vulns: [request("GHSA-one")], next_page_token: "page-2" });
    };
    const result = await readVulnerabilities([pkg], { fetch, clock, cisa, settings: { maxPages: 1 } });
    expect(calls).toBe(1);
    expect(result.failures[0]?.reason).toBe("too many pages");
  });

  it("counts the same vulnerability once across pages", async () => {
    let calls = 0;
    const fetch: FetchLike = async () => {
      calls += 1;
      return calls === 1
        ? reply({ vulns: [request("GHSA-same")], next_page_token: "page-2" })
        : reply({ vulns: [request("GHSA-same"), request("GHSA-other")] });
    };
    const result = await readVulnerabilities([pkg], { fetch, clock, cisa });
    expect(result.failures).toEqual([]);
    expect(result.vulnerabilities.map(v => v.id)).toEqual(["GHSA-same", "GHSA-other"]);
  });

  it("names a package with an entry that has no id and keeps what was read", async () => {
    const fetch: FetchLike = async () => reply({ vulns: [request("GHSA-ok"), { aliases: ["CVE-2026-1"] }] });
    const result = await readVulnerabilities([pkg], { fetch, clock, cisa });
    expect(result.vulnerabilities.map(v => v.id)).toEqual(["GHSA-ok"]);
    expect(result.failures).toHaveLength(1);
    expect(result.failures[0]).toMatchObject({ package: pkg, reason: "invalid OSV vulnerability" });
  });
});
