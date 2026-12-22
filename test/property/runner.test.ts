/**
 * How a property here takes its depth and seed (`../_property-run.ts`): a property's own count and
 * seed, with `COSYTE_PROPERTY_RUNS`, `COSYTE_PROPERTY_SEED` and `COSYTE_PROPERTY_PATH` over both,
 * the values it refuses, a property divided over several tests, and a budget that scales with the depth. The runner itself is the shared
 * one in `@cosyte/test-utils`, tested there.
 */

import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { MS_PER_CASE, propertyParts, propertyRun, propertyTimeout } from "../_property-run.js";

describe("propertyRun", () => {
  it("runs a property's own count and seed, and the environment over both", () => {
    expect(propertyRun({ numRuns: 7, seed: 3 }, {})).toEqual({ numRuns: 7, seed: 3 });
    expect(propertyRun({}, {})).toEqual({ numRuns: 100 });
    expect(
      propertyRun(
        { numRuns: 7, seed: 3 },
        { COSYTE_PROPERTY_RUNS: "10000", COSYTE_PROPERTY_SEED: "-9" },
      ),
    ).toEqual({ numRuns: 10000, seed: -9 });
  });

  it("stops a replay at the case its path names", () => {
    expect(
      propertyRun({ numRuns: 7 }, { COSYTE_PROPERTY_SEED: "5", COSYTE_PROPERTY_PATH: "3:0:1" }),
    ).toEqual({ numRuns: 7, seed: 5, path: "3:0:1", endOnFailure: true });
  });

  it("refuses a malformed value rather than running the property's own count", () => {
    expect(() => propertyRun({ numRuns: 7 }, { COSYTE_PROPERTY_RUNS: "10k" })).toThrow(RangeError);
    expect(() => propertyRun({ numRuns: 7 }, { COSYTE_PROPERTY_PATH: "1:2" })).toThrow(
      /needs its seed/u,
    );
  });

  it("replays through fc.assert the case a failure printed, already shrunk", () => {
    const failing = fc.property(fc.nat(), (n) => n < 50);
    const first = fc.check(failing, propertyRun({ numRuns: 100, seed: 1 }, {}));
    expect(first.failed).toBe(true);
    const replay = fc.check(
      failing,
      propertyRun(
        {},
        {
          COSYTE_PROPERTY_SEED: String(first.seed),
          COSYTE_PROPERTY_PATH: first.counterexamplePath ?? "",
        },
      ),
    );
    expect(replay.failed).toBe(true);
    expect(replay.numRuns).toBe(1);
    expect(replay.counterexample).toEqual([50]);
  });
});

describe("propertyParts", () => {
  /** Every value a run of these options draws, in order. */
  const drawn = (options: Parameters<typeof propertyRun>[0]): string[] => {
    const values: string[] = [];
    fc.assert(
      fc.property(fc.string(), (value) => {
        values.push(value);
      }),
      propertyRun(options, {}),
    );
    return values;
  };

  it("runs, over the parts of a seeded property, the cases one run from the seed does", () => {
    const own = { numRuns: 100, seed: 7 };
    const parts = propertyParts(own, 3, {});
    expect(parts.map((part) => part.cases)).toEqual([
      "cases 1 to 33",
      "cases 34 to 66",
      "cases 67 to 100",
    ]);
    const whole = drawn(own);
    expect(whole).toHaveLength(100);
    expect(parts.flatMap(drawn)).toEqual(whole);
  });

  it("divides the count of a property with no seed, and gives a part no path", () => {
    expect(propertyParts({}, 2, {})).toEqual([
      { numRuns: 50, cases: "cases 1 to 50" },
      { numRuns: 50, cases: "cases 51 to 100" },
    ]);
  });

  it("shrinks a failure in a later part, and names it as the whole run does", () => {
    const failing = fc.property(fc.nat(), (n) => n < 2 ** 30);
    const reds = (options: Parameters<typeof propertyRun>[0]): fc.RunDetails<[number]> =>
      fc.check(failing, propertyRun(options, {}));
    // The first failing case of this seed, from a run of all of them.
    const own = { numRuns: 100, seed: 11 };
    const whole = reds(own);
    expect(whole.failed).toBe(true);
    const at = Number(whole.counterexamplePath?.split(":")[0]);
    expect(at).toBeGreaterThan(0);
    // One case a part, so the failing case is alone in a part that starts past the first case.
    const part = reds(propertyParts(own, 100, {})[at] ?? {});
    expect(part.numShrinks).toBeGreaterThan(0);
    expect(part.counterexample).toEqual(whole.counterexample);
    expect(part.counterexamplePath).toBe(whole.counterexamplePath);
  });

  it("is one part, the whole property, when the environment names the run", () => {
    const own = { numRuns: 100, seed: 7 };
    for (const env of [
      { COSYTE_PROPERTY_RUNS: "10000" },
      { COSYTE_PROPERTY_SEED: "5" },
      { COSYTE_PROPERTY_SEED: "5", COSYTE_PROPERTY_PATH: "3:0:1" },
      { COSYTE_PROPERTY_SECONDS: "5" },
    ]) {
      const parts = propertyParts(own, 3, env);
      expect(parts).toHaveLength(1);
      expect(propertyRun(parts[0] ?? {}, env)).toEqual(propertyRun(own, env));
    }
  });
});

describe("propertyTimeout", () => {
  it("scales a test's budget with the depth", () => {
    expect(propertyTimeout({})).toBe(10_000);
    expect(propertyTimeout({ COSYTE_PROPERTY_RUNS: "10000" })).toBe(10_000 * MS_PER_CASE);
    expect(propertyTimeout({ COSYTE_PROPERTY_RUNS: "250" })).toBe(10_000);
  });
});
