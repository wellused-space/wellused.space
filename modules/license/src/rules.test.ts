import { describe, expect, it } from "vitest";
import {
  checkAnswer,
  type Fact,
  type FactValue,
  type ProjectRef,
  type Reason,
} from "@wellused/contract";
import { licenseAnswer, LICENSE_RULES } from "./index";

const project: ProjectRef = {
  host: "github.com",
  owner: "wellused",
  name: "demo",
};

const ALL_IDS = [
  "spdx_id",
  "osi_approved",
  "copyleft",
  "license_changes_5y",
  "last_change_restrictive",
  "has_license_file",
] as const;

type FactId = (typeof ALL_IDS)[number];

const asOf = "2026-01-01T00:00:00Z";

const strongValues: Record<FactId, FactValue> = {
  spdx_id: "MIT",
  osi_approved: true,
  copyleft: "none",
  license_changes_5y: 0,
  last_change_restrictive: null,
  has_license_file: true,
};

const weakValues: Record<FactId, FactValue> = {
  spdx_id: "NOASSERTION",
  osi_approved: false,
  copyleft: "network",
  license_changes_5y: 5,
  last_change_restrictive: true,
  has_license_file: false,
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

function pointsFor(
  overrides: Partial<Record<FactId, FactValue>>,
  id: string,
): number {
  const answer = licenseAnswer(project, makeFacts(overrides), asOf);
  return reasonFor(answer.reasons, id).points;
}

describe("license table", () => {
  it("adds up to 100 points", () => {
    const total = LICENSE_RULES.reduce((sum, rule) => sum + rule.max_points, 0);
    expect(total).toBe(100);
  });
});

describe("licenseAnswer", () => {
  it("gives 100 to a strong project with every reason", () => {
    const answer = licenseAnswer(project, makeFacts(), asOf);
    expect(answer.module).toBe("license");
    expect(answer.formula_version).toBe("1");
    expect(answer.as_of).toBe(asOf);
    expect(answer.number).toBe(100);
    expect(answer.missing).toEqual([]);
    expect(answer.reasons).toHaveLength(LICENSE_RULES.length);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives a low number to a weak project", () => {
    const answer = licenseAnswer(project, makeFacts(weakValues), asOf);
    // Only network copyleft earns points: 3 of 100.
    expect(answer.number).toBe(3);
    expect(reasonFor(answer.reasons, "copyleft").points).toBe(3);
    expect(reasonFor(answer.reasons, "has_license_file").points).toBe(0);
    expect(reasonFor(answer.reasons, "spdx_id").points).toBe(0);
    expect(reasonFor(answer.reasons, "osi_approved").points).toBe(0);
    expect(reasonFor(answer.reasons, "license_changes_5y").points).toBe(0);
    expect(reasonFor(answer.reasons, "last_change_restrictive").points).toBe(0);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives the same answer twice for the same facts", () => {
    const facts = makeFacts({
      spdx_id: "Apache-2.0",
      copyleft: "weak",
      license_changes_5y: 1,
      last_change_restrictive: false,
    });
    const first = licenseAnswer(project, facts, asOf);
    const second = licenseAnswer(project, facts, asOf);
    expect(second).toEqual(first);
  });

  it("writes a short reason sentence with the value in it", () => {
    const answer = licenseAnswer(
      project,
      makeFacts({
        spdx_id: "GPL-3.0",
        copyleft: "strong",
        license_changes_5y: 1,
        last_change_restrictive: true,
      }),
      asOf,
    );
    expect(reasonFor(answer.reasons, "spdx_id").text).toBe(
      "The project is under the GPL-3.0 license.",
    );
    expect(reasonFor(answer.reasons, "copyleft").text).toBe(
      "The license has strong copyleft terms.",
    );
    expect(reasonFor(answer.reasons, "license_changes_5y").text).toBe(
      "The license changed once in the last five years.",
    );
    expect(reasonFor(answer.reasons, "last_change_restrictive").text).toBe(
      "The last license change tightened the terms.",
    );
    expect(reasonFor(answer.reasons, "has_license_file").text).toBe(
      "It has a license file.",
    );
    expect(reasonFor(answer.reasons, "osi_approved").text).toBe(
      "It has OSI approval.",
    );
    for (const reason of answer.reasons) {
      expect(reason.text.trim().length).toBeGreaterThan(0);
      expect(reason.text.endsWith(".")).toBe(true);
      expect(reason.text).not.toContain("(");
    }
  });

  it("says no, unknown and the last five years in plain words", () => {
    const answer = licenseAnswer(
      project,
      makeFacts({
        has_license_file: false,
        osi_approved: null,
        spdx_id: "NOASSERTION",
        copyleft: "none",
        license_changes_5y: 0,
        last_change_restrictive: null,
      }),
      asOf,
    );
    expect(reasonFor(answer.reasons, "has_license_file").text).toBe(
      "It does not have a license file yet.",
    );
    expect(reasonFor(answer.reasons, "osi_approved").text).toBe(
      "Whether it has OSI approval could not be read.",
    );
    expect(reasonFor(answer.reasons, "spdx_id").text).toBe(
      "The project does not name a known license.",
    );
    expect(
      reasonFor(
        licenseAnswer(project, makeFacts({ spdx_id: null }), asOf).reasons,
        "spdx_id",
      ).text,
    ).toBe("The license of the project could not be read.");
    expect(reasonFor(answer.reasons, "copyleft").text).toBe(
      "The license has no copyleft terms.",
    );
    expect(reasonFor(answer.reasons, "license_changes_5y").text).toBe(
      "The license has not changed in the last five years.",
    );
    expect(reasonFor(answer.reasons, "last_change_restrictive").text).toBe(
      "The license has not changed in the last five years, so there is no restrictive change.",
    );
  });
});

describe("each step", () => {
  it("gives 20 for a license file and none without one", () => {
    expect(pointsFor({ has_license_file: true }, "has_license_file")).toBe(20);
    expect(pointsFor({ has_license_file: false }, "has_license_file")).toBe(0);
  });

  it("gives 15 for a known SPDX id and none for NOASSERTION", () => {
    expect(pointsFor({ spdx_id: "MIT" }, "spdx_id")).toBe(15);
    expect(pointsFor({ spdx_id: "Apache-2.0" }, "spdx_id")).toBe(15);
    expect(pointsFor({ spdx_id: "NOASSERTION" }, "spdx_id")).toBe(0);
    expect(pointsFor({ spdx_id: "" }, "spdx_id")).toBe(0);
  });

  it("gives 25 for OSI approval and none without it", () => {
    expect(pointsFor({ osi_approved: true }, "osi_approved")).toBe(25);
    expect(pointsFor({ osi_approved: false }, "osi_approved")).toBe(0);
  });

  it("scores copyleft from none to network", () => {
    expect(pointsFor({ copyleft: "none" }, "copyleft")).toBe(20);
    expect(pointsFor({ copyleft: "weak" }, "copyleft")).toBe(14);
    expect(pointsFor({ copyleft: "strong" }, "copyleft")).toBe(7);
    expect(pointsFor({ copyleft: "network" }, "copyleft")).toBe(3);
    expect(pointsFor({ copyleft: "unknown" }, "copyleft")).toBe(0);
  });

  it("scores license changes with even growth between steps", () => {
    expect(pointsFor({ license_changes_5y: 0 }, "license_changes_5y")).toBe(10);
    expect(pointsFor({ license_changes_5y: 0.5 }, "license_changes_5y")).toBeCloseTo(7.5);
    expect(pointsFor({ license_changes_5y: 1 }, "license_changes_5y")).toBe(5);
    expect(pointsFor({ license_changes_5y: 1.5 }, "license_changes_5y")).toBeCloseTo(2.5);
    expect(pointsFor({ license_changes_5y: 2 }, "license_changes_5y")).toBe(0);
    expect(pointsFor({ license_changes_5y: 4 }, "license_changes_5y")).toBe(0);
  });

  it("gives 10 when the last change was not restrictive and none when it was", () => {
    expect(pointsFor({ last_change_restrictive: false }, "last_change_restrictive")).toBe(10);
    expect(
      pointsFor(
        { license_changes_5y: 1, last_change_restrictive: true },
        "last_change_restrictive",
      ),
    ).toBe(0);
  });

  it("treats no change in five years with null as never restrictive", () => {
    const answer = licenseAnswer(
      project,
      makeFacts({ license_changes_5y: 0, last_change_restrictive: null }),
      asOf,
    );
    expect(reasonFor(answer.reasons, "last_change_restrictive").points).toBe(10);
    expect(answer.missing).toEqual([]);
    expect(answer.number).toBe(100);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });
});

describe("missing facts", () => {
  it("names a missing fact and does not count its points", () => {
    const answer = licenseAnswer(project, makeFacts({ osi_approved: null }), asOf);
    expect(answer.missing).toEqual(["osi_approved"]);
    expect(reasonFor(answer.reasons, "osi_approved").points).toBe(0);
    // 75 of 100 points remain reachable, and all of them are earned.
    expect(answer.number).toBe(100);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("treats a null restrictive change as missing when the license did change", () => {
    const answer = licenseAnswer(
      project,
      makeFacts({ license_changes_5y: 1, last_change_restrictive: null }),
      asOf,
    );
    expect(answer.missing).toEqual(["last_change_restrictive"]);
    expect(reasonFor(answer.reasons, "last_change_restrictive").points).toBe(0);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("gives no number when too few facts are present", () => {
    const facts = ALL_IDS.map((id) => fact(id, null));
    const answer = licenseAnswer(project, facts, asOf);
    expect(answer.missing).toEqual([...ALL_IDS]);
    expect(answer.number).toBeNull();
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });

  it("leaves out a fact not in the list without crashing", () => {
    const facts = makeFacts().filter((item) => item.id !== "spdx_id");
    const answer = licenseAnswer(project, facts, asOf);
    expect(reasonFor(answer.reasons, "spdx_id").points).toBe(0);
    expect(answer.number).toBe(100);
    expect(checkAnswer(answer)).toEqual({ ok: true, valid: true });
  });
});

 describe("license change sentences", () => {
  it.each([
    [0, "The license has not changed in the last five years."],
    [1, "The license changed once in the last five years."],
    [2, "The license changed 2 times in the last five years."],
    [null, "The number of license changes in the last five years could not be read."],
  ] as const)("describes %s", (value, text) => {
    const answer = licenseAnswer(project, makeFacts({ license_changes_5y: value }), asOf);
    expect(reasonFor(answer.reasons, "license_changes_5y").text).toBe(text);
  });
});
