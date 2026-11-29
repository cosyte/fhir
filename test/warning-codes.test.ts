import { describe, expect, it } from "vitest";

import {
  FATAL_CODES,
  ISSUE_CODES,
  decimalPrecisionAtRisk,
  parseResource,
  unknownProperty,
} from "../src/index.js";

/**
 * The public issue/fatal code registries are a stable contract, a rename is a breaking change
 * (`validation-codes.test.ts` snapshots the validation set). This suite pins the parse codes so an accidental
 * rename fails loudly.
 */
describe("issue & fatal code registries (stable public contract)", () => {
  it("pins the issue codes (the JSON reader's, the XML reader's code, and DUPLICATE_PROPERTY)", () => {
    expect(ISSUE_CODES).toEqual({
      DECIMAL_PRECISION_AT_RISK: "DECIMAL_PRECISION_AT_RISK",
      UNKNOWN_PROPERTY: "UNKNOWN_PROPERTY",
      UNEXPECTED_XML_CONTENT: "UNEXPECTED_XML_CONTENT",
      DUPLICATE_PROPERTY: "DUPLICATE_PROPERTY",
      NESTED_ARRAY: "NESTED_ARRAY",
      MISPLACED_PRIMITIVE_EXTENSION: "MISPLACED_PRIMITIVE_EXTENSION",
      MIXED_XML_SPELLING: "MIXED_XML_SPELLING",
      UNDEFINED_JSON_NULL: "UNDEFINED_JSON_NULL",
    });
  });

  it("adding the null code moved no existing case off the code it already drew", () => {
    // A widening that reroutes a case onto a new code silently breaks every consumer predicate
    // written against the old one. These are the two positions a `null` already reported at, and
    // both must still report exactly what they always did.
    const beside = parseResource('{"resourceType":"Patient","identifier":[{"system":"s"},null]}');
    expect(beside.warnings).toEqual([
      {
        code: "UNKNOWN_PROPERTY",
        message: expect.any(String) as string,
        position: { expression: "Patient.identifier[1]" },
      },
    ]);
    const inExtension = parseResource(
      '{"resourceType":"Patient","active":true,"_active":{"extension":[null]}}',
    );
    expect(inExtension.warnings).toEqual([
      {
        code: "UNKNOWN_PROPERTY",
        message: expect.any(String) as string,
        position: { expression: "Patient.active.extension[0]" },
      },
    ]);
  });

  it("pins the fatal codes (the parse refusals and the depth-bound DoS guard)", () => {
    expect(FATAL_CODES).toEqual({
      MALFORMED_JSON: "MALFORMED_JSON",
      PRIMITIVE_EXTENSION_MISALIGNED: "PRIMITIVE_EXTENSION_MISALIGNED",
      MAX_DEPTH_EXCEEDED: "MAX_DEPTH_EXCEEDED",
      INVALID_OPTIONS: "INVALID_OPTIONS",
    });
  });

  it("factory functions build value-free issues at the given expression", () => {
    expect(decimalPrecisionAtRisk("Observation.value")).toEqual({
      code: "DECIMAL_PRECISION_AT_RISK",
      severity: "information",
      expression: "Observation.value",
    });
    expect(unknownProperty("Patient.wibble")).toEqual({
      code: "UNKNOWN_PROPERTY",
      severity: "warning",
      expression: "Patient.wibble",
    });
  });

  it("a warning carries its code's fixed message and a position, and no severity", () => {
    const { warnings } = parseResource(
      '{"resourceType":"Observation","v":0.010,"a":1,"_a":{"nope":1}}',
    );
    const precision = warnings.find((w) => w.code === ISSUE_CODES.DECIMAL_PRECISION_AT_RISK);
    const unknown = warnings.find((w) => w.code === ISSUE_CODES.UNKNOWN_PROPERTY);
    expect(precision).toEqual({
      code: ISSUE_CODES.DECIMAL_PRECISION_AT_RISK,
      message:
        "A number here would lose precision as a JavaScript number; it was kept exactly as written.",
      position: { expression: "Observation.v" },
    });
    expect(Object.keys(unknown ?? {}).sort()).toEqual(["code", "message", "position"]);
  });
});
