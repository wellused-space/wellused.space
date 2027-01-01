import type { Fact, ProjectRef } from "@wellused/contract";
import type { GitHubData } from "../../../packages/sources/src/github";

/** The caller supplies the timestamp because readGitHub returns only data. */
export interface UpkeepRead {
  project: ProjectRef;
  github?: { value: GitHubData; read_at: string } | { ok: false; reason: string; read_at: string };
}

export interface UpkeepFactsOptions {
  githubApiBaseUrl?: string;
  githubGraphqlUrl?: string;
  minAnswerSamples?: number;
}

export const DEFAULT_UPKEEP_FACTS_OPTIONS = Object.freeze({
  githubApiBaseUrl: "https://api.github.com",
  githubGraphqlUrl: "https://api.github.com/graphql",
  minAnswerSamples: 5,
});

function median(values: Array<number | null> | null | undefined, minimum: number): number | null {
  if (!values || !Number.isFinite(minimum) || minimum < 1 || values.length < Math.ceil(minimum)) return null;
  // A null may mean unanswered or unreadable; the reader retains neither the
  // creation date nor the distinction. Dropping it would bias the median.
  if (values.some(v => typeof v !== "number" || !Number.isFinite(v) || v < 0)) return null;
  const sorted = (values as number[]).slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function latestRelease(data: GitHubData | undefined): string | null {
  const releases = data?.releases;
  if (!releases?.length || releases.some(r => r.date === null || !Number.isFinite(Date.parse(r.date)))) return null;
  return releases.reduce((latest, release) => Date.parse(release.date!) > Date.parse(latest) ? release.date! : latest, releases[0]!.date!);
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
    // pushed_at is a push time, not the date of the last commit.
    fact("last_commit_at", null, `${repo}/commits`),
    fact("last_release_at", latestRelease(data), `${repo}/releases`),
    fact("active_maintainers_90d", data?.active_maintainers_90d ?? null, `${repo}/commits`),
    fact("top_maintainer_share", data?.top_maintainer_share ?? null, `${repo}/commits`),
    fact("median_issue_answer_days", median(data?.issue_answer_days, settings.minAnswerSamples), settings.githubGraphqlUrl),
    fact("median_pr_answer_days", median(data?.pr_answer_days, settings.minAnswerSamples), settings.githubGraphqlUrl),
    fact("archived", data?.archived ?? null, repo),
  ];
}
