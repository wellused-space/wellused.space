/**
 * The security formula in one place.
 *
 * All limits and points live in SECURITY_RULES below. A rule is either a
 * straight line between steps or a yes/no choice. Between two steps the
 * points grow evenly.
 */

export const SECURITY_FACT_IDS = [
  "scorecard",
  "open_critical",
  "open_high",
  "open_other",
  "exploited",
  "median_fix_days",
  "has_security_policy",
] as const;

export type SecurityFactId = (typeof SECURITY_FACT_IDS)[number];

export interface Step {
  /** Fact value at this step. */
  readonly at: number;
  /** Points earned at this step. */
  readonly points: number;
}

export interface LinearRule {
  readonly id: string;
  readonly fact_id: SecurityFactId;
  readonly max_points: number;
  readonly steps: readonly Step[];
}

export interface BooleanRule {
  readonly id: string;
  readonly fact_id: SecurityFactId;
  readonly max_points: number;
  readonly when_true: number;
  readonly when_false: number;
}

export type SecurityRule = LinearRule | BooleanRule;

/** All scored rules, adding up to 100 points. */
export const SECURITY_RULES: readonly SecurityRule[] = [
  {
    id: "scorecard",
    fact_id: "scorecard",
    max_points: 35,
    steps: [
      { at: 0, points: 0 },
      { at: 10, points: 35 },
    ],
  },
  {
    id: "open_critical",
    fact_id: "open_critical",
    max_points: 20,
    steps: [
      { at: 0, points: 20 },
      { at: 1, points: 0 },
    ],
  },
  {
    id: "open_high",
    fact_id: "open_high",
    max_points: 15,
    steps: [
      { at: 0, points: 15 },
      { at: 1, points: 5 },
      { at: 2, points: 0 },
    ],
  },
  {
    id: "open_other",
    fact_id: "open_other",
    max_points: 5,
    steps: [
      { at: 0, points: 5 },
      { at: 5, points: 0 },
    ],
  },
  {
    id: "median_fix_days",
    fact_id: "median_fix_days",
    max_points: 15,
    steps: [
      { at: 7, points: 15 },
      { at: 90, points: 0 },
    ],
  },
  {
    id: "has_security_policy",
    fact_id: "has_security_policy",
    max_points: 10,
    when_true: 10,
    when_false: 0,
  },
];

/** When any vulnerability is known to be exploited, the number is capped here. */
export const EXPLOITED_CEILING = 20;

/** Points for one step-wise rule at a number value. */
export function pointsForNumber(rule: LinearRule, value: number): number {
  const steps = rule.steps;
  if (steps.length === 0) return 0;

  const first = steps[0];
  if (first === undefined) return 0;
  if (value <= first.at) return first.points;

  for (let i = 1; i < steps.length; i += 1) {
    const previous = steps[i - 1];
    const next = steps[i];
    if (previous === undefined || next === undefined) continue;
    if (value <= next.at) {
      const span = next.at - previous.at;
      if (span <= 0) return next.points;
      const share = (value - previous.at) / span;
      return previous.points + share * (next.points - previous.points);
    }
  }

  const last = steps[steps.length - 1];
  return last === undefined ? 0 : last.points;
}

/** Points for one rule, clamped to 0..max_points. */
export function pointsForRule(
  rule: SecurityRule,
  value: number | boolean,
): number {
  let points: number;
  if ("steps" in rule) {
    points = typeof value === "number" ? pointsForNumber(rule, value) : 0;
  } else {
    points = value === true ? rule.when_true : rule.when_false;
  }
  if (!Number.isFinite(points)) return 0;
  return Math.min(Math.max(points, 0), rule.max_points);
}

export function isSecurityFactId(value: string): value is SecurityFactId {
  return (SECURITY_FACT_IDS as readonly string[]).includes(value);
}
