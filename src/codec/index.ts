/**
 * FHIR wire codec, read (parse) and write (serialize) between the wire format and the model.
 *
 * JSON-first. Postel's Law: the reader is liberal (lenient, preserving, warning) and the writer is
 * conservative, authoring no value of its own and emitting canonical JSON for every model FHIR can
 * express (see `serializeResource` for the shapes it cannot). The two
 * silent-data-loss hazards, decimal precision and primitive-extension (`_`-sibling) alignment,
 * are handled here (json.html); a JSON number never routes through a JavaScript
 * `number`, and a broken `_`-alignment fails closed.
 */

export { parseResource } from "./read.js";
export type { FhirResource, ReadResult } from "./read.js";
export { serializeResource } from "./write.js";
export { FhirSerializeError, FHIR_SERIALIZE_ERROR_CODES } from "./serialize-guard.js";
export type { FhirSerializeErrorCode } from "./serialize-guard.js";
export { readRawJson } from "./raw-json.js";
export type {
  RawArray,
  RawBool,
  RawJson,
  RawMember,
  RawNull,
  RawNumber,
  RawObject,
  RawString,
} from "./raw-json.js";
export {
  decimalPrecisionAtRisk,
  duplicateProperty,
  nestedArray,
  undefinedJsonNull,
  unexpectedXmlContent,
  unknownProperty,
  FHIR_FATAL_CODES,
  FhirCodecError,
  FHIR_WARNING_CODES,
} from "./issues.js";
export type {
  FhirFatalCode,
  FhirIssue,
  FhirParseWarning,
  FhirPosition,
  FhirWarningCode,
  IssueSeverity,
} from "./issues.js";
