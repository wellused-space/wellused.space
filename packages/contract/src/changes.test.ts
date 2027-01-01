import { describe, expect, it } from "vitest";

import { changesBetween, type Fact } from "./changes";
import { buildAnswer } from "./answer";

describe("changesBetween", () => {
  it("ignores a change in known share alone", () => {
    const project = { host: "github.com" as const, owner: "owner", name: "repo" };
    const date = "2027-01-01T00:00:00Z";
    const facts = [{ id: "a", value: 1, source: "test", url: null, read_at: date }];
    const reason = { id: "a", text: "known", points: 1, max_points: 1, fact_ids: ["a"] };
    const before = buildAnswer("score", project, facts, [reason], "1", date);
    const after = buildAnswer("score", project, facts, [reason, { ...reason, id: "b", fact_ids: ["absent"] }], "1", date);
    expect(before.number).toBe(after.number);
    expect(before.known_share).not.toBe(after.known_share);
    expect(changesBetween(before.facts, after.facts)).toEqual([]);
  });
  it("reports a fact that was absent and now has a value as new", () => {
    const before: Fact[] = [];
    const after: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: "MIT" },
    ];

    expect(changesBetween(before, after)).toEqual([
      { id: "stars", kind: "new", before: null, after: 10 },
      { id: "license", kind: "new", before: null, after: "MIT" },
    ]);
  });

  it("reports a fact that turned into null as gone", () => {
    const before: Fact[] = [
      { id: "stars", value: 10 },
      { id: "contributors", value: 4 },
    ];
    const after: Fact[] = [
      { id: "stars", value: 10 },
      { id: "contributors", value: null },
    ];

    expect(changesBetween(before, after)).toEqual([
      { id: "contributors", kind: "gone", before: 4, after: null },
    ]);
  });

  it("reports a fact absent from after as gone", () => {
    const before: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: "MIT" },
    ];
    const after: Fact[] = [{ id: "stars", value: 12 }];

    expect(changesBetween(before, after)).toEqual([
      { id: "stars", kind: "changed", before: 10, after: 12 },
      { id: "license", kind: "gone", before: "MIT", after: null },
    ]);
  });

  it("reports a changed value for numbers, strings and booleans", () => {
    const before: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: "MIT" },
      { id: "archived", value: false },
    ];
    const after: Fact[] = [
      { id: "stars", value: 11 },
      { id: "license", value: "Apache-2.0" },
      { id: "archived", value: true },
    ];

    expect(changesBetween(before, after)).toEqual([
      { id: "stars", kind: "changed", before: 10, after: 11 },
      { id: "license", kind: "changed", before: "MIT", after: "Apache-2.0" },
      { id: "archived", kind: "changed", before: false, after: true },
    ]);
  });

  it("gives no change when a value is the same", () => {
    const before: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: "MIT" },
    ];
    const after: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: "MIT" },
    ];

    expect(changesBetween(before, after)).toEqual([]);
  });

  it("treats null on both sides and absent on both sides as no change", () => {
    const before: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: null },
    ];
    const after: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: null },
      { id: "contributors", value: null },
    ];

    expect(changesBetween(before, after)).toEqual([]);
  });

  it("treats null becoming a value as new", () => {
    const before: Fact[] = [{ id: "license", value: null }];
    const after: Fact[] = [{ id: "license", value: "MIT" }];

    expect(changesBetween(before, after)).toEqual([
      { id: "license", kind: "new", before: null, after: "MIT" },
    ]);
  });

  it("keeps the order of after and puts gone changes at the end", () => {
    const before: Fact[] = [
      { id: "old-a", value: 1 },
      { id: "changed", value: 2 },
      { id: "old-b", value: 3 },
      { id: "gone-in-after", value: 4 },
    ];
    const after: Fact[] = [
      { id: "new-one", value: 5 },
      { id: "gone-in-after", value: null },
      { id: "changed", value: 6 },
      { id: "new-two", value: 7 },
    ];

    expect(changesBetween(before, after)).toEqual([
      { id: "new-one", kind: "new", before: null, after: 5 },
      { id: "changed", kind: "changed", before: 2, after: 6 },
      { id: "new-two", kind: "new", before: null, after: 7 },
      { id: "gone-in-after", kind: "gone", before: 4, after: null },
      { id: "old-a", kind: "gone", before: 1, after: null },
      { id: "old-b", kind: "gone", before: 3, after: null },
    ]);
  });

  it("returns an empty list when there is no earlier list", () => {
    const after: Fact[] = [
      { id: "stars", value: 10 },
      { id: "license", value: null },
    ];

    expect(changesBetween(undefined, after)).toEqual([]);
  });

  it("does not mutate its inputs", () => {
    const before: Fact[] = [{ id: "stars", value: 10 }];
    const after: Fact[] = [{ id: "stars", value: 11 }];

    changesBetween(before, after);

    expect(before).toEqual([{ id: "stars", value: 10 }]);
    expect(after).toEqual([{ id: "stars", value: 11 }]);
  });
});
