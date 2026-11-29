import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  complex,
  droppedText,
  FhirSerializeError,
  FhirXmlError,
  getProperty,
  FHIR_WARNING_CODES,
  isComplex,
  isForeignRoot,
  isList,
  isPrimitive,
  isRetracted,
  list,
  nodesEquivalent,
  validateResource,
  parseResource,
  parseResourceXml,
  primitive,
  readRawXml,
  readSafety,
  resourceType,
  FHIR_SERIALIZE_ERROR_CODES,
  serializeResource,
  serializeResourceXml,
  FHIR_FATAL_CODES,
  type FhirComplex,
} from "../src/index.js";
import { req, withoutForeignMarks } from "./_util.js";

const FHIR_NS = 'xmlns="http://hl7.org/fhir"';

/** Load a fixture as its exact text (fixtures carry no trailing newline). */
function fixture(name: string): string {
  return readFileSync(new URL(`./__fixtures__/${name}`, import.meta.url), "utf8");
}

/** The paired JSON + XML golden files, the same resource in both wire formats. */
const PAIRS = [
  "patient",
  "observation-decimals",
  "primitive-extensions",
  "value-absent",
  "extension-only-list",
  "bundle",
  "patient-narrative",
] as const;

describe("XML byte-identical round-trip (golden files)", () => {
  it.each(PAIRS)("round-trips %s.xml byte-for-byte", (name) => {
    const source = fixture(`${name}.xml`);
    const resource = parseResourceXml(source);
    expect(serializeResourceXml(resource)).toBe(source);
  });

  it("is idempotent (a second round-trip changes nothing)", () => {
    for (const name of PAIRS) {
      const once = serializeResourceXml(parseResourceXml(fixture(`${name}.xml`)));
      const twice = serializeResourceXml(parseResourceXml(once));
      expect(twice).toBe(once);
    }
  });

  it("preserves decimal trailing zeros and 64-bit magnitude (never through a number)", () => {
    const out = serializeResourceXml(parseResourceXml(fixture("observation-decimals.xml")));
    expect(out).toContain('value="70.0"');
    expect(out).toContain('value="0.010"');
    expect(out).toContain('value="0.0000000010"');
    expect(out).toContain('value="9223372036854775807"');
  });
});

describe("JSON↔XML model equivalence", () => {
  it.each(PAIRS)(
    "the same resource parses to an equivalent model from JSON and XML: %s",
    (name) => {
      const fromJson = parseResource(fixture(`${name}.json`));
      const fromXml = parseResourceXml(fixture(`${name}.xml`));
      expect(nodesEquivalent(fromJson, fromXml)).toBe(true);
      // …and symmetrically.
      expect(nodesEquivalent(fromXml, fromJson)).toBe(true);
    },
  );

  it.each(PAIRS)("serializing the JSON-parsed model to XML equals the XML golden: %s", (name) => {
    const fromJson = parseResource(fixture(`${name}.json`));
    expect(serializeResourceXml(fromJson)).toBe(fixture(`${name}.xml`));
  });

  it("distinguishes non-equivalent models", () => {
    const a = parseResource('{"resourceType":"Patient","active":true}');
    const b = parseResource('{"resourceType":"Patient","active":false}');
    expect(nodesEquivalent(a, b)).toBe(false);
    // Different property count.
    const c = parseResource('{"resourceType":"Patient","active":true,"id":"x"}');
    expect(nodesEquivalent(a, c)).toBe(false);
  });

  it("treats a boolean/decimal (JSON) as equivalent to its lexical string (XML)", () => {
    const json = parseResource('{"resourceType":"Observation","valueQuantity":{"value":0.010}}');
    const xml = parseResourceXml(
      `<Observation ${FHIR_NS}><valueQuantity><value value="0.010"/></valueQuantity></Observation>`,
    );
    expect(nodesEquivalent(json, xml)).toBe(true);
  });

  it("treats a singleton list as equivalent to a single node (array vs one element)", () => {
    const jsonList = parseResource('{"resourceType":"Patient","name":[{"family":"X"}]}');
    const xmlSingle = parseResourceXml(
      `<Patient ${FHIR_NS}><name><family value="X"/></name></Patient>`,
    );
    expect(nodesEquivalent(jsonList, xmlSingle)).toBe(true);
  });

  it("does not treat a two-item list as equivalent to a one-item list", () => {
    const one = parseResource('{"resourceType":"Patient","name":[{"family":"X"}]}');
    const two = parseResource('{"resourceType":"Patient","name":[{"family":"X"},{"family":"Y"}]}');
    expect(nodesEquivalent(one, two)).toBe(false);
  });

  it("compares multi-item lists by length then element-wise", () => {
    const two = list([primitive("A"), primitive("B")]);
    const three = list([primitive("A"), primitive("B"), primitive("C")]);
    expect(nodesEquivalent(two, three)).toBe(false); // length mismatch
    expect(nodesEquivalent(two, list([primitive("A"), primitive("B")]))).toBe(true);
    expect(nodesEquivalent(two, list([primitive("A"), primitive("Z")]))).toBe(false); // item mismatch
  });

  it("compares a primitive's extensions by count and content", () => {
    const withExt = primitive("v", {
      extension: [complex([{ name: "url", value: primitive("x") }])],
    });
    const noExt = primitive("v");
    expect(nodesEquivalent(withExt, noExt)).toBe(false); // extension-count mismatch
    const other = primitive("v", {
      extension: [complex([{ name: "url", value: primitive("y") }])],
    });
    expect(nodesEquivalent(withExt, other)).toBe(false); // extension-content mismatch
  });
});

describe("XML reader: schema-free model mapping", () => {
  it("synthesizes resourceType from the root element name", () => {
    const resource = parseResourceXml(`<Patient ${FHIR_NS}/>`);
    const rt = req(resource.properties[0]);
    expect(rt.name).toBe("resourceType");
    expect(isPrimitive(rt.value) && rt.value.value).toBe("Patient");
  });

  it("keeps a primitive value as its exact lexical string (no datatype coercion)", () => {
    const resource = parseResourceXml(`<Patient ${FHIR_NS}><active value="true"/></Patient>`);
    const active = req(resource.properties.find((p) => p.name === "active")).value;
    expect(isPrimitive(active) && active.value).toBe("true"); // string, not boolean
  });

  it("accepts an already-parsed XmlElement tree", () => {
    const tree = readRawXml(`<Patient ${FHIR_NS}><id value="z"/></Patient>`);
    const resource = parseResourceXml(tree);
    const id = req(resource.properties.find((p) => p.name === "id")).value;
    expect(isPrimitive(id) && id.value).toBe("z");
  });

  it("reads Element.id (attribute) and Extension.url (attribute) as properties", () => {
    const resource = parseResourceXml(
      `<Patient ${FHIR_NS}><name id="n1"><given value="J"><extension url="http://x"><valueBoolean value="true"/></extension></given></name></Patient>`,
    );
    const name = req(resource.properties.find((p) => p.name === "name")).value as FhirComplex;
    expect(name.properties[0]?.name).toBe("id"); // id attribute → leading property
  });

  it("decodes predefined and numeric character references", () => {
    const resource = parseResourceXml(
      `<Patient ${FHIR_NS}><name><family value="A&amp;B &lt;x&gt; &#65;&#x42;"/></name></Patient>`,
    );
    const name = req(resource.properties.find((p) => p.name === "name")).value as FhirComplex;
    const family = req(name.properties.find((p) => p.name === "family")).value;
    expect(isPrimitive(family) && family.value).toBe("A&B <x> AB");
  });

  it("skips the XML declaration, comments, and processing instructions", () => {
    const resource = parseResourceXml(
      `<?xml version="1.0" encoding="UTF-8"?><!-- lead --><Patient ${FHIR_NS}><!-- inner --><active value="true"/><?pi data?></Patient>`,
    );
    const issues = resource.warnings;
    expect(issues).toHaveLength(0);
    expect(resource.properties.some((p) => p.name === "active")).toBe(true);
  });

  it("flags an unexpected default namespace (lenient: preserved)", () => {
    const issues = parseResourceXml(
      `<Patient xmlns="http://example.com/wrong"><active value="true"/></Patient>`,
    ).warnings;
    expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toBe(
      true,
    );
  });

  it("flags stray character data on a FHIR element", () => {
    const issues = parseResourceXml(
      `<Patient ${FHIR_NS}>stray<active value="true"/></Patient>`,
    ).warnings;
    expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toBe(
      true,
    );
  });

  it("flags an unknown attribute but preserves the element", () => {
    const issues = parseResourceXml(
      `<Patient ${FHIR_NS}><active value="true" foo="bar"/></Patient>`,
    ).warnings;
    expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY)).toBe(true);
  });

  it("carries narrative <div> as an opaque XHTML string: conformant emit, no data loss on round-trip", () => {
    const src = `<Patient ${FHIR_NS}><text><status value="generated"/><div xmlns="http://www.w3.org/1999/xhtml"><p class="lead">Hi &amp; bye</p><br/></div></text></Patient>`;
    const resource = parseResourceXml(src);
    const issues = resource.warnings;
    expect(issues).toHaveLength(0); // fully carried (like FHIR JSON), not flagged unsupported
    const text = req(resource.properties.find((p) => p.name === "text")).value as FhirComplex;
    const div = req(text.properties.find((p) => p.name === "div")).value;
    // The full <div> element (wrapper + xmlns) is preserved, exactly the FHIR JSON representation.
    expect(isPrimitive(div) && div.value).toBe(
      '<div xmlns="http://www.w3.org/1999/xhtml"><p class="lead">Hi &amp; bye</p><br/></div>',
    );
    // Conformant strict-emit: a real <div>…</div>, never an escaped `<div value="…">` attribute.
    const out = serializeResourceXml(resource);
    expect(out).not.toContain("div value=");
    expect(out).toBe(src); // byte-identical round-trip, no narrative lost
    // …and a second round-trip is stable (the narrative survives re-reading).
    expect(serializeResourceXml(parseResourceXml(out))).toBe(src);
  });

  it("flags a misplaced value attribute and an unknown attribute on a resource/complex element", () => {
    const issues = parseResourceXml(`<Patient ${FHIR_NS} value="x" foo="1"/>`).warnings;
    expect(issues.filter((i) => i.code === FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY)).toHaveLength(
      2,
    );
  });

  it("flags an unknown attribute on a nested complex element", () => {
    const issues = parseResourceXml(
      `<Patient ${FHIR_NS}><code foo="1"><text value="t"/></code></Patient>`,
    ).warnings;
    expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY)).toBe(true);
  });

  it("flags a non-extension child on a value-bearing primitive (kept as a primitive)", () => {
    const resource = parseResourceXml(
      `<Patient ${FHIR_NS}><active value="true"><bogus value="1"/></active></Patient>`,
    );
    const issues = resource.warnings;
    expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY)).toBe(true);
    const active = req(resource.properties.find((p) => p.name === "active")).value;
    expect(isPrimitive(active) && active.value).toBe("true");
  });
});

describe("XML writer", () => {
  it("names the root Resource when the model carries no resourceType", () => {
    const model = parseResource('{"active":true}'); // no resourceType
    expect(serializeResourceXml(model)).toBe(
      `<Resource ${FHIR_NS}><active value="true"/></Resource>`,
    );
  });

  it("escapes control characters in attribute values round-trip-safe", () => {
    const model = parseResource('{"resourceType":"Patient","id":"a\\tb\\nc"}');
    const xml = serializeResourceXml(model);
    expect(xml).toContain("&#9;");
    expect(xml).toContain("&#10;");
    const back = req(parseResourceXml(xml).properties.find((p) => p.name === "id")).value;
    expect(isPrimitive(back) && back.value).toBe("a\tb\nc");
  });

  it("emits Element.id as an attribute (not a child) on a non-resource complex", () => {
    const model = parseResource('{"resourceType":"Patient","name":[{"id":"n1","family":"X"}]}');
    expect(serializeResourceXml(model)).toContain('<name id="n1"><family value="X"/></name>');
  });

  it("omits an id attribute whose primitive carries no value (defensive)", () => {
    // A hand-built model where an element-level `id` primitive is value-absent.
    const model = complex([
      { name: "resourceType", value: primitive("Patient") },
      {
        name: "name",
        value: complex([
          { name: "id", value: primitive(undefined) },
          { name: "family", value: primitive("X") },
        ]),
      },
    ]);
    expect(serializeResourceXml(model)).toBe(
      `<Patient ${FHIR_NS}><name><family value="X"/></name></Patient>`,
    );
  });

  it("emits each item of a nested list as a repeated element (defensive)", () => {
    const model = complex([
      { name: "resourceType", value: primitive("Patient") },
      { name: "given", value: list([list([primitive("A"), primitive("B")])]) },
    ]);
    expect(serializeResourceXml(model)).toBe(
      `<Patient ${FHIR_NS}><given value="A"/><given value="B"/></Patient>`,
    );
  });
});

describe("XML reader: safety: XXE / billion-laughs / DoS", () => {
  it("refuses any DOCTYPE (closes XXE): loudly, before any element", () => {
    const xxe =
      '<!DOCTYPE foo [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]>' +
      `<Patient ${FHIR_NS}><name><family value="&xxe;"/></name></Patient>`;
    expect(() => parseResourceXml(xxe)).toThrow(FhirXmlError);
    try {
      parseResourceXml(xxe);
    } catch (err) {
      expect(err).toBeInstanceOf(FhirXmlError);
      expect((err as FhirXmlError).code).toBe(FHIR_FATAL_CODES.FHIR_DTD_FORBIDDEN);
      expect((err as FhirXmlError).message).not.toContain("etc/passwd");
    }
  });

  it("refuses a billion-laughs DOCTYPE (no entity is ever declared)", () => {
    const bomb =
      '<!DOCTYPE lolz [ <!ENTITY lol "lol"> <!ENTITY lol2 "&lol;&lol;&lol;"> ]>' +
      `<Patient ${FHIR_NS}><name><family value="&lol2;"/></name></Patient>`;
    let thrown: unknown;
    try {
      parseResourceXml(bomb);
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(FhirXmlError);
    expect((thrown as FhirXmlError).code).toBe(FHIR_FATAL_CODES.FHIR_DTD_FORBIDDEN);
  });

  it("refuses an undefined entity even without a DTD (second, independent guard)", () => {
    const xml = `<Patient ${FHIR_NS}><name><family value="&secret;"/></name></Patient>`;
    try {
      parseResourceXml(xml);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(FhirXmlError);
      expect((err as FhirXmlError).code).toBe(FHIR_FATAL_CODES.FHIR_UNDEFINED_ENTITY);
      // Value-free: the diagnostic must not echo the offending entity name.
      expect((err as FhirXmlError).message).not.toContain("secret");
    }
  });

  it("refuses an undefined entity in text content too", () => {
    const xml = `<Patient ${FHIR_NS}><name><family value="x"/>&oops;</name></Patient>`;
    expect(() => parseResourceXml(xml)).toThrow(
      expect.objectContaining({ code: FHIR_FATAL_CODES.FHIR_UNDEFINED_ENTITY }),
    );
  });

  it("refuses a malformed numeric character reference", () => {
    const xml = `<Patient ${FHIR_NS}><name><family value="&#xZZ;"/></name></Patient>`;
    expect(() => parseResourceXml(xml)).toThrow(
      expect.objectContaining({ code: FHIR_FATAL_CODES.FHIR_UNDEFINED_ENTITY }),
    );
  });

  it("refuses a numeric character reference outside the Unicode range", () => {
    const xml = `<Patient ${FHIR_NS}><name><family value="&#x110000;"/></name></Patient>`;
    expect(() => parseResourceXml(xml)).toThrow(
      expect.objectContaining({ code: FHIR_FATAL_CODES.FHIR_UNDEFINED_ENTITY }),
    );
  });

  it("bounds nesting depth with a typed error (no stack overflow)", () => {
    const deep = "<a>".repeat(300) + "</a>".repeat(300);
    try {
      readRawXml(deep);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(FhirXmlError);
      expect((err as FhirXmlError).code).toBe(FHIR_FATAL_CODES.FHIR_MAX_DEPTH_EXCEEDED);
    }
  });
});

describe("XML reader: well-formedness fatals", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["empty document", "   "],
    ["unterminated tag", `<Patient ${FHIR_NS}`],
    ["mismatched end tag", `<Patient ${FHIR_NS}><name></wrong></Patient>`],
    ["unclosed element", `<Patient ${FHIR_NS}><name>`],
    ["trailing content after root", `<Patient ${FHIR_NS}/><Extra/>`],
    ["CDATA section", `<Patient ${FHIR_NS}><x><![CDATA[hi]]></x></Patient>`],
    ["missing '=' in attribute", `<Patient ${FHIR_NS}><a value/></Patient>`],
    ["unquoted attribute value", `<Patient ${FHIR_NS}><a value=x/></Patient>`],
    ["'<' inside attribute value", `<Patient ${FHIR_NS}><a value="<"/></Patient>`],
    ["duplicate attribute", `<Patient ${FHIR_NS}><a value="1" value="2"/></Patient>`],
    ["unterminated comment", `<Patient ${FHIR_NS}><!-- never closed </Patient>`],
    ["unterminated attribute value", `<Patient ${FHIR_NS}><a value="never closed`],
    ["unterminated processing instruction", `<?xml version="1.0" <Patient ${FHIR_NS}/>`],
  ];

  it.each(cases)("throws FHIR_MALFORMED_XML on %s", (_label, xml) => {
    try {
      parseResourceXml(xml);
      expect.unreachable("should have thrown");
    } catch (err) {
      expect(err).toBeInstanceOf(FhirXmlError);
      expect((err as FhirXmlError).code).toBe(FHIR_FATAL_CODES.FHIR_MALFORMED_XML);
      expect((err as FhirXmlError).offset).toBeTypeOf("number");
    }
  });

  it("refuses a stray markup declaration inside content as a DTD refusal", () => {
    expect(() => parseResourceXml(`<Patient ${FHIR_NS}><!ELEMENT x></Patient>`)).toThrow(
      expect.objectContaining({ code: FHIR_FATAL_CODES.FHIR_DTD_FORBIDDEN }),
    );
  });
});

/**
 * Namespace resolution. FHIR XML is defined in the `http://hl7.org/fhir` namespace, and XML lets a
 * document bind that namespace to a prefix rather than making it the default. `<f:Patient
 * xmlns:f="http://hl7.org/fhir">` and `<Patient xmlns="http://hl7.org/fhir">` are the same document,
 * so they must read to the same model: a prefix is a spelling, not part of the name.
 */
describe("XML reader: namespace prefixes are resolved, not modeled as part of the name", () => {
  const DEFAULT_NS = `<Observation ${FHIR_NS}><id value="o1"/><status value="entered-in-error"/><code><coding><system value="http://loinc.org"/><code value="718-7"/></coding></code></Observation>`;
  const PREFIXED = `<f:Observation xmlns:f="http://hl7.org/fhir"><f:id value="o1"/><f:status value="entered-in-error"/><f:code><f:coding><f:system value="http://loinc.org"/><f:code value="718-7"/></f:coding></f:code></f:Observation>`;

  it("reads a prefixed resource to the same model as the default-namespace spelling", () => {
    const plain = parseResourceXml(DEFAULT_NS);
    const prefixed = parseResourceXml(PREFIXED);
    expect(prefixed.warnings).toEqual([]);
    expect(nodesEquivalent(prefixed, plain)).toBe(true);
    // The model carries local names, so it serializes to the identical spec-clean JSON.
    expect(serializeResource(prefixed)).toBe(serializeResource(plain));
  });

  it("resolves the synthetic resourceType from the local name, not the tag", () => {
    const resource = parseResourceXml(PREFIXED);
    const rt = req(resource.properties.find((p) => p.name === "resourceType")).value;
    expect(isPrimitive(rt) && rt.value).toBe("Observation");
    expect(resourceType(resource)).toBe("Observation");
  });

  it("READS THE RETRACTION a prefixed document used to hide: the safety-critical consequence", () => {
    // Before namespace resolution every element was named `f:status`, so the status spine saw no
    // `status` at all and a retracted result read as summarisable. This is the harm the defect had.
    const resource = parseResourceXml(PREFIXED);
    expect(readSafety(resource).retracted).toBe(true);
    expect(isRetracted(resource)).toBe(true);
    // The whole readout, not just the retraction: the two spellings are the same document, so the
    // status spine must not be able to tell them apart.
    expect(readSafety(resource)).toEqual(readSafety(parseResourceXml(DEFAULT_NS)));
  });

  it("groups repeats across different prefixes for the same namespace", () => {
    const resource = parseResourceXml(
      `<Patient xmlns:a="http://hl7.org/fhir" xmlns:b="http://hl7.org/fhir" ${FHIR_NS}><a:name><family value="Roe"/></a:name><b:name><family value="Doe"/></b:name></Patient>`,
    );
    const issues = resource.warnings;
    // Two spellings of `{http://hl7.org/fhir}name`, so one element written twice: they group. The
    // widening that produces is reported, and nothing else is.
    expect(issues).toEqual([
      {
        code: FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING,
        message: expect.any(String) as string,
        position: { expression: "Patient.name" },
      },
    ]);
    const names = req(resource.properties.find((p) => p.name === "name")).value;
    expect(isList(names) && names.items.length).toBe(2);
  });

  it("unwraps a prefixed contained/resource-valued element", () => {
    const resource = parseResourceXml(
      `<f:Bundle xmlns:f="http://hl7.org/fhir"><f:entry><f:resource><f:Patient><f:id value="p1"/></f:Patient></f:resource></f:entry></f:Bundle>`,
    );
    const issues = resource.warnings;
    expect(issues).toEqual([]);
    expect(serializeResource(resource)).toBe(
      '{"resourceType":"Bundle","entry":{"resource":{"resourceType":"Patient","id":"p1"}}}',
    );
  });

  it("honours an inner re-binding of a prefix, so scope is nested and not global", () => {
    const issues = parseResourceXml(
      `<f:Patient xmlns:f="http://hl7.org/fhir"><f:contact xmlns:f="http://example.org/other"><f:name/></f:contact></f:Patient>`,
    ).warnings;
    // The re-bound child leaves the FHIR namespace, and it is flagged where it leaves it: once, at
    // the boundary, not again on the descendant that merely inherits it.
    expect(
      issues.filter((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT),
    ).toHaveLength(1);
  });

  it("flags a prefix bound to a namespace that is not FHIR", () => {
    const issues = parseResourceXml(
      `<f:Patient xmlns:f="http://example.org/not-fhir"><f:active value="true"/></f:Patient>`,
    ).warnings;
    expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toBe(
      true,
    );
  });

  it("flags an unresolvable prefix and keeps the tag verbatim rather than guessing a binding", () => {
    const resource = parseResourceXml(`<Patient ${FHIR_NS}><f:active value="true"/></Patient>`);
    const issues = resource.warnings;
    expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toBe(
      true,
    );
    // Not read as `active`: an undeclared prefix binds to nothing, so inventing a binding for it
    // would model an element under a name the document never gave it.
    expect(resource.properties.some((p) => p.name === "active")).toBe(false);
    expect(resource.properties.some((p) => p.name === "f:active")).toBe(true);
  });

  it("still flags a default namespace that is not FHIR, and an undeclaration of it", () => {
    expect(
      parseResourceXml(`<Patient xmlns="http://example.com/wrong"><active value="true"/></Patient>`)
        .warnings,
    ).toContainEqual(
      expect.objectContaining({ code: FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT }),
    );
    expect(
      parseResourceXml(`<Patient ${FHIR_NS}><active xmlns="" value="true"/></Patient>`).warnings,
    ).toContainEqual(
      expect.objectContaining({ code: FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT }),
    );
  });

  it("no longer reports a redundant FHIR namespace declaration as an unknown attribute", () => {
    // Re-declaring the namespace you are already in is legal XML and says nothing new. It used to
    // read as a stray attribute on a primitive (`.@xmlns`), which was a false positive.
    const issues = parseResourceXml(
      `<Patient ${FHIR_NS}><active ${FHIR_NS} value="true"/></Patient>`,
    ).warnings;
    expect(issues).toEqual([]);
  });

  it("keeps the narrative <div> unflagged: XHTML is the one namespace FHIR requires it in", () => {
    const issues = parseResourceXml(
      `<Patient ${FHIR_NS}><text><status value="generated"/><div xmlns="http://www.w3.org/1999/xhtml"><p>Hi</p></div></text></Patient>`,
    ).warnings;
    expect(issues).toEqual([]);
  });

  it("leaves a document with no namespace at all exactly as it read before", () => {
    const resource = parseResourceXml(
      `<Patient><active value="true"/><name><family value="Roe"/></name></Patient>`,
    );
    const issues = resource.warnings;
    expect(issues).toEqual([]);
    expect(serializeResource(resource)).toBe(
      '{"resourceType":"Patient","active":"true","name":{"family":"Roe"}}',
    );
  });

  /**
   * An expanded name is a namespace AND a local name (Namespaces in XML 1.0 §6.1), so
   * `{urn:vendor}code` and `{http://hl7.org/fhir}code` are different names. Resolving a prefix away
   * without comparing the namespace it came from would merge foreign content into the FHIR element
   * beside it, letting a document assert FHIR content it never wrote in FHIR.
   *
   * **Every test in here spells the foreign content with a PREFIX, and that is the scope of the
   * claim.** Keeping the tag verbatim is what separates the two vocabularies, and only a prefixed
   * tag has anything to keep. Foreign content reached by a default declaration is the sibling block
   * below: it is modeled as the FHIR element it is spelled as, and reported.
   */
  describe("PREFIXED foreign-namespace content never joins a FHIR element's occurrences", () => {
    const VENDOR = 'xmlns:v="urn:vendor"';

    it("does not retire a true vital-signs unit error with a foreign sibling in category.coding", () => {
      const src = (extra: string) =>
        `<Observation ${FHIR_NS} ${VENDOR}><id value="w"/><status value="final"/>` +
        `<category><coding><system value="http://terminology.hl7.org/CodeSystem/observation-category"/>` +
        `<code value="vital-signs"/>${extra}</coding></category>` +
        `<code><coding><system value="http://loinc.org"/><code value="29463-7"/></coding></code>` +
        `<valueQuantity><value value="70"/><unit value="pounds"/><system value="http://unitsofmeasure.org"/><code value="lb"/></valueQuantity>` +
        `</Observation>`;
      const clean = validateResource(parseResourceXml(src("")));
      expect(clean.valid).toBe(false);
      const withForeign = validateResource(parseResourceXml(src('<v:code value="vital-signs"/>')));
      // A weight in `lb` where R4 vital signs requires kg/g stays an error: the vendor element is
      // not a second FHIR `code`.
      expect(withForeign.valid).toBe(false);
      // The vendor element is reported where it sits, as an element R4 does not define there;
      // every other finding is the clean document's.
      const unknown = withForeign.issues.filter((i) => i.code === "FHIR_UNKNOWN_ELEMENT");
      expect(unknown.map((i) => i.expression)).toEqual(["Observation.category.coding.<withheld>"]);
      expect(
        withForeign.issues.filter((i) => i.code !== "FHIR_UNKNOWN_ELEMENT").map((i) => i.code),
      ).toEqual(clean.issues.map((i) => i.code));
    });

    it("does not manufacture a no-known-allergy assertion from a foreign coding", () => {
      const src =
        `<AllergyIntolerance ${FHIR_NS} ${VENDOR}><id value="a"/>` +
        `<code><coding><system value="http://snomed.info/sct"/><code value="227493005"/></coding>` +
        `<v:code value="716186003"/></code></AllergyIntolerance>`;
      const safety = readSafety(parseResourceXml(src));
      // 716186003 is "No known allergy". Asserting it over a record that names an allergen is a
      // positive clinical claim the sender never made in FHIR.
      expect(safety.noKnownAllergy).toBe(false);
      expect(safety.negations).toEqual([]);
    });

    it("does not lose a retraction to a foreign sibling in verificationStatus.coding", () => {
      const src =
        `<AllergyIntolerance ${FHIR_NS} ${VENDOR}><id value="a"/>` +
        `<verificationStatus><coding>` +
        `<system value="http://terminology.hl7.org/CodeSystem/allergyintolerance-verification"/>` +
        `<code value="entered-in-error"/><v:code value="confirmed"/>` +
        `</coding></verificationStatus></AllergyIntolerance>`;
      const resource = parseResourceXml(src);
      expect(readSafety(resource).retracted).toBe(true);
      expect(isRetracted(resource)).toBe(true);
    });

    it("does not promote a foreign extension into a primitive's FHIR extensions", () => {
      const resource = parseResourceXml(
        `<Patient ${FHIR_NS} ${VENDOR}><birthDate value="1980-01-01"><v:extension url="urn:x"><v:valueBoolean value="true"/></v:extension></birthDate></Patient>`,
      );
      const issues = resource.warnings;
      // Not re-emitted as a conformant FHIR extension the sender never wrote.
      expect(serializeResource(resource)).not.toContain("extension");
      expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY)).toBe(true);
    });

    it("does not unwrap a foreign resource-shaped element as a contained resource", () => {
      const resource = parseResourceXml(
        `<Bundle ${FHIR_NS} ${VENDOR}><entry><resource><v:Patient><v:id value="p"/></v:Patient></resource></entry></Bundle>`,
      );
      // The model, read with the foreign mark taken off: no resource was unwrapped. The writers
      // refuse the marked model itself.
      expect(serializeResource(withoutForeignMarks(resource))).not.toContain(
        '"resourceType":"Patient"',
      );
      expect(() => serializeResource(resource)).toThrow(FhirSerializeError);
    });

    it("flags the foreign element rather than reading it silently", () => {
      const issues = parseResourceXml(
        `<Patient ${FHIR_NS} ${VENDOR}><name><v:family value="Roe"/></name></Patient>`,
      ).warnings;
      expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toBe(
        true,
      );
    });

    /**
     * The other half of the same rule, and the one that costs something. Two prefixes both bound to
     * the FHIR namespace are two spellings of ONE name, so an element written twice that way is a
     * genuinely repeated element and is read as one. That is the correct reading, and it is the
     * reading the same document gets when it is spelled one way, which is what this pins: the
     * MODEL and every verdict over it are identical, so the resolution decides nothing on its own,
     * it only stops misreading the second spelling as a separate junk property.
     *
     * What it does change is the **count** an element presents with, and that is not free: a check
     * that reads a `0..1` element as a single value gets nothing from a repeat. So the read carries
     * `FHIR_MIXED_XML_SPELLING` at that element, which is the one channel on which the two documents
     * deliberately differ.
     */
    it("reads two spellings of one namespace exactly as it reads one spelling", () => {
      const doc = (second: string) =>
        `<Observation ${FHIR_NS} xmlns:z="http://hl7.org/fhir"><id value="w"/><status value="final"/>` +
        `<category><coding><system value="http://terminology.hl7.org/CodeSystem/observation-category"/>` +
        `<code value="vital-signs"/>${second}</coding></category>` +
        `<code><coding><system value="http://loinc.org"/><code value="29463-7"/></coding></code>` +
        `<valueQuantity><value value="70"/><unit value="pounds"/><system value="http://unitsofmeasure.org"/><code value="lb"/></valueQuantity>` +
        `</Observation>`;
      const twoSpellings = parseResourceXml(doc('<z:code value="vital-signs"/>'));
      const oneSpelling = parseResourceXml(doc('<code value="vital-signs"/>'));
      const verdict = (r: FhirComplex) => {
        const v = validateResource(r);
        const s = readSafety(r);
        return {
          valid: v.valid,
          issues: v.issues.map((i) => `${i.code}/${i.severity}@${i.expression}`).sort(),
          retracted: s.retracted,
          safeToSummarize: s.safeToSummarize,
          negations: [...s.negations].sort(),
        };
      };
      expect(serializeResource(twoSpellings)).toBe(serializeResource(oneSpelling));
      expect(verdict(twoSpellings)).toEqual(verdict(oneSpelling));
    });

    it("catches a retraction written through a second spelling, which a raw-tag read missed", () => {
      const resource = parseResourceXml(
        `<Observation ${FHIR_NS} xmlns:z="http://hl7.org/fhir"><id value="o"/><status value="final"/><z:status value="entered-in-error"/></Observation>`,
      );
      // Two `{http://hl7.org/fhir}status` elements: the safety spine reads every value written, so
      // the retraction is seen, and the `0..1` breach is reported rather than resolved.
      expect(readSafety(resource).retracted).toBe(true);
      const { valid, issues } = validateResource(resource);
      expect(issues.map((i) => i.code)).toContain("FHIR_ARRAY_WRAPPED_SCALAR");
      expect(valid).toBe(false);
    });

    it("still keeps a PREFIXED div in a vendor namespace out of Narrative.div", () => {
      // Recognising the narrative by its expanded name did not widen this: `{urn:vendor}div` is not
      // `{xhtml}div`, and the prefixed spelling keeps its tag, so it cannot reach `Narrative.div`.
      // The UNPREFIXED spelling still can, and is pinned as the residual it is in the block below:
      // this test's scope is the prefixed one, and no claim anywhere may be wider.
      const resource = parseResourceXml(
        `<Patient ${FHIR_NS} xmlns:v="urn:vendor"><text><status value="generated"/><v:div><v:p>Hi</v:p></v:div></text></Patient>`,
      );
      const issues = resource.warnings;
      expect(getProperty(resource, "text")).toBeDefined();
      expect(droppedText(resource, "Patient")).not.toHaveLength(0);
      // The prose is not in the model, and the writer will not re-emit the document as though it
      // never carried any: the loss no longer disappears across a round trip.
      expect(() => serializeResource(resource)).toThrow(FhirSerializeError);
      expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toBe(
        true,
      );
    });
  });

  /**
   * The narrative `<div>` is the one element FHIR *requires* in a namespace other than its parent's,
   * so it is the one element whose expanded name (`{http://www.w3.org/1999/xhtml}div`) is what the
   * reader keys on rather than the tag the document happened to spell it with.
   *
   * **Before this, a prefixed narrative was DESTROYED under a passing verdict**: `<h:div>` kept its
   * tag, failed the `div` test, was read as an empty complex (or vanished entirely when it held only
   * text), and the resource still validated `valid: true`: silent loss of clinical prose. The two
   * diagnostics it did draw were both at a `<withheld>` location, so they did not even name the
   * position. Every document here is legal, namespace-well-formed XML.
   */
  describe("the narrative <div> is recognised by its namespace, not its spelling", () => {
    const XHTML = "http://www.w3.org/1999/xhtml";
    const narrative = (patientAttrs: string, div: string) =>
      `<Patient ${FHIR_NS}${patientAttrs}><text><status value="generated"/>${div}</text></Patient>`;

    /**
     * A serialization, or the marker for a refusal.
     *
     * A model carrying character data the reader dropped has no conformant encoding in either wire
     * format, so both writers refuse it rather than emit an element the sender appears never to have
     * filled in. That is a distinct, comparable outcome, so it is recorded as one: a twin comparison
     * that puts a refusal beside a real document is showing a genuine difference, not an error.
     */
    const serialized = (write: () => string) => {
      try {
        return write();
      } catch (err) {
        if (err instanceof FhirSerializeError) return `<refused:${err.code}>`;
        throw err;
      }
    };

    /** The whole reading of a document, so two spellings can be compared on everything at once. */
    const reading = (src: string) => {
      const resource = parseResourceXml(src);
      const issues = resource.warnings;
      const v = validateResource(resource);
      const s = readSafety(resource);
      return {
        issues: issues.map((i) => `${i.code}@${i.position.expression ?? ""}`).sort(),
        valid: v.valid,
        findings: v.issues.map((i) => `${i.code}/${i.severity}`).sort(),
        safeToSummarize: s.safeToSummarize,
        retracted: s.retracted,
        json: serialized(() => serializeResource(resource)),
        xml: serialized(() => serializeResourceXml(resource)),
      };
    };

    /**
     * Whether every error a reading drew is a narrative finding: the narrative's own XHTML broke
     * the R4 narrative rules, and nothing inside it was read as FHIR (no modifier extension, no
     * contained resource).
     */
    const narrativeErrorsOnly = (findings: readonly string[]): boolean =>
      findings.filter((f) => f.endsWith("/error")).every((f) => f.startsWith("FHIR_NARRATIVE_"));

    /** The narrative text a reading preserved, as a single searchable string. */
    const carried = (src: string) => {
      const r = reading(src);
      return { json: r.json, xml: r.xml };
    };

    /** The `Narrative.div` string a document read to, or `undefined` when it carried none. */
    const divOf = (json: string): unknown =>
      (JSON.parse(json) as { text?: { div?: unknown } }).text?.div;

    it("carries a prefixed narrative rather than destroying it", () => {
      const { json, xml } = carried(
        narrative(` xmlns:h="${XHTML}"`, "<h:div><h:p>Allergic to penicillin</h:p></h:div>"),
      );
      expect(json).toContain("Allergic to penicillin");
      expect(xml).toContain("Allergic to penicillin");
      // Modeled at `Narrative.div`, the property a consumer reads, not at a `h:div` it never looks at.
      expect(JSON.parse(json)).toMatchObject({
        text: {
          div: `<h:div xmlns:h="${XHTML}"><h:p>Allergic to penicillin</h:p></h:div>`,
        },
      });
    });

    it("carries a prefixed narrative that holds only text", () => {
      // The shape that vanished WITHOUT TRACE before: no element children, so the reader fell into
      // the primitive branch and produced a value-absent primitive the writer then omitted.
      const { json } = carried(
        narrative(` xmlns:h="${XHTML}"`, "<h:div>Allergic to penicillin</h:div>"),
      );
      expect(json).toContain("Allergic to penicillin");
    });

    it("reads a prefixed narrative exactly as it reads the same document spelled with a default xmlns", () => {
      // The headline: every observable of the read matches, modulo the narrative's own spelling,
      // which is preserved rather than rewritten.
      const prefixed = reading(narrative(` xmlns:h="${XHTML}"`, "<h:div><h:p>Hi</h:p></h:div>"));
      const dflt = reading(narrative("", `<div xmlns="${XHTML}"><p>Hi</p></div>`));
      expect(prefixed.issues).toEqual(dflt.issues);
      expect(prefixed.issues).toEqual([]);
      expect(prefixed.valid).toBe(dflt.valid);
      expect(prefixed.findings).toEqual(dflt.findings);
      expect(prefixed.safeToSummarize).toBe(dflt.safeToSummarize);
      expect(prefixed.retracted).toBe(dflt.retracted);
      // Same model shape, same property name; only the opaque string's spelling differs.
      const respell = (json: string): unknown =>
        JSON.parse(json.replace(/xmlns:h=/g, "xmlns=").replace(/h:/g, ""));
      expect(respell(prefixed.json)).toEqual(respell(dflt.json));
    });

    it("emits a prefixed narrative with its prefix bound, so the output is well-formed XML", () => {
      // Before, the writer re-emitted `h:` bound to nothing: the document did not re-parse.
      const src = narrative(` xmlns:h="${XHTML}"`, "<h:div><h:p>Hi</h:p></h:div>");
      const { xml } = carried(src);
      expect(xml).toContain(`<h:div xmlns:h="${XHTML}">`);
      // And it genuinely re-reads, to the same narrative.
      const reread = parseResourceXml(xml);
      expect(reread.warnings).toEqual([]);
      expect(serializeResource(reread)).toBe(carried(src).json);
    });

    it("carries the declarations the narrative inherited, so the fragment stands on its own", () => {
      // `Narrative.div` is a self-contained XHTML fragment; a binding written on an ancestor has to
      // travel with it or the string is not namespace-well-formed. Nothing is invented: the URI is
      // the one that was in scope where the document wrote the element.
      const { json } = carried(
        narrative(` xmlns:v="urn:vendor"`, `<div xmlns="${XHTML}"><v:x/></div>`),
      );
      expect(divOf(json)).toBe(`<div xmlns="${XHTML}" xmlns:v="urn:vendor"><v:x/></div>`);
    });

    it("leaves the implicit xml prefix alone, and leaves an unbound one exactly as written", () => {
      const withXmlLang = carried(
        narrative("", `<div xmlns="${XHTML}"><p xml:lang="en">x</p></div>`),
      );
      expect(divOf(withXmlLang.json)).toBe(`<div xmlns="${XHTML}"><p xml:lang="en">x</p></div>`);
      // `<f:div/>` with no `xmlns:f` in scope resolves to nothing, so it is NOT the narrative: the
      // unbound-prefix residual, unchanged.
      const unbound = reading(narrative("", "<f:div>x</f:div>"));
      // Not the narrative, so the prose is dropped, so neither writer will re-emit the document.
      expect(unbound.json).toBe("<refused:FHIR_DROPPED_ELEMENT_TEXT>");
      expect(unbound.xml).toBe("<refused:FHIR_DROPPED_ELEMENT_TEXT>");
      expect(
        unbound.issues.some((i) => i.startsWith(FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)),
      ).toBe(true);
    });

    it("escapes a `<` in an inherited namespace URI, so the emitted document stays well-formed", () => {
      // The raw reader refuses a literal `<` in an attribute but decodes `&lt;`, so a URI can carry
      // one. The writer emits `Narrative.div` verbatim, so an unescaped `<` in the fixup would put a
      // document out that is not well-formed XML and does not re-read: the exact defect this change
      // closes, through a new door. One escaper serves both the element's attributes and the fixup.
      const src = narrative(` xmlns:v="urn:a&lt;b"`, `<div xmlns="${XHTML}"><v:x/>prose</div>`);
      const { xml } = carried(src);
      expect(divOf(carried(src).json)).toBe(
        `<div xmlns="${XHTML}" xmlns:v="urn:a&lt;b"><v:x/>prose</div>`,
      );
      // The whole point: it re-reads, to the same narrative.
      const reread = parseResourceXml(xml);
      expect(divOf(serializeResource(reread))).toBe(divOf(carried(src).json));
    });

    /**
     * **What reading the narrative COSTS, pinned rather than glossed.**
     *
     * Carrying the element as a string necessarily stops modelling anything inside it as FHIR, so a
     * `<modifierExtension>` written inside a prefixed narrative no longer raises
     * `FHIR_UNHANDLED_MODIFIER_EXTENSION`, and such a document goes from `valid: false` to `valid: true`.
     *
     * That is not a weakening, and the only yardstick that settles it is the **same document spelled
     * with a default `xmlns`**, not the previous release: the finding existed only because a prefixed
     * narrative was not recognised as one, and the unprefixed twin has read `valid: true` all along.
     * Nothing inside `Narrative.div` is a FHIR modifier extension. Since the narrative layer reads
     * the XHTML, such a document is `valid: false` again, for the right reason: a
     * `modifierExtension` element is not one R4 allows in a narrative. What this test pins is the two
     * spellings agreeing at head; the other half of the claim, that the default spelling read this
     * way on the previous release too, is a cross-version comparison no in-repo test can make and is
     * recorded in the changeset instead.
     */
    it("reads a prefixed narrative's insides as narrative, exactly as the default spelling does", () => {
      const inner = '<p><modifierExtension url="urn:x"/>Take 5 mg</p>';
      const prefixed = reading(
        narrative(
          ` xmlns:h="${XHTML}"`,
          '<h:div><h:p><h:modifierExtension url="urn:x"/>Take 5 mg</h:p></h:div>',
        ),
      );
      const dflt = reading(narrative("", `<div xmlns="${XHTML}">${inner}</div>`));
      // Not "the same as the previous release": the same as the twin, which is the bar.
      expect(prefixed.valid).toBe(dflt.valid);
      expect(prefixed.findings).toEqual(dflt.findings);
      expect(prefixed.safeToSummarize).toBe(dflt.safeToSummarize);
      expect(prefixed.issues).toEqual(dflt.issues);
      // The `modifierExtension` is not an XHTML element, so the narrative breaks the R4 narrative
      // rules; what it no longer does is raise a FHIR modifier finding.
      expect(prefixed.findings).toContain("FHIR_NARRATIVE_ELEMENT_ILLEGAL/error");
      expect(narrativeErrorsOnly(prefixed.findings)).toBe(true);
      expect(prefixed.json).toContain("Take 5 mg");
    });

    /**
     * **The sharpest form of the loss, and the one this block closes: prose written BESIDE a
     * capitalized child.**
     *
     * `isResourceName` is a FHIR-vocabulary heuristic (UpperCamelCase names a resource type). The
     * content of `Narrative.div` is XHTML, where it means nothing, and HTML-4-era generators emit
     * `<BR>`, `<TABLE>`, `<P>`. Applied there, `<div>Take 5 mg<BR/></div>` read as a contained `BR`
     * resource: the div's own text nodes are never inspected once the child is taken, so the prose
     * was destroyed with ZERO diagnostics under `valid: true`, and the writer re-emitted the `<div>`
     * stripped of the XHTML namespace so the re-read came back clean.
     *
     * The narrative is taken before the resource-valued branch now. Every spelling is covered,
     * including the one that declares no XHTML namespace at all, which is the spelling a generator
     * that forgot `xmlns` produces.
     */
    it("keeps prose written beside a capitalized child, under every spelling", () => {
      for (const src of [
        narrative("", `<div xmlns="${XHTML}">Take 5 mg<BR/></div>`),
        narrative(` xmlns:h="${XHTML}"`, "<h:div>Take 5 mg<h:BR/></h:div>"),
        narrative("", "<div>Take 5 mg<BR/></div>"),
      ]) {
        const r = reading(src);
        expect(r.json).toContain("Take 5 mg");
        expect(r.xml).toContain("Take 5 mg");
        // `<BR/>` is not XHTML's `br`, so the narrative breaks the R4 rules, and the spelling with
        // no namespace breaks them at its root too; nothing in it was read as a FHIR resource.
        expect(narrativeErrorsOnly(r.findings)).toBe(true);
        expect(r.findings).toContain("FHIR_NARRATIVE_ELEMENT_ILLEGAL/error");
        expect(r.valid).toBe(false);
        // And the re-emitted document re-reads to the same narrative rather than laundering the
        // loss: the XHTML namespace the writer used to strip is carried on the fragment itself.
        expect(divOf(serializeResource(parseResourceXml(r.xml)))).toBe(divOf(r.json));
      }
    });

    it("keeps prose held INSIDE a capitalized child too, under both spellings", () => {
      for (const src of [
        narrative("", `<div xmlns="${XHTML}"><Table>dose 5 mg</Table></div>`),
        narrative(` xmlns:h="${XHTML}"`, "<h:div><h:Table>dose 5 mg</h:Table></h:div>"),
      ]) {
        const { json } = carried(src);
        expect(json).toContain("dose 5 mg");
        expect(json).not.toContain('"resourceType":"Table"');
      }
    });

    /**
     * **WHAT TAKING THE NARRATIVE FIRST COSTS, AND THE YARDSTICK THAT SETTLES IT.**
     *
     * A `<modifierExtension>` written inside a narrative that the reader used to model as FHIR no
     * longer raises `FHIR_UNHANDLED_MODIFIER_EXTENSION`, so such a document goes from `valid: false` to
     * `valid: true`. The only yardstick that settles that is **the same document spelled the other
     * way** -- here, a lowercase child rather than an uppercase one -- not the previous release: an
     * uppercase tag and a lowercase one are the same XHTML element, the finding existed only because
     * the reader read `<Table>` as a FHIR resource type, and the lowercase twin has read
     * `valid: true` all along. Nothing inside `Narrative.div` is a FHIR modifier extension. Since
     * the narrative layer reads the XHTML, both spellings are `valid: false` for the same reason: an
     * element R4 does not allow in a narrative.
     *
     * What this test pins is the two spellings agreeing AT HEAD. The other half, that the lowercase
     * twin read this way on the previous release too, is a cross-version comparison no in-repo test
     * can make; it is measured by `scripts/read-differential.ts` and recorded in the changeset.
     */
    it("reads a capitalized child's insides as narrative, exactly as the lowercase spelling does", () => {
      const upper = reading(
        narrative(
          "",
          `<div xmlns="${XHTML}"><Table><modifierExtension url="urn:x"/></Table></div>`,
        ),
      );
      const lower = reading(
        narrative(
          "",
          `<div xmlns="${XHTML}"><table><modifierExtension url="urn:x"/></table></div>`,
        ),
      );
      expect(upper.valid).toBe(lower.valid);
      expect(upper.findings).toEqual(lower.findings);
      expect(upper.issues).toEqual(lower.issues);
      expect(upper.safeToSummarize).toBe(lower.safeToSummarize);
      expect(upper.findings).toContain("FHIR_NARRATIVE_ELEMENT_ILLEGAL/error");
      expect(narrativeErrorsOnly(upper.findings)).toBe(true);
      // The two differ only in the byte the document wrote, which is preserved on both sides.
      expect(upper.json).toContain("<Table>");
      expect(lower.json).toContain("<table>");
    });

    /**
     * The narrative branch is scoped to `div`, so the resource-valued unwrap is untouched everywhere
     * else -- including for the `contained` and `entry.resource` elements that genuinely do wrap a
     * resource, whose safety-relevant contents must still be read as FHIR.
     */
    it("still unwraps a genuine resource-valued element", () => {
      const resource = parseResourceXml(
        `<Patient ${FHIR_NS}><contained><Observation><status value="entered-in-error"/></Observation></contained></Patient>`,
      );
      expect(serializeResource(resource)).toContain('"resourceType":"Observation"');
    });

    /**
     * The other half of the same harm, reached through the elements that genuinely wrap a resource:
     * the unwrap models the child and nothing else, so character data written beside it is
     * discarded. It is reported now rather than dropped in silence. The text is still **not**
     * preserved -- there is no slot on the model for it, and minting one is a separate decision,
     * which is why `FHIR_UNEXPECTED_XML_CONTENT` documents this as its one lossy site.
     */
    it("reports character data the resource-valued unwrap discards, without doubling a report", () => {
      const at = (src: string) =>
        parseResourceXml(src).warnings.filter(
          (i) =>
            i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT &&
            i.position.expression === "Patient.contained",
        ).length;
      // Text beside the child: base dropped it in silence, this reports it.
      expect(
        at(
          `<Patient ${FHIR_NS}><contained>Take 5 mg<Observation><status value="final"/></Observation></contained></Patient>`,
        ),
      ).toBe(1);
      // The child is modeled AT the wrapper's path, so its own stray text reports at the same
      // location, and base already reported there. This site does not double it: a second identical
      // `code@expression` reads as one report to any consumer keying on the pair. The scope is this
      // site, not the code, which does double at other positions and did on base too.
      expect(
        at(
          `<Patient ${FHIR_NS}><contained>outer<Observation>inner<status value="final"/></Observation></contained></Patient>`,
        ),
      ).toBe(1);
      expect(
        at(
          `<Patient ${FHIR_NS}><contained><Observation>inner<status value="final"/></Observation></contained></Patient>`,
        ),
      ).toBe(1);
      // The OTHER report that lands at this location is the foreign-namespace flag, and an
      // unprefixed foreign wrapper is the shape that has broken a claim in this reader before: its
      // tag IS the FHIR spelling, so it is modeled as `contained` and flagged, and the stray-text
      // report would be the second at the same position.
      expect(
        at(
          `<Patient ${FHIR_NS}><contained xmlns="urn:vendor">outer<AllergyIntolerance><id value="a"/></AllergyIntolerance></contained></Patient>`,
        ),
      ).toBe(1);
    });

    /**
     * `PRE-EXISTING`, identical on the previous release, and pinned rather than argued.
     *
     * The narrative is recognised by its expanded name, and an expanded name is case-sensitive:
     * `{xhtml}DIV` is not `{xhtml}div`. So an HTML-4-era generator that uppercases the wrapper as
     * well as its children still loses the prose. It is not silent (the element is reported as
     * content from another vocabulary), but it is lost, and the realism argument for `<BR>` is the
     * same argument for `<DIV>`. Recovering it means matching a FHIR element name case-insensitively,
     * which is a decision about the whole reader rather than about the narrative.
     */
    it("still loses prose under an uppercase <DIV>, and says so exactly once", () => {
      const resource = parseResourceXml(
        narrative("", `<DIV xmlns="${XHTML}">Take 5 mg<BR/></DIV>`),
      );
      const issues = resource.warnings;
      // The prose is gone from the model, and the writer refuses rather than re-emit a document that
      // reads clean: the loss is still a loss, but it no longer launders.
      expect(() => serializeResource(resource)).toThrow(FhirSerializeError);
      expect(droppedText(resource, "Patient")).not.toHaveLength(0);
      // Foreign vocabulary AND discarded text at one position, reached through the unwrap, which is
      // the one site that checks: one report, not two. Elsewhere the code does double, unchanged.
      expect(
        issues.filter((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT),
      ).toHaveLength(1);
    });

    it("reports two spellings of the narrative as the repeat they are, rather than dropping one", () => {
      const resource = parseResourceXml(
        narrative(` xmlns:h="${XHTML}"`, `<div xmlns="${XHTML}">A</div><h:div>B</h:div>`),
      );
      const issues = resource.warnings;
      // Both are `{xhtml}div`, so they are one element written twice: grouped, both kept, and the
      // widened count reported exactly as it is for any other mixed spelling.
      expect(issues.map((i) => i.code)).toContain(FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING);
      const json = serializeResource(resource);
      expect(json).toContain(">A<");
      expect(json).toContain(">B<");
    });
  });

  /**
   * The other side of the same predicate, and the limit of the separation above.
   *
   * A foreign element reached by a **default** declaration (`<extension xmlns="urn:vendor">`) has no
   * prefix, so its tag IS the FHIR spelling. It therefore does everything the prefixed case cannot:
   * it groups with a FHIR sibling, satisfies the `extension` test, reads as a resource name, and
   * reads as the narrative `div`. That is not a regression, it is what a reader that did not resolve
   * namespaces at all already did, and these pin it as the residual it is.
   *
   * **What must hold is that none of it is silent.** `FHIR_UNEXPECTED_XML_CONTENT` is raised at every one
   * of those positions, which is the guarantee that covers all foreign content rather than only the
   * prefixed half. These four documents each lost that diagnostic once, because the extension and
   * resource-unwrap branches modeled a child without passing it through the flagging site.
   */
  describe("UNPREFIXED foreign content is modeled as FHIR, and is always reported", () => {
    const at = (
      issues: readonly { code: string; position: { expression: string } }[],
      code: string,
    ) => issues.filter((i) => i.code === code).map((i) => i.position.expression);

    it("reports a foreign extension it promotes into a primitive's extensions", () => {
      const resource = parseResourceXml(
        `<Patient ${FHIR_NS}><birthDate value="1980-01-01"><extension xmlns="urn:vendor" url="urn:x"><valueBoolean value="true"/></extension></birthDate></Patient>`,
      );
      const issues = resource.warnings;
      // It IS modeled as a FHIR extension: unprefixed, so there is no tag to keep it apart. The
      // model is read with its mark taken off, because both writers refuse the marked model.
      expect(serializeResource(withoutForeignMarks(resource))).toContain('"extension"');
      expect(() => serializeResource(resource)).toThrow(FhirSerializeError);
      // And it is reported at exactly the position it was promoted into.
      expect(at(issues, FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toContain(
        "Patient.birthDate.extension[0]",
      );
    });

    it("reports a foreign resource it unwraps as a contained resource", () => {
      const resource = parseResourceXml(
        `<Patient ${FHIR_NS}><contained><Patient xmlns="urn:vendor"><active value="true"/></Patient></contained></Patient>`,
      );
      const issues = resource.warnings;
      expect(serializeResource(withoutForeignMarks(resource))).toContain(
        '"resourceType":"Patient"',
      );
      expect(() => serializeResource(resource)).toThrow(FhirSerializeError);
      expect(at(issues, FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toContain(
        "Patient.contained",
      );
    });

    it("reports a foreign element it joins to a FHIR element's occurrences", () => {
      const resource = parseResourceXml(
        `<Patient ${FHIR_NS}><name><given value="Peter"/></name><name xmlns="urn:vendor"><given value="Jane"/></name></Patient>`,
      );
      const issues = resource.warnings;
      expect(serializeResource(withoutForeignMarks(resource))).toBe(
        '{"resourceType":"Patient","name":[{"given":"Peter"},{"given":"Jane"}]}',
      );
      expect(() => serializeResource(resource)).toThrow(FhirSerializeError);
      expect(at(issues, FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toContain(
        "Patient.name[1]",
      );
    });

    it("reports a foreign div it stores as Narrative.div", () => {
      const resource = parseResourceXml(
        `<Patient ${FHIR_NS}><text><status value="generated"/><div xmlns="urn:vendor">Hi</div></text></Patient>`,
      );
      const issues = resource.warnings;
      expect(serializeResource(withoutForeignMarks(resource))).toContain('"div"');
      expect(() => serializeResource(resource)).toThrow(FhirSerializeError);
      expect(at(issues, FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toContain(
        "Patient.text.div",
      );
    });
  });

  /**
   * Resolving prefixes widens what a `0..1` reader sees: an element written under two spellings of
   * one namespace has two occurrences where a raw-tag read saw one of each name. That is the right
   * reading, but a check that reads a single value gets nothing from a repeat, so the widening is
   * reported rather than left to be discovered downstream.
   */
  describe("a widened read window is reported, not silent", () => {
    it("reports the element whose occurrences were spelled more than one way", () => {
      const issues = parseResourceXml(
        `<Observation ${FHIR_NS} xmlns:z="http://hl7.org/fhir"><status value="final"/><z:status value="amended"/></Observation>`,
      ).warnings;
      expect(
        issues
          .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)
          .map((i) => i.position.expression),
      ).toEqual(["Observation.status"]);
    });

    it("names the element once, not once per occurrence", () => {
      const issues = parseResourceXml(
        `<Patient ${FHIR_NS} xmlns:z="http://hl7.org/fhir"><name><family value="a"/></name>` +
          `<z:name><family value="b"/></z:name><z:name><family value="c"/></z:name></Patient>`,
      ).warnings;
      expect(
        issues.filter((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING),
      ).toHaveLength(1);
    });

    it("says nothing when every occurrence is spelled the same way", () => {
      // A genuine repeat, one spelling: the count came from the content, so there is nothing to say.
      const issues = parseResourceXml(
        `<Patient ${FHIR_NS}><name><family value="a"/></name><name><family value="b"/></name></Patient>`,
      ).warnings;
      expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)).toBe(false);
    });

    /**
     * THE NARRATIVE IS THE ONE ELEMENT FHIR PUTS IN ANOTHER NAMESPACE, SO IT IS THE ONE GROUP TWO
     * DIFFERENT EXPANDED NAMES CAN REACH WITH NO REBINDING AT ALL.
     *
     * `modelNameOf` tests `isNarrativeDiv` FIRST and models the narrative as `div` under every
     * spelling of the XHTML namespace, so a `<div/>` that is simply in its FHIR parent's namespace
     * groups with it under one name. `{http://www.w3.org/1999/xhtml}div` and
     * `{http://hl7.org/fhir}div` are two distinct expanded names (Namespaces in XML 1.0 §6.1)
     * arriving under one tag, so a tag-only comparison had nothing to compare and this read came
     * back with ZERO diagnostics, `valid: true`, over a document whose narrative slot is no longer
     * readable. `Narrative.div` is `0..1`, so this is the sharpest instance of the widening the
     * report exists for: a single-value read of the narrative now yields nothing rather than the
     * prose the document actually carried.
     */
    it("reports a FHIR-namespace `div` that merges into the narrative beside the real one", () => {
      const XHTML_NS = "http://www.w3.org/1999/xhtml";
      const doc =
        `<Composition ${FHIR_NS}><text><status value="generated"/>` +
        `<div xmlns="${XHTML_NS}">Take 5 mg</div><div/></text></Composition>`;
      const resource = parseResourceXml(doc);
      const issues = resource.warnings;
      expect(
        issues
          .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)
          .map((i) => i.position.expression),
      ).toEqual(["Composition.text.div"]);
      // The merge itself is unchanged and is still the reading: dropping the grouping would be a
      // silent first-wins loss, because the XML reader has no `duplicates` mechanism. What the
      // report buys is that the widening is no longer invisible.
      const text = req(getProperty(resource, "text"));
      const div = isComplex(text) ? getProperty(text, "div") : undefined;
      expect(div !== undefined && isList(div) && div.items.length).toBe(2);
      // The narrative prose is still carried, and the intruder is still distinguishable by its own
      // namespace declaration, so nothing was dropped: only the count changed.
      expect(serializeResourceXml(resource)).toBe(
        `<Composition ${FHIR_NS}><text><status value="generated"/>` +
          `<div xmlns="${XHTML_NS}">Take 5 mg</div><div xmlns="http://hl7.org/fhir"/></text></Composition>`,
      );
    });

    it("says nothing about a conformant narrative, which is the only legitimate namespace change", () => {
      // The guard against the assertion above being a false alarm on every real document: one
      // narrative in XHTML inside a FHIR `text` is a single occurrence, so no group holds two
      // expanded names and nothing is reported.
      const XHTML_NS = "http://www.w3.org/1999/xhtml";
      const issues = parseResourceXml(
        `<Composition ${FHIR_NS}><text><status value="generated"/>` +
          `<div xmlns="${XHTML_NS}">Take 5 mg</div></text></Composition>`,
      ).warnings;
      expect(issues).toEqual([]);
    });

    /**
     * THE ROUTE IS NOT A LIST OF TWO, AND THIS IS THE ONE THAT PROVES IT.
     *
     * An element reached by a **default** `xmlns` re-declaration has no prefix to keep, so its tag
     * IS the FHIR spelling and its model name is that verbatim tag: it groups with its FHIR namesake
     * under one name, one tag, two namespaces. A first draft of the docblock on this comparison said
     * there were exactly two routes while the differential corpus was already exercising this one,
     * which is the "universal written wider than the code" this reader keeps producing. The count is
     * not written down anywhere now, and this pins why.
     */
    it.each([
      {
        label: "a repeating element",
        inner: `<name><family value="a"/></name><name xmlns="urn:vendor"/>`,
        at: "Patient.name",
      },
      {
        label: "a resource-valued element",
        inner:
          `<contained><Observation><status value="final"/></Observation></contained>` +
          `<contained xmlns="urn:vendor"><X/></contained>`,
        at: "Patient.contained",
      },
    ])(
      "reports a default-declared foreign $label grouping with its FHIR namesake",
      ({ inner, at }) => {
        const issues = parseResourceXml(`<Patient ${FHIR_NS}>${inner}</Patient>`).warnings;
        expect(
          issues
            .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)
            .map((i) => i.position.expression),
        ).toEqual([at]);
        // The group already carried this, and it stays the code to read for "that one is foreign".
        expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)).toBe(
          true,
        );
      },
    );

    it("says nothing when the second spelling is a different namespace", () => {
      // Prefixed foreign content is a different name, so it never joined the group in the first
      // place and no window widened.
      const issues = parseResourceXml(
        `<Patient ${FHIR_NS} xmlns:v="urn:vendor"><name><family value="a"/></name><v:name><family value="b"/></v:name></Patient>`,
      ).warnings;
      expect(issues.some((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)).toBe(false);
    });

    /**
     * The measured case. A `Reference.reference` written under two spellings reads as a repeat, and
     * `FHIR_REFERENCE_UNRESOLVED` is a single-value read, so the finding a one-spelling document raises
     * disappears. It is the disappearance that had to stop being silent, not the repeat.
     */
    it("accompanies a finding that a single-value read drops on a repeat", () => {
      const doc = (second: string) =>
        `<Bundle ${FHIR_NS} xmlns:z="http://hl7.org/fhir"><id value="b1"/><type value="collection"/>` +
        `<entry><fullUrl value="urn:uuid:1"/><resource><Patient><id value="1"/>` +
        `<managingOrganization><reference value="Organization/2"/>${second}</managingOrganization>` +
        `</Patient></resource></entry>` +
        `<entry><fullUrl value="https://ex.org/fhir/Observation/9"/><resource><Observation>` +
        `<id value="9"/><status value="final"/><subject><reference value="Patient/1"/></subject>` +
        `</Observation></resource></entry></Bundle>`;
      const one = parseResourceXml(doc(""));
      const two = parseResourceXml(doc('<z:reference value="Organization/2"/>'));
      const codes = (r: FhirComplex) => validateResource(r).issues.map((i) => i.code);
      expect(codes(one)).toContain("FHIR_REFERENCE_UNRESOLVED");
      expect(codes(two)).not.toContain("FHIR_REFERENCE_UNRESOLVED");
      expect(
        two.warnings
          .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)
          .map((i) => i.position.expression),
      ).toEqual(["Bundle.entry[0].resource.managingOrganization.reference"]);
    });
  });

  it("resolves xml:lang without treating `xml` as an undeclared prefix", () => {
    const issues = parseResourceXml(
      `<Patient ${FHIR_NS}><name xml:lang="en"><family value="Roe"/></name></Patient>`,
    ).warnings;
    // The attribute is still unmodeled (FHIR carries language in an element), but it is reported as
    // an unknown attribute rather than as an unresolvable namespace.
    expect(issues.map((i) => i.code)).toEqual([FHIR_WARNING_CODES.FHIR_UNKNOWN_PROPERTY]);
  });

  /**
   * TWO DECLARED RESIDUALS OF THE EXPANDED-NAME RULE, PINNED AS THE BEHAVIOUR THEY ARE.
   *
   * Neither is a claim that the reading is right. Both are gaps this repo has filed and reproduced,
   * and the reason they are asserted here is that prose alone had recorded them as "pinned by a
   * test" when no test existed, so the next reader believed a guard that was not there.
   *
   * **These are characterization tests: if you CLOSE one of these residuals, the test below must go
   * red and you must update it in the same change.** That is the whole point. What they forbid is a
   * silent change of behaviour at a position the reader is known to read imperfectly, in either
   * direction: closing the gap, or widening it.
   *
   * **(1) HAS SINCE BEEN CLOSED, AND THIS IS WHAT THAT LOOKS LIKE.** The merge itself is unchanged,
   * because dropping the grouping would be a silent first-wins loss (the XML reader has no
   * `duplicates` mechanism), so the arm taken was to REPORT it: `reportMixedSpelling` now compares
   * the expanded name and not the tag alone. The assertions below moved from "says nothing" to
   * "says this", in the change that made it true. Its round trip through the XML writer, which lost
   * that report, is now refused rather than written. (2) has since been closed as well, below.
   */
  describe("declared residuals, pinned so they cannot move in silence", () => {
    /**
     * (1) The grouping keys on the MODEL NAME, and the model name of a foreign element **other than
     * the narrative `div`** is its tag verbatim (`modelNameOf` tests `isNarrativeDiv` first, and
     * that one is modeled as `div` under every spelling of the XHTML namespace, so it CAN join a
     * FHIR-namespace `div` group). A prefix rebound
     * between siblings gives two elements one tag, so `{urn:a}x` and `{urn:b}x` (two distinct
     * expanded names, Namespaces in XML 1.0 §6.1) land in one group and read as one element
     * repeated. `isForeign` compares namespaces and this grouping does not, so the expanded-name
     * argument that governs foreign-versus-FHIR separation does not reach the grouping.
     *
     * The merge is still the reading. What changed is that it is no longer silent: the report now
     * compares the namespace as well as the tag, so **both** the prefixed spelling (different tags)
     * and this one (same tag, different bindings) draw `FHIR_MIXED_XML_SPELLING`. The harm is bounded by
     * the flag rather than by the name: both occurrences are foreign to the FHIR parent, so both are
     * reported, and neither can be mistaken for the FHIR element beside them. What is still lost in
     * the MODEL is the distinction BETWEEN THE TWO VENDOR VOCABULARIES, and only the issue list says
     * a second one was ever there.
     */
    describe("a prefix rebound between siblings merges two expanded names", () => {
      const REBOUND =
        `<Observation ${FHIR_NS}><status value="final"/>` +
        `<p:x xmlns:p="urn:a" value="1"/><p:x xmlns:p="urn:b" value="2"/></Observation>`;

      it("reads {urn:a}x and {urn:b}x as ONE property with two occurrences", () => {
        const resource = parseResourceXml(REBOUND);
        expect(resource.properties.map((p) => p.name)).toEqual(["resourceType", "status", "p:x"]);
        const merged = req(resource.properties.find((p) => p.name === "p:x")).value;
        expect(isList(merged) && merged.items.length).toBe(2);
        // The model, and therefore every consumer of it, cannot tell the two namespaces apart.
        expect(serializeResource(withoutForeignMarks(resource))).toBe(
          '{"resourceType":"Observation","status":"final","p:x":["1","2"]}',
        );
      });

      /**
       * AND THE XML WRITER NOW REFUSES IT, RATHER THAN LOSE THE REPORT.
       *
       * `serializeResourceXml` used to emit the model name verbatim with no binding to emit beside
       * it, so `<p:x xmlns:p="urn:a"/>` and `<p:x xmlns:p="urn:b"/>` came back as two `<p:x/>` with
       * `p` bound to nothing, measured at the pin as
       * `<Observation xmlns="http://hl7.org/fhir"><status value="final"/><p:x value="1"/><p:x value="2"/></Observation>`.
       * Re-reading that, the two occurrences shared one expanded name, so `FHIR_MIXED_XML_SPELLING` was
       * gone. The binding is still not modeled; what closed is the write of a name whose prefix the
       * output cannot declare, which is refused at the tag site on its own code. The read above and
       * the report beside it are untouched. `serializeResource` used to write the model; it now
       * refuses it too, because both occurrences carry the reader's foreign-namespace mark.
       */
      it("AC-1, AC-3: refuses the XML write rather than lose that report, because the bindings are not modeled", () => {
        const resource = parseResourceXml(REBOUND);
        let refused: unknown;
        try {
          serializeResourceXml(resource);
        } catch (err) {
          refused = err;
        }
        expect(refused).toBeInstanceOf(FhirSerializeError);
        expect((refused as FhirSerializeError).code).toBe(
          FHIR_SERIALIZE_ERROR_CODES.FHIR_UNSERIALIZABLE_PREFIXED_NAME,
        );
        expect((refused as FhirSerializeError).locations).toEqual([
          "Observation.<withheld>[0]",
          "Observation.<withheld>[1]",
        ]);
        // The JSON writer refuses it as well, on the foreign-namespace code.
        let viaJson: unknown;
        try {
          serializeResource(resource);
        } catch (err) {
          viaJson = err;
        }
        expect(viaJson).toBeInstanceOf(FhirSerializeError);
        expect((viaJson as FhirSerializeError).code).toBe(
          FHIR_SERIALIZE_ERROR_CODES.FHIR_UNSERIALIZABLE_FOREIGN_NAMESPACE,
        );
        expect((viaJson as FhirSerializeError).locations).toEqual([
          "Observation.<withheld>[0]",
          "Observation.<withheld>[1]",
        ]);
      });

      it("reports the merge, because that report keys on the namespace as well as the tag", () => {
        const issues = parseResourceXml(REBOUND).warnings;
        // `FHIR_MIXED_XML_SPELLING` fires when one group's occurrences did not all arrive under the same
        // EXPANDED name. Here the two tags are identical and it is the BINDING that differs, which
        // is exactly the case a tag-only comparison was silent about. The model still cannot tell
        // the two namespaces apart, and that is what this says out loud.
        expect(
          issues
            .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)
            .map((i) => i.position.expression),
        ).toEqual(["Observation.<withheld>"]);
      });

      it("still flags both occurrences as foreign, which is what bounds the harm", () => {
        const issues = parseResourceXml(REBOUND).warnings;
        // The location withholds the tag (a colon is not a FHIR name), so the report addresses the
        // position rather than echoing the vendor spelling back.
        expect(
          issues
            .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)
            .map((i) => i.position.expression),
        ).toEqual(["Observation.<withheld>[0]", "Observation.<withheld>[1]"]);
        // Nothing was absorbed into the FHIR element beside it.
        const resource = parseResourceXml(REBOUND);
        expect(readSafety(resource).status).toBe("final");
      });
    });

    /**
     * (2) HAS SINCE BEEN CLOSED, AND THIS IS WHAT THAT LOOKS LIKE. What it used to pin, measured at
     * `2ac2d72`: a foreign ROOT was read as the FHIR resource its local name spells, flagged once at
     * the root, and then re-emitted by the conservative writer under the FHIR namespace with no
     * trace of the vendor one. The flag was the only thing in the whole reading that said the
     * document was not FHIR, and it lived in the issue list rather than in the model, so **one write
     * and one re-read left a document that read as authoritative FHIR with nothing to say it was
     * ever anything else** -- the re-read's issue list was `[]` and its re-emission was byte-identical
     * to the same resource authored in FHIR from the start.
     *
     * The arm taken is the WRITE REFUSAL, in the shape of the dropped-text one: the reader marks the
     * root it already flags, and `serializeResourceXml` declines rather than emitting a document that
     * re-reads clean. That withdraws an XML round trip for this class, which is the cost four
     * refusals beside it already pay; `serializeResource` is untouched, so that route stays open.
     * Recovering the vocabulary instead -- carrying the root's namespace in the model and writing it
     * back -- was the other arm and is NOT what shipped: see the notes.
     *
     * **The class is the RESOLVABLE half of `rootIsForeign`, both spellings of it.** A bound prefix
     * (`<v:Observation xmlns:v="urn:vendor">`) and a default declaration
     * (`<Observation xmlns="urn:vendor">`) resolve the root to the same non-FHIR namespace and are
     * refused on the same code; the second is the older, default-spelling half of the same residual
     * and was not pinned here before.
     *
     * **`rootIsForeign` also covers an UNBOUND prefix, and that root is NOT in this class.** It reads
     * differently in every respect: the tag is kept verbatim, so the resource is modeled as
     * `v:Observation`, its children are foreign to it in turn and are flagged too, and the locations
     * withhold the unresolvable name. Its XML write is refused too, but on a code of its own
     * (`FHIR_UNSERIALIZABLE_PREFIXED_NAME`, at the tag sites, beside `xml-tag-name.test.ts`), and none of
     * the sentences here reach it. A root declaring **no** namespace at all is not in either class:
     * it is read as FHIR, unflagged, and still written, on purpose.
     */
    describe("a foreign root is refused by the XML writer rather than laundered", () => {
      // The document carries `code` as well as `status` so that it is conformant against the
      // built-in Observation element table: the flag under test is the ONLY thing separating this
      // document from FHIR, and a mandatory element it happened not to carry would muddy that.
      const VENDOR_ROOT =
        `<v:Observation xmlns:v="urn:vendor">` +
        `<v:id value="o1"/><v:status value="entered-in-error"/>` +
        `<v:code><v:text value="synthetic"/></v:code></v:Observation>`;
      // The same root reached by a default declaration rather than a bound prefix: the older half of
      // the same residual, which laundered identically at base.
      const VENDOR_DEFAULT_NS =
        `<Observation xmlns="urn:vendor">` +
        `<id value="o1"/><status value="entered-in-error"/>` +
        `<code><text value="synthetic"/></code></Observation>`;
      // What base emitted for either of them, and what nothing emits now.
      const LAUNDERED =
        `<Observation ${FHIR_NS}><id value="o1"/><status value="entered-in-error"/>` +
        `<code><text value="synthetic"/></code></Observation>`;

      /** The refusal a call to `serializeResourceXml` raised, or `undefined` if it returned. */
      function refusalOf(resource: FhirComplex): FhirSerializeError | undefined {
        try {
          serializeResourceXml(resource);
          return undefined;
        } catch (err) {
          return err instanceof FhirSerializeError ? err : undefined;
        }
      }

      it("flags the root, once, and reports nothing else about the vocabulary", () => {
        // The READ is unchanged by the closure: the same one warning, at the same location, and the
        // document is still `valid` on the way in. Nothing was tightened into a read-side refusal.
        const issues = parseResourceXml(VENDOR_ROOT).warnings;
        expect(issues).toEqual([
          {
            code: FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT,
            message: expect.any(String) as string,
            position: { expression: "Observation" },
          },
        ]);
        expect(validateResource(parseResourceXml(VENDOR_ROOT)).valid).toBe(true);
      });

      it("marks the root in the model, so the writer can see what the issue list said", () => {
        // The flag alone could not reach the writer: it lives in the issue list, which the model
        // does not carry. This is the marker that closes that gap, and it is a marker and not the
        // vocabulary: a literal `true`, carrying no namespace, no tag and no value.
        const resource = parseResourceXml(VENDOR_ROOT);
        expect(isForeignRoot(resource)).toBe(true);
        expect(resource.foreignRoot).toBe(true);
        expect(isForeignRoot(parseResourceXml(VENDOR_DEFAULT_NS))).toBe(true);
        // Not set anywhere else: a FHIR root, and every element below any root, is unmarked.
        const fhirRooted = parseResourceXml(LAUNDERED);
        expect(isForeignRoot(fhirRooted)).toBe(false);
        expect(isForeignRoot(req(getProperty(parseResourceXml(VENDOR_ROOT), "code")))).toBe(false);
      });

      it("REFUSES to write it to XML, so there is no laundered document to re-read", () => {
        const resource = parseResourceXml(VENDOR_ROOT);
        const refusal = refusalOf(resource);
        expect(refusal).toBeInstanceOf(FhirSerializeError);
        expect(refusal?.code).toBe(FHIR_SERIALIZE_ERROR_CODES.FHIR_UNSERIALIZABLE_FOREIGN_ROOT);
        expect(refusal?.locations).toEqual(["Observation"]);
        // The thing base emitted here is what the refusal exists to stop, so it is named rather than
        // implied: nothing produces it now.
        expect(() => serializeResourceXml(resource)).toThrow(FhirSerializeError);
        expect(parseResourceXml(LAUNDERED).warnings).toEqual([]);
      });

      it("refuses the default-declaration spelling of the same root, on the same code", () => {
        const resource = parseResourceXml(VENDOR_DEFAULT_NS);
        const refusal = refusalOf(resource);
        // Asserted present before its code is read, so this cannot pass by comparing one `undefined`
        // to another on a tree where neither the refusal nor the code exists.
        expect(refusal).toBeInstanceOf(FhirSerializeError);
        expect(refusal?.code).toBe(FHIR_SERIALIZE_ERROR_CODES.FHIR_UNSERIALIZABLE_FOREIGN_ROOT);
        expect(refusal?.locations).toEqual(["Observation"]);
      });

      it("carries no document content in the refusal: no namespace, no tag, no value", () => {
        const refusal = refusalOf(parseResourceXml(VENDOR_ROOT));
        expect(refusal).toBeInstanceOf(FhirSerializeError);
        const surface = `${String(refusal?.message)} ${(refusal?.locations ?? []).join(" ")}`;
        // The namespace URI is document content and is the one thing this residual is about; the
        // prefixed tag is the document's own spelling; the rest are values the document wrote.
        for (const content of [
          "urn:vendor",
          "v:Observation",
          "v:",
          "entered-in-error",
          "o1",
          "synthetic",
        ]) {
          expect(surface).not.toContain(content);
        }
      });

      it("withholds a root name that is not shaped like a published resource type", () => {
        // The location is the bounded root path every write-path refusal here uses, so a root whose
        // local name does not match the published shape of a resource type is not echoed at all.
        const resource = parseResourceXml(`<v:not_a_type xmlns:v="urn:vendor"/>`);
        expect(refusalOf(resource)?.locations).toEqual(["<withheld>"]);
      });

      it("refuses it wherever it is composed into a document, not only at a root", () => {
        // Parse-then-compose is ordinary use of the public API, and a vendor-rooted resource dropped
        // into a Bundle launders exactly as it did at a root. The walk is the same deep one the
        // refusals beside this use.
        const resource = parseResourceXml(VENDOR_ROOT);
        const bundle = complex([
          { name: "resourceType", value: primitive("Bundle") },
          { name: "type", value: primitive("collection") },
          {
            name: "entry",
            value: list([complex([{ name: "resource", value: resource }])]),
          },
        ]);
        const refusal = refusalOf(bundle);
        expect(refusal).toBeInstanceOf(FhirSerializeError);
        expect(refusal?.code).toBe(FHIR_SERIALIZE_ERROR_CODES.FHIR_UNSERIALIZABLE_FOREIGN_ROOT);
        expect(refusal?.locations).toEqual(["Bundle.entry[0].resource"]);
      });

      it("keeps the code a refusal raised before it, so no existing case moves onto this one", () => {
        // This refusal is raised last of all. A vendor root that ALSO carries dropped character data
        // reports the dropped-text code, exactly as it did at base.
        const resource = parseResourceXml(
          `<v:Observation xmlns:v="urn:vendor"><v:status>entered-in-error</v:status></v:Observation>`,
        );
        expect(refusalOf(resource)?.code).toBe(
          FHIR_SERIALIZE_ERROR_CODES.FHIR_DROPPED_ELEMENT_TEXT,
        );
      });

      it("refuses it in the JSON writer as well, on the same code", () => {
        // This was a pinned gap: `serializeResource` emitted
        // '{"resourceType":"Observation","id":"o1","status":"entered-in-error",...}', whose re-read
        // carried an empty issue list and read safe. JSON has no namespace to keep the vocabulary
        // in, so that writer now refuses the marked root too.
        const resource = parseResourceXml(VENDOR_ROOT);
        let refused: unknown;
        try {
          serializeResource(resource);
        } catch (err) {
          refused = err;
        }
        expect(refused).toBeInstanceOf(FhirSerializeError);
        expect((refused as FhirSerializeError).code).toBe(
          FHIR_SERIALIZE_ERROR_CODES.FHIR_UNSERIALIZABLE_FOREIGN_ROOT,
        );
        expect((refused as FhirSerializeError).locations).toEqual(["Observation"]);
      });

      it("still round-trips a document that is not of the refused class", () => {
        // The cost is bounded to the declared class. The same resource authored in FHIR round-trips
        // byte-identically, as it always did.
        const resource = parseResourceXml(LAUNDERED);
        expect(serializeResourceXml(resource)).toBe(LAUNDERED);
        expect(parseResourceXml(serializeResourceXml(resource)).warnings).toEqual([]);
      });

      it("leaves a root that declares no namespace exactly as it is", () => {
        // The root is the one element with its own rule: a document declaring no namespace is still
        // read as FHIR, still unflagged, still written. That is not tightened into a refusal here.
        const NO_NS = `<Observation><id value="o1"/><status value="final"/></Observation>`;
        const resource = parseResourceXml(NO_NS);
        const issues = resource.warnings;
        expect(issues).toEqual([]);
        expect(isForeignRoot(resource)).toBe(false);
        expect(serializeResourceXml(resource)).toBe(
          `<Observation ${FHIR_NS}><id value="o1"/><status value="final"/></Observation>`,
        );
      });

      it("AC-1, AC-3: reads an unbound-prefix root exactly as before, and refuses to write it", () => {
        // The other half of `rootIsForeign`: modeled under the verbatim tag, flagged at three
        // withheld locations and NOT marked, all unmoved. The pin wrote it as
        // `<v:Observation xmlns="http://hl7.org/fhir"><v:id value="o1"/>...`, the prefix bound to
        // nothing; that write is refused now, on the prefix code rather than the foreign-root one.
        const UNBOUND = `<v:Observation><v:id value="o1"/><v:status value="final"/></v:Observation>`;
        const resource = parseResourceXml(UNBOUND);
        const issues = resource.warnings;
        expect(issues.map((i) => i.position.expression)).toEqual([
          "<withheld>",
          "<withheld>.<withheld>",
          "<withheld>.<withheld>",
        ]);
        expect(isForeignRoot(resource)).toBe(false);
        const refusal = refusalOf(resource);
        expect(refusal).toBeInstanceOf(FhirSerializeError);
        expect(refusal?.code).toBe(FHIR_SERIALIZE_ERROR_CODES.FHIR_UNSERIALIZABLE_PREFIXED_NAME);
        expect(refusal?.locations).toEqual(["<withheld>", "<withheld>.<withheld>"]);
      });
    });
  });
});

/**
 * THE READ SIDE OF THE PREFIX REFUSAL, PINNED AT THE VALUES THE PIN RETURNED.
 *
 * The refusal lives in the XML writer and nothing on the read path moved with it. Every document
 * that refusal is measured on is read here, and each reading (the issues, the `validateResource`
 * verdict and the full `readSafety` readout) is asserted at the value measured at the pin before any
 * source changed, so a change that moved a read to make the refusal look better would show here.
 * All documents here are synthetic.
 *
 * One reading has moved since, in the fail-closed direction only and for a reason of its own: the
 * readout now lists an element the definitions do not define on `notAssessed`, so D1, D3 and the
 * M1 documents, each holding a foreign element at a modeled root, decline (`FOREIGN_MEMBER`). The
 * issues and the validator's findings are as the pin measured them.
 */
describe("AC-8: reading every document the prefix refusal is measured on is unchanged", () => {
  const D1 =
    `<Observation ${FHIR_NS}><status value="final"/>` +
    `<p:x xmlns:p="urn:a" value="1"/><p:x xmlns:p="urn:b" value="2"/></Observation>`;
  const D2 = `<v:Observation><v:id value="o1"/><v:status value="final"/></v:Observation>`;
  const D3 =
    `<Observation ${FHIR_NS}><status value="final"/>` +
    `<v:x xmlns:v="urn:vendor" value="1"/></Observation>`;

  /** The readout fields every one of these documents reads empty, as measured at the pin. */
  const QUIET = {
    retracted: false,
    noKnownAllergy: false,
    negations: [],
    unhandledModifierExtensions: [],
    modifierElements: [],
    // Two readout fields of the modifier-element readout; none of these documents is a
    // MedicationRequest, so both read empty and nothing measured at the pin moves.
    intents: [],
    // Two readout fields of the datatype `use` readout; no covered position in these
    // documents carries a `use`, so both read empty and nothing measured at the pin moves.
    datatypeUses: [],
    shadowedProperties: [],
    arrayWrappedScalars: [],
    nestedArrays: [],
    droppedText: [],
    unreadableBooleans: [],
    nearMissNegationCodes: [],
    unreadableNegationCodes: [],
    unreadableIntents: [],
    unreadableDatatypeUses: [],
    absenceMarkers: [],
    unreadableAbsenceMarkers: [],
    conflictingAbsenceMarkers: [],
    // A readout field added for resource roots of a type the safety layer does not model. Every
    // document here but D2 is of a modeled type, so it reads empty and nothing measured moves.
    notAssessed: [],
    safeToSummarize: true,
  };
  /**
   * The readout of a modeled document holding one prefixed foreign element at its top level. Since
   * the readout lists an element the definitions do not define on `notAssessed`, that element is
   * listed there and the readout declines; at the pin it was affirmed.
   */
  const FOREIGN_MEMBER = (type: string) => ({
    notAssessed: [`${type}.<withheld>`],
    safeToSummarize: false,
  });
  const OBSERVATION_FINDINGS = [
    {
      code: "FHIR_UNKNOWN_ELEMENT",
      severity: "warning",
      type: "structure",
      expression: "Observation.<withheld>",
    },
    {
      code: "FHIR_CARDINALITY_MIN",
      severity: "error",
      type: "required",
      expression: "Observation.code",
    },
  ];
  const PATIENT_READ = {
    issues: [],
    valid: true,
    findings: [
      {
        code: "FHIR_UNKNOWN_ELEMENT",
        severity: "warning",
        type: "structure",
        expression: "Patient.<withheld>",
      },
    ],
    safety: { ...QUIET, resourceType: "Patient", ...FOREIGN_MEMBER("Patient") },
  };

  const READS = [
    [
      "D1",
      () => parseResourceXml(D1),
      {
        issues: [
          {
            code: "FHIR_MIXED_XML_SPELLING",
            message: expect.any(String) as string,
            position: { expression: "Observation.<withheld>" },
          },
          {
            code: "FHIR_UNEXPECTED_XML_CONTENT",
            message: expect.any(String) as string,
            position: { expression: "Observation.<withheld>[0]" },
          },
          {
            code: "FHIR_UNEXPECTED_XML_CONTENT",
            message: expect.any(String) as string,
            position: { expression: "Observation.<withheld>[1]" },
          },
        ],
        valid: false,
        findings: OBSERVATION_FINDINGS,
        safety: {
          ...QUIET,
          resourceType: "Observation",
          status: "final",
          ...FOREIGN_MEMBER("Observation"),
        },
      },
    ],
    [
      "D2",
      () => parseResourceXml(D2),
      {
        issues: [
          {
            code: "FHIR_UNEXPECTED_XML_CONTENT",
            message: expect.any(String) as string,
            position: { expression: "<withheld>" },
          },
          {
            code: "FHIR_UNEXPECTED_XML_CONTENT",
            message: expect.any(String) as string,
            position: { expression: "<withheld>.<withheld>" },
          },
          {
            code: "FHIR_UNEXPECTED_XML_CONTENT",
            message: expect.any(String) as string,
            position: { expression: "<withheld>.<withheld>" },
          },
        ],
        valid: true,
        findings: [
          {
            code: "FHIR_RESOURCE_NOT_MODELED",
            severity: "information",
            type: "informational",
            expression: "<withheld>",
          },
        ],
        // D2's root names no type the safety layer models, so the readout no longer affirms it.
        safety: {
          ...QUIET,
          resourceType: "<withheld>",
          notAssessed: ["<withheld>"],
          safeToSummarize: false,
        },
      },
    ],
    [
      "D3",
      () => parseResourceXml(D3),
      {
        issues: [
          {
            code: "FHIR_UNEXPECTED_XML_CONTENT",
            message: expect.any(String) as string,
            position: { expression: "Observation.<withheld>" },
          },
        ],
        valid: false,
        findings: OBSERVATION_FINDINGS,
        safety: {
          ...QUIET,
          resourceType: "Observation",
          status: "final",
          ...FOREIGN_MEMBER("Observation"),
        },
      },
    ],
    ["M1 p:x", () => parseResource('{"resourceType":"Patient","p:x":"v"}'), PATIENT_READ],
    ["M1 :x", () => parseResource('{"resourceType":"Patient",":x":"v"}'), PATIENT_READ],
    ["M1 a:b:c", () => parseResource('{"resourceType":"Patient","a:b:c":"v"}'), PATIENT_READ],
  ] as const;

  it.each(READS)("AC-8: reads %s exactly as the pin did", (_label, read, expected) => {
    const resource = read();
    expect(resource.warnings).toEqual(expected.issues);
    const validated = validateResource(resource);
    expect(validated.valid).toBe(expected.valid);
    expect(validated.issues).toEqual(expected.findings);
    expect(readSafety(resource)).toEqual(expected.safety);
  });

  it("AC-8: still reports D1's merge and D2's root as the pin did, D2 unmarked", () => {
    const d1 = parseResourceXml(D1).warnings;
    expect(
      d1
        .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_MIXED_XML_SPELLING)
        .map((i) => i.position.expression),
    ).toEqual(["Observation.<withheld>"]);
    expect(
      d1
        .filter((i) => i.code === FHIR_WARNING_CODES.FHIR_UNEXPECTED_XML_CONTENT)
        .map((i) => i.position.expression),
    ).toEqual(["Observation.<withheld>[0]", "Observation.<withheld>[1]"]);
    expect(isForeignRoot(parseResourceXml(D2))).toBe(false);
  });
});
