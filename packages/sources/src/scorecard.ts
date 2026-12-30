/**
 * Reads the OpenSSF Scorecard of a project.
 *
 * The network, clock, wait function and all limits come from the caller
 * through the reader options. Nothing here scores or judges a project: it
 * only turns the source answer into plain data.
 */

import {
  nullableDate,
  nullableNumber,
  nullableText,
  readJson,
  type ReadJsonOptions,
} from "./reader";

/** The parts of a project needed to ask the Scorecard API. */
export interface ScorecardProject {
  host: string;
  owner: string;
  name: string;
}

export interface ScorecardCheck {
  name: string | null;
  score: number | null;
}

export interface Scorecard {
  /** The overall score from 0 to 10, or null when the source left it out. */
  score: number | null;
  /** The date of the scan, or null when the source left it out. */
  date: string | null;
  /** The checks with their names and scores, or null when absent. */
  checks: ScorecardCheck[] | null;
}

export type ScorecardResult =
  | { ok: true; value: Scorecard; read_at: string }
  | { ok: false; reason: string; read_at: string };

export interface ScorecardOptions extends ReadJsonOptions {
  /** The base address of the Scorecard API. A setting so it can change. */
  baseUrl?: string;
}

export const DEFAULT_SCORECARD_BASE_URL =
  "https://api.scorecard.dev/projects";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cleanPart(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (text === "" || /[\s/\\?#]/.test(text)) return null;
  return text;
}

function normalizeProject(
  project: ScorecardProject | string | null | undefined,
): ScorecardProject | null {
  if (typeof project === "string") {
    const parts = project.trim().split("/");
    if (parts.length === 2) {
      const owner = cleanPart(parts[0]);
      const name = cleanPart(parts[1]);
      if (owner === null || name === null) return null;
      return { host: "github.com", owner, name };
    }
    if (parts.length === 3) {
      const host = cleanPart(parts[0]);
      const owner = cleanPart(parts[1]);
      const name = cleanPart(parts[2]);
      if (host === null || owner === null || name === null) return null;
      return { host, owner, name };
    }
    return null;
  }
  if (!isRecord(project)) return null;
  const host = cleanPart(project.host);
  const owner = cleanPart(project.owner);
  const name = cleanPart(project.name);
  if (host === null || owner === null || name === null) return null;
  return { host, owner, name };
}

function clockIso(options: ReadJsonOptions): string {
  const clock = options.clock ?? options.now;
  if (typeof clock !== "function") return new Date().toISOString();
  const value = clock();
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return new Date().toISOString();
}

function scorecardAddress(
  project: ScorecardProject,
  baseUrl: string,
): string {
  const base = baseUrl.replace(/\/+$/, "");
  return (
    `${base}/` +
    `${encodeURIComponent(project.host)}/` +
    `${encodeURIComponent(project.owner)}/` +
    `${encodeURIComponent(project.name)}`
  );
}

function readChecks(value: unknown): ScorecardCheck[] | null {
  if (!Array.isArray(value)) return null;
  const checks: ScorecardCheck[] = [];
  for (const entry of value) {
    if (!isRecord(entry)) continue;
    checks.push({
      name: nullableText(entry.name),
      score: nullableNumber(entry.score),
    });
  }
  return checks;
}

function readScorecardValue(value: unknown): Scorecard {
  if (!isRecord(value)) {
    return { score: null, date: null, checks: null };
  }
  return {
    score: nullableNumber(value.score),
    date: nullableDate(value.date),
    checks: readChecks(value.checks),
  };
}

/**
 * Reads the OpenSSF Scorecard for one project.
 *
 * A project absent from the weekly scan (an HTTP 404) gives
 * `{ ok: false, reason: "not scanned", read_at }`. Another failed request
 * gives its own reason and never throws. Fields that are missing or have
 * another kind are null.
 */
export async function readScorecard(
  project: ScorecardProject | string,
  options: ScorecardOptions,
): Promise<ScorecardResult> {
  const normalized = normalizeProject(project);
  if (normalized === null) {
    return {
      ok: false,
      reason: "invalid project",
      read_at: clockIso(options),
    };
  }

  const baseUrl = options.baseUrl ?? DEFAULT_SCORECARD_BASE_URL;
  const address = scorecardAddress(normalized, baseUrl);
  const result = await readJson(address, options);

  if (!result.ok) {
    if (result.reason === "not found") {
      return {
        ok: false,
        reason: "not scanned",
        read_at: result.read_at,
      };
    }
    return result;
  }

  return {
    ok: true,
    value: readScorecardValue(result.value),
    read_at: result.read_at,
  };
}
