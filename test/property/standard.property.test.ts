/**
 * The three properties every Cosyte parser proves, run on the generators this package exports at
 * `@cosyte/fhir/arbitraries`:
 *
 * 1. **Round trip.** What equality means here: FHIR is a tree, so the library's model is the thing
 *    compared, not a string.
 *    - **JSON.** For any generated resource `m`, `parseResource(serializeResource(m))`
 *      deep-equals `m`: the same properties in the same order, every primitive the same kind with
 *      the same value (a decimal by its exact text, never by number), the same `id` and extensions
 *      on every primitive. The read raises no issue but `FHIR_DECIMAL_PRECISION_AT_RISK`, which is
 *      advice that a decimal has more digits than a double holds, and changes nothing. Writing
 *      again gives the same text, byte for byte.
 *    - **XML.** The XML reader is schema-free and keeps every primitive as its lexical string, and
 *      a single occurrence of a repeating element as one node, so the documented equality across
 *      formats is `nodesEquivalent`: for any generated `m`, the model read back from
 *      `serializeResourceXml(m)` is `nodesEquivalent` to `m`, the read raises no issue, and writing
 *      it again gives the same XML, byte for byte.
 * 2. **Idempotent normalize.** The library has two normalizers, one per wire format:
 *    `serializeResource(parseResource(raw))` and
 *    `serializeResourceXml(parseResourceXml(raw))`. Normalizing twice gives what
 *    normalizing once gave, over messy text and over any hostile input the reader accepts and the
 *    writer does not refuse.
 * 3. **Never throws in lenient mode.** The readers are lenient by design. Any input comes back as a
 *    model whose issues carry registered codes, or is refused with one of the documented fatal
 *    errors (`FhirCodecError` with a `FHIR_FATAL_CODES` code from the JSON reader, `FhirXmlError` with an
 *    `FHIR_FATAL_CODES` code from the XML reader), which are what lenient reading may still throw.
 *    What is accepted then validates, reads for safety and renders an `OperationOutcome` without
 *    throwing, and a writer either writes it or refuses with a `FHIR_SERIALIZE_ERROR_CODES` code.
 *
 * Each runs through the shared invariant runners in `@cosyte/test-utils` (`roundTripProperty`,
 * `idempotentNormalizeProperty`, `lenientNeverThrowsProperty`), or `assertProperty` where a check
 * does not fit one, at 100 cases by default from a fresh seed; `COSYTE_PROPERTY_RUNS` sets the
 * depth, and a failure prints the seed and path that replay it.
 */

import assert from "node:assert/strict";

import {
  assertProperty,
  idempotentNormalizeProperty,
  lenientNeverThrowsProperty,
  roundTripProperty,
} from "@cosyte/test-utils";
import fc from "fast-check";
import { describe, it } from "vitest";

import {
  FHIR_FATAL_CODES,
  FhirCodecError,
  FhirSerializeError,
  FhirXmlError,
  FHIR_WARNING_CODES,
  FHIR_NDJSON_ERROR_CODES,
  FHIR_SERIALIZE_ERROR_CODES,
  nodesEquivalent,
  parseNdjsonLine,
  parseResource,
  parseResourceXml,
  readSafety,
  serializeResource,
  serializeResourceXml,
  validateResource,
  type FhirComplex,
  type FhirParseWarning,
  type FhirNode,
  type FhirResource,
} from "../../src/index.js";
import {
  bundle,
  hostileInput,
  resource,
  resourceJson,
  resourceXml,
} from "../../src/arbitraries/index.js";
import { cleanBundleJson, cleanResourceJson } from "../../src/arbitraries/resource.js";

import { propertyParts, propertyTimeout } from "../_property-run.js";

/** Each test's budget, scaled to the depth `COSYTE_PROPERTY_RUNS` sets. */
const TIMEOUT = propertyTimeout();

/**
 * The 100 cases of a property over generated or messy documents, as two tests of 50. Drawing a
 * document is most of a case's time, and on a slow Windows runner under coverage 100 of them took
 * more than half the budget.
 */
const HALVES = propertyParts({}, 2);

/** The same, as four tests of 25, for the two properties whose cases take longest. */
const QUARTERS = propertyParts({}, 4);

const JSON_FATAL: ReadonlySet<string> = new Set(Object.values(FHIR_FATAL_CODES));
const XML_FATAL: ReadonlySet<string> = new Set(Object.values(FHIR_FATAL_CODES));
const ISSUES: ReadonlySet<string> = new Set(Object.values(FHIR_WARNING_CODES));
const NDJSON: ReadonlySet<string> = new Set(Object.values(FHIR_NDJSON_ERROR_CODES));
const REFUSALS: ReadonlySet<string> = new Set(Object.values(FHIR_SERIALIZE_ERROR_CODES));

/** The issues a read raised, other than the advice that a decimal outruns a double. */
function repairs(read: FhirResource): string[] {
  return read.warnings
    .map((i) => i.code)
    .filter((code) => code !== FHIR_WARNING_CODES.FHIR_DECIMAL_PRECISION_AT_RISK);
}

/** Read JSON the writer wrote: the model, after checking the read repaired nothing. */
function parseClean(raw: string): FhirComplex {
  const read = parseResource(raw);
  assert.deepStrictEqual(repairs(read), []);
  return read;
}

/** Read JSON leniently: the result, or `undefined` when the reader refused with a documented fatal. */
function readJson(raw: string): FhirResource | undefined {
  try {
    return parseResource(raw);
  } catch (err) {
    assert.ok(err instanceof FhirCodecError, `parseResource threw ${String(err)}`);
    assert.ok(JSON_FATAL.has(err.code), `parseResource threw the unregistered code ${err.code}`);
    return undefined;
  }
}

/** Read XML leniently: the result, or `undefined` when the reader refused with a documented fatal. */
function readXml(raw: string): FhirResource | undefined {
  try {
    return parseResourceXml(raw);
  } catch (err) {
    assert.ok(err instanceof FhirXmlError, `parseResourceXml threw ${String(err)}`);
    assert.ok(XML_FATAL.has(err.code), `parseResourceXml threw the unregistered code ${err.code}`);
    return undefined;
  }
}

/** Write a model, or `undefined` when the writer refused with a registered code. */
function write(model: FhirComplex, writer: (m: FhirComplex) => string): string | undefined {
  try {
    return writer(model);
  } catch (err) {
    assert.ok(err instanceof FhirSerializeError, `the writer threw ${String(err)}`);
    assert.ok(REFUSALS.has(err.code), `the writer refused with the unregistered code ${err.code}`);
    return undefined;
  }
}

/** Whether a model carries a narrative `div` whose start tag declares no default namespace. */
function carriesUnscopedNarrative(node: FhirNode): boolean {
  if (node.kind === "list") return node.items.some(carriesUnscopedNarrative);
  if (node.kind === "primitive") return false;
  return node.properties.some(({ name, value }) => {
    if (name === "div" && value.kind === "primitive" && typeof value.value === "string") {
      return !/^<div\b[^>]*\sxmlns=/u.test(value.value);
    }
    return carriesUnscopedNarrative(value);
  });
}

/** Everything a caller does with an accepted read: none of it throws. */
function assertUsable(read: FhirResource): void {
  for (const issue of read.warnings)
    assert.ok(ISSUES.has(issue.code), `unregistered ${issue.code}`);
  const result = validateResource(read);
  assert.equal(typeof result.valid, "boolean");
  result.toOperationOutcome();
  readSafety(read);
  write(read, serializeResource);
  write(read, serializeResourceXml);
}

describe("property: round trip", () => {
  it.each(HALVES)(
    "JSON: parse(serialize(m)) deep-equals m for any generated resource, and writing again changes nothing, $cases",
    (part) => {
      roundTripProperty({
        arbitrary: resource(),
        serialize: serializeResource,
        parse: parseClean,
        ...part,
      });
    },
    TIMEOUT,
  );

  it.each(QUARTERS)(
    "JSON: the same holds for any generated Bundle, $cases",
    (part) => {
      roundTripProperty({
        arbitrary: bundle(),
        serialize: serializeResource,
        parse: parseClean,
        ...part,
      });
    },
    TIMEOUT,
  );

  it.each(HALVES)(
    "XML: the model read back from serializeResourceXml(m) is nodesEquivalent to m, and writing again changes nothing, $cases",
    (part) => {
      roundTripProperty({
        arbitrary: resource(),
        serialize: serializeResourceXml,
        parse: (raw) => {
          const read = parseResourceXml(raw);
          assert.deepStrictEqual(read.warnings, []);
          return read;
        },
        equals: nodesEquivalent,
        ...part,
      });
    },
    TIMEOUT,
  );

  it.each(HALVES)(
    "a generated resource is written apart from the library's writer, reads with no repair, and validates with no error in strict mode, $cases",
    (part) => {
      // This holds the generator to account: if the reader repaired anything in the text, or the
      // resource broke a rule the validator knows, the round trips above could be passing over a
      // repair or over a document that is not FHIR.
      assertProperty(
        "generator is spec-clean",
        fc.property(fc.oneof(cleanResourceJson(), cleanBundleJson({ maxEntries: 2 })), (text) => {
          const read = parseResource(text);
          assert.deepStrictEqual(repairs(read), []);
          assert.equal(serializeResource(read), text);
          const errors = validateResource(read, { mode: "strict" }).issues.filter(
            (i) => i.severity === "error" || i.severity === "fatal",
          );
          assert.deepStrictEqual(errors, []);
        }),
        part,
      );
    },
    TIMEOUT,
  );
});

describe("property: idempotent normalize", () => {
  const normalizeJson = (raw: string): string | undefined => {
    const read = readJson(raw);
    return read === undefined ? undefined : write(read, serializeResource);
  };
  const normalizeXml = (raw: string): string | undefined => {
    const read = readXml(raw);
    return read === undefined ? undefined : write(read, serializeResourceXml);
  };

  it.each(HALVES)(
    "JSON: serialize(parse(raw)) is a fixed point for messy JSON, $cases",
    (part) => {
      idempotentNormalizeProperty({
        arbitrary: resourceJson(),
        normalize: (raw) => {
          const once = normalizeJson(raw);
          assert.ok(once !== undefined, "messy JSON was refused");
          return once;
        },
        ...part,
      });
    },
    TIMEOUT,
  );

  it(
    "JSON: serialize(parse(raw)) is a fixed point for any hostile input the reader and writer accept",
    () => {
      // Input the reader refuses, or a model the writer refuses, is left as it is, so it is its
      // own fixed point and the property is about what is accepted.
      idempotentNormalizeProperty({
        arbitrary: hostileInput({ format: "json" }),
        normalize: (raw) => normalizeJson(raw) ?? raw,
      });
    },
    TIMEOUT,
  );

  it.each(QUARTERS)(
    "XML: serialize(parse(raw)) is a fixed point for messy XML, and reads equivalent to the clean spelling, $cases",
    (part) => {
      idempotentNormalizeProperty({
        arbitrary: resourceXml(),
        normalize: (raw) => {
          const read = readXml(raw);
          const once = read === undefined ? undefined : write(read, serializeResourceXml);
          assert.ok(read !== undefined && once !== undefined, "messy XML was refused");
          assert.ok(
            nodesEquivalent(read, parseResourceXml(once)),
            "the messy spelling reads differently from its normal form",
          );
          return once;
        },
        ...part,
      });
    },
    TIMEOUT,
  );

  it(
    "XML: serialize(parse(raw)) is a fixed point for any hostile input the reader and writer accept",
    () => {
      assertProperty(
        "idempotent normalize (hostile XML)",
        fc.property(hostileInput({ format: "xml" }), (raw) => {
          const once = normalizeXml(raw);
          if (once === undefined) return;
          // A known gap, pinned in `test/xml-narrative-namespace.test.ts`: a narrative `div` that
          // declares no namespace, under a root in no namespace, takes on the FHIR namespace once
          // written, so its first rewrite is not a fixed point. One under a FHIR parent is refused
          // now. When that test reds because the rest of the gap closed, drop this line.
          if (carriesUnscopedNarrative(parseResourceXml(raw))) return;
          assert.equal(normalizeXml(once), once);
        }),
        {},
      );
    },
    TIMEOUT,
  );
});

describe("property: never throws in lenient mode", () => {
  it(
    "any hostile input reads from JSON with registered issues, or is refused with a documented fatal, and what is read is usable",
    () => {
      lenientNeverThrowsProperty({
        arbitrary: hostileInput(),
        parse: (raw) => {
          // The NDJSON line reader takes the same text first, since it never throws.
          const line = parseNdjsonLine(raw);
          if (line.error !== undefined) assert.ok(NDJSON.has(line.error.code));
          const read = parseResource(raw);
          assertUsable(read);
          return read;
        },
        isFatal: (err) => err instanceof FhirCodecError && JSON_FATAL.has(err.code),
        getWarnings: (read) => (read as FhirResource).warnings,
        isKnownCode: (code) => ISSUES.has(code),
        hasPositionalContext: (warning) =>
          typeof (warning as FhirParseWarning).position.expression === "string",
      });
    },
    TIMEOUT,
  );

  it(
    "any hostile input reads from XML with registered issues, or is refused with a documented fatal, and what is read is usable",
    () => {
      lenientNeverThrowsProperty({
        arbitrary: hostileInput(),
        parse: (raw) => {
          const read = parseResourceXml(raw);
          assertUsable(read);
          return read;
        },
        isFatal: (err) => err instanceof FhirXmlError && XML_FATAL.has(err.code),
        getWarnings: (read) => (read as FhirResource).warnings,
        isKnownCode: (code) => ISSUES.has(code),
        hasPositionalContext: (warning) =>
          typeof (warning as FhirParseWarning).position.expression === "string",
      });
    },
    TIMEOUT,
  );

  it.each(HALVES)(
    "messy JSON always reads, with registered issues, $cases",
    (part) => {
      assertProperty(
        "never throws in lenient mode (messy JSON)",
        fc.property(resourceJson(), (json) => {
          assertUsable(parseResource(json));
        }),
        part,
      );
    },
    TIMEOUT,
  );

  it.each(HALVES)(
    "messy XML always reads, with no issue, $cases",
    (part) => {
      assertProperty(
        "never throws in lenient mode (messy XML)",
        fc.property(resourceXml(), (xml) => {
          const read = parseResourceXml(xml);
          assert.deepStrictEqual(read.warnings, []);
          assertUsable(read);
        }),
        part,
      );
    },
    TIMEOUT,
  );
});
