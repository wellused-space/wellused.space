/**
 * The rules for whether a project's license can be used, and whether its
 * terms changed.
 *
 * Every limit and every point value lives in the one table below, so the
 * whole formula can be read in one place. The calculation is pure: the only
 * date it knows is the `as_of` date passed in by the caller.
 */

import type { Fact, FactValue, Reason } from "@wellused/contract";

export const LICENSE_FORMULA_VERSION = "1";

export type LicenseRuleKind =
  | "boolean"
  | "known_spdx"
  | "choice"
  | "steps"
  | "restrictive";

export interface LicenseRule {
  /** The reason id and the key for the rule. */
  id: string;
  /** The fact this rule reads. */
  fact_id: string;
  /** Points when the rule is fully met. */
  max_points: number;
  /** How the value turns into points. */
  kind: LicenseRuleKind;
  /** A short name used in the reason sentence for yes/no facts. */
  label?: string;
  /** Points for each known answer of a "choice" fact. */
  choices?: Readonly<Record<string, number>>;
  /** Points at each whole step of a "steps" fact, even growth in between. */
  step_points?: readonly number[];
  /** A second fact that makes a null value meaningful. */
  depends_on?: string;
}

/**
 * The license table. The maximum points add up to 100.
 *
 * - has_license_file: 20 points for true, none for false.
 * - spdx_id: 15 points for a known SPDX id other than NOASSERTION.
 * - osi_approved: 25 points for true, none for false.
 * - copyleft: 20 for none, 14 for weak, 7 for strong, 3 for network.
 * - license_changes_5y: 10 for none, 5 for one, 0 for two or more, evenly
 *   in between.
 * - last_change_restrictive: 10 when false, and also 10 when it is null
 *   because license_changes_5y is 0 (the license never changed).
 */
export const LICENSE_RULES: readonly LicenseRule[] = Object.freeze([
  {
    id: "has_license_file",
    fact_id: "has_license_file",
    max_points: 20,
    kind: "boolean",
    label: "a license file",
  },
  {
    id: "spdx_id",
    fact_id: "spdx_id",
    max_points: 15,
    kind: "known_spdx",
  },
  {
    id: "osi_approved",
    fact_id: "osi_approved",
    max_points: 25,
    kind: "boolean",
    label: "OSI approval",
  },
  {
    id: "copyleft",
    fact_id: "copyleft",
    max_points: 20,
    kind: "choice",
    choices: Object.freeze({
      none: 20,
      weak: 14,
      strong: 7,
      network: 3,
    }),
  },
  {
    id: "license_changes_5y",
    fact_id: "license_changes_5y",
    max_points: 10,
    kind: "steps",
    step_points: Object.freeze([10, 5]),
  },
  {
    id: "last_change_restrictive",
    fact_id: "last_change_restrictive",
    max_points: 10,
    kind: "restrictive",
    depends_on: "license_changes_5y",
  },
]);

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 10) / 10);
}

function displayValue(value: FactValue): string {
  if (value === null) return "missing";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") return formatNumber(value);
  return value;
}

function booleanRule(
  rule: LicenseRule,
  value: FactValue,
): { points: number; text: string } {
  const label = rule.label ?? rule.fact_id;
  if (value === true) {
    return {
      points: rule.max_points,
      text: `It has ${label} (true).`,
    };
  }
  if (value === false) {
    return {
      points: 0,
      text: `It does not have ${label} yet (false).`,
    };
  }
  return {
    points: 0,
    text: `It is not known yet whether it has ${label} (${displayValue(value)}).`,
  };
}

function knownSpdxRule(
  rule: LicenseRule,
  value: FactValue,
): { points: number; text: string } {
  if (value === null) {
    return {
      points: 0,
      text: "The license of the latest release is not known yet (missing).",
    };
  }
  if (typeof value !== "string") {
    return {
      points: 0,
      text: `The license of the latest release could not be read (${displayValue(value)}).`,
    };
  }
  const trimmed = value.trim();
  if (trimmed === "" || trimmed.toUpperCase() === "NOASSERTION") {
    const shown = trimmed === "" ? '""' : value;
    return {
      points: 0,
      text: `The latest release does not name a known license (${shown}).`,
    };
  }
  return {
    points: rule.max_points,
    text: `The latest release is under the ${value} license (${value}).`,
  };
}

function choiceRule(
  rule: LicenseRule,
  value: FactValue,
): { points: number; text: string } {
  if (value === null) {
    return {
      points: 0,
      text: "The copyleft terms of the license are not known yet (missing).",
    };
  }
  if (typeof value !== "string") {
    return {
      points: 0,
      text: `The copyleft terms of the license could not be read (${displayValue(value)}).`,
    };
  }
  const choices = rule.choices ?? {};
  const known = Object.prototype.hasOwnProperty.call(choices, value);
  if (!known) {
    return {
      points: 0,
      text: `The copyleft terms are not one of the known kinds (${value}).`,
    };
  }
  const points = choices[value] ?? 0;
  if (value === "none") {
    return {
      points,
      text: "The license has no copyleft terms (none).",
    };
  }
  return {
    points,
    text: `The license has ${value} copyleft terms (${value}).`,
  };
}

function clampCount(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return value;
}

function stepsRule(
  rule: LicenseRule,
  value: FactValue,
): { points: number; text: string } {
  if (value === null) {
    return {
      points: 0,
      text: "The number of license changes in the last five years is not known yet (missing).",
    };
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return {
      points: 0,
      text: `The number of license changes could not be read (${displayValue(value)}).`,
    };
  }

  const steps = rule.step_points ?? [];
  const count = clampCount(value);
  let points = 0;
  if (count < steps.length) {
    const lower = Math.floor(count);
    const fraction = count - lower;
    const from = steps[lower] ?? 0;
    const to = steps[lower + 1] ?? 0;
    points = from + (to - from) * fraction;
  }
  const shown = formatNumber(value);
  if (count === 0) {
    return {
      points,
      text: "The license has not changed in the last five years (0).",
    };
  }
  if (count === 1) {
    return {
      points,
      text: "The license changed once in the last five years (1).",
    };
  }
  return {
    points,
    text: `The license changed ${shown} times in the last five years (${shown}).`,
  };
}

function restrictiveRule(
  rule: LicenseRule,
  value: FactValue,
  values: ReadonlyMap<string, FactValue>,
): { points: number; text: string; fact_ids?: string[] } {
  if (value === false) {
    return {
      points: rule.max_points,
      text: "The last license change did not tighten the terms (false).",
    };
  }
  if (value === true) {
    return {
      points: 0,
      text: "The last license change tightened the terms (true).",
    };
  }
  if (value === null) {
    const dependency = rule.depends_on;
    const changes =
      dependency === undefined ? null : (values.get(dependency) ?? null);
    if (dependency !== undefined && changes === 0) {
      return {
        points: rule.max_points,
        text: "The license has never changed, so there is no restrictive change (0).",
        fact_ids: [dependency],
      };
    }
    return {
      points: 0,
      text: "It is not known yet whether the last license change was restrictive (missing).",
    };
  }
  return {
    points: 0,
    text: `It could not be read whether the last license change was restrictive (${displayValue(value)}).`,
  };
}

function evaluateRule(
  rule: LicenseRule,
  value: FactValue,
  values: ReadonlyMap<string, FactValue>,
): { points: number; text: string; fact_ids?: string[] } {
  switch (rule.kind) {
    case "boolean":
      return booleanRule(rule, value);
    case "known_spdx":
      return knownSpdxRule(rule, value);
    case "choice":
      return choiceRule(rule, value);
    case "steps":
      return stepsRule(rule, value);
    case "restrictive":
      return restrictiveRule(rule, value, values);
  }
}

/**
 * A null `last_change_restrictive` with zero changes in five years is not a
 * missing fact: it means the license never changed. Such a fact is left out
 * of the answer so it is not listed as missing.
 */
export function normalizeLicenseFacts(facts: readonly Fact[]): Fact[] {
  let neverChanged = false;
  for (const fact of facts) {
    if (fact.id === "license_changes_5y" && fact.value === 0) {
      neverChanged = true;
    }
  }
  if (!neverChanged) return [...facts];
  return facts.filter(
    (fact) => !(fact.id === "last_change_restrictive" && fact.value === null),
  );
}

/**
 * Builds one reason for every rule in the table. Facts that are absent from
 * the list are treated the same as facts with a null value: they earn no
 * points and the answer builder decides whether enough is known for a number.
 */
export function buildLicenseReasons(
  facts: readonly Fact[],
  _as_of: string,
): Reason[] {
  const values = new Map<string, FactValue>();
  for (const fact of facts) {
    values.set(fact.id, fact.value);
  }

  return LICENSE_RULES.map((rule) => {
    const value = values.has(rule.fact_id) ? values.get(rule.fact_id)! : null;
    const result = evaluateRule(rule, value, values);
    return {
      id: rule.id,
      text: result.text,
      points: result.points,
      max_points: rule.max_points,
      fact_ids: result.fact_ids ?? [rule.fact_id],
    };
  });
}
