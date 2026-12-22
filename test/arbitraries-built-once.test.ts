/**
 * When the `@cosyte/fhir/arbitraries` generators are built: a resource type's generator the first
 * time an arbitrary draws the type, once, and apart from every other arbitrary's. A file of its own,
 * because it counts through a mock of `fast-check`. That what they draw does not depend on it is
 * held in `test/arbitraries.test.ts`.
 */

import fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { RESOURCE_TYPES, bundle, resource, resourceJson } from "../src/arbitraries/index.js";

/**
 * Counts calls of `fc.stringMatching`, which a type's generator makes once, for its `id`, and of
 * `fc.record` for a primitive's metadata, the one record of an `id` and an `extension`.
 */
const count = vi.hoisted(() => ({ built: 0, metadata: 0 }));

vi.mock("fast-check", async (importOriginal) => {
  const actual = (await importOriginal<{ default: typeof fc }>()).default;
  const stringMatching: typeof fc.stringMatching = (...args) => {
    count.built += 1;
    return actual.stringMatching(...args);
  };
  const record = (
    model: Readonly<Record<string, fc.Arbitrary<unknown>>>,
    constraints?: { requiredKeys?: [] },
  ): unknown => {
    if (Object.keys(model).join() === "id,extension") count.metadata += 1;
    return actual.record(model, constraints ?? {});
  };
  return { ...actual, default: { ...actual, record, stringMatching } };
});

const LEAN = { extensions: false, narrative: false, maxRepeats: 1 } as const;

/** Draw enough documents to reach every type. */
const drawAll = (arb: fc.Arbitrary<unknown>): void => {
  fc.sample(arb, { seed: 20261110, numRuns: 150 });
};

describe("a resource type's generator", () => {
  beforeEach(() => {
    count.built = 0;
    count.metadata = 0;
  });

  afterEach(() => {
    fc.resetConfigureGlobal();
  });

  it.each([
    ["resource", () => resource(LEAN)],
    ["bundle", () => bundle(LEAN)],
  ] as const)("is built by %s when the type is first drawn, and once", (_, make) => {
    const arb: fc.Arbitrary<unknown> = make();
    expect(count.built).toBe(0);
    drawAll(arb);
    expect(count.built).toBe(RESOURCE_TYPES.length);
    drawAll(arb);
    expect(count.built).toBe(RESOURCE_TYPES.length);
  });

  it("belongs to one arbitrary, so two with the same options share nothing", () => {
    const options = { ...LEAN, types: ["Patient"] } as const;
    drawAll(resourceJson(options));
    expect(count.built).toBe(1);
    drawAll(resourceJson(options));
    expect(count.built).toBe(2);
  });

  it("shares one metadata generator among an arbitrary's primitives, and with no other's", () => {
    const options = { ...LEAN, extensions: true } as const;
    drawAll(resourceJson(options));
    expect(count.metadata).toBe(1);
    drawAll(resourceJson(options));
    expect(count.metadata).toBe(2);
  });

  it("is built again when fast-check's global settings change, so no earlier draw shows", () => {
    const options = { types: ["Patient"], maxRepeats: 2 } as const;
    const [drawn, undrawn] = [resourceJson(options), resourceJson(options)];
    const draw = (arb: fc.Arbitrary<string>): string[] => fc.sample(arb, { seed: 3, numRuns: 20 });
    const before = draw(drawn);
    expect([count.built, count.metadata]).toEqual([1, 1]);

    fc.configureGlobal({ baseSize: "xsmall", defaultSizeToMaxWhenMaxSpecified: false });
    const after = draw(drawn);
    expect([count.built, count.metadata]).toEqual([2, 2]);
    expect(after).not.toEqual(before);
    expect(after).toEqual(draw(undrawn));

    fc.resetConfigureGlobal();
    expect(draw(drawn)).toEqual(before);
  });
});
