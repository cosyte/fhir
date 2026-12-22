/**
 * A parsed resource is deep-frozen at run time: every node, property, list, extension and decimal
 * under the root. Built on `immutabilityProperty` from `@cosyte/test-utils`, with one `mutate` for
 * each level of the model, and on a walk that checks every object a parse returns. Every value here
 * is synthetic.
 */

import { immutabilityProperty } from "@cosyte/test-utils";
import { describe, expect, it } from "vitest";

import { resourceJson } from "../src/arbitraries/index.js";
import {
  parseNdjsonLine,
  parseResource,
  parseResourceXml,
  type FhirComplex,
  type FhirNode,
} from "../src/index.js";
import { propertyParts } from "./_property-run.js";

/** Every object reachable from a node, the node included. */
function objectsOf(node: FhirNode, out: object[] = []): object[] {
  out.push(node);
  if (node.kind === "complex") {
    for (const list of node.duplicates === undefined
      ? [node.properties]
      : [node.properties, node.duplicates]) {
      out.push(list);
      for (const property of list) {
        out.push(property);
        objectsOf(property.value, out);
      }
    }
  } else if (node.kind === "list") {
    out.push(node.items);
    for (const item of node.items) objectsOf(item, out);
  } else {
    if (typeof node.value === "object") out.push(node.value);
    if (node.extension !== undefined) {
      out.push(node.extension);
      for (const extension of node.extension) objectsOf(extension, out);
    }
  }
  return out;
}

const RICH =
  '{"resourceType":"Observation","status":"final","status":"amended",' +
  '"valueQuantity":{"value":0.010,"unit":"mg"},' +
  '"code":{"coding":[{"system":"http://loinc.org","code":"1234-5"}]},' +
  '"note":[{"text":"syn"}],"_note":[{"id":"n1"}],' +
  '"category":[{"text":"a","extension":[{"url":"http://example.org/syn","valueDecimal":1.50}]}],' +
  '"identifier":[{"value":"SYN-1","_value":{"extension":[{"url":"http://example.org/syn-e","valueString":"x"}]}}]}';

describe("a parsed resource is frozen all the way down", () => {
  it.each([
    ["JSON", () => parseResource(RICH)],
    [
      "XML",
      () =>
        parseResourceXml(
          '<Observation xmlns="http://hl7.org/fhir"><status value="final"/><valueQuantity><value value="0.010"/></valueQuantity><note><text value="syn"/></note><note><text value="syn2"/></note></Observation>',
        ),
    ],
    ["NDJSON", () => parseNdjsonLine(RICH).resource as FhirComplex],
  ] as const)("%s: every object under the root is frozen", (_, read) => {
    const resource = read();
    const objects = objectsOf(resource);
    expect(objects.length).toBeGreaterThan(10);
    expect(objects.filter((object) => !Object.isFrozen(object))).toEqual([]);
  });

  it("refuses an edit at each level of the model", () => {
    const resource = parseResource(RICH);
    const status = resource.properties[1];
    expect(() => {
      (resource.properties as FhirComplex["properties"][number][]).push({
        name: "x",
        value: { kind: "primitive", value: "y" },
      });
    }).toThrow(TypeError);
    expect(() => {
      (status as { name: string }).name = "changed";
    }).toThrow(TypeError);
    expect(() => {
      (resource as { kind: string }).kind = "list";
    }).toThrow(TypeError);
    expect(resource.duplicates?.length).toBe(1);
    expect(Object.isFrozen(resource.duplicates)).toBe(true);
  });
});

describe("immutability, as the shared property states it", () => {
  const levels: readonly (readonly [string, (model: FhirComplex) => void])[] = [
    [
      "the root",
      (model) => {
        (model as { kind: string }).kind = "list";
      },
    ],
    [
      "a property list",
      (model) => {
        (model.properties as unknown[]).push(1);
      },
    ],
    [
      "a property",
      (model) => {
        const first = model.properties[0];
        if (first !== undefined) (first as { name: string }).name = "changed";
      },
    ],
    [
      "a primitive",
      (model) => {
        for (const { value } of model.properties) {
          if (value.kind === "primitive") (value as { value: unknown }).value = "changed";
        }
      },
    ],
    [
      "a list",
      (model) => {
        for (const { value } of model.properties) {
          if (value.kind === "list") (value.items as unknown[]).length = 0;
        }
      },
    ],
  ];

  // Two tests a level: drawing the documents is most of the time each takes.
  describe.each(levels)("holds for any messy JSON document at %s", (_, mutate) => {
    it.each(propertyParts({}, 2))("$cases", (part) => {
      immutabilityProperty({
        arbitrary: resourceJson(),
        parse: (text: string) => parseResource(text),
        mutate,
        getSnapshot: (model: FhirComplex) => JSON.stringify(model),
        ...part,
      });
    });
  });
});
