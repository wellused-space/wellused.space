import { describe, expect, it } from "vitest";
import {
  checkAnswer,
  type Fact,
  type ProjectRef,
} from "@wellused/contract";
import { securityAnswer } from "./index";
import {
  EXPLOITED_CEILING,
  SECURITY_RULES,
  pointsForRule,
  type LinearRule,
} from "./rules";

const project: ProjectRef = {
  host: "github.com",
  owner: "wellused",
  name: "demo",
};

const asOf = "2026-01-02T03:04:05Z";

function fact(id: string, value: Fact["value"]): Fact {
  return {
    id,
    value,
    source: "test",
    url: null,
    read_at: asOf,
  };
}

const strongValues: Record<string, Fact["value"]> = {
  scorecard: 10,
  open_critical: 0,
  open_high: 0,
  open_other: 0,
  exploited: 0,
  median_fix_days: 0,
  has_security_policy: true,
};

const weakValues: Record<string, Fact["value"]> = {
  scorecard: 0,
  open_critical: 1,
  open_high: 2,
  open_other: 5,
  exploited: 0,
  median_fix_days: 90,
  has_security_policy: false,
};

function factsFrom(values: Record<string, Fact["value"]>): Fact[] {
  return Object.entries(values).map(([id, value]) => fact(id, value));
}

function answerWith(overrides: Record<string, Fact["value"]>) {
  return securityAnswer(
    project,
    factsFrom({ ...strongValues, ...overrides }),
    asOf,
  );
}

function reasonPoints(ruleId: string, value: number | boolean): number {
  const rule = SECURITY_RULES.find((r) => r.id === ruleId);
  if (rule === undefined) throw new Error(`unknown rule ${ruleId}`);
  return pointsForRule(rule, value);
}

describe("security formula table", () => {
  it("has 100 points in all", () => {
    const total = SECURITY_RULES.reduce((sum, rule) => sum + rule.max_points, 0);
    expect(total).toBe(100);
  });

  it("uses the published step edges", () => {
    expect(reasonPoints("scorecard", 0)).toBe(0);
    expect(reasonPoints("scorecard", 5)).toBe(17.5);
    expect(reasonPoints("scorecard", 10)).toBe(35);

    expect(reasonPoints("open_critical", 0)).toBe(20);
    expect(reasonPoints("open_critical", 1)).toBe(0);

    expect(reasonPoints("open_high", 0)).toBe(15);
    expect(reasonPoints("open_high", 1)).toBe(5);
    expect(reasonPoints("open_high", 2)).toBe(0);
    expect(reasonPoints("open_high", 3)).toBe(0);

    expect(reasonPoints("open_other", 0)).toBe(5);
    expect(reasonPoints("open_other", 1)).toBe(4);
    expect(reasonPoints("open_other", 5)).toBe(0);
    expect(reasonPoints("open_other", 9)).toBe(0);

    expect(reasonPoints("median_fix_days", 7)).toBe(15);
    expect(reasonPoints("median_fix_days", 48.5)).toBe(7.5);
    expect(reasonPoints("median_fix_days", 90)).toBe(0);
    expect(reasonPoints("median_fix_days", 200)).toBe(0);

    expect(reasonPoints("has_security_policy", true)).toBe(10);
    expect(reasonPoints("has_security_policy", false)).toBe(0);
  });

  it("grows evenly between two steps", () => {
    const rule = SECURITY_RULES.find(
      (r) => r.id === "median_fix_days",
    ) as LinearRule;
    const atQuarter = pointsForRule(rule, 7 + (90 - 7) * 0.25);
    expect(atQuarter).toBeCloseTo(11.25);
  });
});

describe("securityAnswer", () => {
  it("gives 100 for a strong project", () => {
    const answer = securityAnswer(project, factsFrom(strongValues), asOf);
    expect(answer.module).toBe("security");
    expect(answer.formula_version).toBe("1");
    expect(answer.number).toBe(100);
    expect(answer.missing).toEqual([]);
    expect(answer.reasons.map((r) => r.id)).toEqual([
      "scorecard",
      "open_critical",
      "open_high",
      "open_other",
      "median_fix_days",
      "has_security_policy",
    ]);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives 0 for a weak project", () => {
    const answer = securityAnswer(project, factsFrom(weakValues), asOf);
    expect(answer.number).toBe(0);
    expect(answer.missing).toEqual([]);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("puts each value in its reason", () => {
    const answer = answerWith({
      scorecard: 7.5,
      open_critical: 1,
      open_high: 1,
      open_other: 2,
      median_fix_days: 14,
      has_security_policy: false,
    });
    const texts = Object.fromEntries(
      answer.reasons.map((reason) => [reason.id, reason.text]),
    );
    expect(texts.scorecard).toContain("7.5");
    expect(texts.open_critical).toContain("1");
    expect(texts.open_high).toContain("1");
    expect(texts.open_other).toContain("2");
    expect(texts.median_fix_days).toContain("14");
    expect(texts.has_security_policy).toContain("false");
  });

  it("caps the number at 20 when vulnerabilities are exploited and says so first", () => {
    const answer = answerWith({ exploited: 2 });
    expect(answer.number).toBe(EXPLOITED_CEILING);
    const first = answer.reasons[0];
    expect(first?.id).toBe("exploited_ceiling");
    expect(first?.fact_ids).toEqual(["exploited"]);
    expect(first?.text).toContain("2");
    expect(first?.text).toContain("capped at 20");
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("does not cap when nothing is exploited", () => {
    const answer = answerWith({ exploited: 0 });
    expect(answer.number).toBe(100);
    expect(answer.reasons[0]?.id).toBe("scorecard");
  });

  it("treats a missing fact as missing, never as bad", () => {
    const answer = securityAnswer(
      project,
      factsFrom({ ...strongValues, scorecard: null }),
      asOf,
    );
    expect(answer.missing).toEqual(["scorecard"]);
    expect(answer.number).toBe(100);
    const scorecard = answer.reasons.find((r) => r.id === "scorecard");
    expect(scorecard?.points).toBe(0);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("names an omitted fact as missing too", () => {
    const facts = factsFrom(strongValues).filter((f) => f.id !== "has_security_policy");
    const answer = securityAnswer(project, facts, asOf);
    expect(answer.missing).toEqual(["has_security_policy"]);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives no number when too few facts are present", () => {
    const answer = securityAnswer(
      project,
      factsFrom({
        ...strongValues,
        scorecard: null,
        open_critical: null,
        open_high: null,
      }),
      asOf,
    );
    expect(answer.missing).toEqual([
      "scorecard",
      "open_critical",
      "open_high",
    ]);
    expect(answer.number).toBeNull();
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives no number when there are no facts", () => {
    const answer = securityAnswer(project, [], asOf);
    expect(answer.missing).toHaveLength(7);
    expect(answer.number).toBeNull();
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives the same answer twice for the same facts", () => {
    const facts = factsFrom({ ...strongValues, exploited: 1 });
    const first = securityAnswer(project, facts, asOf);
    const second = securityAnswer(project, facts, asOf);
    expect(second).toEqual(first);
  });
});
