# FHIRPath coverage against the shared R4 conformance suite

This package ships a **bounded** FHIRPath engine. An expression it cannot lex, parse or evaluate
raises `UnsupportedFhirPathError`, and the validator reports `FHIR_INVARIANT_UNCHECKED` rather than a
pass, so a constraint the engine cannot evaluate is surfaced and never silently satisfied.

What this file records is how big that bound actually is, measured against a suite neither side
wrote: HL7's own shared FHIRPath conformance corpus, the one the reference validator is graded on.
Before this measurement existed the size of the subset was asserted in prose and had never been
counted.

**Every number below is re-derived by `test/fhirpath-suite.test.ts` on each run, and a run that
disagrees with this file fails the build**, naming both the recorded and the measured value. This is
a checked record, not a snapshot someone has to remember to update.

> **Read the `wrong` count as "wrong outside a declared mode difference".** Two cases the corpus
> marks invalid are marked so _solely_ under a strictness **mode** this engine does not implement,
> and those two are counted in the invalid bucket rather than the wrong one. That is the only
> exception, it applies only to a case declared by name with its expression and this engine's answer,
> and both are named in full [below](#the-two-declared-mode-differences-the-wrong-count-excludes).
> **The reported wrongly answered count excludes exactly those two cases and nothing else.**

## The corpus

- **Repository**: `https://github.com/FHIR/fhir-test-cases`
- **Tag measured**: `1.7.67`
- **Licence**: Apache-2.0. The upstream licence text travels with the vendored bytes at
  `test/__fixtures__/fhirpath-suite/LICENSE.txt`. This package's own licence is MIT and is unchanged.
- **Vendored at**: `test/__fixtures__/fhirpath-suite/`

The suite file is `r4/fhirpath/tests-fhir-r4.xml`, which is a distribution copy of the corpus's R5
original; the R5 suite and the r4b corpus are out of scope here. `r5/fhirpath/testSchema.xsd` is
vendored beside it because it is the authority for the file format the harness reads: which
attributes a `<test>` carries, what an `<expression invalid="…">` value means, and that an `<output>`
with no `type` carries "the string representation of a literal".

### Vendored files and their sha256

Each digest is checked against the file on disk every run.

| upstream path                          | vendored as                         | bytes  | sha256                                                             |
| -------------------------------------- | ----------------------------------- | ------ | ------------------------------------------------------------------ |
| `LICENSE.txt`                          | `LICENSE.txt`                       | 11357  | `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4` |
| `r4/appointment-examplereq.json`       | `appointment-examplereq.json`       | 2222   | `0bc59eff908363c1183932e15738e288e1fb7dabb643dcdea6cf62e1d9478864` |
| `r4/codesystem-example.xml`            | `codesystem-example.xml`            | 2460   | `da56c88f1e329359b9e7eb376c84ddcd70abe97f0f932ee8a7b8b20cb55e8363` |
| `r4/explanationofbenefit-example.json` | `explanationofbenefit-example.json` | 785    | `fb6cdaca18a18e2c2b26e93cbe16709c0ff5ca9a15b7725531fa576d5034f899` |
| `r4/fhirpath/tests-fhir-r4.xml`        | `tests-fhir-r4.xml`                 | 163425 | `408c2dd0de2766534f38058da3490799f344d7b75335348b700ead696a9b1bfe` |
| `r4/observation-example.xml`           | `observation-example.xml`           | 3872   | `80a32392067c65612f0fbffcd94e3832d5f21c356cf1ff7a61ded1c8032ff360` |
| `r4/parameters-example-types.xml`      | `parameters-example-types.xml`      | 659    | `38dc7daa23a7bc6117b59008a47daa737a9e031ecdccf01d9190e5697d62baff` |
| `r4/patient-container-example.json`    | `patient-container-example.json`    | 276    | `cec75206b31d2090285908050ab8c8bd11237008bcc36d8a6e6326b9ced4b884` |
| `r4/patient-example-period.xml`        | `patient-example-period.xml`        | 3913   | `3d02211271484cf069fb4c2ca72ad27a9179b24e60d7b3d292825ff097bd27cd` |
| `r4/patient-example.xml`               | `patient-example.xml`               | 3874   | `606695d227a8669dc6ef2669957b1684990b2e127a82592008642c50359324fd` |
| `r4/patient-name-extensions.json`      | `patient-name-extensions.json`      | 458    | `25d3b1fa540fc4586bee49d5b56106a967d6339461a802fb5e0fa5bb8469b827` |
| `r4/questionnaire-example.xml`         | `questionnaire-example.xml`         | 4129   | `06e56aa1ab4c206fad6159f5fa8321b7d8a7666ce682ac5be128ff5ac6113048` |
| `r4/valueset-example-expansion.xml`    | `valueset-example-expansion.xml`    | 6873   | `2fd28a9377eedfe9c0ff17a5d1756c40bc88b393a889853b75b883283a75919d` |
| `r5/fhirpath/testSchema.xsd`           | `testSchema.xsd`                    | 13245  | `50408d5ca3d317f3001f8abfcfa65e7faaaf9b9af4c0f98875e0e9201ca52fa0` |

### How many cases the corpus carries

`grep -c '<test '` over the suite file counts **937** occurrences. Two of them sit inside XML
comments (a parked `testMatchesUnicodeCharacters` case, and an unnamed leftover in a commented-out
`testDollarResource` group), so no XML reader yields them and no engine is ever asked to answer them.
The corpus therefore carries **935** cases, and that is the number the buckets below sum to. The
suite asserts all three numbers, so neither the byte count nor the live count can drift unnoticed.

## The counts, measured at tag 1.7.67

| bucket                       | cases   | what it means                                                                                                           |
| ---------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------- |
| evaluated                    | 210     | the engine produced an answer and it matches the corpus                                                                 |
| unsupported                  | 690     | the engine itself raised `UnsupportedFhirPathError`                                                                     |
| wrongly answered             | 0       | the engine produced an answer that disagrees, or one the harness cannot compare, **outside a declared mode difference** |
| marked invalid by the corpus | 35      | the corpus expects a syntax / semantic / execution error, so the case gets no credit either way                         |
| **total**                    | **935** | every live `<test>` element, each in exactly one bucket                                                                 |

The corpus marks **35** cases invalid, and all 35 sit in the invalid bucket. Thirty-three of them the
engine declines or answers with nothing. The other **two** it answers, and they stay in that bucket
under the one declared exception this record spells out
[below](#the-two-declared-mode-differences-the-wrong-count-excludes): the corpus marks each of them
invalid _solely_ under a strictness mode this engine does not implement. **The reported wrongly
answered count excludes those two declared mode differences**, which is why the count is qualified
everywhere it appears rather than published bare.

**The engine answers 22.5% of the whole corpus** (210 of 935), or **23.3%** of the cases it is
expected to evaluate at all (210 of 900: the same numerator over a denominator with the 35 cases in
the invalid bucket removed). Both fractions are stated because they answer different questions, and
quoting one as the other is how a coverage number drifts.

One further count is re-derived here because the prose below turns on it.
`type_qualified_head_cases` is how many of the 935 are written **type-qualified**, the
`Patient.name.given` spelling in which the leading segment names the type the path is rooted in. The
predicate is exact and stated so it can be checked: the expression, trimmed, begins with an
identifier whose first character is upper case, followed by a `.`. FHIR's naming rules make that
spelling disjoint from an element name (elements are lowerCamelCase, types UpperCamelCase), and
`type_qualified_head_names` lists every head the corpus actually uses, re-derived beside the count,
so "the leading segment names a type" is checked rather than asserted.

```counts
corpus_repository: https://github.com/FHIR/fhir-test-cases
corpus_tag: 1.7.67
raw_test_tag_occurrences: 937
commented_out_cases: 2
total_cases: 935
evaluated: 210
unsupported: 690
wrong: 0
invalid: 35
answered_fraction: 22.5%
answered_fraction_of_valid: 23.3%
type_qualified_head_cases: 154
type_qualified_head_names: Appointment, Encounter, Observation, Parameters, Patient, Questionnaire, ValueSet
```

## How to read the number

**A large unsupported bucket is the measurement, not a defect.** The engine's declared scope is
navigation and choice access, `$this`, `%resource` / `%context`, existence and filtering, three
valued logic, comparison, membership, union, type tests on the System primitives, FHIR-type tests
where the instance itself establishes the item's type, and `matches()` over a portable pattern
subset ([below](#fhir-type-tests-and-matches-what-the-subset-grew-by-and-what-it-moves)). The
shared corpus is a conformance suite for the whole language, so it spends most of its cases on
arithmetic, other string functions, date and time arithmetic, `descendants()`, `resolve()`,
aggregates, and FHIR type reflection the instance does not establish, all of which are outside the
bound on purpose. A refusal there is the engine behaving as designed.

**A wrongly answered case is a defect, and the suite fails on one.** The bar this file holds is that
the engine never answers a shared case wrongly rather than refusing it. `wrong` is **0**, and it
carries one qualification, stated rather than hidden: two cases the corpus marks invalid under a
mode this engine cannot select are counted in the invalid bucket instead. They are named below with
their expressions and this engine's answers, and the exception is checked against the corpus bytes
and against the engine on every run, so it cannot quietly widen or outlive its reason.

**Growing the evaluated count is not the goal of this file.** Widening the subset is a separate
decision with its own trade-offs; this file only says where the boundary is today.

## One input document this package refuses

The corpus names eleven input documents. Ten load. The eleventh,
`r4/patient-name-extensions.json`, is refused by this package's JSON reader with
`FHIR_PRIMITIVE_EXTENSION_MISALIGNED`, and that refusal is correct: the published example writes

```json
"given": [null, "James"],
"_given": [{ "extension": [ … ] }]
```

a two-slot value array beside a one-slot `_`-sibling array. FHIR json.html §2.6.2.3 fills out **both**
arrays so that each `id` / `extension` lines up index by index with its value, so the alignment is
broken and cannot be recovered without re-indexing or dropping a position, which this reader refuses
to do by design.

One case names that document, `testPrimitiveExtensions`. It is **not skipped**: it is asked with no
document, and the engine refuses its expression at the head of the path (`type-qualified path head
'Patient'`, because an empty focus is nothing to check a type qualifier against), so it is counted
`unsupported` on an observed refusal like every other case in that bucket.

**That placement is conservative, and it is not a measurement of this case.** The refusal is _caused
by_ the absent document: handed the Patient the corpus meant, the engine would resolve the qualifier
and answer. So one case in 935 is counted declined while the engine's real coverage of it is
unknown, which can only make the evaluated count **smaller** than the engine deserves, never larger.
The alternatives are worse: crediting it as evaluated would claim an answer nobody has seen, and
counting it wrong would attribute a correct reader refusal to the evaluator and red the suite
permanently over this package behaving as designed. The declaration is checked in both directions:
an undeclared document that stops loading fails the suite naming itself, and this document becoming
readable also fails the suite, so the exception cannot outlive its reason.

## The two declared mode differences the wrong count excludes

**The reported wrongly answered count excludes these two cases, and no others.** Each is counted in
the invalid bucket instead, and each is declared by name, with its expression and with the answer
this engine gives it:

| case                | expression                           | the corpus           | this engine answers | why it is a mode difference                                                      |
| ------------------- | ------------------------------------ | -------------------- | ------------------- | -------------------------------------------------------------------------------- |
| `testPolymorphismB` | `Observation.valueQuantity.unit`     | `invalid="semantic"` | `lbs`               | the `<test>` element carries `mode="strict"`                                     |
| `testPolymorphicsB` | `Observation.valueQuantity.exists()` | `invalid="semantic"` | `true`              | it sits in the `polymorphics` group, whose comment documents the non-strict mode |

The corpus's vendored schema defines a `mode` attribute as whether a test is to be evaluated with
**strict** (`Patient.deceased`) as opposed to **lenient** (`Patient.deceasedBoolean`) semantics for
choice-valued elements. That is a property of the engine running the corpus, not of the expression.
The comment above the corpus's own `polymorphics` group says the direct spelling "is not technical
conformant. For this reason, some engines have a non-strict mode where this is allowed". This engine
is one of those, and it has no strict mode to select: it takes the element a document actually wrote
before it tries a `[x]` choice variant, so `Observation.valueQuantity` selects the Quantity and
`Observation.value` selects it too. Both cases above are marked invalid _solely_ on that ground,
which is why they are counted as a mode difference rather than as a wrong answer.

It cannot currently do otherwise: telling a choice element spelled with its type (`valueQuantity`)
from an ordinary element that is also lowerCamelCase with an internal capital (`birthDate`,
`managingOrganization`) needs the FHIR _definition_ of the resource. The deliberately generic model
carries none. Refusing every internally-capitalised member name instead would withdraw
`Patient.birthDate` and `Extension.valueString` from every caller-supplied invariant that uses them,
which is the direction the fail-safe contract forbids.

**Both engine remedies were built and measured, and each is worse than declaring the difference.**

- **Refusing the spelling.** `src/validate/schema.ts` does model `Observation.value[x]` as an
  eleven-way choice, so the engine can ask `resolveElement` whether a member name is a choice variant
  and refuse where it is, with no name-shape guessing. Built, it makes both cases refuse and the
  corpus reads `190 / 710 / 0 / 35` with nothing moving out of `evaluated`. It also **withdraws a
  finding a shipped layer emits today**: on
  `{"resourceType":"Observation","valueQuantity":{"value":9,"unit":"mg"}}`, a caller-supplied
  invariant `valueQuantity.value < 2` goes from `FHIR_INVARIANT_VIOLATED` at **error** with
  `validateResource(...).valid === false` to `FHIR_INVARIANT_UNCHECKED` at **information** with
  `valid === true`. Two tests that predate this measurement red on it
  (`test/fhirpath.test.ts`, "compares a decimal element to a numeric literal precisely" and
  "!= operator, decimal comparison, and Decimal type of a decimal element"), which is the existing
  suite doing its job: it is the tripwire for exactly this movement, and it fired.
- **Correcting the answer**, i.e. selecting nothing for the non-conformant spelling, matches both
  corpus expectations, and is worse still: it turns `Observation.valueQuantity.empty()` and
  `...exists().not()` into a **silent pass** for a caller who wrote the spelling FHIR documents
  everywhere, which is the one outcome `UnsupportedFhirPathError` exists to prevent.

**The exception is narrow, and every clause of it is re-checked on every run.** It is not a property
of the name: `classifyCase` counts the case in the invalid bucket only while the corpus still carries
that case, still marks it invalid, still spells that exact expression, still grounds the mode claim
in its own bytes (the `mode="strict"` attribute, or that group comment, read out of the vendored
file), and the engine still gives the exact answer pinned above. Any one of those drifting takes the
exception away, so the case is counted `wrong` again **and** `declaredLenientPolymorphicProblems`
names it: two independent failures, in the direction that asks for the line to be re-made
deliberately. An engine that starts refusing these constructs is what closing the gap looks like, and
it reds the suite when it happens rather than passing unnoticed.

**What this costs, stated rather than hidden.** The headline `wrong` count means "wrong outside a
declared mode difference". That is the whole reason this section exists and why the count above
carries the qualification everywhere it is published.

## Four engine corrections this measurement forced

Running the corpus surfaced wrongly answered cases in four constructs. Each was fixed at the engine
by the narrower of the two options available, refusing the construct or correcting an answer the
subset already claims to give. The two cases in the section above are the ones neither option
reaches, which is why they are declared as a mode difference rather than fixed.

1. **A type-qualified path head now resolves against the resource it names.** FHIRPath lets a path
   be written `Patient.name.given`, where the leading segment names the type the path is rooted in
   (`type_qualified_head_cases` in the counts block above: **154** of the 935, re-derived every run,
   and so is most published FHIR constraint text). The
   engine was navigating that head as an ordinary member, and since no resource has a property
   called `Patient`, `Patient.name.exists()` evaluated to `false` on a Patient that has a name: a
   wrong answer with no diagnostic. It now resolves where the model can check it, at a **resource
   root whose `resourceType` the qualifier names**, and refuses everywhere else, which is any focus
   the generic model carries no type for. Refusing it _unconditionally_ was tried and withdrawn: on
   a Patient with no name, a caller-supplied `Patient.name.exists()` invariant went from
   `FHIR_INVARIANT_VIOLATED` at error to `FHIR_INVARIANT_UNCHECKED` at information and `validateResource`
   returned `valid: true` for a document it rejects today. The narrow refusal that shipped is
   narrower and still withdraws a finding where the qualifier does not match the focus: the shapes
   are enumerated in full [below](#what-these-four-move-and-what-they-do-not), which is where this
   remedy's cost is stated rather than in a summary that rounds it to nothing.
   `test/profile-invariant-type-qualified.test.ts` pins the matching qualifier in both directions,
   and the non-matching one, at the layer that decides an issue code, a severity and `valid`.

2. **`is` / `as` sat one precedence level too loose.** The published FHIRPath precedence table binds
   `is` / `as` tighter than `|` and looser than `+`; this parser had it between equality and
   inequality. That re-associated `1 | 1 is Integer` into `(1 | 1) is Integer`, a different
   collection, and `1 > 2 is Boolean` into `(1 > 2) is Boolean`, which answers `true` where the
   language says the expression compares an Integer with a Boolean and errors. Both are wrong
   booleans out of a well-formed parse, which is also why this remedy moves findings: an expression
   that parsed before and parses now, re-associated, answers differently on each tree. Rows 6 to 10
   [below](#what-these-four-move-and-what-they-do-not) are those movements, and an earlier revision
   of this record asserted there were none.

3. **A type test outside the System primitives is now refused, and an empty operand yields empty.**
   `Observation.issued is instant` and `Patient.gender.ofType(code)` were answered `false` and `{}`,
   which look like determinations and are not: the model carries no FHIR datatype name, so `code`
   and `instant` are questions this engine cannot answer at all. It now refuses any type name
   outside `Boolean` / `String` / `Integer` / `Decimal`, and it no longer strips a leading `FHIR.`
   before deciding, so `FHIR.Boolean` and `FHIR.String` are refused too rather than answered off the
   System type of the value (rows 13 and 14 below); a `System.` prefix is still stripped, since
   `System.Boolean` names a type this engine does carry. Separately, `{} is T` is the empty
   collection rather than `false`, which is what FHIRPath says and what the corpus reads
   (`testPolymorphismIsA3` is wrongly answered without it, measured by removing the rule and
   re-running). What that second half moves is set out below: `{}` and `false` coerce alike taken
   alone, and they do not compose alike. **A later widening answers part of what this remedy
   refused**, where the instance itself establishes the type: `gender is Quantity` is `false` again,
   decided from the node's kind this time.
   `Observation.issued is instant` and `Patient.gender.ofType(code)` are still refused. See
   [FHIR-type tests and `matches()`](#fhir-type-tests-and-matches-what-the-subset-grew-by-and-what-it-moves).

4. **An ordering comparison no longer guesses a model value's type from its text.** The model is generic, so a
   string-valued primitive is the FHIR lexical form of an element whose type it does not carry: a
   `string`, a `code`, a `date`, or, read from XML, a `decimal`. Comparing lexically answered
   `Observation.value.value < 'test'` (a decimal against a word, which FHIRPath makes an execution
   error) with `true`, and answered `per-1`'s `start <= end` over a day-precision date and a
   second-precision dateTime with `true` where FHIRPath says the comparison is undetermined and the
   value is `{}`. Where either side is a model value, the pair is ordered when both read as temporal
   values of the same family: each is read as the **interval of instants** its written precision
   denotes and compared at its own timezone offset. Two values order when their intervals are
   disjoint, are equal when the intervals coincide, and are undetermined (`{}`) when they overlap
   without coinciding, which is FHIRPath's precision rule and its offset rule stated once. A value
   written with no designator is read at the evaluation context's offset, which FHIRPath leaves to
   the engine and which this engine declares to be UTC: the frame the previous lexical comparison
   used implicitly on every value. Every other pair is **undetermined too, and yields `{}`** rather
   than raising `UnsupportedFhirPathError`, which is the whole of the difference between an ordering
   this engine cannot decide and an expression it cannot evaluate: `{}` coerces through
   `convertToBoolean` exactly as a lexical `false` did, so a constraint the lexical comparison
   answered `false` for stays reported at its own code, severity and location, while a refusal would
   downgrade it to `FHIR_INVARIANT_UNCHECKED` at information with `valid: true`. **That is a comparison
   with the refusal, not with the lexical comparison this remedy replaced**, and it says nothing
   about a pair the lexical comparison answered `true` for or ordered the other way round: those
   movements are rows 17 to 21 of the table below, measured on both trees. Two values the engine
   computed itself are System Strings by construction and still order as Strings, and a JSON-read
   decimal still orders as a number.

   An earlier revision of this remedy **refused** the non-temporal pair instead of answering `{}`,
   and that withdrew and re-severitied a correct finding in one step: `HumanName.family` is a FHIR
   `string`, String-against-String is a comparison FHIRPath defines, and a caller-supplied
   `name.all(family < 'A')` went from `FHIR_INVARIANT_VIOLATED` at error to `FHIR_INVARIANT_UNCHECKED` at
   information with `valid: true`. The corpus case that forced the remedy,
   `testLiteralDecimalLessThanInvalid`, is the only case in the 935 that reaches this branch, it is
   one the corpus marks `invalid="execution"`, and `{}` places it in the invalid bucket exactly as
   the refusal did: the bucket counts are identical either way, and only the shipped diagnostics
   differ.

   An earlier revision of this remedy **refused** any pair carrying different timezone designators
   rather than normalising them, which withdrew a true finding: `13:00:00+02:00` is `11:00:00Z`, so a
   period ending at `10:00:00Z` is genuinely inverted, and `per-1` over it went from
   `FHIR_INVARIANT_VIOLATED` at error to `FHIR_INVARIANT_UNCHECKED` at information with
   `validateResource(...).valid` flipping to `true`. Normalising is the correction that owed;
   refusing was not a safe default. **Normalising moves the report in both directions and this
   paragraph used to state only one of them**: the same arithmetic takes a report away where the
   lexical order was a false positive, and adds one where the lexical order was wrong the other way.
   Rows 17 to 19 below are the three, measured.

### What these four move, and what they do not

**Each of the four remedies both ADDS a finding somewhere and TAKES one away somewhere, and every
movement measured is tabled below.** Three earlier revisions of this section closed on an absolute -
"nothing moves", then "nothing is removed, re-severitied or relocated", then "remedies 2 and 4
withdraw nothing" - and each of the three was false when it was written. **There is no absolute here
now, and nothing below should be read as one.** What follows is one measured row per movement class,
where the classes are read off the diff itself (the precedence chain in `src/fhirpath/parser.ts`, and
`resolveTypeQualifier`, `itemIsType` and `compare` in `src/fhirpath/evaluate.ts`) rather than off a
summary of it. Another spelling of a class listed here moves the same way; a class nobody has thought
of is not ruled out by anything here.

**How both columns were measured.** Every row was run twice, once against the shipped package
(`git checkout --detach origin/main`) and once against this change, at `collectInvariantIssues` /
`validateResource` over a caller-supplied Patient profile carrying a single root constraint at
`error`, and the two outputs diffed. Neither column is inferred from the other or from a green suite.
In the tables, `VIOLATED` abbreviates `FHIR_INVARIANT_VIOLATED` at **error** with
`validateResource(...).valid === false`, `UNCHECKED` abbreviates `FHIR_INVARIANT_UNCHECKED` at
**information** with `valid === true`, and `(none)` is no issue at all with `valid === true`. Every
"this change" cell is pinned by `test/profile-invariant-withdrawn-findings.test.ts`, so the table is
a checked statement rather than a remembered one, in both directions: change the engine back and
those tests red, change it further and they red too.

#### Remedy 1, the type-qualified path head

| #   | constraint expression                | over                              | shipped    | this change |
| --- | ------------------------------------ | --------------------------------- | ---------- | ----------- |
| 1   | `Encounter.name.exists()`            | a Patient with no `name`          | `VIOLATED` | `UNCHECKED` |
| 2   | `name.all(HumanName.given.exists())` | a `HumanName` carrying no `given` | `VIOLATED` | `UNCHECKED` |
| 3   | `Encounter.name.empty()`             | a Patient with no `name`          | `(none)`   | `UNCHECKED` |
| 4   | `Encounter.exists().not()`           | a Patient with no `name`          | `(none)`   | `UNCHECKED` |
| 5   | `Patient.name.exists()`              | a Patient that HAS a `name`       | `VIOLATED` | `(none)`    |

Does not move, measured: `Patient.name.exists()` over a Patient with no `name` (`VIOLATED` on both),
which is the narrowing that makes rows 1 and 2 survivable - the spelling most published constraints
use is still evaluated.

**Rows 1 and 2 withdraw a CORRECT finding.** A qualifier that does not match its focus selects
nothing in FHIRPath, so `Encounter.name.exists()` over a Patient really is `false` and the
`HumanName` really carries no `given`. The previous engine reached those answers by accident rather
than by deciding them (it navigated `Encounter` as an ordinary member), and that is why the refusal
ships anyway: answering `false` where the generic model has not established the type is a
determination the model has not made, the wrong-answer-with-no-diagnostic shape
`UnsupportedFhirPathError` exists to prevent. `unchecked` is visible in the `OperationOutcome`; a
silent `false` is not. **Rows 3 and 4 are the same refusal's other face:** where the accidental
navigation happened to _satisfy_ a constraint the package reported nothing at all, and it now reports
an information-level notice, `valid` unchanged. **Row 5 removes a false positive**, which is the
permitted correction rather than a withdrawal: a conformant Patient was reported `FHIR_INVARIANT_VIOLATED`
because the head selected nothing.

#### Remedy 2, the `is` / `as` precedence level

The level moved from looser than both `|` and the inequality operators to tighter than both, so four
spellings are affected and they are not affected alike.

| #   | constraint expression                 | over                                          | shipped     | this change |
| --- | ------------------------------------- | --------------------------------------------- | ----------- | ----------- |
| 6   | `name.family \| gender is String`     | a Patient with a `name.family` and a `gender` | `VIOLATED`  | `(none)`    |
| 7   | `name.given \| name.family is String` | the same Patient                              | `VIOLATED`  | `(none)`    |
| 8   | `gender > 'test' is String`           | `gender: "male"`                              | `VIOLATED`  | `UNCHECKED` |
| 9   | `gender > 'test' is Boolean`          | `gender: "male"`                              | `(none)`    | `UNCHECKED` |
| 10  | `gender is String \| name.family`     | a Patient with a `name.family` and a `gender` | `UNCHECKED` | `(none)`    |

Does not move, measured: `(name.family | gender) is String` (`VIOLATED` on both), which is the
shipped tree's parse of row 6 written out; `name.family | (gender is String)` (`(none)` on both),
which is this change's parse of it; `name.given | name.family` (`(none)` on both), which is how a
two-item collection has always coerced at this layer; `gender > ('test' is String)` (`UNCHECKED` on
both), this change's parse of row 8; `(gender is String) | name.family` (`(none)` on both), the parse
row 10 newly gets; and `gender is String > 'test'` (`UNCHECKED` on both). `(gender > 'test') is
String`, the shipped parse of row 8, reads `VIOLATED` on both trees but by two different routes,
because remedy 4 changes the comparison inside it, so it is **not** offered as a control.

**"Remedy 2's re-associations were parse errors rather than answers" was true of half the spellings
and this record applied it to all of them.** With `is` to the LEFT of `|` or of an inequality (row 10,
and `gender is String > 'test'`) the shipped parser stopped at a trailing token and raised
`UnsupportedFhirPathError`, so there really was no answer to move: those two are the sentence's
grounds. With `is` to the RIGHT (rows 6 to 9) the expression parses on **both** trees and answers
differently on each. Those are answers, not parse errors, and rows 6 to 9 are what the sentence was
denying.

**Rows 6 and 7 remove a finding into silence**, with no diagnostic of any kind on the other side of
it, which is set out under "the cost" below rather than folded into a summary here. **Row 10 is a
removal too**, of an `FHIR_INVARIANT_UNCHECKED`: the shipped package refused the expression outright and
this one evaluates it, so what goes away there is a refusal, not a verdict.

#### Remedy 3, a type test outside the System primitives, and `{} is T`

| #   | constraint expression               | over                                           | shipped    | this change |
| --- | ----------------------------------- | ---------------------------------------------- | ---------- | ----------- |
| 11  | `gender is Quantity`                | `gender: "male"`                               | `VIOLATED` | `UNCHECKED` |
| 12  | `gender.ofType(Quantity).exists()`  | `gender: "male"`                               | `VIOLATED` | `UNCHECKED` |
| 13  | `gender is FHIR.Boolean`            | `gender: "male"`                               | `VIOLATED` | `UNCHECKED` |
| 14  | `gender is FHIR.String`             | `gender: "male"`                               | `(none)`   | `UNCHECKED` |
| 15  | `(gender is String).not()`          | a Patient with no `gender`                     | `(none)`   | `VIOLATED`  |
| 16  | `(gender is String) implies active` | a Patient with `active: false` and no `gender` | `(none)`   | `VIOLATED`  |

Does not move, measured: `gender is System.Boolean` (`VIOLATED` on both) and `gender is System.String`
(`(none)` on both), which are exactly the comparisons the shipped engine ran for rows 13 and 14 once
it had stripped the prefix; `gender is String` and `gender.ofType(String).exists()` (`(none)` on
both); and `gender.ofType(FHIR.String).exists()` and `gender.ofType(System.String).exists()`
(`UNCHECKED` on both), a qualified type name inside `ofType` having been refused by the parser
already.

**Rows 11 and 12 withdraw a correct finding**, for the same reason rows 1 and 2 do: a FHIR `code`
really is not a `Quantity`, but the shipped engine reached that by comparing `systemTypeOf(item)` of
`"String"` against `"Quantity"`, which is not the question `is Quantity` asks. **Both are `VIOLATED`
again today**, decided rather than reached by accident: a model primitive is never a complex FHIR
type (rows T1 and T2 of the
[FHIR-type test table](#fhir-type-tests-and-matches-what-the-subset-grew-by-and-what-it-moves),
where `test/profile-invariant-withdrawn-findings.test.ts` asserts the `today` column).

**Rows 13 and 14 are the `FHIR.` prefix, and they are tabled deliberately rather than left to the
generalisation.** `itemIsType` no longer strips a leading `FHIR.`, so a name in FHIR's own type
namespace now falls outside `SYSTEM_TYPE_NAMES` and is refused. That is the same mechanism as rows 11
and 12 and the same judgement - `FHIR.Boolean` names FHIR's `boolean` datatype, which this generic
model carries no type information for, exactly as `Quantity` is - so it is an instance of the tabled
generalisation and not a fifth remedy. It is tabled anyway on two grounds: "outside the System
primitives" does not read as covering a name whose last segment IS a System primitive, and row 14
moves in the ADD direction, which no row from 11 to 13 would have let a reader predict.

**Rows 15 and 16 are the `{} is T` half, which adds.** `{}` and `false` coerce alike through
`convertToBoolean` **taken alone**, so a constraint that _is_ an empty type test keeps its verdict;
they do not COMPOSE alike. `not()` over an empty input is `[]` rather than `true` and `{} implies
false` is `{}` rather than `true`. The new behaviour is what FHIRPath specifies and what the corpus
reads; what was wrong was an earlier revision of this record's statement of its blast radius.

#### Remedy 4, the ordering comparison

| #   | constraint                     | over                                                           | shipped    | this change |
| --- | ------------------------------ | -------------------------------------------------------------- | ---------- | ----------- |
| 17  | `per-1`                        | a Period `2001-05-06T13:00:00+02:00` .. `2001-05-06T12:00:00Z` | `VIOLATED` | `(none)`    |
| 18  | `per-1`                        | a Period `2001-05-06T13:00:00+02:00` .. `2001-05-06T11:00:00Z` | `VIOLATED` | `(none)`    |
| 19  | `per-1`                        | a Period `2001-05-06T10:00:00Z` .. `2001-05-06T11:00:00+02:00` | `(none)`   | `VIOLATED`  |
| 20  | `per-1`                        | a Period `2001-05-06` .. `2001-05-06T10:10:10Z`                | `(none)`   | `VIOLATED`  |
| 21  | `(gender > 'test') is Boolean` | `gender: "male"`                                               | `(none)`   | `VIOLATED`  |

`per-1` is R4's own Period constraint, spelled verbatim:
`identifier.period.all(start.hasValue().not() or end.hasValue().not() or (start <= end))`.

Does not move, measured: `per-1` over `2001-05-06T13:00:00+02:00` .. `2001-05-06T10:00:00Z`
(`VIOLATED` on both), over `2001-05-08` .. `2001-05-06` (`VIOLATED` on both) and over
`2001-05-06T10:00:00Z` .. `2001-05-06T13:00:00+02:00` (`(none)` on both); and an ordering over a
non-temporal model value, `gender > 'test'` and `name.all(family < 'A')` (`VIOLATED` on both, by two
different routes - a lexical `false` on the shipped tree, `{}` here - which is what "`{}` coerces
exactly as the lexical `false` did" means and all it means). The **lexical** comparison this remedy
replaced is still reachable at this commit between two String _literals_, so rows 17, 19 and 20 have
a live control that reproduces the shipped answer rather than recalling it:
`'2001-05-06T13:00:00+02:00' <= '2001-05-06T12:00:00Z'` is `VIOLATED`,
`'2001-05-06T10:00:00Z' <= '2001-05-06T11:00:00+02:00'` is `(none)` and
`'2001-05-06' <= '2001-05-06T10:10:10Z'` is `(none)`, on both trees.

**Rows 17 and 18 remove a FALSE POSITIVE, and it is still a removal from remedy 4.**
`2001-05-06T13:00:00+02:00` _is_ `2001-05-06T11:00:00Z`, so a period ending at `12:00:00Z` is not
inverted and a period ending at `11:00:00Z` is exactly zero-length: the finding that goes away was
wrong, and this is the permitted correction, the same kind as row 5. Two earlier revisions of this
record nevertheless said remedy 4 withdrew nothing, and it withdraws these. **Row 19 is their
mirror**, and the reason normalising is not optional: where the lexical order was wrong the other
way, the same normalisation ADDS a true finding to a document the shipped package passed. **Rows 20
and 21 are the two shapes this record already stated:** two period ends written at different
precisions do not order, and a model value that is not temporal does not order against anything, so
both are undetermined and `evaluateInvariant` coerces empty to "not satisfied" (its documented,
shipped behaviour, matching the reference validator). The corpus is what forces row 20:
`testPeriodInvariantOld` grades `per-1` over exactly that document and expects `false`.

#### What the movements cost, in the direction each one runs

**Nothing here is pinned by the existing suite**, which is the ground on which all twenty-one ship:
`git diff --numstat origin/main...HEAD -- test/` shows **zero deletions in every file it lists**, and
the one pre-existing file the change modifies, `test/fhirpath.test.ts`, gains tests and loses none,
so every test that predates this measurement passes unchanged over all of them. They are pinned
deliberately on this branch, by `test/profile-invariant-withdrawn-findings.test.ts` and by
`test/profile-invariant-type-qualified.test.ts` and `test/profile-invariant-ordering.test.ts`: those
files pin the **cost**, and are cited here for that and never as evidence that nothing moved. What a
**suite-pinned** withdrawal looks like is recorded above, under the choice-spelling remedy this
record measured and refused: two tests that predate this measurement red on it, and that is why it is
not shipped.

**The added findings (rows 3, 4, 9, 14, 15, 16, 19, 20, 21) are the safe direction.** A caller who
ordered a `string`-valued element against a literal and got a satisfied constraint out of a lexical
guess now gets that constraint reported instead; a caller whose constraint was satisfied by an
accidental navigation now learns it was never evaluated. The guess was unsound for anything numeric,
which is what the corpus caught.

**The withdrawals that land on `UNCHECKED` (rows 1, 2, 8, 11, 12, 13) are a real loss of a
diagnostic**, and it is not softened here: `validateResource` hands back `valid: true` for a document
this package used to reject. What replaces the error is an `FHIR_INVARIANT_UNCHECKED` at information
naming the constraint, so the caller is told the constraint was not evaluated rather than told it
passed: the whole of the difference between a refusal and a wrong answer, and the reason ADR 0002
makes refusal this engine's declared fallback. A reader who needs those constraints decided needs an
engine that carries FHIR type information, which is a wider subset than this package has chosen to
ship. (Rows 11 and 12 are the exception since the FHIR-type test widening, which decides them from
the node's kind; the other four still land on `UNCHECKED`.)

**Rows 6, 7, 17 and 18 remove a finding into SILENCE, and the sentence above is not available for
them.** There is no `FHIR_INVARIANT_UNCHECKED` on the other side of these four: the caller is told the
constraint PASSED, not that it was not evaluated. That sentence is the argument for everything else
on this branch and it is deliberately not stretched to cover these. They have two different accounts,
and only one of them is comfortable:

- **Rows 17 and 18 are correct**, as above: the withdrawn finding was a false positive, so silence is
  the right answer and the caller loses nothing they should have had.
- **Rows 6 and 7 are not, and this record has no diagnostic to offer for them.** Under the corrected
  precedence, `name.family | gender is String` is a union of a `family` and a Boolean: a two-item
  collection. FHIRPath makes a constraint that yields more than one item an error;
  `convertToBoolean` coerces any multi-item collection to `true` and has done so since long before
  this change (control: `name.given | name.family` is `(none)` on **both** trees). So the silence is
  a shipped coercion meeting a corrected parse rather than a new determination, and the error that
  went away was the mis-parse's rather than the coercion's - but the caller still gets `valid: true`
  and an empty `OperationOutcome` from a package that used to reject that document. Closing that gap
  is a change to how `evaluateInvariant` coerces a multi-item collection, not to the parser, and it
  is out of this change's scope and not made here.

No test that predates this measurement was deleted or edited to accommodate it, and the whole suite
is green. `git diff --numstat origin/main...HEAD -- test/` shows **zero deletions in every file it
lists**, and `--diff-filter=M` over the same range lists exactly one pre-existing file,
`test/fhirpath.test.ts`, which gains tests and loses none; everything else under `test/` is new here.
That is a necessary condition and, as the twenty-one movements above prove, nowhere near a sufficient
one: a green suite says only that nothing the suite pins moved, which is why each claim here names
the test that checks it at the layer that decides, and why what the suite does not pin is tabled
rather than left to be inferred from the green. **The table is also not a proof of its own
completeness**, and no revision of this section will carry one again: it is the movement classes read
off the diff, each measured on both trees. Anything a later reader measures that is not in it belongs
in it.

## A fifth correction, forced by `ele-1` rather than by the corpus: `children()` of a primitive

`children()` over a primitive returned its extensions and nothing else, while `id` navigation on the
same primitive returns its `id`. `ele-1` is `hasValue() or (children().count() > id.count())`, so it
counted a primitive's `id` on the right and not on the left, and reported a value-absent primitive
carrying an `id` and an extension (`"_given":[{"id":"a","extension":[...]}]`, which R4 allows) as
violating it. A primitive's children are now its `id` and then its extensions, the two `Element`
members the engine already navigates on it. This is a correction to an answer the subset already
claimed to give, not a widening: no construct moves in or out of the subset.

**What it moves.** The counts block was unchanged by it (`190 / 710 / 0 / 35` at the time), measured
with and without the correction: no case in the shared corpus changes its answer. Under `validateResource` with no
profile, the base-constraint layer evaluates `ele-1` on every primitive, so a value-absent primitive
carrying an `id` and an extension no longer draws an `ele-1` violation, and a primitive carrying only
an `id` still does. A supplied profile's own `ele-1` is evaluated only at complex occurrences, so it
never meets this case at its focus. Any other expression that calls `children()` over a primitive
carrying an `id` now counts one more child, which can move its answer in either direction; that is
stated here rather than measured, because nothing in the shared corpus reaches it.

## FHIR-type tests and `matches()`: what the subset grew by, and what it moves

This one is a **widening**, not a correction, and it was made for one caller: someone validating
against the regulated US Core profiles, whose own constraints (`us-core-3`, the UCUM rule, first
among them) this engine used to report `FHIR_INVARIANT_UNCHECKED`. Two constructs came in, and nothing
else.

**FHIR-type tests** (`is` / `as` / `ofType`, operator and function forms) are answered where the
instance itself establishes the item's type, by exactly three rules, and refused everywhere else:

- **R1, a choice variant.** The item is the value of a `<base><Suffix>` property of the resource the
  engine was handed, where this package's own element tables (`src/validate/schema.ts`) declare
  `<base>[x]` a choice on that resource type. Its type is the variant: `valueQuantity` on an
  Observation is a `Quantity`, `deceasedBoolean` on a Patient a `boolean`. This is decided by where
  the node sits in the resource, found by identity, so it holds alike for an item the engine
  navigated to and for the occurrence a profile constraint was anchored to.
- **R2, the resource root.** The item is the resource the engine was handed, and its `resourceType`
  names a resource type those tables describe.
- **R3, kind.** A model primitive is never a complex FHIR type or a resource, and a complex node is
  never a FHIR primitive or a System primitive type. That answers a non-match on its own.

An established type matches the tested type when they are the same, or when the established type is
one of R4's four specializations of `Quantity` (`Age`, `Count`, `Distance`, `Duration`) and the
tested type is `Quantity`. **Still refused**: an element not reached through a known choice element
and not the root (`Observation.issued is instant`, `Patient.gender.ofType(code)`,
`Patient.name.ofType(HumanName)`); a choice this package's tables do not model (`component.value`,
`Extension.value`); a list-wrapped choice value; a property whose type-name suffix contradicts the
node's own shape (a primitive under `valueQuantity`); a type name that resolves in neither the FHIR
nor the System model (`string1`, `SimpleQuantity`, which R4 says "is not a type"); two different
FHIR primitives (R4 specializes some, `code` from `string`, and the corpus answers such a pair
differently through `is` and through `ofType`); an abstract type (`Resource`); a FHIR type over a
value the engine computed; and a focus found nowhere in the resource. The System-primitive tests keep
exactly the answers they had over a primitive and a computed value, and their function forms
(`is()` / `as()`, refused outright before) stay refused there: the value-based reading the operator
keeps answers `1 is Decimal` with `true`, and the corpus grades `1.is(Decimal)` `false`.
A type name may be written qualified in every form (`ofType(FHIR.Quantity)`, `is(FHIR.Patient)`,
`$this is FHIR.Quantity`), and is answered exactly as the unqualified name is, with one exception
kept for the same reason: `ofType(System.String)` over a primitive or a computed value, which
`ofType` refused before while it answered `ofType(String)` off the value, stays refused, because the
corpus reads a FHIR primitive as not being of a System type through the function forms
(`Patient.active.is(System.Boolean).not()` is `true` there). Qualified there means a chain of two
or more names; a delimited identifier is one name whatever its text holds, so
``ofType(`System.Boolean`)`` over a primitive is still read off the value, as it always was.

**`matches(regex)`** is answered over a single string input and a pattern in a portable subset:
literal characters, `.`, `^` and `$` (the start and end of the input), a character class of literal
characters and ranges, a group, alternation, and greedy `*`, `+`, `?`, `{n}`, `{n,}` and `{n,m}` (at
most 1000), compiled case-sensitive, single line and Unicode, and not anchored. FHIRPath names no
dialect, so everything whose meaning depends on one is refused: `\d`, `\w`, `\s`, `\b`,
back-references, lookaround, named and non-capturing groups, inline flags, lazy and possessive
quantifiers, POSIX classes and class set operations. So is a quantified group containing a quantifier
or an alternation, which could backtrack exponentially. A pattern inside the subset can still
backtrack polynomially, a run of variable-length repetitions (`^a*a*a*a*b`) taking time that grows
with the value's length to a power rising with each one; fixed counts, as US Core's are, do not.
More than one input item, a non-string input
and a pattern argument that is not one string are refused too; an empty input or pattern is `{}`.
"Empty" is the empty collection: `''` is a String, so `matches('')` is a pattern that matches every
value, as it does in every dialect. The model carries no datatype name, so "a string" is any
string-valued primitive, the same reading the System test `is String` has always made: a `code`, a
`uri`, and a `date` or `instant` too, matched on its lexical form.
`$` is the end of the input, so `1234567893` followed by a line feed does not match
`^[0-9]{10}$`: the reading of every dialect that matches the whole input, and the one that reports
rather than passes such a value.

**What it decides for US Core.** `pnpm uscore:constraints` runs every constraint the US Core 6.1.0
and 9.0.0 resource profiles carry through the subset and prints each one evaluated or declined with
the construct that declined it: **24 of 29** (6.1.0) and **29 of 34** (9.0.0) are evaluated, where
the engine before this widening evaluated 16 and 19 of the same rows. Still declined: `us-core-1`
(`toString()`), `us-core-17` (`substring()`) and `provenance-1` (`resolve()`).
`test/uscore-constraints.test.ts` holds the committed classification and decides the UCUM rule
through `validateResource`. Two limits that sit in the profile layer and not here: a constraint on a
**slice** (`Organization.identifier:NPI`, which is where `us-core-16` to `us-core-19` and
`us-core-27` sit) is evaluated by the profile layer neither as a finding nor as unchecked, so those
patterns are decided only through `evaluateInvariant` today; and a constraint anchored on a
**primitive** occurrence (`us-core-1` on `effectiveDateTime`) is likewise not evaluated there. And
US Core 6.1.0's `us-core-3`, anchored on `Observation.value[x]`, **checks nothing about UCUM as
written**: from the anchored Quantity, `value` selects its decimal, which is never a Quantity, so
the constraint holds for every unit system. That is the published expression evaluated faithfully;
9.0.0's rewrite (`ofType(Quantity).system...`) is the one that checks the system. 6.1.0's
`us-core-4` on the same element is the same case: from the anchored CodeableConcept, `value`
selects nothing, so it holds for every coding system, where 9.0.0's rewrite checks for SNOMED CT.

### What moved in the shared corpus

Twenty cases moved from `unsupported` to `evaluated`, and none to `wrong`, so the counts block
above reads `210 / 690 / 0 / 35`, measured against the engine before the widening
(`190 / 710 / 0 / 35`) on the same vendored corpus:

- R1 over `observation-example.xml`'s `valueQuantity`: `testPolymorphismIsA1`
  (`Observation.value.is(Quantity)`), `testPolymorphismIsA2` (`Observation.value is Quantity`),
  `testPolymorphismIsB` (`Observation.value.is(Period).not()`), `testPolymorphismAsA`
  (`Observation.value.as(Quantity).unit`), `testPolymorphismAsAFunction`
  (`(Observation.value as Quantity).unit`) and `testPolymorphismAsBFunction`
  (`Observation.value.as(Period).start`);
- R2: `testType17` (`Patient.is(Patient)`), and the same test with the name written qualified,
  `testType18` (`Patient.is(FHIR.Patient)`) and `testType19` (``Patient.is(FHIR.`Patient`)``);
- `matches()`: the eleven cases of the `testMatches` group (`testMatchesCaseSensitive1` and `2`,
  `testMatchesEmpty`, `2` and `3`, `testMatchesSingleLineMode1`, and `testMatchesWithinUrl1`, `2`,
  `3`, `1a` and `4`). `matchesFull()` is not in the subset, so its five cases stay unsupported.

### The findings it moves

Measured the same way as every table above, at `collectInvariantIssues` / `validateResource` over a
caller-supplied profile carrying one root constraint at `error`, once against the engine before the
widening and once against this change, the two outputs diffed; `test/profile-invariant-withdrawn-findings.test.ts`
pins every "this change" cell (`TYPE_TEST_MOVEMENTS`). **Every row moves from `UNCHECKED` to a
determination, in both directions, and none moves the other way**: no `FHIR_INVARIANT_VIOLATED`, error or
warning the engine reported before is withdrawn, re-severitied or relocated, because every path this
widening answers is one that raised `UnsupportedFhirPathError` before it.

| #   | rule            | constraint expression                        | over                                  | before      | this change |
| --- | --------------- | -------------------------------------------- | ------------------------------------- | ----------- | ----------- |
| T1  | R3              | `gender is Quantity`                         | `gender: "male"`                      | `UNCHECKED` | `VIOLATED`  |
| T2  | R3              | `gender.ofType(Quantity).exists()`           | `gender: "male"`                      | `UNCHECKED` | `VIOLATED`  |
| T3  | R3              | `gender.ofType(Quantity).empty()`            | `gender: "male"`                      | `UNCHECKED` | `(none)`    |
| T4  | R3              | `name is String`                             | a Patient with one `name`             | `UNCHECKED` | `VIOLATED`  |
| T5  | R3              | `name.ofType(String).empty()`                | a Patient with one `name`             | `UNCHECKED` | `(none)`    |
| T6  | R2              | `$this is Patient`                           | a Patient                             | `UNCHECKED` | `(none)`    |
| T7  | R2              | `$this is Observation`                       | a Patient                             | `UNCHECKED` | `VIOLATED`  |
| T8  | R1              | `deceased is boolean`                        | `deceasedBoolean: false`              | `UNCHECKED` | `(none)`    |
| T9  | R1              | `value is Quantity`                          | an Observation with a `valueQuantity` | `UNCHECKED` | `(none)`    |
| T10 | R1              | `value is CodeableConcept`                   | the same Observation                  | `UNCHECKED` | `VIOLATED`  |
| T11 | `is()` / `as()` | `gender.is(Quantity)`                        | `gender: "male"`                      | `UNCHECKED` | `VIOLATED`  |
| T12 | `is()` / `as()` | `deceased.is(boolean)`                       | a Patient with no `deceased[x]`       | `UNCHECKED` | `VIOLATED`  |
| T13 | `is()` / `as()` | `value.as(Quantity).exists()`                | an Observation with a `valueQuantity` | `UNCHECKED` | `(none)`    |
| T14 | `matches()`     | `identifier.value.matches('^SYN-[0-9]{4}$')` | an identifier `SYN-0001`              | `UNCHECKED` | `(none)`    |
| T15 | `matches()`     | `identifier.value.matches('^SYN-[0-9]{4}$')` | an identifier `SYN-01`                | `UNCHECKED` | `VIOLATED`  |
| T16 | `matches()`     | `gender.matches('^male$')`                   | `gender: "male"`                      | `UNCHECKED` | `(none)`    |
| T17 | `matches()`     | `text.div.matches('.*').exists()`            | an Observation with no `text`         | `UNCHECKED` | `VIOLATED`  |
| T18 | R2              | `$this.is(FHIR.Patient)`                     | a Patient                             | `UNCHECKED` | `(none)`    |
| T19 | R1              | `value.ofType(FHIR.Quantity).exists()`       | an Observation with a `valueQuantity` | `UNCHECKED` | `(none)`    |
| T20 | R1              | `value.as(FHIR.CodeableConcept).exists()`    | the same Observation                  | `UNCHECKED` | `VIOLATED`  |
| T21 | R3              | `name.ofType(System.String).exists()`        | a Patient with one `name`             | `UNCHECKED` | `VIOLATED`  |
| T22 | R1              | ``value.ofType(`FHIR.Quantity`).exists()``   | an Observation with a `valueQuantity` | `UNCHECKED` | `(none)`    |
| T23 | R1              | `value is FHIR.Quantity`                     | the same Observation                  | `UNCHECKED` | `(none)`    |

Does not move, measured: `gender is code` and `name is HumanName` (`UNCHECKED` on both: not reached
through a choice element), `deceased is dateTime` over `deceasedBoolean` (`UNCHECKED` on both: two
different primitives), `$this is Resource` (`UNCHECKED` on both: abstract),
`gender.ofType(Quantity).exists()` over a Patient with no `gender` (`VIOLATED` on both: `ofType`
over an empty input was `{}` before and still is), `identifier.value.matches('\\d')` (`UNCHECKED`
on both: outside the portable subset), `text.div.toString().exists()` (`UNCHECKED` on both),
`gender.ofType(System.String).exists()` (`UNCHECKED` on both over `gender: "male"`, a qualified
System name over a primitive; `VIOLATED` on both over a Patient with no `gender`, `ofType` over an
empty input), ``gender.ofType(`System.Boolean`).exists()`` and
``gender.ofType(`System.String`).exists()`` over `gender: "male"` (`VIOLATED` on both and no
finding on both: a delimited identifier is one name, read off the value) and
`$this.is(System.Patient)` (`UNCHECKED` on both: the name resolves in neither model). Every
control the four remedies above table is unchanged too, `gender is FHIR.String` and
`gender.ofType(FHIR.String).exists()` among them.

**Rows T1, T2 and T11 restore a correct finding** that remedy 3 withdrew (rows 11 and 12 above),
decided now from the node's kind rather than reached by comparing a System type against a FHIR type
name. **T4, T7, T10, T15, T20 and T21 add a correct finding** where the engine used to say only that it had not
evaluated the constraint. **T12 and T17 add a finding over an ABSENT element**: `{}.is(T)` and
`{}.matches(...)` are `{}`, and a constraint whose result is empty is not satisfied, which is this
engine's documented coercion (the reference validator's) applied to a construct it now evaluates.
`test/invariants.test.ts` carried T17's constraint as its example of an unchecked invariant, and now
carries `text.div.toString().exists()`, which is still outside the subset. **T3, T5, T6, T8, T9,
T13, T14, T16, T18, T19, T22 and T23 remove an `FHIR_INVARIANT_UNCHECKED` into a satisfied constraint**: what goes away is a
notice that the constraint was not evaluated, replaced by an evaluation that holds, and `valid` does
not move (it was already `true`).

## What vendoring the corpus cost the PHI gate

Nothing here is deleted or bypassed and no file is subtracted from the scanner's sweep: the corpus
lands under `test/__fixtures__/fhirpath-suite/`, inside the walk roots, and every token the scanner
names is declared token-level in `scripts/phi-allow-list.txt`. `scripts/phi-scan.ts`,
`phi-scan-overrides.md`, the sentinel list and the walk roots are untouched, and `pnpm run phi-scan`
exits 0.

**One row-pair in that allow-list is a permanent widening and is recorded here rather than left in a
comment.** `patient-container-example.json`, one of the eleven input documents the corpus names,
writes `name.text` as the placeholder `some-name`. The name check tokenizes, so admitting that
placeholder means admitting the tokens `SOME` and `NAME`, two ordinary English words: a future
fixture carrying either as a real surname would clear the gate on those rows rather than on its own
merit. Both are load-bearing (misspell either and the scan reports the hit and exits 1), and the
narrower fix is an exact-phrase row for a `name.text` placeholder, the way `ADDR` already matches a
whole street line. That is a change to the scanner's recogniser, not to its allow-list, so it is
queued as its own change rather than folded into a corpus-vendoring one. Retire the placeholder from
the vendored bytes and both rows go with it.

## Re-running the measurement

```sh
pnpm run test          # the whole suite, this measurement included
pnpm vitest run test/fhirpath-suite.test.ts
```

The counts are printed on every run.
