/**
 * Tests for `scripts/phi-scan.ts`: the shared PHI scan engine from `@cosyte/script-utils`, run with
 * this repository's FHIR field detector and its own scope.
 *
 * The engine's own suite covers what the engine owns: enumeration, the union with the bytes git
 * carries, content deduplication, symbolic links, gitlinks, renames, unmerged paths, the
 * completeness refusals, the `--allow-fixture` gate, and the report's shape. This file covers what
 * this repository owns:
 *
 * - every rule of `fhirDetector`, called directly: the structured JSON, NDJSON and XML scans, the
 *   source-literal recognizer and its value reader, and the allow-list clearing;
 * - the floor cases the engine clears and this repository's scan never did: a dashed SSN shape an
 *   `ID` line declares, an email an `EMAIL` line declares, and a street line only an `ADDRESS` line
 *   declares;
 * - the command end to end: its exit codes, its report naming a place and a rule and never a
 *   matched value, its scope (walk roots, `--staged`, Markdown, the two declared sentinel files),
 *   and a positive control over this repository's own tracked paths.
 *
 * Every value below is plainly invented: made-up surnames, SSN shapes in the never-issued 000 area,
 * phone digits starting 000, and email domains under the reserved `.invalid` top-level domain. This
 * file is one of the two paths no sweeping route reads (see `phi-scan-overrides.md`).
 *
 * SECURITY: every subprocess call uses spawnSync with array args. No exec, no shell form.
 */

import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { decodeSourceLiterals, isSourceLiteralContainer } from "@cosyte/script-utils/phi-scan";
import type { AllowList, PhiFinding } from "@cosyte/script-utils/phi-scan";
import { afterAll, describe, expect, it } from "vitest";

import { addressOnlyDeclarations, fhirDetector, lineIndex } from "../../scripts/phi-scan.js";
import { IS_BUN, IS_DENO, tsx } from "../_runtime.js";

const REPO_ROOT = process.cwd();
const SCANNER_PATH = join(REPO_ROOT, "scripts", "phi-scan.ts");
const ALLOW_LIST_PATH = join(REPO_ROOT, "scripts", "phi-allow-list.txt");

// ---------------------------------------------------------------------------
// Invented values
// ---------------------------------------------------------------------------

const SURNAME = "Quillfeather";
const GIVEN = "Zorvathine";
const DOB = "1937-04-19";
const STREET = "88 Glimmerquill Row";
const PHONE = "000-111-2222";
const ID9 = "000112233";
const SSN = "000-11-2227";
const EMAIL = "q.feather@glimmerquill.invalid";

/** Every invented value above: none may appear in anything the command prints. */
const PLANTED = [SURNAME, GIVEN, DOB, STREET, PHONE, ID9, SSN, EMAIL];

// ---------------------------------------------------------------------------
// The detector, called directly
// ---------------------------------------------------------------------------

/** An allow-list as the engine hands it to a plug-in, with only the given lines declared. */
function allowList(lines: readonly string[] = []): AllowList {
  const allow: AllowList = {
    names: new Set(),
    dobs: new Set(),
    ids: new Set(),
    emailDomains: new Set(),
    addresses: new Set(),
    cities: new Set(),
    zips: new Set(),
    phones: new Set(),
    emails: new Set(),
    fileEmails: new Map(),
    personNames: new Set(),
    personNamePrefixes: new Set(),
    dates: new Set(),
  };
  for (const line of lines) {
    const [tag = "", ...rest] = line.split(" ");
    const value = rest.join(" ");
    if (tag === "NAME") allow.names.add(value.toUpperCase());
    else if (tag === "DOB") allow.dobs.add(value);
    else if (tag === "ID") allow.ids.add(value.toUpperCase());
    else if (tag === "EMAILDOMAIN") allow.emailDomains.add(value.toLowerCase());
    else if (tag === "ADDR" || tag === "ADDRESS") allow.addresses.add(value.toLowerCase());
    else if (tag === "EMAIL" && rest.length === 1) allow.emails.add(value.toLowerCase());
    else if (tag === "EMAIL") {
      const [path = "", address = ""] = rest;
      allow.fileEmails.set(path, new Set([address.toLowerCase()]));
    } else throw new Error(`the test helper does not read ${tag}`);
  }
  return allow;
}

/** Run the plug-in over one file the way the engine does: the bytes, then any decoded view. */
function detect(path: string, text: string, lines: readonly string[] = []): PhiFinding[] {
  const allowText = lines.join("\n");
  const detector = fhirDetector(
    { decodeSourceLiterals, isSourceLiteralContainer },
    addressOnlyDeclarations(allowText),
  );
  const allow = allowList(lines);
  const bytes = Buffer.from(text);
  const found = [...detector.detect({ path, text, bytes, allow })];
  if (isSourceLiteralContainer(path)) {
    const decoded = decodeSourceLiterals(text);
    if (decoded !== text) {
      found.push(...detector.detect({ path, text: decoded, bytes: Buffer.from(decoded), allow }));
    }
  }
  return found;
}

/** The places and rules found, as `place rule` strings, sorted. */
function placesOf(found: readonly PhiFinding[]): string[] {
  return found.map((f) => `${f.place} ${f.rule}`).sort();
}

function patient(fields: Record<string, unknown>): string {
  return `${JSON.stringify({ resourceType: "Patient", ...fields })}\n`;
}

describe("fhirDetector: the structured scan of a FHIR JSON fixture", () => {
  const path = "test/__fixtures__/patient.json";

  it("reads every PHI-bearing element and reports it at its place, under its rule", () => {
    const found = detect(
      path,
      patient({
        name: [{ family: SURNAME, given: [GIVEN], text: `${GIVEN} ${SURNAME}` }],
        birthDate: DOB,
        deceasedDateTime: "1999-02-03",
        address: [{ line: [STREET], text: "91 Brimbleton Crescent" }],
        telecom: [{ value: PHONE }, { value: EMAIL }],
        identifier: [{ value: ID9 }],
      }),
    );
    expect(placesOf(found)).toEqual(
      [
        "address.line address",
        "address.text address",
        "birthDate birth-date",
        "deceasedDateTime date",
        "identifier.value ssn",
        "name.family name",
        "name.given name",
        "name.text name",
        "name.text name",
        "telecom.value email",
        "telecom.value phone",
      ].sort(),
    );
    // A finding is a place, a rule and nothing else: no field can carry what it matched.
    for (const f of found) expect(Object.keys(f).sort()).toEqual(["place", "rule"]);
  });

  it("clears every value the allow-list declares", () => {
    const found = detect(
      path,
      patient({
        name: [{ family: SURNAME, given: [GIVEN] }],
        birthDate: DOB,
        address: [{ line: [STREET] }],
        telecom: [{ value: EMAIL }],
        identifier: [{ value: ID9 }],
      }),
      [
        `NAME ${SURNAME}`,
        `NAME ${GIVEN}`,
        `DOB ${DOB.replaceAll("-", "")}`,
        `ADDR ${STREET}`,
        "EMAILDOMAIN glimmerquill.invalid",
        `ID ${ID9}`,
      ],
    );
    expect(found).toEqual([]);
  });

  it("reaches a nested resource, and skips a name that is a plain string label", () => {
    const found = detect(
      path,
      patient({
        name: "a label, not a person",
        contained: [{ resourceType: "Patient", name: [{ family: SURNAME }] }],
      }),
    );
    expect(placesOf(found)).toEqual(["name.family name"]);
  });

  it("drops honorifics and single-letter initials, and keeps a one-character CJK name", () => {
    expect(detect(path, patient({ name: [{ given: ["Dr J", "Jr"] }] }))).toEqual([]);
    expect(placesOf(detect(path, patient({ name: [{ family: "李" }] })))).toEqual([
      "name.family name",
    ]);
  });

  it("reads a value spelled with a JSON escape, which the parse decodes", () => {
    const found = detect(
      path,
      '{"resourceType":"Patient","name":[{"family":"Qu\\u0069llfeather"}]}',
    );
    expect(placesOf(found)).toEqual(["name.family name"]);
  });

  it("reads a 555 phone as fictional, and a 10-digit number without one as a phone", () => {
    expect(detect(path, patient({ telecom: [{ value: "212-555-0142" }] }))).toEqual([]);
    expect(placesOf(detect(path, patient({ telecom: [{ value: PHONE }] })))).toEqual([
      "telecom.value phone",
    ]);
  });

  it("gives a malformed resource the floor only, which the engine runs", () => {
    expect(detect(path, `{"resourceType":"Patient","name":[{"family":"${SURNAME}"`)).toEqual([]);
  });
});

describe("fhirDetector: NDJSON and XML fixtures", () => {
  it("reads each NDJSON line as a resource, and says which line", () => {
    const text = `${patient({ id: "a" })}${patient({ name: [{ family: SURNAME }] })}`;
    expect(detect("test/__fixtures__/export.ndjson", text)).toEqual([
      { place: "name.family", rule: "name", line: 2 },
    ]);
  });

  it("reads each line of an NDJSON file with CR line endings as a resource", () => {
    const text = [patient({ id: "a" }), patient({ name: [{ family: SURNAME }] })]
      .map((line) => `${line.slice(0, -1)}\r`)
      .join("");
    expect(detect("test/__fixtures__/export.ndjson", text)).toEqual([
      { place: "name.family", rule: "name", line: 2 },
    ]);
  });

  it("reads an NDJSON record that has a lone CR inside it as whitespace", () => {
    const text = `{"resourceType":"Patient",\r"name":[{"family":"${SURNAME}"}]}\n`;
    expect(detect("test/__fixtures__/export.ndjson", text)).toEqual([
      { place: "name.family", rule: "name", line: 1 },
    ]);
  });

  it("reads one pretty-printed resource saved with CR line endings, at its first line", () => {
    const text = `${JSON.stringify({ resourceType: "Patient", name: [{ family: SURNAME }] }, null, 2).replaceAll("\n", "\r")}\r`;
    expect(detect("test/__fixtures__/export.ndjson", text)).toEqual([
      { place: "name.family", rule: "name", line: 1 },
    ]);
  });

  it("reads the PHI-bearing value attributes of an XML resource, with their lines", () => {
    const xml = [
      '<Patient xmlns="http://hl7.org/fhir">',
      `  <name><family value="${SURNAME}"/><given value="${GIVEN}"/></name>`,
      `  <birthDate value="${DOB}"/>`,
      `  <address><line value="${STREET}"/></address>`,
      `  <telecom><value value="${PHONE}"/></telecom>`,
      `  <identifier><value value="${ID9}"/></identifier>`,
      "</Patient>",
    ].join("\n");
    expect(detect("test/__fixtures__/patient.xml", xml)).toEqual([
      { place: "name.family", rule: "name", line: 2 },
      { place: "name.given", rule: "name", line: 2 },
      { place: "birthDate", rule: "birth-date", line: 3 },
      { place: "address.line", rule: "address", line: 4 },
      { place: "telecom.value", rule: "phone", line: 5 },
      { place: "identifier.value", rule: "ssn", line: 6 },
    ]);
  });

  it("never reads a Quantity value as a phone or an SSN", () => {
    const xml =
      '<Observation><valueQuantity><value value="0001112222"/></valueQuantity></Observation>';
    expect(detect("test/__fixtures__/obs.xml", xml)).toEqual([]);
  });

  it("gives a fixture with another extension the source pass", () => {
    const found = detect("test/__fixtures__/vendor.txt", `{ family: "${SURNAME}" }`);
    expect(placesOf(found)).toEqual(["source:name.family name"]);
  });
});

describe("fhirDetector: the source-literal recognizer", () => {
  const path = "test/inline.test.ts";

  const cases: [string, string, string][] = [
    ["a family name", `const p = { name: [{ family: "${SURNAME}" }] };`, "source:name.family name"],
    ["a given name", `const p = { name: [{ given: ["${GIVEN}"] }] };`, "source:name.given name"],
    ["a date of birth", `const p = { birthDate: "${DOB}" };`, "source:birthDate birth-date"],
    [
      "a date of death",
      `const p = { deceasedDateTime: "${DOB}" };`,
      "source:deceasedDateTime date",
    ],
    [
      "a street line",
      `const p = { address: [{ line: ["${STREET}"] }] };`,
      "source:address.line address",
    ],
    [
      "an XML value attribute in a template literal",
      `const x = \`<name><family value="${SURNAME}"/></name>\`;`,
      "source:name.family name",
    ],
    [
      "a JSON document inside a double-quoted string",
      `const d = "{\\"name\\":[{\\"family\\":\\"${SURNAME}\\"}]}";`,
      "source:name.family name",
    ],
    [
      "a value spelled with two layers of escaping",
      `const d = '{"name":[{"family":"Quillfeathe\\\\u0072"}]}';`,
      "source:name.family name",
    ],
    [
      "a comment between the key and its value",
      `const p = { name: [{ family: /* who */ "${SURNAME}" }] };`,
      "source:name.family name",
    ],
    [
      "a bracket inside an earlier index expression",
      `const p = { name: [{ given: [names[0], "${GIVEN}"] }] };`,
      "source:name.given name",
    ],
    [
      "a bracket inside the string itself",
      `const p = { address: [{ line: ["${STREET} [Apt 4]"] }] };`,
      "source:address.line address",
    ],
  ];

  for (const [label, body, expected] of cases) {
    it(`reports ${label}`, () => {
      expect(placesOf(detect(path, `${body}\n`))).toEqual([expected]);
    });
  }

  it("says which line the key is on", () => {
    const found = detect(path, `// one\n// two\nconst p = { family: "${SURNAME}" };\n`);
    expect(found).toEqual([{ place: "source:name.family", rule: "name", line: 3 }]);
  });

  it("reads a member far past any fixed window", () => {
    const filler = Array.from({ length: 400 }, () => `"0123456789"`).join(", ");
    const body = `const p = { name: [{ given: [${filler}, "${GIVEN}"] }] };\n`;
    expect(body.indexOf(GIVEN)).toBeGreaterThan(4096);
    expect(placesOf(detect(path, body))).toEqual(["source:name.given name"]);
  });

  it("reads no entity reference and no template substitution as a name", () => {
    const body =
      'const x = `<name><family value="A&amp;B &lt;x&gt; &#65;&#x42;"/><family value="&xxe;"/></name>`;\n' +
      "const surname = process.env.X;\nconst p = { name: [{ family: `${surname}` }] };\n";
    expect(detect(path, body)).toEqual([]);
  });

  it("splits a name at an entity reference rather than joining its halves", () => {
    const body = `const x = \`<family value="${SURNAME}&amp;${GIVEN}"/>\`;\n`;
    expect(placesOf(detect(path, body))).toEqual([
      "source:name.family name",
      "source:name.family name",
    ]);
    expect(detect(path, body, [`NAME ${SURNAME}`, `NAME ${GIVEN}`])).toEqual([]);
  });

  it("does not read the engine's decoded view a second time", () => {
    // An escaped backslash before `u0041`: the bytes spell the six characters `A` inside the
    // value, which this reader decodes once to `A`. The engine's decoded view already holds `A`
    // with one backslash, and reading that view again would decode it a second time.
    const body = 'const p = { name: [{ given: ["Jane\\\\u0041bc"] }] };\n';
    expect(decodeSourceLiterals(body)).not.toBe(body);
    const once = detect(path, body);
    expect(placesOf(once)).toEqual(["source:name.given name"]);
    expect(once).toHaveLength(1);
  });

  it("does not key `text`, `value` or a computed key", () => {
    const body = `const p = { text: "${SURNAME}", telecom: [{ value: "${PHONE}" }], ["family"]: "${SURNAME}" };\n`;
    expect(detect(path, body)).toEqual([]);
  });
});

describe("fhirDetector: time in proportion to the file, not its square", () => {
  // Measured on the first draft, which counted newlines from the start of the file for every
  // value it read: 40,000 lines took 34.8 s as object literals and 12.8 s as XML, where the
  // scanner it replaced took under 0.3 s. The bound is generous, so a slow runner passes and a
  // quadratic reader does not.
  const LINES = 40_000;
  const BOUND_MS = 5_000;

  function timed(path: string, text: string, lines: readonly string[] = []): number {
    const started = performance.now();
    detect(path, text, lines);
    return performance.now() - started;
  }

  it("reads 40,000 lines of declared object literals within the bound", { timeout: 60_000 }, () => {
    const text = 'export const p = { family: "DOE", given: ["JANE"] };\n'.repeat(LINES);
    expect(timed("test/big.test.ts", text)).toBeLessThan(BOUND_MS);
  });

  it("reads 40,000 lines of declared XML values within the bound", { timeout: 60_000 }, () => {
    const text = `<Patient>\n${'  <name><given value="JANE"/></name>\n'.repeat(LINES)}</Patient>\n`;
    expect(timed("test/__fixtures__/big.xml", text)).toBeLessThan(BOUND_MS);
  });

  it("reports a finding on each of 40,000 lines within the bound", { timeout: 60_000 }, () => {
    const text = `const p = { family: "${SURNAME}" };\n`.repeat(LINES);
    const started = performance.now();
    const found = detect("test/big.test.ts", text);
    expect(performance.now() - started).toBeLessThan(BOUND_MS);
    expect(found).toHaveLength(LINES);
    expect(found[LINES - 1]).toEqual({ place: "source:name.family", rule: "name", line: LINES });
  });
});

describe("lineIndex", () => {
  it("gives the one-based line of an offset, at line starts, ends and past the last newline", () => {
    const text = "a\nbc\r\n\nd";
    const lineOf = lineIndex(text);
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(lineOf)).toEqual([1, 1, 2, 2, 2, 2, 3, 4]);
    expect(lineIndex("")(0)).toBe(1);
  });

  it("ends a line at a lone carriage return too, as a file saved with CR line endings has", () => {
    const text = "a\rbc\r\rd";
    const lineOf = lineIndex(text);
    expect([0, 1, 2, 3, 4, 5, 6].map(lineOf)).toEqual([1, 1, 2, 2, 2, 3, 4]);
  });

  it("names the line a value is on in a source file with CR line endings", () => {
    const text = `const a = 1;\rconst b = 2;\rconst p = { family: "${SURNAME}" };\r`;
    expect(detect("test/inline.test.ts", text)).toEqual([
      { place: "source:name.family", rule: "name", line: 3 },
    ]);
  });
});

describe("fhirDetector: the floor cases the engine clears", () => {
  it("reports a dashed SSN shape an ID line declares, in either spelling", () => {
    for (const declared of [`ID ${SSN}`, `ID ${SSN.replaceAll("-", "")}`]) {
      expect(detect("scripts/notes.txt", `see ${SSN}\n`, [declared])).toEqual([
        { place: "(ssn)", rule: "ssn", line: 1 },
      ]);
    }
    // An undeclared one is the engine's floor to report, not the plug-in's.
    expect(detect("scripts/notes.txt", `see ${SSN}\n`)).toEqual([]);
  });

  it("reports an email at an undeclared domain that an EMAIL line declares", () => {
    expect(detect("scripts/notes.txt", `\nwrite ${EMAIL}\n`, [`EMAIL ${EMAIL}`])).toEqual([
      { place: "(email)", rule: "email", line: 2 },
    ]);
    expect(
      detect("scripts/notes.txt", `write ${EMAIL}\n`, [`EMAIL scripts/notes.txt ${EMAIL}`]),
    ).toEqual([{ place: "(email)", rule: "email", line: 1 }]);
    // Clearing by domain is this repository's rule, and it still clears.
    expect(
      detect("scripts/notes.txt", `write ${EMAIL}\n`, [
        `EMAIL ${EMAIL}`,
        "EMAILDOMAIN glimmerquill.invalid",
      ]),
    ).toEqual([]);
  });

  it("reports a street line that only an ADDRESS line declares", () => {
    const fixture = patient({ address: [{ line: [STREET] }] });
    const at = "test/__fixtures__/patient.json";
    expect(placesOf(detect(at, fixture, [`ADDRESS ${STREET}`]))).toEqual(["address.line address"]);
    expect(detect(at, fixture, [`ADDR ${STREET}`])).toEqual([]);
    expect(detect(at, fixture, [`ADDR ${STREET}`, `ADDRESS ${STREET}`])).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The command, end to end
// ---------------------------------------------------------------------------

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run the scanner under this Node, which strips the types itself. */
function runIn(cwd: string, args: string[]): RunResult {
  const r = spawnSync(process.execPath, [SCANNER_PATH, ...args], { cwd, encoding: "utf8" });
  return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/**
 * A floor hit's locator, on the published engine and on the next one. A newer
 * `@cosyte/script-utils` engine names the line a floor hit is on, as
 * `segment=(ssn) line 1 (dashed SSN pattern)`, where an older one names none.
 */
function floorLine(kind: "ssn" | "email", rule: string): RegExp {
  const escaped = rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\n  segment=\\(${kind}\\)( line \\d+)? \\(${escaped}\\)\\n`);
}

/**
 * WHETHER THE INSTALLED ENGINE IS THE NEWER ONE, for the cases where the engine's
 * behaviour changed and not only its wording. The engine release that added the
 * count of files read to the clean line (`OK: no hits (4 file(s) scanned)`) also
 * reads Markdown on both sweeping routes by default. So the count is the marker,
 * read once from a clean scratch repository, and each case that branches on it
 * holds each engine to that engine's own exact outcome rather than accepting
 * either.
 */
let newerEngine: boolean | undefined;
function engineIsNewer(): boolean {
  if (newerEngine === undefined) {
    const r = runIn(makeRepo(), []);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/^\[phi-scan\] OK: no hits( \(\d+ file\(s\) scanned\))?\n$/);
    newerEngine = r.stdout.includes("file(s) scanned");
  }
  return newerEngine;
}

/**
 * Run the scanner under this Node with `preload` loaded first, the way a test harness or a coverage
 * hook can load code beside it. Node only: Bun and Deno spell a preload differently and settle an
 * uncaught throw by their own rules.
 */
function runWithPreload(cwd: string, preload: string, timeoutMs: number): RunResult {
  const file = join(cwd, ".preload.mjs");
  writeFileSync(file, preload);
  const r = spawnSync(process.execPath, ["--import", pathToFileURL(file).href, SCANNER_PATH], {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
  });
  return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** Throws once the scan has set its exit code, as a fault left behind by the scan would. */
const LATE_FAULT = [
  "const poll = () => {",
  "  if (process.exitCode !== undefined) throw new Error('a late fault');",
  "  setTimeout(poll, 1);",
  "};",
  "setTimeout(poll, 1);",
].join("\n");

/** Holds the process open forever, as a timer or a socket nobody closed would. */
const LEAKED_HANDLE = "setInterval(() => {}, 60_000);\n";

function git(cwd: string, args: string[]): string {
  const r = spawnSync(
    "git",
    ["-c", "user.email=t@example.com", "-c", "user.name=t", "-c", "commit.gpgsign=false", ...args],
    { cwd, encoding: "utf8" },
  );
  if ((r.status ?? -1) !== 0) throw new Error(`git ${args.join(" ")} failed: ${r.stderr}`);
  return r.stdout ?? "";
}

/** The sentence the engine prints for a plug-in finding of each rule. */
const RULE = {
  name: "person name not declared synthetic in the allow-list, detector fhir",
  dob: "date of birth not declared synthetic in the allow-list, detector fhir",
  address: "address not declared synthetic in the allow-list, detector fhir",
  ssn: "Social Security number not declared synthetic in the allow-list, detector fhir",
  email: "email address not declared synthetic in the allow-list, detector fhir",
  floorSsn: "dashed SSN pattern",
  floorEmail: "email with non-test domain",
} as const;

const repos: string[] = [];

afterAll(() => {
  for (const r of repos) rmSync(r, { recursive: true, force: true });
});

/**
 * A throwaway git repository laid out the way this scanner expects, with this repository's
 * allow-list, one ordinary file under each walk root, and a first commit, since the engine refuses a
 * sweep over an index that holds nothing.
 */
function makeRepo(): string {
  // Resolved, since on macOS the temporary directory is reached through a symbolic link.
  const root = mkdtempSync(join(realpathSync(tmpdir()), "fhir-phi-scan-"));
  repos.push(root);
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "test", "__fixtures__"), { recursive: true });
  copyFileSync(ALLOW_LIST_PATH, join(root, "scripts", "phi-allow-list.txt"));
  writeFileSync(join(root, "src", "ordinary.ts"), "export const answer = 42;\n");
  writeFileSync(join(root, "test", "__fixtures__", "clean.json"), patient({ id: "clean" }));
  git(root, ["init", "-q", "."]);
  git(root, ["config", "core.hooksPath", join(root, ".no-hooks")]);
  git(root, ["add", "--", "scripts", "src", "test"]);
  git(root, ["commit", "-qm", "base"]);
  return root;
}

function write(root: string, rel: string, text: string): void {
  const abs = join(root, ...rel.split("/"));
  mkdirSync(join(abs, ".."), { recursive: true });
  writeFileSync(abs, text);
}

function commitAll(root: string, ...rels: string[]): void {
  git(root, ["add", "--", ...rels]);
  git(root, ["commit", "-qm", "corpus"]);
}

describe("phi-scan: the command's exit codes and report", () => {
  it("scans a clean repository clean (exit 0)", () => {
    const r = runIn(makeRepo(), []);
    expect(r.code, r.stderr).toBe(0);
    expect(r.stdout).toContain("OK: no hits");
  });

  it("names the place and the rule, and nothing it matched (exit 1)", () => {
    const root = makeRepo();
    write(
      root,
      "test/__fixtures__/patient.json",
      patient({
        name: [{ family: SURNAME, given: [GIVEN] }],
        birthDate: DOB,
        address: [{ line: [STREET] }],
        telecom: [{ value: PHONE }, { value: EMAIL }],
        identifier: [{ value: ID9 }],
      }),
    );
    write(root, "src/notes.ts", `// ${SSN} ${EMAIL}\nexport const a = 1;\n`);
    commitAll(root, "test/__fixtures__/patient.json", "src/notes.ts");

    const r = runIn(root, []);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain("[phi-scan] HIT: test/__fixtures__/patient.json\n");
    expect(r.stderr).toContain(`  segment=name.family (${RULE.name})\n`);
    expect(r.stderr).toContain(`  segment=birthDate (${RULE.dob})\n`);
    expect(r.stderr).toContain(`  segment=address.line (${RULE.address})\n`);
    expect(r.stderr).toContain(`  segment=identifier.value (${RULE.ssn})\n`);
    expect(r.stderr).toContain("[phi-scan] HIT: src/notes.ts\n");
    expect(r.stderr).toMatch(floorLine("ssn", RULE.floorSsn));
    expect(r.stderr).toMatch(floorLine("email", RULE.floorEmail));
    for (const token of PLANTED) {
      expect(r.stdout, token).not.toContain(token);
      expect(r.stderr, token).not.toContain(token);
    }
  });

  it("reports a dashed SSN shape an ID line declares, which the engine's floor clears", () => {
    const root = makeRepo();
    appendFileSync(join(root, "scripts", "phi-allow-list.txt"), `\nID ${SSN}\n`);
    write(root, "test/notes.test.ts", `// ${SSN}\n`);
    commitAll(root, "scripts/phi-allow-list.txt", "test/notes.test.ts");

    const r = runIn(root, []);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain(`  segment=(ssn) line 1 (${RULE.ssn})\n`);
    expect(r.stderr).not.toContain(RULE.floorSsn);
  });

  it("reports an email an EMAIL line declares, which the engine's floor clears", () => {
    const root = makeRepo();
    appendFileSync(join(root, "scripts", "phi-allow-list.txt"), `\nEMAIL ${EMAIL}\n`);
    write(root, "src/notes.ts", `// ${EMAIL}\n`);
    commitAll(root, "scripts/phi-allow-list.txt", "src/notes.ts");

    const r = runIn(root, []);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain(`  segment=(email) line 1 (${RULE.email})\n`);
    expect(r.stderr).not.toContain(RULE.floorEmail);
  });

  it("reports a street line only an ADDRESS line declares", () => {
    const root = makeRepo();
    appendFileSync(join(root, "scripts", "phi-allow-list.txt"), `\nADDRESS ${STREET}\n`);
    write(root, "test/__fixtures__/patient.json", patient({ address: [{ line: [STREET] }] }));
    commitAll(root, "scripts/phi-allow-list.txt", "test/__fixtures__/patient.json");

    const r = runIn(root, []);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain(`  segment=address.line (${RULE.address})\n`);
  });

  it("refuses a symbolic link under a walk root, and names no target (exit 2)", () => {
    const root = makeRepo();
    write(root, "elsewhere/target-name.txt", `${SSN}\n`);
    symlinkSync(join("..", "elsewhere", "target-name.txt"), join(root, "src", "leak.ts"));

    for (const args of [[], ["src/leak.ts"], ["./src/leak.ts"]]) {
      const r = runIn(root, args);
      expect(r.code, `${args.join(" ")}: ${r.stderr}`).toBe(2);
      expect(r.stderr).not.toContain("elsewhere");
      expect(r.stderr).not.toContain("target-name");
      expect(r.stderr).not.toContain(SSN);
    }
  });

  it("refuses rather than reporting a hit when the allow-list is missing (exit 2)", () => {
    const root = makeRepo();
    rmSync(join(root, "scripts", "phi-allow-list.txt"));
    const r = runIn(root, []);
    expect(r.code, r.stderr).toBe(2);
  });

  it("refuses an --allow-fixture bypass the override log does not record (exit 2)", () => {
    const root = makeRepo();
    write(root, "src/notes.ts", `// ${SSN}\n`);
    commitAll(root, "src/notes.ts");
    const r = runIn(root, ["--allow-fixture", "src/notes.ts"]);
    expect(r.code, r.stderr).toBe(2);
  });

  it.skipIf(IS_BUN || IS_DENO)("keeps a refusal at exit 2 when a fault follows it", () => {
    const root = makeRepo();
    rmSync(join(root, "scripts", "phi-allow-list.txt"));
    const r = runWithPreload(root, LATE_FAULT, 60_000);
    expect(r.code, r.stderr).toBe(2);
  });

  it.skipIf(IS_BUN || IS_DENO)("refuses at exit 2 when a fault follows a clean scan", () => {
    const r = runWithPreload(makeRepo(), LATE_FAULT, 60_000);
    expect(r.code, r.stderr).toBe(2);
    expect(r.stdout).toContain("OK: no hits");
  });

  it.skipIf(IS_BUN || IS_DENO)(
    "refuses at exit 2, rather than hanging, when a handle holds the process open",
    { timeout: 45_000 },
    () => {
      const r = runWithPreload(makeRepo(), LEAKED_HANDLE, 30_000);
      expect(r.code, r.stderr).toBe(2);
      expect(r.stdout).toContain("OK: no hits");
      expect(r.stderr).toContain("did not exit");
    },
  );

  it("agrees byte for byte under tsx, the runner `pnpm phi-scan` uses", { timeout: 30_000 }, () => {
    const root = makeRepo();
    write(root, "test/__fixtures__/patient.json", patient({ name: [{ family: SURNAME }] }));
    commitAll(root, "test/__fixtures__/patient.json");

    const viaNode = runIn(root, []);
    const [command, argv] = tsx([SCANNER_PATH]);
    const t = spawnSync(command, argv, { cwd: root, encoding: "utf8" });

    expect(viaNode.code).toBe(1);
    expect(t.status, t.stderr).toBe(viaNode.code);
    expect(t.stdout).toBe(viaNode.stdout);
    expect(t.stderr).toBe(viaNode.stderr);
  });
});

describe("phi-scan: the command when it is started another way, or without its engine", () => {
  /** A repository with one violation on disk. */
  function dirtyRepo(): string {
    const root = makeRepo();
    write(root, "src/notes.ts", `// ${SSN}\n`);
    return root;
  }

  /** Run `script` under tsx, the runner `pnpm phi-scan` uses. */
  function runUnderTsx(cwd: string, script: string): RunResult {
    const [command, argv] = tsx([script]);
    const r = spawnSync(command, argv, { cwd, encoding: "utf8" });
    return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
  }

  // The script decides whether it is the command by comparing paths. If it decided wrongly it would
  // scan nothing and exit 0, which is "clean", so each other way to name it runs over a violation.
  //
  // Skipped on Deno, where neither way reaches the comparison: Deno looks for the engine beside the
  // link and does not find it, and will not start a file named without its extension.
  it.skipIf(IS_DENO)("still scans when it is started through a symbolic link", () => {
    const dir = mkdtempSync(join(realpathSync(tmpdir()), "fhir-phi-scan-link-"));
    repos.push(dir);
    const link = join(dir, "linked-phi-scan.ts");
    symlinkSync(SCANNER_PATH, link);
    const r = runUnderTsx(dirtyRepo(), link);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain("HIT: src/notes.ts");
  });

  it.skipIf(IS_DENO)("still scans when it is started by its path without the extension", () => {
    const r = runUnderTsx(dirtyRepo(), SCANNER_PATH.replace(/\.ts$/, ""));
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain("HIT: src/notes.ts");
  });

  it("refuses at exit 2 when the engine is not installed", () => {
    const root = dirtyRepo();
    // Empty, and there so that Bun looks no further: with no such directory it installs the package.
    mkdirSync(join(root, "node_modules"));
    write(root, "package.json", '{ "type": "module" }\n');
    const script = join(root, "scripts", "phi-scan.ts");
    copyFileSync(SCANNER_PATH, script);
    const r = runUnderTsx(root, script);
    expect(r.code, r.stderr).toBe(2);
    expect(r.stderr).toContain("refusing the scan: it failed with an unexpected error");
    expect(r.stderr).not.toContain("HIT:");
  });
});

describe("phi-scan: the scope this repository scans", () => {
  it("gives test/__fixtures__ the structured scan and test/fixtures only the source pass", () => {
    // A 9-digit identifier is read by the structured scan and by nothing in the source pass.
    const resource = patient({ identifier: [{ value: ID9 }] });
    const root = makeRepo();
    write(root, "test/fixtures/patient.json", resource);
    write(root, "test/__fixtures__/patient.json", resource);
    commitAll(root, "test/fixtures/patient.json", "test/__fixtures__/patient.json");

    expect(runIn(root, ["test/fixtures/patient.json"]).code).toBe(0);
    const ours = runIn(root, ["test/__fixtures__/patient.json"]);
    expect(ours.code, ours.stderr).toBe(1);
    expect(ours.stderr).toContain(`  segment=identifier.value (${RULE.ssn})\n`);
  });

  it("reads a tracked file outside both walk roots, from the index", () => {
    const root = makeRepo();
    write(root, "docs-content/page.json", `{ "family": "${SURNAME}" }\n`);
    commitAll(root, "docs-content/page.json");
    const r = runIn(root, []);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain("HIT: docs-content/page.json");
  });

  it("--staged reads test/ and .ts under src/, and leaves other src/ files alone", () => {
    const root = makeRepo();
    write(root, "test/inline.test.ts", `const p = { family: "${SURNAME}" };\n`);
    write(root, "src/data.json", `{ "family": "${SURNAME}" }\n`);
    git(root, ["add", "--", "test/inline.test.ts", "src/data.json"]);

    const r = runIn(root, ["--staged"]);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain("HIT: test/inline.test.ts");
    expect(r.stderr).not.toContain("src/data.json");
  });

  it("reads Markdown on the sweep on the newer engine only, never on --staged, and when named", () => {
    // `--staged` leaves Markdown out by this repository's own `isStagedReadable`,
    // on either engine. The whole-repository sweep left it out by the older
    // engine's default, and the newer engine reads it.
    const root = makeRepo();
    write(root, "test/notes.md", `describes ${SSN} as a violator\n`);
    git(root, ["add", "--", "test/notes.md"]);
    expect(runIn(root, ["--staged"]).code).toBe(0);
    git(root, ["commit", "-qm", "notes"]);
    const sweep = runIn(root, []);
    if (engineIsNewer()) {
      expect(sweep.code, sweep.stderr).toBe(1);
      expect(sweep.stderr).toContain("HIT: test/notes.md\n");
      expect(sweep.stderr).not.toContain(SSN);
    } else {
      expect(sweep.code, sweep.stderr).toBe(0);
    }
    expect(runIn(root, ["test/notes.md"]).code).toBe(1);
  });

  it("reads neither declared sentinel file on a sweep, and reads each when named", () => {
    const sentinels = ["test/phi-leak.test.ts", "test/scripts/phi-scan.test.ts"];
    const root = makeRepo();
    for (const rel of sentinels) write(root, rel, `// ${SSN}\n`);
    git(root, ["add", "--", ...sentinels]);
    expect(runIn(root, ["--staged"]).code).toBe(0);
    git(root, ["commit", "-qm", "sentinels"]);
    expect(runIn(root, []).code).toBe(0);
    for (const rel of sentinels) expect(runIn(root, [rel]).code, rel).toBe(1);
  });

  it("reads the scanner's own source on a sweep, which names no value it catches", () => {
    const root = makeRepo();
    write(root, "scripts/phi-scan.ts", `// ${SSN}\n`);
    commitAll(root, "scripts/phi-scan.ts");
    const r = runIn(root, []);
    expect(r.code, r.stderr).toBe(1);
    expect(r.stderr).toContain("HIT: scripts/phi-scan.ts");
  });
});

// ---------------------------------------------------------------------------
// The positive control, over this repository's own tracked paths
// ---------------------------------------------------------------------------

describe("phi-scan: the positive control fires on this repository's own corpus shape", () => {
  const SENTINELS = new Set(["test/phi-leak.test.ts", "test/scripts/phi-scan.test.ts"]);
  const ALLOW_LIST_REL = "scripts/phi-allow-list.txt";
  const REAL_ALLOW_LIST = readFileSync(ALLOW_LIST_PATH, "utf8");
  const PAYLOAD = `SSN: ${SSN}\nContact: ${EMAIL}\n`;

  function realTrackedPaths(): string[] {
    return git(REPO_ROOT, ["ls-files", "-z"])
      .split("\0")
      .filter((p) => p.length > 0);
  }

  /** A repository with this repository's tracked paths and placeholder contents. */
  function mirror(contentFor: (path: string) => string): string {
    const root = mkdtempSync(join(realpathSync(tmpdir()), "fhir-phi-scan-mirror-"));
    repos.push(root);
    const paths = realTrackedPaths();
    for (const rel of paths) write(root, rel, contentFor(rel));
    git(root, ["init", "-q", "."]);
    git(root, ["config", "core.hooksPath", join(root, ".no-hooks")]);
    for (let i = 0; i < paths.length; i += 200)
      git(root, ["add", "--", ...paths.slice(i, i + 200)]);
    git(root, ["commit", "-qm", "mirror"]);
    return root;
  }

  /**
   * The segments the report lists under each path it names, with the label the index route adds to a
   * path taken off.
   */
  function reportedSegments(stderr: string): Map<string, Set<string>> {
    const byPath = new Map<string, Set<string>>();
    for (const block of stderr.split("[phi-scan] HIT: ").slice(1)) {
      const [named = "", ...lines] = block.split("\n");
      const path = named.replace(/ \(git index[^)]*\)$/, "");
      const segments = byPath.get(path) ?? new Set<string>();
      for (const line of lines) {
        const segment = /^ {2}segment=(\S+) /.exec(line)?.[1];
        if (segment !== undefined) segments.add(segment);
      }
      byPath.set(path, segments);
    }
    return byPath;
  }

  const clean = (rel: string): string =>
    rel === ALLOW_LIST_REL ? REAL_ALLOW_LIST : "placeholder\n";

  it("mirrors a corpus the scanner clears, so a hit below is the payload and not the shape", () => {
    const r = runIn(mirror(clean), []);
    expect(r.code, `${r.stdout}${r.stderr}`).toBe(0);
  }, 60_000);

  /**
   * Every path carries the payload from the mirror's one commit, and one scan reads them all, since
   * git is what costs time on a Windows runner. Each path must be named with both of the payload's
   * findings, so a hit in one path, or by one rule, cannot stand in for another. The scanner sets
   * `process.exitCode` rather than calling `process.exit`, so a report written to a pipe is flushed
   * whole and its size cannot drop its tail.
   */
  it("fires on every tracked path that is not exempt", () => {
    const all = realTrackedPaths();
    // Markdown is exempt from the sweep on the older engine only; the newer one reads it.
    const markdownExempt = !engineIsNewer();
    const exempt = new Set(
      all.filter((p) => (markdownExempt && p.toLowerCase().endsWith(".md")) || SENTINELS.has(p)),
    );
    const expected = all.filter((p) => !exempt.has(p));
    expect(expected.length).toBeGreaterThan(100);

    const root = mirror((rel) => {
      // Unique per path, since the engine reads one blob once.
      const payload = `${PAYLOAD}at ${rel}\n`;
      return rel === ALLOW_LIST_REL ? `${REAL_ALLOW_LIST}\n${payload}` : payload;
    });
    const r = runIn(root, []);
    // A refusal prints its own reason and names no path.
    expect([0, 1], `${r.stdout}${r.stderr}`).toContain(r.code);
    const found = reportedSegments(r.stderr);

    // The lists come before the exit code of a hit, so a failure names every path that is wrong.
    const missed = expected.flatMap((p) => {
      const lacking = ["(ssn)", "(email)"].filter((segment) => !found.get(p)?.has(segment));
      return lacking.length === 0 ? [] : [`${p} ${lacking.join(" ")}`];
    });
    expect(missed, `paths the sweep did not report in full:\n${missed.join("\n")}`).toEqual([]);
    const wronglyRead = [...exempt].filter((p) => found.has(p));
    expect(wronglyRead, `exempt paths the sweep reported:\n${wronglyRead.join("\n")}`).toEqual([]);
    expect(r.code, `${r.stdout}${r.stderr}`).toBe(1);
  }, 60_000);
});

describe("phi-scan: a start that names no script file still scans", { timeout: 60_000 }, () => {
  // The script asks `process.argv[1]` whether it is the command. In each start below that names no
  // file, so the answer has to be yes: a no exits 0 with nothing scanned, which reads as clean.
  const startRoots: string[] = [];

  afterAll(() => {
    for (const root of startRoots) rmSync(root, { recursive: true, force: true });
  });

  /** Start tsx with `args` in a repository that holds this scanner, its engine and one violator. */
  function startOverViolator(
    args: readonly string[],
    input = "",
  ): { code: number | null; stdout: string; stderr: string } {
    const root = mkdtempSync(join(realpathSync(tmpdir()), "phi-scan-start-"));
    startRoots.push(root);
    // A folder with the script's name, which `scripts/phi-scan` then names in place of the script.
    for (const folder of ["scripts/phi-scan", "src", "test/fixtures", "docs-content"]) {
      mkdirSync(join(root, folder), { recursive: true });
    }
    for (const name of ["package.json", "scripts/phi-scan.ts", "scripts/phi-allow-list.txt"]) {
      copyFileSync(join(process.cwd(), name), join(root, name));
    }
    symlinkSync(join(process.cwd(), "node_modules"), join(root, "node_modules"), "junction");
    const files = {
      ".gitignore": "node_modules\n",
      "README.md": "# Placeholder\n",
      "docs-content/page.md": "# Placeholder\n",
      "src/ordinary.ts": "export const answer = 42;\n",
      "test/fixtures/ordinary.txt": "placeholder\n",
      "test/importer.ts": 'import "../scripts/phi-scan.ts";\n',
      "test/violator.ts": `export const id = "${["123", "45", "6789"].join("-")}";\n`,
    };
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
    const identity = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
    for (const step of [
      ["init", "-q"],
      ["add", "."],
      [...identity, "-c", "commit.gpgsign=false", "commit", "-qm", "base"],
    ]) {
      const done = spawnSync("git", step, { cwd: root, encoding: "utf8" });
      expect(done.status, done.stderr).toBe(0);
    }
    const tsx = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
    const run = spawnSync(process.execPath, [tsx, ...args], {
      cwd: root,
      encoding: "utf8",
      input,
      timeout: 30_000,
    });
    return { code: run.status, stdout: run.stdout, stderr: run.stderr };
  }

  function expectReport(run: { code: number | null; stdout: string; stderr: string }): void {
    expect(run.code, `${run.stdout}${run.stderr}`).toBe(1);
    expect(run.stderr).toContain("HIT: test/violator.ts");
  }

  // Skipped on Deno, which will not start a folder's name.
  it.skipIf("Deno" in globalThis)(
    "by its name without the extension, beside a folder of that name",
    () => {
      expectReport(startOverViolator(["scripts/phi-scan"]));
    },
  );

  // Skipped on Bun and Deno, where tsx given no argument never reads its standard input.
  it.skipIf("Deno" in globalThis || process.versions["bun"] !== undefined)(
    "from standard input, with no argument",
    () => {
      const source = readFileSync(join(process.cwd(), "scripts", "phi-scan.ts"), "utf8");
      expectReport(startOverViolator([], source));
    },
  );

  // Skipped on Deno, which does not load the module: it ignores `--import` beside `-e`, and it has no
  // `import()` in the inline script it runs for tsx.
  it.skipIf("Deno" in globalThis)("by --import, ahead of an inline script", () => {
    expectReport(startOverViolator(["--import", "./scripts/phi-scan.ts", "-e", "0"]));
  });

  it.skipIf("Deno" in globalThis)("by an import() in an inline script", () => {
    expectReport(startOverViolator(["-e", 'import("./scripts/phi-scan.ts")']));
  });

  it("but scans nothing when another script file imports it", () => {
    const run = startOverViolator(["test/importer.ts"]);
    expect(run.code, run.stderr).toBe(0);
    // Node may warn here about tsx itself, so only the scanner's own output is looked for.
    expect(run.stdout + run.stderr).not.toContain("[phi-scan]");
  });
});
