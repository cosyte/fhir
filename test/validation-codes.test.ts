import { describe, expect, it } from "vitest";

import {
  diagnosticFor,
  CODE_SYSTEM_VERSION_RECORD_CODES,
  CODE_SYSTEM_VERSION_RECORD_SYSTEM,
  ISSUE_SEVERITIES,
  ISSUE_TYPES,
  PROFILE_UNCHECKED_CONSTRAINTS,
  SLICE_UNCHECKED_REASONS,
  FHIR_VALIDATION_CODES,
  validationIssue,
  type FhirValidationCode,
} from "../src/index.js";

/**
 * The validation vocabulary is a stable public contract, a rename is a breaking change
 * (the issue-code set is snapshotted here). These pin the exact registries so an accidental
 * rename fails loudly, and confirm every code has a value-free diagnostic and a correct IssueType.
 */
describe("validation code / severity / issue-type registries (stable public contract)", () => {
  it("pins the R4 issue-severity set (no R5 'success')", () => {
    expect(ISSUE_SEVERITIES).toEqual({
      FATAL: "fatal",
      ERROR: "error",
      WARNING: "warning",
      INFORMATION: "information",
    });
  });

  it("pins the IssueType subset (structural, safety, and bundle additions)", () => {
    expect(ISSUE_TYPES).toEqual({
      STRUCTURE: "structure",
      REQUIRED: "required",
      VALUE: "value",
      CODE_INVALID: "code-invalid",
      INVARIANT: "invariant",
      NOT_SUPPORTED: "not-supported",
      INFORMATIONAL: "informational",
      BUSINESS_RULE: "business-rule",
      NOT_FOUND: "not-found",
      SECURITY: "security",
    });
  });

  it("pins the validation codes (structural, safety, quantity, terminology, profile, and invariant)", () => {
    expect(FHIR_VALIDATION_CODES).toEqual({
      FHIR_UNKNOWN_ELEMENT: "FHIR_UNKNOWN_ELEMENT",
      FHIR_RESOURCE_TYPE_UNKNOWN: "FHIR_RESOURCE_TYPE_UNKNOWN",
      FHIR_RESOURCE_NOT_MODELED: "FHIR_RESOURCE_NOT_MODELED",
      FHIR_TYPE_MISMATCH: "FHIR_TYPE_MISMATCH",
      FHIR_CHOICE_AMBIGUOUS: "FHIR_CHOICE_AMBIGUOUS",
      FHIR_CARDINALITY_MIN: "FHIR_CARDINALITY_MIN",
      FHIR_CARDINALITY_MAX: "FHIR_CARDINALITY_MAX",
      FHIR_PRIMITIVE_INVALID: "FHIR_PRIMITIVE_INVALID",
      FHIR_CODE_INVALID: "FHIR_CODE_INVALID",
      FHIR_UNHANDLED_MODIFIER_EXTENSION: "FHIR_UNHANDLED_MODIFIER_EXTENSION",
      FHIR_DUPLICATE_PROPERTY: "FHIR_DUPLICATE_PROPERTY",
      FHIR_ARRAY_WRAPPED_SCALAR: "FHIR_ARRAY_WRAPPED_SCALAR",
      // AC-3: the stable code the value readout's own channel reports an ambiguously encoded
      // `Observation.value[x]` through, published here so a caller can switch on it.
      FHIR_ARRAY_WRAPPED_CHOICE: "FHIR_ARRAY_WRAPPED_CHOICE",
      FHIR_NESTED_ARRAY: "FHIR_NESTED_ARRAY",
      FHIR_DROPPED_ELEMENT_TEXT: "FHIR_DROPPED_ELEMENT_TEXT",
      FHIR_ABSENCE_MARKER_CONFLICT: "FHIR_ABSENCE_MARKER_CONFLICT",
      FHIR_ABSENCE_MARKER_UNREADABLE: "FHIR_ABSENCE_MARKER_UNREADABLE",
      FHIR_RETRACTED_RESOURCE: "FHIR_RETRACTED_RESOURCE",
      FHIR_INVARIANT_VIOLATED: "FHIR_INVARIANT_VIOLATED",
      FHIR_INVARIANT_UNCHECKED: "FHIR_INVARIANT_UNCHECKED",
      FHIR_UCUM_UNIT_UNRECOGNIZED: "FHIR_UCUM_UNIT_UNRECOGNIZED",
      FHIR_VITAL_SIGN_UNIT_NONCONFORMANT: "FHIR_VITAL_SIGN_UNIT_NONCONFORMANT",
      FHIR_VALUE_TYPE_UNEXPECTED: "FHIR_VALUE_TYPE_UNEXPECTED",
      FHIR_CODE_SYSTEM_UNKNOWN: "FHIR_CODE_SYSTEM_UNKNOWN",
      FHIR_CODE_SYSTEM_UNEXPECTED: "FHIR_CODE_SYSTEM_UNEXPECTED",
      FHIR_CODE_NOT_IN_VALUESET: "FHIR_CODE_NOT_IN_VALUESET",
      FHIR_PROFILE_SLICE_UNMATCHED: "FHIR_PROFILE_SLICE_UNMATCHED",
      FHIR_PROFILE_SLICE_UNCHECKED: "FHIR_PROFILE_SLICE_UNCHECKED",
      FHIR_PROFILE_SLICE_NO_SLICING: "FHIR_PROFILE_SLICE_NO_SLICING",
      FHIR_MUST_SUPPORT_ABSENT: "FHIR_MUST_SUPPORT_ABSENT",
      FHIR_PROFILE_VERSION_MISMATCH: "FHIR_PROFILE_VERSION_MISMATCH",
      FHIR_PROFILE_FIXED_MISMATCH: "FHIR_PROFILE_FIXED_MISMATCH",
      FHIR_PROFILE_PATTERN_MISMATCH: "FHIR_PROFILE_PATTERN_MISMATCH",
      FHIR_PROFILE_TYPE_MISMATCH: "FHIR_PROFILE_TYPE_MISMATCH",
      FHIR_PROFILE_REFERENCE_TARGET_MISMATCH: "FHIR_PROFILE_REFERENCE_TARGET_MISMATCH",
      FHIR_PROFILE_MAX_LENGTH: "FHIR_PROFILE_MAX_LENGTH",
      FHIR_PROFILE_MIN_VALUE: "FHIR_PROFILE_MIN_VALUE",
      FHIR_PROFILE_MAX_VALUE: "FHIR_PROFILE_MAX_VALUE",
      FHIR_PROFILE_CONSTRAINT_UNCHECKED: "FHIR_PROFILE_CONSTRAINT_UNCHECKED",
      FHIR_REFERENCE_UNRESOLVED: "FHIR_REFERENCE_UNRESOLVED",
      FHIR_CONTAINED_CYCLE: "FHIR_CONTAINED_CYCLE",
      FHIR_FULLURL_ID_MISMATCH: "FHIR_FULLURL_ID_MISMATCH",
      FHIR_CONTAINED_ID_DUPLICATE: "FHIR_CONTAINED_ID_DUPLICATE",
      FHIR_FULLURL_DUPLICATE: "FHIR_FULLURL_DUPLICATE",
      FHIR_NARRATIVE_UNREADABLE: "FHIR_NARRATIVE_UNREADABLE",
      FHIR_NARRATIVE_ROOT_INVALID: "FHIR_NARRATIVE_ROOT_INVALID",
      FHIR_NARRATIVE_ELEMENT_ILLEGAL: "FHIR_NARRATIVE_ELEMENT_ILLEGAL",
      FHIR_NARRATIVE_ATTRIBUTE_ILLEGAL: "FHIR_NARRATIVE_ATTRIBUTE_ILLEGAL",
      FHIR_NARRATIVE_ACTIVE_CONTENT: "FHIR_NARRATIVE_ACTIVE_CONTENT",
      FHIR_NARRATIVE_BLOCK_IN_PARAGRAPH: "FHIR_NARRATIVE_BLOCK_IN_PARAGRAPH",
      FHIR_NARRATIVE_EMPTY: "FHIR_NARRATIVE_EMPTY",
    });
  });

  it("gives every code a non-empty value-free diagnostic", () => {
    for (const code of Object.values(FHIR_VALIDATION_CODES) as FhirValidationCode[]) {
      expect(diagnosticFor(code)).toMatch(/\S/);
    }
  });

  it("maps codes to the correct R4 IssueType", () => {
    expect(validationIssue("FHIR_CARDINALITY_MIN", "error", "X.y").type).toBe("required");
    expect(validationIssue("FHIR_UNKNOWN_ELEMENT", "warning", "X.y").type).toBe("structure");
    expect(validationIssue("FHIR_CARDINALITY_MAX", "error", "X.y").type).toBe("structure");
    expect(validationIssue("FHIR_PRIMITIVE_INVALID", "error", "X.y").type).toBe("value");
    expect(validationIssue("FHIR_CODE_INVALID", "error", "X.y").type).toBe("code-invalid");
    expect(validationIssue("FHIR_RESOURCE_NOT_MODELED", "information", "X").type).toBe(
      "informational",
    );
    expect(validationIssue("FHIR_UNHANDLED_MODIFIER_EXTENSION", "error", "X").type).toBe(
      "not-supported",
    );
    expect(validationIssue("FHIR_RETRACTED_RESOURCE", "information", "X").type).toBe(
      "informational",
    );
    expect(validationIssue("FHIR_INVARIANT_VIOLATED", "error", "X", "ait-1").type).toBe(
      "invariant",
    );
    expect(validationIssue("FHIR_INVARIANT_UNCHECKED", "information", "X", "us-core-1").type).toBe(
      "informational",
    );
    expect(validationIssue("FHIR_UCUM_UNIT_UNRECOGNIZED", "warning", "X").type).toBe("value");
    expect(validationIssue("FHIR_NARRATIVE_ACTIVE_CONTENT", "error", "X").type).toBe("security");
    expect(validationIssue("FHIR_NARRATIVE_ELEMENT_ILLEGAL", "error", "X").type).toBe("structure");
    expect(validationIssue("FHIR_NARRATIVE_EMPTY", "error", "X").type).toBe("invariant");
    expect(validationIssue("FHIR_VITAL_SIGN_UNIT_NONCONFORMANT", "error", "X").type).toBe(
      "code-invalid",
    );
    expect(validationIssue("FHIR_VALUE_TYPE_UNEXPECTED", "warning", "X").type).toBe("value");
    expect(validationIssue("FHIR_CODE_SYSTEM_UNKNOWN", "information", "X").type).toBe(
      "code-invalid",
    );
    expect(validationIssue("FHIR_CODE_SYSTEM_UNEXPECTED", "warning", "X").type).toBe(
      "code-invalid",
    );
    expect(validationIssue("FHIR_CODE_NOT_IN_VALUESET", "error", "X").type).toBe("code-invalid");
    expect(validationIssue("FHIR_PROFILE_SLICE_UNMATCHED", "error", "X").type).toBe("structure");
    expect(validationIssue("FHIR_PROFILE_SLICE_UNCHECKED", "information", "X").type).toBe(
      "informational",
    );
    expect(validationIssue("FHIR_PROFILE_SLICE_NO_SLICING", "information", "X").type).toBe(
      "informational",
    );
    expect(validationIssue("FHIR_MUST_SUPPORT_ABSENT", "information", "X").type).toBe(
      "informational",
    );
    expect(validationIssue("FHIR_PROFILE_VERSION_MISMATCH", "warning", "X").type).toBe(
      "business-rule",
    );
    expect(validationIssue("FHIR_PROFILE_FIXED_MISMATCH", "error", "X").type).toBe("value");
    expect(validationIssue("FHIR_PROFILE_PATTERN_MISMATCH", "error", "X").type).toBe("value");
    expect(validationIssue("FHIR_PROFILE_TYPE_MISMATCH", "error", "X").type).toBe("structure");
    expect(validationIssue("FHIR_PROFILE_REFERENCE_TARGET_MISMATCH", "error", "X").type).toBe(
      "structure",
    );
    expect(validationIssue("FHIR_PROFILE_MAX_LENGTH", "error", "X").type).toBe("value");
    expect(validationIssue("FHIR_PROFILE_MIN_VALUE", "error", "X").type).toBe("value");
    expect(validationIssue("FHIR_PROFILE_MAX_VALUE", "error", "X").type).toBe("value");
    expect(validationIssue("FHIR_PROFILE_CONSTRAINT_UNCHECKED", "information", "X").type).toBe(
      "informational",
    );
    expect(validationIssue("FHIR_REFERENCE_UNRESOLVED", "warning", "X").type).toBe("not-found");
    expect(validationIssue("FHIR_CONTAINED_CYCLE", "error", "X").type).toBe("structure");
    expect(validationIssue("FHIR_CONTAINED_ID_DUPLICATE", "error", "X").type).toBe("structure");
    expect(validationIssue("FHIR_FULLURL_DUPLICATE", "error", "X").type).toBe("invariant");
    expect(validationIssue("FHIR_NESTED_ARRAY", "error", "X.y[0]").type).toBe("structure");
    expect(validationIssue("FHIR_FULLURL_ID_MISMATCH", "error", "X").type).toBe("business-rule");
    // A declared absence beside a value is a structural contradiction; a reason outside the
    // extension's own required-strength value set is an ordinary binding miss.
    expect(validationIssue("FHIR_ABSENCE_MARKER_CONFLICT", "error", "X.y").type).toBe("structure");
    expect(validationIssue("FHIR_ABSENCE_MARKER_UNREADABLE", "error", "X.y").type).toBe(
      "code-invalid",
    );
  });

  it("carries the constraint key only on an invariant finding, never elsewhere", () => {
    expect(validationIssue("FHIR_INVARIANT_VIOLATED", "error", "X", "obs-6").constraint).toBe(
      "obs-6",
    );
    expect(validationIssue("FHIR_CODE_INVALID", "error", "X.y").constraint).toBeUndefined();
  });

  it("pins the reasons a slicing is reported unchecked", () => {
    expect(SLICE_UNCHECKED_REASONS).toEqual({
      NO_DISCRIMINATOR: "no-discriminator",
      DISCRIMINATOR_UNSUPPORTED: "discriminator-unsupported",
      PROFILE_DISCRIMINATOR: "profile-discriminator",
      PATH_UNSUPPORTED: "path-unsupported",
      SLICE_UNCONSTRAINED: "slice-unconstrained",
      TYPE_UNDETERMINED: "type-undetermined",
      TARGET_UNRESOLVED: "target-unresolved",
      PROFILE_UNAVAILABLE: "profile-unavailable",
    });
    expect(validationIssue("FHIR_PROFILE_SLICE_UNCHECKED", "information", "X").sliceReason).toBe(
      undefined,
    );
    expect(
      validationIssue(
        "FHIR_PROFILE_SLICE_UNCHECKED",
        "information",
        "X",
        undefined,
        undefined,
        "no-discriminator",
      ).sliceReason,
    ).toBe("no-discriminator");
  });

  it("pins the kinds of profile constraint reported unchecked", () => {
    expect(PROFILE_UNCHECKED_CONSTRAINTS).toEqual({
      TYPE_PROFILE: "type-profile",
      TARGET_PROFILE: "target-profile",
      MAX_LENGTH: "max-length",
      VALUE_RANGE: "value-range",
      BINDING: "binding",
      SLICE_ORDER: "slice-order",
      SLICE_INVARIANT: "slice-invariant",
      PRIMITIVE_INVARIANT: "primitive-invariant",
      UNREAD: "unread",
    });
    const bare = validationIssue("FHIR_PROFILE_CONSTRAINT_UNCHECKED", "information", "X");
    expect(bare).toEqual({
      code: "FHIR_PROFILE_CONSTRAINT_UNCHECKED",
      severity: "information",
      type: "informational",
      expression: "X",
    });
    const kinded = validationIssue(
      "FHIR_PROFILE_CONSTRAINT_UNCHECKED",
      "information",
      "X",
      undefined,
      undefined,
      undefined,
      "binding",
    );
    expect(kinded).toEqual({ ...bare, uncheckedConstraint: "binding" });
    expect(
      validationIssue(
        "FHIR_PROFILE_SLICE_UNCHECKED",
        "information",
        "X",
        undefined,
        undefined,
        "no-discriminator",
      ),
    ).not.toHaveProperty("uncheckedConstraint");
  });

  it("pins the code-system release record vocabulary and its canonical system", () => {
    // Declaring a code-system release added no FHIR_VALIDATION_CODES member (the snapshot above is
    // unchanged and still agrees with what the validator can emit). It DID add a wire vocabulary,
    // which reaches an OperationOutcome as `issue.details.coding`, so it is snapshotted here beside
    // the others rather than shipping as an undeclared part of the public contract.
    expect(CODE_SYSTEM_VERSION_RECORD_CODES).toEqual({
      DECLARED: "declared",
      UNDECLARED: "undeclared",
    });
    expect(CODE_SYSTEM_VERSION_RECORD_SYSTEM).toBe(
      "https://cosyte.com/fhir/CodeSystem/code-system-version-record",
    );
    // It is this library's own canonical, deliberately not a third-party code-system identity.
    expect(Object.values(FHIR_VALIDATION_CODES)).not.toContain(CODE_SYSTEM_VERSION_RECORD_SYSTEM);
  });

  it("carries the release record only where a service produced the finding, never elsewhere", () => {
    expect(
      validationIssue("FHIR_CODE_NOT_IN_VALUESET", "error", "X.y", undefined, {
        declared: true,
        version: "2.78",
      }).codeSystemVersion,
    ).toEqual({ declared: true, version: "2.78" });
    // Three distinguishable states: declared, declared-nothing, and no record at all.
    expect(
      validationIssue("FHIR_CODE_NOT_IN_VALUESET", "error", "X.y", undefined, { declared: false })
        .codeSystemVersion,
    ).toEqual({ declared: false });
    expect(validationIssue("FHIR_CODE_SYSTEM_UNEXPECTED", "warning", "X.y").codeSystemVersion).toBe(
      undefined,
    );
    // Adding it changes nothing else about the finding, and no diagnostic mentions a release.
    expect(
      validationIssue("FHIR_CODE_NOT_IN_VALUESET", "error", "X.y", undefined, { declared: false })
        .type,
    ).toBe("code-invalid");
    for (const code of Object.values(FHIR_VALIDATION_CODES) as FhirValidationCode[]) {
      expect(diagnosticFor(code)).not.toMatch(/2\.78|undeclared/i);
    }
  });
});
