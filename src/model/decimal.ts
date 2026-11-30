/**
 * `FhirDecimal`, the string-backed representation of a FHIR `decimal` primitive.
 *
 * The single most important commitment of the codec: a FHIR `decimal`
 * value NEVER passes through the JavaScript `number` type, not on read, not on compare, not on
 * write. `JSON.parse('{"v":0.010}').v` is `0.01` in JavaScript: the trailing zero is destroyed
 * before any of our code runs, and `0.1 + 0.2 !== 0.3`. The FHIR spec makes trailing-zero precision
 * *significant*, it states plainly that `0.010` is a different value from `0.01` (the trailing zero
 * records the precision of a measurement), so routing a dose or a lab value through a double is
 * silent data corruption that can change clinical meaning.
 *
 * `FhirDecimal` therefore stores the **exact lexical text as it appeared on the wire** and re-emits
 * it byte-for-byte. Arithmetic and comparison are provided over a small BigInt-backed decomposition
 * (coefficient + scale) so no float is ever involved.
 *
 * @packageDocumentation
 */

import { FHIR_VALUE_ERROR_CODES, FhirValueError } from "./errors.js";

/**
 * The JSON number grammar (ECMA-404 / RFC 8259), which is character-for-character the FHIR R4
 * `decimal` lexical space (`datatypes.html`), so this one constant serves both: it accepts no
 * spelling R4 rejects, and rejects none R4 accepts.
 * A value read off the wire has already satisfied this (the raw-JSON reader enforces
 * it); the public {@link decimal} factory re-checks it so a hand-built value cannot smuggle in
 * non-numeric text.
 *
 * @internal
 */
const JSON_NUMBER = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?$/;

/**
 * A decimal decomposed into an exact integer coefficient and a base-10 scale, such that the
 * mathematical value is `coefficient × 10^(-scale)`. Both fields are exact, `coefficient` is a
 * `bigint`, `scale` a plain integer, so equality and ordering never touch a float.
 *
 * @internal
 */
interface DecimalParts {
  readonly coefficient: bigint;
  readonly scale: number;
}

/**
 * Decompose a JSON-number literal into `{ coefficient, scale }`. Returns `null` when the text is not
 * a valid JSON number (the caller decides whether that is an error or a "cannot compare"). No
 * `Number`/`parseFloat` is used, the coefficient is built with `BigInt`, so arbitrary precision and
 * magnitude survive.
 *
 * @internal
 */
function decompose(raw: string): DecimalParts | null {
  if (!JSON_NUMBER.test(raw)) return null;

  let mantissa = raw;
  let exponent = 0;
  const eIndex = mantissa.search(/[eE]/);
  if (eIndex !== -1) {
    exponent = Number.parseInt(mantissa.slice(eIndex + 1), 10);
    mantissa = mantissa.slice(0, eIndex);
  }

  const dotIndex = mantissa.indexOf(".");
  let fractionLength = 0;
  if (dotIndex !== -1) {
    fractionLength = mantissa.length - dotIndex - 1;
    mantissa = mantissa.slice(0, dotIndex) + mantissa.slice(dotIndex + 1);
  }

  const coefficient = BigInt(mantissa);
  // value = coefficient × 10^(exponent − fractionLength) = coefficient × 10^(−scale)
  const scale = fractionLength - exponent;
  return { coefficient, scale };
}

/**
 * Put a decomposition into a canonical form, coefficient stripped of its trailing factors of ten
 * (with the scale adjusted to match), and zero collapsed to `(0, 0)`, so two decompositions denote
 * the same quantity **iff** their canonical `(coefficient, scale)` pairs are identical.
 *
 * This exists to make {@link valueEquals} exponentiation-free (see its note). The work is bounded by
 * the coefficient's digit count (one `% 10n` / `/ 10n` per trailing zero), never by the exponent's
 * magnitude, so an adversarial `0e9999999999999999999` cannot blow it up.
 *
 * @internal
 */
function canonical(parts: DecimalParts): DecimalParts {
  if (parts.coefficient === 0n) return { coefficient: 0n, scale: 0 };
  let coefficient = parts.coefficient;
  let scale = parts.scale;
  while (coefficient % 10n === 0n) {
    coefficient /= 10n;
    scale -= 1;
  }
  return { coefficient, scale };
}

/**
 * Compare two decompositions for exact quantity equality. `0.010` and `0.01` compare **equal** here
 * (same quantity); precision is compared separately by {@link FhirDecimal.equals}.
 *
 * **Never exponentiates.** The previous approach aligned scales with `10n ** (scaleDiff)`, which is a
 * DoS hazard: an adversarial literal such as `0e9999999999999999999` decomposes to a scale of
 * astronomical magnitude, and `10n ** thatMagnitude` throws `RangeError: Maximum BigInt size
 * exceeded` (or, for merely-large magnitudes, hangs building a multi-gigabyte BigInt). Comparing
 * canonical forms instead is bounded by digit count, so the read path (which calls this via
 * {@link wouldLosePrecisionAsDouble}) can never be crashed or hung by a hostile number.
 *
 * @internal
 */
function valueEquals(a: DecimalParts, b: DecimalParts): boolean {
  const na = canonical(a);
  const nb = canonical(b);
  return na.coefficient === nb.coefficient && na.scale === nb.scale;
}

/**
 * A FHIR `decimal`, backed by its exact lexical source string.
 *
 * Construct one via the {@link decimal} factory (which validates the text) rather than `new`. The
 * value is immutable and carries no `number` field by design, read {@link FhirDecimal.toString} for
 * the exact literal, {@link FhirDecimal.toBigInt} for an integer-valued decimal, and
 * {@link FhirDecimal.toNumber} only when you have consciously accepted the precision loss.
 *
 * @example
 * ```ts
 * import { decimal } from "@cosyte/fhir";
 * const dose = decimal("0.010");
 * dose.toString();                 // "0.010", the trailing zero survives
 * dose.equals(decimal("0.01"));    // false, different precision (FHIR: 0.010 ≠ 0.01)
 * dose.equalsValue(decimal("0.01")); // true , same quantity
 * ```
 */
export class FhirDecimal {
  /** The exact lexical text as it appeared on the wire (or was supplied to {@link decimal}). */
  public readonly raw: string;

  /**
   * @param raw - A validated JSON-number literal. Prefer the {@link decimal} factory over calling
   *   this directly; the factory is where validation lives.
   * @internal
   */
  public constructor(raw: string) {
    this.raw = raw;
  }

  /**
   * The exact lexical form, the string this decimal was created from, unchanged. This is what the
   * serializer emits, so a spec-clean value round-trips byte-for-byte.
   */
  public toString(): string {
    return this.raw;
  }

  /**
   * The exact value as a `bigint`, valid only for an integer-valued decimal (no fractional digits
   * after accounting for the exponent). Throws a {@link FhirValueError} otherwise, a caller asking
   * for an integer view of `1.5` has a bug, and silently truncating would be a data-integrity hazard.
   *
   * @throws {FhirValueError} `FHIR_DECIMAL_NOT_INTEGER` when the decimal has a fraction,
   *   `FHIR_DECIMAL_TOO_LARGE` when its exponent makes an integer too large for the runtime to hold
   *   as a `bigint`, and `FHIR_DECIMAL_INVALID` when its text is not a number.
   * @example
   * ```ts
   * import { decimal } from "@cosyte/fhir";
   * decimal("9223372036854775807").toBigInt(); // 9223372036854775807n, exact past 2^53
   * ```
   */
  public toBigInt(): bigint {
    const parts = decompose(this.raw);
    if (parts === null) throw new FhirValueError(FHIR_VALUE_ERROR_CODES.FHIR_DECIMAL_INVALID);
    // Zero is integer-valued 0n at any scale, short-circuit before any `10n ** scale`, so a hostile
    // `0e9999999999999999999` returns 0n instead of exploding the exponentiation.
    if (parts.coefficient === 0n) return 0n;
    if (parts.scale === 0) return parts.coefficient;
    // Stryker disable next-line EqualityOperator: a scale of 0 has returned above, so `<` and `<=` choose alike
    if (parts.scale < 0) {
      // A huge exponent asks for more digits than a bigint can hold, and the runtime refuses with a
      // native RangeError (or the exponent is past a double, and `BigInt` refuses it the same way).
      try {
        return parts.coefficient * 10n ** BigInt(-parts.scale);
      } catch {
        throw new FhirValueError(FHIR_VALUE_ERROR_CODES.FHIR_DECIMAL_TOO_LARGE);
      }
    }
    // The value is an integer exactly when the coefficient ends in at least `scale` zeros. Counting
    // them is bounded by the text's length, so a huge negative exponent builds no power of ten. The
    // coefficient is not zero, so a digit other than `0` stops the count.
    const digits = parts.coefficient.toString();
    let end = digits.length;
    while (digits[end - 1] === "0") end -= 1;
    if (parts.scale > digits.length - end) {
      throw new FhirValueError(FHIR_VALUE_ERROR_CODES.FHIR_DECIMAL_NOT_INTEGER);
    }
    return parts.coefficient / 10n ** BigInt(parts.scale);
  }

  /**
   * The value as a JavaScript `number`. **Lossy and deliberately explicit**: this is the one place
   * the float hazard is allowed in, and only because the caller named it. For
   * values with more than ~15 significant digits, trailing-zero precision, or magnitude beyond
   * `Number.MAX_SAFE_INTEGER`, the result is not exact. Prefer {@link FhirDecimal.toString} or
   * {@link FhirDecimal.toBigInt}.
   */
  public toNumber(): number {
    return Number(this.raw);
  }

  /**
   * Precision-sensitive equality, the FHIR-conformant default. Two decimals are equal only when
   * they denote the same quantity **and** carry the same precision, so `0.010` does not equal `0.01`
   * (the trailing zero is significant). Use {@link FhirDecimal.equalsValue} for quantity-only
   * comparison.
   */
  public equals(other: FhirDecimal): boolean {
    const a = decompose(this.raw);
    const b = decompose(other.raw);
    if (a === null || b === null) return this.raw === other.raw;
    return a.scale === b.scale && valueEquals(a, b);
  }

  /**
   * Quantity equality, precision-insensitive: `0.010` equals `0.01` equals `1e-2`. Computed by
   * aligning scales with BigInt arithmetic, no float is involved.
   */
  public equalsValue(other: FhirDecimal): boolean {
    const a = decompose(this.raw);
    const b = decompose(other.raw);
    if (a === null || b === null) return this.raw === other.raw;
    return valueEquals(a, b);
  }
}

/**
 * Whether a JSON-number literal would lose information if it were routed through a JavaScript
 * `number` (an IEEE-754 double) and back. This is the exact test the codec uses to raise
 * `FHIR_DECIMAL_PRECISION_AT_RISK`: it is `true` when a naive `JSON.parse`-based reader *would have*
 * corrupted this value, either by changing its quantity (too many significant digits, or magnitude
 * past the safe-integer range) or by dropping trailing-zero precision (`0.010` → `0.01`).
 *
 * @example
 * ```ts
 * import { wouldLosePrecisionAsDouble } from "@cosyte/fhir";
 * wouldLosePrecisionAsDouble("0.010"); // true , trailing zero dropped by a double
 * wouldLosePrecisionAsDouble("0.5");   // false, survives a double exactly
 * ```
 */
export function wouldLosePrecisionAsDouble(raw: string): boolean {
  const original = decompose(raw);
  if (original === null) return false;

  const asDouble = Number(raw);
  if (!Number.isFinite(asDouble)) return true;

  const roundTripped = decompose(asDouble.toString());
  /* v8 ignore next -- unreachable: a finite double always prints as a JSON number */
  if (roundTripped === null) return true;

  // Quantity changed, or precision (scale) was reduced, either is a loss.
  return !valueEquals(original, roundTripped) || original.scale !== roundTripped.scale;
}

/**
 * Construct a {@link FhirDecimal} from its exact lexical text, validating that the text is a JSON
 * number. Throws a {@link FhirValueError} on anything else, a decimal primitive can only hold a number literal,
 * and accepting arbitrary text here would defeat the whole point of the type.
 *
 * @param raw - The exact decimal literal, e.g. `"0.010"`, `"-3.14"`, `"1e3"`, `"42"`.
 * @throws {FhirValueError} `FHIR_DECIMAL_INVALID` when `raw` is not a valid JSON number. The error
 *   does not quote `raw`.
 * @example
 * ```ts
 * import { decimal } from "@cosyte/fhir";
 * const weight = decimal("70.0"); // one-decimal-place precision, preserved
 * ```
 */
export function decimal(raw: string): FhirDecimal {
  if (!JSON_NUMBER.test(raw)) {
    throw new FhirValueError(FHIR_VALUE_ERROR_CODES.FHIR_DECIMAL_INVALID);
  }
  return new FhirDecimal(raw);
}

/**
 * A {@link FhirDecimal} from lexical text, or `undefined` when the text is not a FHIR `decimal`
 * literal. The non-throwing sibling of {@link decimal}, for a caller reading text it did not author.
 *
 * A schema-free reader cannot always hand a magnitude over as a `FhirDecimal`: FHIR XML carries every
 * primitive as the text of its `value` attribute, so a magnitude arrives as a string and has to be
 * recognized rather than assumed. The recognition is the R4 `decimal` lexical space and nothing
 * wider, and the text is carried through unchanged, so precision survives exactly as it does on the
 * JSON path.
 *
 * @internal
 */
export function decimalFromLexical(raw: string): FhirDecimal | undefined {
  return JSON_NUMBER.test(raw) ? new FhirDecimal(raw) : undefined;
}

/**
 * The order of two decimals by value: negative when `a` is the smaller, positive when it is the
 * larger, `0` when they are equal (`1.0` and `1` compare equal; precision is not value). Compared
 * digit by digit over the exact decomposition, never through a float and never by raising ten to an
 * exponent the text chose, so `1e999999999` costs no more than `1`. `undefined` when either is not
 * a decimal literal, which a value read off the wire always is.
 *
 * @param a - The first decimal.
 * @param b - The second decimal.
 * @returns The sign of `a - b`, or `undefined` when either cannot be read.
 * @internal
 */
export function compareDecimals(a: FhirDecimal, b: FhirDecimal): number | undefined {
  const pa = decompose(a.raw);
  const pb = decompose(b.raw);
  if (pa === null || pb === null) return undefined;
  const ca = canonical(pa);
  const cb = canonical(pb);
  const sa = signOf(ca.coefficient);
  const sb = signOf(cb.coefficient);
  if (sa !== sb) return sa - sb;
  // One sign from here on, so a minus sign leads both digit strings alike and moves neither.
  const da = ca.coefficient.toString();
  const db = cb.coefficient.toString();
  // The position of the leading digit: the larger magnitude has it further left.
  const ea = da.length - ca.scale;
  const eb = db.length - cb.scale;
  if (ea > eb) return sa;
  if (ea < eb) return -sa;
  // Same leading position: the digits, read left to right, order the magnitudes. Neither ends in a
  // zero (a zero is the one digit "0"), so equal values spell the same digits and a shorter prefix
  // is the smaller value.
  if (da > db) return sa;
  if (da < db) return -sa;
  return 0;
}

/** The sign of a coefficient, `-1`, `0` or `1`. */
function signOf(coefficient: bigint): number {
  return coefficient < 0n ? -1 : coefficient > 0n ? 1 : 0;
}
