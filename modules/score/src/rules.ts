/**
 * The rules for how mature a project is.
 *
 * Every limit and every point value lives in the one table below, so the
 * whole formula can be read in one place. The calculation is pure: the only
 * date it knows is the `as_of` date passed in by the caller.
 */

import type { Fact, FactValue, Reason } from "@wellused/contract";

export const SCORE_FORMULA_VERSION = "2";

export type ScoreRuleKind =
  | "age"
  | "log10"
  | "linear"
  | "version"
  | "boolean";

export interface ScoreRule {
  /** The reason id and the key for the rule. */
  id: string;
  /** The fact this rule reads. */
  fact_id: string;
  /** Points when the rule is fully met. */
  max_points: number;
  /** How the value grows between the edges of the rule. */
  kind: ScoreRuleKind;
  /** The upper limit for age (years), log10 (value) and linear (count). */
  limit?: number;
  /** A short name used in the reason sentence for yes/no facts. */
  label?: string;
}

/**
 * The score table. The maximum points add up to 80.
 *
 * - age: 0 points at 0 years, all 20 at 5 years, evenly in between.
 * - stars: 10 points across powers of ten up to 10,000.
 * - releases_total: 15 points evenly from 0 to 20 releases, then all.
 * - latest_version: 10 points for a stable 1.0.0 or later, with two or three
 *   version parts (an optional leading v is allowed).
 * - yes/no facts: full points for true, none for false.
 */
export const SCORE_RULES: readonly ScoreRule[] = Object.freeze([
  {
    id: "age",
    fact_id: "created_at",
    max_points: 20,
    kind: "age",
    limit: 5,
  },
  {
    id: "stars",
    fact_id: "stars",
    max_points: 10,
    kind: "log10",
    limit: 10000,
  },
  {
    id: "releases_total",
    fact_id: "releases_total",
    max_points: 15,
    kind: "linear",
    limit: 20,
  },
  {
    id: "latest_version",
    fact_id: "latest_version",
    max_points: 10,
    kind: "version",
  },
  {
    id: "has_readme",
    fact_id: "has_readme",
    max_points: 5,
    kind: "boolean",
    label: "a README",
  },
  {
    id: "has_docs",
    fact_id: "has_docs",
    max_points: 8,
    kind: "boolean",
    label: "documentation",
  },
  {
    id: "has_contributing",
    fact_id: "has_contributing",
    max_points: 4,
    kind: "boolean",
    label: "a contributing guide",
  },
  {
    id: "has_governance",
    fact_id: "has_governance",
    max_points: 4,
    kind: "boolean",
    label: "a governance document",
  },
  {
    id: "has_changelog",
    fact_id: "has_changelog",
    max_points: 4,
    kind: "boolean",
    label: "a changelog",
  },
]);

const DAY_MS = 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * DAY_MS;

/** Display settings; these do not affect the score. */
const AGE_DISPLAY = {
  monthsPerYear: 12,
  monthsBelowYears: 2,
  daysBelowMonths: 2,
} as const;

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(Math.max(value, 0), 1);
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  return String(Math.round(value * 10) / 10);
}

function plural(
  count: number,
  one: string,
  many: string,
): string {
  return count === 1 ? one : many;
}

function ageRule(
  rule: ScoreRule,
  value: FactValue,
  as_of: string,
): { points: number; text: string } {
  if (typeof value !== "string") {
    return {
      points: 0,
      text: "The creation date could not be read.",
    };
  }

  const created = Date.parse(value);
  const asOf = Date.parse(as_of);
  if (Number.isNaN(created) || Number.isNaN(asOf)) {
    return {
      points: 0,
      text: "The creation date could not be read.",
    };
  }

  const limit = rule.limit ?? 5;
  const years = Math.max(0, (asOf - created) / YEAR_MS);
  const points = rule.max_points * clamp01(years / limit);
  const days = Math.round(Math.max(0, (asOf - created) / DAY_MS));
  const createdDate = new Date(created);
  const asOfDate = new Date(asOf);
  let months = (asOfDate.getUTCFullYear() - createdDate.getUTCFullYear()) * AGE_DISPLAY.monthsPerYear
    + asOfDate.getUTCMonth() - createdDate.getUTCMonth();
  const anniversary = new Date(created);
  anniversary.setUTCFullYear(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), createdDate.getUTCDate());
  if (anniversary.getTime() > asOf) months -= 1;
  months = Math.max(0, months);
  const displayYears = Math.floor(months / AGE_DISPLAY.monthsPerYear);
  const count = displayYears >= AGE_DISPLAY.monthsBelowYears
    ? displayYears
    : months >= AGE_DISPLAY.daysBelowMonths
      ? months
      : days;
  const unit = displayYears >= AGE_DISPLAY.monthsBelowYears
    ? plural(count, "year", "years")
    : months >= AGE_DISPLAY.daysBelowMonths
      ? plural(count, "month", "months")
      : plural(count, "day", "days");
  return {
    points,
    text: days === 0 ? "The project was created today." : `The project is ${count} ${unit} old.`,
  };
}

function log10Rule(
  rule: ScoreRule,
  value: FactValue,
): { points: number; text: string } {
  if (value === null) {
    return {
      points: 0,
      text: "The number of stars could not be read.",
    };
  }

  if (typeof value !== "number" || !Number.isFinite(value)) {
    return {
      points: 0,
      text: "The number of stars could not be read.",
    };
  }

  const limit = rule.limit ?? 10000;
  const ratio =
    value <= 0
      ? 0
      : value >= limit
        ? 1
        : clamp01(Math.log10(value) / Math.log10(limit));
  const points = rule.max_points * ratio;
  const shown = formatNumber(value);

  return {
    points,
    text: value === 0 ? "It has no stars." : `It has ${shown} ${plural(value, "star", "stars")}.`,
  };
}

function linearRule(
  rule: ScoreRule,
  value: FactValue,
): { points: number; text: string } {
  if (value === null) {
    return {
      points: 0,
      text: "The number of releases could not be read.",
    };
  }
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return {
      points: 0,
      text: "The number of releases could not be read.",
    };
  }

  const limit = rule.limit ?? 20;
  const ratio = value <= 0 ? 0 : value >= limit ? 1 : clamp01(value / limit);
  const points = rule.max_points * ratio;
  const shown = formatNumber(value);
  return {
    points,
    text: value === 0 ? "It has published no releases." : `It has published ${shown} ${plural(value, "release", "releases")}.`,
  };
}

const SEMVER =
  /^v?(\d+)\.(\d+)(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

function isStableOneOrLater(version: string): boolean {
  const match = SEMVER.exec(version.trim());
  if (match === null) return false;
  const major = Number(match[1]);
  const prerelease = match[4];
  if (!Number.isFinite(major) || major < 1) return false;
  return prerelease === undefined || prerelease === "";
}

function versionRule(
  rule: ScoreRule,
  value: FactValue,
): { points: number; text: string } {
  if (value === null) {
    return {
      points: 0,
      text: "The latest version could not be read.",
    };
  }
  if (typeof value !== "string") {
    return {
      points: 0,
      text: "The latest version could not be read.",
    };
  }

  const stable = isStableOneOrLater(value);
  const match = SEMVER.exec(value.trim());
  const suffix = match === null
    ? ""
    : Number(match[1]) < 1
      ? " It is not at 1.0.0 yet."
      : match[4] !== undefined
        ? " It is a pre-release."
        : "";
  return {
    points: stable ? rule.max_points : 0,
    text: `The latest version is ${value.trim()}.${suffix}`,
  };
}

function booleanRule(
  rule: ScoreRule,
  value: FactValue,
): { points: number; text: string } {
  const label = rule.label ?? rule.fact_id;
  if (value === true) {
    return {
      points: rule.max_points,
      text: `It has ${label}.`,
    };
  }
  if (value === false) {
    return {
      points: 0,
      text: `It does not have ${label} yet.`,
    };
  }
  return {
    points: 0,
    text: `Whether it has ${label} could not be read.`,
  };
}

function evaluateRule(
  rule: ScoreRule,
  value: FactValue,
  as_of: string,
): { points: number; text: string } {
  switch (rule.kind) {
    case "age":
      return ageRule(rule, value, as_of);
    case "log10":
      return log10Rule(rule, value);
    case "linear":
      return linearRule(rule, value);
    case "version":
      return versionRule(rule, value);
    case "boolean":
      return booleanRule(rule, value);
  }
}

/**
 * Builds one reason for every rule in the table. Facts that are absent from
 * the list are treated the same as facts with a null value: they earn no
 * points and the answer builder decides whether enough is known for a number.
 */
export function buildScoreReasons(
  facts: readonly Fact[],
  as_of: string,
): Reason[] {
  const values = new Map<string, FactValue>();
  for (const fact of facts) {
    values.set(fact.id, fact.value);
  }

  return SCORE_RULES.map((rule) => {
    const value = values.has(rule.fact_id) ? values.get(rule.fact_id)! : null;
    const result = evaluateRule(rule, value, as_of);
    return {
      id: rule.id,
      text: result.text,
      points: result.points,
      max_points: rule.max_points,
      fact_ids: [rule.fact_id],
    };
  });
}
