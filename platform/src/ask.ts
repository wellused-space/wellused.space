// @ts-expect-error Node is available at runtime.
import { pathToFileURL } from "node:url";
import { parseProject, type Answer, type ProjectRef } from "@wellused/contract";
import { scoreAnswer, scoreFacts } from "@wellused/score";
import { securityAnswer, securityFacts, DEFAULT_SECURITY_FACTS_OPTIONS } from "@wellused/security";
import { licenseAnswer, licenseFacts } from "@wellused/license";
import { upkeepAnswer, upkeepFacts, DEFAULT_UPKEEP_FACTS_OPTIONS } from "@wellused/upkeep";
import { readGitHub, DEFAULT_GITHUB_SETTINGS, type GitHubOptions } from "../../packages/sources/src/github";
import { readDepsDev, DEFAULT_DEPS_DEV_SETTINGS, type DepsDevOptions } from "../../packages/sources/src/depsDev";
import { readScorecard, DEFAULT_SCORECARD_BASE_URL, type ScorecardOptions } from "../../packages/sources/src/scorecard";
import { readCisa, readVulnerabilities, DEFAULT_CISA_URL, DEFAULT_OSV_URL, type CisaResult, type VulnerabilityPackage } from "../../packages/sources/src/vulnerabilities";
import type { FetchLike, ReadSettings } from "@wellused/sources";

export const DEFAULT_MAX_PROJECTS = 5;
const PERCENT_SCALE = 100;
export interface AskOptions {
  fetch: FetchLike;
  clock: () => number | Date;
  token?: string;
  maxProjects?: number;
  read?: ReadSettings;
  github?: Omit<GitHubOptions, "fetch" | "clock" | "token">;
  depsDev?: Omit<DepsDevOptions, "fetch" | "clock" | "token">;
  scorecard?: Omit<ScorecardOptions, "fetch" | "clock" | "token">;
  cisaUrl?: string;
  osvUrl?: string;
  cisaMaxBytes?: number;
  minKnownFixes?: number;
  minAnswerSamples?: number;
}

export type ProjectReads = Awaited<ReturnType<typeof readProject>>;

/** Network access is isolated here; all time comes from the caller. */
export async function readProject(project: ProjectRef, cisa: CisaResult, options: AskOptions) {
  const common = { ...options.read, fetch: options.fetch, clock: options.clock };
  const githubBase = options.github?.apiBaseUrl ?? options.github?.settings?.apiBaseUrl ?? DEFAULT_GITHUB_SETTINGS.apiBaseUrl;
  const repoUrl = `${githubBase.replace(/\/+$/, "")}/repos/${encodeURIComponent(project.owner)}/${encodeURIComponent(project.name)}`;
  let notFound = false;
  const githubFetch: FetchLike = async (address, init) => {
    const response = await options.fetch(address, init);
    if (address === repoUrl && response.status === 404) notFound = true;
    return response;
  };
  const [github, depsDev, scorecard] = await Promise.all([
    readGitHub(project, { ...common, ...options.github, fetch: githubFetch, clock: options.clock, token: options.token }),
    readDepsDev(project, { ...common, ...options.depsDev, fetch: options.fetch, clock: options.clock }),
    readScorecard(project, { ...common, ...options.scorecard, fetch: options.fetch, clock: options.clock }),
  ]);
  const packages: VulnerabilityPackage[] = (depsDev.packages ?? []).flatMap(p =>
    p.system && p.name && p.version ? [{ system: p.system, name: p.name, version: p.version }] : []);
  const vulnerabilities = await readVulnerabilities(packages, { ...common, cisa, osvUrl: options.osvUrl });
  const read_at = new Date(options.clock()).toISOString();
  return { project, github, depsDev, scorecard, vulnerabilities, packages, read_at, notFound, repoUrl };
}

/** Pure calculations over a saved read and an explicit date. */
export function calculateAnswers(read: ProjectReads, asOf: string, options: Partial<AskOptions> = {}): Answer[] {
  const { project, github, depsDev, scorecard, vulnerabilities, packages, read_at, repoUrl } = read;
  const githubRead = { value: github, read_at };
  const depsRead = { value: depsDev, read_at };
  const githubBase = options.github?.apiBaseUrl ?? options.github?.settings?.apiBaseUrl ?? DEFAULT_GITHUB_SETTINGS.apiBaseUrl;
  const depsBase = options.depsDev?.apiBaseUrl ?? options.depsDev?.settings?.apiBaseUrl ?? DEFAULT_DEPS_DEV_SETTINGS.apiBaseUrl;
  const packageLimit = options.depsDev?.packagesLimit ?? options.depsDev?.settings?.packagesLimit;
  return [
    scoreAnswer(project, scoreFacts({ github: { ok: true, ...githubRead, url: repoUrl }, depsDev: { ok: true, ...depsRead, url: depsBase } }, asOf, { packagesLimit: packageLimit }), asOf),
    securityAnswer(project, securityFacts({ project, github: githubRead, depsDev: depsRead, scorecard, vulnerabilities: { value: vulnerabilities, read_at, packages } }, asOf, { githubApiBaseUrl: githubBase, scorecardBaseUrl: options.scorecard?.baseUrl ?? DEFAULT_SCORECARD_BASE_URL, osvUrl: options.osvUrl ?? DEFAULT_OSV_URL, cisaUrl: options.cisaUrl ?? DEFAULT_CISA_URL, minKnownFixes: options.minKnownFixes ?? DEFAULT_SECURITY_FACTS_OPTIONS.minKnownFixes }), asOf),
    licenseAnswer(project, licenseFacts({ project, github: githubRead }, asOf, { githubApiBaseUrl: githubBase, licenseYears: options.github?.licenseYears ?? options.github?.settings?.licenseYears ?? DEFAULT_GITHUB_SETTINGS.licenseYears, licenseChangesLimit: options.github?.licenseChangesLimit ?? options.github?.settings?.licenseChangesLimit ?? DEFAULT_GITHUB_SETTINGS.licenseChangesLimit }), asOf),
    upkeepAnswer(project, upkeepFacts({ project, github: githubRead }, asOf, { githubApiBaseUrl: githubBase, githubGraphqlUrl: options.github?.graphqlUrl ?? options.github?.settings?.graphqlUrl ?? DEFAULT_GITHUB_SETTINGS.graphqlUrl, minAnswerSamples: options.minAnswerSamples ?? DEFAULT_UPKEEP_FACTS_OPTIONS.minAnswerSamples }), asOf),
  ];
}

class AskError extends Error {}

export async function askProjects(names: string[], options: AskOptions): Promise<Answer[][]> {
  const max = options.maxProjects ?? DEFAULT_MAX_PROJECTS;
  if (!Number.isInteger(max) || max < 1 || names.length < 1 || names.length > max) throw new AskError(`Provide between 1 and ${max} projects.`);
  const projects = names.map(parseProject);
  if (projects.some(p => p === null)) throw new AskError("Invalid project name; use owner/name.");
  const cisa = await readCisa({ ...options.read, fetch: options.fetch, clock: options.clock, cisaUrl: options.cisaUrl, maxBytes: options.cisaMaxBytes ?? options.read?.maxBytes });
  const reads = await Promise.all((projects as ProjectRef[]).map(p => readProject(p, cisa, options)));
  if (reads.some(r => r.notFound)) throw new AskError("Project not found or not accessible on GitHub.");
  const asOf = new Date(options.clock()).toISOString();
  return reads.map(read => calculateAnswers(read, asOf, options));
}

export function formatAnswers(groups: Answer[][], tokenPresent: boolean): string {
  const lines: string[] = [];
  if (!tokenPresent) lines.push("GITHUB_TOKEN is missing; GitHub data may be unavailable or rate limited.", "");
  for (const answers of groups) {
    const project = answers[0]?.project;
    if (project) lines.push(`${project.owner}/${project.name}`);
    for (const answer of answers) {
      const known = answer.known_share < 1 ? `, from ${Math.round(answer.known_share * PERCENT_SCALE)}% of what we look at` : "";
      lines.push(`\n${answer.module}: ${answer.number ?? "not enough known"}${known}`, "Reasons:");
      for (const reason of [...answer.reasons].sort((a, b) => (b.max_points - b.points) - (a.max_points - a.points))) lines.push(`  - ${reason.text} (${reason.points}/${reason.max_points})`);
      lines.push(`Missing: ${answer.missing.join(", ") || "none"}`, "Sources:");
      for (const source of new Set(answer.facts.map(f => `${f.source}${f.url ? ` — ${f.url}` : ""}`))) lines.push(`  - ${source}`);
    }
    lines.push("deps.dev data © Google LLC, CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/", "");
  }
  return lines.join("\n").trimEnd();
}

export async function runCommand(args: string[], options: AskOptions): Promise<{ stdout: string; stderr: string; code: number }> {
  try {
    const json = args.includes("--json");
    const names = args.filter(arg => arg !== "--json");
    const answers = await askProjects(names, options);
    const stdout = json ? JSON.stringify(answers.length === 1 ? answers[0] : answers, (_key, value: unknown) => typeof value === "string" && options.token ? value.split(options.token).join("[redacted]") : value, 2) : formatAnswers(answers, Boolean(options.token));
    const safe = options.token ? stdout.split(options.token).join("[redacted]") : stdout;
    return { stdout: safe, stderr: json && !options.token ? "GITHUB_TOKEN is missing; GitHub data may be unavailable or rate limited." : "", code: 0 };
  } catch (error) {
    // Unexpected errors may contain secrets from a caller or source.
    return { stdout: "", stderr: error instanceof AskError ? error.message : "Unable to read the project sources.", code: 1 };
  }
}

declare const process: { argv: string[]; env: Record<string, string | undefined>; exitCode?: number };
declare const console: { log(text: string): void; error(text: string): void };
declare const fetch: (address: string, init: unknown) => ReturnType<FetchLike>;

if (process.argv[1] && (import.meta as { url: string }).url === pathToFileURL(process.argv[1]).href) {
  const result = await runCommand(process.argv.slice(2), { fetch: (address, init) => fetch(address, init), clock: () => Date.now(), token: process.env.GITHUB_TOKEN });
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  process.exitCode = result.code;
}
