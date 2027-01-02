/**
 * The shape of every answer, and the pure calculations and checks around it.
 *
 * Nothing in this file reads the clock, the network or a random value.
 */

export interface ProjectRef {
  host: "github.com";
  owner: string;
  name: string;
}

export type FactValue = number | string | boolean | null;

export interface Fact {
  id: string;
  value: FactValue;
  source: string;
  url: string | null;
  read_at: string;
}

export interface Reason {
  id: string;
  text: string;
  points: number;
  max_points: number;
  fact_ids: string[];
}

export interface Answer {
  module: string;
  project: ProjectRef;
  number: number | null;
  known_share: number;
  reasons: Reason[];
  missing: string[];
  facts: Fact[];
  formula_version: string;
  as_of: string;
}

/**
 * Limits used when building an answer. They are settings so that a change to
 * a limit is a configuration change, not a change to the formula.
 */
export interface AnswerSettings {
  /** Share of all possible points that must be reachable for a number. */
  minReachableShare: number;
  minScore: number;
  maxScore: number;
  /** Most decimal places shown for the points of a reason. */
  pointsDecimals: number;
}

export const DEFAULT_ANSWER_SETTINGS: Readonly<AnswerSettings> = Object.freeze({
  minReachableShare: 0.5,
  minScore: 0,
  maxScore: 100,
  pointsDecimals: 1,
});

export type AnswerCheck =
  | { ok: true; valid: true }
  | { ok: false; valid: false; error: string };

const ISO_TEXT =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

const OWNER_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const REPO_PATTERN = /^[A-Za-z0-9._-]{1,100}$/;

function isValidOwner(owner: string): boolean {
  return OWNER_PATTERN.test(owner) && !owner.includes("--");
}

function isValidRepoName(name: string): boolean {
  return REPO_PATTERN.test(name) && name !== "." && name !== "..";
}

function isIsoText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ISO_TEXT.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

/**
 * Parses "owner/name" or a GitHub address into a ProjectRef.
 *
 * Only names GitHub allows are accepted. Owner and name are folded to lower
 * case so that comparing two projects ignores case.
 */
export function parseProject(text: string): ProjectRef | null {
  if (typeof text !== "string") return null;
  const raw = text.trim();
  if (raw === "" || /\s/.test(raw)) return null;

  let owner: string;
  let name: string;

  const looksLikeAddress =
    raw.includes("://") ||
    /^(?:www\.)?github\.com\//i.test(raw) ||
    /^(?:www\.)?github\.com$/i.test(raw);

  if (looksLikeAddress) {
    let rest = raw;
    const schemeMatch = /^([A-Za-z][A-Za-z0-9+.-]*):\/\//.exec(rest);
    if (schemeMatch !== null) {
      const scheme = (schemeMatch[1] ?? "").toLowerCase();
      if (scheme !== "http" && scheme !== "https") return null;
      rest = rest.slice(schemeMatch[0].length);
    }
    const hostMatch = /^((?:www\.)?github\.com)(\/.*)?$/i.exec(rest);
    if (hostMatch === null) return null;
    const pathPart = hostMatch[2];
    if (pathPart === undefined) return null;
    if (/[?#]/.test(pathPart)) return null;

    const path = pathPart.replace(/\/+$/, "");
    if (!path.startsWith("/")) return null;
    const parts = path.slice(1).split("/");
    if (parts.length !== 2) return null;
    const [rawOwner, rawName] = parts;
    if (rawOwner === undefined || rawName === undefined) return null;
    if (rawOwner === "" || rawName === "") return null;
    owner = rawOwner;
    name = rawName.endsWith(".git") ? rawName.slice(0, -4) : rawName;
  } else {
    const parts = raw.split("/");
    if (parts.length !== 2) return null;
    const [rawOwner, rawName] = parts;
    if (rawOwner === undefined || rawName === undefined) return null;
    owner = rawOwner;
    name = rawName;
  }

  if (!isValidOwner(owner) || !isValidRepoName(name)) return null;

  return {
    host: "github.com",
    owner: owner.toLowerCase(),
    name: name.toLowerCase(),
  };
}

function resolveSettings(settings: Partial<AnswerSettings> | undefined): AnswerSettings {
  const merged: AnswerSettings = {
    ...DEFAULT_ANSWER_SETTINGS,
    ...settings,
  };
  if (
    !Number.isFinite(merged.minReachableShare) ||
    merged.minReachableShare < 0 ||
    merged.minReachableShare > 1
  ) {
    throw new RangeError("minReachableShare must be between 0 and 1");
  }
  if (
    !Number.isInteger(merged.pointsDecimals) ||
    merged.pointsDecimals < 0 ||
    merged.pointsDecimals > 20
  ) {
    throw new RangeError("pointsDecimals must be a whole number from 0 to 20");
  }
  if (
    !Number.isFinite(merged.minScore) ||
    !Number.isFinite(merged.maxScore) ||
    merged.maxScore <= merged.minScore
  ) {
    throw new RangeError("score range must be finite with maxScore above minScore");
  }
  return merged;
}

function clampPoints(points: number, maxPoints: number): number {
  if (!Number.isFinite(points) || !Number.isFinite(maxPoints) || maxPoints <= 0) {
    return 0;
  }
  return Math.min(Math.max(points, 0), maxPoints);
}

function roundPoints(
  points: number,
  maxPoints: number,
  decimals: number,
): number {
  const clamped = clampPoints(points, maxPoints);
  const factor = 10 ** decimals;
  const rounded = Math.round((clamped + Number.EPSILON) * factor) / factor;
  return Math.min(Math.max(rounded, 0), maxPoints);
}

/**
 * Builds an Answer from facts and reasons.
 *
 * - Facts with a null value are listed in `missing`.
 * - A reason whose fact ids include a missing fact does not count.
 * - The number is the share of reachable points earned, rounded to a whole
 *   number, or null when less than `minReachableShare` of all points is
 *   reachable.
 */
export function buildAnswer(
  module: string,
  project: ProjectRef,
  facts: Fact[],
  reasons: Reason[],
  formula_version: string,
  as_of: string,
  settings?: Partial<AnswerSettings>,
): Answer {
  const limits = resolveSettings(settings);

  const missing: string[] = [];
  const missingSet = new Set<string>();
  const presentIds = new Set<string>();
  for (const fact of facts) {
    if (fact.value === null) {
      if (!missingSet.has(fact.id)) {
        missingSet.add(fact.id);
        missing.push(fact.id);
      }
    } else {
      presentIds.add(fact.id);
    }
  }

  let totalMax = 0;
  let reachableMax = 0;
  let earned = 0;

  for (const reason of reasons) {
    if (!Number.isFinite(reason.max_points) || reason.max_points <= 0) continue;
    const maxPoints = reason.max_points;
    totalMax += maxPoints;

    const hasAllFacts = reason.fact_ids.every((id) => presentIds.has(id));
    if (!hasAllFacts) continue;

    reachableMax += maxPoints;
    earned += clampPoints(reason.points, maxPoints);
  }

  const knownShare = totalMax > 0 ? reachableMax / totalMax : 0;
  let score: number | null = null;
  if (totalMax > 0 && reachableMax > 0) {
    if (knownShare >= limits.minReachableShare) {
      const span = limits.maxScore - limits.minScore;
      score = Math.round((earned / reachableMax) * span + limits.minScore);
      score = Math.min(Math.max(score, limits.minScore), limits.maxScore);
    }
  }

  return {
    module,
    project: { ...project },
    number: score,
    known_share: knownShare,
    reasons: reasons.map((reason) => ({
      ...reason,
      points: roundPoints(reason.points, reason.max_points, limits.pointsDecimals),
      fact_ids: [...reason.fact_ids],
    })),
    missing,
    facts: facts.map((fact) => ({ ...fact })),
    formula_version,
    as_of,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(error: string): AnswerCheck {
  return { ok: false, valid: false, error };
}

function checkProject(value: unknown): string | null {
  if (!isRecord(value)) return "project must be an object";
  if (value.host !== "github.com") return "project.host must be \"github.com\"";
  if (typeof value.owner !== "string" || !isValidOwner(value.owner)) {
    return "project.owner is not a valid GitHub owner";
  }
  if (typeof value.name !== "string" || !isValidRepoName(value.name)) {
    return "project.name is not a valid GitHub repository name";
  }
  return null;
}

function checkReason(value: unknown, index: number): string | null {
  const at = `reasons[${index}]`;
  if (!isRecord(value)) return `${at} must be an object`;
  if (typeof value.id !== "string" || value.id.trim() === "") {
    return `${at}.id must be a non-empty string`;
  }
  if (typeof value.text !== "string" || value.text.trim() === "") {
    return `${at}.text must be a non-empty string`;
  }
  if (
    typeof value.max_points !== "number" ||
    !Number.isFinite(value.max_points) ||
    value.max_points <= 0
  ) {
    return `${at}.max_points must be a positive number`;
  }
  if (
    typeof value.points !== "number" ||
    !Number.isFinite(value.points) ||
    value.points < 0
  ) {
    return `${at}.points must be a number of at least 0`;
  }
  if (value.points > value.max_points) {
    return `${at}.points must not be greater than max_points`;
  }
  if (!Array.isArray(value.fact_ids)) {
    return `${at}.fact_ids must be an array of strings`;
  }
  for (let i = 0; i < value.fact_ids.length; i += 1) {
    const id = value.fact_ids[i];
    if (typeof id !== "string" || id.trim() === "") {
      return `${at}.fact_ids[${i}] must be a non-empty string`;
    }
  }
  return null;
}

function checkFact(value: unknown, index: number): string | null {
  const at = `facts[${index}]`;
  if (!isRecord(value)) return `${at} must be an object`;
  if (typeof value.id !== "string" || value.id.trim() === "") {
    return `${at}.id must be a non-empty string`;
  }
  const factValue = value.value;
  const validValue =
    factValue === null ||
    typeof factValue === "string" ||
    typeof factValue === "boolean" ||
    (typeof factValue === "number" && Number.isFinite(factValue));
  if (!validValue) {
    return `${at}.value must be a finite number, a string, a boolean or null`;
  }
  if (typeof value.source !== "string" || value.source.trim() === "") {
    return `${at}.source must be a non-empty string`;
  }
  if (value.url !== null && (typeof value.url !== "string" || value.url.trim() === "")) {
    return `${at}.url must be a non-empty string or null`;
  }
  if (!isIsoText(value.read_at)) {
    return `${at}.read_at must be an ISO date and time`;
  }
  return null;
}

/**
 * Checks an unknown value against the Answer shape. Returns ok, or the first
 * thing that is wrong.
 */
export function checkAnswer(value: unknown): AnswerCheck {
  if (!isRecord(value)) return fail("answer must be an object");

  if (typeof value.module !== "string" || value.module.trim() === "") {
    return fail("module must be a non-empty string");
  }

  const projectError = checkProject(value.project);
  if (projectError !== null) return fail(projectError);

  if (value.number !== null) {
    if (
      typeof value.number !== "number" ||
      !Number.isFinite(value.number) ||
      !Number.isInteger(value.number) ||
      value.number < 0 ||
      value.number > 100
    ) {
      return fail("number must be a whole number from 0 to 100 or null");
    }
  }

  if (typeof value.known_share !== "number" || !Number.isFinite(value.known_share) || value.known_share < 0 || value.known_share > 1) {
    return fail("known_share must be a finite number from 0 to 1");
  }

  if (!Array.isArray(value.reasons)) {
    return fail("reasons must be an array");
  }
  for (let i = 0; i < value.reasons.length; i += 1) {
    const reasonError = checkReason(value.reasons[i], i);
    if (reasonError !== null) return fail(reasonError);
  }

  if (!Array.isArray(value.missing)) {
    return fail("missing must be an array of fact ids");
  }
  const missing = new Set<string>();
  for (let i = 0; i < value.missing.length; i += 1) {
    const id = value.missing[i];
    if (typeof id !== "string" || id.trim() === "") {
      return fail(`missing[${i}] must be a non-empty string`);
    }
    if (missing.has(id)) {
      return fail(`missing[${i}] repeats a missing fact id`);
    }
    missing.add(id);
  }

  if (!Array.isArray(value.facts)) {
    return fail("facts must be an array");
  }
  const factIds = new Set<string>();
  const nullFactIds = new Set<string>();
  for (let i = 0; i < value.facts.length; i += 1) {
    const fact = value.facts[i];
    const factError = checkFact(fact, i);
    if (factError !== null) return fail(factError);
    const record = fact as Record<string, unknown>;
    const id = record.id as string;
    if (factIds.has(id)) {
      return fail(`facts[${i}].id repeats an earlier fact id`);
    }
    factIds.add(id);
    if (record.value === null) nullFactIds.add(id);
  }

  for (const id of missing) {
    if (!factIds.has(id)) {
      return fail(`missing lists unknown fact id "${id}"`);
    }
    if (!nullFactIds.has(id)) {
      return fail(`missing lists fact "${id}" whose value is not null`);
    }
  }
  for (const id of nullFactIds) {
    if (!missing.has(id)) {
      return fail(`fact "${id}" has a null value and must be listed in missing`);
    }
  }

  if (typeof value.formula_version !== "string" || value.formula_version.trim() === "") {
    return fail("formula_version must be a non-empty string");
  }

  if (!isIsoText(value.as_of)) {
    return fail("as_of must be an ISO date and time");
  }

  return { ok: true, valid: true };
}

export function isAnswer(value: unknown): value is Answer {
  return checkAnswer(value).ok;
}
