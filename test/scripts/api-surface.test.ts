/**
 * Tests for the public export surface gate: the shared `cosyte-api-surface` bin from
 * `@cosyte/script-utils`, run as `pnpm api-surface`, and the committed inventory at
 * `release/public-api.json`.
 *
 * WHY THIS FILE EXISTS. `dist/index.d.ts` is the type surface every consumer's editor and compiler
 * reads, and it is assembled by a bundler out of a barrel. Nothing else in this repository goes red
 * when an export leaves it, changes shape, or arrives unannounced: `pnpm typecheck` checks the
 * sources against themselves, `pnpm lint` never looks at `dist/`, and the suite imports from
 * `src/index.ts` rather than from the bundle. A published type surface nobody wrote down cannot be
 * certified stable, and a version cannot be recalled once it is on the registry.
 *
 * WHAT EACH CASE PINS, AND WHY IT IS HERE:
 *
 *  1. THE BASELINE IS A REAL SURFACE. A truncated or stubbed inventory would agree with almost
 *     nothing and still let case 2 look meaningful for whatever it did cover. The floor is asserted
 *     directly, by count and by naming exports this package cannot lose without noticing.
 *  2. END TO END, AGAINST A FRESH BUILD. The declarations are built by the real `tsup` with the
 *     repo's real config into a throwaway directory, and the real bin is run against them as a
 *     subprocess. Reading a `dist/` that happens to be lying around would prove only that somebody
 *     built at some point, and `pnpm test` runs before `pnpm build` in `prepublishOnly`, so that
 *     `dist/` is routinely absent exactly when this matters. The temp out-dir also means this file
 *     never clobbers a developer's `dist/`.
 *  3. DRIFT IS NAMED, AND NOTHING IS REWRITTEN. A gate that regenerates its own baseline on a
 *     mismatch always passes and therefore measures nothing. Both halves are asserted: every
 *     difference is reported by export name, and both the mutated copy and the committed inventory
 *     are byte identical after the run.
 *  4. MISSING INPUTS REFUSE, AND AN EMPTY SURFACE IS NEVER A MATCH. `tsup` writes JS before
 *     declarations, so every build has a window where `dist/` holds no `.d.ts` at all; the same
 *     window is why the shared `attw` gate carries a preflight. Absent, empty and export-less
 *     declarations each have their own case, because they fail in different places in the check
 *     and a single one of them would leave the other two unproven.
 *
 * SECURITY: every subprocess call uses spawnSync with array args. No exec, no shell-form.
 */

import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const REPO_ROOT = process.cwd();
// Spawned with the running Node rather than through `node_modules/.bin`, whose entry Node cannot
// start on Windows.
const API_SURFACE_BIN = scriptUtilsBin("cosyte-api-surface");
const TSUP_BIN = tsupBinPath();
const INVENTORY_PATH = join(REPO_ROOT, "release", "public-api.json");
/** The second entry point's inventory: `@cosyte/fhir/arbitraries`, built to `arbitraries.d.ts`. */
const ARBITRARIES_INVENTORY_PATH = join(REPO_ROOT, "release", "public-api-arbitraries.json");

/** The file a package's `bin` field names for `name`, read from its own manifest. */
function binPath(require: NodeJS.Require, name: string): string {
  return binIn(require.resolve(`${name}/package.json`), name);
}

/**
 * A bin of `@cosyte/script-utils`. Its `exports` map has no `./package.json`, so the manifest is
 * read beside its root entry, `index.js`, which sits at the package root.
 */
function scriptUtilsBin(name: string): string {
  const entry = createRequire(join(REPO_ROOT, "package.json")).resolve("@cosyte/script-utils");
  return binIn(join(dirname(entry), "package.json"), name);
}

/** The file the manifest at `manifestPath` names for the bin `name`. */
function binIn(manifestPath: string, name: string): string {
  const parsed: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
  const bin: unknown =
    typeof parsed === "object" && parsed !== null && "bin" in parsed ? parsed.bin : undefined;
  const entry: unknown =
    typeof bin === "string"
      ? bin
      : typeof bin === "object" && bin !== null && name in bin
        ? (bin as Record<string, unknown>)[name]
        : undefined;
  if (typeof entry !== "string") throw new Error(`${manifestPath} declares no \`${name}\` bin`);
  return join(dirname(manifestPath), entry);
}

/**
 * The `tsup` that `pnpm build` runs. `@cosyte/process` owns the build tool and its version, so
 * this repository declares no `tsup` of its own: the bin is resolved from the process package, then
 * read from tsup's own `bin` field rather than from a `node_modules/.bin` shim, which is a shell
 * wrapper on some platforms and cannot be handed to `node` directly.
 */
function tsupBinPath(): string {
  return binPath(
    createRequire(createRequire(import.meta.url).resolve("@cosyte/process/package.json")),
    "tsup",
  );
}

/** A build plus a script run are both well over the suite's 10s default. */
const BUILD_TIMEOUT = 180_000;

const roots: string[] = [];

function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true });
});

interface Run {
  readonly status: number | null;
  readonly output: string;
}

function runCheck(args: readonly string[]): Run {
  const result = spawnSync(process.execPath, [API_SURFACE_BIN, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: false,
    timeout: BUILD_TIMEOUT,
  });
  return { status: result.status, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

/** The shape the inventory records, narrowed without an `as` cast. */
interface ApiExport {
  readonly name: string;
  readonly kind: string;
  readonly type: string;
  readonly members: readonly string[];
}

function isApiExport(value: unknown): value is ApiExport {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = { ...value };
  return (
    typeof record["name"] === "string" &&
    typeof record["kind"] === "string" &&
    typeof record["type"] === "string" &&
    Array.isArray(record["members"])
  );
}

function readInventory(path: string): { typescript: string; exports: ApiExport[] } {
  const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (typeof parsed !== "object" || parsed === null) throw new Error("inventory is not an object");
  const record: Record<string, unknown> = { ...parsed };
  const exports = record["exports"];
  const typescript = record["typescript"];
  if (!Array.isArray(exports) || !exports.every(isApiExport)) {
    throw new Error("inventory has no usable `exports` list");
  }
  if (typeof typescript !== "string") throw new Error("inventory records no `typescript` version");
  return { typescript, exports };
}

/**
 * Build the declarations with the real `tsup` and the repo's real config, into a throwaway
 * directory. `--out-dir` is the only override, so what is measured is the build this package
 * publishes from.
 */
let freshDeclarations = "";
let freshArbitraries = "";

beforeAll(() => {
  const out = tempDir("fhir-api-surface-");
  const build = spawnSync(process.execPath, [TSUP_BIN, "--out-dir", out], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    shell: false,
    timeout: BUILD_TIMEOUT,
  });
  expect(build.status, `${build.stdout ?? ""}${build.stderr ?? ""}`).toBe(0);
  freshDeclarations = join(out, "index.d.ts");
  freshArbitraries = join(out, "arbitraries.d.ts");
}, BUILD_TIMEOUT);

describe("the committed public-export inventory", () => {
  it("records a real surface, not a stub", () => {
    const inventory = readInventory(INVENTORY_PATH);
    // A floor, not the exact count: the count moves with every intended API change, and pinning it
    // here would make this case a second baseline to update. What it rules out is the failure that
    // makes every other case in this file vacuous, an inventory truncated to almost nothing.
    expect(inventory.exports.length).toBeGreaterThan(200);
    expect(inventory.typescript).toMatch(/^\d+\.\d+\.\d+$/);

    const names = new Set(inventory.exports.map((entry) => entry.name));
    for (const required of [
      "parseResource",
      "parseResourceXml",
      "serializeResource",
      "validateResource",
      "readSafety",
      "FhirComplex",
      "VERSION",
      "FHIR_WARNING_CODES",
      "FHIR_FATAL_CODES",
    ]) {
      expect(names.has(required), `inventory is missing ${required}`).toBe(true);
    }

    // The issue codes are a published contract, so the union that names them has to be IN the
    // baseline rather than merely adjacent to it: this is the entry that makes a renamed code drift.
    const issueCode = inventory.exports.find((entry) => entry.name === "FhirWarningCode");
    expect(issueCode?.members).toContain('"FHIR_DUPLICATE_PROPERTY"');
  });

  it("carries no absolute path from the machine that generated it", () => {
    // Fully-qualified type names embed the path of the declarations they were read from, which
    // would make the baseline disagree between two machines that agree about the API.
    const text = readFileSync(INVENTORY_PATH, "utf8");
    expect(text).not.toMatch(/"[^"]*\/(?:home|Users|workspace|tmp)\//);
  });

  it("names a symbol-keyed member by its symbol, not by the checker's id for it", () => {
    // `__@iterator@497` carries the checker's running symbol count, which moves whenever the bundled
    // declarations change size or order: tsup 9 renumbered it with no change to the API. The
    // script records `[Symbol.iterator]` instead, so a rebuild cannot churn the baseline.
    const text = readFileSync(INVENTORY_PATH, "utf8");
    expect(text).not.toMatch(/__@\w+@\d+/);
    expect(text).toContain("[Symbol.iterator]: () => ArrayIterator<");
  });
});

describe("a fresh build is compared against the committed inventory", () => {
  it("matches exactly", { timeout: BUILD_TIMEOUT }, () => {
    const run = runCheck(["--declarations", freshDeclarations]);
    expect(run.output).toContain("OK: public export surface matches");
    expect(run.status).toBe(0);
  });

  it(
    "names every added, removed and changed export, and rewrites nothing",
    { timeout: BUILD_TIMEOUT },
    () => {
      const committedBefore = readFileSync(INVENTORY_PATH, "utf8");
      const inventory = readInventory(INVENTORY_PATH);

      // Three mutations of the BASELINE, one per kind of difference the criterion names. Dropping an
      // entry from the baseline makes the build look like it ADDED that export; inventing one makes
      // the build look like it REMOVED it. Mutating the baseline rather than the build is what keeps
      // this case honest: the build is the real one, so the diff is real too.
      const droppedFromBaseline = "parseResource";
      const inventedInBaseline = "zzzInventedExport";
      const retyped = "VERSION";
      const mutated = inventory.exports
        .filter((entry) => entry.name !== droppedFromBaseline)
        .map((entry) => (entry.name === retyped ? { ...entry, type: "number" } : entry));
      mutated.push({ name: inventedInBaseline, kind: "function", type: "() => void", members: [] });

      const dir = tempDir("fhir-api-drift-");
      const copyPath = join(dir, "public-api.json");
      writeFileSync(
        copyPath,
        `${JSON.stringify({ typescript: inventory.typescript, exportCount: mutated.length, exports: mutated }, null, 2)}\n`,
      );
      const copyBefore = readFileSync(copyPath, "utf8");

      const run = runCheck(["--declarations", freshDeclarations, "--inventory", copyPath]);

      expect(run.status).toBe(1);
      expect(run.output).toContain(`removed: ${inventedInBaseline}`);
      expect(run.output).toContain(`added:   ${droppedFromBaseline}`);
      expect(run.output).toContain(`changed: ${retyped} type`);

      // NOTHING WAS REWRITTEN. This is the half that makes the case above mean something: a gate
      // that heals its own baseline reports a match forever after the first drift.
      expect(readFileSync(copyPath, "utf8")).toBe(copyBefore);
      expect(readFileSync(INVENTORY_PATH, "utf8")).toBe(committedBefore);
    },
  );
});

/**
 * The package publishes a second entry point, `@cosyte/fhir/arbitraries`, with its own
 * declarations. It gets its own inventory and the same comparison, so an export that leaves it,
 * changes shape or arrives unnoticed reds here the way one in the main entry point does.
 */
describe("the @cosyte/fhir/arbitraries inventory", () => {
  it("records the generators and their options", () => {
    const inventory = readInventory(ARBITRARIES_INVENTORY_PATH);
    const names = new Set(inventory.exports.map((entry) => entry.name));
    for (const required of [
      "resource",
      "bundle",
      "resourceJson",
      "resourceXml",
      "hostileInput",
      "ResourceOptions",
      "BundleOptions",
      "HostileInputOptions",
    ]) {
      expect(names.has(required), `inventory is missing ${required}`).toBe(true);
    }
    // The main entry point's exports are not re-exported here, so none of them belongs in it.
    expect(names.has("parseResource")).toBe(false);
  });

  it("names its own entry point and how to regenerate it", () => {
    const text = readFileSync(ARBITRARIES_INVENTORY_PATH, "utf8");
    expect(text).toContain("dist/arbitraries.d.ts");
    expect(text).toContain("--entry arbitraries --write");
    expect(text).not.toMatch(/"[^"]*\/(?:home|Users|workspace|tmp)\//);
  });

  it("matches a fresh build exactly", { timeout: BUILD_TIMEOUT }, () => {
    const run = runCheck(["--entry", "arbitraries", "--declarations", freshArbitraries]);
    expect(run.output).toContain("OK: public export surface matches");
    expect(run.output).toContain("public-api-arbitraries.json");
    expect(run.status).toBe(0);
  });

  it("reds on drift and rewrites nothing", { timeout: BUILD_TIMEOUT }, () => {
    const inventory = readInventory(ARBITRARIES_INVENTORY_PATH);
    const mutated = inventory.exports.filter((entry) => entry.name !== "resource");
    const dir = tempDir("fhir-api-drift-arbitraries-");
    const copyPath = join(dir, "public-api-arbitraries.json");
    writeFileSync(
      copyPath,
      `${JSON.stringify({ typescript: inventory.typescript, exportCount: mutated.length, exports: mutated }, null, 2)}\n`,
    );
    const copyBefore = readFileSync(copyPath, "utf8");

    const run = runCheck([
      "--entry",
      "arbitraries",
      "--declarations",
      freshArbitraries,
      "--inventory",
      copyPath,
    ]);

    expect(run.status).toBe(1);
    expect(run.output).toContain("added:   resource");
    expect(run.output).toContain("cosyte-api-surface --entry arbitraries --write");
    expect(readFileSync(copyPath, "utf8")).toBe(copyBefore);
  });

  it("refuses an entry point the package does not publish", () => {
    const run = runCheck(["--entry", "testing"]);
    expect(run.status).toBe(2);
    expect(run.output).toContain("--entry needs one of index, arbitraries");
  });
});

describe("missing inputs refuse rather than compare", () => {
  it("refuses when the declarations are absent", { timeout: BUILD_TIMEOUT }, () => {
    const dir = tempDir("fhir-api-absent-");
    const run = runCheck(["--declarations", join(dir, "index.d.ts")]);
    expect(run.status).toBe(2);
    expect(run.output).toContain("inputs missing");
    expect(run.output).not.toContain("OK:");
  });

  it("refuses when the declarations are empty", { timeout: BUILD_TIMEOUT }, () => {
    // The window every build has: `tsup` writes JS before declarations, so a run that arrives in
    // the gap sees a `dist/` with no usable `.d.ts` in it.
    const dir = tempDir("fhir-api-empty-");
    const path = join(dir, "index.d.ts");
    writeFileSync(path, "");
    const run = runCheck(["--declarations", path]);
    expect(run.status).toBe(2);
    expect(run.output).toContain("empty");
    expect(run.output).not.toContain("OK:");
  });

  it(
    "refuses a module that exports nothing, rather than calling it a match",
    { timeout: BUILD_TIMEOUT },
    () => {
      // The sharp one. A valid, parseable module with no exports derives an EMPTY surface, and an
      // empty surface compared against an empty baseline is a green run over nothing at all.
      const dir = tempDir("fhir-api-void-");
      const path = join(dir, "index.d.ts");
      writeFileSync(path, "export {};\n");
      const emptyInventory = join(dir, "public-api.json");
      writeFileSync(
        emptyInventory,
        `${JSON.stringify({ typescript: "0.0.0", exportCount: 0, exports: [] }, null, 2)}\n`,
      );

      const run = runCheck(["--declarations", path, "--inventory", emptyInventory]);
      expect(run.status).toBe(2);
      expect(run.output).toContain("no exports");
      expect(run.output).not.toContain("OK:");
    },
  );

  it("refuses when the inventory is absent", { timeout: BUILD_TIMEOUT }, () => {
    const dir = tempDir("fhir-api-noinv-");
    const run = runCheck([
      "--declarations",
      freshDeclarations,
      "--inventory",
      join(dir, "public-api.json"),
    ]);
    expect(run.status).toBe(2);
    expect(run.output).toContain("inputs missing");
    expect(run.output).not.toContain("OK:");
  });
});
