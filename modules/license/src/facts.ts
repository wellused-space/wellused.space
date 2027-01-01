import type { Fact, ProjectRef } from "@wellused/contract";
import type { GitHubData } from "../../../packages/sources/src/github";

export interface LicenseRead {
  project: ProjectRef;
  github?: { value: GitHubData; read_at: string } | { ok: false; reason: string; read_at: string };
}

export interface LicenseFactsOptions {
  githubApiBaseUrl?: string;
  licenseYears?: number;
  licenseChangesLimit?: number;
}

export const DEFAULT_LICENSE_FACTS_OPTIONS = Object.freeze({
  githubApiBaseUrl: "https://api.github.com",
  licenseYears: 5,
  licenseChangesLimit: 10,
});

type Copyleft = "none" | "weak" | "strong" | "network";
type License = { osi: boolean; copyleft: Copyleft | null };
// Source-available licenses are not OSI approved; their terms are not
// necessarily comparable to the open-source copyleft categories.
const LICENSES: Readonly<Record<string, License>> = Object.freeze({
  MIT: { osi: true, copyleft: "none" },
  "Apache-2.0": { osi: true, copyleft: "none" },
  "BSD-2-Clause": { osi: true, copyleft: "none" },
  "BSD-3-Clause": { osi: true, copyleft: "none" },
  ISC: { osi: true, copyleft: "none" },
  Unlicense: { osi: true, copyleft: "none" },
  "0BSD": { osi: true, copyleft: "none" },
  "MPL-2.0": { osi: true, copyleft: "weak" },
  "EPL-2.0": { osi: true, copyleft: "weak" },
  "LGPL-2.1-only": { osi: true, copyleft: "weak" },
  "LGPL-2.1-or-later": { osi: true, copyleft: "weak" },
  "LGPL-3.0-only": { osi: true, copyleft: "weak" },
  "LGPL-3.0-or-later": { osi: true, copyleft: "weak" },
  "GPL-2.0-only": { osi: true, copyleft: "strong" },
  "GPL-2.0-or-later": { osi: true, copyleft: "strong" },
  "GPL-3.0-only": { osi: true, copyleft: "strong" },
  "GPL-3.0-or-later": { osi: true, copyleft: "strong" },
  "AGPL-3.0-only": { osi: true, copyleft: "network" },
  "AGPL-3.0-or-later": { osi: true, copyleft: "network" },
  "BUSL-1.1": { osi: false, copyleft: null },
  "SSPL-1.0": { osi: false, copyleft: "network" },
  "Elastic-2.0": { osi: false, copyleft: null },
});
const ranks: Record<Copyleft, number> = { none: 0, weak: 1, strong: 2, network: 3 };
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;
const usableId = (id: string | null): id is string =>
  typeof id === "string" && id.trim() !== "" && id !== "NOASSERTION";
const lookup = (id: string | null): License | undefined =>
  id !== null && Object.prototype.hasOwnProperty.call(LICENSES, id) ? LICENSES[id] : undefined;

function history(data: GitHubData | undefined, as_of: string, options: Required<LicenseFactsOptions>): { count: number | null; restrictive: boolean | null } {
  const entries = data?.license_changes;
  const end = Date.parse(as_of);
  if (!entries || !Number.isFinite(end) || !Number.isFinite(options.licenseYears) || options.licenseYears < 0 || !Number.isFinite(options.licenseChangesLimit) || options.licenseChangesLimit <= 0) return { count: null, restrictive: null };
  if (entries.length === 0) return { count: 0, restrictive: null };
  const start = end - options.licenseYears * YEAR_MS;
  const baselines = entries.filter(e => e.before_period === true);
  const changes = entries.filter(e => e.before_period !== true);
  if (baselines.length !== 1 || changes.length > options.licenseChangesLimit) return { count: null, restrictive: null };
  const baseline = baselines[0]!;
  const absent = baseline.date === null && baseline.spdx_id === null;
  if (!absent && (!usableId(baseline.spdx_id) || baseline.date === null || !Number.isFinite(Date.parse(baseline.date)) || Date.parse(baseline.date) >= start)) return { count: null, restrictive: null };
  if (changes.some(e => !usableId(e.spdx_id) || e.date === null || !Number.isFinite(Date.parse(e.date)) || Date.parse(e.date) < start || Date.parse(e.date) > end)) return { count: null, restrictive: null };
  const ordered = [...changes].sort((a, b) => Date.parse(a.date!) - Date.parse(b.date!));
  if (ordered.some((e, i) => i > 0 && Date.parse(e.date!) === Date.parse(ordered[i - 1]!.date!) && e.spdx_id !== ordered[i - 1]!.spdx_id)) return { count: null, restrictive: null };
  let count = 0;
  let last: [string, string] | null = null;
  let previous = absent ? null : baseline.spdx_id;
  for (const entry of ordered) {
    const after = entry.spdx_id!;
    // Creating the first license is not a change from an earlier license.
    if (previous !== null && previous !== after) { count++; last = [previous, after]; }
    previous = after;
  }
  if (!last) return { count, restrictive: null };
  const before = lookup(last[0]), after = lookup(last[1]);
  if (!before || !after) return { count, restrictive: null };
  if (before.osi && !after.osi) return { count, restrictive: true };
  if (before.copyleft === null || after.copyleft === null) return { count, restrictive: null };
  return { count, restrictive: ranks[after.copyleft] > ranks[before.copyleft] };
}

/** Turn already-read GitHub data into license facts without network or clock access. */
export function licenseFacts(read: LicenseRead, as_of: string, options: LicenseFactsOptions = {}): Fact[] {
  const settings = { ...DEFAULT_LICENSE_FACTS_OPTIONS, ...options };
  const github = read.github;
  const data = github && "value" in github ? github.value : undefined;
  const source = github && "ok" in github ? `GitHub: ${github.reason}` : "GitHub";
  const read_at = github?.read_at ?? as_of;
  const repo = `${settings.githubApiBaseUrl.replace(/\/+$/, "")}/repos/${encodeURIComponent(read.project.owner)}/${encodeURIComponent(read.project.name)}`;
  const id = data?.spdx_id ?? null;
  const license = lookup(id);
  const changes = history(data, as_of, settings);
  const fact = (id: string, value: Fact["value"], url: string): Fact => ({ id, value, source, url, read_at });
  return [
    fact("has_license_file", data?.has_license_file ?? null, `${repo}/contents`),
    fact("spdx_id", id, `${repo}/license`),
    fact("osi_approved", license?.osi ?? null, `${repo}/license`),
    fact("copyleft", license?.copyleft ?? null, `${repo}/license`),
    fact("license_changes_5y", changes.count, `${repo}/commits`),
    fact("last_change_restrictive", changes.restrictive, `${repo}/commits`),
  ];
}
