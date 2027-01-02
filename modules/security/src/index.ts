/**
 * The security module.
 *
 * `securityAnswer` is a pure function: the same project, facts and as_of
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
  EXPLOITED_CEILING,
  SECURITY_FACT_IDS,
  SECURITY_RULES,
  isSecurityFactId,
  pointsForRule,
  type SecurityFactId,
  type SecurityRule,
} from "./rules";

export const SECURITY_MODULE = "security";
export const SECURITY_FORMULA_VERSION = "1";

export interface SecurityFactValues {
  scorecard: number | null;
  open_critical: number | null;
  open_high: number | null;
  open_other: number | null;
  exploited: number | null;
  median_fix_days: number | null;
  has_security_policy: boolean | null;
  packages_looked_at: number | null;
  packages_complete: boolean | null;
}

interface SecurityPackages {
  lookedAt: number | null;
  complete: boolean | null;
}

function formatNumber(value: number): string {
  if (Number.isInteger(value)) return String(value);
  const rounded = Math.round(value * 100) / 100;
  return String(rounded);
}

function coerceValue(id: SecurityFactId, value: FactValue): FactValue {
  if (value === null) return null;
  if (id === "has_security_policy") {
    return typeof value === "boolean" ? value : null;
  }
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeFacts(facts: Fact[], as_of: string): Fact[] {
  const byId = new Map<string, Fact>();
  for (const fact of facts) {
    if (!byId.has(fact.id)) byId.set(fact.id, fact);
  }

  const normalized: Fact[] = [];
  for (const id of SECURITY_FACT_IDS) {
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
    if (!isSecurityFactId(fact.id)) {
      normalized.push({ ...fact });
    }
  }

  return normalized;
}

function describeReason(rule: SecurityRule, value: number | boolean, packages: SecurityPackages): string {
  switch (rule.fact_id) {
    case "scorecard":
      return `The OpenSSF Scorecard is ${formatNumber(Number(value))} out of 10.`;
    case "open_critical":
    case "open_high":
    case "open_other": {
      const severity = rule.fact_id === "open_critical" ? "critical " : rule.fact_id === "open_high" ? "high-severity " : "other ";
      const count = Number(value);
      const where = packages.complete === false && packages.lookedAt !== null
        ? `in the ${formatNumber(packages.lookedAt)} ${packages.lookedAt === 1 ? "package" : "packages"} we looked at`
        : "in the latest version";
      if (count === 0) return `No ${severity}vulnerabilities are known ${where}.`;
      return `${formatNumber(count)} ${severity}${count === 1 ? "vulnerability is" : "vulnerabilities are"} known ${where}.`;
    }
    case "median_fix_days":
      return `Half of the vulnerabilities were fixed within ${formatNumber(Number(value))} ${value === 1 ? "day" : "days"}.`;
    case "has_security_policy":
      return value === true ? "It has a security policy." : "It has no security policy.";
    case "exploited":
      return `CISA lists ${formatNumber(Number(value))} exploited ${value === 1 ? "vulnerability" : "vulnerabilities"}.`;
  }
}

function describeMissingReason(rule: SecurityRule): string {
  switch (rule.fact_id) {
    case "scorecard":
      return "The OpenSSF Scorecard value could not be read.";
    case "open_critical":
      return "The count of open critical vulnerabilities could not be read.";
    case "open_high":
      return "The count of open high-severity vulnerabilities could not be read.";
    case "open_other":
      return "The count of other known vulnerabilities could not be read.";
    case "median_fix_days":
      return "The median time to a fixed release could not be read.";
    case "has_security_policy":
      return "Whether the project has a security policy could not be read.";
    case "exploited":
      return "Whether any vulnerabilities are listed as exploited could not be read.";
  }
}

function buildReason(rule: SecurityRule, value: number | boolean, packages: SecurityPackages): Reason {
  const points = pointsForRule(rule, value);
  return {
    id: rule.id,
    text: describeReason(rule, value, packages),
    points,
    max_points: rule.max_points,
    fact_ids: [rule.fact_id],
  };
}

function exploitedReason(exploited: number, cappedNumber: number | null): Reason {
  return {
    id: "exploited_ceiling",
    text: `CISA lists ${formatNumber(exploited)} exploited ${exploited === 1 ? "vulnerability" : "vulnerabilities"}, so the number is capped at ${EXPLOITED_CEILING}.`,
    points: cappedNumber === null ? 0 : cappedNumber,
    max_points: EXPLOITED_CEILING,
    fact_ids: ["exploited"],
  };
}

/**
 * Builds the security answer for a project from its facts.
 */
export function securityAnswer(
  project: ProjectRef,
  facts: Fact[],
  as_of: string,
): Answer {
  const normalized = normalizeFacts(facts, as_of);
  const values = new Map<string, FactValue>();
  for (const fact of normalized) {
    if (isSecurityFactId(fact.id) || fact.id === "packages_looked_at" || fact.id === "packages_complete") {
      values.set(fact.id, fact.value);
    }
  }
  const lookedAt = values.get("packages_looked_at");
  const packages: SecurityPackages = {
    lookedAt: typeof lookedAt === "number" && Number.isFinite(lookedAt) ? lookedAt : null,
    complete: typeof values.get("packages_complete") === "boolean" ? values.get("packages_complete") as boolean : null,
  };

  const reasons: Reason[] = [];
  for (const rule of SECURITY_RULES) {
    const value = values.get(rule.fact_id);
    if (value === null || value === undefined) {
      reasons.push({
        id: rule.id,
        text: describeMissingReason(rule),
        points: 0,
        max_points: rule.max_points,
        fact_ids: [rule.fact_id],
      });
      continue;
    }
    if ("steps" in rule) {
      if (typeof value !== "number") continue;
      reasons.push(buildReason(rule, value, packages));
    } else {
      if (typeof value !== "boolean") continue;
      reasons.push(buildReason(rule, value, packages));
    }
  }

  const base = buildAnswer(
    SECURITY_MODULE,
    project,
    normalized,
    reasons,
    SECURITY_FORMULA_VERSION,
    as_of,
  );

  const exploitedValue = values.get("exploited");
  const exploited =
    typeof exploitedValue === "number" && Number.isFinite(exploitedValue)
      ? exploitedValue
      : 0;

  if (exploited > 0) {
    const capped =
      base.number === null
        ? null
        : Math.min(base.number, EXPLOITED_CEILING);
    return {
      ...base,
      number: capped,
      reasons: [
        exploitedReason(exploited, capped),
        ...base.reasons,
      ],
    };
  }

  return base;
}

export { securityFacts, DEFAULT_SECURITY_FACTS_OPTIONS } from "./facts";
export type { SecurityRead, SecurityFactsOptions } from "./facts";
