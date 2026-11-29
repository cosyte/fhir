/**
 * The names this release changes keep their old names for one minor release, each the very same
 * value as the new one, so `instanceof` against an old class name still matches.
 */

import { describe, expect, it } from "vitest";

import * as fhir from "../src/index.js";

const RENAMED: readonly (readonly [keyof typeof fhir, keyof typeof fhir])[] = [
  ["RXNORM_SYSTEM", "RXNORM_URI"],
  ["ICD10CM_SYSTEM", "ICD10CM_URI"],
  ["ICD9CM_SYSTEM", "ICD9CM_URI"],
  ["CPT_SYSTEM", "CPT_URI"],
  ["NDC_SYSTEM", "NDC_URI"],
  ["CVX_SYSTEM", "CVX_URI"],
  ["LOINC_SYSTEM", "LOINC_URI"],
  ["UCUM_SYSTEM", "UCUM_URI"],
  ["OBSERVATION_CATEGORY_SYSTEM", "OBSERVATION_CATEGORY_URI"],
  ["SNOMED_SCT", "SNOMED_CT_URI"],
  ["ALLERGY_CLINICAL_SYSTEM", "ALLERGY_CLINICAL_URI"],
  ["ALLERGY_VERIFICATION_SYSTEM", "ALLERGY_VERIFICATION_URI"],
  ["CONDITION_CLINICAL_SYSTEM", "CONDITION_CLINICAL_URI"],
  ["CONDITION_VERIFICATION_SYSTEM", "CONDITION_VERIFICATION_URI"],
  ["CONDITION_CATEGORY_SYSTEM", "CONDITION_CATEGORY_URI"],
  ["CODE_SYSTEM_VERSION_RECORD_SYSTEM", "CODE_SYSTEM_VERSION_RECORD_URI"],
  ["defineProfile", "defineFhirProfile"],
  ["InvalidProfileError", "FhirInvalidProfileError"],
  ["UnsupportedFhirPathError", "FhirPathError"],
];

describe("renamed exports keep their old names for one minor release", () => {
  it.each(RENAMED)("%s is %s", (old, renamed) => {
    expect(fhir[old]).toBeDefined();
    expect(fhir[old]).toBe(fhir[renamed]);
  });

  it("names every code-system URI constant for what it holds", () => {
    expect(fhir.SNOMED_CT_URI).toBe("http://snomed.info/sct");
    expect(fhir.RXNORM_URI).toBe("http://www.nlm.nih.gov/research/umls/rxnorm");
  });

  it("matches an error thrown under the new class name with the old one", () => {
    let caught: unknown;
    try {
      fhir.defineFhirProfile({ url: "", type: "Patient" });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(fhir.InvalidProfileError);
    expect((caught as Error).name).toBe("FhirInvalidProfileError");
    expect(() => fhir.parseFhirPath("name.descendants(")).toThrow(fhir.UnsupportedFhirPathError);
  });
});
