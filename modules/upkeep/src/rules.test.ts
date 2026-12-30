import { describe, expect, it } from "vitest";
import {
  checkAnswer,
  type Fact,
  type FactValue,
  type ProjectRef,
  type Reason,
} from "@wellused/contract";
import { upkeepAnswer } from "./index";
import { UPKEEP_RULES, pointsForRule } from "./rules";

const project: ProjectRef = {
  host: "github.com",
  owner: "wellused",
  name: "demo",
};

const asOf = "2026-01-01T00:00:00Z";

function daysBefore(days: number): string {
  return new Date(Date.parse(asOf) - days * 24 * 60 * 60 * 1000).toISOString();
}

const strongValues: Record<string, FactValue> = {
  last_commit_at: daysBefore(5),
  last_release_at: daysBefore(30),
  active_maintainers_90d: 5,
  top_maintainer_share: 0.2,
  median_issue_answer_days: 1,
  median_pr_answer_days: 1,
  archived: false,
};

const weakValues: Record<string, FactValue> = {
  last_commit_at: daysBefore(400),
  last_release_at: daysBefore(800),
  active_maintainers_90d: 0,
  top_maintainer_share: 1,
  median_issue_answer_days: 90,
  median_pr_answer_days: 90,
  archived: false,
};

function fact(id: string, value: FactValue): Fact {
  return {
    id,
    value,
    source: "test",
    url: null,
    read_at: asOf,
  };
}

function factsFrom(values: Record<string, FactValue>): Fact[] {
  return Object.entries(values).map(([id, value]) => fact(id, value));
}

function answerWith(overrides: Record<string, FactValue> = {}) {
  return upkeepAnswer(
    project,
    factsFrom({ ...strongValues, ...overrides }),
    asOf,
  );
}

function reasonFor(reasons: readonly Reason[], id: string): Reason {
  const found = reasons.find((reason) => reason.id === id);
  if (found === undefined) throw new Error(`no reason ${id}`);
  return found;
}

function pointsFor(id: string, overrides: Record<string, FactValue>): number {
  const rule = UPKEEP_RULES.find((item) => item.id === id);
  if (rule === undefined) throw new Error(`unknown rule ${id}`);
  const answer = answerWith(overrides);
  const reason = reasonFor(answer.reasons, id);
  // pointsForRule is checked directly on the rules table too.
  const value = overrides[rule.fact_id];
  if (rule.kind === "number" && typeof value === "number") {
    expect(reason.points).toBeCloseTo(pointsForRule(rule, value));
  }
  return reason.points;
}

describe("upkeep formula table", () => {
  it("adds up to 100 points", () => {
    const total = UPKEEP_RULES.reduce((sum, rule) => sum + rule.max_points, 0);
    expect(total).toBe(100);
  });

  it("uses the published step edges", () => {
    expect(pointsFor("last_commit_at", { last_commit_at: daysBefore(30) })).toBeCloseTo(20);
    expect(pointsFor("last_commit_at", { last_commit_at: daysBefore(365) })).toBeCloseTo(0);
    expect(pointsFor("last_release_at", { last_release_at: daysBefore(180) })).toBeCloseTo(15);
    expect(pointsFor("last_release_at", { last_release_at: daysBefore(730) })).toBeCloseTo(0);

    expect(pointsFor("active_maintainers_90d", { active_maintainers_90d: 0 })).toBe(0);
    expect(pointsFor("active_maintainers_90d", { active_maintainers_90d: 1 })).toBe(10);
    expect(pointsFor("active_maintainers_90d", { active_maintainers_90d: 2 })).toBe(18);
    expect(pointsFor("active_maintainers_90d", { active_maintainers_90d: 3 })).toBe(25);
    expect(pointsFor("active_maintainers_90d", { active_maintainers_90d: 8 })).toBe(25);

    expect(pointsFor("top_maintainer_share", { top_maintainer_share: 0.5 })).toBe(15);
    expect(pointsFor("top_maintainer_share", { top_maintainer_share: 0.75 })).toBeCloseTo(7.5);
    expect(pointsFor("top_maintainer_share", { top_maintainer_share: 1 })).toBe(0);

    expect(pointsFor("median_issue_answer_days", { median_issue_answer_days: 3 })).toBe(12);
    expect(pointsFor("median_issue_answer_days", { median_issue_answer_days: 60 })).toBe(0);
    expect(pointsFor("median_pr_answer_days", { median_pr_answer_days: 3 })).toBe(13);
    expect(pointsFor("median_pr_answer_days", { median_pr_answer_days: 60 })).toBe(0);
  });

  it("grows evenly between two steps", () => {
    const midpoint = (30 + 365) / 2;
    expect(
      pointsFor("last_commit_at", { last_commit_at: daysBefore(midpoint) }),
    ).toBeCloseTo(10);
    expect(
      pointsFor("median_pr_answer_days", {
        median_pr_answer_days: (3 + 60) / 2,
      }),
    ).toBeCloseTo(6.5);
  });
});

describe("upkeepAnswer", () => {
  it("gives 100 to a strong project with every reason", () => {
    const answer = upkeepAnswer(project, factsFrom(strongValues), asOf);
    expect(answer.module).toBe("upkeep");
    expect(answer.formula_version).toBe("1");
    expect(answer.as_of).toBe(asOf);
    expect(answer.number).toBe(100);
    expect(answer.missing).toEqual([]);
    expect(answer.reasons).toHaveLength(UPKEEP_RULES.length);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives 0 to a weak project", () => {
    const answer = upkeepAnswer(project, factsFrom(weakValues), asOf);
    expect(answer.number).toBe(0);
    expect(answer.reasons.every((reason) => reason.points === 0)).toBe(true);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives the same answer twice for the same facts", () => {
    const facts = factsFrom({
      ...strongValues,
      active_maintainers_90d: 2,
      top_maintainer_share: 0.7,
    });
    const first = upkeepAnswer(project, facts, asOf);
    const second = upkeepAnswer(project, facts, asOf);
    expect(second).toEqual(first);
  });

  it("puts each value in its reason and names nobody", () => {
    const answer = answerWith({
      active_maintainers_90d: 2,
      top_maintainer_share: 0.75,
      median_issue_answer_days: 5,
      median_pr_answer_days: 8,
    });
    expect(reasonFor(answer.reasons, "last_commit_at").text).toContain("5");
    expect(reasonFor(answer.reasons, "last_release_at").text).toContain("30");
    expect(reasonFor(answer.reasons, "active_maintainers_90d").text).toContain("2");
    expect(reasonFor(answer.reasons, "top_maintainer_share").text).toContain("0.75");
    expect(reasonFor(answer.reasons, "median_issue_answer_days").text).toContain("5");
    expect(reasonFor(answer.reasons, "median_pr_answer_days").text).toContain("8");
    for (const reason of answer.reasons) {
      expect(reason.text.trim().length).toBeGreaterThan(0);
      expect(reason.text.endsWith(".")).toBe(true);
    }
  });

  it("gives an archived project 0 with archived as the first reason", () => {
    const answer = answerWith({ archived: true });
    expect(answer.number).toBe(0);
    const first = answer.reasons[0];
    expect(first?.id).toBe("archived");
    expect(first?.fact_ids).toEqual(["archived"]);
    expect(first?.text).toContain("archived");
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });
});

describe("missing facts", () => {
  it("names a missing fact and does not count its points", () => {
    const answer = answerWith({ top_maintainer_share: null });
    expect(answer.missing).toEqual(["top_maintainer_share"]);
    expect(reasonFor(answer.reasons, "top_maintainer_share").points).toBe(0);
    expect(answer.number).toBe(100);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("names an omitted fact as missing too", () => {
    const facts = factsFrom(strongValues).filter(
      (item) => item.id !== "archived",
    );
    const answer = upkeepAnswer(project, facts, asOf);
    expect(answer.missing).toEqual(["archived"]);
    expect(answer.number).toBe(100);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives no number when too few facts are present", () => {
    const facts = factsFrom({
      ...strongValues,
      last_commit_at: null,
      last_release_at: null,
      active_maintainers_90d: null,
    });
    const answer = upkeepAnswer(project, facts, asOf);
    expect(answer.missing).toEqual([
      "last_commit_at",
      "last_release_at",
      "active_maintainers_90d",
    ]);
    // 40 of 100 points remain reachable, below half.
    expect(answer.number).toBeNull();
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives no number when there are no facts", () => {
    const answer = upkeepAnswer(project, [], asOf);
    expect(answer.missing).toHaveLength(7);
    expect(answer.number).toBeNull();
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });
});
