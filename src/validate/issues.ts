/**
 * The validation issue vocabulary, severities, R4 `IssueType` codes, the stable public validation
 * code registry, and the **one redaction chokepoint** that turns a coded issue into value-free
 * diagnostic text.
 *
 * Two tiers, layered on top of the codec's read-time diagnostics ({@link ../codec/issues.js}):
 *
 * - The codec's {@link ../codec/issues.js} carries what the *reader* tolerated (unknown property,
 *   decimal precision). This module carries what the *validator* found: structure, cardinality, and
 *   datatype/value-domain problems, each mapped to an R4 `OperationOutcome.issue.code` (an
 *   `IssueType`) and an R4 `severity`.
 *
 * **PHI discipline.** A FHIR resource is PHI by default, and diagnostics are the leak
 * vector. Every {@link ValidationIssue} is **value-free by construction**: a stable `code`, a
 * `severity`, an `IssueType`, and an `expression` (a FHIRPath *location* such as
 * `Patient.name[0].given[1]`), never the offending value. The human-readable `diagnostics` string
 * that reaches an `OperationOutcome` is derived **only** from the code, through the single
 * {@link diagnosticFor} table, there is no code path that interpolates an instance value into a
 * message. This is the redaction chokepoint.
 *
 * Two identities ride **beside** that text rather than through it, and neither is instance data: the
 * invariant {@link ValidationIssue.constraint} key (a published FHIR identifier such as `"ait-1"`)
 * and the {@link ValidationIssue.codeSystemVersion} record (the code-system release a
 * caller-supplied terminology service declared its answer was made against, plus the explicit
 * marker for an answer that declared none). Both are assertions made outside the document: adding
 * one to `DIAGNOSTIC_OF`, or interpolating either into a diagnostic string, would breach the
 * chokepoint, so neither ever does.
 *
 * @packageDocumentation
 */

/**
 * The R4 issue-severity value set (`valueset-issue-severity`), in full. R4 does **not** include the
 * R5 `success` value, the "all clear" case is expressed as `information` +
 * {@link ISSUE_TYPES.INFORMATIONAL}, not a `success` severity.
 */
export const ISSUE_SEVERITIES = {
  FATAL: "fatal",
  ERROR: "error",
  WARNING: "warning",
  INFORMATION: "information",
} as const;

/** One of the four R4 {@link ISSUE_SEVERITIES}. */
export type ValidationSeverity = (typeof ISSUE_SEVERITIES)[keyof typeof ISSUE_SEVERITIES];

/**
 * The subset of the R4 `IssueType` value set (`valueset-issue-type`) that the layers emit.
 * These are the wire `OperationOutcome.issue.code` values; the richer sub-code tree (terminology,
 * invariant, profile) arrives with the layers that emit it. Renaming one is a breaking change.
 */
export const ISSUE_TYPES = {
  /** Structural issue, an element that is not allowed here, or a cardinality-max violation. */
  STRUCTURE: "structure",
  /** A required element (min cardinality ≥ 1) is missing. */
  REQUIRED: "required",
  /** An element value is invalid against its datatype value-domain (a primitive-regex failure). */
  VALUE: "value",
  /** A code is not a member of a required-strength value set binding. */
  CODE_INVALID: "code-invalid",
  /** A content-validation rule (a resource `constraint` / invariant) failed. */
  INVARIANT: "invariant",
  /** The content uses a modifier the processor does not support and cannot safely ignore. */
  NOT_SUPPORTED: "not-supported",
  /** Informational only, carries no defect (e.g. "this resource type has no schema yet"). */
  INFORMATIONAL: "informational",
  /** A business rule / profile-level assertion failed (e.g. a declared profile version is unknown). */
  BUSINESS_RULE: "business-rule",
  /** A referenced resource could not be found within the resolution closure (a Bundle reference). */
  NOT_FOUND: "not-found",
  /** Content that is a security hazard to a consumer, such as script in a narrative. */
  SECURITY: "security",
} as const;

/** One of the {@link ISSUE_TYPES}, the R4 `OperationOutcome.issue.code`. */
export type IssueType = (typeof ISSUE_TYPES)[keyof typeof ISSUE_TYPES];

/**
 * Stable string codes for every validation finding the layers can raise. Frozen via
 * `as const` so the union is exact and a comparison is typo-checked. **Renaming a code is a breaking
 * change**; the set is snapshotted (see `test/validation-codes.test.ts`).
 */
export const FHIR_VALIDATION_CODES = {
  /** Layer 1, an element the resource's structure does not define at this location. */
  FHIR_UNKNOWN_ELEMENT: "FHIR_UNKNOWN_ELEMENT",
  /** Layer 1, the resource carries no `resourceType`, so it cannot be structurally validated. */
  FHIR_RESOURCE_TYPE_UNKNOWN: "FHIR_RESOURCE_TYPE_UNKNOWN",
  /** Layer 1, no schema is available for this resource type; structural layers were skipped. */
  FHIR_RESOURCE_NOT_MODELED: "FHIR_RESOURCE_NOT_MODELED",
  /** Layer 1, an element's node shape (primitive / complex) is not what its datatype expects. */
  FHIR_TYPE_MISMATCH: "FHIR_TYPE_MISMATCH",
  /** Layer 1, more than one variant of a `choice[x]` element is present. */
  FHIR_CHOICE_AMBIGUOUS: "FHIR_CHOICE_AMBIGUOUS",
  /** Layer 2, a required element (min ≥ 1) is absent. */
  FHIR_CARDINALITY_MIN: "FHIR_CARDINALITY_MIN",
  /** Layer 2, an element appears more times than its maximum cardinality allows. */
  FHIR_CARDINALITY_MAX: "FHIR_CARDINALITY_MAX",
  /** Layer 3, a primitive value does not match its datatype's lexical form. */
  FHIR_PRIMITIVE_INVALID: "FHIR_PRIMITIVE_INVALID",
  /** Layer 3, a `code` value is outside a required-strength enumerated binding. */
  FHIR_CODE_INVALID: "FHIR_CODE_INVALID",
  /**
   * Safety, an element carries a `modifierExtension` this library does not understand.
   * FHIR's `?!` rule forbids ignoring an unknown modifier, so this **fails closed** (an `error`): the
   * element cannot be safely processed. See {@link ./safety.js}.
   */
  FHIR_UNHANDLED_MODIFIER_EXTENSION: "FHIR_UNHANDLED_MODIFIER_EXTENSION",
  /**
   * Safety, the document wrote a property name more than once, so an element holds several values
   * and nothing says which the sender meant. FHIR JSON requires unique property names (json.html §2.6.2:
   * "Property names SHALL be unique") and expresses repetition with an array, so this is a violated
   * `SHALL` and an `error`. The reader keeps every value (see {@link ../model/node.js} `duplicates`),
   * so this reports an ambiguity, never a loss.
   */
  FHIR_DUPLICATE_PROPERTY: "FHIR_DUPLICATE_PROPERTY",
  /**
   * Safety, a single-valued (`0..1`) safety element, or `resourceType`, arrived wrapped in a JSON
   * array. FHIR JSON writes a single-valued element as a name/value pair and uses an array only for a
   * repeating element (json.html §2.6.2.2), so this is a non-conformant encoding and an `error`. It is the
   * shape a **generic XML-to-JSON converter** produces for every element, which is how a C-CDA or v2
   * feed commonly reaches a FHIR surface, and left unreported it reaches the same harm as a repeated
   * property name: a single-value read finds no code in the array, so a retraction or a negation the
   * sender wrote goes unreported and the record reads live. Nothing is lost, the wrapper is preserved
   * and the safety layer reads through it; this reports that the encoding was ambiguous.
   */
  FHIR_ARRAY_WRAPPED_SCALAR: "FHIR_ARRAY_WRAPPED_SCALAR",
  /**
   * Safety, an `Observation.value[x]` choice element arrived wrapped in a JSON array. The same
   * non-conformant encoding {@link FHIR_VALIDATION_CODES.FHIR_ARRAY_WRAPPED_SCALAR} reports (json.html
   * §2.6.2.2 reserves the array for a repeating element), at the one position whose cardinality is
   * decided by a choice rather than by a per-resource element table, so it needs a code of its own
   * rather than a wider window on that one. An `error`.
   *
   * **Why the value readout needs its own channel.** `readObservationValue` fails safe on this
   * shape, it reports the variant that is present and no `quantity`, so no wrong number is handed
   * out, but "the variant is present and the magnitude is absent" reads identically to an
   * `Observation` whose `valueQuantity` carried no `value`. A dose the sender wrote is then
   * indistinguishable from one it did not, and this is the record that the position held content
   * nothing here would read.
   *
   * **The window is `Observation.value[x]` and `Observation.component.value[x]`, at every
   * Observation resource root the model holds**, which is the window the value readout itself reads
   * (`../quantity/value.js`). Both are `0..1` in R4 (observation.html), so this needs no
   * per-resource cardinality table and cannot fire on a conformant document. It is deliberately not
   * every R4 `0..1` element: that is the per-resource model this library does not have.
   *
   * Value-free, the location of the choice variant, never the magnitude, unit or code inside the
   * wrapper.
   */
  FHIR_ARRAY_WRAPPED_CHOICE: "FHIR_ARRAY_WRAPPED_CHOICE",
  /**
   * Safety, the document wrote a JSON array **inside another array**. FHIR JSON uses an array for a
   * repeating element and for nothing else (json.html §2.6.2.2), so a list of lists has no meaning at
   * any position and this is a non-conformant encoding wherever it appears, which is why it needs no
   * cardinality rule and cannot fire on a conformant document. Reported at every position the model
   * has a node for; a `_`-sibling the reader discards whole is the stated exception, and draws a
   * reader warning instead: `FHIR_UNKNOWN_PROPERTY` for an unrecognised member of a `_`-sibling object,
   * `FHIR_MISPLACED_PRIMITIVE_EXTENSION` for a sibling on an object or on a non-primitive array, not one
   * code for all three. An `error`, and one of the two on this list
   * where the reader could **not model** what the sender wrote (the other is
   * {@link FHIR_VALIDATION_CODES.FHIR_DROPPED_ELEMENT_TEXT}): the codec does not model an inner array, so this
   * reports a loss of *structure* rather than an ambiguity, though the array's JSON text is kept and
   * readable (see {@link ../model/node.js} `nestedArrayContent`). Left unreported it is among the worst of the
   * set, because the model then looks exactly like an element that was legitimately absent, and a
   * refuted allergy, a resolved condition, or an entire resource inside a Bundle entry reads back as
   * a clean document. Value-free, the position the inner array occupied, never its contents.
   */
  FHIR_NESTED_ARRAY: "FHIR_NESTED_ARRAY",
  /**
   * Safety, an XML document wrote **character data directly on a FHIR element**. FHIR XML carries a
   * primitive's value in the `value` attribute (xml.html §2.6.1), so text written as element content
   * has no slot on the model and the reader drops it: `<status>entered-in-error</status>` yields a
   * `status` with no value. An `error`, and the only code on this list where the content is neither
   * modeled **nor kept**: unlike {@link FHIR_VALIDATION_CODES.FHIR_NESTED_ARRAY}, which preserves the array's
   * JSON text, the character data is discarded outright, because reading it back would be a
   * tolerance for a non-conformant encoding rather than a report of one. Left unreported it reaches the same harm as
   * {@link FHIR_VALIDATION_CODES.FHIR_NESTED_ARRAY} by the other wire format, because the model is again
   * indistinguishable from an element that was legitimately absent: a retraction, a `refuted`
   * verification status, or a dose *number* beside a surviving unit and UCUM code all read back as a
   * clean document. Value-free, the position the text occupied, never its contents.
   */
  FHIR_DROPPED_ELEMENT_TEXT: "FHIR_DROPPED_ELEMENT_TEXT",
  /**
   * Safety, an element carries a DataAbsentReason extension **and a value of its own**, so the
   * document asserts both that the element holds that value and that it holds none. An `error`
   * (`structure`): the two cannot both be true, nothing here ranks them, and a consumer that
   * happened to read one of the two would report the record as though the other had not been
   * written. Both survive on the model and on the safety readout; this reports that they disagree.
   * Value-free, the location of the element, never the value and never the reason.
   *
   * Cannot fire on a conformant document: an element the sender has data for is written with the
   * data and no marker. It is **not** the `Observation.dataAbsentReason` ELEMENT beside a `value[x]`,
   * which is the `obs-6` invariant and reports as {@link FHIR_VALIDATION_CODES.FHIR_INVARIANT_VIOLATED}; the
   * element is not the extension, and the two never report about one another's shape.
   */
  FHIR_ABSENCE_MARKER_CONFLICT: "FHIR_ABSENCE_MARKER_CONFLICT",
  /**
   * Safety, an element carries a DataAbsentReason extension whose reason this library could not
   * read: no `valueCode`, one holding no readable string, an empty one, one written twice, or a code
   * outside the closed fifteen-concept value set the extension's `value[x]` binds to at **required**
   * strength. An `error` (`code-invalid`), on the same footing as any other required-binding miss:
   * the set is closed and published, so membership is decided from the set itself with no
   * terminology service involved and no value-set expansion.
   *
   * **Nothing is coerced.** The code is not trimmed, case-folded or substituted, and the element is
   * not read as `unknown` and not read as populated: doing either would author a reason the sender
   * did not spell, or erase a declaration the sender did make. The element stays value-absent and
   * this is the record that a declaration was made and could not be honored. Value-free, the
   * location of the element, never the code that failed to match.
   */
  FHIR_ABSENCE_MARKER_UNREADABLE: "FHIR_ABSENCE_MARKER_UNREADABLE",
  /**
   * Safety, the resource is marked `entered-in-error` and is therefore **retracted, not
   * data**. Surfaced as `information` (it is not itself a defect) so a consumer cannot miss it.
   */
  FHIR_RETRACTED_RESOURCE: "FHIR_RETRACTED_RESOURCE",
  /**
   * Invariant, a resource constraint failed. Three sources raise it, each with or without the
   * others: the safety layer's named invariants (`ait-1`/`ait-2`, `con-3`/`con-4`/`con-5`,
   * `obs-6`/`obs-7`); the base-constraint layer, which evaluates the other error-severity
   * constraints R4 declares on the eight modeled types and their `DomainResource` / `Element` /
   * `Extension` base (`pat-1`, `obs-3`, `con-1`, `con-2`, `imm-1`, `dom-2` to `dom-5`, `ele-1`,
   * `ext-1`) with no profile supplied; and a supplied profile's own `constraint`s. The specific
   * constraint key travels in {@link ValidationIssue.constraint}, and the severity mirrors the
   * constraint's own (`error`, except a `warning` constraint such as the best-practice `con-3`).
   */
  FHIR_INVARIANT_VIOLATED: "FHIR_INVARIANT_VIOLATED",
  /**
   * Invariant, a `constraint`'s FHIRPath `expression`, from a supplied profile or from the R4 base
   * constraints the base-constraint layer evaluates, is **outside the bounded
   * engine's subset** and could not be evaluated. Always `information` (`informational`):
   * the constraint is reported **unchecked, never assumed to pass** (fail-safe), the
   * library does not claim conformance to an invariant it could not test. The constraint `key` travels
   * in {@link ValidationIssue.constraint}. Value-free (the location + key, never an instance value).
   * A profile's verbatim copy of an R4 base constraint that the base-constraint layer decided at the
   * same occurrence is not reported this way, because that constraint was evaluated: R4's `dom-3`
   * on a resource with nothing contained draws nothing, with or without a profile.
   */
  FHIR_INVARIANT_UNCHECKED: "FHIR_INVARIANT_UNCHECKED",
  /**
   * Quantity/UCUM, a `Quantity` claims the UCUM `system` but its `code` is absent or not a
   * shape-valid UCUM expression, so the unit cannot be trusted for machine use. A `warning`
   * (`value`): the value is **preserved verbatim and never converted**, the library does not bundle
   * UCUM content, so it cannot assert the code *is* a real unit, only that it is present and well-shaped.
   */
  FHIR_UCUM_UNIT_UNRECOGNIZED: "FHIR_UCUM_UNIT_UNRECOGNIZED",
  /**
   * Quantity/UCUM, a vital-signs Observation's measured value carries a unit the FHIR
   * vital-signs profile forbids for that LOINC code (wrong UCUM `code`, or a non-UCUM `system`). An
   * `error` (`code-invalid`): the vital-signs profile *requires* the unit, so a nonconformant one is a
   * profile violation, compared on the UCUM `code` (case- and bracket-sensitive), never the `unit` string.
   */
  FHIR_VITAL_SIGN_UNIT_NONCONFORMANT: "FHIR_VITAL_SIGN_UNIT_NONCONFORMANT",
  /**
   * Quantity/UCUM, an Observation whose profile expects a numeric `Quantity` value carries
   * a different `value[x]` variant instead (e.g. `valueString`). A `warning` (`value`): the value is
   * preserved and surfaced by its real type, a caller must not read it as a number.
   */
  FHIR_VALUE_TYPE_UNEXPECTED: "FHIR_VALUE_TYPE_UNEXPECTED",
  /**
   * Terminology, a bound coding's `system` URI is not in the frozen known-systems registry
   * (and not one the binding's value set draws from). Always `information` (`code-invalid`): an
   * unknown system may be a legitimate local/proprietary one, so it is never a defect, it only means
   * the library cannot validate codes drawn from it. Content-free, so it can never flip validity.
   */
  FHIR_CODE_SYSTEM_UNKNOWN: "FHIR_CODE_SYSTEM_UNKNOWN",
  /**
   * Terminology, a bound coding uses a **known** code `system` that is not one the
   * binding's value set draws from (e.g. an ICD-10-CM code where the binding expects RxNorm + SNOMED).
   * This is the content-free "wrong system for this binding" check, decided from the `system` alone,
   * with no value-set content. Severity follows the binding strength (`required` → `error`;
   * `extensible`/`preferred` → `warning`, since a different system may be a legitimate extension;
   * `example` → none). Compared on the `system` URI, never a code value.
   */
  FHIR_CODE_SYSTEM_UNEXPECTED: "FHIR_CODE_SYSTEM_UNEXPECTED",
  /**
   * Terminology, a configured terminology service reported that a bound coding's
   * `(system, code)` is **not a member** of the binding's value set. Severity follows the binding
   * strength (`required`/`extensible` → `error`; `preferred` → `warning`; `example` → `information`,
   * never an error). Emitted **only** when a service definitively answers `not-in`; with no service,
   * or an `unknown` answer, the library degrades to the content-free system checks and never
   * false-errors (fail-safe). Value-free, the coding location, never the code itself.
   *
   * The **only** finding that carries a {@link ValidationIssue.codeSystemVersion} record, because it
   * is the only one a terminology service produces: the release the service declared its answer was
   * made against, or the explicit mark that it declared none. Severity, emission and the fail-safe
   * degrade are all independent of it.
   */
  FHIR_CODE_NOT_IN_VALUESET: "FHIR_CODE_NOT_IN_VALUESET",
  /**
   * Profile, an instance element is present under a **closed** slicing whose discriminators
   * matched none of the profile's defined slices. A `structure` `error`: `closed` slicing forbids
   * content outside the named slices. (Under `open` slicing an unmatched element is allowed and draws
   * nothing; under `openAtEnd` it is allowed only in the trailing position, this library flags a
   * closed-slicing miss and leaves the ordering nuance unenforced.)
   */
  FHIR_PROFILE_SLICE_UNMATCHED: "FHIR_PROFILE_SLICE_UNMATCHED",
  /**
   * Profile, a slicing whose membership this library could not decide (a `profile` discriminator,
   * the R5-only `position`, a reference that leaves the closure, ...; the finding's
   * `sliceReason` names which). Emitted as `information` so slice membership is reported
   * **unchecked, never silently passed** (the fail-safe): the library does not guess a slice
   * assignment it cannot justify.
   */
  FHIR_PROFILE_SLICE_UNCHECKED: "FHIR_PROFILE_SLICE_UNCHECKED",
  /**
   * Profile, the profile defines a slice under an element that declares no `slicing` (or that is
   * missing from the snapshot), so nothing says which occurrences belong to the slice. Emitted as
   * `information` at the slice's location: the slice and every element under it are reported
   * **not checked**, never silently passed. A profile whose snapshot declares the slicing is
   * checked as usual.
   */
  FHIR_PROFILE_SLICE_NO_SLICING: "FHIR_PROFILE_SLICE_NO_SLICING",
  /**
   * Profile, an element the profile marks **must-support** is absent from the instance.
   * **Always `information`, never an error** (the fail-safe, and the single most important
   * must-support rule): must-support is a *system obligation* on the sender to be able to populate the
   * element and on the receiver to tolerate its absence, it is **not** an instance-presence
   * requirement. A strict client that errors on an absent must-support element is the classic bug this
   * code exists to avoid.
   */
  FHIR_MUST_SUPPORT_ABSENT: "FHIR_MUST_SUPPORT_ABSENT",
  /**
   * Profile, the instance's `meta.profile` declares a profile at a version the supplied
   * profile set does not carry (`canonical|version` with a different version, or an unresolvable
   * canonical). A `warning` (`business-rule`): an unknown profile
   * version is flagged rather than silently best-effort-validating against a different one.
   */
  FHIR_PROFILE_VERSION_MISMATCH: "FHIR_PROFILE_VERSION_MISMATCH",
  /**
   * Profile, an element carries a value that is not **exactly** the profile's `fixed[x]`.
   * A `value` `error`: `fixed[x]` is an equality constraint (the element SHALL match the fixed value
   * exactly, including every nested property). Compared structurally and precision-exactly (decimals
   * via {@link ../model/decimal.js}), never by echoing the value.
   */
  FHIR_PROFILE_FIXED_MISMATCH: "FHIR_PROFILE_FIXED_MISMATCH",
  /**
   * Profile, an element does not match the profile's `pattern[x]`. A `value` `error`:
   * `pattern[x]` is a **subset** constraint (the element SHALL contain *at least* the pattern's
   * properties and values, but may carry more), the weaker sibling of `fixed[x]`. Value-free.
   */
  FHIR_PROFILE_PATTERN_MISMATCH: "FHIR_PROFILE_PATTERN_MISMATCH",
  /**
   * Profile, an occurrence of a `choice[x]` element is of a type the profile does not allow there
   * (`valueString` where the profile narrows `value[x]` to `Quantity`). A `structure` `error`.
   * Decided from the occurrence's own name, never its value.
   */
  FHIR_PROFILE_TYPE_MISMATCH: "FHIR_PROFILE_TYPE_MISMATCH",
  /**
   * Profile, a `Reference` names a resource of a type none of the element's `targetProfile`s
   * allows. The type is read from the target when it resolves in the resource's `contained` set or,
   * for a Bundle, its entries, and otherwise from the reference's own `Type/id` form. A `structure`
   * `error`. Value-free, the location of the reference, never the reference.
   */
  FHIR_PROFILE_REFERENCE_TARGET_MISMATCH: "FHIR_PROFILE_REFERENCE_TARGET_MISMATCH",
  /**
   * Profile, a string value is longer than the profile's `maxLength` for the element. A `value`
   * `error`. Value-free, never the value or its length.
   */
  FHIR_PROFILE_MAX_LENGTH: "FHIR_PROFILE_MAX_LENGTH",
  /**
   * Profile, a number is below the profile's `minValue[x]` for the element. A `value` `error`.
   * Compared exactly, as decimals, never through a floating-point number.
   */
  FHIR_PROFILE_MIN_VALUE: "FHIR_PROFILE_MIN_VALUE",
  /**
   * Profile, a number is above the profile's `maxValue[x]` for the element. A `value` `error`.
   * Compared exactly, as decimals, never through a floating-point number.
   */
  FHIR_PROFILE_MAX_VALUE: "FHIR_PROFILE_MAX_VALUE",
  /**
   * Profile, the profile places a constraint on a present element that this library does not
   * check, so the element is reported **not checked, never silently passed**. Emitted as
   * `information` at the element (or the occurrence), and the finding's `uncheckedConstraint` names
   * the kind of constraint, one of {@link PROFILE_UNCHECKED_CONSTRAINTS}.
   */
  FHIR_PROFILE_CONSTRAINT_UNCHECKED: "FHIR_PROFILE_CONSTRAINT_UNCHECKED",
  /**
   * Bundle, a `Reference` inside a Bundle entry (or a `#fragment` inside a resource's
   * `contained`) that could not be resolved within the resolution closure: a fragment whose target
   * contained resource is absent, or a relative `Type/id` reference naming no entry in the Bundle. A
   * `warning` (`not-found`) and **never fatal**, the target may legitimately live outside the
   * supplied closure (a partial Bundle, an external server), so the reference is **preserved**, only
   * flagged. An absolute/logical reference that is simply external to the Bundle draws **no** finding.
   * Value-free, the FHIRPath location of the reference, never the reference string itself.
   */
  FHIR_REFERENCE_UNRESOLVED: "FHIR_REFERENCE_UNRESOLVED",
  /**
   * Bundle, the `#fragment` references among a resource's `contained` resources form a
   * **cycle** (a → b → a, or a self-reference). An `error` (`structure`): a containment cycle is
   * malformed and, to a naive transitive resolver, a denial-of-service (an unbounded loop / stack
   * blow-up). The bounded, iterative cycle guard detects it and reports it here rather than looping,
   * DoS-safe by construction. Value-free, the location of the `contained` element, never a value.
   */
  FHIR_CONTAINED_CYCLE: "FHIR_CONTAINED_CYCLE",
  /**
   * Bundle, a Bundle entry's `fullUrl` is a RESTful URL (relative `Type/id` or an absolute
   * URL ending in `Type/id`) whose id disagrees with the entry `resource.id`. An `error`
   * (`business-rule`): FHIR requires a RESTful `fullUrl` to be consistent with the resource it wraps,
   * and a disagreement can cause a reference to resolve to the wrong resource. A `urn:uuid:` (logical)
   * `fullUrl` places no constraint on `resource.id`, so it never triggers this. Value-free, the
   * location of the `fullUrl`, never either id.
   */
  FHIR_FULLURL_ID_MISMATCH: "FHIR_FULLURL_ID_MISMATCH",
  /**
   * References, two or more of a resource's `contained` resources carry the same `id`, so a
   * `#id` reference names no one of them. An `error` (`structure`): a contained id is the only name a
   * fragment reference has for its target, and nothing ranks the resources that share it. A
   * reference to the id is read as unresolved, never as the first of them, so a check that depends
   * on it is reported unchecked rather than passing. Reported at every repeat after the first, in
   * the resource validated and in each Bundle entry's resource. Value-free, the location of the
   * repeated `id`, never the id.
   */
  FHIR_CONTAINED_ID_DUPLICATE: "FHIR_CONTAINED_ID_DUPLICATE",
  /**
   * Bundle, two or more entries carry the same `fullUrl` and the same `meta.versionId` (or none),
   * outside a `history` Bundle: R4's `bdl-7` ("FullUrl must be unique in a bundle, or else entries
   * with the same fullUrl must have different meta.versionId (except in history bundles)"). An
   * `error` (`invariant`). Whether reported or not, a reference to a `fullUrl` more than one entry
   * carries names no one entry and is read as unresolved. Reported at every repeat after the first.
   * Value-free, the location of the repeated `fullUrl`, never the URL.
   */
  FHIR_FULLURL_DUPLICATE: "FHIR_FULLURL_DUPLICATE",
  /**
   * Narrative, `Narrative.div` could not be read as XHTML: it is not a string, not well-formed XML,
   * or it uses what the XML reader refuses (a DTD, an entity other than the five XML predefines, a
   * CDATA section, nesting past the depth bound). An `error` (`structure`); nothing else is checked
   * in a narrative that cannot be read. The string is kept exactly as written. Value-free, the
   * location of the `div`, never its content.
   */
  FHIR_NARRATIVE_UNREADABLE: "FHIR_NARRATIVE_UNREADABLE",
  /**
   * Narrative, the root element of `Narrative.div` is not a `div` in the XHTML namespace, as the R4
   * `xhtml` datatype requires. An `error` (`structure`). Value-free.
   */
  FHIR_NARRATIVE_ROOT_INVALID: "FHIR_NARRATIVE_ROOT_INVALID",
  /**
   * Narrative, `Narrative.div` holds an element outside the basic HTML formatting set R4 allows
   * (`txt-1`), or an element outside the XHTML namespace. An `error` (`structure`). Value-free.
   */
  FHIR_NARRATIVE_ELEMENT_ILLEGAL: "FHIR_NARRATIVE_ELEMENT_ILLEGAL",
  /**
   * Narrative, an element in `Narrative.div` carries an attribute R4 does not allow (`txt-1`). An
   * `error` (`structure`). Value-free: neither the attribute's name nor its value is reported.
   */
  FHIR_NARRATIVE_ATTRIBUTE_ILLEGAL: "FHIR_NARRATIVE_ATTRIBUTE_ILLEGAL",
  /**
   * Narrative, `Narrative.div` carries content that runs or loads code in a renderer: a `script`,
   * `iframe`, `frame`, `frameset`, `object`, `embed` or `applet` element, an `on...` event-handler
   * attribute, or a `javascript:` or `vbscript:` URL. R4 forbids all of it (`txt-1`); it is reported
   * under this code rather than as an illegal element or attribute so the hazard can be told apart.
   * An `error` (`security`). Value-free.
   */
  FHIR_NARRATIVE_ACTIVE_CONTENT: "FHIR_NARRATIVE_ACTIVE_CONTENT",
  /**
   * Narrative, a block element (`div`, `blockquote`, `table`, `ol`, `ul`, `p`) sits inside a `p`
   * in `Narrative.div`, which XHTML does not allow. An `error` (`structure`). Value-free.
   */
  FHIR_NARRATIVE_BLOCK_IN_PARAGRAPH: "FHIR_NARRATIVE_BLOCK_IN_PARAGRAPH",
  /**
   * Narrative, `Narrative.div` has no content: no character other than whitespace and no image.
   * R4 says a narrative SHALL have some non-whitespace content (`txt-2`). An `error` (`invariant`).
   * Value-free.
   */
  FHIR_NARRATIVE_EMPTY: "FHIR_NARRATIVE_EMPTY",
} as const;

/** Discriminant union of every {@link FHIR_VALIDATION_CODES} value. */
export type FhirValidationCode = (typeof FHIR_VALIDATION_CODES)[keyof typeof FHIR_VALIDATION_CODES];

/**
 * The validation codes union under its old name.
 *
 * @deprecated Use {@link FhirValidationCode}. Removed in the next minor release.
 */
export type ValidationCode = FhirValidationCode;

/**
 * The validation codes under their old, unprefixed keys.
 *
 * @deprecated Use {@link FHIR_VALIDATION_CODES}. Each old key maps to the new, prefixed code, so a comparison
 *   written against this object still matches, and a comparison against a bare old string does
 *   not. Removed in the next minor release.
 */
export const VALIDATION_CODES = {
  UNKNOWN_ELEMENT: FHIR_VALIDATION_CODES.FHIR_UNKNOWN_ELEMENT,
  RESOURCE_TYPE_UNKNOWN: FHIR_VALIDATION_CODES.FHIR_RESOURCE_TYPE_UNKNOWN,
  RESOURCE_NOT_MODELED: FHIR_VALIDATION_CODES.FHIR_RESOURCE_NOT_MODELED,
  TYPE_MISMATCH: FHIR_VALIDATION_CODES.FHIR_TYPE_MISMATCH,
  CHOICE_AMBIGUOUS: FHIR_VALIDATION_CODES.FHIR_CHOICE_AMBIGUOUS,
  CARDINALITY_MIN: FHIR_VALIDATION_CODES.FHIR_CARDINALITY_MIN,
  CARDINALITY_MAX: FHIR_VALIDATION_CODES.FHIR_CARDINALITY_MAX,
  PRIMITIVE_INVALID: FHIR_VALIDATION_CODES.FHIR_PRIMITIVE_INVALID,
  CODE_INVALID: FHIR_VALIDATION_CODES.FHIR_CODE_INVALID,
  UNHANDLED_MODIFIER_EXTENSION: FHIR_VALIDATION_CODES.FHIR_UNHANDLED_MODIFIER_EXTENSION,
  DUPLICATE_PROPERTY: FHIR_VALIDATION_CODES.FHIR_DUPLICATE_PROPERTY,
  ARRAY_WRAPPED_SCALAR: FHIR_VALIDATION_CODES.FHIR_ARRAY_WRAPPED_SCALAR,
  ARRAY_WRAPPED_CHOICE: FHIR_VALIDATION_CODES.FHIR_ARRAY_WRAPPED_CHOICE,
  NESTED_ARRAY: FHIR_VALIDATION_CODES.FHIR_NESTED_ARRAY,
  DROPPED_ELEMENT_TEXT: FHIR_VALIDATION_CODES.FHIR_DROPPED_ELEMENT_TEXT,
  ABSENCE_MARKER_CONFLICT: FHIR_VALIDATION_CODES.FHIR_ABSENCE_MARKER_CONFLICT,
  ABSENCE_MARKER_UNREADABLE: FHIR_VALIDATION_CODES.FHIR_ABSENCE_MARKER_UNREADABLE,
  RETRACTED_RESOURCE: FHIR_VALIDATION_CODES.FHIR_RETRACTED_RESOURCE,
  INVARIANT_VIOLATED: FHIR_VALIDATION_CODES.FHIR_INVARIANT_VIOLATED,
  INVARIANT_UNCHECKED: FHIR_VALIDATION_CODES.FHIR_INVARIANT_UNCHECKED,
  UCUM_UNIT_UNRECOGNIZED: FHIR_VALIDATION_CODES.FHIR_UCUM_UNIT_UNRECOGNIZED,
  VITAL_SIGN_UNIT_NONCONFORMANT: FHIR_VALIDATION_CODES.FHIR_VITAL_SIGN_UNIT_NONCONFORMANT,
  VALUE_TYPE_UNEXPECTED: FHIR_VALIDATION_CODES.FHIR_VALUE_TYPE_UNEXPECTED,
  CODE_SYSTEM_UNKNOWN: FHIR_VALIDATION_CODES.FHIR_CODE_SYSTEM_UNKNOWN,
  CODE_SYSTEM_UNEXPECTED: FHIR_VALIDATION_CODES.FHIR_CODE_SYSTEM_UNEXPECTED,
  CODE_NOT_IN_VALUESET: FHIR_VALIDATION_CODES.FHIR_CODE_NOT_IN_VALUESET,
  PROFILE_SLICE_UNMATCHED: FHIR_VALIDATION_CODES.FHIR_PROFILE_SLICE_UNMATCHED,
  PROFILE_SLICE_UNCHECKED: FHIR_VALIDATION_CODES.FHIR_PROFILE_SLICE_UNCHECKED,
  PROFILE_SLICE_NO_SLICING: FHIR_VALIDATION_CODES.FHIR_PROFILE_SLICE_NO_SLICING,
  MUST_SUPPORT_ABSENT: FHIR_VALIDATION_CODES.FHIR_MUST_SUPPORT_ABSENT,
  PROFILE_VERSION_MISMATCH: FHIR_VALIDATION_CODES.FHIR_PROFILE_VERSION_MISMATCH,
  PROFILE_FIXED_MISMATCH: FHIR_VALIDATION_CODES.FHIR_PROFILE_FIXED_MISMATCH,
  PROFILE_PATTERN_MISMATCH: FHIR_VALIDATION_CODES.FHIR_PROFILE_PATTERN_MISMATCH,
  PROFILE_TYPE_MISMATCH: FHIR_VALIDATION_CODES.FHIR_PROFILE_TYPE_MISMATCH,
  PROFILE_REFERENCE_TARGET_MISMATCH: FHIR_VALIDATION_CODES.FHIR_PROFILE_REFERENCE_TARGET_MISMATCH,
  PROFILE_MAX_LENGTH: FHIR_VALIDATION_CODES.FHIR_PROFILE_MAX_LENGTH,
  PROFILE_MIN_VALUE: FHIR_VALIDATION_CODES.FHIR_PROFILE_MIN_VALUE,
  PROFILE_MAX_VALUE: FHIR_VALIDATION_CODES.FHIR_PROFILE_MAX_VALUE,
  PROFILE_CONSTRAINT_UNCHECKED: FHIR_VALIDATION_CODES.FHIR_PROFILE_CONSTRAINT_UNCHECKED,
  REFERENCE_UNRESOLVED: FHIR_VALIDATION_CODES.FHIR_REFERENCE_UNRESOLVED,
  CONTAINED_CYCLE: FHIR_VALIDATION_CODES.FHIR_CONTAINED_CYCLE,
  FULLURL_ID_MISMATCH: FHIR_VALIDATION_CODES.FHIR_FULLURL_ID_MISMATCH,
  CONTAINED_ID_DUPLICATE: FHIR_VALIDATION_CODES.FHIR_CONTAINED_ID_DUPLICATE,
  FULLURL_DUPLICATE: FHIR_VALIDATION_CODES.FHIR_FULLURL_DUPLICATE,
  NARRATIVE_UNREADABLE: FHIR_VALIDATION_CODES.FHIR_NARRATIVE_UNREADABLE,
  NARRATIVE_ROOT_INVALID: FHIR_VALIDATION_CODES.FHIR_NARRATIVE_ROOT_INVALID,
  NARRATIVE_ELEMENT_ILLEGAL: FHIR_VALIDATION_CODES.FHIR_NARRATIVE_ELEMENT_ILLEGAL,
  NARRATIVE_ATTRIBUTE_ILLEGAL: FHIR_VALIDATION_CODES.FHIR_NARRATIVE_ATTRIBUTE_ILLEGAL,
  NARRATIVE_ACTIVE_CONTENT: FHIR_VALIDATION_CODES.FHIR_NARRATIVE_ACTIVE_CONTENT,
  NARRATIVE_BLOCK_IN_PARAGRAPH: FHIR_VALIDATION_CODES.FHIR_NARRATIVE_BLOCK_IN_PARAGRAPH,
  NARRATIVE_EMPTY: FHIR_VALIDATION_CODES.FHIR_NARRATIVE_EMPTY,
} as const;

/**
 * The canonical identity of the library's own code system for the **code-system release record**
 * carried by a membership finding. It names the two-concept vocabulary in
 * {@link CODE_SYSTEM_VERSION_RECORD_CODES} and nothing else, and it reaches an `OperationOutcome` as
 * `issue.details.coding[0].system`.
 *
 * It is **this library's** canonical, not a third-party terminology identity: the known-systems
 * registry ({@link ../terminology/systems.js}) stays a frozen set of verified external URIs and
 * gains nothing here. Renaming this is a breaking change.
 */
export const CODE_SYSTEM_VERSION_RECORD_URI =
  "https://cosyte.com/fhir/CodeSystem/code-system-version-record";

/**
 * The same constant under its old name.
 *
 * @deprecated Use {@link CODE_SYSTEM_VERSION_RECORD_URI}, named for what it holds. Removed in the next minor release.
 */
export const CODE_SYSTEM_VERSION_RECORD_SYSTEM = CODE_SYSTEM_VERSION_RECORD_URI;

/**
 * The two-concept vocabulary that says **whether** a membership answer declared the code-system
 * release it was made against. Frozen via `as const`; the set is snapshotted (see
 * `test/validation-codes.test.ts`) because it is a public wire identity.
 *
 * The concept is deliberately separate from the release string itself: the marker rides on
 * `issue.details.coding[0].code` and the declared release rides on `issue.details.text`, so no
 * release a service could declare (`"undeclared"` included) can ever be mistaken for the marker.
 */
export const CODE_SYSTEM_VERSION_RECORD_CODES = {
  /** The service declared a release; the string it declared travels beside this marker. */
  DECLARED: "declared",
  /**
   * The service was consulted, answered definitively, and declared **no** release. It is an
   * applicable, unanswered question, **not** "current" and not "not applicable": the marker is
   * emitted precisely so the silence cannot be read as currency.
   */
  UNDECLARED: "undeclared",
} as const;

/** One of the {@link CODE_SYSTEM_VERSION_RECORD_CODES}. */
export type CodeSystemVersionRecordCode =
  (typeof CODE_SYSTEM_VERSION_RECORD_CODES)[keyof typeof CODE_SYSTEM_VERSION_RECORD_CODES];

/**
 * Which code-system release a membership answer was made against, as recorded on the finding.
 *
 * Three states, all distinguishable, which is the whole point of the type:
 *
 * - the field is **absent** from a {@link ValidationIssue}: no terminology service was consulted to
 *   produce that finding, so there is no release to record (every content-free system check, every
 *   non-terminology finding);
 * - `{ declared: true, version }`: the service named the release, and `version` is its string
 *   **exactly** as declared, never normalized, trimmed, truncated or substituted;
 * - `{ declared: false }`: the service answered but named no release. The answer stands; its
 *   currency is **unknown and said so**, rather than left to a reader to fill in with "current".
 *
 * The release is always the caller's own assertion. It is never read from the instance: a resource's
 * own `Coding.version` is document content and never reaches a finding.
 */
export type CodeSystemVersionRecord =
  { readonly declared: true; readonly version: string } | { readonly declared: false };

/**
 * Why a slicing was reported `FHIR_PROFILE_SLICE_UNCHECKED`: which part of deciding membership this
 * library could not do. Each is a fixed reason about the profile or the closure, never instance
 * content, so it rides on the finding as {@link ValidationIssue.sliceReason}.
 *
 * - `no-discriminator`: the slicing declares no discriminator.
 * - `discriminator-unsupported`: a discriminator kind outside R4's `value | exists | pattern | type |
 *   profile` (the R5 `position`, or an unknown kind).
 * - `profile-discriminator`: a `profile` discriminator, which this library does not decide yet; a
 *   slicing with one among its discriminators is left unchecked whatever else it discriminates on.
 * - `path-unsupported`: a `type` discriminator path outside the element-path subset (dotted names,
 *   `[x]` choices, `$this` and `resolve()`), such as `ofType(...)`, or one that selects more than
 *   one node in an occurrence.
 * - `slice-unconstrained`: a slice declares nothing at a discriminator path: no fixed or pattern
 *   value, no cardinality for `exists`, no type for `type`.
 * - `type-undetermined`: an occurrence's concrete type cannot be read (it is neither a choice
 *   variant nor a resource), or a slice names an abstract type such as `Resource`.
 * - `target-unresolved`: a `resolve()` reference names nothing in the resource's `contained` or,
 *   for a Bundle, its entries.
 * - `profile-unavailable`: a slice's `targetProfile` names a profile that is neither a base R4 type,
 *   nor in the supplied profile set, nor returned by the base resolver, or whose supplied versions
 *   constrain different types, so the type it asks for is unknown.
 */
export const SLICE_UNCHECKED_REASONS = {
  NO_DISCRIMINATOR: "no-discriminator",
  DISCRIMINATOR_UNSUPPORTED: "discriminator-unsupported",
  PROFILE_DISCRIMINATOR: "profile-discriminator",
  PATH_UNSUPPORTED: "path-unsupported",
  SLICE_UNCONSTRAINED: "slice-unconstrained",
  TYPE_UNDETERMINED: "type-undetermined",
  TARGET_UNRESOLVED: "target-unresolved",
  PROFILE_UNAVAILABLE: "profile-unavailable",
} as const;

/** One of the {@link SLICE_UNCHECKED_REASONS}. */
export type SliceUncheckedReason =
  (typeof SLICE_UNCHECKED_REASONS)[keyof typeof SLICE_UNCHECKED_REASONS];

/**
 * Which kind of profile constraint a `FHIR_PROFILE_CONSTRAINT_UNCHECKED` finding says was not checked.
 * Each is a fixed name for a kind of constraint, never instance content, so it rides on the finding
 * as {@link ValidationIssue.uncheckedConstraint}.
 *
 * - `type-profile`: a `type.profile` the occurrence must conform to (a datatype or extension
 *   profile, a profile on a contained resource). The R4 `SimpleQuantity` profile is checked
 *   (`sqty-1`), so it is never reported this way.
 * - `target-profile`: a `targetProfile` on a `Reference` whose target's type could not be read (no
 *   `Type/id` form and no target in the closure), or whose target is of the type a constraining
 *   profile names (its conformance to that profile is not checked), or names a profile whose type
 *   is unknown; and any `targetProfile` on a `canonical`.
 * - `max-length`: a `maxLength` on an occurrence that holds no string (a complex value, a number).
 * - `value-range`: a `minValue[x]` or `maxValue[x]` that is not a number (a date, a time, a
 *   `Quantity`), or one whose type differs from the occurrence's.
 * - `binding`: a `required` or `extensible` binding other than the R4 value set the structure layer
 *   enumerates for that very element.
 * - `slice-order`: an `ordered` slicing, or `openAtEnd` rules, over more than one occurrence.
 * - `slice-invariant`: a slice's own invariant that the element it slices does not carry too.
 * - `primitive-invariant`: an invariant on an element present as a primitive value, other than
 *   `ele-1`, which the base-constraint layer decides.
 * - `unread`: a member or extension of the element definition, its binding or its types that this
 *   library does not read and that is not documentation (`contentReference`, `type.aggregation`,
 *   an extension it does not know).
 */
export const PROFILE_UNCHECKED_CONSTRAINTS = {
  TYPE_PROFILE: "type-profile",
  TARGET_PROFILE: "target-profile",
  MAX_LENGTH: "max-length",
  VALUE_RANGE: "value-range",
  BINDING: "binding",
  SLICE_ORDER: "slice-order",
  SLICE_INVARIANT: "slice-invariant",
  PRIMITIVE_INVARIANT: "primitive-invariant",
  UNREAD: "unread",
} as const;

/** One of the {@link PROFILE_UNCHECKED_CONSTRAINTS}. */
export type ProfileUncheckedConstraint =
  (typeof PROFILE_UNCHECKED_CONSTRAINTS)[keyof typeof PROFILE_UNCHECKED_CONSTRAINTS];

/**
 * A single value-free validation finding.
 *
 * `expression` is a FHIRPath location into the document (e.g. `Patient.gender`,
 * `Observation.component[1].valueQuantity.value`), it says *where* without echoing *what*. An issue
 * never contains a resource value, so it is safe to log or return in an `OperationOutcome`.
 *
 * **It is a location, and on non-conformant input it can be a location with a gap.** The segments
 * are the document's own names, and a name is echoed only when it matches the published form of a
 * FHIR name; anything else reads as the {@link ../model/path.js} `WITHHELD` marker, `"<withheld>"`.
 * A marker is not a FHIRPath identifier, so such an expression will not resolve against the
 * instance: R4 defines `OperationOutcome.issue.expression` as a FHIRPath subset that SHALL resolve
 * to a single node, and a location with a withheld segment does not. Every segment around the
 * marker is intact, so the nearest addressable ancestor is still there. Test for the marker before
 * handing an expression to a FHIRPath engine.
 */
export interface ValidationIssue {
  readonly code: FhirValidationCode;
  readonly severity: ValidationSeverity;
  /** The R4 `OperationOutcome.issue.code` this finding maps to. */
  readonly type: IssueType;
  /** FHIRPath location of the finding. */
  readonly expression: string;
  /**
   * The spec constraint key when the finding is an invariant violation (e.g. `"ait-1"`, `"obs-6"`),
   * a public FHIR identifier, never an instance value, so it is safe to surface. `undefined` for
   * every non-invariant finding. It reaches the `OperationOutcome` as `issue.details.text`.
   */
  readonly constraint?: string;
  /**
   * Which code-system release the terminology service's answer was made against, when a service was
   * consulted to produce this finding (today, `FHIR_CODE_NOT_IN_VALUESET` and only it). `undefined` for
   * every finding no service produced, including the content-free `FHIR_CODE_SYSTEM_UNKNOWN` /
   * `FHIR_CODE_SYSTEM_UNEXPECTED` checks, which consult nothing.
   *
   * A declared release is the **caller's own assertion**, a public code-system release identifier on
   * the same footing as the constraint key an invariant finding surfaces, never an instance value,
   * so it is safe to surface. It reaches the `OperationOutcome` as `issue.details`
   * ({@link ./operation-outcome.js}), and the `diagnostics` string stays derived from the finding
   * code alone.
   */
  readonly codeSystemVersion?: CodeSystemVersionRecord;
  /**
   * Why slice membership was not decided, on a `FHIR_PROFILE_SLICE_UNCHECKED` finding and only there
   * ({@link SLICE_UNCHECKED_REASONS}). A fixed reason about the profile or the closure, never an
   * instance value. `undefined` on every other finding.
   */
  readonly sliceReason?: SliceUncheckedReason;
  /**
   * Which kind of profile constraint was not checked, on a `FHIR_PROFILE_CONSTRAINT_UNCHECKED` finding
   * and only there ({@link PROFILE_UNCHECKED_CONSTRAINTS}). A fixed name, never an instance value.
   * It reaches the `OperationOutcome` as `issue.details.text`. `undefined` on every other finding.
   */
  readonly uncheckedConstraint?: ProfileUncheckedConstraint;
}

/**
 * The fixed R4 `IssueType` each validation code maps to. Written inside a function and made on
 * first use ({@link issueTypeOf}), so an import that never validates does not compile or build it.
 */
// Stryker disable next-line ObjectLiteral: a module-level table, built once per process on first use, which the mutation runner does not repeat per mutant; test/validation-codes.test.ts reads it
const ISSUE_TYPE_OF = (): Readonly<Record<FhirValidationCode, IssueType>> => ({
  FHIR_UNKNOWN_ELEMENT: ISSUE_TYPES.STRUCTURE,
  FHIR_RESOURCE_TYPE_UNKNOWN: ISSUE_TYPES.STRUCTURE,
  FHIR_RESOURCE_NOT_MODELED: ISSUE_TYPES.INFORMATIONAL,
  FHIR_TYPE_MISMATCH: ISSUE_TYPES.STRUCTURE,
  FHIR_CHOICE_AMBIGUOUS: ISSUE_TYPES.STRUCTURE,
  FHIR_CARDINALITY_MIN: ISSUE_TYPES.REQUIRED,
  FHIR_CARDINALITY_MAX: ISSUE_TYPES.STRUCTURE,
  FHIR_PRIMITIVE_INVALID: ISSUE_TYPES.VALUE,
  FHIR_CODE_INVALID: ISSUE_TYPES.CODE_INVALID,
  FHIR_UNHANDLED_MODIFIER_EXTENSION: ISSUE_TYPES.NOT_SUPPORTED,
  FHIR_DUPLICATE_PROPERTY: ISSUE_TYPES.STRUCTURE,
  FHIR_ARRAY_WRAPPED_SCALAR: ISSUE_TYPES.STRUCTURE,
  FHIR_ARRAY_WRAPPED_CHOICE: ISSUE_TYPES.STRUCTURE,
  FHIR_NESTED_ARRAY: ISSUE_TYPES.STRUCTURE,
  FHIR_DROPPED_ELEMENT_TEXT: ISSUE_TYPES.STRUCTURE,
  FHIR_ABSENCE_MARKER_CONFLICT: ISSUE_TYPES.STRUCTURE,
  FHIR_ABSENCE_MARKER_UNREADABLE: ISSUE_TYPES.CODE_INVALID,
  FHIR_RETRACTED_RESOURCE: ISSUE_TYPES.INFORMATIONAL,
  FHIR_INVARIANT_VIOLATED: ISSUE_TYPES.INVARIANT,
  FHIR_INVARIANT_UNCHECKED: ISSUE_TYPES.INFORMATIONAL,
  FHIR_UCUM_UNIT_UNRECOGNIZED: ISSUE_TYPES.VALUE,
  FHIR_VITAL_SIGN_UNIT_NONCONFORMANT: ISSUE_TYPES.CODE_INVALID,
  FHIR_VALUE_TYPE_UNEXPECTED: ISSUE_TYPES.VALUE,
  FHIR_CODE_SYSTEM_UNKNOWN: ISSUE_TYPES.CODE_INVALID,
  FHIR_CODE_SYSTEM_UNEXPECTED: ISSUE_TYPES.CODE_INVALID,
  FHIR_CODE_NOT_IN_VALUESET: ISSUE_TYPES.CODE_INVALID,
  FHIR_PROFILE_SLICE_UNMATCHED: ISSUE_TYPES.STRUCTURE,
  FHIR_PROFILE_SLICE_UNCHECKED: ISSUE_TYPES.INFORMATIONAL,
  FHIR_PROFILE_SLICE_NO_SLICING: ISSUE_TYPES.INFORMATIONAL,
  FHIR_MUST_SUPPORT_ABSENT: ISSUE_TYPES.INFORMATIONAL,
  FHIR_PROFILE_VERSION_MISMATCH: ISSUE_TYPES.BUSINESS_RULE,
  FHIR_PROFILE_FIXED_MISMATCH: ISSUE_TYPES.VALUE,
  FHIR_PROFILE_PATTERN_MISMATCH: ISSUE_TYPES.VALUE,
  FHIR_PROFILE_TYPE_MISMATCH: ISSUE_TYPES.STRUCTURE,
  FHIR_PROFILE_REFERENCE_TARGET_MISMATCH: ISSUE_TYPES.STRUCTURE,
  FHIR_PROFILE_MAX_LENGTH: ISSUE_TYPES.VALUE,
  FHIR_PROFILE_MIN_VALUE: ISSUE_TYPES.VALUE,
  FHIR_PROFILE_MAX_VALUE: ISSUE_TYPES.VALUE,
  FHIR_PROFILE_CONSTRAINT_UNCHECKED: ISSUE_TYPES.INFORMATIONAL,
  FHIR_REFERENCE_UNRESOLVED: ISSUE_TYPES.NOT_FOUND,
  FHIR_CONTAINED_CYCLE: ISSUE_TYPES.STRUCTURE,
  FHIR_FULLURL_ID_MISMATCH: ISSUE_TYPES.BUSINESS_RULE,
  FHIR_CONTAINED_ID_DUPLICATE: ISSUE_TYPES.STRUCTURE,
  FHIR_FULLURL_DUPLICATE: ISSUE_TYPES.INVARIANT,
  FHIR_NARRATIVE_UNREADABLE: ISSUE_TYPES.STRUCTURE,
  FHIR_NARRATIVE_ROOT_INVALID: ISSUE_TYPES.STRUCTURE,
  FHIR_NARRATIVE_ELEMENT_ILLEGAL: ISSUE_TYPES.STRUCTURE,
  FHIR_NARRATIVE_ATTRIBUTE_ILLEGAL: ISSUE_TYPES.STRUCTURE,
  FHIR_NARRATIVE_ACTIVE_CONTENT: ISSUE_TYPES.SECURITY,
  FHIR_NARRATIVE_BLOCK_IN_PARAGRAPH: ISSUE_TYPES.STRUCTURE,
  FHIR_NARRATIVE_EMPTY: ISSUE_TYPES.INVARIANT,
});

/** The `IssueType` table, made on first use and kept. */
let issueTypes: Readonly<Record<FhirValidationCode, IssueType>> | undefined;

/** The fixed R4 `IssueType` of a validation code. */
function issueTypeOf(code: FhirValidationCode): IssueType {
  issueTypes ??= ISSUE_TYPE_OF();
  return issueTypes[code];
}

/**
 * The single value-free human-readable line for each code. **This is the redaction chokepoint**: it
 * is keyed only by the code, so no instance value can ever reach `diagnostics`. Every string here is
 * a description of the *kind* of problem, never a rendering of the offending data. Written inside a
 * function and made on first use ({@link diagnosticFor}), like the `IssueType` table above.
 */
// Stryker disable next-line ObjectLiteral: a module-level table, built once per process on first use, which the mutation runner does not repeat per mutant; test/validation-codes.test.ts reads it
const DIAGNOSTIC_OF = (): Readonly<Record<FhirValidationCode, string>> => ({
  FHIR_UNKNOWN_ELEMENT: "Element is not defined at this location in the resource structure.",
  FHIR_RESOURCE_TYPE_UNKNOWN:
    "Resource is missing a resourceType and cannot be structurally validated.",
  FHIR_RESOURCE_NOT_MODELED:
    "No structural schema is available for this resource type; structural validation was skipped.",
  FHIR_TYPE_MISMATCH: "Element value is not of the shape its datatype requires.",
  FHIR_CHOICE_AMBIGUOUS: "More than one variant of a choice element is present.",
  FHIR_CARDINALITY_MIN: "Required element is missing.",
  FHIR_CARDINALITY_MAX: "Element appears more times than its maximum cardinality allows.",
  FHIR_PRIMITIVE_INVALID:
    "Primitive value does not match the required lexical form for its datatype.",
  FHIR_CODE_INVALID: "Code is not in the required value set for this element.",
  FHIR_UNHANDLED_MODIFIER_EXTENSION:
    "Element carries a modifierExtension this processor does not understand; it cannot be safely " +
    "processed and is rejected (fail-closed).",
  FHIR_DUPLICATE_PROPERTY:
    "Property name appears more than once on this object; FHIR requires unique property names and " +
    "uses an array for a repeating element, so the element's value is ambiguous.",
  FHIR_ARRAY_WRAPPED_SCALAR:
    "Single-valued element is wrapped in an array; FHIR JSON writes a 0..1 element as a name/value " +
    "pair and uses an array only for a repeating element, so the element's encoding is ambiguous.",
  FHIR_ARRAY_WRAPPED_CHOICE:
    "Observation value[x] choice is wrapped in an array; FHIR JSON writes a 0..1 choice as a " +
    "name/value pair and uses an array only for a repeating element, so the value's encoding is " +
    "ambiguous and no magnitude, unit or code was read from inside the wrapper.",
  FHIR_NESTED_ARRAY:
    "A JSON array appears inside another array; FHIR JSON uses an array only for a repeating " +
    "element, so this shape has no meaning and its contents were not read. Content the sender " +
    "wrote is missing from the model at this position.",
  FHIR_DROPPED_ELEMENT_TEXT:
    "Character data was written directly on this element; FHIR XML carries a primitive's value in " +
    "the value attribute, so an element has no slot for text and it was not read. Content the " +
    "sender wrote is missing from the model at this position.",
  FHIR_ABSENCE_MARKER_CONFLICT:
    "Element carries a data-absent-reason extension and a value of its own; the document asserts " +
    "both that the element holds that value and that it holds none, and neither is preferred " +
    "here. Both are preserved.",
  FHIR_ABSENCE_MARKER_UNREADABLE:
    "Element carries a data-absent-reason extension whose reason could not be read: it is absent, " +
    "empty, written more than once, or outside the value set the extension requires. The reason " +
    "is not guessed and the element is not read as populated.",
  FHIR_RETRACTED_RESOURCE:
    "Resource is marked entered-in-error; it is retracted and must not be treated as active data.",
  FHIR_INVARIANT_VIOLATED: "A resource invariant (content-validation constraint) was violated.",
  FHIR_INVARIANT_UNCHECKED:
    "A resource invariant could not be evaluated by the bounded FHIRPath engine; it is reported " +
    "unchecked rather than assumed to pass.",
  FHIR_UCUM_UNIT_UNRECOGNIZED:
    "Quantity declares the UCUM system but its unit code is absent or not a well-formed UCUM " +
    "expression; the unit is preserved verbatim and never converted.",
  FHIR_VITAL_SIGN_UNIT_NONCONFORMANT:
    "Vital-signs measurement carries a unit the vital-signs profile does not allow for this code.",
  FHIR_VALUE_TYPE_UNEXPECTED:
    "Observation value is present but not the expected type for this profile.",
  FHIR_CODE_SYSTEM_UNKNOWN:
    "Coding uses a code system that is not in the known-systems registry; its codes cannot be " +
    "validated (an unrecognized system is not itself an error).",
  FHIR_CODE_SYSTEM_UNEXPECTED:
    "Coding uses a code system that the bound value set does not draw from.",
  FHIR_CODE_NOT_IN_VALUESET:
    "Coding is not a member of the value set required by this element's binding.",
  FHIR_PROFILE_SLICE_UNMATCHED:
    "Element is present under closed slicing but matches none of the profile's defined slices.",
  FHIR_PROFILE_SLICE_UNCHECKED:
    "Slice membership could not be evaluated (an unsupported discriminator); it is reported " +
    "unchecked rather than assumed to pass.",
  FHIR_PROFILE_SLICE_NO_SLICING:
    "Profile defines a slice under an element that declares no slicing, so no occurrence can be " +
    "assigned to it; the slice and the elements under it were not checked.",
  FHIR_MUST_SUPPORT_ABSENT:
    "Profile marks this element must-support; it is absent. Must-support is a system obligation, " +
    "not an instance-presence requirement, this is informational, never an error.",
  FHIR_PROFILE_VERSION_MISMATCH:
    "Instance declares a profile at a version the supplied profile set does not carry; it was not " +
    "validated against that exact version.",
  FHIR_PROFILE_FIXED_MISMATCH:
    "Element value does not exactly match the value the profile fixes for it.",
  FHIR_PROFILE_PATTERN_MISMATCH: "Element does not match the pattern the profile requires for it.",
  // Stryker disable StringLiteral: a module-level table, built once when the module loads, which the mutation runner does not reload per mutant; test/validation-codes.test.ts reads it
  FHIR_PROFILE_TYPE_MISMATCH: "Element is of a type the profile does not allow for it.",
  FHIR_PROFILE_REFERENCE_TARGET_MISMATCH:
    "Reference names a resource of a type none of the profile's target profiles allows.",
  FHIR_PROFILE_MAX_LENGTH:
    "Element value is longer than the maximum length the profile sets for it.",
  FHIR_PROFILE_MIN_VALUE: "Element value is below the minimum value the profile sets for it.",
  FHIR_PROFILE_MAX_VALUE: "Element value is above the maximum value the profile sets for it.",
  FHIR_PROFILE_CONSTRAINT_UNCHECKED:
    "Profile constraint on this element was not checked; conformance to it is not asserted.",
  // Stryker restore StringLiteral
  FHIR_REFERENCE_UNRESOLVED:
    "Reference could not be resolved within the supplied closure; it is preserved and flagged, " +
    "never dropped (the target may live outside this Bundle).",
  FHIR_CONTAINED_CYCLE:
    "Contained resources reference each other in a cycle; the containment graph is malformed and " +
    "was reported by the bounded cycle guard rather than followed into an unbounded loop.",
  FHIR_FULLURL_ID_MISMATCH:
    "Bundle entry fullUrl is a RESTful URL whose id disagrees with the wrapped resource's id.",
  // Stryker disable StringLiteral: a module-level table, built once when the module loads, which the mutation runner does not reload per mutant; test/validation-codes.test.ts reads it
  FHIR_CONTAINED_ID_DUPLICATE:
    "Contained resource carries an id another contained resource of the same resource carries; a " +
    "reference to that id names no one of them and is not resolved.",
  FHIR_FULLURL_DUPLICATE:
    "Bundle entry carries a fullUrl another entry carries, with the same version; a reference to " +
    "that fullUrl names no one entry and is not resolved.",
  // Stryker restore StringLiteral
  FHIR_NARRATIVE_UNREADABLE:
    "Narrative could not be read as XHTML: it is not well-formed, or it uses a DTD, an entity, a " +
    "CDATA section or a nesting depth the reader refuses. It is kept exactly as written.",
  FHIR_NARRATIVE_ROOT_INVALID: "Narrative root element is not a div in the XHTML namespace.",
  FHIR_NARRATIVE_ELEMENT_ILLEGAL:
    "Narrative contains an element outside the basic HTML formatting set FHIR allows, or outside " +
    "the XHTML namespace.",
  FHIR_NARRATIVE_ATTRIBUTE_ILLEGAL:
    "Narrative contains an attribute FHIR does not allow on that element.",
  FHIR_NARRATIVE_ACTIVE_CONTENT:
    "Narrative contains active content (a script or embedding element, an event-handler " +
    "attribute, or a script URL), which FHIR forbids and a renderer must not run.",
  FHIR_NARRATIVE_BLOCK_IN_PARAGRAPH: "Narrative contains a block element inside a paragraph.",
  FHIR_NARRATIVE_EMPTY: "Narrative has no content other than whitespace.",
});

/** The diagnostic lines, made on first use and kept. */
let diagnostics: Readonly<Record<FhirValidationCode, string>> | undefined;

/**
 * The value-free diagnostic line for a code, the only text that reaches an `OperationOutcome`.
 *
 * @param code - The validation code.
 * @returns A description of the *kind* of problem, guaranteed free of any instance value.
 * @example
 * ```ts
 * import { diagnosticFor } from "@cosyte/fhir";
 * diagnosticFor("FHIR_CARDINALITY_MIN"); // "Required element is missing."
 * ```
 */
export function diagnosticFor(code: FhirValidationCode): string {
  diagnostics ??= DIAGNOSTIC_OF();
  return diagnostics[code];
}

/**
 * Construct a value-free {@link ValidationIssue}. The `IssueType` is fixed by the code; only the
 * `severity` is caller-chosen (it varies with lenient vs strict mode for some codes).
 *
 * @param code - The validation code.
 * @param severity - The R4 severity to record (mode-dependent for some codes).
 * @param expression - The FHIRPath location of the finding, never a value.
 * @param constraint - The spec constraint key, for an invariant finding only (e.g. `"ait-1"`).
 * @param codeSystemVersion - The code-system release record, for a finding a terminology service
 *   produced only. Omit it for every finding no service was consulted for; passing
 *   `{ declared: false }` is the distinct claim that a service answered and named no release.
 * @param sliceReason - Why slice membership was not decided, for a `FHIR_PROFILE_SLICE_UNCHECKED`
 *   finding only.
 * @param uncheckedConstraint - Which kind of profile constraint was not checked, for a
 *   `FHIR_PROFILE_CONSTRAINT_UNCHECKED` finding only.
 * @example
 * ```ts
 * import { validationIssue } from "@cosyte/fhir";
 * const issue = validationIssue("FHIR_CODE_INVALID", "error", "Patient.gender");
 * ```
 */
export function validationIssue(
  code: FhirValidationCode,
  severity: ValidationSeverity,
  expression: string,
  constraint?: string,
  codeSystemVersion?: CodeSystemVersionRecord,
  sliceReason?: SliceUncheckedReason,
  uncheckedConstraint?: ProfileUncheckedConstraint,
): ValidationIssue {
  const issue: ValidationIssue = { code, severity, type: issueTypeOf(code), expression };
  const withConstraint = constraint === undefined ? issue : { ...issue, constraint };
  const withVersion =
    codeSystemVersion === undefined ? withConstraint : { ...withConstraint, codeSystemVersion };
  const withReason = sliceReason === undefined ? withVersion : { ...withVersion, sliceReason };
  return uncheckedConstraint === undefined ? withReason : { ...withReason, uncheckedConstraint };
}
