/**
 * The safety readout, a never-droppable surfacing of a resource's modifier / status / negation
 * elements. This is the read-side counterpart to the validator's fail-closed layer
 * ({@link ../validate/safety.js}).
 *
 * The fail-safe rule: the library "surfaces status / verification / clinical-status
 * / `doNotPerform` / `not-taken` / `not-done` prominently, any 'flatten/summary' helper carries them
 * or refuses." {@link readSafety} is that carry: it pulls
 * every modifier element into one explicit structure, classifies the **negations** (so a positive
 * summary can never silently swallow a "refuted" / "not-taken" / "not-done" / "do-not-perform" /
 * "no known allergy" / "entered-in-error"), and reports any **unhandled `modifierExtension`** that
 * makes the resource unsafe to simplify at all. {@link assertSafeToSummarize} is that refusal: it
 * throws rather than let a caller flatten a resource whose modifier it cannot honor.
 *
 * This layer **surfaces**; it does not reconcile. It never decides which of two contradictory statuses
 * is "right", never converts, never infers clinical meaning (known limitations).
 *
 * That last sentence is load-bearing wherever a document encodes an element in a shape FHIR does not
 * define, because then the element's value is not something this layer may pick. The encodings
 * below are handled, and they reach the **same** harm by different routes. **Their number is not
 * written down here**, because every prose count in this module has gone stale at least once:
 *
 * - **A repeated property name.** FHIR JSON forbids it (json.html §2.6.2) and RFC 8259 §4 leaves the
 *   winner undefined, so the element genuinely holds two values.
 * - **An array around a `0..1` element.** FHIR JSON writes a single-valued element as a name/value
 *   pair and uses an array only for a repeating element (json.html §2.6.2.2), so `{"status":
 *   ["entered-in-error"]}` is not a `status` this library may read one-value-first-wins, and a
 *   single-value read finds no string in it at all. This is not an exotic input: array-wrapping every
 *   element is ordinary generic XML-to-JSON converter output, and that is precisely how a C-CDA or v2
 *   feed reaches a FHIR surface in practice.
 * - **An array inside an array.** FHIR JSON uses an array for a repeating element and for nothing
 *   else, so a list of lists has no meaning anywhere and the codec does not model the inner one. This
 *   is the shape where the element's value is not merely ambiguous but **absent from the model**, and
 *   the model then looks exactly like an element the sender left out.
 * - **A primitive's value written as XML element text.** FHIR XML puts a primitive's value in the
 *   `value` attribute (xml.html §2.6.1), so `<status>entered-in-error</status>` carries no value
 *   this library may read: the reader drops the character data and the model holds a `status` with
 *   no value. This is the array-inside-an-array harm reached through the XML door, and the same two
 *   shapes are the ones this layer can do nothing about except decline to affirm.
 * - **A value outside its datatype's lexical space.** R4 spells a `boolean` as `true` or `false`
 *   (datatypes.html), so `<doNotPerform value="1"/>` (ordinary v2 / C-CDA converter output) is a
 *   value the sender wrote and this library may not read: `"1"` and `"Y"` mean opposite things on
 *   different wires, and picking one would author the instruction. Unlike the four above, the
 *   *shape* here is fine; it is the **value** the reader could not turn into the datatype. Reported
 *   at `unreadableBooleans`.
 * - **Content where FHIR JSON spells a `code`.** A `code` is a JSON string (json.html §2.6.0), so
 *   `{"status":{"value":"not-done"}}` (a generic converter carrying FHIR XML's `value` attribute
 *   across as a member) and a `status` written as a number carry no code this library may read.
 *   Unlike the fifth, no value was written at the position at all, so a question about a written
 *   value answers "no" about it *truthfully* and the element then reads exactly like one the sender
 *   left out. Reported at `unreadableNegationCodes`.
 *
 * Two rules follow, and they apply to every encoding above. Each negation read runs over **every** value
 * written for the element it reads, **including through an array wrapper** and including the type gate
 * itself, because a retraction the sender wrote must not go unreported. (Nothing can be read through
 * the third and fourth; there is no value there to read. The fifth has a value and this layer
 * declines it.) And the readout stops claiming the resource is summarizable: `safeToSummarize` is
 * `false` with the locations in `shadowedProperties` / `arrayWrappedScalars` / `nestedArrays` /
 * `droppedText` / `unreadableBooleans` / `nearMissNegationCodes` / `unreadableNegationCodes`, so a
 * caller gets a refusal rather
 * than an affirmative verdict computed over one arbitrary reading of the document, or over content it
 * never saw.
 *
 * **One channel on that list is not one of the encodings above, and reads differently.** A negation is matched
 * by its exact `code`, because FHIR `code` is case-sensitive and its lexical space excludes
 * surrounding whitespace (`[^\s]+(\s[^\s]+)*`, datatypes.html). So `{"resourceType":"Procedure",
 * "status":"NOT-DONE"}` and a `status` of `" not-done"` (an upper-casing source system, a padded
 * fixed-width or CSV extract) assert no negation here, and that is the **correct** reading: folding
 * them in would accept a non-conformant document as though it were conformant and author a negation
 * the sender did not spell. Nothing about that changes. What changes is that the value is no longer
 * *invisible*: it is surfaced on `status` as always, its location is on `nearMissNegationCodes`, and
 * the readout stops affirming. Unlike every encoding above, **the value here is read** and nothing is
 * lost;
 * what the library declines is the classification, and the disclosure is the record that it declined.
 *
 * **One more channel here is not an encoding failure at all, and reads differently again.** A
 * DataAbsentReason extension is a sender's deliberate declaration that an element it could not omit
 * has no value, and reading it is how "we asked and nobody knows" stops being the same answer as "we
 * never sent this" ({@link SafetyReadout.absenceMarkers}, and {@link ../safety/absence.js} for the
 * predicate). A readable, non-conflicting one is a **disclosure**, so it is the one location-bearing
 * channel that leaves `safeToSummarize` standing. Its two neighbors behave like everything above:
 * a reason outside the extension's closed value set is refused rather than folded into `unknown`
 * ({@link SafetyReadout.unreadableAbsenceMarkers}), and a marker beside a value on one element is a
 * contradiction this layer will not resolve ({@link SafetyReadout.conflictingAbsenceMarkers}).
 *
 * @packageDocumentation
 */

import {
  childPath,
  getProperty,
  isComplex,
  isList,
  isDroppedText,
  isNestedArray,
  isPrimitive,
  rootPath,
  type FhirComplex,
  type FhirNode,
  type FhirPrimitive,
  type FhirProperty,
} from "../model/index.js";
import {
  ALLERGY_CLINICAL_SYSTEM,
  ALLERGY_VERIFICATION_SYSTEM,
  CONDITION_CLINICAL_SYSTEM,
  CONDITION_VERIFICATION_SYSTEM,
  ENTERED_IN_ERROR,
  hasUnreadableBoolean,
  isNearMissCode,
  isRetracted,
  KNOWN_MODIFIER_EXTENSION_URLS,
  NEGATION_CODE_READS,
  NO_KNOWN_ALLERGY,
  NOT_DONE,
  NOT_TAKEN,
  primitiveBooleans,
  primitiveString,
  primitiveStrings,
  REFUTED,
  SAFETY_CODEABLE_ELEMENTS,
  safetyCodeOf,
  safetyHasCodeAnySystem,
  safetyHasCoding,
  SAFETY_RESOURCE_TYPES,
  SAFETY_SCALAR_ELEMENTS,
  SNOMED_SCT,
  statusSpells,
  typesOf,
} from "./codes.js";
import {
  collectDatatypeUses,
  collectIntent,
  collectModifierElements,
  dedupeModifierElements,
  modifierLocationRebaser,
  rebaseModifierElements,
  resolveDatatypeUses,
  type DatatypeUseReading,
  type DatatypeUseReport,
  type IntentReport,
  type ModifierElementReport,
} from "./modifier-elements.js";
import { collectAbsence, type AbsenceMarker, type AbsenceReport } from "./absence.js";
import { isForeignNamespace, isForeignRoot, membersNamed, writesProperty } from "../model/node.js";
import { Trail } from "../model/path.js";
import { elementTargets, PRIMITIVE_TARGET, RESOURCE_TARGET } from "./element-definitions.js";

/**
 * `doNotPerform` on **this** node, read across every value the document wrote for it and through an
 * array wrapper. A `true` anywhere wins: the element is an instruction *not* to do the thing the
 * resource requests, so over-surfacing it is safe and missing it is not. Otherwise the first value
 * written is surfaced unchanged.
 *
 * **There is no resource-type gate, and its absence is the rule rather than an omission.** R4 flags
 * `doNotPerform` `?!` on more than one request resource (medicationrequest.html,
 * servicerequest.html, communicationrequest.html), and a modifier element is the one class a
 * consumer may never process as if it were absent. A type gate is a list of the types someone
 * remembered: the types it leaves out are not read *and not reported*, so the instruction is simply
 * never looked for, which is how a conformant `{"resourceType":"ServiceRequest","doNotPerform":
 * true}` came to read `negations: []` under `safeToSummarize: true`. The gate is dropped instead of
 * widened, because widening replaces a wrong list with a longer list of the same kind.
 *
 * What makes dropping it safe is the direction, not a census: this read can only **add** the
 * `do-not-perform` negation, never retire a finding, never flip `valid`, and never turn a refusal
 * into an affirmation. So a type nobody enumerated costs a caller a negation it can ignore, while a
 * type nobody enumerated under a gate costs a patient an instruction not to give a medication. It is
 * the same asymmetry that leaves `isRetracted` un-gated, and the opposite of `noKnownAllergy`, which
 * stays type-gated because it asserts something *positive* about a patient.
 *
 * The read goes through `primitiveBooleans`, which takes the boolean off either wire format's model,
 * so the lexical `true` the schema-free XML reader keeps as text is honored here. Before it did, this
 * element was lost across this package's own `serializeResourceXml` -> `parseResourceXml` round trip
 * and the readout affirmed `safeToSummarize` over a resource whose "do not give" had disappeared.
 *
 * **A value it cannot read leaves the read at `undefined` and is reported instead**, at
 * {@link unreadableBooleans}, the complement of this read rather than a widening of it. Nothing
 * here changes what is read: `"1"` and `"Y"` are not the R4 lexical space, they mean opposite things
 * on different wires, and reading them would author the instruction rather than surface it. The two
 * halves are decided in one place ({@link checkNegations}) so they cannot drift apart over which
 * documents they cover.
 */
function readDoNotPerform(resource: FhirComplex): boolean | undefined {
  const values = membersNamed(resource, "doNotPerform");
  if (values.some((node) => primitiveBooleans(node).includes(true))) return true;
  return primitiveBooleans(values[0])[0];
}

/** The `clinicalStatus` code system to prefer when surfacing a code, by resource type. */
function clinicalSystemFor(rt: string | undefined): string | undefined {
  if (rt === "AllergyIntolerance") return ALLERGY_CLINICAL_SYSTEM;
  if (rt === "Condition") return CONDITION_CLINICAL_SYSTEM;
  return undefined;
}

/** The `verificationStatus` code system to prefer when surfacing a code, by resource type. */
function verificationSystemFor(rt: string | undefined): string | undefined {
  if (rt === "AllergyIntolerance") return ALLERGY_VERIFICATION_SYSTEM;
  if (rt === "Condition") return CONDITION_VERIFICATION_SYSTEM;
  return undefined;
}

/**
 * A classified negation, an explicit *negative* assertion that must never collapse into its positive
 * on a summary or a round-trip. One value per distinct FHIR negation mechanism this library covers.
 */
export type NegationKind =
  /** `verificationStatus = refuted`, asserted, after investigation, to be **not** present. */
  | "refuted"
  /** SNOMED CT `716186003` in `AllergyIntolerance.code`, a recorded "no known allergy". */
  | "no-known-allergy"
  /**
   * `doNotPerform = true`, an instruction to **not** do the thing the resource requests: not to give
   * the medication, not to perform the service, not to send the communication. R4 flags it `?!` on
   * each request resource that defines it, and this negation is read wherever it is written rather
   * than on a list of types (see `readDoNotPerform`).
   */
  | "do-not-perform"
  /**
   * `status = not-taken`, the medication was **not** consumed by the patient. R4 defines the code
   * only as a `MedicationStatement.status` value; it is read wherever a `status` spells it rather
   * than on a list of types (see `statusSpells`).
   */
  | "not-taken"
  /**
   * `status = not-done`, the event did **not** happen: the vaccine was not given, the procedure was
   * not performed, the medication was not administered. R4 carries the code on the `status` of
   * `Procedure`, `Communication`, `Media`, `MedicationAdministration` and `Immunization`, and it is
   * read wherever a `status` spells it rather than on a list of types (see `statusSpells`).
   */
  | "not-done"
  /** `entered-in-error` anywhere, the record is retracted, not data. */
  | "entered-in-error";

/**
 * The order {@link SafetyReadout.negations} lists the kinds in. Fixed rather than the order the walk
 * met them, because the walk visits every resource root a document carries and a caller's list must
 * not depend on which `Bundle.entry` happened to come first. It is the order the readout has always
 * used, kept so a negation read at a new window cannot reorder the ones already there.
 */
const NEGATION_ORDER: readonly NegationKind[] = [
  "entered-in-error",
  "refuted",
  "no-known-allergy",
  "do-not-perform",
  "not-taken",
  "not-done",
];

/**
 * The complete, value-free safety readout of a resource. Every modifier element the safety resource
 * types can carry has a slot here, present or `undefined`, so a consumer building a summary
 * reads them explicitly rather than forgetting one.
 *
 * **`negations` is the authoritative safety read, and it is collected at every resource root** the
 * document carries, so a retracted `Observation`, a not-performed `Procedure` or an order marked "do
 * not give" inside `contained` or a `Bundle.entry` reaches it. The one negation not collected from
 * the walk is `no-known-allergy`, which stays the root, type-scoped read on its own field for the
 * reasons given there.
 *
 * **Two groups of fields, and the difference is which question they answer.** The location channels
 * (`unhandledModifierExtensions`, `modifierElements`, `intents`, `datatypeUses`,
 * `shadowedProperties`, `arrayWrappedScalars`, `nestedArrays`, `droppedText`, `unreadableBooleans`,
 * `nearMissNegationCodes`, `unreadableNegationCodes`, `unreadableIntents`,
 * `unreadableDatatypeUses`, `absenceMarkers`, `unreadableAbsenceMarkers`,
 * `conflictingAbsenceMarkers`, `notAssessed`) and the `safeToSummarize` derived from them (from all but
 * `absenceMarkers`, `intents` and `datatypeUses`, which disclose rather than refuse) are
 * **document-wide**: they carry FHIRPath locations, so a nested finding has an address to name, and
 * `assertSafeToSummarize` refuses over a `Bundle`'s entries. The **single-valued** fields
 * (`resourceType` / `status` / `clinicalStatus` / `verificationStatus` / `doNotPerform` / `retracted`
 * / `noKnownAllergy`) answer about **the resource handed in** and nothing nested inside it, because
 * one value cannot say which resource it came from. `negations` is the read that crosses that line:
 * it is a document-wide **set** with no locations. Branch on it, not on the single-valued fields,
 * whenever the resource may carry others.
 *
 * The single-code convenience fields (`resourceType` / `status` / `clinicalStatus` /
 * `verificationStatus`) surface one value: the
 * *preferred*-system coding of a `CodeableConcept`, falling back to the first coding when the
 * standard one is absent (which may be a local/translation code), and the first member written when a
 * non-conformant document repeated a property name or wrapped the element in an array. The classified
 * `negations` are derived from **every** coding under any system and **every** value written for the
 * element each negation reads (`resourceType`, `status`, `verificationStatus`, `code`,
 * `doNotPerform`), including the ones a repeated property name shadowed and the ones inside an array
 * wrapper **around the element**, so a refutation or a retraction cannot hide in the value a
 * single-value lookup skipped, and the type gate cannot hide a type-scoped negation behind a type it
 * did not read. That extends **one level down**, to an array around a `Coding.system` / `Coding.code`
 * inside a `CodeableConcept`, where the wrapper holds a single array position; a multi-position one is
 * reported rather than read, because pairing a `system` from one position with a `code` from another
 * would assert a coding the sender never wrote (see {@link arrayWrappedScalars}). Read a safety
 * decision off `negations`, not off the raw status string, and check `safeToSummarize` before
 * flattening anything.
 */
export interface SafetyReadout {
  /**
   * The first `resourceType` the document names, read through a repeated name or an array wrapper,
   * **bounded** to the published form of a resource type name, or `undefined` if the resource names
   * none. Every R4 type is returned exactly as written; anything that is not shaped like a type name
   * reads as the {@link WITHHELD} marker, `"<withheld>"`, because this is the one identifier on this readout
   * that a caller would interpolate to describe a location, and a location is not a place to echo
   * whatever a sender wrote. Convenience only: the type-scoped negation reads consider **every**
   * type named, not just this one, and they read it unbounded.
   */
  readonly resourceType: string | undefined;
  /** The `status` code (Observation / Immunization / DiagnosticReport / MedicationRequest·Statement). */
  readonly status: string | undefined;
  /** The `clinicalStatus` code, preferred-system-first (AllergyIntolerance / Condition). Convenience only. */
  readonly clinicalStatus: string | undefined;
  /** The `verificationStatus` code, preferred-system-first (AllergyIntolerance / Condition). Convenience only. */
  readonly verificationStatus: string | undefined;
  /**
   * `doNotPerform` **on the resource handed to {@link readSafety}**, whatever its type, read off
   * either wire format's model: the JSON codec's `boolean`, or the lexical `true` / `false` the
   * schema-free XML reader keeps as the text of the `value` attribute. Text outside that two-word
   * lexical space (`"TRUE"`, `"1"`) still reads as `undefined` (coercing it would author a value the
   * sender did not spell) but no longer silently: the element's location is on
   * {@link unreadableBooleans} and the resource is not `safeToSummarize`. So `undefined` here means
   * *either* "no boolean was written" or "one was written and could not be read", and the two are
   * told apart by that channel, never by this field.
   *
   * **Convenience only, and root-scoped like `status` beside it.** A `doNotPerform` written on a
   * resource *inside* this one, in `contained` or a Bundle `entry`, leaves this field `undefined`
   * and still puts `do-not-perform` on {@link negations}, which is the authoritative read. Branch on
   * `negations`, never on this field, when the resource may carry others.
   */
  readonly doNotPerform: boolean | undefined;
  /**
   * Whether **the resource handed to {@link readSafety}** is marked `entered-in-error` (retracted,
   * not data), read off its own `status` or `verificationStatus`.
   *
   * **Root-scoped, like `status` beside it.** A retracted resource in `contained` or a `Bundle.entry`
   * leaves this `false` (a Bundle is not retracted because one of its entries is) and still puts
   * `entered-in-error` on {@link negations}, which is the read that covers the whole document. So
   * `retracted` implies `entered-in-error` is on `negations`, never the other way round.
   */
  readonly retracted: boolean;
  /**
   * Whether **the resource handed to {@link readSafety}** is a recorded "no known allergy" (SNOMED
   * `716186003` on an `AllergyIntolerance.code`), not an allergy *to* that code.
   *
   * **Root-scoped and type-scoped, and alone among the negations in being both.** Every other
   * negation is read off an element R4 flags `?!`, where a consumer may not process the element as if
   * it were absent and surfacing one can only make a caller more careful. This one is a *positive*
   * clinical assertion read off an element R4 does not flag at all, and surfacing it from somewhere
   * inside a document could make a caller **less** careful about a patient, while leaving it
   * unsurfaced reads as *unknown*. So a nested `AllergyIntolerance` recording it reaches neither this
   * field nor {@link negations}: a declared gap in the fail-safe direction, not an oversight.
   */
  readonly noKnownAllergy: boolean;
  /**
   * Every negation asserted **anywhere in the document** (from all codings, any system), the
   * authoritative safety read: at the resource handed in and at every resource root inside it, so a
   * `contained` or `Bundle.entry` resource's retraction, refutation, `not-done` / `not-taken` status
   * or "do not perform" instruction is here. Value-free and **unlocated**, so a kind appears once
   * however many resources assert it, in a fixed order that does not depend on entry order.
   * `no-known-allergy` is the one exception and is root-scoped; see {@link noKnownAllergy}.
   */
  readonly negations: readonly NegationKind[];
  /** FHIRPath locations of `modifierExtension`s this library does not understand (fail-closed). */
  readonly unhandledModifierExtensions: readonly string[];
  /**
   * The modifier ELEMENTS present in the document, one entry per distinct location, each naming the
   * element and where it is. R4 flags several ordinary base elements `Is Modifier: true` because
   * they change how the value beside them must be read, and this is the channel that surfaces them:
   * `comparator` wherever the walk reaches a node carrying it, `implicitRules` likewise,
   * `Patient.active`, `Patient.deceased[x]` (element `deceased`, located at the member as written,
   * `deceasedBoolean` or `deceasedDateTime`), `Patient.link` (once, at `link`, however many entries),
   * `Immunization.isSubpotent`, and `use` on a `Practitioner`'s `identifier` entries. Every one of
   * them lowers {@link safeToSummarize} **on presence, at any value**: a bounded quantity summarized
   * as a point value is a wrong clinical number delivered under a clean verdict, a deceased patient
   * or a record replaced by another is not the live record a summary would present, and a
   * subpotent dose does not protect the way the record would otherwise say. `deceasedBoolean: false`
   * and `isSubpotent: false` report too, as `active: true` does, because deciding from the value
   * would be interpreting the modifier; an unreadable value (a `null`, a wrong JSON type, the `_`
   * form alone, an array wrapper, a name written twice, a `deceased` member R4 does not define) is
   * reported the same way and never read.
   *
   * `MedicationRequest.intent` is not here: it is mandatory, so it is surfaced on {@link intents}
   * instead.
   *
   * **Distinct from {@link unhandledModifierExtensions}, and the two never double-report.** A
   * modifier EXTENSION stays on that channel and draws nothing here, so one modifier extension is
   * one report. `implicitRules` is a modifier element and reports here rather than there.
   *
   * **Reporting only.** The element is surfaced and never interpreted: no bound, no range, no
   * inequality is read out of a `comparator`, and no value, code or URI is carried. See
   * {@link ../safety/modifier-elements.js} for the recognition predicate, for what a location may
   * carry, and for the resource type names that may root one.
   *
   * Empty for a document carrying none of them, where this readout returns exactly what it always
   * did.
   */
  readonly modifierElements: readonly ModifierElementReport[];
  /**
   * `MedicationRequest.intent`, surfaced at **every `MedicationRequest` root** the document carries
   * (the resource handed in, a `contained` one, a `Bundle.entry`): the code exactly as written,
   * paired with the location of that root's `intent`, one pair per root, in walk order.
   *
   * R4 flags `intent` a modifier (a `proposal` is not an `order`) and makes it mandatory, so it is
   * surfaced the way `status` is rather than refused on presence, and a readable one **does not
   * lower {@link safeToSummarize}**. Only the eight codes of the R4 value set can appear here,
   * matched exactly and case-sensitively, so this field carries no text the library did not spell.
   * An `intent` that is present and not one of them is on {@link unreadableIntents} instead, and its
   * root surfaces nothing here. A root with no `intent` at all surfaces nothing and refuses nothing:
   * a missing mandatory element is the validator's verdict, not this readout's.
   *
   * No meaning is read from the code: nothing here says whether a request is in force.
   */
  readonly intents: readonly IntentReport[];
  /**
   * `use` on an Identifier, a HumanName, an Address or a ContactPoint, surfaced at **every covered
   * position** the document carries: the code exactly as written, paired with the location of that
   * `use` element, one pair per position, in walk order.
   *
   * The covered positions sit below a resource root of one of the eight types this library's safety
   * layer models (`AllergyIntolerance`, `Condition`, `DiagnosticReport`, `Immunization`,
   * `MedicationRequest`, `MedicationStatement`, `Observation`, `Patient`), whether that root is the
   * resource handed in, a `contained` one or a `Bundle.entry`: every member named `identifier` or
   * `groupIdentifier` at any depth (a Reference's identifier included), and on a `Patient` its
   * `name`, `telecom` and `address` and the same three on each `contact` entry. A position belongs to
   * its nearest enclosing resource root, and a root of any other type reads nothing here.
   *
   * R4 flags `use` a modifier on all four datatypes, so that an `old` or `temp` entry is not taken
   * for a current one. It is optional and written on most records, so it is surfaced rather than
   * refused on presence, and a readable one **does not lower {@link safeToSummarize}**. Only a code
   * of the value set of the position's OWN datatype is surfaced, matched exactly, so `temp` reads on
   * all four and `maiden` on a HumanName only, and this field carries no text the library did not
   * spell. A `use` that is present and not one of those codes is on {@link unreadableDatatypeUses}
   * instead. A position with no `use` surfaces nothing.
   *
   * **Surfaced, never interpreted.** Nothing here maps `old` or `temp` to "not current", and nothing
   * is filtered, reordered or picked as the current entry: which entry to show is the caller's
   * decision. `Practitioner.identifier.use` is not here: it keeps its presence rule on
   * {@link modifierElements}. **Declared limits:** a datatype carried as an extension value
   * (`valueIdentifier`, `valueHumanName`, `valueAddress`, `valueContactPoint`) is not read, nor is a
   * position inside a nested resource root whose type is not one of the eight (a contained
   * `Organization`'s `identifier` or `telecom`); and an ended `period` on an entry is a separate
   * element this does not read.
   *
   * Located by the same bound and the same root rule as {@link modifierElements}.
   */
  readonly datatypeUses: readonly DatatypeUseReport[];
  /**
   * FHIRPath locations where the document wrote a property name more than once, so the element has
   * several values and no rule says which one the sender meant (fail-closed). Empty on every
   * conformant document, since FHIR JSON requires unique property names.
   */
  readonly shadowedProperties: readonly string[];
  /**
   * FHIRPath locations where a `0..1` safety element (or `resourceType`) arrived wrapped in a JSON
   * array, the shape a generic XML-to-JSON converter emits for every element. Empty on every
   * conformant document, since FHIR JSON uses an array only for a repeating element.
   */
  readonly arrayWrappedScalars: readonly string[];
  /**
   * FHIRPath locations where the document wrote an array inside an array, a shape FHIR JSON gives no
   * meaning at any position. Unlike every other location here the content at these is **not
   * readable**: the codec does not model an inner array, so this is the record that something was
   * written where the model now shows an empty element. Whole resources have been lost this way
   * inside a Bundle entry. Empty on every conformant document.
   */
  readonly nestedArrays: readonly string[];
  /**
   * FHIRPath locations where an XML document wrote **character data directly on a FHIR element**,
   * which has no slot for it: a primitive's value travels in the `value` attribute (xml.html
   * §2.6.1), so the reader drops the text. Like `nestedArrays` the content at these locations is
   * **not readable**, and the element then looks exactly like one the sender left out, which is how
   * `<status>entered-in-error</status>` came to read as a live record. Empty on every conformant
   * document and on every document read from JSON.
   */
  readonly droppedText: readonly string[];
  /**
   * FHIRPath locations where a `boolean`-valued safety element carries a **written value outside the
   * R4 `boolean` lexical space** (`true` / `false`, datatypes.html), so the element is present, the
   * sender filled it in, and the read still returns `undefined`. `<doNotPerform value="1"/>` and
   * `value="Y"` are ordinary v2 / C-CDA converter output and land here; without the location they
   * read exactly like `value="0"`, and a "do not administer" is indistinguishable from its opposite.
   * Its content is **not readable**, as {@link nestedArrays}' and {@link droppedText}' is, and like
   * them it carries locations and no values. **How many channels share that property is deliberately
   * not written down**: that census has gone stale here before.
   * The element read is `doNotPerform`, at any resource root, on any type; it is the only `boolean`
   * this readout takes off a document at all, since `retracted` and `noKnownAllergy` come from codes
   * and codings. Empty whenever each `doNotPerform` is written as exactly `true` or `false`. That is
   * not every schema-valid document: R4's XML schema takes `<doNotPerform value=" true"/>`, since its
   * `xs:boolean` collapses surrounding whitespace, and R4 says an XML reader SHOULD trim it. This
   * reader does not trim, so that value lands here and the resource is not `safeToSummarize`.
   */
  readonly unreadableBooleans: readonly string[];
  /**
   * FHIRPath locations of a `code`-valued negation element holding a value that differs from a code
   * this layer classifies **only by letter case, only by surrounding whitespace, or by both**, where
   * the exact-string match therefore declined it and **that** negation was not classified.
   *
   * **Nothing is dropped at parse time.** Unlike the channels above it, this one does not mark
   * content the codec could not keep: the value is in the model, at the element this location names,
   * and a caller walking the model finds it there. What did not happen is the *classification*. FHIR
   * `code` is case-sensitive and its lexical space excludes surrounding whitespace
   * (`[^\s]+(\s[^\s]+)*`, datatypes.html), so `"NOT-DONE"` and `" not-done"` are not the code
   * `not-done` and this library will not read them as one. **The value is never coerced, trimmed or
   * case-folded into the negation**: that would accept a non-conformant document as though it were
   * conformant and author a negation the sender did not spell. What this channel fixes is that the
   * refusal used to be *silent*: a caller branching on {@link negations}, which is what this
   * readout tells it to do, saw an empty list over a document that plainly spelled a negation.
   *
   * **This is NOT a promise that the value appears elsewhere on this readout, and the difference
   * bites in two ordinary shapes.** `status` / `verificationStatus` are **root-scoped** and
   * single-valued, and this channel is document-wide, so a near miss inside `contained` or a
   * `Bundle.entry` leaves them holding the *root's* value or `undefined`; and
   * `verificationStatus` surfaces the preferred-system coding, so a near miss in a second coding is
   * not the code it shows. Walk the model at the location; do not read the value off a convenience
   * field.
   *
   * **A near miss is suppressed where the same element also spells that code exactly**, because the
   * negation is then classified and a caller has it. R4 permits translation codings beside the one
   * from a required binding's value set (terminologies.html), so a `verificationStatus` carrying
   * `refuted` from the standard system and `REFUTED` from a local one is **conformant** and draws
   * nothing here. The suppression is per code, so a near miss of a *different* code at that element
   * still reports.
   *
   * The elements are the `code`-valued ones the negation read looks at, `status` and
   * `verificationStatus`, at **every resource root**, which is {@link negations}' window.
   * {@link arrayWrappedScalars} reaches every root too, but only for the `Coding` members of the
   * elements that same table marks `codings` (`verificationStatus`, not `status`), and its
   * element-level half is scoped to the resource types whose cardinality this layer knows, so the
   * two windows are **not** the same window. `AllergyIntolerance.code` is **not** among them: SNOMED
   * `716186003` is a *positive* assertion whose read is root- and type-scoped (see
   * {@link noKnownAllergy}), and disclosing a near miss at every root would report the miss where
   * an exact hit is read by nothing.
   *
   * **Value-free, like every location on this readout**: the text that failed to match is not
   * carried here or anywhere else, and neither is the code it resembles.
   *
   * **Empty for every conformant document read from JSON, with one shape admitted rather than claimed
   * away**: a `CodeableConcept` may carry translation codings beside the one a required binding's
   * value set supplies, and R4 asks only that *one* coding come from that set (terminologies.html)
   * while `datatypes.html` asks that each coding represent the same concept **without a SHALL**.
   * Under that permissive reading a document whose translation coding differs from a negation code
   * **only by case** is conformant, and this channel discloses it. (Only the case half can be: a
   * surrounding-whitespace value is outside `code`'s lexical space whatever coding carries it.)
   * Over-disclosure is the fail-safe direction, and the slice's own tests pin the case.
   * **In XML the whitespace half is a further declared limit rather than a
   * claim**: R4 derives `code` from `xs:token` (fhir-base.xsd), whose
   * `whiteSpace=collapse` facet strips surrounding whitespace *before* validation, so
   * `<status value=" not-done"/>` is schema-valid and a schema-validating consumer reads it as the
   * code. This reader is schema-free and does not collapse, so it discloses rather than reads. That
   * is the fail-safe direction, and it is stated here rather than claimed away.
   */
  readonly nearMissNegationCodes: readonly string[];
  /**
   * FHIRPath locations of a `code`-valued negation element holding **content at a position no
   * datatype FHIR spells there can hold**: an object carrying **any member outside**
   * `{coding, text, id, extension}` (`{"status":{"value":"not-done"}}` and
   * `{"status":{"id":"s1","value":"not-done"}}`, the members a generic converter makes of FHIR XML's
   * `value` attribute and the primitive's own metadata beside it), an object carrying **no member at
   * all** (`ele-1` forbids an element with no value, children or extension), or a written value that
   * is not a string at all. **`ele-1` grounds that one arm; it is not a rule this channel
   * enforces**, and `{"status":{"id":"s1"}}` / `{"status":{"coding":[]}}` violate it too and are
   * deliberately not reported, their members being ones FHIR spells here. The element is present, and the negation read still returned nothing, so `{"resourceType":"Procedure","status":{"value":"not-done"}}` read `negations: []`
   * under `safeToSummarize: true`, indistinguishable from a procedure that was carried out.
   *
   * **The shape complement of {@link nearMissNegationCodes}, and the two do not overlap.** That one
   * covers a *value* the exact match declined; this one covers a *position* the read could take no
   * value from at all, which is the case a value-shaped question cannot see. It is the same
   * distinction that keeps an object at `doNotPerform` off {@link unreadableBooleans}, which asks
   * only about written values.
   *
   * **Nothing reads through this location.** `{"value":"not-done"}` is the *XML* spelling of a
   * primitive; FHIR JSON spells a `code` as a JSON string (json.html §2.6.0), so descending to find
   * the code would resolve a negation out of an encoding no version of FHIR defines for JSON. The
   * value is in the model at the location named here and a caller walking it finds it. **What this
   * fixes is the silence, not the strictness**, the same disposition
   * {@link nearMissNegationCodes} takes.
   *
   * **Two datatypes reach a root `status`, and this clears both.** R4 spells it a `code` on the
   * overwhelming majority of types and a **`CodeableConcept`** on `MedicinalProductAuthorization`
   * and `SubstanceSpecification`; R5 adds several more, including a mandatory
   * `DeviceAssociation.status`; DSTU2 spells every one a `code`. So the question is about the
   * **shape**, not about which read succeeded: a complex **all of whose members** are ones FHIR
   * spells here (`coding`, `text`, `id`, `extension`) is left alone, whether or not a code came out
   * of it, while **any** member outside that set is reported, as is an object with **no** member at
   * all (`ele-1`: an element present in a resource SHALL carry a value, children defined for its
   * type, or an extension). The polarity is load-bearing: exempting a shape for carrying *one* legal
   * member would read `{"status":{"id":"s1","value":"not-done"}}` as clean, and that is the same
   * converter output. Keyed on "no string was read" instead, this would refuse the published R4
   * `MedicinalProductAuthorization` example, which was measured rather than feared.
   *
   * **The element is `status`, at every resource root**, which is {@link negations}' window: the
   * entry node plus every node carrying its own `resourceType`, so a `Bundle.entry` or `contained`
   * resource is covered. **`verificationStatus` is deliberately absent and it is a declared limit**:
   * its shape complement is a *primitive* at the element, and `Condition.verificationStatus` **is** a
   * `code` in DSTU2, a version this reader ingests tolerantly, so the same predicate would report a
   * conformant DSTU2 document. Both directions are pinned rather than described.
   *
   * **Value-free, like every location on this readout**: neither the content at the position nor
   * anything read out of it is carried here.
   *
   * **Empty for every conformant document this library has been measured against, in either wire
   * format**, and the limit is declared rather than claimed away: a version spelling a root `status`
   * as a datatype whose members are none of the above would be reported, and the census found none
   * in R4, R5 or DSTU2. The XML reader models a `value` attribute beside `id` / `extension` children
   * as a primitive, so a conformant `<status value="not-done"><extension …/></status>` is read. A
   * primitive whose value is *absent* is not reported either: that is the conformant
   * `data-absent-reason` shape (json.html §2.6.2.3), and it is content the read never stepped over.
   * **The converse limit:** a shape **all of whose members** are ones FHIR spells here is never
   * reported, so a code buried under `{"status":{"coding":{…}}}` at a type whose `status` is a
   * `code` stays silent. One member outside the set is enough to report, so this covers only a shape
   * that is wholly a `CodeableConcept`.
   */
  readonly unreadableNegationCodes: readonly string[];
  /**
   * FHIRPath locations of a `MedicationRequest.intent` this library could not read as one of the
   * eight R4 codes, at any `MedicationRequest` root: a string outside them (including a case or
   * surrounding-whitespace variant of one, and the empty string), a JSON `null`, a value of another
   * JSON type, the `_` form with no value, an array wrapper, or the name written twice.
   *
   * `intent` is a modifier bound to its value set at required strength, so a value outside it says
   * something this library cannot establish, and **nothing is case-folded, trimmed or mapped to a
   * nearby code**: the root surfaces no code on {@link intents}, its location is here, and the
   * resource is not {@link safeToSummarize}. Value-free: the text that failed is carried nowhere.
   *
   * Located by the same bound and the same root rule as {@link modifierElements}. Empty for every
   * conformant document.
   */
  readonly unreadableIntents: readonly string[];
  /**
   * FHIRPath locations of a `use` on an Identifier, a HumanName, an Address or a ContactPoint, at a
   * covered position ({@link datatypeUses}), that this library could not read as a code of that
   * position's own R4 value set: a string outside it (a case or surrounding-whitespace variant of a
   * code, the empty string, or a code from a sibling set, such as `maiden` on an Identifier), a JSON
   * `null`, a value of another JSON type, the `_use` form with no value, an array wrapper, or the
   * name written twice.
   *
   * Each `use` is a modifier bound to its value set at required strength, so a value outside it says
   * something this library cannot establish, and **nothing is case-folded, trimmed or mapped to a
   * nearby code**: the position surfaces no code on {@link datatypeUses}, its location is here, and
   * the resource is not {@link safeToSummarize}. Value-free: the text that failed is carried
   * nowhere.
   *
   * Located by the same bound and the same root rule as {@link modifierElements}. Empty for every
   * conformant document.
   */
  readonly unreadableDatatypeUses: readonly string[];
  /**
   * Every element the document declares an absence for, with the reason the sender spelled and the
   * FHIRPath location of the element it sits on. This is the read that separates "we asked and
   * nobody knows" from "we never sent this": both leave the element value-absent, and before this
   * channel the two were the same answer to a caller.
   *
   * The marker is the R4 DataAbsentReason **extension**, on a complex element or on a primitive's
   * extension metadata, in either wire format. See {@link ../safety/absence.js} for the recognition
   * predicate, for the closed value set a `code` is drawn from, and for the two neighboring shapes
   * that are deliberately NOT markers (the same code system used as a `Coding` inside a coded
   * element, and the `Observation.dataAbsentReason` ELEMENT with its own `obs-6` invariant).
   *
   * **This channel does NOT lower {@link SafetyReadout.safeToSummarize}**, and it is the only
   * location-bearing channel here that does not. Every other one marks something the library could
   * not read or could not rank; a readable, non-conflicting marker is the opposite, a disclosure the
   * sender made deliberately and the caller can now read. Refusing to summarize over it would
   * withdraw an affirmation from a conformant document, which is the one direction this layer's
   * contract forbids. The two channels beside it, {@link SafetyReadout.unreadableAbsenceMarkers} and
   * {@link SafetyReadout.conflictingAbsenceMarkers}, do lower it, and for the ordinary reason.
   *
   * **Document-wide**, like the location channels beside it: a marker inside `contained` or a
   * `Bundle.entry` is here, with a location that names where it sits.
   *
   * Empty for every document that carries no DataAbsentReason extension, which is where a document
   * carrying none reads exactly as it did before this channel existed.
   */
  readonly absenceMarkers: readonly AbsenceMarker[];
  /**
   * FHIRPath locations of elements carrying an absence marker whose reason this library could not
   * read: no `valueCode`, a `valueCode` holding no readable string, an empty one, one written twice,
   * or a code outside the closed fifteen-concept value set the extension's required binding names.
   *
   * **Nothing is read as `unknown` and nothing is read as populated.** Coercing an unreadable code
   * into the value set's most common member would author a reason the sender did not spell, and
   * treating the element as populated would erase the declaration entirely. The element stays
   * value-absent, the marker stays unread, and this location is the record that a declaration was
   * made and could not be honored. It is the same disposition
   * {@link SafetyReadout.nearMissNegationCodes} takes for the same reason.
   *
   * **Value-free**: neither the code that failed to match nor anything else from the element is
   * carried, only the location.
   *
   * Empty for every conformant document, in either wire format: the extension's `value[x]` binds to
   * that value set at required strength, so a member of it is what a conformant document writes.
   */
  readonly unreadableAbsenceMarkers: readonly string[];
  /**
   * FHIRPath locations of elements that carry an absence marker **and** a value of their own, so the
   * document says both "here is the value" and "there is no value" about one element.
   *
   * Nothing here resolves the contradiction. The value stays in the model where a caller walking it
   * finds it, the marker stays on {@link SafetyReadout.absenceMarkers} when its reason is readable,
   * and this location is what stops a caller silently preferring whichever of the two its own read
   * happened to reach first.
   *
   * A complex element "carries a value" when it holds any member beyond `id`, `url`, `extension`,
   * `modifierExtension` and the JSON encoding's `resourceType`, none of which is the value a marker
   * denies; a primitive carries one when its value channel is filled.
   *
   * Empty for every conformant document: an element the sender has data for is written with the
   * data and no marker.
   */
  readonly conflictingAbsenceMarkers: readonly string[];
  /**
   * FHIRPath locations of the resource roots this layer did **not assess**, because their type is
   * not one it models: the entry node, or a resource at any position the R4 and R4B definitions type
   * as `Resource` (`contained`, `Bundle.entry.resource`, `Bundle.entry.response.outcome`,
   * `Parameters.parameter.resource` and `parameter.part.resource`), whose `resourceType` names a
   * type outside `AllergyIntolerance`, `Bundle`, `Condition`, `DiagnosticReport`, `Immunization`,
   * `MedicationRequest`, `MedicationStatement`, `Observation`, `Patient` and `Practitioner`, or names
   * no type at all. A node at one of those positions is a resource root whether or not it writes a
   * `resourceType`, so one that writes none is listed here, and so is a value there that is not an
   * object at all. A root that names several types is listed when any of them is outside that set.
   *
   * What is a resource is decided by position alone. A `resourceType` written anywhere else, on a
   * Bundle entry, a backbone element or a datatype, is a stray key: it does not make that node a
   * resource and does not hide a resource position below it, and the node that carries it is listed
   * here too, since what such a document means is not known.
   *
   * **An element the definitions do not define is listed here too, by its own location.** Inside a
   * resource of one of the types above, every element at every depth (a backbone element, a
   * datatype, an extension, a primitive's extension) is checked against what the R4 and R4B
   * definitions say may be written there: `entry` on a Patient, `Entry` or `Contained` in the wrong
   * case, an extra key on a Bundle entry or a Coding, a member of an object written where a
   * primitive belongs, a `resourceType` on a Bundle entry, an XML element in a namespace other than
   * its parent's under any declaration (a prefix, a default `xmlns`, or `xmlns=""`; the narrative
   * `div` in XHTML excepted). No valid document carries one, but the reader keeps
   * it in the model, where a caller that flattens the whole tree would summarize what sits under it,
   * a retraction included. Nothing below such an element is checked against the definitions in
   * turn. A name defined by
   * either release is defined, so a document of either reads as it is written. `validateResource`
   * reports the same elements as `FHIR_UNKNOWN_ELEMENT`. A value written where the definitions put only
   * a complex type (`"code": "x"` on an Observation) is listed here as well, by its location, since
   * a caller that flattens the tree would read the string as that element; the validator does not
   * report it as `FHIR_UNKNOWN_ELEMENT`, since its name is defined.
   *
   * The status codes that withdraw or cancel a record differ by type (`revoked` on a
   * ServiceRequest, `cancelled` on an Encounter, `inactive` on an R4B NutritionProduct), and this
   * layer reads their meaning only for the types it models. For any other type it cannot tell a
   * current record from a withdrawn one, so it says so here and the resource is not
   * {@link safeToSummarize}. The un-gated reads still run at such a root, so a retraction or a
   * `not-done` written there is still on {@link negations}; an empty `negations` beside a non-empty
   * `notAssessed` means "not looked for", never "none".
   *
   * **Value-free and document-wide**, like the location channels beside it: the location is the
   * root's own path, and the type name in it is bounded exactly as {@link resourceType} is.
   *
   * Empty for every document whose resource roots are all of the types named above and whose
   * elements are all ones the definitions define.
   */
  readonly notAssessed: readonly string[];
  /**
   * `false` when the resource must not be flattened: a resource root is of a type this layer does
   * not model or an element is one the definitions do not define ({@link notAssessed}), an unhandled `modifierExtension` is present, a
   * modifier ELEMENT is present, a
   * repeated property name left an element with more than one value, a `0..1` safety element
   * arrived array-wrapped, an array inside an array left content the codec could not read, XML
   * character data on an element was dropped, a boolean-valued safety element carries a written
   * value this layer cannot read, a `code`-valued negation element carries a value that spells a
   * negation code bar its case or its surrounding whitespace, such an element holds content at a
   * position no `code` read can reach, a `MedicationRequest.intent` is not one of the eight R4
   * codes, a `use` on an Identifier, a HumanName, an Address or a ContactPoint is not a code of its
   * datatype's R4 value set, an element declares an absence in a reason this library
   * cannot read, or an element declares an absence and carries a value. Each is a case where a
   * summary would have to assert something this library cannot establish (for the negation pair,
   * that no negation was asserted; for the absence pair, which of two contradictory answers the
   * element holds), so it declines instead.
   *
   * **A readable, non-conflicting absence marker does NOT move this**, and that exception is the
   * point of the channel rather than a hole in the rule: the declaration is read, carried and
   * addressable, so nothing about the document is unestablished. See
   * {@link SafetyReadout.absenceMarkers}. **Nor does a readable `intent`**, which is surfaced on
   * {@link SafetyReadout.intents} for the caller to read, **nor a readable `use`** on the four
   * datatypes, which is surfaced on {@link SafetyReadout.datatypeUses}: `old` and `temp` included,
   * because refusing on WHICH code was written would be interpreting the modifier.
   */
  readonly safeToSummarize: boolean;
}

/**
 * Collect the FHIRPath locations of every `modifierExtension` whose URL this library cannot honor,
 * a deep walk of the whole resource, so a modifier nested in a backbone element or a contained
 * resource is caught too.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of unhandled `modifierExtension`s, in document order.
 * @example
 * ```ts
 * import { parseResource, unhandledModifierExtensions } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Patient","modifierExtension":[{"url":"http://example.org/x"}]}',
 * );
 * unhandledModifierExtensions(resource, "Patient"); // ["Patient.modifierExtension[0]"]
 * ```
 */
export function unhandledModifierExtensions(resource: FhirComplex, path: string): string[] {
  return [...sharedWalk(resource, path).modifiers];
}

/**
 * Collect the modifier ELEMENTS a resource carries, a deep walk of the whole document, so one
 * nested in a backbone element, a contained resource or a Bundle entry is caught too. This is the
 * standalone form of {@link SafetyReadout.modifierElements} and returns exactly what that channel
 * carries.
 *
 * **It takes no `path`, unlike its siblings on this module, and that is deliberate.** A
 * modifier-element location may root at a resource type name only when the name is one this library
 * defines, so the root is derived here from the document's own type against that fixed set rather
 * than supplied by a caller who could root it at anything.
 *
 * @param resource - The resource model.
 * @returns The modifier elements present, in document order, one per distinct location.
 * @example
 * ```ts
 * import { modifierElements, parseResource } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Observation","valueQuantity":{"value":0.01,"comparator":"<","unit":"mg"}}',
 * );
 * modifierElements(resource); // [{ element: "comparator", location: "Observation.valueQuantity.comparator" }]
 * ```
 */
export function modifierElements(resource: FhirComplex): ModifierElementReport[] {
  const types = typesOf(resource);
  const prefix = safetyPrefix(types);
  return rebaseModifierElements(sharedWalk(resource, prefix).modifierElements, prefix, types);
}

/**
 * The FHIRPath prefix every location on this readout is built from: the document's own
 * `resourceType`, bounded, or FHIRPath's own `$this` when it names none.
 *
 * @internal
 */
function safetyPrefix(types: readonly string[]): string {
  const rt = types[0];
  return rt === undefined ? "$this" : rootPath(rt);
}

/**
 * The resource types whose safety-critical elements this layer reads, so a root of one of them can
 * be assessed: the seven `SAFETY_RESOURCE_TYPES`, `Patient` and `Practitioner`, whose modifier
 * elements the modifier read covers, and `Bundle`, which R4 gives no modifier element of its own
 * and whose entries are judged one by one as resource roots. Written out rather than derived from
 * another set, so a set that grew elsewhere cannot widen what this layer affirms.
 *
 * Any other type, an R4 type this layer does not model or one a later version added, is listed on
 * {@link SafetyReadout.notAssessed}: what its status codes mean is not known here, so a cancelled
 * or withdrawn record of that type could not be told from a current one.
 */
const ASSESSED_RESOURCE_TYPES: ReadonlySet<string> = new Set([
  "AllergyIntolerance",
  "Bundle",
  "Condition",
  "DiagnosticReport",
  "Immunization",
  "MedicationRequest",
  "MedicationStatement",
  "Observation",
  "Patient",
  "Practitioner",
]);

/**
 * Whether a resource root can be assessed: it names at least one type, and every type it names is
 * one this layer models. A root naming two types, one of them unmodeled, is not assessed, so the
 * second name cannot be hidden behind the first.
 */
function isAssessedRoot(types: readonly string[]): boolean {
  return types.length > 0 && types.every((type) => ASSESSED_RESOURCE_TYPES.has(type));
}

/**
 * Collect the FHIRPath locations where the document wrote a property name more than once, a deep
 * walk of the whole resource. FHIR JSON requires unique property names (json.html §2.6.2: "Property
 * names SHALL be unique") and expresses repetition with an array, so this is empty for every
 * conformant document; a non-empty result means an element carries several values and RFC 8259 §4
 * gives no rule for choosing between them.
 *
 * The location names the element, not the individual member: FHIRPath has no way to address "the
 * second `status` member", so one object element reports its path once however many members shadowed
 * the name there. Two *different* objects that each repeat the same name still report separately, and
 * where those objects are themselves duplicates of each other the two locations read identically, for
 * the same reason: the path is all FHIRPath can say.
 *
 * **Scope: object elements.** A repeated name inside a primitive's `_`-sibling (its R4 `Element`
 * metadata, which is `id` and `extension`, never `modifierExtension`) is reported by the reader as a
 * `FHIR_DUPLICATE_PROPERTY` issue but does not appear here: nothing in that metadata feeds a safety
 * verdict, so it cannot make one wrong.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of the shadowed members, in document order.
 * @example
 * ```ts
 * import { parseResource, shadowedProperties } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Observation","status":"final","status":"entered-in-error"}',
 * );
 * shadowedProperties(resource, "Observation"); // ["Observation.status"]
 * ```
 */
export function shadowedProperties(resource: FhirComplex, path: string): string[] {
  const out: string[] = [];
  if (anyShadowed(resource)) collectShadowed(resource, path, out);
  return out;
}

/**
 * Collect the FHIRPath locations where a `0..1` safety element arrived wrapped in a JSON array, a
 * deep walk of the whole resource (so a resource inside `contained` or a Bundle `entry` is covered).
 *
 * FHIR JSON represents a `0..1` element as a name/value pair and a repeating element as an array
 * (json.html §2.6.2.2), so an array here is non-conformant. It matters far more than that sounds:
 * array-wrapping **every** element is ordinary generic XML-to-JSON converter output, which is exactly
 * the route a C-CDA or v2 feed takes to a FHIR surface, and a single-value read of
 * `{"status":["entered-in-error"]}` finds no string at all. The negation reads now see through the
 * wrapper ({@link ../safety/codes.js} `primitiveStrings`), so the retraction is no longer missed; this
 * is the second half, the **refusal to affirm** a positive verdict over a document whose safety-bearing
 * element the sender encoded in a shape FHIR does not define.
 *
 * **Scope: a resource root, and three windows that are scoped differently because they are grounded
 * differently.** They are named as three rather than blurred into one, because a sentence that made
 * them one window was false here for as long as the negation read was wider than the report:
 *
 * 1. **The cardinality table**, `SAFETY_SCALAR_ELEMENTS` on a {@link ../safety/codes.js}
 *    `SAFETY_RESOURCE_TYPES` root, plus `resourceType` on **any** root. The type scoping is not
 *    timidity: R4 defines repeating elements under these names elsewhere (`Questionnaire.code`,
 *    `ElementDefinition.code`, both `0..*`), so a name-only rule would emit a false error on a
 *    conformant document.
 * 2. **One level down from those of them that are `CodeableConcept`-valued**
 *    (`SAFETY_CODEABLE_ELEMENTS`), at `Coding.system` / `Coding.code`.
 * 3. **One level down from every element the negation read resolves through a `Coding`**
 *    ({@link ../safety/codes.js} `NEGATION_CODE_READS`, the rows marked `codings`), at **every**
 *    resource root of **any** type, because those reads are not type-scoped either, and a read
 *    whose report is narrower than itself resolves a clinical code out of an encoding FHIR JSON does
 *    not define with no diagnostic anywhere, or declines one in silence.
 *
 * The `Coding` level needs no cardinality care in either of its two windows, because `Coding` is a
 * datatype whose `system` and `code` are `0..1` wherever it appears: which is exactly why the
 * un-gated window can exist and the element-level one cannot. Deciding cardinality anywhere else
 * needs a per-resource model, which this library does not have and this layer must not grow.
 *
 * **Why the `Coding` level is reported even though it is now read:** {@link ../safety/codes.js}
 * `codingsOf` reads through such a wrapper only where it holds a *single array position*, since
 * `system` and `code` feed its `system` x `code` cross-product and a rule yielding more than one value
 * on either side would pair values from different positions and **assert a coding the sender never
 * wrote**, one of which is a recorded "no known allergy", a *positive* clinical assertion. So a
 * multi-position wrapper is deliberately unread, and its location is the only thing standing between
 * that and a `safeToSummarize: true` over a value the library declined to read. The single-position
 * case is reported for the same reason the element-level wrapper is when its value *is* read: FHIR
 * JSON does not define the shape, so an affirmative verdict over it is not this library's to give.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of the array-wrapped scalar elements, in **walk order**: each resource root
 *   as the walk reaches it, and within one root the cardinality table's surviving properties, then
 *   the members a repeated property name shadowed, then the negation read's `Coding` locations.
 *   **Walk order is not document order**, and no claim is made that it is: do not sort or diff a
 *   caller's expectations against the order the document wrote.
 * @example
 * ```ts
 * import { arrayWrappedScalars, parseResource } from "@cosyte/fhir";
 * const resource = parseResource('{"resourceType":"Observation","status":["entered-in-error"]}');
 * arrayWrappedScalars(resource, "Observation"); // ["Observation.status"]
 * ```
 */
export function arrayWrappedScalars(resource: FhirComplex, path: string): string[] {
  return [...sharedWalk(resource, path).arrayWrapped];
}

/**
 * The subset of {@link arrayWrappedScalars} whose wrapper FHIR XML has no repetition to spell back,
 * so writing the model to XML would emit a document the wrapper cannot be read out of again.
 *
 * **Same walk, same window, one call.** This is deliberately not a second traversal with its own
 * element table: a copy would be free to drift from the window this layer reports, and the read
 * window and the report window must be the same window. It narrows that window (`unspellableInXml`)
 * and never widens it, so it can never name a location `arrayWrappedScalars` does not.
 *
 * The XML write path is its only consumer; it is not part of the public surface.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns Those locations, each once, in the same **walk order** {@link arrayWrappedScalars} uses
 *   (which is not document order; see its `@returns`).
 * @internal
 */
export function unspellableXmlWrappers(resource: FhirComplex, path: string): string[] {
  return [...sharedWalk(resource, path).unspellableInXml];
}

/**
 * Collect the FHIRPath locations where the document wrote an **array inside an array**, a deep walk
 * of the whole resource.
 *
 * FHIR JSON uses an array for one thing, a repeating element (json.html §2.6.2.2), so no element is
 * ever a list of lists and this shape has no meaning at any position. That is what makes this rule
 * different from the two above it and simpler than either: it needs **no cardinality table and no
 * element list**, because there is no position in a conformant document where it can fire.
 *
 * **Scope: every node the model has.** Every element at every depth, a primitive's `extension`
 * metadata, a resource nested in `contained` or a Bundle entry, and a member a repeated property
 * name shadowed. It is bounded by what the reader modeled rather than by an element list, which is
 * the one qualification worth stating plainly: a `_`-sibling the reader discards *whole* as
 * misplaced or unrecognised (one sitting on an object or on a non-primitive array, or a member of a
 * `_`-sibling object that is neither an `id` **string** nor an `extension` array) leaves no node
 * behind, so an
 * array inside one is reported by the reader against the discarded sibling and is **not** refused
 * here. **Which warning the reader draws is per member, not one code for all three:** an
 * unrecognised member of a `_`-sibling object draws `FHIR_UNKNOWN_PROPERTY`
 * (`{"birthDate":"1980-01-01","_birthDate":{"foo":[["x"]]}}`, at `Patient.birthDate.foo`), while a
 * `_`-sibling on an object or on a non-primitive array draws `FHIR_MISPLACED_PRIMITIVE_EXTENSION` for the
 * misplaced sibling and nothing besides. Reaching it would mean reading raw JSON the codec does not
 * model.
 *
 * **This layer reports these; it does not read them.** The codec does not model an inner array, so
 * whatever the sender wrote inside one is not recoverable here, and this location is the only thing
 * that distinguishes such a position from an element that really was empty on the wire. Without it a
 * refuted allergy, a resolved condition, or a whole retracted resource inside a Bundle entry reads
 * back as an ordinary absent element and the readout affirms `safeToSummarize` over content it never
 * saw. Reporting is deliberately the entire remedy: making the inner array readable would change
 * what a repeating element *contains* for every consumer that walks one, which is a much larger and
 * riskier change than declining to affirm.
 *
 * Empty for every conformant document, and for every document read from XML, which has no way to
 * write the shape.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of the nested arrays, in walk order (an element's own properties before any
 *   member a repeated name shadowed, which is not the document order that member had), each location
 *   once however many marked nodes sit at it. Two elements whose names are both withheld
 *   ({@link ../model/path.js}) share a location and therefore collapse into one entry, on the same
 *   reasoning as a repeated name: a location nobody can address twice says nothing twice. The
 *   verdict does not move, `safeToSummarize` is `false` either way.
 * @example
 * ```ts
 * import { nestedArrays, parseResource } from "@cosyte/fhir";
 * const resource = parseResource('{"resourceType":"Patient","name":[[{"family":"Roe"}]]}');
 * nestedArrays(resource, "Patient"); // ["Patient.name[0]"]
 * ```
 */
export function nestedArrays(resource: FhirComplex, path: string): string[] {
  return collectMarked(resource, path, isNestedArray);
}

/**
 * The locations where an XML document wrote **character data directly on a FHIR element**, which the
 * reader drops: a primitive's value travels in the `value` attribute (xml.html §2.6.1), so text
 * written as element content has no slot on the model. A deep walk of the whole resource, so text on
 * an element inside a backbone element or a contained resource is caught too.
 *
 * **This layer reports these; it does not read them.** The dropped text is not kept anywhere, and
 * this location is the only thing that distinguishes such a position from an element the sender
 * genuinely wrote without a value. Without it `<status>entered-in-error</status>` reads back as an
 * ordinary absent `status` and the readout affirms over a retracted record. Reporting is deliberately
 * the entire remedy: reading the text as the element's value would be a **tolerance for a
 * non-conformant encoding**, a decision about what this reader accepts, which is a much larger change
 * than declining to affirm.
 *
 * Empty for every conformant document, and for every document read from JSON, which has no
 * character-data channel.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of the dropped text, in walk order, each location once however many marked
 *   nodes sit at it, on the same reasoning as {@link nestedArrays}.
 * @example
 * ```ts
 * import { droppedText, parseResourceXml } from "@cosyte/fhir";
 * const resource = parseResourceXml(
 *   '<Observation xmlns="http://hl7.org/fhir"><status>entered-in-error</status></Observation>',
 * );
 * droppedText(resource, "Observation"); // ["Observation.status"]
 * ```
 */
export function droppedText(resource: FhirComplex, path: string): string[] {
  return collectMarked(resource, path, isDroppedText);
}

/**
 * The locations where a `boolean`-valued safety element carries a **written value this layer could
 * not read as a boolean**, so the element is present, the sender filled it in, and the read returned
 * `undefined` all the same.
 *
 * R4 spells a `boolean` as `true` or `false` and nothing else (datatypes.html), so
 * `<doNotPerform value="1"/>` and `<doNotPerform value="Y"/>` (ordinary output from a v2 or C-CDA
 * converter, which is how a great deal of data reaches a FHIR surface) carry no boolean this library
 * may read. Coercing them would author a value the sender did not spell, and `"1"` and `"Y"` also
 * appear on the wire meaning the opposite of what a naive reading gives them. So the value stays
 * unread, and **this is the record that it was there**: without it, `value="1"` and `value="0"` read
 * identically, and a prescriber's "yes, do not administer" is indistinguishable from "no" with
 * nothing anywhere to say a choice was made.
 *
 * **Value-free, like every location on this readout**: the text that failed to read is not carried
 * here or anywhere else, only the FHIRPath of the element that held it.
 *
 * **The element is `doNotPerform`**, the only `boolean` {@link readSafety} takes off a document, and
 * there is no resource-type gate on it. **The window is every resource root** (so a `contained` or
 * Bundle-`entry` resource is covered), which is **the negation read's own window**: the value that is
 * read and the value that cannot be read are decided together, in one pass, so neither can cover a
 * document the other does not. It is **not** `arrayWrappedScalars`' whole window, and the difference
 * is a live residual rather than a nicety: that report's *element-level* half is scoped to the
 * resource types the cardinality table knows, so `{"resourceType":"ServiceRequest",
 * "doNotPerform":[true]}` is read here and at {@link SafetyReadout.negations}, while the wrapper it
 * arrived in draws no `FHIR_ARRAY_WRAPPED_SCALAR`. Closing that needs a cardinality for the element name
 * on the types outside the table, which is a per-resource question this layer does not answer.
 * It is **not** a report of every unreadable value in a document: the profile booleans, an
 * `ElementDefinition.min` whose text falls outside the lexical space the profile loader reads, and a
 * `Quantity` magnitude's lexical forms are read elsewhere and are still lost silently.
 *
 * **Empty whenever each `doNotPerform` is written as exactly `true` or `false`, which is not every
 * schema-valid document.** R4's XML schema derives `boolean` from `xs:boolean`, whose
 * `whiteSpace=collapse` facet strips surrounding whitespace before the value is checked, so
 * `<doNotPerform value=" true"/>` is schema-valid, and R4 says an XML reader SHOULD trim that
 * whitespace (xml.html, datatypes.html). This reader does not trim, so the value is reported here
 * rather than read: over-disclosure, never a guessed boolean. XML attribute-value normalization does
 * not change the answer, since it turns a literal tab or line break into a space and keeps a space.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of the unreadable boolean values, in walk order.
 * @example
 * ```ts
 * import { parseResourceXml, unreadableBooleans } from "@cosyte/fhir";
 * const resource = parseResourceXml(
 *   '<MedicationRequest xmlns="http://hl7.org/fhir"><doNotPerform value="1"/></MedicationRequest>',
 * );
 * unreadableBooleans(resource, "MedicationRequest"); // ["MedicationRequest.doNotPerform"]
 * ```
 */
export function unreadableBooleans(resource: FhirComplex, path: string): string[] {
  return [...sharedWalk(resource, path).unreadableBoolean];
}

/**
 * The locations where a `code`-valued negation element carries a value that differs from a code this
 * layer classifies **only by letter case or by surrounding whitespace**, so the exact-string match
 * declined it and that negation was not classified.
 *
 * `{"resourceType":"Procedure","status":"NOT-DONE"}` and `{"…","status":" not-done"}` are ordinary
 * output from a system whose codes are upper-cased, or from a fixed-width or CSV feed that padded a
 * field, and both are how a v2 or C-CDA extract reaches a FHIR surface. FHIR `code` is
 * case-sensitive and its lexical space has no room for surrounding whitespace
 * (`[^\s]+(\s[^\s]+)*`, datatypes.html), so neither value **is** the code, and this library does
 * not read either as one. **Nothing here coerces, trims or case-folds a value into a negation**:
 * that would accept a non-conformant document as though it were conformant and hand a caller an
 * assertion its sender never spelled. This is **the record that the value was there**, which is what
 * the read was missing: without it a procedure recorded as `"NOT-DONE"` returns `negations: []`
 * under `safeToSummarize: true`, indistinguishable from one that was carried out.
 *
 * **A near miss is suppressed where the same element also spells that code exactly**, since the
 * negation is then classified and the caller has it. R4 permits translation codings beside the one
 * from a required binding's value set (terminologies.html), so a `verificationStatus` carrying
 * `refuted` from the standard system and `REFUTED` from a local one is **conformant** and draws
 * nothing. Suppressed per code, so a near miss of a *different* code there still reports.
 *
 * **Value-free**: neither the text nor the code it resembles is carried, only the FHIRPath of the
 * element that held it.
 *
 * **The elements are `status` and `verificationStatus`, at every resource root**, which is the
 * negation read's own window and the same window `unreadableBooleans` uses; the pairs come from the
 * table those matches are made from, so this cannot cover a pair the read does not.
 * `arrayWrappedScalars` reaches every root too, but only for the `Coding` members that same table
 * marks: its element-level half stays on the cardinality table, so the two are **not** one window.
 * `AllergyIntolerance.code` is deliberately outside it (see
 * {@link SafetyReadout.nearMissNegationCodes}).
 *
 * **Empty for every conformant document read from JSON, bar one admitted shape**: a translation
 * coding beside a required binding's own may differ from a negation code **only by case**, which R4
 * permits under the reading that only *one* coding SHALL come from the value set
 * (terminologies.html). Only the case half can be conformant, a surrounding-whitespace value being
 * outside `code`'s lexical space whatever coding carries it. Over-disclosure is the fail-safe
 * direction. In XML the whitespace half is a
 * further declared limit: R4 derives `code` from `xs:token` (fhir-base.xsd), whose
 * `whiteSpace=collapse` facet strips surrounding whitespace before validation, and this reader is
 * schema-free and does not collapse. See {@link SafetyReadout.nearMissNegationCodes}.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of the near-miss negation codes, in walk order.
 * @example
 * ```ts
 * import { nearMissNegationCodes, parseResource } from "@cosyte/fhir";
 * const resource = parseResource('{"resourceType":"Procedure","status":"NOT-DONE"}');
 * nearMissNegationCodes(resource, "Procedure"); // ["Procedure.status"]
 * ```
 */
export function nearMissNegationCodes(resource: FhirComplex, path: string): string[] {
  return [...sharedWalk(resource, path).nearMissCode];
}

/**
 * The locations where a `code`-valued negation element holds **content at a position no datatype
 * FHIR spells there can hold**, so the negation read stepped over it and returned nothing.
 *
 * `{"resourceType":"Procedure","status":{"value":"not-done"}}` is ordinary output from a converter
 * that carried FHIR XML's `value` attribute across as a JSON member, and
 * `{"…","status":3}` from a feed whose codes are enumerated numerically. Neither is a `code` (FHIR
 * JSON spells one as a JSON string, json.html §2.6.0) and neither is a `CodeableConcept`, the other
 * datatype a root `status` carries. **Nothing here descends into the object or
 * coerces the number**, which would resolve a negation out of an encoding no version of FHIR defines
 * for JSON. This is **the record that content was there**, which is what the read was missing:
 * without it a procedure recorded as not done returns `negations: []` under `safeToSummarize: true`,
 * indistinguishable from one that was carried out.
 *
 * **The shape complement of {@link nearMissNegationCodes}**, which covers a *value* the exact match
 * declined. A position holding no value at all is invisible to every value-shaped question here,
 * {@link unreadableBooleans} included, and that is the gap this closes.
 *
 * **The element is `status`, at every resource root**, the negation read's own window. A complex
 * with at least one member, all of them ones FHIR spells there, is left alone, because R4 and R5
 * both spell some root `status` elements as `CodeableConcept`; one member outside that set is enough
 * to report, and so is carrying no member at all. `verificationStatus` is deliberately outside it, and `AllergyIntolerance.code` is outside it for
 * the reason that keeps `no-known-allergy` root-scoped (see
 * {@link SafetyReadout.unreadableNegationCodes} for both).
 *
 * **Value-free**: only the FHIRPath of the element is carried.
 *
 * Empty for every conformant document this library has been measured against, in either wire
 * format. See {@link SafetyReadout.unreadableNegationCodes} for the two declared limits.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations of the unreadable negation-code positions, in walk order.
 * @example
 * ```ts
 * import { parseResource, unreadableNegationCodes } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Procedure","status":{"value":"not-done"}}',
 * );
 * unreadableNegationCodes(resource, "Procedure"); // ["Procedure.status"]
 * ```
 */
export function unreadableNegationCodes(resource: FhirComplex, path: string): string[] {
  return [...sharedWalk(resource, path).unreadableCode];
}

/**
 * Every element the document declares an absence for, with the reason the sender spelled: the
 * standalone form of {@link SafetyReadout.absenceMarkers}, returning exactly what that channel
 * carries.
 *
 * A source system with no data for a mandatory element cannot omit it, so it writes the element
 * present and value-absent, carrying the R4 DataAbsentReason extension. Without this read that
 * element is indistinguishable from one the sender never wrote: both are present-and-empty to every
 * value reader in the package. This is the read that tells them apart, and it carries the reason, so
 * `unknown` is distinguishable from `masked` and from `not-performed` too.
 *
 * A deep walk of the whole document, so a marker inside `contained` or a Bundle entry is caught with
 * a location that names where it sits, and both wire formats are read by one predicate.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The readable markers, in walk order, one entry per distinct reason at a location.
 * @example
 * ```ts
 * import { absenceMarkers, parseResource } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Observation","_status":{"extension":[{"url":' +
 *     '"http://hl7.org/fhir/StructureDefinition/data-absent-reason","valueCode":"unknown"}]}}',
 * );
 * absenceMarkers(resource, "Observation"); // [{ code: "unknown", location: "Observation.status" }]
 * ```
 */
export function absenceMarkers(resource: FhirComplex, path: string): AbsenceMarker[] {
  return [...sharedAbsence(resource, path).markers];
}

/**
 * The locations where an absence marker is present and its reason is not readable: the standalone
 * form of {@link SafetyReadout.unreadableAbsenceMarkers}.
 *
 * Neither `unknown` nor "populated" is inferred at such an element. The extension's `value[x]` binds
 * to a closed fifteen-concept value set at required strength, so a code outside it is a code this
 * library will not read and will not author, and an element with no readable reason is still an
 * element the sender declared absent. Disclosing the refusal is the whole remedy.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations, in walk order, each once however many unreadable markers sit there.
 * @example
 * ```ts
 * import { parseResource, unreadableAbsenceMarkers } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Observation","_status":{"extension":[{"url":' +
 *     '"http://hl7.org/fhir/StructureDefinition/data-absent-reason","valueCode":"UNKNOWN"}]}}',
 * );
 * unreadableAbsenceMarkers(resource, "Observation"); // ["Observation.status"]
 * ```
 */
export function unreadableAbsenceMarkers(resource: FhirComplex, path: string): string[] {
  return [...sharedAbsence(resource, path).unreadable];
}

/**
 * The locations where an element carries an absence marker and a value of its own: the standalone
 * form of {@link SafetyReadout.conflictingAbsenceMarkers}.
 *
 * The document says two contradictory things about one element and this library ranks neither. Both
 * survive on the readout, and this location is what stops a caller preferring whichever its own read
 * reached first.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root (usually its `resourceType`).
 * @returns The locations, in walk order, each once however many markers sit there.
 * @example
 * ```ts
 * import { conflictingAbsenceMarkers, parseResource } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Observation","status":"final","_status":{"extension":[{"url":' +
 *     '"http://hl7.org/fhir/StructureDefinition/data-absent-reason","valueCode":"unknown"}]}}',
 * );
 * conflictingAbsenceMarkers(resource, "Observation"); // ["Observation.status"]
 * ```
 */
export function conflictingAbsenceMarkers(resource: FhirComplex, path: string): string[] {
  return [...sharedAbsence(resource, path).conflicting];
}

/**
 * The locations of every node the reader marked with `marked`, de-duplicated.
 *
 * A repeated property name can put two marked nodes at the same FHIRPath location, and FHIRPath
 * cannot address the individual members, so a second identical location would say nothing new. The
 * shadowed-name and array-wrapper reports already collapse theirs for the same reason.
 *
 * Shared with the write-path guard rather than copied, so a refusal cannot come to visit a different
 * part of a document than a report of the same kind does.
 *
 * @internal
 */
export function collectMarked(
  resource: FhirComplex,
  path: string,
  marked: (node: FhirNode) => boolean,
): string[] {
  // Almost every document carries no marked node at all. Asking that first, without building a
  // location at every node, answers those with the same empty list the walk below would.
  if (!anyMarked(resource, marked)) return [];
  const out: string[] = [];
  collectNested(resource, path, out, marked);
  return [...new Set(out)];
}

/** Whether {@link collectNested} would record anything: the same traversal, building no location. */
function anyMarked(node: FhirNode, marked: (node: FhirNode) => boolean): boolean {
  if (marked(node)) return true;
  if (isList(node)) return anyItemMarked(node.items, marked);
  if (isPrimitive(node)) return anyItemMarked(node.extension ?? NO_NODES, marked);
  return (
    anyMemberMarked(node.properties, marked) ||
    anyMemberMarked(node.duplicates ?? NO_PROPERTIES, marked)
  );
}

/** {@link anyMarked} over each of `items`, by index, so no iterator is made per node. */
function anyItemMarked(items: readonly FhirNode[], marked: (node: FhirNode) => boolean): boolean {
  for (let i = 0; i < items.length; i++) if (anyMarked(items[i] as FhirNode, marked)) return true;
  return false;
}

/** {@link anyMarked} over the value of each of `properties`, as {@link anyItemMarked} is. */
function anyMemberMarked(
  properties: readonly FhirProperty[],
  marked: (node: FhirNode) => boolean,
): boolean {
  for (let i = 0; i < properties.length; i++) {
    if (anyMarked((properties[i] as FhirProperty).value, marked)) return true;
  }
  return false;
}

/** An empty list of nodes, shared, for a walk to loop over when a node has none. */
const NO_NODES: readonly FhirNode[] = Object.freeze([]);
/** An empty list of properties, shared, as {@link NO_NODES} is. */
const NO_PROPERTIES: readonly FhirProperty[] = Object.freeze([]);

/**
 * Walk every node in the tree, recording each one `marked` selects. Deliberately a **separate**
 * walk from {@link walkSafety} rather than another finding folded into it: this one visits strictly
 * more of the document (primitives and their `extension` metadata, which the other walk has a stated
 * reason to skip), and keeping them apart is what guarantees the new report cannot change, reorder,
 * or suppress any finding the existing walk already made.
 *
 * One walk serves both markers: the traversal is the same question ("where in this document is a
 * node the reader could not fill in"), and sharing it is what keeps the two location lists from
 * drifting apart over which parts of a document they visit.
 */
function collectNested(
  node: FhirNode,
  path: string,
  out: string[],
  marked: (node: FhirNode) => boolean,
): void {
  if (marked(node)) out.push(path);
  if (isList(node)) {
    node.items.forEach((item, index) =>
      collectNested(item, `${path}[${String(index)}]`, out, marked),
    );
    return;
  }
  if (isPrimitive(node)) {
    // A primitive's `id`/`extension` metadata is part of the document too, and an extension can
    // carry clinical content, so a loss in there is a loss like any other.
    (node.extension ?? []).forEach((ext, index) =>
      collectNested(ext, `${path}.extension[${String(index)}]`, out, marked),
    );
    return;
  }
  for (const property of node.properties)
    collectNested(property.value, childPath(path, property.name), out, marked);
  // Members a repeated property name shadowed are part of the document, so a loss cannot be made
  // invisible by hiding it behind a duplicate key.
  for (const property of node.duplicates ?? []) {
    collectNested(property.value, childPath(path, property.name), out, marked);
  }
}

/**
 * Every member a node wrote, in `properties` and then among the members a repeated name shadowed:
 * `[...node.properties, ...(node.duplicates ?? [])]`, without copying when nothing was shadowed.
 */
function membersOf(node: FhirComplex): readonly FhirProperty[] {
  const duplicates = node.duplicates;
  return duplicates === undefined || duplicates.length === 0
    ? node.properties
    : [...node.properties, ...duplicates];
}

/** The walks one {@link shareSafetyWalks} call has made, by resource and location prefix. */
interface SharedWalks {
  readonly safety: Map<FhirComplex, Map<string, SafetyWalk>>;
  readonly absence: Map<FhirComplex, Map<string, AbsenceReport>>;
}

/** The walks being shared, while a {@link shareSafetyWalks} call runs. */
let shared: SharedWalks | undefined;

/**
 * Run `run`, letting every safety accessor it calls share one walk of each resource and prefix
 * instead of walking again: the validator's safety layer asks the same walk for several of its
 * channels. A model is never changed once read, so a second walk of it would find exactly what the
 * first did. The walks are dropped when `run` returns, so nothing outlives the call, and each
 * accessor still hands its caller a list of its own.
 *
 * @internal
 */
export function shareSafetyWalks<T>(run: () => T): T {
  if (shared !== undefined) return run();
  shared = { safety: new Map(), absence: new Map() };
  try {
    return run();
  } finally {
    shared = undefined;
  }
}

/** The entry for `resource` at `path` in one of the shared maps, made by `make` the first time. */
function memo<T>(
  table: Map<FhirComplex, Map<string, T>>,
  resource: FhirComplex,
  path: string,
  make: () => T,
): T {
  let byPath = table.get(resource);
  if (byPath === undefined) {
    byPath = new Map();
    table.set(resource, byPath);
  }
  let value = byPath.get(path);
  if (value === undefined) {
    value = make();
    byPath.set(path, value);
  }
  return value;
}

/** {@link walkSafety}, shared while a {@link shareSafetyWalks} call runs. */
function sharedWalk(resource: FhirComplex, path: string): SafetyWalk {
  if (shared === undefined) return walkSafety(resource, path);
  return memo(shared.safety, resource, path, () => walkSafety(resource, path));
}

/** `collectAbsence`, shared while a {@link shareSafetyWalks} call runs. */
function sharedAbsence(resource: FhirComplex, path: string): AbsenceReport {
  if (shared === undefined) return collectAbsence(resource, path);
  return memo(shared.absence, resource, path, () => collectAbsence(resource, path));
}

/** The fail-closed findings a single walk of the resource collects. */
interface SafetyWalk {
  readonly modifiers: string[];
  /**
   * The modifier ELEMENTS the walk met, at the walk's own paths. Rooted at the walk's prefix here;
   * the tighter root this channel is allowed to publish is applied by the caller, so that no other
   * channel's locations pass through the rule.
   */
  readonly modifierElements: ModifierElementReport[];
  /** Surfaced `MedicationRequest.intent` codes, rooted like {@link SafetyWalk.modifierElements}. */
  readonly intents: IntentReport[];
  /** `MedicationRequest.intent` locations the read could not take one of the eight codes from. */
  readonly unreadableIntent: string[];
  /**
   * Every covered position's `use` reading, before readings sharing a location are resolved. The
   * two fields after it are that resolution, made once in {@link walkSafety}.
   */
  readonly useReadings: DatatypeUseReading[];
  /** Surfaced `use` codes on the four datatypes, rooted like {@link SafetyWalk.modifierElements}. */
  readonly datatypeUses: DatatypeUseReport[];
  /** Covered `use` locations the read could not take a code of the position's value set from. */
  readonly unreadableDatatypeUse: string[];
  readonly shadowed: string[];
  readonly arrayWrapped: string[];
  /** The subset of {@link SafetyWalk.arrayWrapped} FHIR XML has no repetition to spell back. */
  readonly unspellableInXml: string[];
  /**
   * Every negation kind read at **any** resource root the walk visited, the entry node included.
   * Internal: what reaches the readout is the classified list, which carries no location, so the set
   * is de-duplicated here rather than at the caller. It is built by the same pass, at the same
   * window, as the refusal below.
   */
  readonly negations: Set<NegationKind>;
  /** Boolean-valued safety elements whose written value the boolean read could not read. */
  readonly unreadableBoolean: string[];
  /**
   * `code`-valued negation elements holding a value that differs from a code the read matches only
   * by case or by surrounding whitespace. Built by the same pass, at the same window, as the reads
   * whose exact match declined it.
   */
  readonly nearMissCode: string[];
  /**
   * `code`-valued negation elements holding content at a position the read cannot take a string
   * from. Built by the same pass, at the same window, as the reads that stepped over it.
   */
  readonly unreadableCode: string[];
  /**
   * Resource roots whose type this layer does not model, so it cannot assess them, and elements the
   * definitions of an assessed root do not define.
   */
  readonly notAssessed: string[];
  /**
   * The elements of {@link SafetyWalk.notAssessed} the definitions do not define, on their own, for
   * the validator. `top` marks a member of the entry node itself, which the validator's schema layer
   * reports in its own turn.
   */
  readonly unknownElements: UnknownElement[];
}

/** An element the definitions of the resource holding it do not define. */
interface UnknownElement {
  readonly location: string;
  /** Whether it is a member of the entry node itself rather than of anything below it. */
  readonly top: boolean;
}

/**
 * Walk the whole resource once, collecting unhandled modifiers, shadowed property names, and
 * array-wrapped `0..1` safety elements. The entry node is a resource root by construction, whether or
 * not it carries a readable `resourceType`.
 */
function walkSafety(resource: FhirComplex, path: string): SafetyWalk {
  const out: SafetyWalk = {
    modifiers: [],
    modifierElements: [],
    intents: [],
    unreadableIntent: [],
    useReadings: [],
    datatypeUses: [],
    unreadableDatatypeUse: [],
    shadowed: [],
    arrayWrapped: [],
    unspellableInXml: [],
    negations: new Set<NegationKind>(),
    unreadableBoolean: [],
    nearMissCode: [],
    unreadableCode: [],
    notAssessed: [],
    unknownElements: [],
  };
  // An XML root that named a vocabulary other than FHIR's is no FHIR resource, whatever its local
  // name spells: the reader models it under that name and marks it, and it is not assessed.
  if (isForeignRoot(resource)) out.notAssessed.push(path);
  walkComplex(resource, new Trail(path), out, NO_SCOPE, true);
  // A location reached by more than one reading (a repeated property name, two withheld segments)
  // is resolved once, here, into exactly one of the two `use` channels.
  const uses = resolveDatatypeUses(out.useReadings);
  // One element at one location is one report, however many members a repeated property name or a
  // `_` sibling left there. Collapsed once, here, so every caller of the walk sees the same list.
  // The intent channels collapse by the same rule: a member a repeated name shadowed is walked at
  // the same path, and saying the same thing twice at one location says nothing new.
  // A list of fewer than two entries holds no repeat, so it is kept as it is and no set is made for
  // it, which is every list of almost every walk.
  return {
    ...out,
    modifierElements:
      out.modifierElements.length < 2
        ? out.modifierElements
        : dedupeModifierElements(out.modifierElements),
    intents: out.intents.length < 2 ? out.intents : dedupeIntents(out.intents),
    unreadableIntent:
      out.unreadableIntent.length < 2 ? out.unreadableIntent : [...new Set(out.unreadableIntent)],
    // A resource a repeated property name shadowed is walked at the same path as the one it
    // shadowed: one root, one location.
    notAssessed: out.notAssessed.length < 2 ? out.notAssessed : [...new Set(out.notAssessed)],
    unknownElements:
      out.unknownElements.length < 2 ? out.unknownElements : dedupeUnknown(out.unknownElements),
    datatypeUses: uses.uses,
    unreadableDatatypeUse: uses.unreadable,
  };
}

/** One intent read per code and location, the first kept. */
function dedupeIntents(found: readonly IntentReport[]): IntentReport[] {
  const keys = new Set<string>();
  return found.filter((read) => {
    const key = `${read.code} ${read.location}`;
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
}

/** One report per location, the first kept, as {@link SafetyWalk.notAssessed} is collapsed. */
function dedupeUnknown(found: readonly UnknownElement[]): UnknownElement[] {
  const seen = new Set<string>();
  return found.filter(({ location }) => {
    if (seen.has(location)) return false;
    seen.add(location);
    return true;
  });
}

/**
 * The elements in a resource that the R4 and R4B definitions of the resource holding them do not
 * define, at every depth: the part of {@link SafetyReadout.notAssessed} the validator reports as
 * `FHIR_UNKNOWN_ELEMENT`. Read off the same walk, so the two cannot disagree. `top` marks a member of
 * the resource handed in itself.
 *
 * @param resource - The resource model.
 * @param path - The FHIRPath prefix for the resource root.
 * @returns Each such element's location, in document order, once.
 * @internal
 */
export function undefinedElements(
  resource: FhirComplex,
  path: string,
): readonly { readonly location: string; readonly top: boolean }[] {
  return [...sharedWalk(resource, path).unknownElements];
}

/**
 * Whether a wrapper the safety layer reports is one FHIR XML has no way to write back as a wrapper.
 *
 * FHIR XML spells a repeat by **repeating the element** (xml.html) and has no other mark for one, so
 * what survives a trip through XML is a wrapper that emits two or more elements: the re-read groups
 * them into a list and this layer reports the location again. A wrapper holding fewer than two items
 * emits at most one element, which re-reads as an ordinary single-valued element, and the report is
 * gone.
 *
 * **`resourceType` is the exception at every arity, and it is a fact about XML rather than about
 * this library's writer**: FHIR XML has no `resourceType` element at all, the type IS the tag, and a
 * tag cannot be repeated. So no wrapper there has a spelling, however many entries it holds.
 *
 * This is a predicate about which wrappers a format can carry. It is deliberately **not** a claim
 * that every wrapper it lets through survives; see the write-path refusal that consumes it.
 */
function unspellableInXml(name: string, value: FhirNode): boolean {
  if (!isList(value)) return false;
  return name === "resourceType" || value.items.length < 2;
}

/**
 * Report one array-wrapped location, `unwritable` saying whether FHIR XML has no repetition to spell
 * the wrapper back. Built once per resource root ({@link checkResourceRoot}) and handed to both
 * halves that decide a wrapper there, so the two can never emit a location twice between them.
 */
type WrapperReport = (location: string, unwritable: boolean) => void;

/**
 * Record every `0..1` safety element this node wrote as an array. Runs only on a resource root: a
 * nested backbone element or datatype has its own cardinalities, which this library does not model.
 */
function checkArrayWrapping(node: FhirComplex, path: string, report: WrapperReport): void {
  const types = typesOf(node);
  const isSafetyType = types.some((type) => SAFETY_RESOURCE_TYPES.has(type));
  for (const property of membersOf(node)) {
    const clinical = SAFETY_SCALAR_ELEMENTS.has(property.name);
    // `resourceType` is a JSON string on every resource, not an element with a cardinality, so it is
    // checked whatever the type says, and it is checked first: an array-wrapped type gate is what
    // makes the clinical scoping below unreachable in the first place.
    if (property.name !== "resourceType" && !(clinical && isSafetyType)) continue;
    const at = childPath(path, property.name);
    if (isList(property.value)) report(at, unspellableInXml(property.name, property.value));
    // The same converter shape one level down, on a `Coding` inside a CodeableConcept-valued element.
    if (clinical && isSafetyType && SAFETY_CODEABLE_ELEMENTS.has(property.name)) {
      checkCodingWrapping(property.value, at, report);
    }
  }
}

/**
 * Record every array wrapper around a `Coding.system` / `Coding.code` inside a CodeableConcept-valued
 * safety element. `Coding` is a datatype and both are `0..1` on it (datatypes.html), so unlike the
 * element names one level up this needs no per-resource cardinality and cannot false-positive.
 *
 * Reporting these is what keeps the read of them honest. {@link ../safety/codes.js} `codingsOf` reads
 * through a **single-position** wrapper, because that is the only shape whose value is recoverable
 * without pairing a `system` from one array position with a `code` from another and inventing a
 * `(system, code)` pair the sender never wrote. A **multi-position** wrapper is therefore left unread,
 * and a negation inside one is not surfaced: without this location the library would affirm
 * `safeToSummarize` over a value it knowingly declined to read, which is the exact defect the
 * element-level half of this rule exists to prevent. A single-position wrapper is reported too, for
 * the same reason the element-level one is even when its value is read: the encoding is a shape FHIR
 * JSON does not define, and a positive verdict over it is not this library's to give.
 *
 * The location names the `Coding`, not the individual member, exactly as the element-level rule names
 * the element: FHIRPath cannot address "the second `code` member", so a `Coding` that repeated the
 * name reports once. An element that is **itself** array-wrapped *is* indexed, though
 * (`<element>[i].coding[j].code`), because it then holds several `CodeableConcept`s and without the
 * index the second one's wrapper would have no address at all, the element-level location having
 * already been emitted unindexed.
 */
function checkCodingWrapping(
  value: FhirNode,
  path: string,
  report: (location: string, unspellable: boolean) => void,
): void {
  const wrapped = isList(value);
  const concepts = wrapped ? value.items : [value];
  for (let conceptIndex = 0; conceptIndex < concepts.length; conceptIndex++) {
    const concept = concepts[conceptIndex] as FhirNode;
    if (!isComplex(concept)) continue;
    const written = membersNamed(concept, "coding");
    for (let m = 0; m < written.length; m++) {
      const member = written[m] as FhirNode;
      const codings = isList(member) ? member.items : [member];
      for (let index = 0; index < codings.length; index++) {
        const coding = codings[index] as FhirNode;
        if (!isComplex(coding)) continue;
        for (const name of CODING_SCALAR_ELEMENTS) {
          // Asked of every `Coding` and almost never true, so it is asked without building a list.
          if (!writesListNamed(coding, name)) continue;
          // An element that is itself array-wrapped holds several CodeableConcepts, and each needs
          // its own address or the second one's wrapper has no location at all. A bare element is
          // not indexed, since there is no array there to index into. Built only for a report.
          const base = wrapped ? `${path}[${String(conceptIndex)}]` : path;
          const at = isList(member) ? `${base}.coding[${String(index)}]` : `${base}.coding`;
          // Per WRITTEN MEMBER, not per location: a `Coding` whose `system` is a singleton and
          // whose `code` holds two entries loses the `system` wrapper on the way through XML even
          // though the `code` wrapper keeps the location reported. The member that vanishes is
          // what this answers, so `some` is the right quantifier.
          report(
            `${at}.${name}`,
            membersNamed(coding, name).some((scalar) => unspellableInXml(name, scalar)),
          );
        }
      }
    }
  }
}

/** The `0..1` scalars on a `Coding` this layer reads a safety verdict out of (datatypes.html). */
const CODING_SCALAR_ELEMENTS = ["system", "code"] as const;

/**
 * Read every negation this resource root asserts, record the `doNotPerform` value the boolean read
 * could not read, and record the `code` value a negation match declined over case or surrounding
 * whitespace alone, and record the position at which content was written where a `code` belongs.
 * **One pass decides the reads and the refusals**, and that is the point of the
 * function: whatever a document has to be for this to look at it, it is the same for the values that
 * are read and for the values that are refused, so they can never drift into a window where a
 * sender's instruction is neither surfaced nor reported. Widening a read without moving its refusal
 * alongside it is how a value goes from *not looked for* to *looked for and silently dropped*, which
 * is the same defect wearing the fix's clothes.
 *
 * **The refusals are not all the same shape, and the difference is worth stating rather than
 * blurring.** The boolean one is about a value that could not be read *at all*: `doNotPerform`
 * reads `undefined`, which is what an absent element reads too, so without the location the two are
 * indistinguishable. The `code` one is about a value the codec **kept**, at the element the location
 * names; what fails is the *classification*, not the read. (It is **not** a promise that the value
 * reaches a convenience field: `status` / `verificationStatus` are root-scoped and
 * preferred-system-first, so a nested or second-coding near miss is not what they show.) The match
 * is exact because FHIR `code` is case-sensitive (datatypes.html) and `"NOT-DONE"` is simply not the
 * code `not-done`. The third is about neither: no value was written at the position at all, so the
 * other two answer "no" about it truthfully and the element reads as one the sender left out.
 * A caller doing what this readout tells it to do, branching on {@link SafetyReadout.negations}
 * rather than on the raw status string, therefore saw an empty list with nothing anywhere to say a
 * negation had been spelled at all. **That silence is the defect; the strictness is not.** The value
 * is still not coerced, trimmed or case-folded into the negation: doing so would accept a
 * non-conformant document as though it were conformant and author a negation the sender did not
 * spell. It is disclosed at {@link SafetyReadout.nearMissNegationCodes}, and the resource stops
 * being `safeToSummarize`, which is the remedy every unreadable-content channel here takes.
 *
 * The pairs it covers are {@link ../safety/codes.js} `NEGATION_CODE_READS`, **the table the matches
 * above are made from**, read through the same readers, so the disclosure sees exactly the values
 * the classification saw. `no-known-allergy` is not among them for the reason given below.
 *
 * **The window is every resource root**, which is {@link checkArrayWrapping}'s window: the entry node
 * plus every node carrying its own `resourceType`, so a `MedicationRequest` inside `contained` or a
 * Bundle `entry` is read here and reported here. The two are called from one place
 * ({@link checkResourceRoot}) so that "which nodes are resource roots" is decided once.
 *
 * **What licenses reading these at a nested root is FHIR's modifier rule, not the depth.** The three
 * element names read here are ones R4 flags `?!` on the types that define them: `status` (the
 * `entered-in-error` retraction and the `not-done` / `not-taken` negations; observation.html,
 * procedure.html, immunization.html, medicationstatement.html, medicationadministration.html),
 * `verificationStatus` (the retraction and `refuted`; allergyintolerance.html, condition.html), and
 * `doNotPerform` (medicationrequest.html, servicerequest.html, communicationrequest.html). A consumer
 * may never process a modifier element as if it were absent, and that obligation attaches to the
 * resource that carries it, not to the position the resource happens to occupy in a document: a
 * `contained` order and a `Bundle.entry` order are resources. A readout that
 * affirms over a nested resource's "do not give" costs a patient a medication, and one that affirms
 * over a nested `entered-in-error` reports a retracted record as data.
 *
 * **That is a statement about the three NAMES, not about every node this runs on.** The window below
 * is a property-name test (`resourceType` is written here), which is not a proof that the node is a
 * resource: R4 gives `ExampleScenario.instance` a `resourceType` element of its own, so a backbone
 * element can land in it. The window is inherited from {@link checkArrayWrapping} rather than derived
 * here, and it is a declared limit in both directions: it reads no deeper than a resource root, and
 * on a non-conformant document it can reach one node too many. Both are additive - a node that
 * defines none of the three names contributes nothing, and a node that spells one gets a negation
 * surfaced rather than a finding retired.
 *
 * The direction argument holds for all of them exactly as it does at the entry root: each read can
 * only **add** a negation, never retire a finding, never flip `valid` (no validator reads
 * `negations`), and never turn a refusal into an affirmation.
 *
 * **`no-known-allergy` is deliberately not here, and it is the one negation whose absence is the
 * cautious answer.** It is read off `AllergyIntolerance.code`, which R4 does **not** flag `?!`.
 * It is not a modifier element at all, but this library's own first-class concept, so the rule above
 * does not reach it. It also runs the other way from every negation here: surfacing a recorded "no
 * known allergy" from somewhere inside a document can make a caller *less* careful about a patient,
 * where an unsurfaced one reads as *unknown*, which is the fail-safe answer. It stays the root,
 * type-scoped read in {@link readSafety}, declared and pinned rather than claimed.
 *
 * **Its near-miss spellings are outside the disclosure for the same reason, not a second one.** A
 * value differing from SNOMED `716186003` only by surrounding whitespace draws no location here
 * (case cannot differ: the code is digits). Covering it would put a disclosure at every resource
 * root while an *exact* `716186003` at a nested root is read by nothing at all, so the library would
 * report the miss more loudly than the hit. Both directions are pinned rather than described.
 *
 * **The reads are the very ones {@link readSafety} already performed at the entry root**
 * ({@link ../safety/codes.js} `isRetracted`, `statusSpells`, `safetyHasCodeAnySystem`), called on
 * more nodes rather than rewritten. So no document's *reading* changes here; only the set of nodes
 * the reading is applied to.
 *
 * **Not a backbone element or a datatype**, and that boundary is a limit rather than a rule these
 * reads derive. The direction argument above would license going deeper, since reading more can only
 * add a negation; what stops it is that {@link checkArrayWrapping}'s walk delivers resource roots and
 * this rides it. So `MedicationRequest.dosageInstruction[0].doNotPerform` and a `status` inside
 * `Procedure.performer` are read by nothing. R4 defines neither element there, so no conformant
 * document sits at either, but that is a declared gap and not a claim that none can: both are pinned
 * in `test/negation-read-scope.test.ts` and `test/negation-status-codes.test.ts`.
 *
 * **Why the refusal is decided here and not in the reader.** FHIR XML carries every primitive as the
 * text of its `value` attribute (xml.html §2.6.1) and this reader is schema-free, so nothing at parse
 * time knows the text spells a `boolean` rather than a `code`: `<doNotPerform value="1"/>` and
 * `<status value="1"/>` are the same node to the codec. This layer is the first one that knows the
 * datatype **unconditionally**, and that is the narrow, measured reason the finding raises no
 * `ValidationIssue` of its own: these types have **no built-in schema**, so the validator is silent
 * about this element's **datatype** unless a caller supplies one, and this readout has to hold either
 * way. (The shape channels above are not scoped that way: an array-wrapped or duplicated
 * `doNotPerform` still draws `FHIR_ARRAY_WRAPPED_SCALAR` / `FHIR_DUPLICATE_PROPERTY` with no schema at all.)
 * Both paths are pinned in `test/xml-unreadable-boolean.test.ts` and
 * `test/negation-read-scope.test.ts`.
 */
function checkNegations(
  node: FhirComplex,
  path: string,
  report: WrapperReport,
  out: SafetyWalk,
): void {
  // Across every member a repeated property name left, exactly as `readDoNotPerform` reads them: a
  // value must not become invisible, read or unread, by arriving second under a duplicate key. One
  // location however many members, because FHIRPath cannot address an individual member.
  const written = membersNamed(node, "doNotPerform");
  if (written.length > 0) {
    const at = childPath(path, "doNotPerform");
    if (written.some((value) => primitiveBooleans(value).includes(true))) {
      out.negations.add("do-not-perform");
    }
    if (written.some(hasUnreadableBoolean)) out.unreadableBoolean.push(at);
  }
  if (isRetracted(node)) out.negations.add(ENTERED_IN_ERROR);
  if (membersNamed(node, "verificationStatus").some((v) => safetyHasCodeAnySystem(v, REFUTED))) {
    out.negations.add(REFUTED);
  }
  if (statusSpells(node, NOT_TAKEN)) out.negations.add(NOT_TAKEN);
  if (statusSpells(node, NOT_DONE)) out.negations.add(NOT_DONE);
  // The complement of the matches just made, decided here so it shares their window by construction
  // rather than by a second copy of the condition. One location per element, however many members a
  // repeated name left and however many values a wrapper held, exactly as `doNotPerform` above is
  // reported: FHIRPath cannot address an individual member.
  for (const read of NEGATION_CODE_READS) {
    const written = membersNamed(node, read.element);
    if (written.length === 0) continue;
    // The wrapper complement of the read, in the same loop over the same table, so the shape that
    // decided what `values` returned is reported at exactly the window the read runs at. `Coding` is
    // a datatype and its `system` / `code` are `0..1` WHEREVER a `Coding` appears (datatypes.html),
    // so unlike the element names the cardinality table scopes by resource type, this one needs no
    // type scoping to stay false-positive-free and must not have one: the reads above are not
    // type-scoped, so a type-scoped report leaves a single-position wrapper read THROUGH with no
    // diagnostic anywhere and a multi-position one refused in silence.
    if (read.codings === true) {
      const at = childPath(path, read.element);
      for (const value of written) checkCodingWrapping(value, at, report);
    }
    const spelled: string[] = [];
    for (const value of written) for (const code of read.values(value)) spelled.push(code);
    // Per CODE, and the suppression is what keeps this channel off conformant documents. R4 lets a
    // `CodeableConcept` under a required binding carry translation codings beside the one from the
    // value set (terminologies.html), so a `verificationStatus` spelling `refuted` from the standard
    // system and `REFUTED` from a local one is CONFORMANT and its negation IS classified. Disclosing
    // there would refuse to summarize a document this library read correctly and completely.
    // Suppressed per code rather than per element, so a near miss of a DIFFERENT code at the same
    // element still reports: `refuted` exact beside `ENTERED-IN-ERROR` leaves the retraction
    // unclassified, which is exactly the case this channel exists for.
    const near = read.codes.some(
      (code) => !spelled.includes(code) && spelled.some((value) => isNearMissCode(value, code)),
    );
    if (near) out.nearMissCode.push(childPath(path, read.element));
    // The SHAPE complement of the same read, in the same loop over the same table, so it can never
    // come to cover a different set of elements than the classification does. `spelled` above is the
    // set of values the read got out; this asks whether it stepped over a POSITION it could get
    // nothing out of, which is the case no value-shaped question can see: an object at `status`
    // holds no value at all, so `hasUnreadableBoolean`'s "a written value the read declined" is
    // `false` there and the element reads exactly like one the sender left out.
    const unread = read.unread;
    if (unread !== undefined && written.some((value) => unread(value))) {
      out.unreadableCode.push(childPath(path, read.element));
    }
  }
}

/**
 * Everything this layer decides **at a resource root**, called from the one place that decides what a
 * resource root is. The cardinality report ({@link checkArrayWrapping}) and the negation reads with
 * their refusal ({@link checkNegations}) share that window by construction rather than by two copies
 * of the same condition, which is what stops a later change from widening one and leaving the other
 * behind.
 */
function checkResourceRoot(node: FhirComplex, path: string, out: SafetyWalk): void {
  // Made at the first wrapper reported here, since almost every root reports none.
  let reported: Set<string> | undefined;
  let unspellable: Set<string> | undefined;
  // The two sets are de-duplicated INDEPENDENTLY on purpose. A repeated property name puts two
  // wrappers at one location, and if only the first were considered, `{"status":["b","c"],
  // "status":["a"]}` would hide the unwritable one behind the writable one that arrived first.
  // Both are per resource root and shared by the two halves below: the cardinality table and the
  // negation read overlap on a safety type's `verificationStatus`, and a location a caller can act
  // on once must not arrive twice because two windows both cover it.
  const report: WrapperReport = (location, unwritable) => {
    reported ??= new Set<string>();
    if (!reported.has(location)) {
      reported.add(location);
      out.arrayWrapped.push(location);
    }
    if (!unwritable) return;
    unspellable ??= new Set<string>();
    if (!unspellable.has(location)) {
      unspellable.add(location);
      out.unspellableInXml.push(location);
    }
  };
  checkArrayWrapping(node, path, report);
  checkNegations(node, path, report, out);
  if (!isAssessedRoot(typesOf(node))) out.notAssessed.push(path);
}

/**
 * Where the walk is relative to the resource root it is inside: the types that root names, and the
 * element names from the root down to here, joined by `.` and without array indices. It is what
 * {@link isResourcePosition} reads to tell a position the definitions type as `Resource`. Below a
 * root whose type has no such position past its top level, the path is only ever asked whether it
 * is empty, so there it is not built in full (see {@link childElements}).
 */
interface RootScope {
  readonly types: readonly string[];
  readonly elements: string;
  /**
   * The contexts of `./element-definitions.js` the node here is read against: what the R4 and R4B
   * definitions say may be written on it. Empty where there is no such model (below a root of a
   * type this layer does not assess, or below an element the definitions do not define), and then
   * no member is checked.
   */
  readonly model: readonly string[];
}

/** The scope before the walk reaches its first resource root. */
const NO_SCOPE: RootScope = { types: [], elements: "", model: [] };

/** The model of a node nothing is checked against: one shared empty list, read and never written. */
const NO_MODEL: readonly string[] = Object.freeze([]);

/**
 * Every element the R4 and R4B definitions type as `Resource`, as `Type.element.path`.
 * `DomainResource.contained` stands for the `contained` every resource type inherits from
 * `DomainResource`; the others are the elements of `Bundle` and `Parameters`.
 * `test/element-definitions.test.ts` holds this list to the projection of both releases'
 * definition files, so it cannot go stale in silence.
 *
 * @internal
 */
export const RESOURCE_POSITIONS: readonly string[] = [
  "Bundle.entry.resource",
  "Bundle.entry.response.outcome",
  "DomainResource.contained",
  "Parameters.parameter.resource",
];

/**
 * The elements whose definition repeats another's, where a resource position lies below the one
 * repeated, as `[element, the element it repeats]`: `Parameters.parameter.part` is a `parameter`,
 * so `parameter.part.resource` is a resource position at any depth of `part`. Held to the
 * definitions by the same test as {@link RESOURCE_POSITIONS}.
 *
 * @internal
 */
export const REPEATED_DEFINITIONS: readonly (readonly [string, string])[] = [
  ["Parameters.parameter.part", "Parameters.parameter"],
];

/** One entry of {@link RESOURCE_POSITIONS}, split: the type, the elements between, the name. */
interface ResourcePosition {
  readonly type: string;
  readonly elements: string;
}

/** {@link RESOURCE_POSITIONS} keyed by the last element name, made on first use and kept. */
let positionsByName: ReadonlyMap<string, readonly ResourcePosition[]> | undefined;

/** {@link RESOURCE_POSITIONS}, keyed by the last element name, so a walk asks one map per member. */
function positionsNamed(name: string): readonly ResourcePosition[] | undefined {
  positionsByName ??= positionsByLastName();
  return positionsByName.get(name);
}

/** Build the map {@link positionsNamed} reads. */
function positionsByLastName(): ReadonlyMap<string, readonly ResourcePosition[]> {
  const byName = new Map<string, ResourcePosition[]>();
  for (const position of RESOURCE_POSITIONS) {
    const segments = position.split(".");
    const name = segments[segments.length - 1] as string;
    const list = byName.get(name) ?? [];
    list.push({ type: segments[0] as string, elements: segments.slice(1, -1).join(".") });
    byName.set(name, list);
  }
  return byName;
}

/**
 * The element path `elements` inside a `type` root, with every repeat of
 * {@link REPEATED_DEFINITIONS} folded into the element it repeats: `parameter.part.part` is read as
 * `parameter`.
 */
function foldRepeats(type: string, elements: string): string {
  let folded = elements;
  for (const [element, repeats] of REPEATED_DEFINITIONS) {
    const from = element.slice(element.indexOf(".") + 1);
    const to = repeats.slice(repeats.indexOf(".") + 1);
    if (element.slice(0, element.indexOf(".")) !== type) continue;
    while (folded === from || folded.startsWith(`${from}.`)) {
      folded = to + folded.slice(from.length);
    }
  }
  return folded;
}

/**
 * Whether the element `name`, inside `scope`, is a position the R4 and R4B definitions type as
 * `Resource`: `DomainResource.contained`, `Bundle.entry.resource`, `Bundle.entry.response.outcome`
 * and `Parameters.parameter.resource` (with `parameter.part.resource` at any depth, since `part`
 * repeats the `parameter` definition). Those are every element of type `Resource` in both releases.
 *
 * A node at such a position is a resource root **whether or not it writes a `resourceType`**: one
 * that names no type is still a resource, of a type this layer cannot know, so it is listed on
 * {@link SafetyReadout.notAssessed} rather than read as part of its parent. `contained` is taken at
 * every resource root, a Bundle, a Parameters and a root that names no type included, so a root
 * that may not carry one does not hide one it carries anyway. A root naming several types takes the
 * positions of each.
 */
function isResourcePosition(scope: RootScope, name: string): boolean {
  const candidates = positionsNamed(name);
  if (candidates === undefined) return false;
  const { types, elements } = scope;
  for (const position of candidates) {
    if (position.type === "DomainResource") {
      if (elements === position.elements) return true;
    } else if (
      types.includes(position.type) &&
      foldRepeats(position.type, elements) === position.elements
    ) {
      return true;
    }
  }
  return false;
}

/**
 * The contexts a resource root is read against: its own type, when every type it names is one this
 * layer assesses. Otherwise none, and its members are not checked: a root of any other type is
 * already on {@link SafetyReadout.notAssessed} as a whole. Every assessed type is a context of
 * `./element-definitions.js`; `test/element-definitions.test.ts` holds the table to that.
 */
function rootModel(types: readonly string[]): readonly string[] {
  if (!isAssessedRoot(types)) return [];
  return types.length === 1 ? types : [...new Set(types)];
}

/**
 * What the definitions put below the member `name` of the node `scope` describes, recording the
 * member on {@link SafetyReadout.notAssessed} when they do not define it. The contexts returned are
 * the ones the member's value is read against; none when there is nothing to check it against.
 *
 * `resourceType` is not checked here. At a resource root it is the type; anywhere else it is a
 * stray key the walk already lists for itself.
 */
function memberModel(
  scope: RootScope,
  name: string,
  trail: Trail,
  out: SafetyWalk,
): readonly string[] {
  if (scope.model.length === 0 || name === "resourceType") return NO_MODEL;
  const targets = elementTargets(scope.model, name);
  if (targets === undefined) {
    recordUnknown(trail.childText(name), trail.depth === 0, out);
    return NO_MODEL;
  }
  // Almost every member is typed by a datatype or a backbone element, never as a `Resource`, so the
  // definitions' own list is handed on as it is and no list is made for it.
  if (!targets.includes(RESOURCE_TARGET)) return targets;
  return targets.filter((target) => target !== RESOURCE_TARGET);
}

/** List an element the definitions do not define, once per location. */
function recordUnknown(location: string, top: boolean, out: SafetyWalk): void {
  out.notAssessed.push(location);
  out.unknownElements.push({ location, top });
}

/**
 * Check a primitive against `model`, the contexts the definitions put at its position. A value
 * written where the definitions put only a complex type (`"code": "x"` on an Observation, a
 * `<code value="x"/>`) is not the element they define there, and a caller that flattens the tree
 * would read the string as if it were, so its location is listed on {@link SafetyReadout.notAssessed}.
 * A value-absent primitive carries no such string and is not listed: the XML reader reads an
 * element holding only `<extension>` children that way, and those extensions are checked below.
 * Then {@link checkPrimitiveExtensions}.
 */
function checkPrimitive(
  node: FhirPrimitive,
  model: readonly string[],
  trail: Trail,
  out: SafetyWalk,
): void {
  if (node.value !== undefined && !model.includes(PRIMITIVE_TARGET)) {
    out.notAssessed.push(trail.text());
  }
  checkPrimitiveExtensions(node, trail, out);
}

/**
 * List a node the XML reader read from an element in a namespace other than its parent's (see
 * `foreignNamespace` on the model): the format defines no such element there, whatever its name
 * spells. Listed on {@link SafetyReadout.notAssessed} and reported by the validator, never as `top`,
 * because the name is one the schema pass reads as defined. Returns whether it was listed.
 *
 * Asked only where the definitions describe the position, as every other member check is: below a
 * root of a type the readout does not assess, or below an element already listed, the document is
 * declined at that ancestor, and listing each node under it again would add nothing a caller can
 * act on.
 */
function recordForeign(node: FhirNode, trail: Trail, out: SafetyWalk): boolean {
  if (!isForeignNamespace(node)) return false;
  recordUnknown(trail.text(), false, out);
  return true;
}

/**
 * Check what a primitive carries beside its value: its `extension`s, each an `Extension` as the
 * definitions define it, for members they do not define. The rest of the walk does not reach into a
 * primitive, so this is the one read made there.
 */
function checkPrimitiveExtensions(node: FhirPrimitive, trail: Trail, out: SafetyWalk): void {
  const extensions = node.extension;
  if (extensions === undefined) return;
  trail.child("extension");
  for (let index = 0; index < extensions.length; index++) {
    trail.index(index);
    checkDefined(extensions[index] as FhirNode, ["Extension"], trail, out);
    trail.pop();
  }
  trail.pop();
}

/**
 * Check a subtree against the contexts `model`, and nothing else; for
 * {@link checkPrimitiveExtensions}. Below an `Extension` the definitions type no element as
 * `Resource`, so every target here is a context or a primitive.
 */
function checkDefined(
  node: FhirNode,
  model: readonly string[],
  trail: Trail,
  out: SafetyWalk,
): void {
  if (recordForeign(node, trail, out)) return;
  if (isPrimitive(node)) {
    checkPrimitive(node, model, trail, out);
    return;
  }
  if (isList(node)) {
    const items = node.items;
    for (let index = 0; index < items.length; index++) {
      trail.index(index);
      checkDefined(items[index] as FhirNode, model, trail, out);
      trail.pop();
    }
    return;
  }
  for (const property of membersOf(node)) {
    const name = property.name;
    const targets = elementTargets(model, name);
    if (targets === undefined) {
      recordUnknown(trail.childText(name), false, out);
      continue;
    }
    trail.child(name);
    checkDefined(property.value, targets, trail, out);
    trail.pop();
  }
}

/**
 * Walk a complex node: check its `modifierExtension` property, then descend into every child.
 *
 * A member shadowed by a repeated property name is walked too. It is part of the document, so a
 * `modifierExtension` sitting inside it has to fail closed exactly as one on the surviving member
 * does; skipping it would make an unhandled modifier hideable behind a duplicate key.
 */
function walkComplex(
  node: FhirComplex,
  trail: Trail,
  out: SafetyWalk,
  scope: RootScope,
  isRoot = false,
): void {
  // A resource root is decided by POSITION alone: the entry node, or a node at a position the
  // definitions type as `Resource` (a `contained` resource, a Bundle `entry.resource`; see
  // `isResourcePosition`) whether or not it names a type. Only there does this library know a
  // cardinality, and a root that names no type is not assessed.
  //
  // A `resourceType` written anywhere else (on a Bundle entry, a backbone element, a datatype) is a
  // stray key. It does not start a resource and does not reset the scope the positions are found
  // in, so a typeless resource below it is still found where it sits. What such a document means is
  // not known here, so the node that carries it is not assessed either.
  let inner = scope;
  if (isRoot) {
    checkResourceRoot(node, trail.text(), out);
    const types = typesOf(node);
    inner = { types, elements: "", model: rootModel(types) };
  } else if (writesProperty(node, "resourceType")) {
    out.notAssessed.push(trail.text());
    // Where the definitions describe this node, `resourceType` is one of its members they do not
    // define, so the validator reports it (an XML resource tag directly under `<entry>` included).
    if (scope.model.length > 0) {
      out.unknownElements.push({ location: trail.childText("resourceType"), top: false });
    }
  }
  // Every node, not only a resource root: `comparator` modifies the value beside it wherever that
  // value sits, and the two type-gated rules decide their own gate off this node's `resourceType`.
  // Reported at the path the walk already built, so the report window IS the read window and the
  // array indices are the walk's own.
  collectModifierElements(node, trail, out.modifierElements);
  // `MedicationRequest.intent`, gated off this node's own `resourceType` exactly as the reports
  // above are, so it is read at every MedicationRequest root the walk reaches and nowhere else.
  collectIntent(node, trail, out.intents, out.unreadableIntent);
  // `use` on the four datatypes, gated off this node's own `resourceType` the same way: at a root of
  // one of the eight modeled types it reads that root's covered positions, down to (and not into)
  // any nested resource root, which this walk reaches and reads in its own turn.
  collectDatatypeUses(node, trail, out.useReadings);
  const properties = node.properties;
  for (let i = 0; i < properties.length; i++) {
    visitProperty(properties[i] as FhirProperty, trail, out, inner);
  }
  const duplicates = node.duplicates;
  if (duplicates === undefined) return;
  const reported = new Set<string>();
  for (const property of duplicates) {
    // One location per element, however many members shadowed it: FHIRPath cannot address the
    // individual members, so repeating the same path would be noise a caller cannot act on.
    if (!reported.has(property.name)) {
      reported.add(property.name);
      out.shadowed.push(trail.childText(property.name));
    }
    visitProperty(property, trail, out, inner);
  }
}

/** Whether `node` wrote a member named `name` whose value is a list, a repeated name's included. */
function writesListNamed(node: FhirComplex, name: string): boolean {
  const properties = node.properties;
  for (let i = 0; i < properties.length; i++) {
    const property = properties[i] as FhirProperty;
    if (property.name === name && isList(property.value)) return true;
  }
  const duplicates = node.duplicates;
  if (duplicates === undefined) return false;
  for (let i = 0; i < duplicates.length; i++) {
    const property = duplicates[i] as FhirProperty;
    if (property.name === name && isList(property.value)) return true;
  }
  return false;
}

/**
 * Whether the safety walk would record a shadowed member anywhere: the traversal
 * {@link walkComplex} and {@link descend} make (complex nodes and list items, not a primitive's
 * metadata), building no location.
 */
function anyShadowed(node: FhirNode): boolean {
  if (isList(node)) {
    for (const item of node.items) if (anyShadowed(item)) return true;
    return false;
  }
  if (!isComplex(node)) return false;
  if (node.duplicates !== undefined && node.duplicates.length > 0) return true;
  for (const property of node.properties) if (anyShadowed(property.value)) return true;
  return false;
}

/**
 * The shadowed-member locations of {@link walkSafety}, collected on their own: the same traversal in
 * the same order, recording only what {@link walkComplex} records on `shadowed`. The writers ask
 * only this of the safety walk, so they no longer pay for the rest of it.
 */
function collectShadowed(node: FhirComplex, path: string, out: string[]): void {
  for (const property of node.properties) {
    shadowedUnder(property.value, childPath(path, property.name), out);
  }
  const duplicates = node.duplicates;
  if (duplicates === undefined) return;
  const reported = new Set<string>();
  for (const property of duplicates) {
    const at = childPath(path, property.name);
    if (!reported.has(property.name)) {
      reported.add(property.name);
      out.push(at);
    }
    shadowedUnder(property.value, at, out);
  }
}

/** {@link descend}, for {@link collectShadowed}. */
function shadowedUnder(node: FhirNode, path: string, out: string[]): void {
  if (isComplex(node)) collectShadowed(node, path, out);
  else if (isList(node)) {
    node.items.forEach((item, index) => {
      shadowedUnder(item, `${path}[${String(index)}]`, out);
    });
  }
}

/** Check one property for an unhandled modifier, then descend into it. */
function visitProperty(
  property: FhirProperty,
  trail: Trail,
  out: SafetyWalk,
  scope: RootScope,
): void {
  const name = property.name;
  if (name === "modifierExtension") {
    checkModifierExtension(property.value, trail.text(), out.modifiers);
  }
  const model = memberModel(scope, name, trail, out);
  trail.child(name);
  const value = property.value;
  if (isResourcePosition(scope, name)) {
    descendResource(value, trail, out, scope.model.length > 0);
  } else if (isPrimitive(value)) {
    // Most members are primitives, and nothing below a primitive reads a scope, so none is made.
    checkPrimitiveAt(value, model, trail, out);
  } else {
    descend(value, trail, { types: scope.types, elements: childElements(scope, name), model }, out);
  }
  trail.pop();
}

/**
 * The root types with a resource position below their own top level (`Bundle.entry.resource`,
 * `Parameters.parameter.resource`): only below a root of one of these does
 * {@link isResourcePosition} read {@link RootScope.elements} past whether it is empty.
 */
let typesWithDeepPositions: ReadonlySet<string> | undefined;

/** {@link typesWithDeepPositions}: made on the first call, then kept, so importing makes no set. */
function deepPositionTypes(): ReadonlySet<string> {
  return (typesWithDeepPositions ??= new Set(
    RESOURCE_POSITIONS.map((position) => position.slice(0, position.indexOf("."))).filter(
      (type) => type !== "DomainResource",
    ),
  ));
}

/**
 * {@link RootScope.elements} one member down, at `name`. Below a root of a type with no resource
 * position past its top level, only whether the path is empty is ever read
 * (`DomainResource.contained`), so the path is not built there: the one below the top is `name`
 * itself, and every one deeper keeps its parent's, which is not empty either.
 */
function childElements(scope: RootScope, name: string): string {
  const elements = scope.elements;
  if (elements === "") return name;
  const types = scope.types;
  const deep = deepPositionTypes();
  for (let i = 0; i < types.length; i++) {
    if (deep.has(types[i] as string)) return `${elements}.${name}`;
  }
  return elements;
}

/**
 * Descend into the value at a position the definitions type as `Resource`: each node there is a
 * resource root, an object that names no type included. A value that is not an object (a string, a
 * value-absent XML element) is no resource this layer can read, so its location is not assessed.
 * `checked` says the definitions describe the position, so a node from another XML namespace there
 * is listed ({@link recordForeign}).
 */
function descendResource(node: FhirNode, trail: Trail, out: SafetyWalk, checked: boolean): void {
  if (checked) recordForeign(node, trail, out);
  if (isComplex(node)) walkComplex(node, trail, out, NO_SCOPE, true);
  else if (isList(node)) {
    const items = node.items;
    for (let index = 0; index < items.length; index++) {
      trail.index(index);
      descendResource(items[index] as FhirNode, trail, out, checked);
      trail.pop();
    }
  } else out.notAssessed.push(trail.text());
}

/** Record every unhandled modifier in a `modifierExtension` element (a single Extension or a list). */
function checkModifierExtension(value: FhirNode, path: string, out: string[]): void {
  const items = isList(value) ? value.items : [value];
  items.forEach((ext, index) => {
    const url = isComplex(ext) ? primitiveString(getProperty(ext, "url")) : undefined;
    /* v8 ignore else -- unreachable today: KNOWN_MODIFIER_EXTENSION_URLS is empty, so every modifier is unhandled */
    if (url === undefined || !KNOWN_MODIFIER_EXTENSION_URLS.has(url)) {
      out.push(
        isList(value) ? `${path}.modifierExtension[${String(index)}]` : `${path}.modifierExtension`,
      );
    }
  });
}

/** Descend into a node's children (complex → walk; list → each item) to catch nested findings. */
function descend(node: FhirNode, trail: Trail, scope: RootScope, out: SafetyWalk): void {
  if (isList(node)) {
    const items = node.items;
    for (let index = 0; index < items.length; index++) {
      trail.index(index);
      descend(items[index] as FhirNode, trail, scope, out);
      trail.pop();
    }
    return;
  }
  // An element from another namespace is not the element its name spells, so nothing below it is
  // checked against the definitions; the other reads still run there.
  if (!isComplex(node)) {
    checkPrimitiveAt(node, scope.model, trail, out);
    return;
  }
  const foreign = scope.model.length > 0 && recordForeign(node, trail, out);
  const inner = foreign ? { ...scope, model: NO_MODEL } : scope;
  // A scalar or `null` the JSON reader found in an array beside objects is held as an empty element
  // carrying the text it was written as (`nonObjectSource`). Nothing in it is the element the
  // definitions put here, and a caller that reads the text would read it as though it were, so its
  // location is not assessed, as a value at a complex position is in `checkPrimitive`.
  if (inner.model.length > 0 && node.nonObjectSource !== undefined) {
    out.notAssessed.push(trail.text());
  }
  walkComplex(node, trail, out, inner);
}

/**
 * A primitive at a position {@link descend} reached: its value against the position, and what it
 * carries beside it, unless the definitions put nothing there or it is from another namespace.
 */
function checkPrimitiveAt(
  node: FhirPrimitive,
  model: readonly string[],
  trail: Trail,
  out: SafetyWalk,
): void {
  if (model.length === 0 || recordForeign(node, trail, out)) return;
  checkPrimitive(node, model, trail, out);
}

/**
 * Read the safety-critical modifier / status / negation elements out of a resource, never dropping
 * one. The type-scoped slots are filled for the types `SAFETY_RESOURCE_TYPES` names; for any other
 * type they are `undefined` and only the un-gated reads apply, which are the retraction, the
 * refutation, `doNotPerform`, the `not-done` / `not-taken` status negations, and the
 * modifier-extension check. `noKnownAllergy` is the one negation that stays type-gated, because it
 * asserts something *positive* about a patient.
 *
 * **A resource root of a type this layer does not model is not assessed**: its location is on
 * {@link SafetyReadout.notAssessed} and the readout is never `safeToSummarize`, whatever status it
 * carries. The un-gated reads above still run there, so what they find is still reported. **Nor is
 * an element the FHIR definitions do not define** at any depth of a resource it does model: its
 * location is listed there too.
 *
 * **The un-gated negation reads run at every resource root**, so a `contained` or `Bundle.entry`
 * resource's retraction, refutation, `not-done` / `not-taken` status or "do not perform" instruction
 * is classified on {@link SafetyReadout.negations}, while the **single-valued** fields (`status`,
 * `retracted`, `doNotPerform`, `noKnownAllergy` and the rest) stay root reads. The readout's location
 * channels and `safeToSummarize` are document-wide too. Branch on `negations`
 * rather than on a single-valued field when the resource may carry others.
 *
 * @param resource - The resource model (typically from `parseResource`).
 * @returns The complete {@link SafetyReadout}.
 * @example
 * ```ts
 * import { parseResource, readSafety } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"MedicationRequest","status":"active","doNotPerform":true,' +
 *     '"medicationCodeableConcept":{"text":"amoxicillin"}}',
 * );
 * const safety = readSafety(resource);
 * safety.doNotPerform;  // true
 * safety.negations;     // ["do-not-perform"]
 * ```
 */
export function readSafety(resource: FhirComplex): SafetyReadout {
  // The type gate is read fail-safe: every `resourceType` the document names, including one a
  // repeated name shadowed and one inside an array wrapper. A type-scoped negation is only looked
  // for once the gate says the resource is of that type, so a single-value gate is the narrowest hole
  // in the whole safety claim, and both non-conformant shapes reach it. `rt` (first named) stays the
  // convenience surface and the FHIRPath prefix.
  const types = typesOf(resource);
  const rt = types[0];
  const isType = (type: string): boolean => types.includes(type);
  // The convenience fields surface one value: the first written, and for a CodeableConcept the
  // preferred-system coding. The negation reads below never go through them.
  const status = primitiveStrings(getProperty(resource, "status"))[0];
  const clinicalStatus = safetyCodeOf(
    getProperty(resource, "clinicalStatus"),
    clinicalSystemFor(rt),
  );
  const verificationStatus = safetyCodeOf(
    getProperty(resource, "verificationStatus"),
    verificationSystemFor(rt),
  );

  // Every negation is read across *all* the values the document wrote for its element, and (via
  // `codingsOf`) across all the codings inside each. Two documents motivate this and they are the
  // same hazard: a CodeableConcept legitimately carries several codings and the negation may not be
  // in the first, and a non-conformant document may write an element's name twice and put the
  // negation in the member a single-value lookup skips. Reading one of several written values and
  // reporting the record as positive is the exact harm this layer exists to prevent. Over-surfacing
  // a negation is safe; missing one is not.
  const prefix = safetyPrefix(types);
  const walk = walkSafety(resource, prefix);

  // The two convenience-shaped fields are root reads, exactly as `status` beside them is: they answer
  // about the resource handed in. The classified `negations` below are the walk's, so they answer
  // about every resource the document carries.
  const doNotPerform = readDoNotPerform(resource);
  const retracted = isRetracted(resource);
  // The one negation that is NOT on the walk. It is read off `AllergyIntolerance.code`, an element
  // R4 does not flag `?!`, and it is the one negation a caller can act on by being LESS careful, so
  // neither the modifier rule nor the direction argument licenses reading it from a nested resource.
  // Its type gate is the same asymmetry seen from the other side. Declared and pinned, not claimed.
  const noKnownAllergy =
    isType("AllergyIntolerance") &&
    membersNamed(resource, "code").some((node) =>
      safetyHasCoding(node, SNOMED_SCT, NO_KNOWN_ALLERGY),
    );

  // Classified in a fixed order rather than in the order the walk met them, so that the list a
  // caller sees does not depend on how a Bundle happened to order its entries. De-duplicated for the
  // same reason it is unlocated: two resources asserting one negation say the same thing once.
  const found = new Set(walk.negations);
  if (noKnownAllergy) found.add("no-known-allergy");
  const negations = NEGATION_ORDER.filter((kind) => found.has(kind));

  const {
    modifiers,
    shadowed,
    arrayWrapped,
    unreadableBoolean,
    nearMissCode,
    unreadableCode,
    notAssessed,
  } = walk;
  // The channels whose root is not the walk's prefix: a resource type name roots a
  // modifier-element or intent location only when this library defines the name (see
  // `./modifier-elements.js`). Applied here, to those channels' locations and to no other's.
  const modifierElementReports = rebaseModifierElements(walk.modifierElements, prefix, types);
  const rebase = modifierLocationRebaser(prefix, types);
  const intents = walk.intents.map((read) => ({
    code: read.code,
    location: rebase(read.location),
  }));
  const unreadableIntents = walk.unreadableIntent.map(rebase);
  const datatypeUses = walk.datatypeUses.map((read) => ({
    code: read.code,
    location: rebase(read.location),
  }));
  const unreadableDatatypeUses = walk.unreadableDatatypeUse.map(rebase);
  const nested = nestedArrays(resource, prefix);
  const dropped = droppedText(resource, prefix);
  // One walk feeds all three absence channels, so a marker cannot be recognized by one of them and
  // not by another. Only two of the three lower the verdict; see `absenceMarkers` for why the
  // readable one does not.
  const absence = collectAbsence(resource, prefix);

  return {
    resourceType: rt === undefined ? undefined : rootPath(rt),
    status,
    clinicalStatus,
    verificationStatus,
    doNotPerform,
    retracted,
    noKnownAllergy,
    negations,
    unhandledModifierExtensions: modifiers,
    modifierElements: modifierElementReports,
    intents,
    datatypeUses,
    shadowedProperties: shadowed,
    arrayWrappedScalars: arrayWrapped,
    nestedArrays: nested,
    droppedText: dropped,
    unreadableBooleans: unreadableBoolean,
    nearMissNegationCodes: nearMissCode,
    unreadableNegationCodes: unreadableCode,
    unreadableIntents,
    unreadableDatatypeUses,
    absenceMarkers: absence.markers,
    unreadableAbsenceMarkers: absence.unreadable,
    conflictingAbsenceMarkers: absence.conflicting,
    notAssessed,
    safeToSummarize:
      notAssessed.length === 0 &&
      modifiers.length === 0 &&
      modifierElementReports.length === 0 &&
      shadowed.length === 0 &&
      arrayWrapped.length === 0 &&
      nested.length === 0 &&
      dropped.length === 0 &&
      unreadableBoolean.length === 0 &&
      nearMissCode.length === 0 &&
      unreadableCode.length === 0 &&
      unreadableIntents.length === 0 &&
      unreadableDatatypeUses.length === 0 &&
      absence.unreadable.length === 0 &&
      absence.conflicting.length === 0,
  };
}

/** Stable codes for {@link FhirSafetyError}. */
export const FHIR_SAFETY_ERROR_CODES = {
  /** `assertSafeToSummarize` found an element this library must not flatten. */
  FHIR_UNSAFE_TO_SUMMARIZE: "FHIR_UNSAFE_TO_SUMMARIZE",
} as const;

/** One of the {@link FHIR_SAFETY_ERROR_CODES}. */
export type FhirSafetyErrorCode =
  (typeof FHIR_SAFETY_ERROR_CODES)[keyof typeof FHIR_SAFETY_ERROR_CODES];

/**
 * A refusal raised when a caller tries to flatten or summarize a resource this library cannot
 * summarize honestly: a resource root in it is of a type the safety layer does not model, or it
 * holds an element the FHIR definitions do not define (see {@link SafetyReadout.notAssessed}), it
 * carries a `modifierExtension` we do not understand (FHIR's `?!` rule forbids
 * ignoring one), it carries a modifier ELEMENT (an ordinary base element R4 flags `?!`, which the
 * same rule forbids ignoring), a repeated property name left an element holding several values with no rule for
 * choosing between them, a `0..1` safety element arrived wrapped in a JSON array, an array inside
 * an array left content the codec could not read at all, XML character data written on an element
 * was dropped, a boolean-valued safety element carries a written value outside the datatype's
 * lexical space, a `code`-valued negation element carries a value that spells a negation code bar
 * its case or its surrounding whitespace, such an element holds content at a position no `code`
 * read can reach, a `MedicationRequest.intent` is not one of the eight R4 codes, a `use` on an
 * Identifier, a HumanName, an Address or a ContactPoint is not a code of its datatype's R4 value
 * set, an element declares an absence in a reason this library cannot read, or an element
 * declares an absence and carries a value. Every way the safe move is to **refuse**, value-free,
 * carrying only the locations. A **readable, non-conflicting** absence marker is not on that list
 * and never refuses: it is a declaration the caller can now read, so summarizing over it asserts
 * nothing this library cannot establish. Neither does a readable `use`, which is surfaced.
 *
 * @example
 * ```ts
 * import { assertSafeToSummarize, FhirSafetyError, parseResource } from "@cosyte/fhir";
 * const resource = parseResource(
 *   '{"resourceType":"Patient","modifierExtension":[{"url":"http://example.org/x"}]}',
 * );
 * try {
 *   assertSafeToSummarize(resource);
 * } catch (err) {
 *   if (err instanceof FhirSafetyError) err.locations; // ["Patient.modifierExtension[0]"]
 * }
 * ```
 */
export class FhirSafetyError extends Error {
  /** Always `FHIR_UNSAFE_TO_SUMMARIZE`. */
  readonly code: FhirSafetyErrorCode = FHIR_SAFETY_ERROR_CODES.FHIR_UNSAFE_TO_SUMMARIZE;
  /**
   * FHIRPath locations that forced the refusal (value-free). From {@link assertSafeToSummarize},
   * each location is listed once, in the order the readout's channels first name it.
   */
  readonly locations: readonly string[];
  /**
   * @param locations - The FHIRPath locations that forced the refusal (value-free).
   */
  constructor(locations: readonly string[]) {
    super(
      "Resource cannot be safely summarized: an unhandled modifierExtension, a modifier element, " +
        "a repeated property name, an array-wrapped single-valued element, an array inside an " +
        "array, dropped XML element text, a boolean value this library cannot read, a code that " +
        "spells a negation bar its case or its surrounding whitespace, content where a code " +
        "belongs, a use on an identifier, name, address or contact point this library cannot " +
        "read, a declared absence whose reason this library cannot read, or a declared absence " +
        "beside a value leaves an element this library must not flatten, or a resource is of a " +
        "type this library does not assess, or an element is one the FHIR definitions do not " +
        "define " +
        `(${String(locations.length)} location(s)).`,
    );
    this.name = "FhirSafetyError";
    this.locations = locations;
  }
}

/**
 * Assert a resource is safe to flatten/summarize, throwing {@link FhirSafetyError} when a resource root
 * in it is of a type the safety layer does not model, or it holds an element the FHIR definitions
 * do not define, or it carries an
 * unhandled `modifierExtension`, a modifier element, a repeated property name, an array-wrapped single-valued element, an
 * array inside an array, dropped XML element text, a boolean-valued safety element holding a written
 * value outside the datatype's lexical space, or a `code`-valued negation element holding a value
 * that spells a negation code bar its case or its surrounding whitespace, or content at a position
 * no `code` read can reach, or a `MedicationRequest.intent` that is not one of the eight R4 codes,
 * or a `use` on an Identifier, a HumanName, an Address or a ContactPoint that is not a code of its
 * datatype's R4 value set, or an element declaring an absence in a reason this library cannot read,
 * or an element declaring an absence beside a value of its own. A readable, non-conflicting declared
 * absence throws nothing, and neither does a readable `intent` or `use`. This is the executable
 * form of "carries status
 * **or refuses**": a summary helper calls it first, and never silently drops a modifier it cannot
 * honor, nor summarizes an element whose value the document left ambiguous or whose content the codec
 * could not read.
 *
 * @param resource - The resource (or a readout already computed for it).
 * @throws {FhirSafetyError} when any of the shapes named above is present.
 * @example
 * ```ts
 * import { assertSafeToSummarize, parseResource } from "@cosyte/fhir";
 * const resource = parseResource('{"resourceType":"Condition","clinicalStatus":{}}');
 * assertSafeToSummarize(resource); // ok, no unhandled modifier
 * ```
 */
export function assertSafeToSummarize(resource: FhirComplex | SafetyReadout): void {
  const readout = "unhandledModifierExtensions" in resource ? resource : readSafety(resource);
  const locations = [
    ...readout.unhandledModifierExtensions,
    ...readout.modifierElements.map((report) => report.location),
    ...readout.shadowedProperties,
    ...readout.arrayWrappedScalars,
    ...readout.nestedArrays,
    ...readout.droppedText,
    ...readout.unreadableBooleans,
    ...readout.nearMissNegationCodes,
    ...readout.unreadableNegationCodes,
    // `intents` is deliberately absent, exactly as it is absent from `safeToSummarize`'s
    // conjunction: a readable intent is surfaced for the caller, and only an unreadable one refuses.
    ...readout.unreadableIntents,
    // `datatypeUses` is absent for the same reason `intents` is: a readable `use` is surfaced for
    // the caller, and only one this library cannot read refuses.
    ...readout.unreadableDatatypeUses,
    // The two absence channels that withdraw the affirmation. `absenceMarkers` is deliberately
    // absent from this list, exactly as it is absent from `safeToSummarize`'s conjunction: a
    // declaration the caller can read is a disclosure, not a loss.
    ...readout.unreadableAbsenceMarkers,
    ...readout.conflictingAbsenceMarkers,
    // A resource root of a type this layer does not model, or an element the definitions do not
    // define: nothing above was assessed for it.
    ...readout.notAssessed,
  ];
  // Two channels can name one location (an element both in another namespace and carrying dropped
  // text is on `droppedText` and on `notAssessed`), so each is listed once, where it first appears.
  if (locations.length > 0) throw new FhirSafetyError([...new Set(locations)]);
}
