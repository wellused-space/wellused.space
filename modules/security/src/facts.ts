import type { Fact, ProjectRef } from "@wellused/contract";
import type { GitHubData } from "../../../packages/sources/src/github";
import type { ScorecardResult } from "../../../packages/sources/src/scorecard";
import type { DepsDevData } from "../../../packages/sources/src/depsDev";
import type { VulnerabilityPackage, VulnerabilityResult } from "../../../packages/sources/src/vulnerabilities";

/** Timestamps must be captured by the caller when readers do not return one. */
export interface SecurityRead {
  project: ProjectRef;
  github?: { value: GitHubData; read_at: string };
  scorecard?: ScorecardResult;
  depsDev?: { value: DepsDevData; read_at: string };
  vulnerabilities?: { value: VulnerabilityResult; read_at: string; packages: VulnerabilityPackage[] };
}

export interface SecurityFactsOptions {
  minKnownFixes?: number;
  githubApiBaseUrl?: string;
  scorecardBaseUrl?: string;
  depsDevBaseUrl?: string;
  osvUrl?: string;
  cisaUrl?: string;
}

export const DEFAULT_SECURITY_FACTS_OPTIONS = Object.freeze({
  minKnownFixes: 3,
  githubApiBaseUrl: "https://api.github.com",
  scorecardBaseUrl: "https://api.scorecard.dev/projects",
  depsDevBaseUrl: "https://api.deps.dev/v3alpha",
  osvUrl: "https://api.osv.dev/v1/query",
  cisaUrl: "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json",
});

const DAY_MS = 24 * 60 * 60 * 1000;
const key = (p: VulnerabilityPackage) => JSON.stringify([p.system.toUpperCase(), p.name, p.version]);

/** Derive facts only from already-read data; no clock or network is accessed. */
export function securityFacts(read: SecurityRead, as_of: string, options: SecurityFactsOptions = {}): Fact[] {
  const settings = { ...DEFAULT_SECURITY_FACTS_OPTIONS, ...options };
  const parts = [read.project.host, read.project.owner, read.project.name].map(encodeURIComponent);
  const repo = `${settings.githubApiBaseUrl.replace(/\/+$/, "")}/repos/${parts[1]}/${parts[2]}`;
  const scoreUrl = `${settings.scorecardBaseUrl.replace(/\/+$/, "")}/${parts.join("/")}`;
  const result = read.vulnerabilities?.value;
  const depsDev = read.depsDev?.value;
  const packages = depsDev?.packages;
  const packagesLookedAt = packages?.length ?? 0;
  const packagesComplete = depsDev?.complete === true;
  const depsDevUrl = `${settings.depsDevBaseUrl.replace(/\/+$/, "")}/projects/${encodeURIComponent(parts.join("/"))}:packageversions`;
  const queried = new Set(read.vulnerabilities?.packages.map(key) ?? []);
  const complete = packages != null && packages.length > 0 && result !== undefined &&
    result.failures.length === 0 && result.unsupported.length === 0 &&
    packages.every(p => p.system !== null && p.name !== null && p.version !== null && queried.has(key({ system: p.system, name: p.name, version: p.version }))) &&
    queried.size === new Set(packages.map(p => key({ system: p.system!, name: p.name!, version: p.version! }))).size;
  const vulnerabilities = result?.vulnerabilities ?? [];
  const count = (severity: "critical" | "high" | "other") => complete
    ? vulnerabilities.filter(v => severity === "other" ? v.severity !== "critical" && v.severity !== "high" : v.severity === severity).length
    : null;
  const exploited = complete && result?.cisa.ok && vulnerabilities.every(v => v.exploited !== null)
    ? vulnerabilities.filter(v => v.exploited === true).length : null;
  const durations = complete ? vulnerabilities.flatMap(v => {
    if (v.reported_at === null || v.fixed_at === null) return [];
    const start = Date.parse(v.reported_at), end = Date.parse(v.fixed_at), cutoff = Date.parse(as_of);
    return Number.isFinite(start) && Number.isFinite(end) && Number.isFinite(cutoff) && end >= start && end <= cutoff ? [(end - start) / DAY_MS] : [];
  }).sort((a, b) => a - b) : [];
  const middle = Math.floor(durations.length / 2);
  const median = durations.length >= Math.max(1, Math.ceil(settings.minKnownFixes))
    ? durations.length % 2 ? durations[middle]! : (durations[middle - 1]! + durations[middle]!) / 2 : null;
  const fact = (id: string, value: Fact["value"], source: string, url: string, read_at: string): Fact => ({ id, value, source, url, read_at });
  const osvAt = read.vulnerabilities?.read_at ?? as_of;
  const osvSource = result?.failures.length ? `OSV: ${result.failures.map(f => f.reason).join(", ")}` : "OSV";
  return [
    fact("scorecard", read.scorecard?.ok ? read.scorecard.value.score : null, read.scorecard && !read.scorecard.ok ? `OpenSSF Scorecard: ${read.scorecard.reason}` : "OpenSSF Scorecard", scoreUrl, read.scorecard?.read_at ?? as_of),
    fact("open_critical", count("critical"), osvSource, settings.osvUrl, osvAt),
    fact("open_high", count("high"), osvSource, settings.osvUrl, osvAt),
    fact("open_other", count("other"), osvSource, settings.osvUrl, osvAt),
    fact("exploited", exploited, result && !result.cisa.ok ? `OSV and CISA: ${result.cisa.reason}` : "OSV and CISA", settings.cisaUrl, result?.cisa.read_at ?? as_of),
    fact("median_fix_days", median, osvSource, settings.osvUrl, osvAt),
    fact("has_security_policy", read.github?.value.has_security_policy ?? null, "GitHub", `${repo}/contents`, read.github?.read_at ?? as_of),
    fact("packages_looked_at", packagesLookedAt, "deps.dev", depsDevUrl, read.depsDev?.read_at ?? as_of),
    fact("packages_complete", packagesComplete, "deps.dev", depsDevUrl, read.depsDev?.read_at ?? as_of),
  ];
}
