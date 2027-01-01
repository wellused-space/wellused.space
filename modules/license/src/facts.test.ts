import { describe, expect, it } from "vitest";
import { licenseAnswer, licenseFacts } from "./index";
import { readGitHub } from "../../../packages/sources/src/github";
import type { LicenseRead } from "./facts";
// @ts-expect-error Node is available in Vitest.
import { readFileSync } from "node:fs";

const saved = JSON.parse(readFileSync("packages/sources/src/examples/github.json", "utf8"));
const at = saved.captured_at as string;
const project = saved.project as { host: "github.com"; owner: string; name: string };
const response = (value: unknown) => ({ status: 200, json: async () => value });
async function example(): Promise<LicenseRead> {
  const value = await readGitHub(project, { clock: () => Date.parse(at), fetch: async address => {
    if (address.includes("/license?ref=")) return response(saved.licenses_at[decodeURIComponent(address.split("ref=")[1]!)]);
    if (address.includes("/commits?path=")) return response(address.includes("&until=") ? [] : saved.license_history_commits);
    if (address.endsWith("/license")) return response(saved.license);
    if (address.endsWith("/contents")) return response(saved.contents);
    if (address.endsWith("/contents/.github")) return response(saved.github_contents);
    if (address.endsWith("/contents/docs")) return response(saved.docs_contents);
    if (address.endsWith("/community/profile")) return response(saved.community_profile);
    return response({});
  } });
  return { project, github: { value, read_at: at } };
}
const values = (read: LicenseRead) => Object.fromEntries(licenseFacts(read, at).map(f => [f.id, f.value]));

describe("licenseFacts", () => {
  it("uses the saved GitHub example and preserves unknown history", async () => {
    const read = await example();
    const facts = licenseFacts(read, at);
    expect(values(read)).toMatchObject({ has_license_file: true, spdx_id: "NOASSERTION", osi_approved: null, copyleft: null, license_changes_5y: null });
    expect(facts.every(f => f.url?.startsWith("https://api.github.com/") && f.read_at === at)).toBe(true);
    expect(licenseAnswer(project, facts, at).number).toBeNull();
  });
  it("keeps failed sources unknown and carries the reason", () => {
    const facts = licenseFacts({ project, github: { ok: false, reason: "offline", read_at: at } }, at, { githubApiBaseUrl: "https://example.org" });
    expect(facts.every(f => f.value === null && f.source === "GitHub: offline" && f.url?.startsWith("https://example.org/"))).toBe(true);
  });
  it("counts SPDX changes rather than file edits and detects tighter terms", async () => {
    const read = await example();
    if (!read.github || !("value" in read.github)) throw new Error("missing GitHub");
    const data = read.github.value;
    data.spdx_id = "BUSL-1.1";
    data.license_changes = [
      { date: "2026-01-01T00:00:00Z", spdx_id: "BUSL-1.1" },
      { date: "2024-01-01T00:00:00Z", spdx_id: "BUSL-1.1" },
      { date: "2021-01-01T00:00:00Z", spdx_id: "MPL-2.0", before_period: true },
    ];
    expect(values(read)).toMatchObject({ osi_approved: false, copyleft: null, license_changes_5y: 1, last_change_restrictive: true });
    data.license_changes[1]!.spdx_id = "GPL-3.0-only";
    data.spdx_id = "GPL-3.0-only";
    data.license_changes[0]!.spdx_id = "GPL-3.0-only";
    expect(values(read)).toMatchObject({ copyleft: "strong", license_changes_5y: 1, last_change_restrictive: true });
    data.license_changes[1]!.spdx_id = null;
    expect(values(read).license_changes_5y).toBeNull();
    data.license_changes = [];
    expect(values(read)).toMatchObject({ license_changes_5y: 0, last_change_restrictive: null });
    data.spdx_id = "MIT";
    expect(licenseAnswer(project, licenseFacts(read, at), at).number).not.toBeNull();
    data.spdx_id = "unknown-id";
    expect(values(read)).toMatchObject({ osi_approved: null, copyleft: null });
  });
  it("handles old baselines, first licenses, and incomplete histories", async () => {
    const read = await example();
    if (!read.github || !("value" in read.github)) throw new Error("missing GitHub");
    const data = read.github.value;
    data.license_changes = [{ date: "2020-01-01T00:00:00Z", spdx_id: "MIT", before_period: true }];
    expect(values(read).license_changes_5y).toBe(0);
    data.license_changes = [
      { date: "2023-01-01T00:00:00Z", spdx_id: "MIT" },
      { date: "2024-01-01T00:00:00Z", spdx_id: "MIT" },
      { date: null, spdx_id: null, before_period: true },
    ];
    expect(values(read).license_changes_5y).toBe(0);
    data.license_changes.unshift({ date: "2025-01-01T00:00:00Z", spdx_id: "GPL-3.0-only" });
    expect(values(read)).toMatchObject({ license_changes_5y: 1, last_change_restrictive: true });
    data.license_changes.pop();
    expect(values(read).license_changes_5y).toBeNull();
    data.license_changes = null;
    expect(values(read).license_changes_5y).toBeNull();
  });

});
