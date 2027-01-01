/**
 * Reads project/package mappings and dependent counts from deps.dev.
 * Generated deps.dev data © Google LLC, CC BY 4.0:
 * https://docs.deps.dev/api/ and https://creativecommons.org/licenses/by/4.0/
 * The project mapping is capped by deps.dev and this reader's request budget;
 * rankings and the maximum consequently describe only the packages examined.
 */
import { nullableNumber, nullableText, readJson, type ReadJsonOptions, type ReadSettings } from "./reader";

export interface DepsDevProject { host?: string; owner: string; name: string }
export interface DepsDevSettings { apiBaseUrl?: string; maxRequests?: number; packagesLimit?: number; projectVersionsLimit?: number }
export interface DepsDevOptions extends Omit<ReadJsonOptions, "settings">, DepsDevSettings {
  settings?: ReadSettings & DepsDevSettings;
}
export const DEFAULT_DEPS_DEV_SETTINGS = Object.freeze({
  apiBaseUrl: "https://api.deps.dev/v3alpha",
  maxRequests: 21,
  packagesLimit: 5,
  projectVersionsLimit: 1500,
});
export interface DepsDevPackage {
  system: string | null;
  name: string | null;
  version: string | null;
  dependents: number | null;
  reason: string | null;
}
export interface DepsDevData {
  packages: DepsDevPackage[] | null;
  max_dependents: number | null;
  reason: string | null;
  /** True only when every discovered package was eligible for a count request. */
  complete: boolean;
}
function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : null;
}
// Only compare versions whose stable form is unambiguous across ecosystems.
// A prerelease or an unfamiliar version is not guessed to be a stable release.
function stable(version: string | null): string[] | null {
  if (version === null) return null;
  const match = /^v?(\d+(?:\.\d+)*)(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  return match?.[1]?.split(".") ?? null;
}
function compare(a: string, b: string): number {
  const left = stable(a) ?? [];
  const right = stable(b) ?? [];
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = (left[i] ?? "0").replace(/^0+/, "") || "0";
    const y = (right[i] ?? "0").replace(/^0+/, "") || "0";
    if (x.length !== y.length) return x.length - y.length;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
function limit(value: unknown, fallback: number): number {
  const n = nullableNumber(value);
  return n === null ? fallback : Math.max(0, Math.floor(n));
}
export async function readDepsDev(project: DepsDevProject, options: DepsDevOptions): Promise<DepsDevData> {
  const defaults = DEFAULT_DEPS_DEV_SETTINGS;
  const base = (options.apiBaseUrl ?? options.settings?.apiBaseUrl ?? defaults.apiBaseUrl).replace(/\/+$/, "");
  const budget = limit(options.maxRequests ?? options.settings?.maxRequests, defaults.maxRequests);
  const keep = limit(options.packagesLimit ?? options.settings?.packagesLimit, defaults.packagesLimit);
  const projectVersionsLimit = limit(options.projectVersionsLimit ?? options.settings?.projectVersionsLimit, defaults.projectVersionsLimit);
  let requests = 0;
  // Count actual fetch attempts, including readJson retries.
  const readOptions: ReadJsonOptions = { ...options, fetch: async (address, init) => {
    if (requests >= budget) return { status: 418 };
    requests++;
    return options.fetch(address, init);
  } };
  const host = project?.host ?? "github.com";
  const parts = [host, project?.owner, project?.name];
  if (parts.some(part => typeof part !== "string" || !part || /[\s/\\?#]/.test(part))) {
    return { packages: null, max_dependents: null, reason: "invalid project", complete: false };
  }
  if (budget === 0) return { packages: null, max_dependents: null, reason: "request limit", complete: false };
  const response = await readJson(`${base}/projects/${encodeURIComponent(parts.join("/"))}:packageversions`, readOptions);
  if (!response.ok) return { packages: null, max_dependents: null, reason: response.reason, complete: false };
  const versions = record(response.value)?.versions;
  if (!Array.isArray(versions)) return { packages: null, max_dependents: null, reason: "missing versions", complete: false };
  const packages = new Map<string, DepsDevPackage>();
  for (const item of versions) {
    const entry = record(item);
    if (entry?.relationType !== "SOURCE_REPO") continue;
    const key = record(entry.versionKey);
    const system = nullableText(key?.system);
    const name = nullableText(key?.name);
    const version = nullableText(key?.version);
    if (!system || !name) continue;
    const id = JSON.stringify([system, name]);
    let pkg = packages.get(id);
    if (!pkg) {
      pkg = { system, name, version: null, dependents: null, reason: null };
      packages.set(id, pkg);
    }
    if (version !== null && stable(version) && (pkg.version === null || compare(version, pkg.version) > 0)) pkg.version = version;
  }
  for (const pkg of packages.values()) {
    if (pkg.version === null) { pkg.reason = "no known stable version"; continue; }
    if (requests >= budget) { pkg.reason = "request limit"; continue; }
    const address = `${base}/systems/${encodeURIComponent(pkg.system!)}/packages/${encodeURIComponent(pkg.name!)}/versions/${encodeURIComponent(pkg.version)}:dependents`;
    const count = await readJson(address, readOptions);
    if (!count.ok) { pkg.reason = count.reason; continue; }
    pkg.dependents = nullableNumber(record(count.value)?.dependentCount);
    if (pkg.dependents === null) pkg.reason = "missing dependent count";
  }
  const all = [...packages.values()];
  all.sort((a, b) => (b.dependents ?? -Infinity) - (a.dependents ?? -Infinity));
  const known = all.map(p => p.dependents).filter((n): n is number => n !== null);
  return { packages: all.slice(0, keep), max_dependents: known.length ? Math.max(...known) : null, reason: null, complete: versions.length < projectVersionsLimit && all.every(p => p.reason === null) };
}
