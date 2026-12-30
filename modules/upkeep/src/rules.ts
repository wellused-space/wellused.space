/**
 * The upkeep formula in one place.
 *
 * All limits and points live in UPKEEP_RULES below, so the whole formula can
 * be read in one place. Between two steps the points grow evenly. The
 * calculation is pure: the only date it knows is the `as_of` date passed in.
 */

export const UPKEEP_FORMULA_VERSION = "1";

export const UPKEEP_FACT_IDS = [
  "last_commit_at",
  "last_release_at",
  "active_maintainers_90d",
  "top_maintainer_share",
  "median_issue_answer_days",
  "median_pr_answer_days",
  "archived",
] as const;

export type UpkeepFactId = (typeof UPKEEP_FACT_IDS)[number];

export interface UpkeepStep {
  /** Fact value at this step. For date rules this is days before as_of. */
  readonly at: number;
  /** Points earned at this step. */
  readonly points: number;
}

export interface UpkeepRule {
  readonly id: string;
  readonly fact_id: UpkeepFactId;
  readonly max_points: number;
  readonly kind: "days_since" | "number";
  readonly steps: readonly UpkeepStep[];
}

/**
 * The upkeep table. The maximum points add up to 100.
 *
 * - last_commit_at: all 20 up to 30 days old, none at 365 days.
 * - last_release_at: all 15 up to 180 days old, none at 730 days.
 * - active_maintainers_90d: 0 for none, 10 for one, 18 for two, all 25 at three.
 * - top_maintainer_share: all 15 at 0.5 or less, none at 1.
 * - median_issue_answer_days: all 12 up to 3 days, none at 60 days.
 * - median_pr_answer_days: all 13 up to 3 days, none at 60 days.
 */
export const UPKEEP_RULES: readonly UpkeepRule[] = Object.freeze([
  {
    id: "last_commit_at",
    fact_id: "last_commit_at",
    max_points: 20,
    kind: "days_since",
    steps: [
      { at: 30, points: 20 },
      { at: 365, points: 0 },
    ],
  },
  {
    id: "last_release_at",
    fact_id: "last_release_at",
    max_points: 15,
    kind: "days_since",
    steps: [
      { at: 180, points: 15 },
      { at: 730, points: 0 },
    ],
  },
  {
    id: "active_maintainers_90d",
    fact_id: "active_maintainers_90d",
    max_points: 25,
    kind: "number",
    steps: [
      { at: 0, points: 0 },
      { at: 1, points: 10 },
      { at: 2, points: 18 },
      { at: 3, points: 25 },
    ],
  },
  {
    id: "top_maintainer_share",
    fact_id: "top_maintainer_share",
    max_points: 15,
    kind: "number",
    steps: [
      { at: 0.5, points: 15 },
      { at: 1, points: 0 },
    ],
  },
  {
    id: "median_issue_answer_days",
    fact_id: "median_issue_answer_days",
    max_points: 12,
    kind: "number",
    steps: [
      { at: 3, points: 12 },
      { at: 60, points: 0 },
    ],
  },
  {
    id: "median_pr_answer_days",
    fact_id: "median_pr_answer_days",
    max_points: 13,
    kind: "number",
    steps: [
      { at: 3, points: 13 },
      { at: 60, points: 0 },
    ],
  },
]);

/** An archived project gets this number, whatever the other facts say. */
export const ARCHIVED_NUMBER = 0;

/** Points for one step-wise rule at a number value. */
export function pointsForNumber(rule: UpkeepRule, value: number): number {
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
  rule: UpkeepRule,
  value: number,
): number {
  const points = pointsForNumber(rule, value);
  if (!Number.isFinite(points)) return 0;
  return Math.min(Math.max(points, 0), rule.max_points);
}

export const DAY_MS = 24 * 60 * 60 * 1000;

export function isUpkeepFactId(value: string): value is UpkeepFactId {
  return (UPKEEP_FACT_IDS as readonly string[]).includes(value);
}
