import { describe, expect, it } from "vitest";
import { checkAnswer, type Reason } from "@wellused/contract";
import { readGitHub } from "../../../packages/sources/src/github";
import { upkeepAnswer, upkeepFacts } from "./index";
import type { UpkeepRead } from "./facts";
// @ts-expect-error Node is available in Vitest.
import { readFileSync } from "node:fs";

const saved = JSON.parse(readFileSync("packages/sources/src/examples/github.json", "utf8"));
const at = saved.captured_at as string;
const project = saved.project as { host: "github.com"; owner: string; name: string };
const response = (value: unknown) => ({ status: 200, json: async () => value });

async function example(): Promise<UpkeepRead> {
  const value = await readGitHub(project, { clock: () => Date.parse(at), fetch: async address => {
    if (address.includes("/license?ref=")) return response(saved.licenses_at[decodeURIComponent(address.split("ref=")[1]!)]);
    if (address.includes("/commits?path=")) return response(saved.license_history_commits);
    if (address.includes("/commits?since=")) return response(address.includes("2026-10") ? saved.commits_90d : saved.commits_1y);
    if (address.includes("/graphql?")) return response(saved.graphql);
    if (address.includes("/releases?")) return response(saved.releases);
    if (address.endsWith("/license")) return response(saved.license);
    if (address.endsWith("/contents/.github")) return response(saved.github_contents);
    if (address.endsWith("/contents/docs")) return response(saved.docs_contents);
    if (address.endsWith("/contents")) return response(saved.contents);
    if (address.endsWith("/community/profile")) return response(saved.community_profile);
    return response(saved.repo);
  } });
  return { project, github: { value, read_at: at } };
}
const values = (read: UpkeepRead) => Object.fromEntries(upkeepFacts(read, at).map(f => [f.id, f.value]));

function releaseReason(reasons: readonly Reason[]): Reason {
  const reason = reasons.find(item => item.id === "last_release_at");
  if (reason === undefined) throw new Error("no last_release_at reason");
  return reason;
}

describe("upkeepFacts", () => {
  it("uses saved source data, preserves provenance, and produces an answer", async () => {
    const read = await example();
    const facts = upkeepFacts(read, at);
    expect(values(read)).toMatchObject({ last_commit_at: "2026-12-08T14:01:36Z", last_release_at: "2026-12-02T13:43:10Z", active_maintainers_90d: 6, archived: false, median_pr_answer_days: null });
    expect(values(read).median_issue_answer_days).toBeCloseTo(0.0297916667);
    expect(facts.every(f => f.source === "GitHub" && f.url?.startsWith("https://api.github.com/") && f.read_at === at)).toBe(true);
    expect(upkeepAnswer(project, facts, at).number).not.toBeNull();
  });
  it("keeps a failed read unknown and records its reason and time", () => {
    const facts = upkeepFacts({ project, github: { ok: false, reason: "offline", read_at: at } }, at, { githubApiBaseUrl: "https://example.org", githubGraphqlUrl: "https://example.org/query" });
    expect(facts.filter(f => f.id !== "releases_state").every(f => f.value === null && f.source === "GitHub: offline" && f.url?.startsWith("https://example.org/") && f.read_at === at)).toBe(true);
    expect(facts.find(f => f.id === "releases_state")).toMatchObject({ value: "unknown", source: "GitHub: offline", read_at: at });
  });
  it("calculates odd and even medians without dropping unknown observations", async () => {
    const read = await example();
    if (!read.github || !("value" in read.github)) throw new Error("missing GitHub");
    read.github.value.issue_answer_days = [4, 0, 2, 1, 3];
    read.github.value.pr_answer_days = [5, 4, 3, 2, 1, 0];
    expect(values(read)).toMatchObject({ median_issue_answer_days: 2, median_pr_answer_days: 2.5 });
    read.github.value.issue_answer_days = [1, 2, 3, 4];
    read.github.value.pr_answer_days = [1, 2, 3, 4, null];
    expect(values(read)).toMatchObject({ median_issue_answer_days: null, median_pr_answer_days: null });
    expect(upkeepFacts(read, at, { minAnswerSamples: 4 }).find(f => f.id === "median_issue_answer_days")?.value).toBe(2.5);
  });
  it("counts old waits, excludes young waits, and limits unread threads for both kinds", async () => {
    const read = await example();
    if (!read.github || !("value" in read.github)) throw new Error("missing GitHub");
    const now = Date.parse(at);
    const date = (days: number) => new Date(now - days * 86400000).toISOString();
    const sample = [1, 2, 3, 4, { unanswered_at: date(20) }, { unanswered_at: date(2) }];
    read.github.value.issue_answer_days = sample;
    read.github.value.pr_answer_days = sample;
    expect(values(read)).toMatchObject({ median_issue_answer_days: 3, median_pr_answer_days: 3 });
    read.github.value.issue_answer_days = [1, 2, 3, { unanswered_at: date(14) }, { unanswered_at: date(2) }];
    expect(values(read).median_issue_answer_days).toBeNull();
    read.github.value.issue_answer_days = [1, 2, 3, 4, 5, 6, 7, 8, 9, null];
    expect(values(read).median_issue_answer_days).toBe(5);
    read.github.value.issue_answer_days = [1, 2, 3, 4, 5, 6, 7, 8, null, null];
    read.github.value.pr_answer_days = read.github.value.issue_answer_days;
    expect(values(read)).toMatchObject({ median_issue_answer_days: null, median_pr_answer_days: null });
    expect(upkeepFacts(read, at, { maxUnreadFraction: 0.2 }).find(f => f.id === "median_issue_answer_days")?.value).toBe(4.5);
    read.github.value.pr_answer_days = [1, 2, 3, 4, { unanswered_at: date(15) }];
    expect(upkeepFacts(read, at, { unansweredAgeDays: 20 }).find(f => f.id === "median_pr_answer_days")?.value).toBeNull();
  });
  it("tells no releases apart from unreadable release dates without changing the number", async () => {
    const read = await example();
    if (!read.github || !("value" in read.github)) throw new Error("missing GitHub");
    const release = read.github.value.releases?.[0];
    if (!release) throw new Error("missing release");

    read.github.value.releases = [];
    const emptyAnswer = upkeepAnswer(project, upkeepFacts(read, at), at);
    expect(releaseReason(emptyAnswer.reasons).text).toBe("It has no release on GitHub.");
    expect(releaseReason(emptyAnswer.reasons).points).toBe(0);
    expect(emptyAnswer.missing).toContain("last_release_at");
    expect(emptyAnswer.facts.find(f => f.id === "last_release_at")?.value).toBeNull();
    expect(emptyAnswer.facts.find(f => f.id === "releases_state")?.value).toBe("none");
    expect(emptyAnswer.missing).not.toContain("releases_state");
    expect(checkAnswer(emptyAnswer)).toEqual({ ok: true, valid: true });

    read.github.value.releases = null;
    const unreadableAnswer = upkeepAnswer(project, upkeepFacts(read, at), at);
    expect(releaseReason(unreadableAnswer.reasons).text).toBe("When the last release was made could not be read.");
    expect(releaseReason(unreadableAnswer.reasons).points).toBe(0);
    expect(unreadableAnswer.missing).toContain("last_release_at");
    expect(unreadableAnswer.facts.find(f => f.id === "releases_state")?.value).toBe("unknown");
    expect(unreadableAnswer.number).toBe(emptyAnswer.number);
    expect(unreadableAnswer.known_share).toBe(emptyAnswer.known_share);
    expect(checkAnswer(unreadableAnswer)).toEqual({ ok: true, valid: true });

    read.github.value.releases = [{ ...release, date: null }];
    const undatedAnswer = upkeepAnswer(project, upkeepFacts(read, at), at);
    expect(releaseReason(undatedAnswer.reasons).text).toBe("When the last release was made could not be read.");
    expect(undatedAnswer.missing).toContain("last_release_at");
    expect(undatedAnswer.facts.find(f => f.id === "releases_state")?.value).toBe("unknown");
    expect(checkAnswer(undatedAnswer)).toEqual({ ok: true, valid: true });

    read.github.value.releases = [release];
    const normalAnswer = upkeepAnswer(project, upkeepFacts(read, at), at);
    expect(releaseReason(normalAnswer.reasons).text).toBe("The last release was 28 days ago, on 2 December 2026.");
    expect(normalAnswer.missing).not.toContain("last_release_at");
    expect(normalAnswer.facts.find(f => f.id === "releases_state")?.value).toBe("present");
    expect(checkAnswer(normalAnswer)).toEqual({ ok: true, valid: true });
  });

});
