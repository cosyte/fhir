/**
 * The options `parseResource` and `parseResourceXml` take: strict mode, and limits that only
 * tighten the reader's own bounds.
 *
 * @packageDocumentation
 */

import { FHIR_FATAL_CODES, FhirCodecError, FHIR_WARNING_CODES, type FhirIssue } from "./issues.js";

/**
 * The bounds a read may tighten. Each is at most, and by default, the reader's own bound: a limit
 * only tightens, because an option that raised one would turn a hardened reader into an exploitable
 * one on somebody else's deployment.
 *
 * @example
 * ```ts
 * import { parseResource } from "@cosyte/fhir";
 * const resource = parseResource('{"resourceType":"Patient"}', { limits: { maxDepth: 32 } });
 * ```
 */
export interface FhirParseLimits {
  /**
   * The deepest nesting the reader descends before refusing with `FHIR_MAX_DEPTH_EXCEEDED`: a whole
   * number from 1 to {@link DEFAULT_MAX_DEPTH}, which is also the default.
   */
  readonly maxDepth?: number;
}

/**
 * The parse limits under their old name.
 *
 * @deprecated Use {@link FhirParseLimits}. Removed in the next minor release.
 */
export type ParseLimits = FhirParseLimits;

/**
 * Options for `parseResource` and `parseResourceXml`. Both are optional, and a read with none is
 * the lenient read with the reader's own bounds.
 *
 * @example
 * ```ts
 * import { FhirCodecError, parseResource } from "@cosyte/fhir";
 * try {
 *   parseResource('{"resourceType":"Patient","_active":"x"}', { strict: true });
 * } catch (err) {
 *   if (err instanceof FhirCodecError) console.log(err.code); // FHIR_UNKNOWN_PROPERTY
 * }
 * ```
 */
export interface FhirParseOptions {
  /**
   * Throw `FhirCodecError` at the first warning the lenient read reports, with that warning's code
   * and location, instead of returning the warning. `FHIR_DECIMAL_PRECISION_AT_RISK` is the one
   * exception: it says a spec-clean number was kept exactly, so it is still returned. Off by
   * default.
   */
  readonly strict?: boolean;
  /** Bounds tighter than the reader's own; see {@link FhirParseLimits}. */
  readonly limits?: FhirParseLimits;
}

/**
 * The parse options under their old name.
 *
 * @deprecated Use {@link FhirParseOptions}. Removed in the next minor release.
 */
export type ParseOptions = FhirParseOptions;

/**
 * The deepest nesting either reader descends by default, and the most a caller may ask for. A
 * FHIR resource, even a Bundle of documents with contained resources, nests far shallower.
 *
 * @example
 * ```ts
 * import { DEFAULT_MAX_DEPTH } from "@cosyte/fhir";
 * console.log(DEFAULT_MAX_DEPTH); // 256
 * ```
 */
export const DEFAULT_MAX_DEPTH = 256;

/**
 * The depth bound a read uses: the caller's `maxDepth` when it is a whole number from 1 to
 * {@link DEFAULT_MAX_DEPTH}, the default when it is absent, and a refusal otherwise.
 *
 * @throws {FhirCodecError} `FHIR_INVALID_OPTIONS` when `maxDepth` is not a whole number from 1 to
 *   {@link DEFAULT_MAX_DEPTH}.
 * @internal
 */
export function resolveMaxDepth(options: FhirParseOptions): number {
  const maxDepth = options.limits?.maxDepth;
  if (maxDepth === undefined) return DEFAULT_MAX_DEPTH;
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > DEFAULT_MAX_DEPTH) {
    throw new FhirCodecError(
      FHIR_FATAL_CODES.FHIR_INVALID_OPTIONS,
      `limits.maxDepth must be a whole number from 1 to ${String(DEFAULT_MAX_DEPTH)}; a limit only tightens.`,
    );
  }
  return maxDepth;
}

/**
 * In strict mode, throw at the first warning the read reported; otherwise do nothing.
 * The message names the code and the location, both structure, never a value.
 *
 * @throws {FhirCodecError} With the first warning's code and expression, in strict mode.
 * @internal
 */
export function enforceStrict(options: FhirParseOptions, issues: readonly FhirIssue[]): void {
  if (options.strict !== true) return;
  const first = issues.find(
    (issue) => issue.code !== FHIR_WARNING_CODES.FHIR_DECIMAL_PRECISION_AT_RISK,
  );
  if (first === undefined) return;
  throw new FhirCodecError(
    first.code,
    `Strict mode: the read reported ${first.code} at ${first.expression}.`,
    { expression: first.expression },
  );
}
