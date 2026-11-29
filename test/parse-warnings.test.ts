/**
 * A read returns the resource with its warnings on it.
 *
 * `parseResource` and `parseResourceXml` hand back the model's root node, and `warnings` on it is
 * frozen plain data: a code, the code's fixed message, and a position, with no severity field and
 * no value from the document. The old `resource` and `issues` fields stay for one minor release,
 * defined so that nothing that walks or compares the node sees them. Every value here is synthetic.
 */

import { describe, expect, it } from "vitest";

import {
  FHIR_WARNING_CODES,
  parseNdjsonLine,
  parseResource,
  parseResourceXml,
  serializeResource,
} from "../src/index.js";

const UNKNOWN = '{"resourceType":"Patient","active":true,"_active":"Synth-Q"}';
const FOREIGN_XML =
  '<Patient xmlns="http://hl7.org/fhir"><nickname xmlns="urn:vendor" value="Synth-Q"/></Patient>';

describe("the parsed resource carries its warnings", () => {
  it("is the model itself, with the warnings on it", () => {
    const resource = parseResource(UNKNOWN);
    expect(resource.kind).toBe("complex");
    expect(resource.properties.map((p) => p.name)).toEqual(["resourceType", "active"]);
    expect(resource.warnings).toEqual([
      {
        code: FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY,
        message:
          "Content the reader did not expect at this position was kept as written and not modeled as FHIR.",
        position: { expression: "Patient.active" },
      },
    ]);
    expect(serializeResource(resource)).toBe(UNKNOWN);
  });

  it("has an empty warnings list on a clean read, from either reader", () => {
    expect(parseResource('{"resourceType":"Patient","active":true}').warnings).toEqual([]);
    const xml = '<Patient xmlns="http://hl7.org/fhir"><active value="true"/></Patient>';
    expect(parseResourceXml(xml).warnings).toEqual([]);
  });

  it("freezes the list, each warning, and each position", () => {
    const { warnings } = parseResourceXml(FOREIGN_XML);
    expect(warnings.length).toBeGreaterThan(0);
    expect(Object.isFrozen(warnings)).toBe(true);
    for (const warning of warnings) {
      expect(Object.isFrozen(warning)).toBe(true);
      expect(Object.isFrozen(warning.position)).toBe(true);
    }
  });

  it("gives every warning a message that names no value from the document", () => {
    for (const resource of [parseResource(UNKNOWN), parseResourceXml(FOREIGN_XML)]) {
      for (const warning of resource.warnings) {
        expect(warning.message.length).toBeGreaterThan(0);
        expect(warning.message).not.toContain("Synth-Q");
        expect(Object.keys(warning).sort()).toEqual(["code", "message", "position"]);
      }
    }
  });

  it("gives one code one message, whichever document raised it", () => {
    const a = parseResource('{"resourceType":"Patient","active":true,"_active":1}').warnings[0];
    const b = parseResource('{"resourceType":"Observation","status":"final","_status":"x"}')
      .warnings[0];
    expect(a?.code).toBe(FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY);
    expect(b?.code).toBe(FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY);
    expect(a?.message).toBe(b?.message);
  });

  it("puts the warnings on the resource an NDJSON line yields", () => {
    const record = parseNdjsonLine(UNKNOWN, 3);
    expect(record.resource?.warnings.map((w) => w.code)).toEqual([
      FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY,
    ]);
    expect(record.issues?.map((i) => i.code)).toEqual([FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY]);
    const clean = parseNdjsonLine('{"resourceType":"Patient"}', 4);
    expect(clean.resource?.warnings).toEqual([]);
    expect(clean.issues).toBeUndefined();
  });
});

describe("the deprecated result fields, kept for one minor release", () => {
  it("still destructures as { resource, issues }", () => {
    const { resource, issues } = parseResource(UNKNOWN);
    expect(resource.properties.map((p) => p.name)).toEqual(["resourceType", "active"]);
    expect(issues).toEqual([
      {
        code: FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY,
        severity: "warning",
        expression: "Patient.active",
      },
    ]);
    expect(Object.isFrozen(issues)).toBe(true);
    expect(issues.every((issue) => Object.isFrozen(issue))).toBe(true);
  });

  it("names the resource itself under `resource`, from either reader", () => {
    const json = parseResource(UNKNOWN);
    expect(json.resource).toBe(json);
    const xml = parseResourceXml(FOREIGN_XML);
    expect(xml.resource).toBe(xml);
    expect(xml.issues.map((i) => i.code)).toEqual(xml.warnings.map((w) => w.code));
    expect(xml.issues.map((i) => i.expression)).toEqual(
      xml.warnings.map((w) => w.position.expression),
    );
  });

  it("keeps the old severities on the old issues", () => {
    const { issues } = parseResource(
      '{"resourceType":"Observation","valueQuantity":{"value":0.010},"status":"final","_status":"x"}',
    );
    expect(issues.map((i) => i.severity)).toEqual(["information", "warning"]);
  });

  it("keeps the deprecated fields out of every walk, spread, and comparison of the node", () => {
    const resource = parseResource(UNKNOWN);
    expect(Object.keys(resource)).toEqual(["kind", "properties", "warnings"]);
    expect(Object.keys({ ...resource })).not.toContain("resource");
    expect(JSON.parse(JSON.stringify(resource))).not.toHaveProperty("issues");
    expect(structuredClone(resource)).not.toHaveProperty("resource");
  });
});

describe("each warning code has its own fixed message", () => {
  const read: readonly (readonly [
    string,
    () => readonly { code: string; message: string }[],
    string,
  ])[] = [
    [
      "FHIR_DECIMAL_PRECISION_AT_RISK",
      () => parseResource('{"resourceType":"Observation","v":0.010}').warnings,
      "A number here would lose precision as a JavaScript number; it was kept exactly as written.",
    ],
    [
      "FHIR_UNKNOWN_PROPERTY",
      () => parseResource(UNKNOWN).warnings,
      "Content the reader did not expect at this position was kept as written and not modeled as FHIR.",
    ],
    [
      "FHIR_UNEXPECTED_XML_CONTENT",
      () => parseResourceXml(FOREIGN_XML).warnings,
      "XML content here is outside the vocabulary the reader expected, or is character data it did not keep.",
    ],
    [
      "FHIR_DUPLICATE_PROPERTY",
      () => parseResource('{"resourceType":"Observation","status":"a","status":"b"}').warnings,
      "A property name appears more than once on one object; the first value is read as the element's.",
    ],
    [
      "FHIR_NESTED_ARRAY",
      () => parseResource('{"resourceType":"Patient","name":[[{"family":"X"}]]}').warnings,
      "An array appears inside an array; its content was kept as text and is not readable as FHIR.",
    ],
    [
      "FHIR_MISPLACED_PRIMITIVE_EXTENSION",
      () =>
        parseResource('{"resourceType":"Patient","name":[{"family":"X"}],"_name":{"id":"a"}}')
          .warnings,
      "A primitive-extension sibling appears beside an element that is not a primitive; its content was not read.",
    ],
    [
      "FHIR_MIXED_XML_SPELLING",
      () =>
        parseResourceXml(
          '<Patient xmlns="http://hl7.org/fhir" xmlns:f="http://hl7.org/fhir"><f:active value="true"/><active value="false"/></Patient>',
        ).warnings,
      "The occurrences of this element did not all arrive under one expanded XML name.",
    ],
    [
      "FHIR_UNDEFINED_JSON_NULL",
      () => parseResource('{"resourceType":"Observation","status":null}').warnings,
      "A JSON null appears where FHIR JSON does not define one.",
    ],
  ];

  it.each(read)("%s", (code, warnings, message) => {
    const found = warnings().find((w) => w.code === code);
    expect(found?.message).toBe(message);
  });
});
