# phi-scan bypass log

This file logs every `--allow-fixture <path>` bypass invocation of
`scripts/phi-scan.ts`. The scanner refuses to honor a `--allow-fixture <path>`
flag UNLESS this file contains an entry referencing the same path. The committed
log is intentionally annoying: it discourages bypass and creates an audit
trail. Prefer extending `scripts/phi-allow-list.txt` (a token-level, reviewed
declaration) over a whole-file bypass.

## How the scanner detects PHI

`scripts/phi-scan.ts` runs the shared PHI scan engine from `@cosyte/script-utils`
with this repository's FHIR field detector as a plug-in. The engine owns the
machinery: the three routes (`all`, `--staged`, named paths), the walk of
`test/` and `src/` unioned with every other tracked file the index carries,
content deduplication, the completeness rule, every refusal (a symbolic link on
any route or path spelling, a gitlink, an unmerged path, an empty index, a target
enumerated and never read), the allow-list reader, the `--allow-fixture` gate
over this log, the report, and the cross-cutting floor (a dashed SSN shape and an
email at an undeclared domain, over every file). Its own documentation states
each of those rules and its limits.

A finding names the file, a place declared before any file is read, an optional
line, and the engine's own sentence for the rule. No finding carries the value
it matched: the engine refuses a plug-in finding with any other field.

The detector is FHIR-shape-aware. It parses each synthetic fixture and
inspects only the elements that actually carry each PHI category, keyed by the
FHIR element name, not a blind text regex, which would trip on coded values and
resource labels. It runs the structured scan on files under `test/__fixtures__/`
by wire-format extension (`.json`, `.xml`, `.ndjson`). Everything else in scope
gets the **source pass**: the conservative dashed-SSN + email shape check, plus
the FHIR-keyed literal recogniser described below. A JSDoc `@example` embedding a
`{"resourceType":"Patient",…}` snippet is still never _parsed_ as a resource.

**The walk roots are `test/` and `src/`, not `test/__fixtures__/` and `src/`.**
Measured before that changed: 55 tracked files sat directly under `test/` and
were reached by **neither** route. Counted with this scanner's own key regex over
those 55 files: **87** object-literal `family` / `given` sites and **21**
`birthDate` sites, plus **33** more `family` / `given` and **3** `birthDate`
spelled as XML `value` attributes. The old
justification was the PHI-leak suite's sentinel battery, which is **two files**,
not the directory. Those two are declared by exact path in the scanner's
`SENTINEL_FILES` and listed under **Bypass entries** below; every other file
under `test/` is in scope by default, and a new one is in scope the moment it is
written.

**Enumerating a source file buys the SSN / email floor and nothing else, so the
recogniser was widened in the same change.** The structured scanner assumes the
file **is** the document, and a test builds its resources as TypeScript object
literals, so a real surname typed as `family: "…"` inside a `.ts` file was read
by nothing: a dashed SSN and an email are neither a name, a date of birth nor a
street address. Measured on `.ts` carrying
`{ resourceType: "Patient", name: [{ family: "…", given: ["…"] }] }`: exit 0,
`OK, no hits`, both before the scope widening (never enumerated) and after it
with the recogniser absent (enumerated, unread).

A key distinction keeps the name detector honest: FHIR `name` is a **HumanName**
(object / array) only on Patient / Practitioner / RelatedPerson / Person and the
`contact` backbone; on Organization / Location / StructureDefinition it is a
plain **string** resource label. The scanner name-scans only a HumanName
object/array: a string `name` is skipped, so `Organization.name`
("Good Health Clinic") never false-flags. The walk recurses into `contained`,
`entry.resource`, and every `value[x]`, so a name nested in a contained resource
or a Bundle entry is still reached.

| Category         | Where it looks                                                                                                                             | Rule                                                                                                                                                                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Person names     | HumanName `family` / `given` / `text` (JSON); `<family>` / `<given>` value attrs (XML)                                                     | each significant name token must be in the `NAME` allow-list (case-insensitive). Single Latin initials are skipped; single CJK ideographs are kept; honorific / degree codes (MD, JR, …) are ignored. A string `name` (resource label) is not scanned.     |
| Date of birth    | `birthDate`, `deceasedDateTime`                                                                                                            | the normalized `YYYYMMDD` / `YYYYMM` / `YYYY` must be in the `DOB` allow-list. A DOB is indistinguishable from a real one by shape, so the allow-list is the only sound gate.                                                                              |
| SSN / identifier | `identifier.value`; `telecom.value`; dashed `\d{3}-\d{2}-\d{4}` anywhere                                                                   | a 9-digit (SSN-shaped) value must be in the `ID` allow-list; a dashed SSN anywhere is always a hit, an `ID` line or not. Prefixed synthetic ids (`SYN-0001`) and resource references (`Patient/1`) are not 9-digit and pass.                               |
| Phone            | `telecom.value` (ContactPoint)                                                                                                             | a ≥10-digit number lacking the `555` fake-exchange convention is a hit.                                                                                                                                                                                    |
| Address          | `Address.line` / `Address.text` (JSON); `<line>` value attrs (XML)                                                                         | a `<number> <word>` street line must be in the `ADDR` allow-list; an `ADDRESS` line does not clear it. `city` / `postalCode` are quasi-identifiers and not gated here.                                                                                     |
| Email            | anywhere (`telecom.value` + free text)                                                                                                     | an email whose domain is not an `EMAILDOMAIN` (reserved / test) domain is a hit, an `EMAIL` line or not.                                                                                                                                                   |
| Source literals  | `family` / `given` / `birthDate` / `deceasedDateTime` / `line` as a key in a source file, followed by a string literal or an array of them | the value goes to the same detector the structured scanner uses. Escapes are decoded to a bounded fixed point (three rounds), because a resource is routinely written as a JSON document inside a TypeScript string and one decode leaves the wrong token. |

**Two omissions from that last row are deliberate.** `text` is not keyed:
`HumanName.text` and `Address.text` are PHI, but a flat text pass cannot tell
them from `CodeableConcept.text`, `Narrative.text` or an assertion message, all
ordinary in this suite, and a gate that false-errors on conformant test code is a
gate someone switches off. `identifier.value` and `telecom.value` are not keyed
for the same reason and more sharply: bare `value` is the most overloaded key in
FHIR (`Quantity.value`, `Extension.value[x]`, every primitive), and the XML
scanner only dares read it inside a `<telecom>` / `<identifier>` block, a
boundary that does not exist in TypeScript source. So the source pass covers
**names, dates of birth and street addresses**, and a 9-digit identifier written
inline still reaches only the dashed-SSN arm. Put a resource that needs full
coverage in `test/__fixtures__/`.

**Three allow-list lines the engine honors and this repository does not.** The
engine's floor clears a dashed SSN shape whose digits an `ID` line declares, and
an email that an `EMAIL <address>` or `EMAIL <path> <address>` line declares; it
also reads `ADDRESS` as a second spelling of `ADDR`. This repository's scan has
never cleared any of the three, so the plug-in reports each of them: a declared
dashed SSN at `(ssn)`, a declared email at `(email)`, and a street line only an
`ADDRESS` line names at its element. An email is cleared here by its domain,
through `EMAILDOMAIN`, and a street line through `ADDR`.

**A JavaScript or TypeScript source is read twice by the engine**: its bytes,
then its escape-decoded view when that differs. The engine's floor runs on both.
The source recognizer decodes each literal it reads itself, so it runs on the
bytes only; on the decoded view the plug-in runs only the three floor cases
above.

## Documented limitations

- **A regular blob staged at a scan root's OWN path still misses the
  STRUCTURED-ONLY detectors.** `scanKindOf` tests
  `startsWith("test/__fixtures__/")`, with a trailing slash, so the root's own
  path cannot reach the FHIR-aware branch, and it still cannot. **Three quarters
  of this gap is gone**: the non-fixture branch now runs the source recogniser,
  so a `name`, `birthDate` or `address.line` written at exactly
  `test/__fixtures__` IS read (measured, exit 1). What is still unread there is
  what only the structured scanner reads, `identifier.value` and `telecom.value`
  (measured, exit 0). The remaining fix belongs to `scanKindOf` rather than to the
  `--staged` scope filter.
- **The XML arm reads ONE of the three ways this suite spells an XML value, and
  "reads both spellings" is a claim about FORMATS, not about spellings within the
  XML format.** It covers the DOUBLE-QUOTED ATTRIBUTE, `<family value="…"/>`,
  because `xmlValues` matches `value="([^"]*)"`. Two spellings are unread and
  both are measured at exit 0:
  - a SINGLE-QUOTED attribute, `<family value='…'/>`, which XML 1.0 admits
    equally and which is the natural spelling inside a double-quoted TypeScript
    string. No live site today.
  - XML ELEMENT TEXT, `<given>…</given>`. **One live site**, and it is in the
    suite whose whole purpose is element text: on the pre-rename line in
    `test/dropped-element-text.test.ts` the `value=`-attribute half reported and
    the element-text half did not, so **the scanner forced only half of that
    rename**. The other half was renamed by hand.
- **Entity blanking deletes any letter run between an `&` and a `;`, anywhere in
  a source file.** `XML_ENTITY_REF` blanks `&<alnum>;` spans before tokenizing,
  which is what stops entity NAMES (`amp`, `xxe`, `secret`) being reported as
  person names. Blanking to a space can only split a token apart and never join
  two, but **splitting is not the failure here, deletion is**: measured,
  `<family value="Doe&Roe;Synthfamily"/>` reads `Doe` and `Synthfamily` and loses
  `Roe`, where the same value spelled with spaces reads all three. The
  residual is that run, not merely "a name spelled entirely as character
  references".
- **Two source shapes the recogniser reads nothing in**, both measured at exit 0
  and neither with a live site: a NESTED-BRACE template substitution
  (`` `${ ({a:1}).a }` ``), which `\$\{[^{}]*\}` does not blank, and a COMPUTED
  KEY (`{ ["family"]: "…" }`), which the key regex does not match.
- **The value reader's 200k character budget fails TOWARD reporting**, which is
  the inverse of the fixed 4 KB window it replaced. Measured on a 390 KB file
  with a 30,000-member array: 15,385 values returned including the planted name,
  where the window returned none. The largest scanned source file here is 75 KB.
- **The `FhirWarningCode@FHIRPath` false positive is handled by a DECLARED DOMAIN, not
  by a shape rule, and the shape rule that was tried is why.** This package's
  diagnostics are an issue code joined to a FHIRPath expression by `@`, and the
  email recogniser cannot tell `FHIR_UNKNOWN_PROPERTY@Patient.name` from an address by
  shape: both are one `@` between two dotted tokens, and `.name` is a real
  top-level domain, so no TLD test separates them. A shape exclusion keyed on an
  all-caps local part plus a capitalised first domain label was written, measured
  and **reverted**: it silently covered every capitalised domain
  (an address shaped like `JANE_DOE@Example.org`) in every source target, and because the dispatch
  routes a fixture whose extension is not `.json` / `.xml` / `.ndjson` down the
  SAME branch as source, **it also lost a hit this scanner already had**
  (measured: exit 1 on base, exit 0 with the exclusion). A gate that detects less
  than the one it replaces is worse than the defect it was closing. One
  `EMAILDOMAIN` line has a blast radius of one domain. **The enumeration that
  used to be quoted here was scoped to a corpus that no longer is the corpus, so
  it is re-measured rather than softened:** with the sweep reading the bytes git
  carries repo-wide (less the markdown exemption), two further email-shaped
  domains became reachable:
  `cosyte.com`, this package's own contact address in `package.json`, now
  declared; and the capitalised hospital-shaped domain the paragraph above used to
  quote. It no longer appears in the scanner's source, and is not declared: an allow-list
  entry is global and route-blind, so an `EMAILDOMAIN` line for it would admit a plausible
  real hospital domain in a fixture. A future one reds loud.
- **Free-text PHI** in an opaque `Narrative.div` or an `Annotation.text` is
  covered only by the engine's dashed-SSN + email floor: a bare name in
  narrative prose is not caught structurally (the same limitation the HL7 scanner
  documents for `OBX-5` / `NTE` free text). Keep narrative synthetic.
- **MRN detection** is deliberately limited to the 9-digit (SSN-strength) shape;
  short (6- to 8-digit) synthetic MRNs are common and numeric-noisy in FHIR, so they
  are not gated. Declare a realistic MRN in the `ID` allow-list if a fixture
  needs one, or prefix it (`MRN-…`).
- The **XML** pass is regex-based over `<element value="…"/>` pairs (tolerant of
  the malformed fragment a leaked document arrives as); it does not build a DOM.

- **A value split by a JSON escape in free text, or by an XML character
  reference, is read by nothing.** The structured JSON scan reads a value after
  the parse decodes it, so `identifier.value` spelled `000\u002d...` is still an
  SSN shape there; but the floor reads the raw bytes of a `.json` or `.xml` file,
  so a dashed SSN or an email whose separator is spelled `\u002d`, `\u0040` or
  `&#45;` inside narrative text is not matched. The engine decodes escapes only
  for a JavaScript or TypeScript source.
- **An `_element` sibling and an extension's value are not read as PHI.** A name
  carried in `_family.extension[].valueString`, a date in
  `_birthDate.extension[].valueDateTime`, or a HumanName in
  `extension[].valueHumanName` is under no key the structured scan dispatches on.
  A string member of `given` beside a `null` placeholder (with its `_given`
  sibling) is read.

## Bypass entries

_No `--allow-fixture` bypass has ever been needed. Every fixture is covered by
token-level `scripts/phi-allow-list.txt` declarations._

**Declared sentinel files, which are a different mechanism and are recorded here
because they have the same effect.** Each exists to carry realistic-PHI-shaped
strings, so scanning it would flag the very sentinels that exist to be flagged.
They are named by exact path in the scanner's `SENTINEL_FILES`, which the engine
reads as `excludedPaths`, and subtracted from the **sweeping** routes only;
naming one on the command line still scans it. The engine does not print the
skip, so this log is where it is recorded.

### test/phi-leak.test.ts

The redaction-contract sentinel battery. Its whole subject is strings that must
never reach a diagnostic, so it spells them out.

### test/scripts/phi-scan.test.ts

This scanner's own test. It must spell out the values the scanner is meant to
catch, including a dashed SSN, a non-test email domain and a date of birth.

**Why this is not `--allow-fixture`.** That mechanism is a caller's per-run
bypass and needs a flag. CI runs the scan with no flags, so a bypass that existed
only on the command line would leave both files unscanned in exactly the route
that matters. **Adding to `SENTINEL_FILES` means adding a subsection here**, and
it is a whole-file exemption, so prefer a token-level allow-list declaration
every time one will do.
