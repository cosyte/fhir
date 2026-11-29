/**
 * The codes of the two profile errors, `FhirInvalidProfileError` and `FhirProfileError`.
 *
 * @packageDocumentation
 */

/** Stable codes for the errors the profile layer throws. */
export const FHIR_PROFILE_ERROR_CODES = {
  /** `defineFhirProfile` was handed a spec it cannot author a StructureDefinition from. */
  FHIR_PROFILE_SPEC_INVALID: "FHIR_PROFILE_SPEC_INVALID",
  /** A snapshot was asked for over a `baseDefinition` the resolver cannot supply. */
  FHIR_PROFILE_BASE_UNRESOLVED: "FHIR_PROFILE_BASE_UNRESOLVED",
  /** A profile's `baseDefinition` chain leads back to a profile already in it. */
  FHIR_PROFILE_BASE_CYCLE: "FHIR_PROFILE_BASE_CYCLE",
} as const;

/** One of the {@link FHIR_PROFILE_ERROR_CODES}. */
export type FhirProfileErrorCode =
  (typeof FHIR_PROFILE_ERROR_CODES)[keyof typeof FHIR_PROFILE_ERROR_CODES];
