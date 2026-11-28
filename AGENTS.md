# AGENTS.md

`@cosyte/fhir` is our FHIR R4 parser and utility library for Node.js and TypeScript, published to npm
under MIT from this repository. It reads FHIR JSON and XML into an immutable model that keeps every
`decimal` and `integer64` exactly as written, writes FHIR back or refuses to, and validates in
layers, with zero runtime dependencies.

## Build and test

Use Node.js 22.22.2 or later and pnpm 10.34.5, the version `packageManager` in `package.json` pins.
The package itself runs on Node.js 22.0.0 and later; the development tools need 22.22.2.

`build`, `test`, `lint`, `typecheck` and `format` run through `cosyte-process` from
`@cosyte/process`, which owns the tool versions. `cosyte-process.config.json` keeps one
repo-specific override: the `format` globs, which cover the whole tree; `.prettierignore` leaves
out the generated API pages and the fixtures and expectation data read byte for byte. `pnpm lint:examples` lints the examples after a build
with process's own eslint, through `scripts/process-tool.mjs`; `typescript` and `vitest` stay as
direct devDependencies, pinned to process's versions, for the scripts and tests that import them.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

## The gate

Run these from the repository root before you push, in the order CI runs them: the required
`ci / verify` job first, then the jobs beside it. CI runs `verify` on Node.js 22, 24, and 26, on
Linux, Windows and macOS, and the suite again under Bun and Deno. Read which checks are required
with `gh api repos/cosyte/fhir/rules/branches/main`.

```sh
# ci / verify
pnpm install --frozen-lockfile
pnpm typecheck
pnpm lint
pnpm format:check
pnpm phi-scan
pnpm test
pnpm test:coverage
pnpm build
pnpm attw
# ci / coverage-ratchet and ci / mutation
pnpm quality:check --base origin/main
MUTATE_CHANGED_LINES_BASE=origin/main pnpm mutate changed --base origin/main
pnpm quality:mutation --base origin/main
# ci / scaling-gate
pnpm test:perf
# fuzz
FUZZ_RUNS=20000 pnpm vitest run test/fuzz.test.ts test/phi-leak.test.ts \
  test/safety-not-assessed.test.ts test/safety-resource-slots.test.ts \
  test/safety-stray-resource-type.test.ts test/safety-undefined-element.test.ts
# definitions (fetches the pinned R4 and R4B definition files)
pnpm definitions:check
# examples
pnpm typecheck:examples
pnpm lint:examples
pnpm examples
pnpm phi-scan:examples
# cold-import
pnpm check:cold-import
# standards
pnpm check:readme
pnpm check:claude-card
pnpm check:catalog
pnpm check:process
pnpm check:docs-content
pnpm check:docs-reference
# no-emdash and no-internal-refs
pnpm check:no-emdash
pnpm check:no-internal-refs
# differential (needs java, and the pinned validator_cli.jar at VALIDATOR_CLI_JAR)
pnpm corpus:fetch
pnpm conformance
pnpm conformance:determinism
```

## Rules

- Explanation of how something works belongs in `docs-content/`, not in this file. How we test,
  the floors and the mutation and property runs included, is in `docs-content/testing-and-quality.md`.
- After a change to an export or its TSDoc, run `pnpm docs:reference` and commit the pages in
  `docs-content/api/` with it: `pnpm check:docs-reference` fails on a stale page or an export with
  no TSDoc summary.
- After a change to the safety readout's element table or resource positions, run
  `pnpm generate:definitions` (it fetches) and commit what it writes to
  `test/__data__/fhir-element-definitions.json`.
- A floor in `quality-floor.json` only rises. Raise it with `pnpm quality:raise` after a full
  mutation run, in a pull request of its own.
- Synthetic data only: real patient data never enters this repository, in a fixture, a test, an
  example, an issue, or a log.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).
