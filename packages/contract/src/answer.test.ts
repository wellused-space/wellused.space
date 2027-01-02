import { describe, expect, it } from "vitest";
import {
  DEFAULT_ANSWER_SETTINGS,
  buildAnswer,
  checkAnswer,
  parseProject,
  type Answer,
  type Fact,
  type ProjectRef,
  type Reason,
} from "./answer";

const project: ProjectRef = {
  host: "github.com",
  owner: "wellused",
  name: "demo",
};

function fact(id: string, value: Fact["value"]): Fact {
  return {
    id,
    value,
    source: "GitHub API",
    url: `https://api.github.com/example/${id}`,
    read_at: "2026-01-02T03:04:05Z",
  };
}

function reason(
  id: string,
  points: number,
  max_points: number,
  fact_ids: string[],
): Reason {
  return { id, text: `Reason ${id}`, points, max_points, fact_ids };
}

const asOf = "2026-01-02T03:04:05Z";

describe("parseProject", () => {
  it("reads owner/name", () => {
    expect(parseProject("WellUsed/Demo")).toEqual({
      host: "github.com",
      owner: "wellused",
      name: "demo",
    });
  });

  it("folds case so names compare the same", () => {
    expect(parseProject("WellUsed/Demo")).toEqual(parseProject("wellused/demo"));
  });

  it("reads GitHub addresses in several forms", () => {
    expect(parseProject("https://github.com/WellUsed/Demo")).toEqual(project);
    expect(parseProject("http://www.github.com/wellused/demo/")).toEqual(project);
    expect(parseProject("github.com/wellused/demo")).toEqual(project);
    expect(parseProject("https://github.com/wellused/demo.git")).toEqual(project);
  });

  it("accepts valid GitHub names with dots, underscores and hyphens", () => {
    expect(parseProject("a-b/c_d.e-f")).toEqual({
      host: "github.com",
      owner: "a-b",
      name: "c_d.e-f",
    });
  });

  it("rejects names GitHub does not allow", () => {
    expect(parseProject("")).toBeNull();
    expect(parseProject("-owner/repo")).toBeNull();
    expect(parseProject("owner-/repo")).toBeNull();
    expect(parseProject("own--er/repo")).toBeNull();
    expect(parseProject("owner/repo!")).toBeNull();
    expect(parseProject("owner/.")).toBeNull();
    expect(parseProject("owner/..")).toBeNull();
    expect(parseProject("owner")).toBeNull();
    expect(parseProject("owner/repo/extra")).toBeNull();
    expect(parseProject("owner//repo")).toBeNull();
    expect(parseProject("own er/repo")).toBeNull();
    expect(parseProject(`${"a".repeat(40)}/repo`)).toBeNull();
    expect(parseProject(`owner/${"a".repeat(101)}`)).toBeNull();
  });

  it("rejects addresses that are not GitHub project addresses", () => {
    expect(parseProject("https://gitlab.com/owner/repo")).toBeNull();
    expect(parseProject("https://github.com/owner")).toBeNull();
    expect(parseProject("https://github.com/")).toBeNull();
    expect(parseProject("https://github.com/owner/repo/issues")).toBeNull();
    expect(parseProject("https://github.com/owner/repo?tab=readme")).toBeNull();
    expect(parseProject("ftp://github.com/owner/repo")).toBeNull();
    expect(parseProject("github.com")).toBeNull();
  });
});

describe("buildAnswer", () => {
  it("computes the rounded share of reachable points", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1), fact("b", 2)],
      [reason("r1", 2, 3, ["a"]), reason("r2", 1, 3, ["b"])],
      "1.0.0",
      asOf,
    );
    expect(answer.number).toBe(50);
    expect(answer.known_share).toBe(1);
    expect(answer.missing).toEqual([]);
    expect(answer.project).toEqual(project);
    expect(answer.formula_version).toBe("1.0.0");
    expect(answer.as_of).toBe(asOf);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("rounds the number to a whole number", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [reason("r1", 2, 3, ["a"])],
      "1.0.0",
      asOf,
    );
    expect(answer.number).toBe(67);
  });

  it("lists a missing fact and does not count its reason", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1), fact("b", null)],
      [reason("r1", 3, 3, ["a"]), reason("r2", 3, 3, ["b"])],
      "1.0.0",
      asOf,
    );
    expect(answer.missing).toEqual(["b"]);
    // Half of all points are reachable, so the number is the share of those.
    expect(answer.number).toBe(100);
    expect(answer.known_share).toBe(0.5);
    expect(answer.facts[1]?.value).toBeNull();
  });

  it("reports 55% known without changing the number", () => {
    const answer = buildAnswer(
      "upkeep", project, [fact("a", 1), fact("b", null)],
      [reason("r1", 55, 55, ["a"]), reason("r2", 0, 45, ["b"])],
      "1.0.0", asOf,
    );
    expect(answer.number).toBe(100);
    expect(answer.known_share).toBe(0.55);
    expect(answer.facts[1]?.value).toBeNull();
  });

  it("gives no number when too few facts are present", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1), fact("b", null)],
      [reason("r1", 1, 1, ["a"]), reason("r2", 3, 3, ["b"])],
      "1.0.0",
      asOf,
    );
    expect(answer.missing).toEqual(["b"]);
    expect(answer.number).toBeNull();
    expect(answer.known_share).toBe(0.25);
  });

  it("gives no number when the reachable share is just under the threshold", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1), fact("b", null)],
      [reason("r1", 49, 49, ["a"]), reason("r2", 51, 51, ["b"])],
      "1.0.0",
      asOf,
    );
    expect(answer.number).toBeNull();
  });

  it("exposes the threshold as a setting", () => {
    const facts = [fact("a", 1), fact("b", null)];
    const reasons = [reason("r1", 1, 1, ["a"]), reason("r2", 3, 3, ["b"])];
    expect(
      buildAnswer("score", project, facts, reasons, "1.0.0", asOf).number,
    ).toBeNull();
    expect(
      buildAnswer("score", project, facts, reasons, "1.0.0", asOf, {
        minReachableShare: 0.2,
      }).number,
    ).toBe(100);
    expect(DEFAULT_ANSWER_SETTINGS.minReachableShare).toBe(0.5);
  });

  it("shows reason points with at most one decimal", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [reason("r1", 9.299298460038987, 12, ["a"])],
      "1.0.0",
      asOf,
    );
    expect(answer.reasons[0]?.points).toBe(9.3);
    expect(answer.reasons[0]?.points.toString()).not.toContain("299298");
  });

  it("leaves whole points unchanged", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [reason("r1", 7, 12, ["a"])],
      "1.0.0",
      asOf,
    );
    expect(answer.reasons[0]?.points).toBe(7);
  });

  it("rounds points just below the maximum without passing it", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [reason("r1", 9.96, 10, ["a"]), reason("r2", 9.299, 9.3, ["a"])],
      "1.0.0",
      asOf,
    );
    expect(answer.reasons[0]?.points).toBe(10);
    expect(answer.reasons[0]?.points).toBeLessThanOrEqual(10);
    expect(answer.reasons[1]?.points).toBe(9.3);
    expect(answer.reasons[1]?.points).toBeLessThanOrEqual(9.3);
  });

  it("calculates the number from exact points, not rounded ones", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [reason("r1", 2.04, 3, ["a"]), reason("r2", 2.04, 3, ["a"])],
      "1.0.0",
      asOf,
    );
    // Exact: 4.08 / 6 = 68%. Rounded first: 4 / 6 = 67%.
    expect(answer.number).toBe(68);
    expect(answer.reasons.map((item) => item.points)).toEqual([2, 2]);
    expect(answer.known_share).toBe(1);
  });

  it("calculates known_share from exact points too", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1), fact("b", null)],
      [reason("r1", 2.04, 3, ["a"]), reason("r2", 2.04, 3, ["b"])],
      "1.0.0",
      asOf,
    );
    expect(answer.known_share).toBe(0.5);
    expect(answer.number).toBe(68);
    expect(answer.reasons.map((item) => item.points)).toEqual([2, 2]);
  });

  it("does not change the reasons that were passed in", () => {
    const original = reason("r1", 9.299298460038987, 12, ["a"]);
    const before = { ...original, fact_ids: [...original.fact_ids] };
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [original],
      "1.0.0",
      asOf,
    );
    expect(answer.reasons[0]?.points).toBe(9.3);
    expect(original).toEqual(before);
    expect(answer.reasons[0]).not.toBe(original);
  });

  it("keeps the points decimals limit as a named setting", () => {
    expect(DEFAULT_ANSWER_SETTINGS.pointsDecimals).toBe(1);
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [reason("r1", 9.6, 12, ["a"])],
      "1.0.0",
      asOf,
      { pointsDecimals: 0 },
    );
    expect(answer.reasons[0]?.points).toBe(10);
  });

  it("clamps points over the maximum when building", () => {
    const answer = buildAnswer(
      "score",
      project,
      [fact("a", 1)],
      [reason("r1", 5, 3, ["a"])],
      "1.0.0",
      asOf,
    );
    expect(answer.number).toBe(100);
  });

  it("gives no number when there are no reasons or facts", () => {
    const empty = buildAnswer("score", project, [], [], "1.0.0", asOf);
    expect(empty.number).toBeNull();
    expect(empty.known_share).toBe(0);
    expect(
      buildAnswer("score", project, [], [reason("r1", 1, 1, ["a"])], "1.0.0", asOf)
        .number,
    ).toBeNull();
  })
});

describe("checkAnswer", () => {
  const valid: Answer = {
    module: "score",
    project,
    number: 50,
    known_share: 1,
    reasons: [reason("r1", 1, 2, ["a"])],
    missing: ["b"],
    facts: [fact("a", 1), fact("b", null)],
    formula_version: "1.0.0",
    as_of: asOf,
  };

  it("accepts a valid answer", () => {
    expect(checkAnswer(valid)).toEqual({ ok: true, valid: true });
  });

  it("accepts a null number", () => {
    expect(checkAnswer({ ...valid, number: null })).toEqual({
      ok: true,
      valid: true,
    });
  });

  it("names the first thing wrong when the value is not an answer", () => {
    expect(checkAnswer(null)).toMatchObject({ ok: false, valid: false });
    expect(checkAnswer([])).toMatchObject({ ok: false });
    const result = checkAnswer({ ...valid, module: "" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("module");
  });

  it("rejects numbers outside 0 to 100 and non-whole numbers", () => {
    for (const number of [-1, 101, 50.5, Number.NaN]) {
      const result = checkAnswer({ ...valid, number });
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain("number");
    }
  });

  it("requires a finite known share between zero and one", () => {
    for (const known_share of [undefined, null, -0.1, 1.1, NaN, Infinity]) {
      expect(checkAnswer({ ...valid, known_share }).ok).toBe(false);
    }
    expect(checkAnswer({ ...valid, known_share: 0 }).ok).toBe(true);
  });

  it("rejects points over the maximum", () => {
    const result = checkAnswer({
      ...valid,
      reasons: [reason("r1", 3, 2, ["a"])],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("max_points");
  });

  it("rejects bad project names and hosts", () => {
    for (const badProject of [
      { host: "github.com", owner: "-bad", name: "demo" },
      { host: "github.com", owner: "ok", name: "bad!" },
      { host: "gitlab.com", owner: "ok", name: "demo" },
      { host: "github.com", owner: "ok", name: "." },
    ]) {
      expect(checkAnswer({ ...valid, project: badProject }).ok).toBe(false);
    }
  });

  it("rejects a reason that refers to a fact missing from the fact list shape", () => {
    const result = checkAnswer({
      ...valid,
      reasons: [reason("r1", 1, 2, [""])],
    });
    expect(result.ok).toBe(false);
  });

  it("requires missing to match facts whose value is null", () => {
    expect(checkAnswer({ ...valid, missing: [] }).ok).toBe(false);
    expect(
      checkAnswer({
        ...valid,
        missing: ["a", "b"],
      }).ok,
    ).toBe(false);
    expect(
      checkAnswer({
        ...valid,
        missing: ["unknown"],
      }).ok,
    ).toBe(false);
  });

  it("rejects bad facts and dates", () => {
    expect(
      checkAnswer({
        ...valid,
        facts: [{ ...fact("a", 1), read_at: "yesterday" }],
        missing: [],
      }).ok,
    ).toBe(false);
    expect(checkAnswer({ ...valid, as_of: "2026-01-02" }).ok).toBe(false);
    expect(checkAnswer({ ...valid, formula_version: "" }).ok).toBe(false);
    expect(
      checkAnswer({
        ...valid,
        facts: [fact("a", Number.POSITIVE_INFINITY), fact("b", null)],
      }).ok,
    ).toBe(false);
  });
});
