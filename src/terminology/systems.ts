/**
 * The frozen **known-systems registry** (content-free terminology binding).
 *
 * A code lives in a `(system, code)` tuple. This module holds the closed set of code-`system` URIs
 * the library recognizes, the identities from the table, verified against
 * `terminologies-systems.html`. It is a registry of **identities, not content**: knowing that
 * `http://loinc.org` is LOINC lets the validator reason about *which* system a code claims, but the
 * library bundles **no** LOINC / SNOMED / RxNorm / CPT concept tables (licensing). Whether
 * a code is actually a *member* of a value set is a question only a pluggable terminology service can
 * answer ({@link ./service.js}); absent one, terminology checks degrade to the system level.
 *
 * **Only verified URIs are encoded.** ICD-10-PCS and HCPCS have open-question canonical R4 `system`
 * URIs; rather than guess one, they are **omitted**, an omitted system reads
 * as "unknown", which is a safe, non-erroring degrade, never a false identity.
 *
 * The `system` constants shared with other layers are re-exported from their owning modules
 * ({@link ../quantity/ucum.js} for LOINC/UCUM, {@link ../safety/codes.js} for SNOMED) so there is one
 * source of truth per URI.
 *
 * @packageDocumentation
 */

import { LOINC_URI, UCUM_URI } from "../quantity/ucum.js";
import { SNOMED_CT_URI } from "../safety/codes.js";

export { LOINC_URI, UCUM_URI } from "../quantity/ucum.js";
export { SNOMED_CT_URI } from "../safety/codes.js";

/** RxNorm `system` URI, NLM, medications. */
export const RXNORM_URI = "http://www.nlm.nih.gov/research/umls/rxnorm";

/**
 * The same constant under its old name.
 *
 * @deprecated Use {@link RXNORM_URI}, named for what it holds. Removed in the next minor release.
 */
export const RXNORM_SYSTEM = RXNORM_URI;

/** ICD-10-CM `system` URI, NCHS/CMS, encounter diagnosis / billing. */
export const ICD10CM_URI = "http://hl7.org/fhir/sid/icd-10-cm";

/**
 * The same constant under its old name.
 *
 * @deprecated Use {@link ICD10CM_URI}, named for what it holds. Removed in the next minor release.
 */
export const ICD10CM_SYSTEM = ICD10CM_URI;

/** ICD-9-CM `system` URI, legacy, crosswalk only. */
export const ICD9CM_URI = "http://hl7.org/fhir/sid/icd-9-cm";

/**
 * The same constant under its old name.
 *
 * @deprecated Use {@link ICD9CM_URI}, named for what it holds. Removed in the next minor release.
 */
export const ICD9CM_SYSTEM = ICD9CM_URI;

/** CPT `system` URI, AMA, procedures/billing. **License-restricted**: identity only, no content. */
export const CPT_URI = "http://www.ama-assn.org/go/cpt";

/**
 * The same constant under its old name.
 *
 * @deprecated Use {@link CPT_URI}, named for what it holds. Removed in the next minor release.
 */
export const CPT_SYSTEM = CPT_URI;

/** NDC `system` URI, FDA, drug product/package. */
export const NDC_URI = "http://hl7.org/fhir/sid/ndc";

/**
 * The same constant under its old name.
 *
 * @deprecated Use {@link NDC_URI}, named for what it holds. Removed in the next minor release.
 */
export const NDC_SYSTEM = NDC_URI;

/** CVX `system` URI, CDC NCIRD, vaccines. */
export const CVX_URI = "http://hl7.org/fhir/sid/cvx";

/**
 * The same constant under its old name.
 *
 * @deprecated Use {@link CVX_URI}, named for what it holds. Removed in the next minor release.
 */
export const CVX_SYSTEM = CVX_URI;

/**
 * The frozen known-systems registry: each recognized code-`system` URI mapped to its short steward
 * name. This is a **closed set of identities** (like the status codes and the
 * vital-signs table), not a licensed terminology table, it says *which* system a URI names, never
 * *what codes* it contains. A URI absent from this map is "unknown": the validator cannot reason
 * about its codes, and degrades to a non-erroring informational note rather than a false rejection
 * (fail-safe). It is the seam a later change widens as verified URIs are confirmed
 * (ICD-10-PCS / HCPCS remain open).
 */
export const KNOWN_SYSTEMS: ReadonlyMap<string, string> = new Map<string, string>([
  [LOINC_URI, "LOINC"],
  [SNOMED_CT_URI, "SNOMED CT"],
  [RXNORM_URI, "RxNorm"],
  [ICD10CM_URI, "ICD-10-CM"],
  [ICD9CM_URI, "ICD-9-CM"],
  [CPT_URI, "CPT"],
  [UCUM_URI, "UCUM"],
  [NDC_URI, "NDC"],
  [CVX_URI, "CVX"],
]);

/**
 * Whether a code-`system` URI is in the frozen {@link KNOWN_SYSTEMS} registry. An **unknown** system
 * is not an error, it may be a legitimate local/proprietary system, it merely means the library
 * cannot reason about codes drawn from it (fail-safe).
 *
 * @param system - A code-system URI.
 * @returns `true` when the URI is a recognized code system.
 * @example
 * ```ts
 * import { isKnownSystem } from "@cosyte/fhir";
 * isKnownSystem("http://loinc.org");        // true
 * isKnownSystem("http://example.org/local"); // false, unknown, not invalid
 * ```
 */
export function isKnownSystem(system: string): boolean {
  return KNOWN_SYSTEMS.has(system);
}
