/**
 * The safety spine, never-droppable surfacing of FHIR's modifier / status / negation elements.
 * The read side ({@link ./status.js}) carries the modifiers into an explicit readout and
 * refuses to summarize past an unhandled `modifierExtension`; the terminology ({@link ./codes.js})
 * is the closed set of spec-defined status / negation / retraction identifiers the readout speaks.
 *
 * The matching *validation* side (fail-closed on an unknown `modifierExtension`, the ait/con/obs
 * invariants, and the `entered-in-error` retraction issue) lives in {@link ../validate/safety.js}
 * and is reached through `validateResource`.
 */

export {
  absenceMarkers,
  arrayWrappedScalars,
  assertSafeToSummarize,
  conflictingAbsenceMarkers,
  FhirSafetyError,
  droppedText,
  modifierElements,
  nearMissNegationCodes,
  nestedArrays,
  readSafety,
  shadowedProperties,
  unhandledModifierExtensions,
  unreadableAbsenceMarkers,
  unreadableBooleans,
  unreadableNegationCodes,
} from "./status.js";
export type { NegationKind, SafetyReadout } from "./status.js";
export { MODIFIER_ELEMENT_ROOT_TYPES } from "./modifier-elements.js";
export type {
  DatatypeUseCode,
  DatatypeUseReport,
  IntentReport,
  MedicationRequestIntent,
  ModifierElementName,
  ModifierElementReport,
} from "./modifier-elements.js";
export { isAbsenceCode, ABSENCE_CODES, DATA_ABSENT_REASON_URL } from "./absence.js";
export type { AbsenceCode, AbsenceMarker } from "./absence.js";
export {
  codeOf,
  codingsOf,
  hasCodeAnySystem,
  hasCoding,
  isRetracted,
  ALLERGY_CLINICAL_URI,
  ALLERGY_VERIFICATION_URI,
  CONDITION_CATEGORY_URI,
  CONDITION_CLINICAL_URI,
  CONDITION_VERIFICATION_URI,
  ENTERED_IN_ERROR,
  KNOWN_MODIFIER_EXTENSION_URLS,
  NO_KNOWN_ALLERGY,
  NOT_DONE,
  NOT_TAKEN,
  REFUTED,
  SAFETY_RESOURCE_TYPES,
  SNOMED_CT_URI,
} from "./codes.js";
export type { Coded } from "./codes.js";
