/**
 * Reads what GitHub knows about one project.
 *
 * Every fact comes from a saved answer or a live answer through `readJson`.
 * Limits, periods and addresses are settings. A request that fails gives
 * null for its own facts and leaves the other requests alone. People are
 * counted by an id that is thrown away as soon as the count is made.
 */

import {
  nullableBoolean,
  nullableDate,
  nullableNumber,
  nullableText,
  readJson,
  type ReadJsonOptions,
  type ReadResult,
  type ReadSettings,
} from "./reader";

export interface GitHubProject {
  host?: string;
  owner: string;
  name: string;
}

export interface GitHubRelease {
  tag: string | null;
  date: string | null;
  prerelease: boolean | null;
}

export interface GitHubLicenseChange {
  date: string | null;
  spdx_id: string | null;
  before_period?: boolean;
}

/** The limits and periods used while reading GitHub. */
export interface GitHubLimits {
  /** How many releases are kept. */
  releasesLimit?: number;
  /** How many years back the history of the license file goes. */
  licenseYears?: number;
  /** Another name for licenseYears. */
  licenseWindowYears?: number;
  /** How many changes of the license file are kept. */
  licenseChangesLimit?: number;
  /** The period in days for counting active people. */
  maintainersDays?: number;
  /** The period in days for the largest share of commits. */
  shareDays?: number;
  /** How many of the newest issues are read. */
  answerAgeDays?: number;
  issuesLimit?: number;
  /** How many of the newest pull requests are read. */
  pullRequestsLimit?: number;
  /** How many first answers are asked for on each issue or pull request. */
  commentsLimit?: number;
  /** How many commits are asked for on one page. */
  commitPageSize?: number;
  /** The most commit pages read for one period. */
  maxCommitPages?: number;
}

/** The addresses and limits used by `readGitHub`. */
export interface GitHubSettings extends GitHubLimits {
  apiBaseUrl?: string;
  graphqlUrl?: string;
}

export const DEFAULT_GITHUB_SETTINGS: Readonly<
  Required<Omit<GitHubSettings, "licenseWindowYears">>
> = Object.freeze({
  apiBaseUrl: "https://api.github.com",
  graphqlUrl: "https://api.github.com/graphql",
  releasesLimit: 100,
  licenseYears: 5,
  licenseChangesLimit: 10,
  maintainersDays: 90,
  shareDays: 365,
  answerAgeDays: 14,
  issuesLimit: 50,
  pullRequestsLimit: 50,
  commentsLimit: 10,
  commitPageSize: 100,
  maxCommitPages: 10,
});

export interface GitHubOptions extends Omit<ReadJsonOptions, "settings"> {
  settings?: ReadSettings & GitHubSettings;
  releasesLimit?: number;
  licenseYears?: number;
  licenseWindowYears?: number;
  licenseChangesLimit?: number;
  maintainersDays?: number;
  shareDays?: number;
  answerAgeDays?: number;
  issuesLimit?: number;
  pullRequestsLimit?: number;
  commentsLimit?: number;
  commitPageSize?: number;
  maxCommitPages?: number;
  apiBaseUrl?: string;
  graphqlUrl?: string;
}

export type AnswerObservation = number | { unanswered_at: string } | null;

export interface GitHubData {
  created_at: string | null;
  pushed_at: string | null;
  last_commit_at: string | null;
  archived: boolean | null;
  stars: number | null;
  default_branch: string | null;
  releases: GitHubRelease[] | null;
  releases_total: number | null;
  has_readme: boolean | null;
  has_docs: boolean | null;
  has_contributing: boolean | null;
  has_governance: boolean | null;
  has_changelog: boolean | null;
  has_security_policy: boolean | null;
  has_license_file: boolean | null;
  spdx_id: string | null;
  license_changes: GitHubLicenseChange[] | null;
  active_maintainers_90d: number | null;
  top_maintainer_share: number | null;
  issue_answer_days: AnswerObservation[] | null;
  pr_answer_days: AnswerObservation[] | null;
}

export type GitHubFacts = GitHubData;

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * DAY_MS;
const PACKAGE_CHANGELOG_FOLDER_LIMIT = 3;
const PACKAGE_CHANGELOG_REQUEST_TRIES = 1;
const PACKAGES_DIRECTORY = "packages";

interface ResolvedGitHubSettings {
  apiBaseUrl: string;
  graphqlUrl: string;
  releasesLimit: number;
  licenseYears: number;
  licenseChangesLimit: number;
  maintainersDays: number;
  shareDays: number;
  answerAgeDays: number;
  issuesLimit: number;
  pullRequestsLimit: number;
  commentsLimit: number;
  commitPageSize: number;
  maxCommitPages: number;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function pickNumber(
  options: GitHubOptions,
  key: keyof GitHubLimits,
  fallback: number,
): number {
  const direct = finiteNumber(options[key]);
  if (direct !== null) return direct;
  const fromSettings = finiteNumber(options.settings?.[key]);
  if (fromSettings !== null) return fromSettings;
  return fallback;
}

function pickText(
  options: GitHubOptions,
  key: "apiBaseUrl" | "graphqlUrl",
  fallback: string,
): string {
  const direct = nullableText(options[key]);
  if (direct !== null && direct.trim() !== "") return direct.trim();
  const fromSettings = nullableText(options.settings?.[key]);
  if (fromSettings !== null && fromSettings.trim() !== "") {
    return fromSettings.trim();
  }
  return fallback;
}

function wholeAtLeast(value: number, minimum: number): number {
  if (!Number.isFinite(value)) return minimum;
  return Math.max(minimum, Math.floor(value));
}

function resolveSettings(options: GitHubOptions): ResolvedGitHubSettings {
  const defaults = DEFAULT_GITHUB_SETTINGS;
  const licenseYearsDirect = finiteNumber(
    options.licenseYears ?? options.licenseWindowYears,
  );
  const licenseYearsFromSettings = finiteNumber(
    options.settings?.licenseYears ?? options.settings?.licenseWindowYears,
  );
  const licenseYears =
    licenseYearsDirect ?? licenseYearsFromSettings ?? defaults.licenseYears;

  return {
    apiBaseUrl: pickText(options, "apiBaseUrl", defaults.apiBaseUrl).replace(
      /\/+$/,
      "",
    ),
    graphqlUrl: pickText(options, "graphqlUrl", defaults.graphqlUrl),
    releasesLimit: wholeAtLeast(
      pickNumber(options, "releasesLimit", defaults.releasesLimit),
      0,
    ),
    licenseYears: Math.max(0, licenseYears),
    licenseChangesLimit: wholeAtLeast(
      pickNumber(options, "licenseChangesLimit", defaults.licenseChangesLimit),
      0,
    ),
    maintainersDays: wholeAtLeast(
      pickNumber(options, "maintainersDays", defaults.maintainersDays),
      1,
    ),
    shareDays: wholeAtLeast(
      pickNumber(options, "shareDays", defaults.shareDays),
      1,
    ),
    answerAgeDays: wholeAtLeast(pickNumber(options, "answerAgeDays", defaults.answerAgeDays), 0),
    issuesLimit: wholeAtLeast(
      pickNumber(options, "issuesLimit", defaults.issuesLimit),
      0,
    ),
    pullRequestsLimit: wholeAtLeast(
      pickNumber(
        options,
        "pullRequestsLimit",
        defaults.pullRequestsLimit,
      ),
      0,
    ),
    commentsLimit: Math.min(
      100,
      wholeAtLeast(
        pickNumber(options, "commentsLimit", defaults.commentsLimit),
        1,
      ),
    ),
    commitPageSize: Math.min(
      100,
      wholeAtLeast(
        pickNumber(options, "commitPageSize", defaults.commitPageSize),
        1,
      ),
    ),
    maxCommitPages: wholeAtLeast(
      pickNumber(options, "maxCommitPages", defaults.maxCommitPages),
      1,
    ),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function nowMilliseconds(options: GitHubOptions): number {
  const clock = options.clock ?? options.now;
  if (typeof clock !== "function") return Date.now();
  const value = clock();
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? Date.now() : value.getTime();
  }
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return Date.now();
}

function read(
  address: string,
  options: GitHubOptions,
): Promise<ReadResult> {
  return readJson(address, options);
}

function valueOf(result: ReadResult): unknown {
  return result.ok ? result.value : null;
}

function recordOf(result: ReadResult): Record<string, unknown> | null {
  const value = valueOf(result);
  return isRecord(value) ? value : null;
}

function arrayOf(result: ReadResult): unknown[] | null {
  const value = valueOf(result);
  return Array.isArray(value) ? value : null;
}

interface ContentsEntry {
  name: string | null;
  type: string | null;
  path: string | null;
}

interface ContentsRead {
  /** True when the directory was read or is known not to exist. */
  known: boolean;
  /** True when the directory exists with an answer. */
  exists: boolean;
  entries: ContentsEntry[];
}

function parseContents(result: ReadResult): ContentsRead {
  if (!result.ok) {
    if (result.reason === "not found") {
      return { known: true, exists: false, entries: [] };
    }
    return { known: false, exists: false, entries: [] };
  }
  const value = result.value;
  if (!Array.isArray(value)) {
    return { known: false, exists: false, entries: [] };
  }
  const entries: ContentsEntry[] = [];
  for (const item of value) {
    if (!isRecord(item)) {
      entries.push({ name: null, type: null, path: null });
      continue;
    }
    entries.push({
      name: nullableText(item.name),
      type: nullableText(item.type),
      path: nullableText(item.path),
    });
  }
  return { known: true, exists: true, entries };
}

function baseName(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? name;
}

function matchesStem(name: string | null, stems: readonly string[]): boolean {
  if (name === null) return false;
  const lower = baseName(name).toLowerCase();
  for (const stem of stems) {
    if (
      lower === stem ||
      lower.startsWith(`${stem}.`) ||
      lower.startsWith(`${stem}-`) ||
      lower.startsWith(`${stem}_`)
    ) {
      return true;
    }
  }
  return false;
}

const README_STEMS = ["readme"] as const;
const CONTRIBUTING_STEMS = ["contributing"] as const;
const GOVERNANCE_STEMS = ["governance"] as const;
const CHANGELOG_STEMS = ["changelog", "changes", "history"] as const;
const SECURITY_STEMS = ["security"] as const;
const LICENSE_STEMS = ["license", "licence", "copying"] as const;

function listingHasFile(
  listings: readonly ContentsRead[],
  stems: readonly string[],
): boolean {
  for (const listing of listings) {
    if (!listing.known) continue;
    for (const entry of listing.entries) {
      if (entry.type === "dir") continue;
      if (matchesStem(entry.name, stems)) return true;
      if (matchesStem(entry.path, stems)) return true;
    }
  }
  return false;
}

function listingHasDir(
  listings: readonly ContentsRead[],
  name: string,
): boolean {
  const wanted = name.toLowerCase();
  for (const listing of listings) {
    if (!listing.known) continue;
    for (const entry of listing.entries) {
      if (entry.type !== "dir") continue;
      if ((entry.name ?? "").toLowerCase() === wanted) return true;
      if (
        entry.path !== null &&
        entry.path.toLowerCase().replace(/\/+$/, "") === wanted
      ) {
        return true;
      }
    }
  }
  return false;
}

function allKnown(listings: readonly ContentsRead[]): boolean {
  return listings.every((listing) => listing.known);
}

function presenceFromListings(
  listings: readonly ContentsRead[],
  found: boolean,
): boolean | null {
  if (found) return true;
  if (allKnown(listings)) return false;
  return null;
}

async function readPackageChangelog(
  repoBase: string,
  repositoryName: string,
  root: ContentsRead,
  options: GitHubOptions,
): Promise<boolean | null> {
  if (!root.known) return null;
  if (!listingHasDir([root], PACKAGES_DIRECTORY)) {
    return root.entries.some((entry) => entry.type === null || entry.name === null) ? null : false;
  }
  const packages = parseContents(await read(
    `${repoBase}/contents/${PACKAGES_DIRECTORY}`,
    { ...options, maxTries: PACKAGE_CHANGELOG_REQUEST_TRIES },
  ));
  if (!packages.known) return null;
  const directories = packages.entries.filter((entry) => entry.type === "dir" && entry.name !== null);
  const matching = directories.find((entry) => entry.name === repositoryName);
  const selected = matching ? [matching] : directories.slice(0, PACKAGE_CHANGELOG_FOLDER_LIMIT);
  const listings = await Promise.all(selected.map(async (entry) => parseContents(await read(
    `${repoBase}/contents/${PACKAGES_DIRECTORY}/${encodeURIComponent(entry.name!)}`,
    { ...options, maxTries: PACKAGE_CHANGELOG_REQUEST_TRIES },
  ))));
  if (listingHasFile(listings, CHANGELOG_STEMS)) return true;
  if (packages.entries.some((entry) => entry.type === null || (entry.type === "dir" && entry.name === null))) return null;
  if (listings.some((listing) => listing.entries.some((entry) => entry.type === null || entry.name === null))) return null;
  return presenceFromListings(listings, false);
}

function combineYesNo(parts: ReadonlyArray<boolean | null>): boolean | null {
  let unknown = false;
  for (const part of parts) {
    if (part === true) return true;
    if (part === null) unknown = true;
  }
  return unknown ? null : false;
}

function profileFilePresent(
  profile: Record<string, unknown> | null,
  key: string,
): boolean | null {
  if (profile === null) return null;
  const files = profile.files;
  if (!isRecord(files)) return null;
  if (!(key in files)) return null;
  const item = files[key];
  return item !== null && item !== undefined && item !== false;
}

function profileRecord(result: ReadResult): Record<string, unknown> | null {
  const record = recordOf(result);
  if (record === null) return null;
  return isRecord(record.files) ? record : null;
}

function findLicensePath(listings: readonly ContentsRead[]): string | null {
  for (const listing of listings) {
    if (!listing.known) continue;
    for (const entry of listing.entries) {
      if (entry.type === "dir") continue;
      if (!matchesStem(entry.name, LICENSE_STEMS) &&
          !matchesStem(entry.path, LICENSE_STEMS)) {
        continue;
      }
      if (entry.path !== null && entry.path.trim() !== "") return entry.path;
    }
  }
  return null;
}

function personId(value: unknown): string | null {
  if (!isRecord(value)) return null;
  const id = value.id;
  if (typeof id === "string" && id !== "") return id;
  if (typeof id === "number" && Number.isFinite(id)) return String(id);
  return null;
}

function commitPersonId(commit: Record<string, unknown>): string | null {
  const author = personId(commit.author);
  if (author !== null) return author;
  return personId(commit.committer);
}

function commitDate(commit: Record<string, unknown>): string | null {
  const inner = isRecord(commit.commit) ? commit.commit : null;
  if (inner === null) return null;
  const committer = isRecord(inner.committer) ? inner.committer : null;
  const author = isRecord(inner.author) ? inner.author : null;
  const fromCommitter = committer ? nullableDate(committer.date) : null;
  if (fromCommitter !== null) return fromCommitter;
  return author ? nullableDate(author.date) : null;
}

interface CommitsOutcome {
  ok: boolean;
  commits: Array<Record<string, unknown>>;
}

async function readCommitsWindow(
  owner: string,
  name: string,
  since: string,
  settings: ResolvedGitHubSettings,
  options: GitHubOptions,
): Promise<CommitsOutcome> {
  const commits: Array<Record<string, unknown>> = [];
  const base = `${settings.apiBaseUrl}/repos/${owner}/${name}/commits`;
  for (let page = 1; page <= settings.maxCommitPages; page += 1) {
    const address =
      `${base}?since=${encodeURIComponent(since)}` +
      `&per_page=${settings.commitPageSize}&page=${page}`;
    const result = await read(address, options);
    if (!result.ok) return { ok: false, commits: [] };
    if (!Array.isArray(result.value)) return { ok: false, commits: [] };
    const items = result.value;
    for (const item of items) {
      if (!isRecord(item)) return { ok: false, commits: [] };
      commits.push(item);
    }
    if (items.length < settings.commitPageSize) break;
  }
  return { ok: true, commits };
}

function countPeople(commits: ReadonlyArray<Record<string, unknown>>): number | null {
  if (commits.length === 0) return 0;
  const people = new Set<string>();
  for (const commit of commits) {
    const id = commitPersonId(commit);
    if (id !== null) people.add(id);
  }
  return people.size;
}

function largestShare(
  commits: ReadonlyArray<Record<string, unknown>>,
): number | null {
  if (commits.length === 0) return null;
  const counts = new Map<string, number>();
  let attributed = 0;
  for (const commit of commits) {
    const id = commitPersonId(commit);
    if (id === null) continue;
    attributed += 1;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  if (attributed === 0) return null;
  let largest = 0;
  for (const count of counts.values()) {
    if (count > largest) largest = count;
  }
  const share = largest / attributed;
  return Math.min(1, Math.max(0, share));
}

function parseReleases(
  result: ReadResult,
  limit: number,
): GitHubRelease[] | null {
  const value = arrayOf(result);
  if (value === null) return null;
  const releases: GitHubRelease[] = [];
  for (const item of value.slice(0, limit)) {
    if (!isRecord(item)) {
      releases.push({ tag: null, date: null, prerelease: null });
      continue;
    }
    const published = nullableDate(item.published_at);
    const created = nullableDate(item.created_at);
    releases.push({
      tag: nullableText(item.tag_name),
      date: published ?? created,
      prerelease: nullableBoolean(item.prerelease),
    });
  }
  return releases;
}

function parseLicenseSpdx(result: ReadResult): string | null {
  const record = recordOf(result);
  if (record === null) return null;
  const license = record.license;
  if (!isRecord(license)) return null;
  return nullableText(license.spdx_id);
}

function buildGraphQLQuery(
  settings: ResolvedGitHubSettings,
): string {
  const authorFields =
    "author { __typename ... on User { id } ... on Bot { id } ... on Mannequin { id } ... on Organization { id } }";
  const commentFields = `comments(first: ${settings.commentsLimit}) { pageInfo { hasNextPage } nodes { createdAt ${authorFields} } }`;
  const issueFields = settings.issuesLimit > 0
    ? `issues: search(query: $issueSearch, type: ISSUE, first: ${Math.min(100, settings.issuesLimit)}) { nodes { ... on Issue { createdAt ${authorFields} ${commentFields} } } }` : "";
  const prFields = settings.pullRequestsLimit > 0
    ? `pullRequests: search(query: $prSearch, type: ISSUE, first: ${Math.min(100, settings.pullRequestsLimit)}) { nodes { ... on PullRequest { createdAt ${authorFields} ${commentFields} } } }` : "";
  const variables = `${settings.issuesLimit > 0 ? ", $issueSearch: String!" : ""}${settings.pullRequestsLimit > 0 ? ", $prSearch: String!" : ""}`;
  return `query($owner: String!, $name: String!${variables}) { repository(owner: $owner, name: $name) { isSecurityPolicyEnabled releases { totalCount } } ${issueFields} ${prFields} }`;
}

function daysToFirstAnswer(node: unknown): AnswerObservation {
  const unknown = null;
  if (!isRecord(node)) return unknown;
  const createdText = nullableDate(node.createdAt);
  const authorId = personId(node.author);
  if (createdText === null || authorId === null || !isRecord(node.comments)) return unknown;
  const comments = node.comments;
  if (!Array.isArray(comments.nodes) || !isRecord(comments.pageInfo) ||
      typeof comments.pageInfo.hasNextPage !== "boolean") return unknown;
  const createdMs = Date.parse(createdText);
  for (const comment of comments.nodes) {
    if (!isRecord(comment) || !isRecord(comment.author)) return unknown;
    if (comment.author.__typename === "Bot") continue;
    if (typeof comment.author.__typename !== "string") return unknown;
    const commentAuthor = personId(comment.author);
    if (commentAuthor === null) return unknown;
    if (commentAuthor === authorId) continue;
    const commentText = nullableDate(comment.createdAt);
    if (commentText === null) return unknown;
    const elapsed = Date.parse(commentText) - createdMs;
    if (elapsed < 0) return unknown;
    return elapsed / DAY_MS;
  }
  return comments.pageInfo.hasNextPage ? unknown : { unanswered_at: createdText };
}

function parseAnswerDays(nodes: unknown, limit: number): AnswerObservation[] | null {
  if (!Array.isArray(nodes)) return null;
  return nodes.slice(0, limit).map(daysToFirstAnswer);
}

interface GraphQLRead {
  releasesTotal: number | null;
  securityPolicy: boolean | null;
  issueAnswerDays: AnswerObservation[] | null;
  prAnswerDays: AnswerObservation[] | null;
}

function parseGraphQL(
  result: ReadResult,
  settings: ResolvedGitHubSettings,
): GraphQLRead {
  const value = valueOf(result);
  if (!isRecord(value)) {
    return { releasesTotal: null, securityPolicy: null, issueAnswerDays: null, prAnswerDays: null };
  }
  if (Array.isArray(value.errors) && value.errors.length > 0) {
    return { releasesTotal: null, securityPolicy: null, issueAnswerDays: null, prAnswerDays: null };
  }
  const data = isRecord(value.data) ? value.data : value;
  const repository = isRecord(data.repository) ? data.repository : null;
  if (repository === null) {
    return { releasesTotal: null, securityPolicy: null, issueAnswerDays: null, prAnswerDays: null };
  }
  const releases = isRecord(repository.releases)
    ? repository.releases
    : null;
  const releasesTotal = releases ? nullableNumber(releases.totalCount) : null;

  let issueAnswerDays: AnswerObservation[] | null = null;
  if (settings.issuesLimit > 0) {
    const issues = isRecord(data.issues) ? data.issues : null;
    issueAnswerDays =
      issues === null
        ? null
        : parseAnswerDays(issues.nodes, settings.issuesLimit);
  } else {
    issueAnswerDays = [];
  }

  let prAnswerDays: AnswerObservation[] | null = null;
  if (settings.pullRequestsLimit > 0) {
    const prs = isRecord(data.pullRequests)
      ? data.pullRequests
      : null;
    prAnswerDays =
      prs === null ? null : parseAnswerDays(prs.nodes, settings.pullRequestsLimit);
  } else {
    prAnswerDays = [];
  }

  return { releasesTotal, securityPolicy: nullableBoolean(repository.isSecurityPolicyEnabled), issueAnswerDays, prAnswerDays };
}

async function readLicenseHistory(
  owner: string,
  name: string,
  path: string | null,
  nowMs: number,
  hasLicenseFile: boolean | null,
  settings: ResolvedGitHubSettings,
  options: GitHubOptions,
): Promise<GitHubLicenseChange[] | null> {
  if (path === null) {
    return hasLicenseFile === false ? [] : null;
  }
  if (settings.licenseChangesLimit === 0) return null;
  const sinceMs = nowMs - settings.licenseYears * YEAR_MS;
  const since = new Date(sinceMs).toISOString();
  const base = `${settings.apiBaseUrl}/repos/${owner}/${name}/commits?path=${encodeURIComponent(path)}`;
  const selected: unknown[] = [];
  const perPage = Math.min(100, settings.licenseChangesLimit + 1);
  for (let page = 1; selected.length <= settings.licenseChangesLimit; page++) {
    const result = await read(`${base}&since=${encodeURIComponent(since)}&per_page=${perPage}&page=${page}`, options);
    const items = arrayOf(result);
    if (items === null) return null;
    selected.push(...items);
    if (selected.length > settings.licenseChangesLimit) return null;
    if (items.length < perPage) break;
  }
  // GitHub's until parameter is inclusive, so exclude the window boundary.
  const until = new Date(sinceMs - 1).toISOString();
  const before = arrayOf(await read(`${base}&until=${encodeURIComponent(until)}&per_page=1`, options));
  if (before === null || before.length > 1) return null;
  if (before.length === 0 && selected.length === 0) return null;
  if (before.length === 1 && (!isRecord(before[0]) || nullableText(before[0].sha) === null || commitDate(before[0]) === null)) return null;
  const all = [...selected, ...before];
  const parsed = all.map((item) => ({
    sha: isRecord(item) ? nullableText(item.sha) : null,
    date: isRecord(item) ? commitDate(item) : null,
  }));
  const spdxById = await Promise.all(parsed.map(async (change) => {
    if (change.sha === null) return null;
    const address = `${settings.apiBaseUrl}/repos/${owner}/${name}/license?ref=${encodeURIComponent(change.sha)}`;
    return parseLicenseSpdx(await read(address, options));
  }));
  const changes: GitHubLicenseChange[] = parsed.map((change, index) => ({
    date: change.date,
    spdx_id: spdxById[index] ?? null,
    ...(index >= selected.length ? { before_period: true } : {}),
  }));
  if (before.length === 0) changes.push({ date: null, spdx_id: null, before_period: true });
  return changes;
}

/**
 * Reads GitHub for one project once.
 *
 * The result is plain data and never throws for a source that fails. Every
 * fact is null when its answer is missing or has another kind. People are
 * counted by id and no id, name or email address is kept in the result.
 */
export async function readGitHub(
  project: GitHubProject,
  options: GitHubOptions,
): Promise<GitHubData> {
  const settings = resolveSettings(options);
  const nowMs = nowMilliseconds(options);

  const owner = typeof project?.owner === "string" ? project.owner.trim() : "";
  const name = typeof project?.name === "string" ? project.name.trim() : "";
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/.test(owner) ||
      !/^[A-Za-z0-9_.-]{1,100}$/.test(name) || name === "." || name === "..") {
    return {
      created_at: null,
      pushed_at: null,
      last_commit_at: null,
      archived: null,
      stars: null,
      default_branch: null,
      releases: null,
      releases_total: null,
      has_readme: null,
      has_docs: null,
      has_contributing: null,
      has_governance: null,
      has_changelog: null,
      has_security_policy: null,
      has_license_file: null,
      spdx_id: null,
      license_changes: null,
      active_maintainers_90d: null,
      top_maintainer_share: null,
      issue_answer_days: null,
      pr_answer_days: null,
    };
  }

  const encodedOwner = encodeURIComponent(owner);
  const encodedName = encodeURIComponent(name);
  const repoBase = `${settings.apiBaseUrl}/repos/${encodedOwner}/${encodedName}`;
  const releasesPageSize = Math.min(
    100,
    Math.max(1, settings.releasesLimit),
  );
  const releasesAddress =
    `${repoBase}/releases?per_page=${releasesPageSize}`;
  const graphqlQuery = buildGraphQLQuery(settings);
  const cutoff = new Date(nowMs - settings.answerAgeDays * DAY_MS).toISOString();
  const searchBase = `repo:${owner}/${name} created:<${cutoff} sort:created-desc`;
  const variables = { owner, name,
    ...(settings.issuesLimit > 0 ? { issueSearch: `${searchBase} is:issue` } : {}),
    ...(settings.pullRequestsLimit > 0 ? { prSearch: `${searchBase} is:pr` } : {}),
  };

  const maintainersSince = new Date(
    nowMs - settings.maintainersDays * DAY_MS,
  ).toISOString();
  const shareSince = new Date(
    nowMs - settings.shareDays * DAY_MS,
  ).toISOString();

  const [
    repoResult,
    releasesResult,
    profileResult,
    rootContentsResult,
    githubContentsResult,
    docsContentsResult,
    licenseResult,
    maintainersResult,
    shareResult,
    graphqlResult,
  ] = await Promise.all([
    read(repoBase, options),
    read(releasesAddress, options),
    read(`${repoBase}/community/profile`, options),
    read(`${repoBase}/contents`, options),
    read(`${repoBase}/contents/.github`, options),
    read(`${repoBase}/contents/docs`, options),
    read(`${repoBase}/license`, options),
    readCommitsWindow(
      encodedOwner,
      encodedName,
      maintainersSince,
      settings,
      options,
    ),
    readCommitsWindow(
      encodedOwner,
      encodedName,
      shareSince,
      settings,
      options,
    ),
    readJson(settings.graphqlUrl.includes("?") ? settings.graphqlUrl : `${settings.graphqlUrl}?`, { ...options, jsonBody: { query: graphqlQuery, variables } }),
  ]);

  const repo = recordOf(repoResult);
  const profile = profileRecord(profileResult);
  const rootContents = parseContents(rootContentsResult);
  const githubContents = parseContents(githubContentsResult);
  const docsContents = parseContents(docsContentsResult);
  const listings = [rootContents, githubContents, docsContents] as const;

  const created_at = repo ? nullableDate(repo.created_at) : null;
  const pushed_at = repo ? nullableDate(repo.pushed_at) : null;
  const archived = repo ? nullableBoolean(repo.archived) : null;
  const stars = repo ? nullableNumber(repo.stargazers_count) : null;
  const default_branch = repo ? nullableText(repo.default_branch) : null;

  const releases = parseReleases(releasesResult, settings.releasesLimit);

  const homepage = repo ? nullableText(repo.homepage) : null;
  const homepagePresent =
    homepage === null ? null : homepage.trim() !== "";
  const docsDirFound = listingHasDir(listings, "docs");
  const docsDirPresence = presenceFromListings(listings, docsDirFound);
  const has_docs = combineYesNo([docsDirPresence, homepagePresent]);

  const readmeFromProfile = profileFilePresent(profile, "readme");
  const readmeFromContents = presenceFromListings(
    listings,
    listingHasFile(listings, README_STEMS),
  );
  const has_readme = combineYesNo([readmeFromProfile, readmeFromContents]);

  const contributingFromProfile = profileFilePresent(
    profile,
    "contributing",
  );
  const contributingFromContents = presenceFromListings(
    listings,
    listingHasFile(listings, CONTRIBUTING_STEMS),
  );
  const has_contributing = combineYesNo([
    contributingFromProfile,
    contributingFromContents,
  ]);

  const has_governance = presenceFromListings(
    listings,
    listingHasFile(listings, GOVERNANCE_STEMS),
  );
  const existingChangelog = presenceFromListings(
    listings,
    listingHasFile(listings, CHANGELOG_STEMS),
  );
  const has_changelog = existingChangelog === true
    ? true
    : combineYesNo([existingChangelog, await readPackageChangelog(repoBase, name, rootContents, options)]);
  const graphql = parseGraphQL(graphqlResult, settings);
  const has_security_policy = graphql.securityPolicy ?? presenceFromListings(
    listings,
    listingHasFile(listings, SECURITY_STEMS),
  );

  const licenseFromProfile = profileFilePresent(profile, "license");
  const licenseFromContents = presenceFromListings(
    listings,
    listingHasFile(listings, LICENSE_STEMS),
  );
  const licenseFromEndpoint = licenseResult.ok
    ? true
    : licenseResult.reason === "not found"
      ? false
      : null;
  const has_license_file = combineYesNo([
    licenseFromProfile,
    licenseFromContents,
    licenseFromEndpoint,
  ]);

  const spdx_id = parseLicenseSpdx(licenseResult);

  const releasesTotalFallback =
    releases !== null &&
    settings.releasesLimit <= releasesPageSize &&
    releases.length < settings.releasesLimit
      ? releases.length
      : null;
  const releases_total = graphql.releasesTotal ?? releasesTotalFallback;

  const active_maintainers_90d = maintainersResult.ok
    ? countPeople(maintainersResult.commits)
    : null;
  const top_maintainer_share = shareResult.ok
    ? largestShare(shareResult.commits)
    : null;

  // The first commit in a successful window is the default branch tip.
  const windowWithCommits = [maintainersResult, shareResult].find(result => result.ok && result.commits.length > 0);
  let last_commit_at: string | null = null;
  if (windowWithCommits) {
    last_commit_at = commitDate(windowWithCommits.commits[0]!);
  } else {
    const newest = arrayOf(await read(`${repoBase}/commits?per_page=1`, options));
    if (newest?.length === 1 && isRecord(newest[0])) last_commit_at = commitDate(newest[0]);
  }

  const licensePathFromEndpoint = recordOf(licenseResult)
    ? nullableText(recordOf(licenseResult)?.path)
    : null;
  const licensePath =
    licensePathFromEndpoint ?? findLicensePath(listings);
  const license_changes = await readLicenseHistory(
    encodedOwner,
    encodedName,
    licensePath,
    nowMs,
    has_license_file,
    settings,
    options,
  );

  return {
    created_at,
    pushed_at,
    last_commit_at,
    archived,
    stars,
    default_branch,
    releases,
    releases_total,
    has_readme,
    has_docs,
    has_contributing,
    has_governance,
    has_changelog,
    has_security_policy,
    has_license_file,
    spdx_id,
    license_changes,
    active_maintainers_90d,
    top_maintainer_share,
    issue_answer_days: graphql.issueAnswerDays,
    pr_answer_days: graphql.prAnswerDays,
  };
}
