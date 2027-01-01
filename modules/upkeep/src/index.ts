/**
 * The upkeep module.
 *
 * `upkeepAnswer` is a pure function: the same project, facts and as_of
 * always give the same answer. It reads no clock, no network and no other
 * module.
 */

import {
  buildAnswer,
  type Answer,
  type Fact,
  type FactValue,
  type ProjectRef,
  type Reason,
} from "@wellused/contract";
import {
  ARCHIVED_NUMBER,
  DAY_MS,
  UPKEEP_FACT_IDS,
  UPKEEP_FORMULA_VERSION,
  UPKEEP_RULES,
  isUpkeepFactId,
  pointsForRule,
  type UpkeepFactId,
  type UpkeepRule,
} from "./rules";

export {
  ARCHIVED_NUMBER,
  UPKEEP_FACT_IDS,
  UPKEEP_FORMULA_VERSION,
  UPKEEP_RULES,
  isUpkeepFactId,
  pointsForNumber,
  pointsForRule,
  type UpkeepFactId,
  type UpkeepRule,
  type UpkeepStep,
} from "./rules";

export const UPKEEP_MODULE = "upkeep";

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (Number.isInteger(value)) return String(value);
  return String(Math.round(value * 100) / 100);
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

function coerceValue(id: UpkeepFactId, value: FactValue): FactValue {
  if (value === null) return null;
  if (id === "last_commit_at" || id === "last_release_at") {
    return typeof value === "string" ? value : null;
  }
  if (id === "archived") {
    return typeof value === "boolean" ? value : null;
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeFacts(facts: readonly Fact[], as_of: string): Fact[] {
  const byId = new Map<string, Fact>();
  for (const fact of facts) {
    if (!byId.has(fact.id)) byId.set(fact.id, fact);
  }

  const normalized: Fact[] = [];
  for (const id of UPKEEP_FACT_IDS) {
    const found = byId.get(id);
    if (found === undefined) {
      normalized.push({
        id,
        value: null,
        source: "not read",
        url: null,
        read_at: as_of,
      });
    } else {
      normalized.push({
        ...found,
        value: coerceValue(id, found.value),
      });
    }
  }

  for (const fact of facts) {
    if (!isUpkeepFactId(fact.id)) {
      normalized.push({ ...fact });
    }
  }

  return normalized;
}

function describeMissingReason(rule: UpkeepRule): string {
  switch (rule.fact_id) {
    case "last_commit_at":
      return "The date of the last commit is not known yet (missing).";
    case "last_release_at":
      return "The date of the last release is not known yet (missing).";
    case "active_maintainers_90d":
      return "The number of active maintainers in the last 90 days is not known yet (missing).";
    case "top_maintainer_share":
      return "The share of changes made by one person is not known yet (missing).";
    case "median_issue_answer_days":
      return "The median time to answer an issue is not known yet (missing).";
    case "median_pr_answer_days":
      return "The median time to answer a pull request is not known yet (missing).";
    case "archived":
      return "Whether the project is archived is not known yet (missing).";
  }
}

function dateReason(
  rule: UpkeepRule,
  text: string,
  as_of: string,
): { points: number; text: string } {
  const parsedText = Date.parse(text);
  const parsedAsOf = Date.parse(as_of);
  if (Number.isNaN(parsedText) || Number.isNaN(parsedAsOf)) {
    return {
      points: 0,
      text: `The ${rule.id === "last_commit_at" ? "last commit" : "last release"} date could not be read (${text}).`,
    };
  }

  const days = Math.max(0, (parsedAsOf - parsedText) / DAY_MS);
  const points = pointsForRule(rule, days);
  const shown = formatNumber(days);
  if (rule.id === "last_commit_at") {
    return {
      points,
      text: `The last commit was ${shown} ${plural(Number(shown), "day", "days")} ago, on ${text}.`,
    };
  }
  return {
    points,
    text: `The last release was ${shown} ${plural(Number(shown), "day", "days")} ago, on ${text}.`,
  };
}

function numberReason(
  rule: UpkeepRule,
  value: number,
): { points: number; text: string } {
  const points = pointsForRule(rule, value);
  switch (rule.fact_id) {
    case "active_maintainers_90d": {
      const shown = formatNumber(value);
      return {
        points,
        text: `There ${value === 1 ? "was" : "were"} ${shown} active ${plural(value, "maintainer", "maintainers")} in the last 90 days.`,
      };
    }
    case "top_maintainer_share": {
      const shown = formatNumber(value);
      const percent = formatNumber(Math.round(value * 1000) / 10);
      return {
        points,
        text: `One person made ${percent}% of the changes in the last year (share ${shown}).`,
      };
    }
    case "median_issue_answer_days": {
      const shown = formatNumber(value);
      return {
        points,
        text: `The median time to answer an issue was ${shown} ${plural(value, "day", "days")}.`,
      };
    }
    case "median_pr_answer_days": {
      const shown = formatNumber(value);
      return {
        points,
        text: `The median time to answer a pull request was ${shown} ${plural(value, "day", "days")}.`,
      };
    }
    default:
      return { points, text: `The value is ${formatNumber(value)}.` };
  }
}

function evaluateRule(
  rule: UpkeepRule,
  value: FactValue,
  as_of: string,
): { points: number; text: string } {
  if (rule.kind === "days_since") {
    if (typeof value === "string") return dateReason(rule, value, as_of);
    return { points: 0, text: describeMissingReason(rule) };
  }

  if (typeof value === "number" && Number.isFinite(value)) {
    return numberReason(rule, value);
  }
  return { points: 0, text: describeMissingReason(rule) };
}

/**
 * Builds one reason for every scored rule in the table. Facts that are absent
 * are treated like facts with a null value: they earn no points and the
 * answer builder decides whether enough is known for a number.
 */
export function buildUpkeepReasons(
  facts: readonly Fact[],
  as_of: string,
): Reason[] {
  const values = new Map<string, FactValue>();
  for (const fact of facts) {
    values.set(fact.id, fact.value);
  }

  return UPKEEP_RULES.map((rule) => {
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

function archivedReason(): Reason {
  return {
    id: "archived",
    text: "The project is archived (true), so the number is 0.",
    points: 0,
    max_points: 100,
    fact_ids: ["archived"],
  };
}

/**
 * Builds the upkeep answer for a project from its facts.
 */
export function upkeepAnswer(
  project: ProjectRef,
  facts: readonly Fact[],
  as_of: string,
): Answer {
  const normalized = normalizeFacts(facts, as_of);
  const reasons = buildUpkeepReasons(normalized, as_of);

  const base = buildAnswer(
    UPKEEP_MODULE,
    project,
    normalized,
    reasons,
    UPKEEP_FORMULA_VERSION,
    as_of,
  );

  const archivedFact = normalized.find((fact) => fact.id === "archived");
  if (archivedFact?.value === true) {
    return {
      ...base,
      number: ARCHIVED_NUMBER,
      reasons: [archivedReason(), ...base.reasons],
    };
  }

  return base;
}

export { upkeepFacts, DEFAULT_UPKEEP_FACTS_OPTIONS, type UpkeepRead, type UpkeepFactsOptions } from "./facts";
