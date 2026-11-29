/**
 * The typed, unrecoverable fatals of the XML reader, and, above all, the **safety refusals** that
 * make the zero-dependency reader XXE- and billion-laughs-proof.
 *
 * FHIR is transported as text, so the fuzz/attack surface of an XML codec is entity expansion and
 * external-entity resolution, not byte framing. The reader here is hardened by **refusing** the two
 * constructs those attacks need, loudly and up front, rather than by trying to bound their blast
 * radius after the fact:
 *
 * - **No DTD.** A `<!DOCTYPE …>` declaration is the only place an XML document can *define* an entity:
 *   a nested internal entity (the billion-laughs / exponential-expansion DoS) or an external one
 *   (`SYSTEM "file:///…"` / a URL, the XXE information-disclosure and SSRF vector). The reader
 *   refuses **any** DOCTYPE with {@link FHIR_FATAL_CODES.FHIR_DTD_FORBIDDEN} before parsing a single
 *   element, so no entity is ever declared, and therefore none can be expanded or resolved.
 * - **No entities beyond the five predefined + numeric character references.** With DTDs refused, the
 *   only legal entity references are `&amp; &lt; &gt; &quot; &apos;` and `&#…;` / `&#x…;`. Any other
 *   `&name;` is, by construction, undefined, the reader refuses it with
 *   {@link FHIR_FATAL_CODES.FHIR_UNDEFINED_ENTITY} rather than resolve, expand, or silently drop it. This
 *   is a second, independent guard: even a reference to an entity a (refused) DTD might have declared
 *   never resolves. Numeric character references do not nest, so no expansion bomb is possible.
 *
 * The reader never performs I/O and never resolves a URI, so there is no external fetch to disable,
 * the design simply gives it nothing to fetch. A pathologically deep element nesting is bounded by
 * {@link FHIR_FATAL_CODES.FHIR_MAX_DEPTH_EXCEEDED} so adversarial input yields a typed error, never a stack
 * overflow.
 *
 * Every message is **value-free**: it carries a coded reason and an `offset`, never
 * a slice of the offending document, because any part of it could be PHI.
 *
 * @packageDocumentation
 */

import { FHIR_FATAL_CODES, type FhirFatalCode } from "../codec/issues.js";

/**
 * The XML reader's fatal code union under its old name.
 *
 * @deprecated Use {@link FhirFatalCode}; the XML reader's fatals are in {@link FHIR_FATAL_CODES}.
 *   Removed in the next minor release.
 */
export type XmlFatalCode = (typeof XML_FATAL_CODES)[keyof typeof XML_FATAL_CODES];

/**
 * The XML reader's fatal codes under their old, unprefixed keys.
 *
 * @deprecated Use {@link FHIR_FATAL_CODES}. Each old key maps to the new, prefixed code, so a comparison
 *   written against this object still matches, and a comparison against a bare old string does
 *   not. Removed in the next minor release.
 */
export const XML_FATAL_CODES = {
  MALFORMED_XML: FHIR_FATAL_CODES.FHIR_MALFORMED_XML,
  DTD_FORBIDDEN: FHIR_FATAL_CODES.FHIR_DTD_FORBIDDEN,
  UNDEFINED_ENTITY: FHIR_FATAL_CODES.FHIR_UNDEFINED_ENTITY,
  MAX_DEPTH_EXCEEDED: FHIR_FATAL_CODES.FHIR_MAX_DEPTH_EXCEEDED,
} as const;

/**
 * Thrown by the XML reader on an unrecoverable failure, a well-formedness error, a **refused** DTD
 * or entity (the safety refusals), or nesting past the depth bound. Carries the coded reason and a
 * `offset` into the input, and, by design, **no** slice of the offending input, because any part of it
 * could be PHI.
 *
 * @example
 * ```ts
 * import { parseResourceXml, FhirXmlError, FHIR_FATAL_CODES } from "@cosyte/fhir";
 * try {
 *   parseResourceXml('<!DOCTYPE x [ <!ENTITY a "boom"> ]><Patient/>');
 * } catch (err) {
 *   if (err instanceof FhirXmlError && err.code === FHIR_FATAL_CODES.FHIR_DTD_FORBIDDEN) {
 *     // the DTD was refused before any entity could be declared or expanded
 *   }
 * }
 * ```
 */
export class FhirXmlError extends Error {
  public readonly code: FhirFatalCode;
  /**
   * Where in the input the failure was detected, as an index into the input string in UTF-16 code
   * units (JavaScript string indexing), not a byte offset: the two differ once a non-ASCII character
   * precedes the failure.
   */
  public readonly offset: number;

  /**
   * @param code - The fatal reason.
   * @param message - A PHI-safe description, must not embed any input value.
   * @param offset - The string index (UTF-16 code units) where the failure was detected.
   * @internal
   */
  public constructor(code: FhirFatalCode, message: string, offset: number) {
    super(message);
    this.name = "FhirXmlError";
    this.code = code;
    this.offset = offset;
  }
}
