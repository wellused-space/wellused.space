import {
  buildAnswer,
  type Answer,
  type Fact,
  type ProjectRef,
} from "@wellused/contract";
import {
  LICENSE_FORMULA_VERSION,
  buildLicenseReasons,
  normalizeLicenseFacts,
} from "./rules";

export {
  LICENSE_FORMULA_VERSION,
  LICENSE_RULES,
  buildLicenseReasons,
} from "./rules";

/**
 * Answers whether a project can be used under its license, and whether the
 * terms changed.
 *
 * The calculation is pure and uses `as_of` as its only date. It is
 * information, not legal advice.
 */
export function licenseAnswer(
  project: ProjectRef,
  facts: readonly Fact[],
  as_of: string,
): Answer {
  const prepared = normalizeLicenseFacts(facts);
  const reasons = buildLicenseReasons(prepared, as_of);
  return buildAnswer(
    "license",
    project,
    prepared,
    reasons,
    LICENSE_FORMULA_VERSION,
    as_of,
  );
}

export { licenseFacts, DEFAULT_LICENSE_FACTS_OPTIONS } from "./facts";
export type { LicenseRead, LicenseFactsOptions } from "./facts";
