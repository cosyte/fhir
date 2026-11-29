/**
 * Public entry point for the `@cosyte/fhir` package.
 *
 * @packageDocumentation
 * @module @cosyte/fhir
 */

/**
 * Library version string, synced with `package.json#version` at build time by
 * `cosyte-process sync-version` (wired into the Changesets `version` script). Exported now so
 * consumers, and the type-check pipeline, have at least one symbol to resolve through the
 * `exports` map.
 *
 * @example
 * ```ts
 * import { VERSION } from "@cosyte/fhir";
 * console.log(VERSION);
 * ```
 */
export const VERSION: string = "0.1.19";

// The no-data-loss core: precision-preserving primitives + generic model.
export { FhirDecimal, decimal, wouldLosePrecisionAsDouble } from "./model/decimal.js";
export { FhirInteger64, integer64 } from "./model/integer64.js";
export { FHIR_VALUE_ERROR_CODES, FhirValueError } from "./model/errors.js";
export type { FhirValueErrorCode } from "./model/errors.js";
export {
  complex,
  getAllProperties,
  getProperty,
  isComplex,
  isDroppedText,
  isForeignRoot,
  isList,
  isNestedArray,
  isPrimitive,
  isUndefinedNull,
  list,
  nestedArrayContent,
  primitive,
  resourceType,
} from "./model/node.js";
export type {
  FhirComplex,
  FhirList,
  FhirNode,
  FhirPrimitive,
  FhirProperty,
  NestedArrayChannel,
  NestedArrayContent,
  PrimitiveMeta,
  PrimitiveValue,
} from "./model/node.js";
// The marker a diagnostic location prints in place of a name it may not echo. Exported so a
// consumer can test for a withheld segment before handing an `expression` to a FHIRPath engine.
export { WITHHELD } from "./model/path.js";
export { parseReference } from "./model/reference.js";
export type { ParsedReference, ReferenceKind } from "./model/reference.js";

// The JSON codec: precision-preserving read, conservative write, value-free diagnostics.
export { parseResource } from "./codec/read.js";
export type { FhirResource, ReadResult } from "./codec/read.js";
export { DEFAULT_MAX_DEPTH } from "./codec/options.js";
export type {
  FhirParseLimits,
  ParseLimits,
  FhirParseOptions,
  ParseOptions,
} from "./codec/options.js";
export { serializeResource } from "./codec/write.js";
export { readRawJson } from "./codec/raw-json.js";
export type {
  RawArray,
  RawBool,
  RawJson,
  RawMember,
  RawNull,
  RawNumber,
  RawObject,
  RawString,
} from "./codec/raw-json.js";
export {
  decimalPrecisionAtRisk,
  duplicateProperty,
  misplacedPrimitiveExtension,
  mixedXmlSpelling,
  nestedArray,
  undefinedJsonNull,
  unexpectedXmlContent,
  unknownProperty,
  FATAL_CODES,
  FHIR_FATAL_CODES,
  FhirCodecError,
  FHIR_WARNING_CODES,
  ISSUE_CODES,
} from "./codec/issues.js";
export type {
  FatalCode,
  FhirFatalCode,
  FhirIssue,
  FhirParseWarning,
  FhirPosition,
  FhirWarningCode,
  IssueCode,
  IssueSeverity,
} from "./codec/issues.js";
export {
  FhirSerializeError,
  FHIR_SERIALIZE_ERROR_CODES,
  SERIALIZE_ERROR_CODES,
} from "./codec/serialize-guard.js";
export type { FhirSerializeErrorCode, SerializeErrorCode } from "./codec/serialize-guard.js";

// Structural / cardinality / value-domain validation + value-free OperationOutcome.
export { validateResource } from "./validate/validate.js";
export type { ValidateOptions, ValidationMode, ValidationResult } from "./validate/validate.js";
export { toOperationOutcome } from "./validate/operation-outcome.js";
export {
  diagnosticFor,
  validationIssue,
  CODE_SYSTEM_VERSION_RECORD_CODES,
  CODE_SYSTEM_VERSION_RECORD_URI,
  CODE_SYSTEM_VERSION_RECORD_SYSTEM,
  ISSUE_SEVERITIES,
  ISSUE_TYPES,
  PROFILE_UNCHECKED_CONSTRAINTS,
  SLICE_UNCHECKED_REASONS,
  FHIR_VALIDATION_CODES,
  VALIDATION_CODES,
} from "./validate/issues.js";
export type {
  CodeSystemVersionRecord,
  CodeSystemVersionRecordCode,
  IssueType,
  ProfileUncheckedConstraint,
  SliceUncheckedReason,
  FhirValidationCode,
  ValidationCode,
  ValidationIssue,
  ValidationSeverity,
} from "./validate/issues.js";
export { isPrimitiveType, validatePrimitiveValue, PRIMITIVE_TYPES } from "./validate/primitives.js";
export type { PrimitiveType } from "./validate/primitives.js";
export {
  baseSchema,
  buildRegistry,
  isChoice,
  resolveElement,
  UNBOUNDED,
} from "./validate/schema.js";
export type {
  ElementSchema,
  RequiredBinding,
  ResourceSchema,
  SchemaRegistry,
} from "./validate/schema.js";
export { collectSafetyIssues } from "./validate/safety.js";

// The safety spine: never-droppable status/negation surfacing + fail-closed modifiers.
export {
  absenceMarkers,
  arrayWrappedScalars,
  assertSafeToSummarize,
  conflictingAbsenceMarkers,
  droppedText,
  FHIR_SAFETY_ERROR_CODES,
  FhirSafetyError,
  modifierElements,
  nearMissNegationCodes,
  nestedArrays,
  readSafety,
  shadowedProperties,
  unhandledModifierExtensions,
  unreadableAbsenceMarkers,
  unreadableBooleans,
  unreadableNegationCodes,
} from "./safety/status.js";
export type { FhirSafetyErrorCode, NegationKind, SafetyReadout } from "./safety/status.js";
export { MODIFIER_ELEMENT_ROOT_TYPES } from "./safety/modifier-elements.js";
export type {
  DatatypeUseCode,
  DatatypeUseReport,
  IntentReport,
  MedicationRequestIntent,
  ModifierElementName,
  ModifierElementReport,
} from "./safety/modifier-elements.js";
// Declared absence: the DataAbsentReason extension read as a first-class answer, so an element a
// sender explicitly does not know is distinguishable from one it simply did not send.
export { isAbsenceCode, ABSENCE_CODES, DATA_ABSENT_REASON_URL } from "./safety/absence.js";
export type { AbsenceCode, AbsenceMarker } from "./safety/absence.js";
export {
  codeOf,
  codingsOf,
  hasCodeAnySystem,
  hasCoding,
  isRetracted,
  ALLERGY_CLINICAL_URI,
  ALLERGY_CLINICAL_SYSTEM,
  ALLERGY_VERIFICATION_URI,
  ALLERGY_VERIFICATION_SYSTEM,
  CONDITION_CATEGORY_URI,
  CONDITION_CATEGORY_SYSTEM,
  CONDITION_CLINICAL_URI,
  CONDITION_CLINICAL_SYSTEM,
  CONDITION_VERIFICATION_URI,
  CONDITION_VERIFICATION_SYSTEM,
  ENTERED_IN_ERROR,
  KNOWN_MODIFIER_EXTENSION_URLS,
  NO_KNOWN_ALLERGY,
  NOT_DONE,
  NOT_TAKEN,
  REFUTED,
  SAFETY_RESOURCE_TYPES,
  SNOMED_CT_URI,
  SNOMED_SCT,
} from "./safety/codes.js";
export type { Coded } from "./safety/codes.js";

// Quantity / UCUM fidelity: value[x] discrimination, UCUM code shape, vital-signs units,
// dose quantities. Never converts a unit.
export {
  LOINC_URI,
  LOINC_SYSTEM,
  OBSERVATION_CATEGORY_URI,
  OBSERVATION_CATEGORY_SYSTEM,
  readQuantity,
  requiredVitalSignUnits,
  UCUM_URI,
  UCUM_SYSTEM,
  validateUcumShape,
  VITAL_SIGN_UNITS,
  VITAL_SIGNS_CATEGORY,
  VITAL_SIGNS_PROFILE,
} from "./quantity/ucum.js";
export type { Quantity, UcumShapeVerdict } from "./quantity/ucum.js";
export {
  OBSERVATION_VALUE_TYPES,
  readInterpretations,
  readObservationValue,
  readReferenceRanges,
} from "./quantity/value.js";
export type {
  ObservationReferenceRange,
  ObservationValue,
  ObservationValueType,
} from "./quantity/value.js";
export { locateDoseQuantities, readMedicationDoses } from "./quantity/dose.js";
export type { LocatedDoseQuantity } from "./quantity/dose.js";
export { collectQuantityIssues } from "./validate/quantity.js";

// Terminology binding validation: strength-aware, content-free. Known-systems registry,
// element→value-set bindings, and a pluggable terminology-service interface (none bundled, §5).
export {
  isKnownSystem,
  KNOWN_SYSTEMS,
  CPT_URI,
  CPT_SYSTEM,
  CVX_URI,
  CVX_SYSTEM,
  ICD9CM_URI,
  ICD9CM_SYSTEM,
  ICD10CM_URI,
  ICD10CM_SYSTEM,
  NDC_URI,
  NDC_SYSTEM,
  RXNORM_URI,
  RXNORM_SYSTEM,
} from "./terminology/systems.js";
export {
  buildBindingRegistry,
  ALLERGY_SUBSTANCE_VALUESET,
  BINDING_STRENGTHS,
  MEDICATION_VALUESET,
  TERMINOLOGY_BINDINGS,
} from "./terminology/bindings.js";
export type {
  BindingRegistry,
  BindingStrength,
  TerminologyBinding,
} from "./terminology/bindings.js";
export type {
  CodeMembership,
  CodeValidationRequest,
  CodeValidationResult,
  FhirTerminologyCoding,
  FhirTerminologyService,
  FhirValueSetMemberDecided,
  FhirValueSetMemberUndetermined,
  FhirValueSetMembership,
  TerminologyService,
} from "./terminology/service.js";
export { collectTerminologyIssues } from "./validate/terminology.js";
export type { TerminologyOptions } from "./validate/terminology.js";

// StructureDefinition + US Core profile validation: snapshot generation from a differential,
// slicing (R4 discriminators value|exists|pattern|type|profile, position is R5-only), fixed[x] vs
// pattern[x], and must-support as a system obligation (never instance-presence). No profile content
// is bundled, a caller supplies the US Core (or vendor) StructureDefinitions.
export { DISCRIMINATOR_TYPES, loadStructureDefinition } from "./profiles/structure-definition.js";
export type {
  Derivation,
  Discriminator,
  DiscriminatorType,
  ElementBinding,
  ElementConstraint,
  ElementDefinition,
  ElementType,
  Slicing,
  SlicingRules,
  StructureDefinition,
  TypedValue,
} from "./profiles/structure-definition.js";
export { FhirProfileError, generateSnapshot, snapshotElements } from "./profiles/snapshot.js";
export type { BaseResolver } from "./profiles/snapshot.js";
export { FHIR_PROFILE_ERROR_CODES } from "./profiles/errors.js";
export type { FhirProfileErrorCode } from "./profiles/errors.js";
export { matchesFixed, matchesPattern } from "./profiles/fixed-pattern.js";
export { pathExists, resolvePath } from "./profiles/navigate.js";
export { matchSlices, resolveSlices } from "./profiles/slicing.js";
export type {
  SliceConstraint,
  SliceContext,
  SliceDefinition,
  SliceEnvironment,
  SliceMatchResult,
} from "./profiles/slicing.js";
export { collectProfileIssues, collectProfileVersionIssues } from "./profiles/validate-profile.js";
export type { ProfileOptions } from "./profiles/validate-profile.js";
export { collectInvariantIssues } from "./profiles/invariants.js";
export type { InvariantOptions } from "./profiles/invariants.js";

// The profile growth loop: `defineFhirProfile()` authors a `StructureDefinition` in
// code (the same model `loadStructureDefinition` produces from JSON, one path, no privileged internal
// shape), and a publishable, spec-grounded profile starter kit dogfoods it. Named real-vendor quirk
// profiles and a corpus of vendor quirks are not shipped until real samples ground them (no invented
// vendor behavior).
export {
  defineFhirProfile,
  defineProfile,
  FhirInvalidProfileError,
  InvalidProfileError,
} from "./profiles/define-profile.js";
export type {
  ProfileConstraintSpec,
  ProfileElementSpec,
  ProfileSpec,
} from "./profiles/define-profile.js";
export {
  starterProfile,
  PATIENT_IDENTIFIER_STARTER,
  STARTER_PROFILE_BASE_URL,
  STARTER_PROFILES,
  VETERINARY_PATIENT_STARTER,
  VITAL_SIGN_OBSERVATION_STARTER,
} from "./profiles/starter-kit.js";

// Helpers: read a useful field out of the model without reading the spec. The R4 patient-animal
// extension (species, breed, gender status) on a veterinary Patient.
export { PATIENT_ANIMAL_EXTENSION_URL, readPatientAnimal } from "./helpers/index.js";
export type { PatientAnimal } from "./helpers/index.js";

// Invariants via a bounded FHIRPath subset of our own. A lexer → parser → evaluator
// that evaluates `constraint[]` expressions; an expression outside the subset is reported UNCHECKED,
// never a silent pass. No runtime dependency, no full third-party engine.
export {
  convertToBoolean,
  evaluateInvariant,
  FHIR_FHIRPATH_ERROR_CODES,
  parseFhirPath,
  tokenize,
  FhirPathError,
  UnsupportedFhirPathError,
} from "./fhirpath/index.js";
export type {
  Expr,
  FhirPathErrorCode,
  FpColl,
  FpItem,
  InvariantResult,
  Token,
  TokenType,
} from "./fhirpath/index.js";

// The XML codec + cross-format equivalence (xml.html). A zero-dependency, XXE- and
// billion-laughs-proof XML reader (refuses any DTD / non-predefined entity), a writer that round-trips
// a spec-clean document byte-for-byte and refuses rather than emit one a finding would not survive
// (it is NOT unconditionally spec-clean; its exceptions and refusals are named on the function), and
// `nodesEquivalent`, the JSON↔XML model-equivalence oracle. The reader
// produces the same schema-free model as the JSON codec; primitive values are kept as lexical strings.
export { readRawXml } from "./xml/raw-xml.js";
export type { XmlAttribute, XmlElement, XmlNode, XmlText } from "./xml/raw-xml.js";
export { FhirXmlError, XML_FATAL_CODES } from "./xml/issues.js";
export type { XmlFatalCode } from "./xml/issues.js";
export { FHIR_XML_NAMESPACE, parseResourceXml, XHTML_NAMESPACE } from "./xml/read.js";
export { serializeResourceXml } from "./xml/write.js";
export { nodesEquivalent } from "./xml/equivalence.js";

// Bundles, references, Bulk NDJSON streaming (bundle.html, references.html, the Bulk Data
// IG). The Bundle model + entry-processing semantics (transaction = all-or-nothing vs batch =
// independent, modeled, never executed), reference resolution (relative/absolute/logical/#fragment)
// with a DoS-safe, bounded cycle guard, fullUrl↔id agreement, and a streaming NDJSON reader with
// per-line error isolation and no whole-file load. Findings: FHIR_REFERENCE_UNRESOLVED (warn, preserve),
// FHIR_CONTAINED_CYCLE (error), FHIR_FULLURL_ID_MISMATCH (error), FHIR_FULLURL_DUPLICATE (error),
// FHIR_CONTAINED_ID_DUPLICATE (error).
export { BUNDLE_TYPES, entryProcessing, isAtomicBundle, readBundle } from "./bundle/types.js";
export type { BundleEntry, BundleReadout, BundleType, EntryProcessing } from "./bundle/types.js";
export {
  buildBundleIndex,
  containedIndex,
  hasContainedCycle,
  resolveReference,
  MAX_REFERENCE_DEPTH,
} from "./bundle/references.js";
export type { BundleIndex, ContainedIndex, ReferenceResolution } from "./bundle/references.js";
export {
  parseNdjsonLine,
  streamNdjson,
  FHIR_NDJSON_ERROR_CODES,
  NDJSON_ERROR_CODES,
} from "./bundle/ndjson.js";
export type {
  FhirNdjsonErrorCode,
  NdjsonError,
  NdjsonErrorCode,
  NdjsonOptions,
  NdjsonRecord,
} from "./bundle/ndjson.js";
export { collectBundleIssues } from "./validate/bundle.js";
