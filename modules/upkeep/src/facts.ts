import type { Fact, ProjectRef } from "@wellused/contract";
import type { AnswerObservation, GitHubData } from "../../../packages/sources/src/github";

/** The caller supplies the timestamp because readGitHub returns only data. */
export interface UpkeepRead {
  project: ProjectRef;
  github?: { value: GitHubData; read_at: string } | { ok: false; reason: string; read_at: string };
}

export interface UpkeepFactsOptions {
  githubApiBaseUrl?: string;
  githubGraphqlUrl?: string;
  minAnswerSamples?: number;
  unansweredAgeDays?: number;
  maxUnreadFraction?: number;
}

export const DEFAULT_UPKEEP_FACTS_OPTIONS = Object.freeze({
  githubApiBaseUrl: "https://api.github.com",
  githubGraphqlUrl: "https://api.github.com/graphql",
  minAnswerSamples: 5,
  unansweredAgeDays: 14,
  maxUnreadFraction: 0.1,
});

const DAY_MS = 24 * 60 * 60 * 1000;

function median(values: AnswerObservation[] | null | undefined, asOf: string, settings: Required<UpkeepFactsOptions>): number | null {
  if (!values || !Number.isFinite(settings.minAnswerSamples) || settings.minAnswerSamples < 1 ||
      !Number.isFinite(settings.unansweredAgeDays) || settings.unansweredAgeDays < 0 ||
      !Number.isFinite(settings.maxUnreadFraction) || settings.maxUnreadFraction < 0 || settings.maxUnreadFraction > 1) return null;
  const now = Date.parse(asOf);
  const samples: number[] = [];
  let unread = 0;
  for (const value of values) {
    if (typeof value === "number" && Number.isFinite(value) && value >= 0) samples.push(value);
    else if (value && typeof value === "object" && typeof value.unanswered_at === "string") {
      const age = (now - Date.parse(value.unanswered_at)) / DAY_MS;
      if (!Number.isFinite(age) || age < 0) unread++;
      else if (age > settings.unansweredAgeDays) samples.push(age);
    } else unread++;
  }
  if (unread > values.length * settings.maxUnreadFraction || samples.length < Math.ceil(settings.minAnswerSamples)) return null;
  const sorted = samples.sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function latestRelease(data: GitHubData | undefined): string | null {
  const releases = data?.releases;
  if (!releases?.length || releases.some(r => r.date === null || !Number.isFinite(Date.parse(r.date)))) return null;
  return releases.reduce((latest, release) => Date.parse(release.date!) > Date.parse(latest) ? release.date! : latest, releases[0]!.date!);
}

function releasesState(data: GitHubData | undefined): "none" | "unknown" | "present" {
  const releases = data?.releases;
  if (releases === null || releases === undefined) return "unknown";
  if (releases.length === 0) return "none";
  if (releases.some(r => r.date === null || !Number.isFinite(Date.parse(r.date)))) return "unknown";
  return "present";
}

/** Convert already-read GitHub data into facts without accessing the clock or network. */
export function upkeepFacts(read: UpkeepRead, as_of: string, options: UpkeepFactsOptions = {}): Fact[] {
  const settings = { ...DEFAULT_UPKEEP_FACTS_OPTIONS, ...options };
  const github = read.github;
  const data = github && "value" in github ? github.value : undefined;
  const source = github && "ok" in github && !github.ok ? `GitHub: ${github.reason}` : "GitHub";
  const read_at = github?.read_at ?? as_of;
  const repo = `${settings.githubApiBaseUrl.replace(/\/+$/, "")}/repos/${encodeURIComponent(read.project.owner)}/${encodeURIComponent(read.project.name)}`;
  const fact = (id: string, value: Fact["value"], url: string): Fact => ({ id, value, source, url, read_at });
  return [
    fact("last_commit_at", data?.last_commit_at ?? null, `${repo}/commits`),
    fact("last_release_at", latestRelease(data), `${repo}/releases`),
    fact("releases_state", releasesState(data), `${repo}/releases`),
    fact("active_maintainers_90d", data?.active_maintainers_90d ?? null, `${repo}/commits`),
    fact("top_maintainer_share", data?.top_maintainer_share ?? null, `${repo}/commits`),
    fact("median_issue_answer_days", median(data?.issue_answer_days, as_of, settings), settings.githubGraphqlUrl),
    fact("median_pr_answer_days", median(data?.pr_answer_days, as_of, settings), settings.githubGraphqlUrl),
    fact("archived", data?.archived ?? null, repo),
  ];
}
