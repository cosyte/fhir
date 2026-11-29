import { describe, expect, it } from "vitest";

import {
  FHIR_FATAL_CODES,
  FHIR_WARNING_CODES,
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
  it("pins the issue codes (the JSON reader's, the XML reader's code, and FHIR_DUPLICATE_PROPERTY)", () => {
    expect(FHIR_WARNING_CODES).toEqual({
      FHIR_DECIMAL_PRECISION_AT_RISK: "FHIR_DECIMAL_PRECISION_AT_RISK",
      FHIR_UNKNOWN_PROPERTY: "FHIR_UNKNOWN_PROPERTY",
      FHIR_UNEXPECTED_XML_CONTENT: "FHIR_UNEXPECTED_XML_CONTENT",
      FHIR_DUPLICATE_PROPERTY: "FHIR_DUPLICATE_PROPERTY",
      FHIR_NESTED_ARRAY: "FHIR_NESTED_ARRAY",
      FHIR_MISPLACED_PRIMITIVE_EXTENSION: "FHIR_MISPLACED_PRIMITIVE_EXTENSION",
      FHIR_MIXED_XML_SPELLING: "FHIR_MIXED_XML_SPELLING",
      FHIR_UNDEFINED_JSON_NULL: "FHIR_UNDEFINED_JSON_NULL",
    });
  });

  it("adding the null code moved no existing case off the code it already drew", () => {
    // A widening that reroutes a case onto a new code silently breaks every consumer predicate
    // written against the old one. These are the two positions a `null` already reported at, and
    // both must still report exactly what they always did.
    const beside = parseResource('{"resourceType":"Patient","identifier":[{"system":"s"},null]}');
    expect(beside.warnings).toEqual([
      {
        code: "FHIR_UNKNOWN_PROPERTY",
        message: expect.any(String) as string,
        position: { expression: "Patient.identifier[1]" },
      },
    ]);
    const inExtension = parseResource(
      '{"resourceType":"Patient","active":true,"_active":{"extension":[null]}}',
    );
    expect(inExtension.warnings).toEqual([
      {
        code: "FHIR_UNKNOWN_PROPERTY",
        message: expect.any(String) as string,
        position: { expression: "Patient.active.extension[0]" },
      },
    ]);
  });

  it("pins the fatal codes (the parse refusals and the depth-bound DoS guard)", () => {
    expect(FHIR_FATAL_CODES).toEqual({
      FHIR_MALFORMED_JSON: "FHIR_MALFORMED_JSON",
      FHIR_PRIMITIVE_EXTENSION_MISALIGNED: "FHIR_PRIMITIVE_EXTENSION_MISALIGNED",
      FHIR_MAX_DEPTH_EXCEEDED: "FHIR_MAX_DEPTH_EXCEEDED",
      FHIR_INVALID_OPTIONS: "FHIR_INVALID_OPTIONS",
      FHIR_MALFORMED_XML: "FHIR_MALFORMED_XML",
      FHIR_DTD_FORBIDDEN: "FHIR_DTD_FORBIDDEN",
      FHIR_UNDEFINED_ENTITY: "FHIR_UNDEFINED_ENTITY",
    });
  });

  it("factory functions build value-free issues at the given expression", () => {
    expect(decimalPrecisionAtRisk("Observation.value")).toEqual({
      code: "FHIR_DECIMAL_PRECISION_AT_RISK",
      severity: "information",
      expression: "Observation.value",
    });
    expect(unknownProperty("Patient.wibble")).toEqual({
      code: "FHIR_UNKNOWN_PROPERTY",
      severity: "warning",
      expression: "Patient.wibble",
    });
  });

  it("a warning carries its code's fixed message and a position, and no severity", () => {
    const { warnings } = parseResource(
      '{"resourceType":"Observation","v":0.010,"a":1,"_a":{"nope":1}}',
    );
    const precision = warnings.find(
      (w) => w.code === FHIR_WARNING_CODES.FHIR_DECIMAL_PRECISION_AT_RISK,
    );
    const unknown = warnings.find((w) => w.code === FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY);
    expect(precision).toEqual({
      code: FHIR_WARNING_CODES.FHIR_DECIMAL_PRECISION_AT_RISK,
      message:
        "A number here would lose precision as a JavaScript number; it was kept exactly as written.",
      position: { expression: "Observation.v" },
    });
    expect(Object.keys(unknown ?? {}).sort()).toEqual(["code", "message", "position"]);
  });
});
