/**
 * Snapshot generation from a differential (the heaviest single piece, profiling.html).
 *
 * A FHIR profile is usually authored as a **differential**: only the elements it constrains, expressed
 * relative to the resource it profiles. To validate an instance you need the **snapshot**: the full,
 * flattened element list with every base element present and each differential constraint applied.
 * Published IGs ship the snapshot too, but a profile that carries only a differential must have one
 * generated, walk the `baseDefinition` chain to the base resource's snapshot, then overlay the
 * differential element by element.
 *
 * The merge is by element **id** (which encodes slice membership as `path:sliceName`): a differential
 * element whose id matches a base element **tightens** it (cardinality, `mustSupport`, `fixed` /
 * `pattern`, `binding`, `slicing`, `type`); a differential element with no match, a **slice**, or a
 * newly-constrained descendant, is **inserted** next to the element it belongs under. The base is
 * resolved through a caller-supplied {@link BaseResolver}: **no StructureDefinition content is
 * bundled**, so the caller provides the base resource's definition (a base R4 SD carries a full
 * snapshot, so the recursion bottoms out there).
 *
 * **Known limitation (deferred):** re-slicing and deep re-parenting of a slice's descendant elements
 * are not modeled, slice *membership* is resolved from the slice element and any descendant
 * `fixed`/`pattern` constraints, a re-slice's included (see {@link ./slicing.js}), which covers the
 * US Core slice shapes, but a profile that re-slices an inherited slice is out of scope here, and
 * it is not reported `FHIR_PROFILE_SLICE_UNCHECKED`.
 *
 * @packageDocumentation
 */

import { FHIR_PROFILE_ERROR_CODES, type FhirProfileErrorCode } from "./errors.js";
import type {
  ElementConstraint,
  ElementDefinition,
  StructureDefinition,
} from "./structure-definition.js";

/** A resolver from a canonical URL to a loaded {@link StructureDefinition} (for `baseDefinition`). */
export type BaseResolver = (canonicalUrl: string) => StructureDefinition | undefined;

/**
 * Thrown when a snapshot cannot be generated: an unresolvable `baseDefinition`, or a `baseDefinition`
 * cycle. The message is value-free (canonical URLs and structural facts only, never instance data).
 *
 * @example
 * ```ts
 * import { FhirProfileError, generateSnapshot } from "@cosyte/fhir";
 * try {
 *   generateSnapshot(differentialOnlyProfile, () => undefined);
 * } catch (e) {
 *   if (e instanceof FhirProfileError) console.error(e.message);
 * }
 * ```
 */
export class FhirProfileError extends Error {
  /** Why snapshot generation failed. */
  public readonly code: FhirProfileErrorCode;

  /**
   * @param code - Why snapshot generation failed.
   * @param message - A value-free description of it.
   */
  public constructor(code: FhirProfileErrorCode, message: string) {
    super(message);
    this.name = "FhirProfileError";
    this.code = code;
  }
}

/** Overlay a differential element's stated constraints onto a base element (id/path preserved). */
function mergeElement(base: ElementDefinition, diff: ElementDefinition): ElementDefinition {
  const merged: { -readonly [K in keyof ElementDefinition]: ElementDefinition[K] } = { ...base };
  // `min` takes the TIGHTER of the two lower bounds, never simply the differential's, and never
  // above the element's own upper bound. A profile derives by *constraining* (profiling.html): its
  // `min` may raise the inherited one and may not lower it, so a differential stating a smaller
  // bound is an invalid profile rather than a relaxation to honor. Overlaying it verbatim retires a
  // `FHIR_CARDINALITY_MIN` the base element earned, silently and with `valid` moving `false` to `true`,
  // which is the one direction this library refuses to move in. Taking the maximum is lenient on the
  // malformed profile (it is not refused, there being no channel here to report it on) and fail-safe
  // on the instance. It is also what keeps every widening of the `min` READ additive: a newly-read
  // bound can only raise what the snapshot already carried, whatever wire format spelled it.
  //
  // Deliberately NOT guarded here, and that stays true now the downstream loss is closed. Where a
  // profile is contradictory (the base element required, the differential forbidding it with
  // `0..0`) the tightening composes the two rules into an UNSATISFIABLE `min 1` beside `max 0`.
  // That is a true statement about a contradictory profile and every instance draws a finding from
  // it. A clamp against `max` was tried HERE and REVERTED: it lowered the enforced bound below the
  // inherited one whenever the differential's own `max` sat under it, which is worse and reaches
  // ordinary profile mistakes rather than only contradictory ones. What was lost was downstream:
  // `resolveSlices` read the descendant's cardinality as an existence expectation and resolved the
  // contradiction toward *present*, dropping two slice findings beneath an `exists` discriminator.
  // That is fixed where it happened, by recording the contradiction as unsatisfiable instead of
  // picking a side (`unsatisfiableExists` in `./slicing.js`), so this composition is left composing.
  //
  // `max` is deliberately NOT given the mirror treatment: no read feeding it moved, so tightening it
  // would be a separate change to the JSON path. It is characterized by a test.
  if (diff.min !== undefined) merged.min = Math.max(base.min ?? 0, diff.min);
  if (diff.max !== undefined) merged.max = diff.max;
  if (diff.mustSupport !== undefined) merged.mustSupport = diff.mustSupport;
  if (diff.slicing !== undefined) merged.slicing = diff.slicing;
  if (diff.type !== undefined) merged.type = diff.type;
  if (diff.fixed !== undefined) merged.fixed = diff.fixed;
  if (diff.pattern !== undefined) merged.pattern = diff.pattern;
  if (diff.binding !== undefined) merged.binding = diff.binding;
  if (diff.sliceName !== undefined) merged.sliceName = diff.sliceName;
  // A profile may only shorten `maxLength`, so the tighter of the two stands, as `min` does.
  if (diff.maxLength !== undefined)
    merged.maxLength = Math.min(base.maxLength ?? diff.maxLength, diff.maxLength);
  if (diff.minValue !== undefined) merged.minValue = diff.minValue;
  if (diff.maxValue !== undefined) merged.maxValue = diff.maxValue;
  // What neither model reads is kept from both: the differential adds to what the base states.
  if (diff.unmodeled !== undefined)
    merged.unmodeled = [...new Set([...(base.unmodeled ?? []), ...diff.unmodeled])];
  // Invariants are *additive* down the derivation chain (profiling.html): a profile adds constraints
  // to those it inherits. Accumulate by key, letting a same-key differential constraint win.
  if (diff.constraint !== undefined) {
    const byKey = new Map<string, ElementConstraint>();
    for (const c of base.constraint ?? []) byKey.set(c.key, c);
    for (const c of diff.constraint) byKey.set(c.key, c);
    merged.constraint = [...byKey.values()];
  }
  return merged;
}

/** Where to insert a new (unmatched) differential element so it sits with its path group / parent. */
function insertionIndexFor(result: readonly ElementDefinition[], diff: ElementDefinition): number {
  const after = (predicate: (e: ElementDefinition) => boolean): number => {
    let anchor = -1;
    result.forEach((e, i) => {
      if (predicate(e)) anchor = i;
    });
    return anchor;
  };
  // After the last element that shares the new element's path (its base element + any prior slices).
  let anchor = after((e) => e.path === diff.path || e.path.startsWith(`${diff.path}.`));
  if (anchor >= 0) return anchor + 1;
  // Otherwise after the parent element group.
  const dot = diff.path.lastIndexOf(".");
  if (dot > 0) {
    const parent = diff.path.slice(0, dot);
    anchor = after((e) => e.path === parent || e.path.startsWith(`${parent}.`));
    if (anchor >= 0) return anchor + 1;
  }
  return result.length;
}

/** The base snapshot for a profile: its own snapshot, or recursively generated from its base. */
function baseSnapshot(
  profile: StructureDefinition,
  resolve: BaseResolver,
  seen: ReadonlySet<string>,
): readonly ElementDefinition[] {
  /* v8 ignore next -- unreachable: generateSnapshot() returns a carried snapshot before calling this */
  if (profile.snapshot !== undefined) return profile.snapshot;
  if (profile.baseDefinition === undefined) {
    // A specialization root with only a differential (no base): its differential is the whole surface.
    return profile.differential ?? [];
  }
  const base = resolve(profile.baseDefinition);
  if (base === undefined) {
    throw new FhirProfileError(
      FHIR_PROFILE_ERROR_CODES.FHIR_PROFILE_BASE_UNRESOLVED,
      `cannot generate snapshot for ${profile.url}: base definition is not resolvable`,
    );
  }
  if (seen.has(base.url)) {
    throw new FhirProfileError(
      FHIR_PROFILE_ERROR_CODES.FHIR_PROFILE_BASE_CYCLE,
      `baseDefinition cycle detected at ${base.url}`,
    );
  }
  return generateSnapshot(base, resolve, new Set([...seen, profile.url]));
}

/**
 * Generate the snapshot element list for a profile: the base resource's snapshot with the profile's
 * differential overlaid. When the profile already carries a snapshot it is returned as-is.
 *
 * @param profile - The profile (or base resource) StructureDefinition.
 * @param resolve - Resolver for `baseDefinition` canonical URLs (a base R4 SD carries its own snapshot).
 * @param seen - Internal cycle guard; omit at the top level.
 * @returns The flattened, constraint-applied element list.
 * @throws {FhirProfileError} when the base cannot be resolved, or a `baseDefinition` cycle is found.
 * @example
 * ```ts
 * import { generateSnapshot } from "@cosyte/fhir";
 * // base carries a snapshot; profile carries only a differential tightening one element:
 * const snapshot = generateSnapshot(profile, (url) => (url === base.url ? base : undefined));
 * ```
 */
export function generateSnapshot(
  profile: StructureDefinition,
  resolve: BaseResolver,
  seen: ReadonlySet<string> = new Set(),
): ElementDefinition[] {
  if (profile.snapshot !== undefined) return [...profile.snapshot];

  const result: ElementDefinition[] = [...baseSnapshot(profile, resolve, seen)];
  for (const diff of profile.differential ?? []) {
    const idx = result.findIndex((e) => e.id === diff.id);
    if (idx >= 0) {
      result[idx] = mergeElement(result[idx] as ElementDefinition, diff);
    } else {
      result.splice(insertionIndexFor(result, diff), 0, diff);
    }
  }
  return result;
}

/**
 * The snapshot elements to validate against: the profile's own snapshot when present, else generated.
 * A convenience over {@link generateSnapshot} that does not require a resolver when the profile is
 * already snapshotted (the common case for a published IG profile).
 *
 * @param profile - The profile StructureDefinition.
 * @param resolve - A base resolver, needed only when the profile carries no snapshot.
 * @returns The snapshot element list.
 * @throws {FhirProfileError} when generation is required but no (or an insufficient) resolver is given.
 * @example
 * ```ts
 * import { snapshotElements } from "@cosyte/fhir";
 * const elements = snapshotElements(usCoreProfile); // uses the IG-supplied snapshot
 * ```
 */
export function snapshotElements(
  profile: StructureDefinition,
  resolve: BaseResolver = () => undefined,
): readonly ElementDefinition[] {
  if (profile.snapshot !== undefined) return profile.snapshot;
  return generateSnapshot(profile, resolve);
}
