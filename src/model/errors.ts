/**
 * The error a value factory throws when it is handed text it cannot hold.
 *
 * @packageDocumentation
 */

/** Stable codes for {@link FhirValueError}: the reasons a value factory refuses its input. */
export const FHIR_VALUE_ERROR_CODES = {
  /** `decimal()` was handed text that is not a JSON number. */
  FHIR_DECIMAL_INVALID: "FHIR_DECIMAL_INVALID",
  /** `FhirDecimal.toBigInt()` was asked for an integer view of a decimal with a fraction. */
  FHIR_DECIMAL_NOT_INTEGER: "FHIR_DECIMAL_NOT_INTEGER",
  /** `FhirDecimal.toBigInt()` was asked for an integer too large for the runtime to hold. */
  FHIR_DECIMAL_TOO_LARGE: "FHIR_DECIMAL_TOO_LARGE",
  /** `integer64()` was handed text that is not a signed-integer literal. */
  FHIR_INTEGER64_INVALID: "FHIR_INTEGER64_INVALID",
  /** `integer64()` was handed an integer outside the signed 64-bit range. */
  FHIR_INTEGER64_OUT_OF_RANGE: "FHIR_INTEGER64_OUT_OF_RANGE",
} as const;

/** One of the {@link FHIR_VALUE_ERROR_CODES}. */
export type FhirValueErrorCode =
  (typeof FHIR_VALUE_ERROR_CODES)[keyof typeof FHIR_VALUE_ERROR_CODES];

// Stryker disable all: a module-level table, evaluated once when the module loads, which the
// mutation runner does not reload per mutant; test/coded-errors.test.ts pins every message.
/** The fixed message of each code. The text handed to a factory never appears in one. */
const MESSAGES: Readonly<Record<FhirValueErrorCode, string>> = {
  FHIR_DECIMAL_INVALID: "The text is not a valid FHIR decimal literal.",
  FHIR_DECIMAL_NOT_INTEGER: "The decimal is not integer-valued, so it has no exact bigint.",
  FHIR_DECIMAL_TOO_LARGE: "The decimal is too large to hold as an exact bigint.",
  FHIR_INTEGER64_INVALID: "The text is not a valid integer64 literal.",
  FHIR_INTEGER64_OUT_OF_RANGE: "The integer is outside the signed 64-bit range.",
};
// Stryker restore all

/**
 * Thrown by `decimal()`, `integer64()` and `FhirDecimal.toBigInt()` when the value cannot be held
 * exactly. It carries a code and the code's fixed message, never the text the caller passed: a
 * number can be an identifier or a dose, and an error travels to logs.
 *
 * @example
 * ```ts
 * import { decimal, FHIR_VALUE_ERROR_CODES, FhirValueError } from "@cosyte/fhir";
 * try {
 *   decimal("not a number");
 * } catch (err) {
 *   if (err instanceof FhirValueError && err.code === FHIR_VALUE_ERROR_CODES.FHIR_DECIMAL_INVALID) {
 *     // refuse the value
 *   }
 * }
 * ```
 */
export class FhirValueError extends Error {
  /** Why the value was refused. */
  public readonly code: FhirValueErrorCode;

  /**
   * @param code - Why the value was refused; the message is the code's fixed text.
   * @internal
   */
  public constructor(code: FhirValueErrorCode) {
    super(MESSAGES[code]);
    this.name = "FhirValueError";
    this.code = code;
  }
}
