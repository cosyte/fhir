/**
 * The fail-safe sentinel for the bounded FHIRPath engine.
 *
 * @packageDocumentation
 */

/** Stable codes for {@link FhirPathError}. */
export const FHIR_FHIRPATH_ERROR_CODES = {
  /**
   * The expression is outside what the bounded FHIRPath subset can lex, parse or evaluate. It is
   * not a statement that the expression is invalid FHIRPath.
   */
  FHIR_FHIRPATH_UNSUPPORTED: "FHIR_FHIRPATH_UNSUPPORTED",
} as const;

/** One of the {@link FHIR_FHIRPATH_ERROR_CODES}. */
export type FhirPathErrorCode =
  (typeof FHIR_FHIRPATH_ERROR_CODES)[keyof typeof FHIR_FHIRPATH_ERROR_CODES];

/**
 * Thrown when the bounded FHIRPath subset cannot **lex, parse, or evaluate** an expression, an
 * unrecognised character, an unsupported function or operator, a construct the evaluator does not
 * implement, or a runtime type it cannot reconcile. It is the seam the fail-safe hangs on:
 * an invariant whose expression raises this is reported **`FHIR_INVARIANT_UNCHECKED` (information)**, the
 * library never claims such a constraint *passed*, only that it could not evaluate it. Widening the
 * subset means catching one of these cases in the parser/evaluator, never suppressing it at the call
 * site.
 *
 * The message is **value-free**, it names the offending FHIRPath construct or position, never an
 * instance value, so it is safe to surface (PHI discipline).
 *
 * @example
 * ```ts
 * import { evaluateInvariant, FhirPathError } from "@cosyte/fhir";
 * try {
 *   // `descendants()` is outside the bounded subset:
 *   throw new FhirPathError("unsupported function descendants()");
 * } catch (e) {
 *   if (e instanceof FhirPathError) console.error(e.message);
 * }
 * ```
 */
export class FhirPathError extends Error {
  /** Always `FHIR_FHIRPATH_UNSUPPORTED`. */
  public readonly code: FhirPathErrorCode = FHIR_FHIRPATH_ERROR_CODES.FHIR_FHIRPATH_UNSUPPORTED;

  /**
   * @param message - A value-free description of the construct the subset does not support.
   */
  public constructor(message: string) {
    super(message);
    this.name = "FhirPathError";
  }
}

/**
 * The same class under its old name: `instanceof UnsupportedFhirPathError` still matches.
 *
 * @deprecated Use {@link FhirPathError}. Removed in the next minor release.
 */
export const UnsupportedFhirPathError = FhirPathError;
/**
 * The same class type under its old name.
 *
 * @deprecated Use {@link FhirPathError}. Removed in the next minor release.
 */
export type UnsupportedFhirPathError = FhirPathError;
