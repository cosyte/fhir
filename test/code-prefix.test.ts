/**
 * Every code carries the `FHIR_` prefix, kept in one registry per family where the key equals the
 * value, and the old registry names stay for one minor release with their old keys mapping to the
 * new codes.
 */

import { describe, expect, it } from "vitest";

import {
  FATAL_CODES,
  FHIR_FATAL_CODES,
  FHIR_NDJSON_ERROR_CODES,
  FHIR_SERIALIZE_ERROR_CODES,
  FHIR_VALIDATION_CODES,
  FHIR_WARNING_CODES,
  ISSUE_CODES,
  NDJSON_ERROR_CODES,
  SERIALIZE_ERROR_CODES,
  VALIDATION_CODES,
  XML_FATAL_CODES,
} from "../src/index.js";

const REGISTRIES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  FHIR_WARNING_CODES,
  FHIR_FATAL_CODES,
  FHIR_SERIALIZE_ERROR_CODES,
  FHIR_VALIDATION_CODES,
  FHIR_NDJSON_ERROR_CODES,
};

describe("the prefixed registries", () => {
  it.each(Object.entries(REGISTRIES))(
    "%s: every key equals its value and is FHIR_ UPPER_SNAKE",
    (_, registry) => {
      for (const [key, value] of Object.entries(registry)) {
        expect(value).toBe(key);
        expect(value).toMatch(/^FHIR_[A-Z0-9]+(?:_[A-Z0-9]+)*$/);
      }
    },
  );

  it("shares a code between registries only where two stages report one observation", () => {
    const all = Object.values(REGISTRIES).flatMap((registry) => Object.values(registry));
    const shared = [...new Set(all.filter((code, i) => all.indexOf(code) !== i))].sort();
    // The reader warns, the validator reports and the writer refuses over the same shape.
    expect(shared).toEqual([
      "FHIR_DROPPED_ELEMENT_TEXT",
      "FHIR_DUPLICATE_PROPERTY",
      "FHIR_NESTED_ARRAY",
    ]);
  });
});

describe("the old registry names, kept for one minor release", () => {
  const pairs: readonly (readonly [
    string,
    Readonly<Record<string, string>>,
    Readonly<Record<string, string>>,
    string,
  ])[] = [
    ["ISSUE_CODES", ISSUE_CODES, FHIR_WARNING_CODES, "FHIR_"],
    ["FATAL_CODES", FATAL_CODES, FHIR_FATAL_CODES, "FHIR_"],
    ["XML_FATAL_CODES", XML_FATAL_CODES, FHIR_FATAL_CODES, "FHIR_"],
    ["SERIALIZE_ERROR_CODES", SERIALIZE_ERROR_CODES, FHIR_SERIALIZE_ERROR_CODES, "FHIR_"],
    ["VALIDATION_CODES", VALIDATION_CODES, FHIR_VALIDATION_CODES, "FHIR_"],
    ["NDJSON_ERROR_CODES", NDJSON_ERROR_CODES, FHIR_NDJSON_ERROR_CODES, "FHIR_NDJSON_"],
  ];

  it.each(pairs)("%s maps each old key to the new, prefixed code", (_, old, registry, prefix) => {
    for (const [key, value] of Object.entries(old)) {
      expect(value).toBe(`${prefix}${key}`);
      expect(Object.values(registry)).toContain(value);
    }
  });

  it("covers every code under its old key, the two fatal sets together", () => {
    expect(Object.keys(ISSUE_CODES)).toHaveLength(Object.keys(FHIR_WARNING_CODES).length);
    expect(Object.keys(SERIALIZE_ERROR_CODES)).toHaveLength(
      Object.keys(FHIR_SERIALIZE_ERROR_CODES).length,
    );
    expect(Object.keys(VALIDATION_CODES)).toHaveLength(Object.keys(FHIR_VALIDATION_CODES).length);
    expect(Object.keys(NDJSON_ERROR_CODES)).toHaveLength(
      Object.keys(FHIR_NDJSON_ERROR_CODES).length,
    );
    const fatals = new Set([...Object.values(FATAL_CODES), ...Object.values(XML_FATAL_CODES)]);
    expect([...fatals].sort()).toEqual(Object.values(FHIR_FATAL_CODES).sort());
  });
});
