import { describe, expect, it } from "vitest";
import { readDepsDev, type DepsDevOptions } from "./depsDev";
// @ts-expect-error Node built-in is available in Vitest but not Workers types.
import { readFileSync } from "node:fs";

// Saved with curl from the deps.dev v3alpha project and dependents endpoints
// for github.com/expressjs/express. Generated data © Google LLC, CC BY 4.0.
const example = JSON.parse(readFileSync("packages/sources/src/examples/depsDev.json", "utf8"));
const project = { owner: "expressjs", name: "express" };
const key = (name: string, version: unknown) => ({ relationType: "SOURCE_REPO", versionKey: { system: "NPM", name, version } });
function fake(projectAnswer: unknown, counts: Record<string, unknown> = {}, extra: Partial<DepsDevOptions> = {}) {
  const calls: string[] = [];
  const options: DepsDevOptions = {
    maxTries: 1,
    fetch: async address => {
      calls.push(address);
      if (address.includes(":packageversions")) return { status: 200, json: async () => projectAnswer };
      const name = decodeURIComponent(address.split("/packages/")[1]?.split("/")[0] ?? "");
      const body = counts[name];
      if (body instanceof Error) throw body;
      return { status: 200, json: async () => body ?? {} };
    },
    ...extra,
  };
  return { options, calls };
}
describe("readDepsDev", () => {
  it("reads the saved project and count, and respects the request budget", async () => {
    const { options, calls } = fake(example.project, { express: example.dependents }, { maxRequests: 2 });
    const result = await readDepsDev(project, options);
    expect(calls[0]).toContain('github.com%2Fexpressjs%2Fexpress:packageversions');
    expect(calls[1]).toContain('/packages/express/versions/5.3.0:dependents');
    expect(calls).toHaveLength(2);
    expect(result.packages?.[0]).toMatchObject({ name: "express", version: "5.3.0", dependents: example.dependents.dependentCount });
    expect(result.complete).toBe(false);
  });
  it("sorts by counts, chooses stable versions, and applies the configured limit", async () => {
    const versions = [key("a", "1.9.0"), key("a", "1.10.0"), key("a", "2.0.0-rc.1"), key("b", "1.0.0"), key("c", "1.0.0")];
    const { options } = fake({ versions }, { a: { dependentCount: 2 }, b: { dependentCount: 8 }, c: { dependentCount: 4 } }, { settings: { packagesLimit: 2 } });
    const result = await readDepsDev(project, options);
    expect(result.packages?.map(p => [p.name, p.version, p.dependents])).toEqual([["b", "1.0.0", 8], ["c", "1.0.0", 4]]);
    expect(result.max_dependents).toBe(8);
    expect(result.complete).toBe(true);
  });
  it("keeps other packages when one request fails and another count is the wrong kind", async () => {
    const { options } = fake({ versions: [key("a", "1.0.0"), key("b", "1.0.0"), key("c", "1.0.0")] }, { a: new Error("offline"), b: { dependentCount: "4" }, c: { dependentCount: 3 } });
    const result = await readDepsDev(project, options);
    expect(result.packages?.map(p => [p.name, p.dependents, p.reason])).toEqual([["c", 3, null], ["a", null, "lost connection"], ["b", null, "missing dependent count"]]);
    expect(result.max_dependents).toBe(3);
    expect(result.complete).toBe(false);
  });
  it("reports a missing list and a failed project request", async () => {
    const { options } = fake({ versions: "wrong" });
    expect((await readDepsDev(project, options)).packages).toBeNull();
    const failed = fake({}, {}, { fetch: async () => { throw new Error("offline"); } });
    expect(await readDepsDev(project, failed.options)).toMatchObject({ packages: null, reason: "lost connection" });
  });
  it("counts retries against the request budget", async () => {
    let calls = 0;
    const { options } = fake({}, {}, { maxRequests: 2, maxTries: 5, fetch: async () => { calls++; throw new Error("offline"); } });
    await readDepsDev(project, options);
    expect(calls).toBe(2);
  });
});
