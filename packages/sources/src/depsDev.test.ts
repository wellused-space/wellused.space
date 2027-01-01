import { describe, expect, it } from "vitest";
import { readDepsDev, type DepsDevOptions } from "./depsDev";
// @ts-expect-error Node built-in is available in Vitest but not Workers types.
import { readFileSync } from "node:fs";

// Saved from the deps.dev v3alpha project endpoint for github.com/expressjs/express.
// Generated data © Google LLC, CC BY 4.0.
const example = JSON.parse(readFileSync("packages/sources/src/examples/depsDev.json", "utf8"));
const project = { owner: "expressjs", name: "express" };
const key = (name: string, version: unknown) => ({ relationType: "SOURCE_REPO", versionKey: { system: "NPM", name, version } });
function fake(projectAnswer: unknown, extra: Partial<DepsDevOptions> = {}) {
  const calls: string[] = [];
  const options: DepsDevOptions = {
    fetch: async address => { calls.push(address); return { status: 200, json: async () => projectAnswer }; },
    ...extra,
  };
  return { options, calls };
}
describe("readDepsDev", () => {
  it("reads the saved project with one request and puts the repository package first", async () => {
    const { options, calls } = fake(example.project);
    const result = await readDepsDev(project, options);
    expect(calls).toEqual(["https://api.deps.dev/v3alpha/projects/github.com%2Fexpressjs%2Fexpress:packageversions"]);
    expect(result.packages?.[0]).toEqual({ system: "NPM", name: "express", version: "5.3.0", reason: null });
    expect(result.complete).toBe(false);
  });
  it("orders by repository name then name, chooses stable versions, and marks omitted packages incomplete", async () => {
    const versions = [key("z", "1.0.0"), key("a", "1.9.0"), key("express", "1.0.0"), key("a", "1.10.0"), key("a", "2.0.0-rc.1")];
    const { options } = fake({ versions }, { settings: { packagesLimit: 2 } });
    const result = await readDepsDev(project, options);
    expect(result.packages?.map(p => [p.name, p.version])).toEqual([["express", "1.0.0"], ["a", "1.10.0"]]);
    expect(result.complete).toBe(false);
    const all = await readDepsDev(project, { ...options, packagesLimit: 3 });
    expect(all.packages?.map(p => p.name)).toEqual(["express", "a", "z"]);
    expect(all.complete).toBe(true);
  });
  it("marks packages without stable versions incomplete, even when omitted", async () => {
    const { options } = fake({ versions: [key("express", "1.0.0"), key("z", "2.0.0-rc.1")] });
    expect(await readDepsDev(project, options)).toMatchObject({ complete: false, packages: [{ name: "express" }, { name: "z", version: null, reason: "no known stable version" }] });
    expect((await readDepsDev(project, { ...options, packagesLimit: 1 })).complete).toBe(false);
  });
  it("marks an answer at the versions limit incomplete", async () => {
    const { options } = fake({ versions: [key("express", "1.0.0")] }, { projectVersionsLimit: 1 });
    expect((await readDepsDev(project, options)).complete).toBe(false);
  });
  it("reports a missing list and a failed project request without retries", async () => {
    expect((await readDepsDev(project, fake({ versions: "wrong" }).options)).packages).toBeNull();
    let calls = 0;
    const { options } = fake({}, { maxTries: 5, fetch: async () => { calls++; throw new Error("offline"); } });
    expect(await readDepsDev(project, options)).toMatchObject({ packages: null, reason: "lost connection", complete: false });
    expect(calls).toBe(1);
  });
});
