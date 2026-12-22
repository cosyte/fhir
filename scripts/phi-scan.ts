#!/usr/bin/env tsx
/**
 * `@cosyte/fhir` PHI scanner, the CI and pre-commit half of the PHI commit gate.
 *
 * THE MACHINERY IS NOT IN THIS FILE. The scan is the shared engine, `runPhiScan` from
 * `@cosyte/script-utils/phi-scan`: argument parsing and the three routes (`all`, `--staged`, named
 * paths), the walk, the union with the bytes git carries, content deduplication, the completeness
 * rule, every refusal (a symbolic link, a gitlink, an unmerged path, a target enumerated and never
 * read), the allow-list reader, the `--allow-fixture` gate and its log in `phi-scan-overrides.md`,
 * the report, and the cross-cutting floor (a dashed Social Security number shape and an email at an
 * undeclared domain, over every file). What is here is what is FHIR's: the field detector, handed to
 * the engine as one plug-in (`fhirDetector`), and the scope this repository has always scanned.
 *
 * A FINDING CARRIES A PLACE AND A RULE, NEVER A VALUE. The plug-in returns `{ place, rule, line? }`,
 * where `place` is one of the places it declared before any file was read and `rule` is one of the
 * engine's rule names. The engine prints its own sentence for the rule, and refuses a finding with
 * any other key, so no path in this file can put a matched token into a report.
 *
 * WHY AN ALLOW-LIST. A FHIR resource carries PHI by design (names, dates of birth, SSNs, MRNs,
 * addresses, phones and emails). A JSON resource could carry an inline `"_synthetic": true` marker,
 * but that would change the very round trip the fixtures prove, so the positive declaration that a
 * fixture's identifiers are fake is `scripts/phi-allow-list.txt`. Any PHI-shaped token it does not
 * declare is a hit, so a new fixture either reuses declared tokens or extends the list, a reviewed
 * act.
 *
 * WHAT THE PLUG-IN READS, BY PATH:
 *
 *   - a file under `test/__fixtures__/` with a FHIR wire-format extension (`.json`, `.ndjson`,
 *     `.xml`) gets the STRUCTURED scan: the resource is parsed (JSON, NDJSON line by line) or its
 *     element/value-attribute pairs are read (XML), and only the elements that carry each category
 *     are checked: a HumanName's `family`, `given` and `text`; `birthDate` and `deceasedDateTime`;
 *     an Address's `line` and `text`; and the `value` of a `telecom` or an `identifier`. A `name`
 *     that is a plain string (`Organization.name`, `StructureDefinition.name`) is a label, not a
 *     person, and is never name-checked;
 *   - every other file gets the SOURCE pass: the FHIR-keyed literal recognizer below, which reads
 *     names, dates of birth and street address lines spelled out in source as an object-literal
 *     value or a double-quoted XML `value` attribute.
 *
 * TWO FLOOR CASES THE ENGINE CLEARS AND THE SCANNER THIS REPLACES DID NOT. The plug-in reports both
 * so no dashed SSN or email passes here that passed nothing before:
 *
 *   - a dashed SSN shape whose digits an `ID` line declares (`(ssn)`): the engine's floor clears it,
 *     and this repository's floor never consulted the allow-list for one;
 *   - an email at an undeclared domain that an `EMAIL <address>` or `EMAIL <path> <address>` line
 *     declares (`(email)`): this repository has only ever cleared an email by its domain, through
 *     `EMAILDOMAIN`.
 *
 * AND ONE ALLOW-LIST TAG IT DOES NOT HONOR. The engine reads `ADDRESS` as a second spelling of
 * `ADDR`. This repository's allow-list has only ever declared a street line with `ADDR`, so a line
 * that only an `ADDRESS` declaration names is still reported here.
 *
 * SCOPE. `all` mode walks `test/` and `src/`, and the engine adds every other tracked file from the
 * index. Markdown is read by neither sweeping route (documentation may describe a violator value),
 * and is read when named. `--staged` reads `test/` (and the path itself), `src/` (and the path
 * itself) and `.ts` files under `src/`, never Markdown. Two literal paths are read by no sweeping
 * route, each because it spells out the values this gate must catch: the redaction-contract
 * sentinel battery and this scanner's own test. Each is logged under "Bypass entries" in
 * `phi-scan-overrides.md`, and each is still read when named on the command line. This file is
 * read like any other, so its comments name no value the gate would catch.
 *
 * EXIT CODES. 0 clean, 1 hits found, 2 the scan refused or could not run. The engine is loaded by
 * the dynamic import at the bottom of this file, inside the handler, so an engine that is not
 * installed refuses at 2 instead of taking node's own exit 1, which means hits found. The code is
 * set on `process.exitCode` rather than passed to `process.exit`, which can end the process before
 * a long report written to a pipe is flushed. A fault after the code is set (an error event from a
 * stream, a rejection nobody handled) is refused at 2 too: left to node, it exits 1, which would
 * turn a refusal or a clean scan into a report of hits. And a scan that has set its code but whose
 * process is still running some seconds later, with its report written out, is refused at 2 and
 * ended: something it loaded holds a handle open, and a gate that never exits blocks a commit or a
 * CI job until it is killed, with no verdict.
 */

import { readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Types only, erased at run time. The engine itself is loaded by the dynamic import at the bottom.
import type {
  AllowList,
  PhiDetector,
  PhiFinding,
  PhiRule,
  PhiScanConfig,
} from "@cosyte/script-utils/phi-scan";

// ---------------------------------------------------------------------------
// Scope
// ---------------------------------------------------------------------------

/** The roots `all` mode walks. The engine adds every other tracked file from the index. */
const SCAN_ROOTS: readonly string[] = ["test", "src"];

/** Repo-relative prefix whose contents get the structured FHIR scan. */
const FIXTURE_PREFIX = "test/__fixtures__/";

/**
 * Files whose whole point is to carry PHI-shaped strings, read by no sweeping route. Each is a
 * literal path logged under "Bypass entries" in `phi-scan-overrides.md`, and each is still read
 * when named on the command line.
 *
 *   - `test/phi-leak.test.ts`: the redaction-contract sentinel battery;
 *   - `test/scripts/phi-scan.test.ts`: this scanner's own test.
 */
const SENTINEL_FILES: ReadonlySet<string> = new Set([
  "test/phi-leak.test.ts",
  "test/scripts/phi-scan.test.ts",
]);

/** Whether a staged path blocks a commit: everything under `test/`, and `.ts` under `src/`. */
function isStagedReadable(relPath: string): boolean {
  if (relPath.toLowerCase().endsWith(".md")) return false;
  return (
    relPath === "test" ||
    relPath.startsWith("test/") ||
    relPath === "src" ||
    (relPath.startsWith("src/") && relPath.endsWith(".ts"))
  );
}

// ---------------------------------------------------------------------------
// Places and rules
// ---------------------------------------------------------------------------

/** Every place a finding may name, declared to the engine before any file is read. */
const PLACES = [
  "name.family",
  "name.given",
  "name.text",
  "birthDate",
  "deceasedDateTime",
  "address.line",
  "address.text",
  "telecom.value",
  "identifier.value",
  "source:name.family",
  "source:name.given",
  "source:birthDate",
  "source:deceasedDateTime",
  "source:address.line",
  "(ssn)",
  "(email)",
] as const;

type Place = (typeof PLACES)[number];

/** Collects findings for one view of one file. */
interface Sink {
  add: (place: Place, rule: PhiRule, line?: number) => void;
}

/**
 * The parsed allow-list, as this repository reads it. `dobs` are normalized (the engine keeps them
 * as written), and `addresses` leave out every street line that only an `ADDRESS` line declares.
 */
interface Declared {
  names: ReadonlySet<string>;
  dobs: ReadonlySet<string>;
  addresses: ReadonlySet<string>;
  ids: ReadonlySet<string>;
  emailDomains: ReadonlySet<string>;
}

// Name tokens that are honorific, degree or suffix codes, never a person's identifying name.
const NAME_NOISE_TOKENS: ReadonlySet<string> = new Set([
  "MD",
  "DO",
  "DR",
  "MR",
  "MRS",
  "MS",
  "MISS",
  "JR",
  "SR",
  "II",
  "III",
  "IV",
  "RN",
  "NP",
  "PA",
  "PHD",
  "DDS",
  "DMD",
  "ESQ",
  "PROF",
  "FNP",
  "APRN",
]);

// ---------------------------------------------------------------------------
// Shared token and shape helpers
// ---------------------------------------------------------------------------

/** A date as `YYYYMMDD`, `YYYYMM` or `YYYY`, or null for a value that is not one. */
export function normalizeDob(value: string): string | null {
  const digits = value.replace(/\D/g, "");
  if (digits.length >= 8) {
    const d = digits.slice(0, 8);
    const month = Number(d.slice(4, 6));
    const day = Number(d.slice(6, 8));
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return d;
  }
  if (/^\d{6}$/.test(digits)) {
    const month = Number(digits.slice(4, 6));
    if (month < 1 || month > 12) return null;
    return digits;
  }
  if (/^\d{4}$/.test(digits)) return digits; // year-only precision
  return null;
}

/** Escape a literal string for embedding in a RegExp. */
function reEscape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * A line break as a file can spell one: CRLF, LF, or a lone CR. CRLF is tried first, so it is one
 * break and never two.
 */
const LINE_BREAK = /\r\n|\r|\n/g;

/**
 * The one-based line of an offset in `text`, as a function. The line starts are found once per
 * text and binary-searched, so a file with a value on every line costs time in proportion to its
 * length: counting the newlines from the start on every call made a 40,000-line file take seconds.
 * A lone CR ends a line as LF does, so a file saved with CR line endings names the right line.
 */
export function lineIndex(text: string): (offset: number) => number {
  const starts = [0];
  for (const m of text.matchAll(LINE_BREAK)) starts.push(m.index + m[0].length);
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

/** Unicode-aware name tokenizer: significant tokens only (middle initials dropped). */
function nameTokens(value: string): string[] {
  const out: string[] = [];
  for (const raw of value.split(/[^\p{L}]+/u)) {
    if (raw.length === 0) continue;
    if (!/\p{L}/u.test(raw)) continue;
    // A single Latin letter is a middle initial, not identifying. A single CJK ideograph, kana or
    // hangul IS a name (Chinese and Korean surnames are one character).
    const isCjk = /[぀-ヿ㐀-鿿가-힯]/u.test(raw);
    if (raw.length < 2 && !isCjk) continue;
    out.push(raw);
  }
  return out;
}

function isEmailShaped(value: string): boolean {
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value.trim());
}

// ---------------------------------------------------------------------------
// Category checks
// ---------------------------------------------------------------------------

function checkNameString(
  sink: Sink,
  place: Place,
  value: string,
  allow: Declared,
  line?: number,
): void {
  for (const tok of nameTokens(value)) {
    if (NAME_NOISE_TOKENS.has(tok.toUpperCase())) continue;
    if (!allow.names.has(tok.toUpperCase())) sink.add(place, "name", line);
  }
}

function checkDate(
  sink: Sink,
  place: Place,
  rule: PhiRule,
  value: string,
  allow: Declared,
  line?: number,
): void {
  const dob = normalizeDob(value);
  if (dob === null) return;
  if (!allow.dobs.has(dob)) sink.add(place, rule, line);
}

function checkAddressLine(
  sink: Sink,
  place: Place,
  value: string,
  allow: Declared,
  line?: number,
): void {
  const street = value.trim();
  // A street line: house number + at least one word (`123 Main St`).
  if (!/^\d+\s+\p{L}/u.test(street)) return;
  if (!allow.addresses.has(street.toLowerCase())) sink.add(place, "address", line);
}

/** A ContactPoint.value or Identifier.value: email, SSN-shaped and phone checks. */
function checkContactValue(
  sink: Sink,
  place: Place,
  value: string,
  allow: Declared,
  line?: number,
): void {
  const v = value.trim();
  if (v.length === 0) return;
  if (isEmailShaped(v)) {
    const domain = (v.split("@")[1] ?? "").toLowerCase();
    if (!allow.emailDomains.has(domain)) sink.add(place, "email", line);
    return;
  }
  const digits = v.replace(/\D/g, "");
  // A 9-digit value is SSN-shaped; declare it synthetic in the allow-list.
  if (/^\d{9}$/.test(digits) && !allow.ids.has(digits.toUpperCase())) {
    sink.add(place, "ssn", line);
    return;
  }
  // A dialable phone is 10 or more digits, and one with `555` in it is read as fictional. This is
  // the rule this repository has always held, kept as it is: it does not hold a number to the
  // reserved block 555-0100 to 555-0199, which the engine's sentence for the rule names.
  if (digits.length >= 10 && !digits.includes("555") && !allow.ids.has(digits.toUpperCase())) {
    sink.add(place, "phone", line);
  }
}

// ---------------------------------------------------------------------------
// The floor cases the engine clears (see the docblock at the top)
// ---------------------------------------------------------------------------

const DASHED_SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const EMAIL = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

/** The run of address characters ending where `index` starts, as the engine extends a match. */
function withRunBefore(text: string, index: number, match: string): string {
  let start = index;
  while (start > 0 && /[A-Za-z0-9._%+-]/.test(text[start - 1] ?? "")) start -= 1;
  return text.slice(start, index) + match;
}

function floorComplement(
  path: string,
  text: string,
  engineAllow: AllowList,
  allow: Declared,
  sink: Sink,
): void {
  const lineOf = lineIndex(text);
  for (const m of text.matchAll(DASHED_SSN)) {
    const declared = allow.ids.has(m[0].toUpperCase()) || allow.ids.has(m[0].replace(/\D/g, ""));
    if (declared) sink.add("(ssn)", "ssn", lineOf(m.index));
  }
  const fileEmails = engineAllow.fileEmails.get(path);
  for (const m of text.matchAll(EMAIL)) {
    const domain = (m[1] ?? "").toLowerCase();
    if (allow.emailDomains.has(domain)) continue;
    const spellings = [m[0].toLowerCase(), withRunBefore(text, m.index, m[0]).toLowerCase()];
    const cleared = spellings.some((s) => engineAllow.emails.has(s) || fileEmails?.has(s) === true);
    if (cleared) sink.add("(email)", "email", lineOf(m.index));
  }
}

// ---------------------------------------------------------------------------
// The FHIR-keyed literal recognizer (the source pass)
// ---------------------------------------------------------------------------

/**
 * A test builds its resources as TypeScript literals, so a surname typed as `family: "..."` in a
 * `.ts` file is read by nothing in the floor, which looks for a dashed SSN and an email. This reads
 * it. It covers NAMES, DATES OF BIRTH AND STREET ADDRESSES, spelled out in source as an
 * object-literal value or a double-quoted XML `value` attribute. What it does not cover, as the set:
 *
 *   - `text` is not keyed. `HumanName.text` and `Address.text` are PHI, but a flat pass cannot tell
 *     them from `CodeableConcept.text`, `Narrative.text` or an assertion message;
 *   - `identifier.value` and `telecom.value` are not keyed: bare `value` is the most overloaded key
 *     in FHIR (`Quantity.value`, `Extension.value[x]`, every primitive), and source has no block
 *     boundary to scope it with;
 *   - a single-quoted XML attribute (`value='...'`) and XML element text (`<given>...</given>`);
 *   - a value the file computes rather than spells (an identifier, a call, a `${...}`
 *     substitution), and a computed key (`{ ["family"]: "..." }`);
 *   - a letter run between an `&` and a `;`, blanked with the entity references it is there to
 *     suppress, and so a name spelled entirely as character references.
 *
 * Put a resource that needs full coverage in `test/__fixtures__/`.
 */
const SOURCE_LITERAL_KEYS =
  /(?:^|[^\w$.])\\?["'`]?(family|given|birthDate|deceasedDateTime|line)\\?["'`]?\s*:\s*/g;

/**
 * A `${...}` substitution span, blanked before anything is read: reading it would report the
 * expression (`surname`) as a person name, and skipping the whole literal would drop the XML this
 * suite writes as template literals with an interpolated namespace. The blank keeps the span's line
 * breaks, so a finding's line number is the line the file shows.
 */
const TEMPLATE_SUBSTITUTION = /\$\{[^{}]*\}/g;

/**
 * An XML entity or character reference, blanked to a space: it is a reference, not spelled-out
 * content. A space splits a token and can never join two, so `Smith&amp;Jones` reports both halves.
 */
const XML_ENTITY_REF = /&#?[A-Za-z0-9]+;/g;

/**
 * Decode the string escapes a TypeScript literal can spell a character with, to a bounded fixed
 * point of three rounds: a resource written as a JSON document inside a TypeScript string is two
 * layers of escaping. Unknown escapes drop to their literal character, as the language does.
 */
function decodeSourceEscapes(raw: string): string {
  let out = raw;
  for (let round = 0; round < 3; round += 1) {
    const next = decodeSourceEscapesOnce(out);
    if (next === out) break;
    out = next;
  }
  return out;
}

function decodeSourceEscapesOnce(raw: string): string {
  return raw.replace(
    /\\(u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(.))/gs,
    (...m) => {
      const [, , braced, u4, x2, other] = m as (string | undefined)[];
      const hex = braced ?? u4 ?? x2;
      if (hex !== undefined) {
        const cp = Number.parseInt(hex, 16);
        // A lone surrogate is not a scalar value; leave the escape as written.
        if (cp >= 0xd800 && cp <= 0xdfff) return `\\u${hex}`;
        try {
          return String.fromCodePoint(cp);
        } catch {
          return `\\u${hex}`;
        }
      }
      const single = other ?? "";
      switch (single) {
        case "n":
          return "\n";
        case "t":
          return "\t";
        case "r":
          return "\r";
        case "0":
          return "\0";
        default:
          return single;
      }
    },
  );
}

/** How far past a matched key the value reader will look. */
const LITERAL_SCAN_LIMIT = 200_000;

function isQuote(c: string | undefined): boolean {
  return c === '"' || c === "'" || c === "`";
}

/**
 * Read one quoted string starting at `i`, or `null`, returning the raw body. An escaped delimiter
 * opens a string too: a JSON resource inside a double-quoted TypeScript string spells its keys and
 * values `\"family\"`.
 */
function readQuoted(text: string, i: number): { value: string; end: number } | null {
  let start = i;
  const escaped = text[i] === "\\" && isQuote(text[i + 1]);
  if (escaped) start = i + 1;
  const quote = text[start];
  if (!isQuote(quote)) return null;

  let j = start + 1;
  let body = "";
  while (j < text.length) {
    const c = text[j];
    if (c === undefined) break;
    if (escaped) {
      if (c === "\\" && text[j + 1] === quote) return { value: body, end: j + 2 };
      body += c;
      j += 1;
      continue;
    }
    if (c === "\\") {
      body += c + (text[j + 1] ?? "");
      j += 2;
      continue;
    }
    if (c === quote) return { value: body, end: j + 1 };
    body += c;
    j += 1;
  }
  return null;
}

/** Advance past whitespace and both comment forms. */
function skipTrivia(text: string, i: number): number {
  let j = i;
  for (;;) {
    while (j < text.length && /\s/.test(text[j] ?? "")) j += 1;
    if (text.startsWith("//", j)) {
      const nl = text.indexOf("\n", j);
      if (nl < 0) return text.length;
      j = nl + 1;
      continue;
    }
    if (text.startsWith("/*", j)) {
      const close = text.indexOf("*/", j);
      if (close < 0) return text.length;
      j = close + 2;
      continue;
    }
    return j;
  }
}

/**
 * Read the string literal, or the array of string literals, that follows a matched key. It scans,
 * tracking quoting and bracket depth, rather than slicing a window: a `]` inside a string or an
 * index expression must not end the array, and a closing bracket far away must not drop it. The
 * bound is a character budget. A non-string member contributes nothing.
 */
function readLiteralValues(text: string, from: number): string[] {
  const limit = Math.min(text.length, from + LITERAL_SCAN_LIMIT);
  let i = skipTrivia(text, from);
  if (i >= limit) return [];

  const direct = readQuoted(text, i);
  if (direct !== null) return [decodeSourceEscapes(direct.value)];
  if (text[i] !== "[") return [];

  const out: string[] = [];
  let depth = 0;
  while (i < limit) {
    const c = text[i];
    if (c === "[") {
      depth += 1;
      i += 1;
      continue;
    }
    if (c === "]") {
      depth -= 1;
      if (depth === 0) return out;
      i += 1;
      continue;
    }
    const quoted = readQuoted(text, i);
    if (quoted !== null) {
      out.push(decodeSourceEscapes(quoted.value));
      i = quoted.end;
      continue;
    }
    i += 1;
  }
  // Unterminated within the budget: return what was read rather than nothing.
  return out;
}

/** Every `value` attribute of an element named `<tag ...>`, with its offset. */
function xmlValues(text: string, tag: string): [string, number][] {
  const re = new RegExp(`<${reEscape(tag)}\\b[^>]*\\bvalue="([^"]*)"`, "g");
  const out: [string, number][] = [];
  for (const m of text.matchAll(re)) {
    if (m[1] !== undefined) out.push([m[1], m.index]);
  }
  return out;
}

function scanSourceLiterals(content: string, allow: Declared, sink: Sink): void {
  const text = content
    .replace(TEMPLATE_SUBSTITUTION, (span) => ` ${span.replace(/[^\n]/g, "")}`)
    .replace(XML_ENTITY_REF, " ");
  const lineOf = lineIndex(text);

  for (const m of text.matchAll(SOURCE_LITERAL_KEYS)) {
    const key = m[1];
    if (key === undefined) continue;
    const line = lineOf(m.index + m[0].length);
    for (const value of readLiteralValues(text, m.index + m[0].length)) {
      dispatchSourceValue(key, value, allow, sink, line);
    }
  }

  // The XML spelling, read by the same extractor the fixture XML scan uses.
  for (const key of ["family", "given", "birthDate", "deceasedDateTime", "line"] as const) {
    for (const [value, at] of xmlValues(text, key)) {
      dispatchSourceValue(key, decodeSourceEscapes(value), allow, sink, lineOf(at));
    }
  }
}

function dispatchSourceValue(
  key: string,
  value: string,
  allow: Declared,
  sink: Sink,
  line: number,
): void {
  switch (key) {
    case "family":
      checkNameString(sink, "source:name.family", value, allow, line);
      break;
    case "given":
      checkNameString(sink, "source:name.given", value, allow, line);
      break;
    case "birthDate":
      checkDate(sink, "source:birthDate", "birth-date", value, allow, line);
      break;
    case "deceasedDateTime":
      checkDate(sink, "source:deceasedDateTime", "date", value, allow, line);
      break;
    case "line":
      checkAddressLine(sink, "source:address.line", value, allow, line);
      break;
    default:
      break;
  }
}

// ---------------------------------------------------------------------------
// The structured scan: FHIR JSON and NDJSON
// ---------------------------------------------------------------------------

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/** Scan a HumanName object or array. A string `name` is a resource label, skipped. */
function scanHumanName(node: unknown, allow: Declared, sink: Sink, line?: number): void {
  if (Array.isArray(node)) {
    for (const item of node) scanHumanName(item, allow, sink, line);
    return;
  }
  if (!isRecord(node)) return;
  const family = node["family"];
  if (typeof family === "string") checkNameString(sink, "name.family", family, allow, line);
  const text = node["text"];
  if (typeof text === "string") checkNameString(sink, "name.text", text, allow, line);
  const given = node["given"];
  if (typeof given === "string") checkNameString(sink, "name.given", given, allow, line);
  else if (Array.isArray(given)) {
    for (const g of given) {
      if (typeof g === "string") checkNameString(sink, "name.given", g, allow, line);
    }
  }
  // prefix and suffix are honorifics and generational suffixes, not scanned.
}

function scanValueOf(
  node: unknown,
  place: "telecom.value" | "identifier.value",
  allow: Declared,
  sink: Sink,
  line?: number,
): void {
  if (Array.isArray(node)) {
    for (const item of node) scanValueOf(item, place, allow, sink, line);
    return;
  }
  if (!isRecord(node)) return;
  const v = node["value"];
  if (typeof v === "string") checkContactValue(sink, place, v, allow, line);
}

function scanAddress(node: unknown, allow: Declared, sink: Sink, line?: number): void {
  if (Array.isArray(node)) {
    for (const item of node) scanAddress(item, allow, sink, line);
    return;
  }
  if (!isRecord(node)) return;
  const lines = node["line"];
  if (typeof lines === "string") checkAddressLine(sink, "address.line", lines, allow, line);
  else if (Array.isArray(lines)) {
    for (const l of lines) {
      if (typeof l === "string") checkAddressLine(sink, "address.line", l, allow, line);
    }
  }
  const text = node["text"];
  if (typeof text === "string") checkAddressLine(sink, "address.text", text, allow, line);
}

/**
 * Walk the parsed resource. A known PHI-bearing key is dispatched to its category check, and every
 * value is then recursed into, so a nested resource (`contained`, `entry.resource`, an extension's
 * `value[x]`) is reached. The generic recursion into a HumanName visits `family` and `given` as bare
 * strings, which are not dispatch keys, so nothing is checked twice.
 */
function walkResource(node: unknown, allow: Declared, sink: Sink, line?: number): void {
  if (Array.isArray(node)) {
    for (const item of node) walkResource(item, allow, sink, line);
    return;
  }
  if (!isRecord(node)) return;
  for (const [key, value] of Object.entries(node)) {
    switch (key) {
      case "name":
        scanHumanName(value, allow, sink, line);
        break;
      case "telecom":
        scanValueOf(value, "telecom.value", allow, sink, line);
        break;
      case "address":
        scanAddress(value, allow, sink, line);
        break;
      case "identifier":
        scanValueOf(value, "identifier.value", allow, sink, line);
        break;
      case "birthDate":
        if (typeof value === "string")
          checkDate(sink, "birthDate", "birth-date", value, allow, line);
        break;
      case "deceasedDateTime":
        if (typeof value === "string")
          checkDate(sink, "deceasedDateTime", "date", value, allow, line);
        break;
      default:
        break;
    }
    walkResource(value, allow, sink, line);
  }
}

/** A malformed or fragmentary resource gets the floor only, which the engine runs on every file. */
function scanJsonText(text: string, allow: Declared, sink: Sink): void {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return;
  }
  walkResource(parsed, allow, sink);
}

function scanNdjsonText(text: string, allow: Declared, sink: Sink): void {
  const lineOf = lineIndex(text);
  // Records are split on LF (or CRLF). JSON reads a lone CR as whitespace, so a record may hold one,
  // and a pretty-printed resource saved with CR endings is one record. Only a line that does not
  // parse and holds a lone CR is split again on CR, which reads a file whose records end in CR.
  const LF_RECORD = /\r?\n/g;
  let at = 0;
  for (const m of [...text.matchAll(LF_RECORD), null]) {
    const stop = m === null ? text.length : m.index;
    scanNdjsonRecord(text.slice(at, stop), at, lineOf, allow, sink);
    if (m !== null) at = m.index + m[0].length;
  }
}

/** Parse one record, or, when it does not parse and holds a lone CR, each CR-separated piece. */
function scanNdjsonRecord(
  record: string,
  offset: number,
  lineOf: (offset: number) => number,
  allow: Declared,
  sink: Sink,
): void {
  const parsed = parseJsonLine(record);
  if (parsed !== undefined) {
    walkResource(parsed.value, allow, sink, lineOf(offset));
    return;
  }
  if (!record.includes("\r")) return;
  let at = 0;
  for (const piece of record.split("\r")) {
    const value = parseJsonLine(piece);
    if (value !== undefined) walkResource(value.value, allow, sink, lineOf(offset + at));
    at += piece.length + 1;
  }
}

/** The parsed value of a non-blank line, or `undefined` for a blank or unparsable one. */
function parseJsonLine(line: string): { value: unknown } | undefined {
  if (line.trim().length === 0) return undefined;
  try {
    return { value: JSON.parse(line) as unknown };
  } catch {
    return undefined;
  }
}

// ---------------------------------------------------------------------------
// The structured scan: FHIR XML
// ---------------------------------------------------------------------------

function scanXmlText(text: string, allow: Declared, sink: Sink): void {
  const lineOf = lineIndex(text);
  // FHIR XML represents a primitive as `<element value="..."/>`. Only the PHI-bearing element
  // names are read, mirroring the JSON element map.
  for (const [v, at] of xmlValues(text, "family")) {
    checkNameString(sink, "name.family", v, allow, lineOf(at));
  }
  for (const [v, at] of xmlValues(text, "given")) {
    checkNameString(sink, "name.given", v, allow, lineOf(at));
  }
  for (const [v, at] of xmlValues(text, "birthDate")) {
    checkDate(sink, "birthDate", "birth-date", v, allow, lineOf(at));
  }
  for (const [v, at] of xmlValues(text, "deceasedDateTime")) {
    checkDate(sink, "deceasedDateTime", "date", v, allow, lineOf(at));
  }
  for (const [v, at] of xmlValues(text, "line")) {
    checkAddressLine(sink, "address.line", v, allow, lineOf(at));
  }
  // ContactPoint.value and Identifier.value serialize as `<value value="..."/>`, and so does
  // `Quantity.value` (`<value value="70.0"/>`). The value is read only inside a `<telecom>` or
  // `<identifier>` block, so a measurement is never read as a phone or an SSN.
  for (const tag of ["telecom", "identifier"] as const) {
    const blockRe = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "g");
    for (const block of text.matchAll(blockRe)) {
      const inner = block[1] ?? "";
      const innerAt = block.index + block[0].indexOf(">") + 1;
      for (const [v, at] of xmlValues(inner, "value")) {
        checkContactValue(sink, `${tag}.value`, v, allow, lineOf(innerAt + at));
      }
    }
  }
}

// ---------------------------------------------------------------------------
// The plug-in
// ---------------------------------------------------------------------------

/** Which scan a path gets. A file is a resource only under the fixture root, by its extension. */
function scanKindOf(path: string): "ndjson" | "xml" | "json" | "source" {
  if (!path.startsWith(FIXTURE_PREFIX)) return "source";
  if (path.endsWith(".ndjson")) return "ndjson";
  if (path.endsWith(".xml")) return "xml";
  if (path.endsWith(".json")) return "json";
  return "source";
}

/** What the engine exports that the plug-in needs, passed in so this file imports no value. */
export interface EngineHelpers {
  isSourceLiteralContainer: (relPath: string) => boolean;
  decodeSourceLiterals: (text: string) => string;
}

/**
 * The street lines that only an `ADDRESS` line declares, lower-cased. The engine reads `ADDRESS` as
 * a second spelling of `ADDR`; this repository does not (see the docblock at the top). An absent or
 * unreadable allow-list declares nothing here, and the engine refuses the run over it.
 */
export function addressOnlyDeclarations(allowListText: string): Set<string> {
  const addr = new Set<string>();
  const address = new Set<string>();
  for (const raw of allowListText.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("#")) continue;
    const tag = line.split(" ", 1)[0] ?? "";
    const value = line.slice(tag.length).trim().toLowerCase();
    if (value.length === 0) continue;
    if (tag === "ADDR") addr.add(value);
    else if (tag === "ADDRESS") address.add(value);
  }
  return new Set([...address].filter((v) => !addr.has(v)));
}

/**
 * The FHIR field detector, as one plug-in of the shared engine.
 *
 * THE ENGINE CALLS IT TWICE FOR A JAVASCRIPT OR TYPESCRIPT SOURCE: over the bytes, then over the
 * engine's escape-decoded view when that differs. The source pass decodes each literal it reads
 * itself, so on the decoded view it would decode a second time and could read a name that nothing
 * spells (an escaped backslash before a letter). On that view the plug-in runs the floor cases
 * only. It knows the view by remembering the decoded text of the call before it, for that path.
 */
export function fhirDetector(
  helpers: EngineHelpers,
  addressOnly: ReadonlySet<string>,
): PhiDetector {
  let pendingView: { path: string; text: string } | undefined;
  return {
    name: "fhir",
    places: PLACES,
    detect({ path, text, allow: engineAllow }): readonly PhiFinding[] {
      const found: PhiFinding[] = [];
      const sink: Sink = {
        add: (place, rule, line) => {
          found.push(line === undefined ? { place, rule } : { place, rule, line });
        },
      };
      const dobs = new Set<string>();
      for (const d of engineAllow.dobs) {
        const n = normalizeDob(d);
        if (n !== null) dobs.add(n);
      }
      const allow: Declared = {
        names: engineAllow.names,
        dobs,
        addresses: new Set([...engineAllow.addresses].filter((a) => !addressOnly.has(a))),
        ids: engineAllow.ids,
        emailDomains: engineAllow.emailDomains,
      };

      const isDecodedView =
        pendingView !== undefined && pendingView.path === path && pendingView.text === text;
      pendingView = undefined;
      floorComplement(path, text, engineAllow, allow, sink);
      if (isDecodedView) return found;

      if (helpers.isSourceLiteralContainer(path)) {
        const decoded = helpers.decodeSourceLiterals(text);
        if (decoded !== text) pendingView = { path, text: decoded };
      }

      const kind = scanKindOf(path);
      if (kind === "ndjson") scanNdjsonText(text, allow, sink);
      else if (kind === "xml") scanXmlText(text, allow, sink);
      else if (kind === "json") scanJsonText(text, allow, sink);
      else scanSourceLiterals(text, allow, sink);
      return found;
    },
  };
}

// ---------------------------------------------------------------------------
// The scan
// ---------------------------------------------------------------------------

/** What a scan needs of the engine, passed in so this file never loads it outside the handler. */
export interface Engine extends EngineHelpers {
  runPhiScan: (config: PhiScanConfig) => number;
}

/**
 * One whole scan with this repository's axes: the engine prints its report and this returns the exit
 * code. It keeps nothing between calls, so the gate's own test can run many scans in one process.
 * The command passes no options; a test names the repository to scan and the arguments, which
 * otherwise come from the process.
 *
 * @param engine - The engine's module.
 * @param options - The repository root and arguments, when not the process's own.
 * @returns 0 clean, 1 hits found, 2 refusal or invocation error.
 * @example
 * scan(engine, { repoRoot: "/tmp/scratch", argv: ["--staged"] });
 */
export function scan(
  engine: Engine,
  options: Pick<PhiScanConfig, "repoRoot" | "argv"> = {},
): number {
  const repoRoot = options.repoRoot ?? process.cwd();
  let allowListText = "";
  try {
    allowListText = readFileSync(join(repoRoot, "scripts", "phi-allow-list.txt"), "utf8");
  } catch {
    // The engine refuses a run whose allow-list it cannot read.
  }
  return engine.runPhiScan({
    ...options,
    exitCodes: { clean: 0, hits: 1, refuse: 2 },
    scanRoots: SCAN_ROOTS,
    isStagedReadable,
    excludedPaths: SENTINEL_FILES,
    detectors: [fhirDetector(engine, addressOnlyDeclarations(allowListText))],
  });
}

/** Whether node was pointed at this file, rather than a test importing the detector. */
function invokedAsCommand(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return true;
  }
}

/** The exit code of a scan that refused or could not run. */
const EXIT_REFUSE = 2;

function refuseOnFailure(err: unknown): number {
  process.stderr.write(
    `[phi-scan] refusing the scan: it failed with an unexpected error: ${
      err instanceof Error ? err.message : String(err)
    }\n`,
  );
  return EXIT_REFUSE;
}

/** Whether a fault reached the process outside the scan's own promise chain. */
let lateFault = false;

/**
 * Refuse over a fault the promise chain below cannot catch. Only the first one is written: when the
 * fault is a broken stderr, writing about it raises another, and writing each of those would never
 * end.
 */
function refuseLateFault(err: unknown): void {
  if (!lateFault) {
    lateFault = true;
    try {
      refuseOnFailure(err);
    } catch {
      // stderr itself may be what failed; the exit code still says the scan refused.
    }
  }
  process.exitCode = EXIT_REFUSE;
}

/**
 * How long a finished scan waits for its process to end on its own, in milliseconds, once its
 * report is written out. A scan with nothing left open ends at once and never waits.
 */
const EXIT_GRACE_MS = 3_000;

/**
 * End the process at exit 2 if it is still running `EXIT_GRACE_MS` after the scan set its code.
 * The timer is unreferenced, so it never holds the process open itself. While a slow reader has not
 * yet taken the whole report, it waits again rather than cut the report short.
 */
function refuseIfStillRunning(): void {
  const timer = setTimeout(() => {
    if (process.stdout.writableLength > 0 || process.stderr.writableLength > 0) {
      refuseIfStillRunning();
      return;
    }
    process.exitCode = EXIT_REFUSE;
    process.stderr.write(
      "[phi-scan] refusing the scan: it finished, but the process did not exit, because something " +
        "it loaded holds a handle open\n",
      () => process.exit(EXIT_REFUSE),
    );
  }, EXIT_GRACE_MS);
  timer.unref();
}

if (invokedAsCommand()) {
  process.on("uncaughtException", refuseLateFault);
  process.on("unhandledRejection", refuseLateFault);
  void import("@cosyte/script-utils/phi-scan")
    .then((engine) => scan(engine))
    .catch(refuseOnFailure)
    .then((exitCode) => {
      process.exitCode = lateFault ? EXIT_REFUSE : exitCode;
      refuseIfStillRunning();
    });
}
