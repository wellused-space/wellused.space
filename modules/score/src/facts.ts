import type { Fact, FactValue } from "@wellused/contract";

/** A source's already-read data and its provenance. No network is used here. */
export type ScoreSource<T> =
  | { ok: true; value: T; url: string | null; read_at: string }
  | { ok: false; reason: string; url: string | null; read_at: string };

// These are the score-relevant parts of the plain results returned by the
// source readers. The readers do not currently export these types from their
// package entry point, so structural typing keeps this adapter independent.
export interface ScoreGitHubData {
  created_at: string | null;
  stars: number | null;
  releases_total: number | null;
  releases: Array<{ tag: string | null; date: string | null; prerelease: boolean | null }> | null;
  has_readme: boolean | null;
  has_docs: boolean | null;
  has_contributing: boolean | null;
  has_governance: boolean | null;
  has_changelog: boolean | null;
}
export interface ScoreDepsDevData {
  max_dependents: number | null;
  complete: boolean;
  packages: Array<{ version: string | null }> | null;
}
export interface ScoreRead {
  github: ScoreSource<ScoreGitHubData>;
  depsDev: ScoreSource<ScoreDepsDevData>;
}

/** Match the packagesLimit used by the deps.dev reader for this read. */
export interface ScoreFactsOptions { packagesLimit?: number }
export const DEFAULT_SCORE_FACTS_OPTIONS: Readonly<Required<ScoreFactsOptions>> = Object.freeze({ packagesLimit: 5 });

/** Compare only unambiguous stable numeric versions, without number overflow. */
function versionParts(version: string): string[] | null {
  const match = /^v?(\d+(?:\.\d+)*)(?:\+[0-9A-Za-z.-]+)?$/.exec(version);
  return match?.[1]?.split(".").map(part => part.replace(/^0+/, "") || "0") ?? null;
}
function compareVersions(a: string, b: string): number {
  const left = versionParts(a)!;
  const right = versionParts(b)!;
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const x = left[i] ?? "0", y = right[i] ?? "0";
    if (x.length !== y.length) return x.length - y.length;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** Read the repository name only from the known GitHub repository address shape. */
function repositoryName(address: string | null): string | null {
  return address?.match(/^https?:\/\/[^/?#]+\/repos\/[^/?#]+\/([^/?#]+)\/?(?:[?#].*)?$/i)?.[1] ?? null;
}

/** Separate only recognized package-prefixed stable version tags. */
function releaseTag(tag: string): { packageName: string; version: string } | null {
  const match = /^(?:@([a-zA-Z0-9._~-]+)\/)?([a-zA-Z0-9._~-]+)@(v?\d+\.\d+(?:\.\d+)?(?:\+[0-9A-Za-z.-]+)?)$/.exec(tag)
    ?? /^([a-zA-Z0-9._~-]+)(?:-(v?\d+\.\d+(?:\.\d+)?(?:\+[0-9A-Za-z.-]+)?)|\/(v\d+\.\d+(?:\.\d+)?(?:\+[0-9A-Za-z.-]+)?))$/.exec(tag);
  if (!match) return null;
  return tag.includes("@")
    ? { packageName: match[2]!, version: match[3]! }
    : { packageName: match[1]!, version: (match[2] ?? match[3])! };
}

function newestRelease(data: ScoreGitHubData, address: string | null): string | null {
  if (data.releases === null || data.releases.length === 0) return null;
  // An unknown date or prerelease flag could conceal a newer stable release.
  if (data.releases.some(r => r.prerelease === null || (r.prerelease === false && (r.date === null || Number.isNaN(Date.parse(r.date)))))) return null;
  const stable = data.releases.filter(r => r.prerelease === false);
  const name = repositoryName(address);
  const matching = name === null ? [] : stable.filter(r => {
    const parsed = typeof r.tag === "string" ? releaseTag(r.tag) : null;
    return parsed?.packageName.toLowerCase() === name.toLowerCase();
  });
  const candidates = matching.length > 0 ? matching : stable;
  candidates.sort((a, b) => Date.parse(b.date!) - Date.parse(a.date!));
  if (candidates.length > 1 && Date.parse(candidates[0]!.date!) === Date.parse(candidates[1]!.date!)) return null;
  const tag = candidates[0]?.tag;
  return typeof tag === "string" && tag.trim() !== "" ? (releaseTag(tag)?.version ?? tag) : null;
}

function newestPackage(data: ScoreDepsDevData, packagesLimit: number): string | null {
  if (!data.complete || data.packages === null || data.packages.length === 0 || data.packages.length >= packagesLimit) return null;
  const versions = data.packages.map(pkg => pkg.version);
  if (versions.some(v => v === null || versionParts(v) === null)) return null;
  return (versions as string[]).slice().sort((a, b) => compareVersions(b, a))[0] ?? null;
}

/** Turns shared source reads into score facts. `as_of` is not a read time. */
export function scoreFacts(read: ScoreRead, _as_of: string, options: ScoreFactsOptions = {}): Fact[] {
  const packagesLimit = options.packagesLimit ?? DEFAULT_SCORE_FACTS_OPTIONS.packagesLimit;
  const github = read.github.ok ? read.github.value : null;
  const deps = read.depsDev.ok ? read.depsDev.value : null;
  const fact = (id: string, value: FactValue | undefined, source: "github" | "depsDev"): Fact => ({
    id, value: value ?? null, source: source === "github" ? "GitHub" : "deps.dev",
    url: read[source].url, read_at: read[source].read_at,
  });
  // A failed or truncated releases read is not evidence that there are no releases.
  const usePackage = github?.releases_total === 0 && github.releases !== null && github.releases.length === 0;
  const version = usePackage ? (deps ? newestPackage(deps, packagesLimit) : null) : (github ? newestRelease(github, read.github.url) : null);
  return [
    fact("created_at", github?.created_at, "github"),
    fact("dependents", deps?.max_dependents, "depsDev"),
    fact("stars", github?.stars, "github"),
    fact("releases_total", github?.releases_total, "github"),
    fact("latest_version", version, usePackage ? "depsDev" : "github"),
    fact("has_readme", github?.has_readme, "github"),
    fact("has_docs", github?.has_docs, "github"),
    fact("has_contributing", github?.has_contributing, "github"),
    fact("has_governance", github?.has_governance, "github"),
    fact("has_changelog", github?.has_changelog, "github"),
  ];
}
