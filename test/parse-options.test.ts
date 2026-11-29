import { describe, expect, it } from "vitest";

import {
  DEFAULT_MAX_DEPTH,
  FHIR_FATAL_CODES,
  FhirCodecError,
  FhirXmlError,
  FHIR_WARNING_CODES,
  parseResource,
  parseResourceXml,
  readRawJson,
  readRawXml,
  type FhirParseOptions,
} from "../src/index.js";
import { readJsonTapeWithin, releaseJsonTape } from "../src/codec/raw-json.js";

/** The error a call throws, or undefined when it returns. */
function thrown(call: () => unknown): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  return undefined;
}

/** A Patient whose `a` member nests `levels` objects deep, the innermost holding a number. */
function nestedJson(levels: number): string {
  return `{"resourceType":"Patient","a":${'{"a":'.repeat(levels - 1)}1${"}".repeat(levels - 1)}}`;
}

/** A Patient holding `levels` nested `<a>` elements under its root. */
function nestedXml(levels: number): string {
  return `<Patient xmlns="http://hl7.org/fhir">${"<a>".repeat(levels)}${"</a>".repeat(levels)}</Patient>`;
}

const DUPLICATE_JSON = '{"resourceType":"Patient","gender":"unknown","gender":"other"}';
const FOREIGN_XML =
  '<Patient xmlns="http://hl7.org/fhir"><v:x xmlns:v="urn:v" value="Synth-Q"/></Patient>';
const PRECISE_JSON = '{"resourceType":"Observation","valueQuantity":{"value":0.010}}';

describe("parse options: strict mode", () => {
  it("returns the warning in the default lenient read, and with strict off", () => {
    for (const options of [undefined, {}, { strict: false }] as const) {
      const issues = parseResource(DUPLICATE_JSON, options).warnings;
      expect(issues.map((issue) => issue.code)).toEqual([
        FHIR_WARNING_CODES.FHIR_DUPLICATE_PROPERTY,
      ]);
      const xml = parseResourceXml(FOREIGN_XML, options);
      expect(xml.warnings.map((issue) => issue.code)).toEqual([
        FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT,
      ]);
    }
  });

  it("throws FhirCodecError at the first JSON warning, with its code and location", () => {
    const error = thrown(() => parseResource(DUPLICATE_JSON, { strict: true }));
    expect(error).toBeInstanceOf(FhirCodecError);
    const codec = error as FhirCodecError;
    expect(codec.code).toBe(FHIR_WARNING_CODES.FHIR_DUPLICATE_PROPERTY);
    expect(codec.expression).toBe("Patient.gender");
    expect(codec.offset).toBeUndefined();
    expect(codec.message).toBe(
      "Strict mode: the read reported FHIR_DUPLICATE_PROPERTY at Patient.gender.",
    );
    expect(codec.message).not.toContain("other");
  });

  it("throws at the first of several warnings, in the order the read reported them", () => {
    const text =
      '{"resourceType":"Patient","active":true,"active":false,"gender":"unknown","gender":"other"}';
    expect(parseResource(text).warnings.map((issue) => issue.position.expression)).toEqual([
      "Patient.active",
      "Patient.gender",
    ]);
    const error = thrown(() => parseResource(text, { strict: true })) as FhirCodecError;
    expect(error.expression).toBe("Patient.active");
  });

  it("throws FhirCodecError at the first XML warning, with its code and location", () => {
    const error = thrown(() => parseResourceXml(FOREIGN_XML, { strict: true }));
    expect(error).toBeInstanceOf(FhirCodecError);
    const codec = error as FhirCodecError;
    expect(codec.code).toBe(FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT);
    expect(codec.expression).toBe("Patient.<withheld>");
    expect(codec.message).not.toContain("Synth-Q");
  });

  it("returns the decimal precision warning in strict mode, since it reports a spec-clean number", () => {
    const issues = parseResource(PRECISE_JSON, { strict: true }).warnings;
    expect(issues.map((issue) => issue.code)).toEqual([
      FHIR_WARNING_CODES.FHIR_DECIMAL_PRECISION_AT_RISK,
    ]);
  });

  it("throws at a warning that follows the decimal precision warning", () => {
    const text =
      '{"resourceType":"Observation","valueQuantity":{"value":0.010},"status":"final","status":"final"}';
    expect(parseResource(text).warnings.map((issue) => issue.code)).toEqual([
      FHIR_WARNING_CODES.FHIR_DECIMAL_PRECISION_AT_RISK,
      FHIR_WARNING_CODES.FHIR_DUPLICATE_PROPERTY,
    ]);
    const error = thrown(() => parseResource(text, { strict: true })) as FhirCodecError;
    expect(error.code).toBe(FHIR_WARNING_CODES.FHIR_DUPLICATE_PROPERTY);
    expect(error.expression).toBe("Observation.status");
  });

  it("reads a clean document in strict mode exactly as the lenient read does", () => {
    const text = '{"resourceType":"Patient","active":true}';
    expect(parseResource(text, { strict: true })).toEqual(parseResource(text));
    const xml = '<Patient xmlns="http://hl7.org/fhir"><active value="true"/></Patient>';
    expect(parseResourceXml(xml, { strict: true })).toEqual(parseResourceXml(xml));
  });

  it("applies to a tree as it does to text", () => {
    const error = thrown(() => parseResource(readRawJson(DUPLICATE_JSON), { strict: true }));
    expect((error as FhirCodecError).code).toBe(FHIR_WARNING_CODES.FHIR_DUPLICATE_PROPERTY);
    const xmlError = thrown(() => parseResourceXml(readRawXml(FOREIGN_XML), { strict: true }));
    expect((xmlError as FhirCodecError).code).toBe(FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT);
  });
});

describe("parse options: limits only tighten", () => {
  it("defaults the depth bound to 256", () => {
    expect(DEFAULT_MAX_DEPTH).toBe(256);
  });

  it("reads JSON nested exactly to a tighter bound, and refuses one level more", () => {
    expect(parseResource(nestedJson(3), { limits: { maxDepth: 3 } }).warnings).toEqual([]);
    const error = thrown(() => parseResource(nestedJson(4), { limits: { maxDepth: 3 } }));
    expect(error).toBeInstanceOf(FhirCodecError);
    expect((error as FhirCodecError).code).toBe(FHIR_FATAL_CODES.FHIR_MAX_DEPTH_EXCEEDED);
    expect((error as FhirCodecError).message).toContain("(3)");
  });

  it("reads JSON at the default bound when no limit is given, and refuses past it", () => {
    expect(parseResource(nestedJson(DEFAULT_MAX_DEPTH)).warnings).toEqual([]);
    expect(parseResource(nestedJson(DEFAULT_MAX_DEPTH), { limits: {} }).warnings).toEqual([]);
    const error = thrown(() => parseResource(nestedJson(DEFAULT_MAX_DEPTH + 1))) as FhirCodecError;
    expect(error.code).toBe(FHIR_FATAL_CODES.FHIR_MAX_DEPTH_EXCEEDED);
    expect(error.message).toContain("(256)");
  });

  it("reads XML nested exactly to a tighter bound, and refuses one level more", () => {
    expect(parseResourceXml(nestedXml(2), { limits: { maxDepth: 3 } })).toBeDefined();
    const error = thrown(() => parseResourceXml(nestedXml(3), { limits: { maxDepth: 3 } }));
    expect(error).toBeInstanceOf(FhirXmlError);
    expect((error as FhirXmlError).code).toBe(FHIR_FATAL_CODES.FHIR_MAX_DEPTH_EXCEEDED);
    expect((error as FhirXmlError).message).toContain("(3)");
  });

  it("reads XML at the default bound when no limit is given, and refuses past it", () => {
    expect(parseResourceXml(nestedXml(DEFAULT_MAX_DEPTH - 1))).toBeDefined();
    const error = thrown(() => parseResourceXml(nestedXml(DEFAULT_MAX_DEPTH))) as FhirXmlError;
    expect(error.code).toBe(FHIR_FATAL_CODES.FHIR_MAX_DEPTH_EXCEEDED);
    expect(error.message).toContain("(256)");
  });

  it("accepts every whole number from 1 to the default", () => {
    for (const maxDepth of [1, 2, DEFAULT_MAX_DEPTH - 1, DEFAULT_MAX_DEPTH]) {
      const options: FhirParseOptions = { limits: { maxDepth } };
      expect(parseResource('{"resourceType":"Patient"}', options).warnings).toEqual([]);
      expect(parseResourceXml('<Patient xmlns="http://hl7.org/fhir"/>', options).warnings).toEqual(
        [],
      );
    }
  });

  it("refuses a limit that would raise the bound or is not a whole number of at least 1", () => {
    const bad: unknown[] = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 257, 1e6, "3", null];
    for (const maxDepth of bad) {
      const options = { limits: { maxDepth } } as unknown as FhirParseOptions;
      for (const call of [
        () => parseResource('{"resourceType":"Patient"}', options),
        () => parseResourceXml('<Patient xmlns="http://hl7.org/fhir"/>', options),
        () => parseResource(readRawJson('{"resourceType":"Patient"}'), options),
      ]) {
        const error = thrown(call);
        expect(error, String(maxDepth)).toBeInstanceOf(FhirCodecError);
        expect((error as FhirCodecError).code).toBe(FHIR_FATAL_CODES.FHIR_INVALID_OPTIONS);
        expect((error as FhirCodecError).message).toBe(
          "limits.maxDepth must be a whole number from 1 to 256; a limit only tightens.",
        );
      }
    }
  });
});

describe("the bounded JSON tape a read with options takes", () => {
  it("takes the reused tape when it is free, as the read without options always did", () => {
    const tape = readJsonTapeWithin('{"resourceType":"Patient"}', DEFAULT_MAX_DEPTH);
    try {
      expect(tape.borrowed).toBe(true);
      // While it is held, a second read takes a tape of its own.
      const second = readJsonTapeWithin('{"resourceType":"Patient"}', DEFAULT_MAX_DEPTH);
      expect(second.borrowed).toBe(false);
      releaseJsonTape(second);
    } finally {
      releaseJsonTape(tape);
    }
  });
});
