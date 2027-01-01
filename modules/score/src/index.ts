import {
  buildAnswer,
  type Answer,
  type Fact,
  type ProjectRef,
} from "@wellused/contract";
import { SCORE_FORMULA_VERSION, buildScoreReasons } from "./rules";

export { scoreFacts, DEFAULT_SCORE_FACTS_OPTIONS } from "./facts";
export type { ScoreRead, ScoreSource, ScoreGitHubData, ScoreDepsDevData, ScoreFactsOptions } from "./facts";

export { SCORE_FORMULA_VERSION, SCORE_RULES, buildScoreReasons } from "./rules";

/**
 * Answers how mature a project is from the facts it has been given.
 *
 * The calculation is pure and uses `as_of` as its only date.
 */
export function scoreAnswer(
  project: ProjectRef,
  facts: readonly Fact[],
  as_of: string,
): Answer {
  const reasons = buildScoreReasons(facts, as_of);
  return buildAnswer(
    "score",
    project,
    [...facts],
    reasons,
    SCORE_FORMULA_VERSION,
    as_of,
  );
}
