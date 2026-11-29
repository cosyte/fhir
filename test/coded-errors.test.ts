/**
 * Everything the library throws is one of its own error classes carrying a code, a caller's
 * mistake included, and no error quotes the text handed to a value factory. Every value here is
 * synthetic.
 */

import { describe, expect, it } from "vitest";

import {
  assertSafeToSummarize,
  decimal,
  defineProfile,
  FHIR_FHIRPATH_ERROR_CODES,
  FHIR_PROFILE_ERROR_CODES,
  FHIR_SAFETY_ERROR_CODES,
  FHIR_VALUE_ERROR_CODES,
  FhirProfileError,
  FhirSafetyError,
  FhirValueError,
  generateSnapshot,
  integer64,
  InvalidProfileError,
  parseFhirPath,
  parseResource,
  UnsupportedFhirPathError,
} from "../src/index.js";

function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  throw new Error("expected a throw");
}

describe("value factories throw a coded FhirValueError that does not quote their input", () => {
  it.each([
    ["decimal", () => decimal("4111-SYN"), FHIR_VALUE_ERROR_CODES.FHIR_DECIMAL_INVALID],
    [
      "toBigInt",
      () => decimal("4111.5").toBigInt(),
      FHIR_VALUE_ERROR_CODES.FHIR_DECIMAL_NOT_INTEGER,
    ],
    ["integer64 grammar", () => integer64("4111.0"), FHIR_VALUE_ERROR_CODES.FHIR_INTEGER64_INVALID],
    [
      "integer64 range",
      () => integer64("41119223372036854775807"),
      FHIR_VALUE_ERROR_CODES.FHIR_INTEGER64_OUT_OF_RANGE,
    ],
  ] as const)("%s", (_, run, code) => {
    const error = thrown(run);
    expect(error).toBeInstanceOf(FhirValueError);
    if (!(error instanceof FhirValueError)) return;
    expect(error.code).toBe(code);
    expect(error.name).toBe("FhirValueError");
    expect(error.message).not.toContain("4111");
    expect(error.message.length).toBeGreaterThan(0);
  });

  it("is not a TypeError or a RangeError", () => {
    const error = thrown(() => decimal("x"));
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(RangeError);
  });
});

describe("the other errors carry a code from their registry", () => {
  it("InvalidProfileError carries FHIR_PROFILE_SPEC_INVALID", () => {
    const error = thrown(() => defineProfile({ url: "", type: "Patient" }));
    expect(error).toBeInstanceOf(InvalidProfileError);
    expect((error as InvalidProfileError).code).toBe(
      FHIR_PROFILE_ERROR_CODES.FHIR_PROFILE_SPEC_INVALID,
    );
  });

  it("FhirProfileError carries the reason snapshot generation failed", () => {
    const orphan = defineProfile({
      url: "http://example.org/StructureDefinition/syn-orphan",
      type: "Patient",
      baseDefinition: "http://example.org/StructureDefinition/syn-missing",
    });
    const unresolved = thrown(() => generateSnapshot(orphan, () => undefined));
    expect(unresolved).toBeInstanceOf(FhirProfileError);
    expect((unresolved as FhirProfileError).code).toBe(
      FHIR_PROFILE_ERROR_CODES.FHIR_PROFILE_BASE_UNRESOLVED,
    );
    const looped = defineProfile({
      url: "http://example.org/StructureDefinition/syn-loop",
      type: "Patient",
      baseDefinition: "http://example.org/StructureDefinition/syn-loop",
    });
    const cycle = thrown(() => generateSnapshot(looped, () => looped));
    expect((cycle as FhirProfileError).code).toBe(FHIR_PROFILE_ERROR_CODES.FHIR_PROFILE_BASE_CYCLE);
  });

  it("UnsupportedFhirPathError carries FHIR_FHIRPATH_UNSUPPORTED", () => {
    const error = thrown(() => parseFhirPath("name.descendants("));
    expect(error).toBeInstanceOf(UnsupportedFhirPathError);
    expect((error as UnsupportedFhirPathError).code).toBe(
      FHIR_FHIRPATH_ERROR_CODES.FHIR_FHIRPATH_UNSUPPORTED,
    );
  });

  it("FhirSafetyError carries FHIR_UNSAFE_TO_SUMMARIZE", () => {
    const resource = parseResource(
      '{"resourceType":"Patient","modifierExtension":[{"url":"http://example.org/syn-x"}]}',
    );
    const error = thrown(() => assertSafeToSummarize(resource));
    expect(error).toBeInstanceOf(FhirSafetyError);
    expect((error as FhirSafetyError).code).toBe(FHIR_SAFETY_ERROR_CODES.FHIR_UNSAFE_TO_SUMMARIZE);
  });
});
