/**
 * The documentation-set gate, wired into `pnpm test`.
 *
 * Two halves, and the second is the load-bearing one:
 *
 *   1. THE REAL SET PASSES. `docs-content/` is graded by every arm, and a finding fails this file.
 *   2. EVERY ARM CAN GO RED. Each arm is run against a control directory seeded with exactly the
 *      fault it exists to catch. A gate whose red path is never exercised has not been shown to
 *      work: it can be broken by a refactor, an over-narrow regex or a swallowed error, and the
 *      first evidence would be a public page carrying the thing the gate was written to stop.
 *
 * Controls are seeded into throwaway directories, so nothing here can touch the committed content.
 *
 * SECURITY: the one subprocess call below uses `spawnSync` with array args. No `exec`, no shell-form.
 */

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { describe, expect, it } from "vitest";

import { ARMS, checkDocsSet, formatFinding } from "../scripts/docs-set-check.js";
import type { ArmName, Finding } from "../scripts/docs-set-check.js";

import { IS_DENO, tsx } from "./_runtime.js";

const REPO_ROOT = process.cwd();
const DOCS_DIR = join(REPO_ROOT, "docs-content");
const CHECKER = join(REPO_ROOT, "scripts", "docs-set-check.ts");

/** Compiling and running every sample dominates the runtime of a full grading pass. */
const SAMPLE_TIMEOUT = 180_000;

/**
 * Write one seeded file, making the directories its name asks for.
 *
 * A key carrying a `/` seeds a page in a SUBDIRECTORY, which is a control in its own right: the
 * bundle is packed recursively, so a page at any depth is published and has to be graded.
 */
function seed(dir: string, name: string, body: string): void {
  const path = join(dir, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
}

/** Seed a control directory, grade it with one arm, and clean up whatever the grading wrote. */
function graded(files: Record<string, string>, arms: readonly ArmName[]): Finding[] {
  const dir = mkdtempSync(join(tmpdir(), "fhir-docs-control-"));
  try {
    for (const [name, body] of Object.entries(files)) seed(dir, name, body);
    return checkDocsSet(dir, { arms });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * Grade a control against a `package.json` that is this repository's own with only its `version`
 * replaced, so the package-agreement controls say the same thing whatever version the tree is at.
 * The gate reads a `0.0.x` version as not yet on the public registry and anything later as on it,
 * so each control is graded on both sides of that line rather than on whichever side the tree
 * happens to sit.
 */
function gradedAtVersion(
  files: Record<string, string>,
  arms: readonly ArmName[],
  version: string,
): Finding[] {
  const dir = mkdtempSync(join(tmpdir(), "fhir-docs-control-"));
  const manifestDir = mkdtempSync(join(tmpdir(), "fhir-docs-manifest-"));
  try {
    for (const [name, body] of Object.entries(files)) seed(dir, name, body);
    const manifest = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as object;
    const packageJsonPath = join(manifestDir, "package.json");
    writeFileSync(packageJsonPath, JSON.stringify({ ...manifest, version }));
    return checkDocsSet(dir, { arms, packageJsonPath });
  } finally {
    rmSync(dir, { recursive: true, force: true });
    rmSync(manifestDir, { recursive: true, force: true });
  }
}

/** A `0.0.x` version, which the gate reads as not on the public registry. */
const UNPUBLISHED_LINE = "0.0.11";
/** A version past `0.0.x`, which the gate reads as on the public registry. */
const PUBLISHED_LINE = "0.1.0";

/**
 * Grade a control against an allow-list that declares nothing.
 *
 * WHY THE ALLOW-LIST MOVES INSTEAD OF THE VALUES. A control for the synthetic-identifier arm needs
 * a value the allow-list does not cover, and writing an undeclared person name or birth date into
 * this file to get one would put realistic-PHI-shaped bytes into the repository, which is the exact
 * thing `scripts/phi-scan.ts` exists to refuse. So the fixtures below use the tokens this
 * repository has already declared synthetic, and the DECLARATION is what is emptied. Set membership
 * is set membership: an empty list makes a declared token undeclared, and the companion case that
 * runs the same fixture against the real list shows the declaration is what silences the arm.
 */
function gradedWithoutDeclarations(
  files: Record<string, string>,
  arms: readonly ArmName[],
): Finding[] {
  const dir = mkdtempSync(join(tmpdir(), "fhir-docs-control-"));
  try {
    for (const [name, body] of Object.entries(files)) seed(dir, name, body);
    const allowListPath = join(dir, "empty-allow-list.txt");
    writeFileSync(allowListPath, "# declares nothing\n");
    return checkDocsSet(dir, { arms, allowListPath });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Every message a grading pass produced, joined, for a readable assertion failure. */
function messages(findings: readonly Finding[]): string {
  return findings.map(formatFinding).join("\n");
}

/** A page with frontmatter, the shape every page in the set has. */
function page(id: string, title: string, body: string): string {
  return `---\nid: ${id}\ntitle: ${title}\n---\n\n${body}\n`;
}

/**
 * Skipped under Deno: the samples arm runs every sample in a child process under tsx, a Node
 * command line, and the `deno` job takes Node off PATH. Run there, Deno strips no types from a
 * file under `node_modules/`, where the samples are written. The Node jobs run these on every system.
 */
const SAMPLES_RUN_HERE = !IS_DENO;

describe("the published documentation set", () => {
  it.runIf(SAMPLES_RUN_HERE)(
    "passes every arm of its own gate",
    () => {
      const findings = checkDocsSet(DOCS_DIR);
      expect(messages(findings)).toBe("");
    },
    SAMPLE_TIMEOUT,
  );

  it("declares an arm for every graded property", () => {
    expect([...ARMS]).toEqual([
      "mdx-braces",
      "links",
      "package-agreement",
      "synthetic-identifiers",
      "stale-assertions",
      "coverage",
      "code-tokens",
      "samples",
    ]);
  });
});

describe("every arm goes red on a seeded control", () => {
  it("mdx-braces: a brace in prose, where MDX reads it as an expression", () => {
    const findings = graded(
      { "intro.md": page("intro", "Getting started", "A resource is written as { ... } in JSON.") },
      ["mdx-braces"],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.file).toBe("intro.md");
    expect(findings[0]?.line).toBe(6);
    expect(findings[0]?.message).toContain("unescaped brace outside a fenced code block");
  });

  it("mdx-braces: the same brace inside a fence is not a finding", () => {
    const findings = graded(
      {
        "intro.md": page(
          "intro",
          "Getting started",
          '```json\n{ "resourceType": "Patient" }\n```\n',
        ),
      },
      ["mdx-braces"],
    );
    expect(messages(findings)).toBe("");
  });

  it("AC-FH2: a fence whose info string carries a tag (ts runnable) is still a fence", () => {
    const findings = graded(
      {
        "intro.md": page(
          "intro",
          "Getting started",
          "```ts runnable\nconst { a } = { a: 1 };\n```\n\nA resource is written as { ... } in JSON.",
        ),
      },
      ["mdx-braces"],
    );
    expect(findings).toHaveLength(1);
    expect(findings[0]?.line).toBe(10);
  });

  it("links: a sidebar entry and a relative link that land on nothing", () => {
    const findings = graded(
      {
        "sidebars.json": '{ "docs": ["intro", "quickstart"] }\n',
        "intro.md": page("intro", "Getting started", "Read the [quickstart](./quickstart.md)."),
      },
      ["links"],
    );
    expect(messages(findings)).toContain('sidebar entry "quickstart" resolves to no page');
    expect(messages(findings)).toContain('relative link target "./quickstart.md" is not a page');
  });

  it("links: a page the sidebar does not enumerate is unreachable", () => {
    const findings = graded(
      {
        "sidebars.json": '{ "docs": ["intro"] }\n',
        "intro.md": page("intro", "Getting started", "Hello."),
        "orphan.md": page("orphan", "Orphan", "Nothing points here."),
      },
      ["links"],
    );
    expect(messages(findings)).toContain('page "orphan" is not enumerated by sidebars.json');
  });

  it("links: a category enumerates every page it reaches, at any depth", () => {
    // The docs site counts Installation and Quickstart only as top-level categories, so the
    // category form is the shape the shipped sidebar has to take. Reading it must not orphan a page.
    const sidebar = {
      docs: [
        "intro",
        { type: "category", label: "Quickstart", items: ["quickstart"] },
        {
          type: "category",
          label: "Guides",
          items: [{ type: "category", label: "Formats", items: [{ type: "doc", id: "formats" }] }],
        },
      ],
    };
    const findings = graded(
      {
        "sidebars.json": `${JSON.stringify(sidebar)}\n`,
        "intro.md": page("intro", "Getting started", "Hello."),
        "quickstart.md": page("quickstart", "Quickstart", "Hello."),
        "formats.md": page("formats", "Formats", "Hello."),
      },
      ["links"],
    );
    expect(messages(findings)).toBe("");
  });

  it("links: a page id inside a category that lands on nothing is still a finding", () => {
    const sidebar = {
      docs: ["intro", { type: "category", label: "Quickstart", items: ["quickstart"] }],
    };
    const findings = graded(
      {
        "sidebars.json": `${JSON.stringify(sidebar)}\n`,
        "intro.md": page("intro", "Getting started", "Hello."),
      },
      ["links"],
    );
    expect(messages(findings)).toContain('sidebar entry "quickstart" resolves to no page');
  });

  it("links: a sidebar item this check cannot read is refused, not skipped", () => {
    const sidebar = {
      docs: ["intro", { type: "link", label: "Elsewhere", href: "https://example.com" }],
    };
    const findings = graded(
      {
        "sidebars.json": `${JSON.stringify(sidebar)}\n`,
        "intro.md": page("intro", "Getting started", "Hello."),
      },
      ["links"],
    );
    expect(messages(findings)).toContain("every sidebar item must be a page id string");
  });

  /** An installation page stating a Node range and exactly one registry claim. */
  const installationPage = (nodeRange: string, claim: string): Record<string, string> => ({
    "installation.md": page(
      "installation",
      "Installation",
      [
        "Install `@cosyte/fhir` with `pnpm add @cosyte/fhir`.",
        "",
        `It needs Node \`${nodeRange}\`, ships ESM, and also offers CommonJS.`,
        "",
        claim,
      ].join("\n"),
    ),
  });
  const INSTALLABLE = "The package is installable from the public npm registry today.";
  const NOT_INSTALLABLE = "The package is not installable from the public npm registry today.";

  it("package-agreement: a Node range and a registry claim that disagree with package.json", () => {
    const findings = gradedAtVersion(
      installationPage(">=18.0.0", INSTALLABLE),
      ["package-agreement"],
      UNPUBLISHED_LINE,
    );
    expect(messages(findings)).toContain('does not state the supported Node range ">=22.0.0"');
    expect(messages(findings)).toContain("disagrees with package.json");
  });

  it("package-agreement: the opposite registry claim disagrees once the version leaves 0.0.x", () => {
    const findings = gradedAtVersion(
      installationPage(">=22.0.0", NOT_INSTALLABLE),
      ["package-agreement"],
      PUBLISHED_LINE,
    );
    expect(messages(findings)).toContain("disagrees with package.json");
  });

  it("package-agreement: the truthful page passes the same arm", () => {
    expect(
      messages(
        gradedAtVersion(
          installationPage(">=22.0.0", NOT_INSTALLABLE),
          ["package-agreement"],
          UNPUBLISHED_LINE,
        ),
      ),
    ).toBe("");
    expect(
      messages(
        gradedAtVersion(
          installationPage(">=22.0.0", INSTALLABLE),
          ["package-agreement"],
          PUBLISHED_LINE,
        ),
      ),
    ).toBe("");
  });

  it("synthetic-identifiers: every identifying element is graded against the declaration", () => {
    const findings = gradedWithoutDeclarations(
      {
        "quickstart.md": page(
          "quickstart",
          "Quickstart",
          [
            "```json",
            '{ "resourceType": "Patient", "birthDate": "1974-12-25",',
            '  "name": [{ "family": "Chalmers", "given": ["Peter"] }],',
            '  "address": [{ "line": ["534 Erewhon St"] }],',
            '  "telecom": [{ "system": "phone", "value": "(03) 3410 5613" }],',
            '  "identifier": [{ "system": "http://hospital.example.org", "value": "SYN-0001" }] }',
            "```",
          ].join("\n"),
        ),
      },
      ["synthetic-identifiers"],
    );
    expect(messages(findings)).toContain('name value "Chalmers"');
    expect(messages(findings)).toContain('name value "Peter"');
    expect(messages(findings)).toContain('dob value "1974-12-25"');
    expect(messages(findings)).toContain('addr value "534 Erewhon St"');
    expect(messages(findings)).toContain('id value "(03) 3410 5613"');
    expect(messages(findings)).toContain('id value "SYN-0001"');
  });

  it("synthetic-identifiers: a name carried as a reference display, not as a name element", () => {
    const findings = gradedWithoutDeclarations(
      {
        "quickstart.md": page(
          "quickstart",
          "Quickstart",
          [
            "```json",
            '{ "resourceType": "Observation",',
            '  "performer": [{ "reference": "Practitioner/syn-0002", "display": "Chalmers" }],',
            '  "code": { "coding": [{ "system": "http://loinc.org", "code": "8480-6",',
            '    "display": "Systolic blood pressure" }] } }',
            "```",
          ].join("\n"),
        ),
      },
      ["synthetic-identifiers"],
    );
    // The reference display is graded; the terminology display beside it is not, or every coding
    // in the set would have to be declared a synthetic person name.
    expect(messages(findings)).toContain('name value "Chalmers"');
    expect(messages(findings)).not.toContain("Systolic");
  });

  it("synthetic-identifiers: the same values pass against the repository's real declaration", () => {
    const findings = graded(
      {
        "quickstart.md": page(
          "quickstart",
          "Quickstart",
          [
            "```json",
            '{ "resourceType": "Patient", "birthDate": "1974-12-25",',
            '  "name": [{ "family": "Chalmers", "given": ["Peter"] }],',
            '  "address": [{ "line": ["534 Erewhon St"] }],',
            '  "telecom": [{ "system": "phone", "value": "(03) 3410 5613" }],',
            '  "identifier": [{ "system": "http://hospital.example.org", "value": "SYN-0001" }] }',
            "```",
          ].join("\n"),
        ),
      },
      ["synthetic-identifiers"],
    );
    expect(messages(findings)).toBe("");
  });

  it("synthetic-identifiers: the same example spelled as a TypeScript object literal", () => {
    const findings = gradedWithoutDeclarations(
      {
        "quickstart.md": page(
          "quickstart",
          "Quickstart",
          [
            "```ts",
            "const patient = {",
            '  resourceType: "Patient",',
            '  birthDate: "1974-12-25",',
            '  name: [{ family: "Chalmers", given: ["Peter"] }],',
            '  address: [{ line: ["534 Erewhon St"] }],',
            '  telecom: [{ system: "phone", value: "(03) 3410 5613" }],',
            '  identifier: [{ system: "http://hospital.example.org", value: "SYN-0001" }],',
            "};",
            "```",
          ].join("\n"),
        ),
      },
      ["synthetic-identifiers"],
    );
    // The SAME six values the fenced-`json` control above names. Nothing about this spelling puts a
    // quote in front of the `{` or quotes around the keys, which is what made it unreadable to a
    // route built on `JSON.parse` alone.
    expect(messages(findings)).toContain('name value "Chalmers"');
    expect(messages(findings)).toContain('name value "Peter"');
    expect(messages(findings)).toContain('dob value "1974-12-25"');
    expect(messages(findings)).toContain('addr value "534 Erewhon St"');
    expect(messages(findings)).toContain('id value "(03) 3410 5613"');
    expect(messages(findings)).toContain('id value "SYN-0001"');
  });

  it("synthetic-identifiers: an object literal reached only through a call argument", () => {
    const findings = gradedWithoutDeclarations(
      {
        "guides.md": page(
          "guides",
          "Guides",
          [
            "```ts",
            "const outcome = validateResource(",
            '  toResource({ resourceType: "Patient", name: [{ family: "Chalmers" }] }),',
            ");",
            "```",
          ].join("\n"),
        ),
      },
      ["synthetic-identifiers"],
    );
    expect(messages(findings)).toContain('name value "Chalmers"');
  });

  it("synthetic-identifiers: a value at an identifying key in a fence nothing parses", () => {
    const findings = gradedWithoutDeclarations(
      {
        "guides.md": page(
          "guides",
          "Guides",
          ["```text", '  family: "Chalmers"', '  birthDate: "1974-12-25"', "```"].join("\n"),
        ),
      },
      ["synthetic-identifiers"],
    );
    // Neither JSON nor a TypeScript object literal, so only the keyed shape route reaches this one.
    expect(messages(findings)).toContain('name value "Chalmers"');
    expect(messages(findings)).toContain('dob value "1974-12-25"');
  });

  it("synthetic-identifiers: the object-literal spelling passes against the real declaration", () => {
    const findings = graded(
      {
        "quickstart.md": page(
          "quickstart",
          "Quickstart",
          [
            "```ts",
            "const patient = {",
            '  resourceType: "Patient",',
            '  birthDate: "1974-12-25",',
            '  name: [{ family: "Chalmers", given: ["Peter"] }],',
            '  address: [{ line: ["534 Erewhon St"] }],',
            '  identifier: [{ system: "http://hospital.example.org", value: "SYN-0001" }],',
            "};",
            "```",
          ].join("\n"),
        ),
      },
      ["synthetic-identifiers"],
    );
    expect(messages(findings)).toBe("");
  });

  it("stale-assertions: a page that sends the reader away from content that exists", () => {
    const findings = graded(
      {
        "intro.md": page(
          "intro",
          "Getting started",
          "The quickstart is not written yet, so read the repository instead.",
        ),
      },
      ["stale-assertions"],
    );
    expect(messages(findings)).toContain("asserts part of the documentation set is unwritten");
  });

  it("stale-assertions: the proximity rule catches the paraphrase too", () => {
    const findings = graded(
      {
        "intro.md": page("intro", "Getting started", "The troubleshooting page is a stub for now."),
      },
      ["stale-assertions"],
    );
    expect(messages(findings)).toContain("asserts part of the documentation set is unwritten");
  });

  it("coverage: a missing page and a page that drops a promised topic", () => {
    const findings = graded(
      {
        "limits.md": page("limits", "Current limits", "No terminology content is bundled."),
      },
      ["coverage"],
    );
    expect(messages(findings)).toContain("has no troubleshooting page");
    expect(messages(findings)).toContain("does not cover the unchecked invariant verdict");
  });

  it("coverage: a troubleshooting entry that diagnoses without saying what to do", () => {
    const findings = graded(
      {
        "troubleshooting.md": page(
          "troubleshooting",
          "Troubleshooting",
          [
            "## The reader refuses a document carrying a DOCTYPE",
            "",
            "The XML reader throws with `FHIR_DTD_FORBIDDEN`.",
            "",
            "## A duplicate JSON property",
            "",
            "`FHIR_DUPLICATE_PROPERTY`, `FHIR_UNHANDLED_MODIFIER_EXTENSION` and `FHIR_INVARIANT_UNCHECKED` appear.",
            "",
            "**What to do**: read the findings.",
          ].join("\n"),
        ),
      },
      ["coverage"],
    );
    expect(messages(findings)).toContain("the entry for FHIR_DTD_FORBIDDEN names no action");
  });

  it("code-tokens: a coded reason the package does not define", () => {
    const findings = graded(
      {
        "troubleshooting.md": page(
          "troubleshooting",
          "Troubleshooting",
          "The reader reports `DOCTYPE_REJECTED` for a document carrying a DTD.",
        ),
      },
      ["code-tokens"],
    );
    expect(messages(findings)).toContain(
      '"DOCTYPE_REJECTED" is not an export or a coded reason this package defines',
    );
  });

  it("code-tokens: a real coded reason passes the same arm", () => {
    const findings = graded(
      {
        "troubleshooting.md": page(
          "troubleshooting",
          "Troubleshooting",
          "The reader throws `FHIR_DTD_FORBIDDEN`, and `FHIR_INVARIANT_UNCHECKED` is a validation finding.",
        ),
      },
      ["code-tokens"],
    );
    expect(messages(findings)).toBe("");
  });

  it.runIf(SAMPLES_RUN_HERE)(
    "samples: one that does not compile, and one whose stated result is wrong",
    () => {
      const findings = graded(
        {
          "quickstart.md": page(
            "quickstart",
            "Quickstart",
            [
              "```ts",
              'import { parseResource } from "@cosyte/fhir";',
              "",
              'const resource = parseResource(\'{"resourceType":"Patient"}\');',
              "resource.noSuchMember;",
              "```",
              "",
              "```ts",
              'import { parseResource, resourceType } from "@cosyte/fhir";',
              "",
              'const { resource } = parseResource(\'{"resourceType":"Patient"}\');',
              'resourceType(resource); // => "Observation"',
              "```",
              "",
              "```ts",
              'import { parseResource } from "@cosyte/fhir";',
              "",
              'const { resource } = parseResource(\'{"resourceType":"Patient"}\');',
              'resource.kind // => "primitive"',
              "```",
            ].join("\n"),
          ),
        },
        ["samples"],
      );
      expect(messages(findings)).toContain("sample does not compile");
      expect(messages(findings)).toContain("noSuchMember");
      expect(messages(findings)).toContain("sample threw when run");
      expect(messages(findings)).toContain('expected "Observation", got "Patient"');
      // The third sample states its result with no trailing semicolon, which reads to a reader
      // exactly as the second one does and used to be left as an unchecked comment.
      expect(messages(findings)).toContain('expected "primitive", got "complex"');
    },
    SAMPLE_TIMEOUT,
  );

  it(
    "samples: a sample that imports something other than the package entry point",
    () => {
      const findings = graded(
        {
          "quickstart.md": page(
            "quickstart",
            "Quickstart",
            ["```ts", 'import { parseResource } from "@cosyte/fhir/dist/index.js";', "```"].join(
              "\n",
            ),
          ),
        },
        ["samples"],
      );
      expect(messages(findings)).toContain('documented samples may only import "@cosyte/fhir"');
    },
    SAMPLE_TIMEOUT,
  );
});

describe("the walk reaches every page the bundle publishes", () => {
  it("a page in a subdirectory is graded, and a finding names its path", () => {
    const findings = gradedWithoutDeclarations(
      {
        "guides/profiles.md": page(
          "profiles",
          "Profiles",
          [
            "A resource is written as { ... } in JSON.",
            "",
            "```json",
            '{ "resourceType": "Patient", "name": [{ "family": "Chalmers" }] }',
            "```",
          ].join("\n"),
        ),
      },
      ["mdx-braces", "synthetic-identifiers"],
    );
    // `cosyte-process pack-docs` packs `docs-content/` recursively, so this page ships. A
    // walk that read one directory level reported nothing at all here.
    expect(messages(findings)).toContain("guides/profiles.md:6 [mdx-braces]");
    expect(messages(findings)).toContain('name value "Chalmers"');
  });

  it("a relative link on a nested page resolves against its own directory", () => {
    const findings = graded(
      {
        "sidebars.json": '{ "docs": ["intro", "guides/a", "guides/b"] }\n',
        "intro.md": page("intro", "Getting started", "Start at [a](./guides/a.md)."),
        "guides/a.md": page("guides/a", "A", "Next is [b](./b.md), never [c](./c.md)."),
        "guides/b.md": page("guides/b", "B", "Back to the [intro](../intro.md)."),
      },
      ["links"],
    );
    expect(messages(findings)).toContain('relative link target "./c.md" is not a page');
    expect(messages(findings)).not.toContain('"./b.md"');
    expect(messages(findings)).not.toContain('"../intro.md"');
    expect(messages(findings)).not.toContain('"./guides/a.md"');
  });

  it("a link to a page file is still read, and a linked directory is still not descended", () => {
    const dir = mkdtempSync(join(tmpdir(), "fhir-docs-control-"));
    const outside = mkdtempSync(join(tmpdir(), "fhir-docs-outside-"));
    try {
      seed(dir, "intro.md", page("intro", "Getting started", "A brace like { this } breaks MDX."));
      seed(outside, "elsewhere.md", page("elsewhere", "Elsewhere", "Another { brace }."));
      symlinkSync(join(dir, "intro.md"), join(dir, "linked.md"));
      symlinkSync(outside, join(dir, "linked-dir"));
      const findings = checkDocsSet(dir, { arms: ["mdx-braces"] });
      // Recursion is keyed on the entry's own kind and a page on what it leads to, which is what
      // makes the widened walk a widening: the linked FILE is graded, as it was before the walk
      // recursed, and the linked DIRECTORY is not descended, so the walk cannot loop or leave the
      // directory the bundle is built from. Both are declared in the checker's docblock, and pinned
      // here so neither can move in silence.
      expect(findings.map((finding) => finding.file).sort()).toEqual(["intro.md", "linked.md"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });
});

describe("the generated reference and the anchors links name", () => {
  /** The link findings alone: a seeded control carries no sidebar, which the links arm also reports. */
  function linkFindings(files: Record<string, string>): string {
    return graded(files, ["links"])
      .filter((finding) => finding.message.startsWith("relative link target"))
      .map(formatFinding)
      .join("\n");
  }

  /** A reference page in the shape the generator writes, with a heading repeated as one does. */
  const REFERENCE = [
    "# @cosyte/fhir",
    "",
    "## Functions",
    "",
    "### parseResource()",
    "",
    "```ts",
    "### notAHeading",
    "```",
    "",
    "### Quantity",
    "",
    "## Interfaces",
    "",
    "### Quantity",
    "",
    "###### STARTER\\_PROFILES",
    "",
    "### The DOCTYPE-free reader",
    "",
    "#hashtag, which is no heading without a space",
    "",
    "A line that mentions ## inline is no heading either.",
    "",
  ].join("\n");

  it("does not grade the generated pages under api/ as pages", () => {
    const findings = graded(
      {
        "api/README.md": [
          "# @cosyte/fhir",
          "",
          "A brace { in prose, and a sample that cannot compile:",
          "",
          "```ts",
          "parseResource(feed);",
          "```",
        ].join("\n"),
      },
      ["mdx-braces", "links", "samples"],
    );
    expect(findings.filter((finding) => finding.file.startsWith("api/"))).toEqual([]);
  });

  it("still grades a page in any other subdirectory", () => {
    const findings = graded({ "apis/README.md": page("apis/README", "A", "A brace {.") }, [
      "mdx-braces",
    ]);
    expect(messages(findings)).toContain("apis/README.md:6 [mdx-braces]");
  });

  it("resolves a link into the reference, page and anchor, as the site slugs a heading", () => {
    const found = linkFindings({
      "api/README.md": REFERENCE,
      "intro.md": page(
        "intro",
        "Getting started",
        [
          "Read [the reference](./api/README.md), [parseResource](./api/README.md#parseresource),",
          "[one Quantity](./api/README.md#quantity), [the other](./api/README.md#quantity-1) and",
          "[a constant](./api/README.md#starter_profiles), [a hyphen](./api/README.md#the-doctype-free-reader).",
        ].join("\n"),
      ),
    });
    expect(found).toBe("");
  });

  it("refuses a reference page that is not there, and a directory named like one", () => {
    const dir = mkdtempSync(join(tmpdir(), "fhir-docs-control-"));
    try {
      seed(dir, "api/README.md", REFERENCE);
      mkdirSync(join(dir, "api", "folder.md"));
      seed(
        dir,
        "intro.md",
        page(
          "intro",
          "Getting started",
          "See [gone](./api/gone.md) and [folder](./api/folder.md).",
        ),
      );
      const found = messages(checkDocsSet(dir, { arms: ["links"] }));
      expect(found).toContain(
        'relative link target "./api/gone.md" is not a page of the generated reference',
      );
      expect(found).toContain(
        'relative link target "./api/folder.md" is not a page of the generated reference',
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === "win32")(
    "reads a FIFO named like a reference page as no page, without waiting for a writer",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "fhir-docs-control-"));
      try {
        seed(dir, "api/README.md", REFERENCE);
        expect(spawnSync("mkfifo", [join(dir, "api", "pipe.md")]).status).toBe(0);
        seed(dir, "intro.md", page("intro", "Getting started", "See [pipe](./api/pipe.md)."));
        expect(messages(checkDocsSet(dir, { arms: ["links"] }))).toContain(
          'relative link target "./api/pipe.md" is not a page of the generated reference',
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    10_000,
  );

  it("refuses an anchor that names no heading: a renamed export, a heading in code, a third repeat", () => {
    const found = linkFindings({
      "api/README.md": REFERENCE,
      "intro.md": page(
        "intro",
        "Getting started",
        [
          "[renamed](./api/README.md#parseresources), [in code](./api/README.md#notaheading),",
          "[third](./api/README.md#quantity-2), [tag](./api/README.md#hashtag-which-is-no-heading-without-a-space),",
          "[inline](./api/README.md#inline-is-no-heading-either).",
        ].join("\n"),
      ),
    });
    expect(found).toContain('"./api/README.md#hashtag-which-is-no-heading-without-a-space" names');
    expect(found).toContain('"./api/README.md#inline-is-no-heading-either" names');
    expect(found).toContain('"./api/README.md#parseresources" names an anchor that is no heading');
    expect(found).toContain('"./api/README.md#notaheading" names an anchor that is no heading');
    expect(found).toContain('"./api/README.md#quantity-2" names an anchor that is no heading');
  });

  it("checks the anchor of a link to a hand-written page and to the page itself", () => {
    const found = linkFindings({
      "limits.md": page("limits", "Current limits", "## No terminology content is bundled\n"),
      "renamed.md": page("moved", "Moved", "## Kept\n"),
      "intro.md": [
        "---",
        "id: intro",
        "# a frontmatter comment, which is no heading",
        "title: Getting started",
        "---",
        "",
        "## Current numbers",
        "",
        "[good](./limits.md#no-terminology-content-is-bundled) and [here](#current-numbers);",
        "[by id](./limits#no-terminology-content-is-bundled), [by file](./renamed.md#kept);",
        "[bad](./limits.md#no-terminology), [gone](#past-numbers), [yaml](#a-frontmatter-comment-which-is-no-heading).",
        "",
      ].join("\n"),
    });
    expect(found).not.toContain("#no-terminology-content-is-bundled");
    expect(found).not.toContain('"#current-numbers"');
    expect(found).not.toContain("#kept");
    expect(found).toContain('"#a-frontmatter-comment-which-is-no-heading" names an anchor');
    expect(found).toContain('"./limits.md#no-terminology" names an anchor that is no heading');
    expect(found).toContain('"#past-numbers" names an anchor that is no heading');
  });
});

describe("the gate's command-line entry point", () => {
  // Skipped under Deno: the command line runs under tsx, a Node command line, and the `deno` job
  // takes Node off PATH. Deno running it finds no `../src/*.js` beside the `.ts` it imports.
  it.skipIf(IS_DENO)(
    "exits non-zero and names the finding",
    () => {
      const dir = mkdtempSync(join(tmpdir(), "fhir-docs-cli-"));
      try {
        writeFileSync(
          join(dir, "intro.md"),
          page("intro", "Getting started", "Braces like { this } break the site build."),
        );
        const [command, argv] = tsx([CHECKER, dir]);
        const run = spawnSync(command, argv, { encoding: "utf8", cwd: REPO_ROOT });
        expect(run.status).toBe(1);
        expect(run.stderr).toContain("[mdx-braces]");
        expect(run.stderr).toContain("finding(s)");
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    SAMPLE_TIMEOUT,
  );
});
