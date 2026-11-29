/**
 * FHIR profiles, StructureDefinition-driven conformance.
 *
 * The profile engine, in dependency order: load a `StructureDefinition`
 * ({@link ./structure-definition.js}), generate its snapshot from a differential
 * ({@link ./snapshot.js}), compare `fixed[x]` / `pattern[x]` constraints ({@link ./fixed-pattern.js}),
 * navigate element paths ({@link ./navigate.js}), match slices ({@link ./slicing.js}), and validate a
 * resource against a profile ({@link ./validate-profile.js}). US Core is the primary target (the
 * R4 + US Core + SMART regulatory anchor), but **no StructureDefinition content is
 * bundled**, a caller supplies the profiles to validate against, exactly as the terminology layer
 * takes a terminology service.
 *
 * @packageDocumentation
 */

export { DISCRIMINATOR_TYPES, loadStructureDefinition } from "./structure-definition.js";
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
} from "./structure-definition.js";

export { FhirProfileError, generateSnapshot, snapshotElements } from "./snapshot.js";
export type { BaseResolver } from "./snapshot.js";

export { matchesFixed, matchesPattern } from "./fixed-pattern.js";
export { pathExists, resolvePath } from "./navigate.js";

export { matchSlices, resolveSlices } from "./slicing.js";
export type {
  SliceConstraint,
  SliceContext,
  SliceDefinition,
  SliceEnvironment,
  SliceMatchResult,
} from "./slicing.js";

export { collectProfileIssues, collectProfileVersionIssues } from "./validate-profile.js";
export type { ProfileOptions } from "./validate-profile.js";

export { collectInvariantIssues } from "./invariants.js";
export type { InvariantOptions } from "./invariants.js";

export { defineFhirProfile, FhirInvalidProfileError } from "./define-profile.js";
export type { ProfileConstraintSpec, ProfileElementSpec, ProfileSpec } from "./define-profile.js";

export {
  starterProfile,
  PATIENT_IDENTIFIER_STARTER,
  STARTER_PROFILE_BASE_URL,
  STARTER_PROFILES,
  VETERINARY_PATIENT_STARTER,
  VITAL_SIGN_OBSERVATION_STARTER,
} from "./starter-kit.js";
