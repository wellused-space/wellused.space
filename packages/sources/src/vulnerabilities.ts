/** OSV package queries and a reusable CISA known-exploited feed. */
import { nullableDate, nullableText, readJson, type ReadJsonOptions, type ReadResult, type ReadSettings } from "./reader";

export const DEFAULT_OSV_URL = "https://api.osv.dev/v1/query";
export const DEFAULT_OSV_MAX_PAGES = 10;
export const DEFAULT_CISA_MAX_BYTES = 10_000_000;
export const DEFAULT_CISA_URL = "https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json";

export interface VulnerabilityPackage { system: string; name: string; version: string }
export type Severity = "critical" | "high" | "medium" | "low";
export interface Vulnerability {
  id: string;
  cves: string[] | null;
  severity: Severity | null;
  reported_at: string | null;
  fixed_at: string | null;
  /** Null means the CISA feed could not be read. */
  exploited: boolean | null;
}
export type CisaResult =
  | { ok: true; value: string[]; read_at: string }
  | { ok: false; reason: string; read_at: string };
export interface VulnerabilitySettings {
  /** The most OSV pages read for one package. */
  maxPages?: number;
}
export interface VulnerabilityOptions extends Omit<ReadJsonOptions, "settings">, VulnerabilitySettings {
  osvUrl?: string;
  cisa: CisaResult;
  settings?: ReadSettings & VulnerabilitySettings;
}
export interface CisaOptions extends ReadJsonOptions { cisaUrl?: string }
export interface VulnerabilityResult {
  vulnerabilities: Vulnerability[];
  failures: Array<{ package: VulnerabilityPackage; reason: string; read_at: string }>;
  unsupported: VulnerabilityPackage[];
  cisa: CisaResult;
}

const ECOSYSTEMS: Record<string, string> = {
  NPM: "npm", CARGO: "crates.io", GO: "Go", MAVEN: "Maven",
  NUGET: "NuGet", PYPI: "PyPI", RUBYGEMS: "RubyGems",
};
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const isCve = (value: string): boolean => /^CVE-\d{4}-\d{4,}$/i.test(value);

/** Read once per run and pass the result to each readVulnerabilities call. */
export async function readCisa(options: CisaOptions): Promise<CisaResult> {
  const result = await readJson(options.cisaUrl ?? DEFAULT_CISA_URL, { ...options, maxBytes: options.maxBytes ?? options.settings?.maxBytes ?? options.largestBytes ?? DEFAULT_CISA_MAX_BYTES });
  if (!result.ok) return result;
  if (!record(result.value) || !Array.isArray(result.value.vulnerabilities)) {
    return { ok: false, reason: "invalid CISA feed", read_at: result.read_at };
  }
  const ids = result.value.vulnerabilities.flatMap((entry: unknown) => {
    if (!record(entry) || typeof entry.cveID !== "string" || !isCve(entry.cveID)) return [];
    return [entry.cveID.toUpperCase()];
  });
  return { ok: true, value: [...new Set(ids)], read_at: result.read_at };
}

function severity(value: unknown): Severity | null {
  if (!record(value)) return null;
  const raw = nullableText(value.severity)?.toLowerCase();
  if (raw === "moderate") return "medium";
  return raw === "critical" || raw === "high" || raw === "medium" || raw === "low" ? raw : null;
}
function parseVulnerability(value: unknown, exploited: Set<string> | null): Vulnerability | null {
  if (!record(value) || typeof value.id !== "string" || value.id === "") return null;
  const ids = Array.isArray(value.aliases)
    ? value.aliases.filter((v: unknown): v is string => typeof v === "string" && isCve(v)).map((v: string) => v.toUpperCase())
    : null;
  if (isCve(value.id)) {
    if (ids === null) return { id: value.id, cves: [value.id.toUpperCase()], severity: severity(value.database_specific), reported_at: nullableDate(value.published), fixed_at: null, exploited: exploited === null ? null : exploited.has(value.id.toUpperCase()) };
    ids.push(value.id.toUpperCase());
  }
  const cves = ids === null ? null : [...new Set(ids)];
  return { id: value.id, cves, severity: severity(value.database_specific), reported_at: nullableDate(value.published), fixed_at: null, exploited: exploited === null || cves === null ? null : cves.some((id) => exploited.has(id)) };
}

/** Queries each supplied version; failures remain visible without hiding other results. */
export async function readVulnerabilities(packages: VulnerabilityPackage[], options: VulnerabilityOptions): Promise<VulnerabilityResult> {
  const exploited = options.cisa.ok ? new Set(options.cisa.value.map((id) => id.toUpperCase())) : null;
  const vulnerabilities: Vulnerability[] = [];
  const failures: VulnerabilityResult["failures"] = [];
  const unsupported: VulnerabilityPackage[] = [];
  const seen = new Set<string>();
  const configuredPages = options.maxPages ?? options.settings?.maxPages;
  const maxPages = typeof configuredPages === "number" && Number.isFinite(configuredPages)
    ? Math.max(1, Math.floor(configuredPages))
    : DEFAULT_OSV_MAX_PAGES;
  for (const pkg of packages) {
    const ecosystem = ECOSYSTEMS[pkg.system.toUpperCase()];
    if (!ecosystem) { unsupported.push(pkg); continue; }
    const query = { package: { ecosystem, name: pkg.name }, version: pkg.version };
    let pageToken: string | undefined;
    let failed = false;
    for (let page = 1; page <= maxPages; page += 1) {
      const body = JSON.stringify(pageToken === undefined ? query : { ...query, page_token: pageToken });
      const result: ReadResult = await readJson(options.osvUrl ?? DEFAULT_OSV_URL, {
        ...options,
        // readJson owns validation, retries, timeouts and body limits. Only the
        // outgoing request is adapted to the OSV query protocol.
        fetch: (address, init) => options.fetch(address, {
          ...init, method: "POST", headers: { ...init.headers, "content-type": "application/json" }, body,
        } as typeof init & { body: string }),
      });
      if (!result.ok) { failures.push({ package: pkg, reason: result.reason, read_at: result.read_at }); failed = true; break; }
      const next = record(result.value) ? result.value.next_page_token : undefined;
      if (!record(result.value) || (result.value.vulns !== undefined && !Array.isArray(result.value.vulns))
        || (next !== undefined && typeof next !== "string")) {
        failures.push({ package: pkg, reason: "invalid OSV response", read_at: result.read_at }); failed = true; break;
      }
      for (const entry of (result.value.vulns ?? []) as unknown[]) {
        const parsed = parseVulnerability(entry, exploited);
        if (!parsed) {
          failures.push({ package: pkg, reason: "invalid OSV vulnerability", read_at: result.read_at });
          failed = true;
          break;
        }
        if (!seen.has(parsed.id)) { seen.add(parsed.id); vulnerabilities.push(parsed); }
      }
      if (failed) break;
      if (typeof next !== "string" || next === "") break;
      if (page === maxPages) {
        failures.push({ package: pkg, reason: "too many pages", read_at: result.read_at });
        break;
      }
      pageToken = next;
    }
  }
  return { vulnerabilities, failures, unsupported, cisa: options.cisa };
}
