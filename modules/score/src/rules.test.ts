import { describe, expect, it } from "vitest";
import {
  checkAnswer,
  type Fact,
  type FactValue,
  type ProjectRef,
  type Reason,
} from "@wellused/contract";
import { scoreAnswer, SCORE_RULES } from "./index";

const project: ProjectRef = {
  host: "github.com",
  owner: "wellused",
  name: "demo",
};

const ALL_IDS = [
  "created_at",
  "stars",
  "releases_total",
  "latest_version",
  "has_readme",
  "has_docs",
  "has_contributing",
  "has_governance",
  "has_changelog",
] as const;

type FactId = (typeof ALL_IDS)[number];

const asOf = "2026-01-01T00:00:00Z";

const strongValues: Record<FactId, FactValue> = {
  created_at: "2015-01-01T00:00:00Z",
  stars: 50000,
  releases_total: 40,
  latest_version: "v2.3.1",
  has_readme: true,
  has_docs: true,
  has_contributing: true,
  has_governance: true,
  has_changelog: true,
};

const weakValues: Record<FactId, FactValue> = {
  created_at: asOf,
  stars: 0,
  releases_total: 0,
  latest_version: "0.1.0",
  has_readme: false,
  has_docs: false,
  has_contributing: false,
  has_governance: false,
  has_changelog: false,
};

function fact(id: FactId, value: FactValue): Fact {
  return {
    id,
    value,
    source: "test",
    url: null,
    read_at: "2025-12-31T00:00:00Z",
  };
}

function makeFacts(overrides: Partial<Record<FactId, FactValue>> = {}): Fact[] {
  const values: Record<FactId, FactValue> = { ...strongValues, ...overrides };
  return ALL_IDS.map((id) => fact(id, values[id]));
}

function reasonFor(reasons: readonly Reason[], id: string): Reason {
  const found = reasons.find((reason) => reason.id === id);
  if (found === undefined) throw new Error(`no reason ${id}`);
  return found;
}

function pointsFor(overrides: Partial<Record<FactId, FactValue>>, id: string): number {
  const answer = scoreAnswer(project, makeFacts(overrides), asOf);
  return reasonFor(answer.reasons, id).points;
}

describe("score table", () => {
  it("adds up to 80 points", () => {
    const total = SCORE_RULES.reduce((sum, rule) => sum + rule.max_points, 0);
    expect(total).toBe(80);
  });
});

describe("scoreAnswer", () => {
  it("gives 100 to a strong project with every reason", () => {
    const answer = scoreAnswer(project, makeFacts(), asOf);
    expect(answer.module).toBe("score");
    expect(answer.formula_version).toBe("2");
    expect(answer.as_of).toBe(asOf);
    expect(answer.number).toBe(100);
    expect(answer.missing).toEqual([]);
    expect(answer.reasons).toHaveLength(SCORE_RULES.length);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives 0 to a weak project", () => {
    const answer = scoreAnswer(project, makeFacts(weakValues), asOf);
    expect(answer.number).toBe(0);
    expect(answer.reasons.every((reason) => reason.points === 0)).toBe(true);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives the same answer twice for the same facts", () => {
    const facts = makeFacts({ stars: 250 });
    const first = scoreAnswer(project, facts, asOf);
    const second = scoreAnswer(project, facts, asOf);
    expect(second).toEqual(first);
  });

  it("changes only with the facts and the as_of date", () => {
    const facts = makeFacts({ created_at: "2021-01-01T00:00:00Z" });
    const early = scoreAnswer(project, facts, "2022-01-01T00:00:00Z");
    const late = scoreAnswer(project, facts, "2026-01-01T00:00:00Z");
    expect(reasonFor(early.reasons, "age").points).toBeCloseTo(4);
    expect(reasonFor(late.reasons, "age").points).toBe(20);
  });

  it("writes a reason sentence with the value in it", () => {
    const answer = scoreAnswer(project, makeFacts(), asOf);
    expect(reasonFor(answer.reasons, "stars").text).toContain("50000");
    expect(reasonFor(answer.reasons, "latest_version").text).toBe("The latest version is v2.3.1.");
    expect(reasonFor(answer.reasons, "has_readme").text).toBe("It has a README.");
    for (const reason of answer.reasons) {
      expect(reason.text.trim().length).toBeGreaterThan(0);
      expect(reason.text.endsWith(".")).toBe(true);
      expect(reason.text).not.toContain("(");
    }
  });

  it("says yes, no and unknown in plain words", () => {
    const answer = scoreAnswer(
      project,
      makeFacts({
        has_readme: false,
        has_docs: null,
        has_changelog: true,
      }),
      asOf,
    );
    expect(reasonFor(answer.reasons, "has_readme").text).toBe(
      "It does not have a README yet.",
    );
    expect(reasonFor(answer.reasons, "has_docs").text).toBe(
      "Whether it has documentation could not be read.",
    );
    expect(reasonFor(answer.reasons, "has_changelog").text).toBe(
      "It has a changelog.",
    );
  });
});

describe("each step", () => {
  it("age grows evenly from 0 to 5 years", () => {
    expect(pointsFor({ created_at: "2026-01-01T00:00:00Z" }, "age")).toBe(0);
    expect(pointsFor({ created_at: "2023-07-03T12:00:00Z" }, "age")).toBeCloseTo(10);
    expect(pointsFor({ created_at: "2021-01-01T00:00:00Z" }, "age")).toBe(20);
    expect(pointsFor({ created_at: "2000-01-01T00:00:00Z" }, "age")).toBe(20);
  });

  it("stars grow across powers of ten to 10,000", () => {
    expect(pointsFor({ stars: 0 }, "stars")).toBe(0);
    expect(pointsFor({ stars: 1 }, "stars")).toBe(0);
    expect(pointsFor({ stars: 10 }, "stars")).toBeCloseTo(2.5);
    expect(pointsFor({ stars: 100 }, "stars")).toBeCloseTo(5);
    expect(pointsFor({ stars: 1000 }, "stars")).toBeCloseTo(7.5);
    expect(pointsFor({ stars: 10000 }, "stars")).toBe(10);
    expect(pointsFor({ stars: 50000 }, "stars")).toBe(10);
  });

  it("releases grow evenly to 20", () => {
    expect(pointsFor({ releases_total: 0 }, "releases_total")).toBe(0);
    expect(pointsFor({ releases_total: 10 }, "releases_total")).toBeCloseTo(7.5);
    expect(pointsFor({ releases_total: 20 }, "releases_total")).toBe(15);
    expect(pointsFor({ releases_total: 50 }, "releases_total")).toBe(15);
  });

  it("latest version needs a stable 1.0.0 or later", () => {
    expect(pointsFor({ latest_version: "0.9.9" }, "latest_version")).toBe(0);
    expect(pointsFor({ latest_version: "1.0.0-beta.1" }, "latest_version")).toBe(0);
    expect(pointsFor({ latest_version: "1.0.0-rc.1+build" }, "latest_version")).toBe(0);
    expect(pointsFor({ latest_version: "1.0.0" }, "latest_version")).toBe(10);
    expect(pointsFor({ latest_version: "1.0.0+build.5" }, "latest_version")).toBe(10);
    expect(pointsFor({ latest_version: "v2.3.1" }, "latest_version")).toBe(10);
    expect(pointsFor({ latest_version: "18.04" }, "latest_version")).toBe(10);
    expect(pointsFor({ latest_version: "v2.1" }, "latest_version")).toBe(10);
    expect(pointsFor({ latest_version: "2.1" }, "latest_version")).toBe(10);
    expect(pointsFor({ latest_version: "0.9" }, "latest_version")).toBe(0);
    expect(pointsFor({ latest_version: "2.1-beta.1" }, "latest_version")).toBe(0);
    expect(pointsFor({ latest_version: "not a version" }, "latest_version")).toBe(0);
  });

  it("yes/no documents give all points for yes and none for no", () => {
    const cases: Array<[FactId, number]> = [
      ["has_readme", 5],
      ["has_docs", 8],
      ["has_contributing", 4],
      ["has_governance", 4],
      ["has_changelog", 4],
    ];
    for (const [id, max] of cases) {
      expect(pointsFor({ [id]: true }, id)).toBe(max);
      expect(pointsFor({ [id]: false }, id)).toBe(0);
    }
  });
});

describe("missing facts", () => {
  it("names a missing fact and does not count its points", () => {
    const answer = scoreAnswer(project, makeFacts({ stars: null }), asOf);
    expect(answer.missing).toEqual(["stars"]);
    expect(reasonFor(answer.reasons, "stars").points).toBe(0);
    // 70 of 80 points remain reachable, and all of them are earned.
    expect(answer.number).toBe(100);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives no number when too few facts are present", () => {
    const facts = ALL_IDS.map((id) => fact(id, null));
    const answer = scoreAnswer(project, facts, asOf);
    expect(answer.missing).toEqual([...ALL_IDS]);
    expect(answer.number).toBeNull();
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("leaves out a fact not in the list without crashing", () => {
    const facts = makeFacts().filter((item) => item.id !== "stars");
    const answer = scoreAnswer(project, facts, asOf);
    expect(reasonFor(answer.reasons, "stars").points).toBe(0);
    expect(answer.number).toBe(100);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });
});

 describe("plain count sentences", () => {
  it.each([
    [0, "It has no stars.", "It has published no releases."],
    [1, "It has 1 star.", "It has published 1 release."],
    [2, "It has 2 stars.", "It has published 2 releases."],
    [null, "The number of stars could not be read.", "The number of releases could not be read."],
  ] as const)("describes %s", (value, stars, releases) => {
    const answer = scoreAnswer(project, makeFacts({ stars: value, releases_total: value }), asOf);
    expect(reasonFor(answer.reasons, "stars").text).toBe(stars);
    expect(reasonFor(answer.reasons, "releases_total").text).toBe(releases);
  });
});


describe("age and version sentences", () => {
  it.each([
    ["2026-01-01T00:00:00Z", "The project was created today."],
    ["2025-12-31T00:00:00Z", "The project is 1 day old."],
    ["2025-12-02T00:00:00Z", "The project is 30 days old."],
    ["2025-10-01T00:00:00Z", "The project is 3 months old."],
    ["2024-01-02T00:00:00Z", "The project is 23 months old."],
    ["2024-01-01T00:00:00Z", "The project is 2 years old."],
    ["2016-01-01T00:00:00Z", "The project is 10 years old."],
    [null, "The creation date could not be read."],
  ])("describes age from %s", (created_at, text) => {
    expect(reasonFor(scoreAnswer(project, makeFacts({ created_at }), asOf).reasons, "age").text).toBe(text);
  });

  it.each([
    ["5.64.0", "The latest version is 5.64.0."],
    ["0.9.0", "The latest version is 0.9.0. It is not at 1.0.0 yet."],
    ["1.0.0-rc.1", "The latest version is 1.0.0-rc.1. It is a pre-release."],
    ["unknown", "The latest version is unknown."],
    [null, "The latest version could not be read."],
  ])("describes version %s", (latest_version, text) => {
    expect(reasonFor(scoreAnswer(project, makeFacts({ latest_version }), asOf).reasons, "latest_version").text).toBe(text);
  });

  it.each([
    ["has_readme", "a README"], ["has_docs", "documentation"],
    ["has_contributing", "a contributing guide"], ["has_governance", "a governance document"],
    ["has_changelog", "a changelog"],
  ] as const)("describes %s", (id, label) => {
    for (const [value, text] of [[true, `It has ${label}.`], [false, `It does not have ${label} yet.`], [null, `Whether it has ${label} could not be read.`]] as const) {
      expect(reasonFor(scoreAnswer(project, makeFacts({ [id]: value }), asOf).reasons, id).text).toBe(text);
    }
  });
});
