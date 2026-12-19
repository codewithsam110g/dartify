# API-3 brief: `dart:js_interop` becomes the default output (D-43)

**Status:** Approved
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode).
**Branch:** a worktree the planner creates from `dev` after this brief's commit.
**Decisions:** **D-43**, D-44, D-05 (superseded by D-43), D-27, D-36, D-40, D-42. Read each entry in
`docs/decisions-log.md` (`### D-NN`).
**Read first:** `docs/process.md`, `docs/decisions.md` (the active index), this brief, the log entries above,
`docs/architecture.md` (the `targets.ts` row in Components), and in `README.md` the sections "Two output targets, one
compiler", "Getting started", "Coming from js_facade_gen" and "Use as a library".
Code: `src/engine/emitter/targets.ts` (`DEFAULT_TARGET`), `src/cliOptions.ts`, `src/cli.ts` (help text),
`src/api/*.ts` (doc comments that name the default), `test/**` (every test that relies on the default),
`test/api/parity.test.ts`.

## Outcome

Running `dart_bindgen` without `--target`, or calling `generate()` without `target`, produces `dart:js_interop` output.
`--target package:js` produces exactly what the default produced before. Nothing else changes.

## Items

| ID | Item |
|----|------|
| API3-1 | **The default.** `DEFAULT_TARGET` becomes `"js_interop"`, for the CLI and the library API alike. The CLI's help text and the public doc comments say so. `--target package:js` stays accepted and gives today's default output byte for byte. |
| API3-2 | **Tests that rely on the default, changed deliberately (guardrail P6).** Enumerate every test that runs the CLI, `generate()` or `transpileFromString` without a target, and decide each one: a test about `package:js` output passes `package:js` explicitly and keeps its expectation; a test about the default behaviour asserts `js_interop`. No snapshot, golden, conformance ledger entry (D-27) or Dart analyzer baseline may change: they stay identical by passing the target explicitly. Report the full list with the decision for each. |
| API3-3 | **Parity with `1.1.1`.** `1.1.1`'s default was `package:js`. Every parity case that omits `--target` compares `1.1.1` with no flag against the new code given `--target package:js` (`target: "package:js"` for `generate()`). Add one case asserting that the new CLI with no flag produces the same files as the new CLI with `--target js_interop`. |
| API3-4 | **Tests for the new default.** The CLI with no `--target` on `def_files/h3/h3.d.ts` writes `dart:js_interop` output (extension types, `import 'dart:js_interop'`); `generate()` with no `target` does the same; show both failing before the change. |
| API3-5 | **Docs.** Every place in `README.md` that names the default (at least the lines around "the default, a drop-in", "the default when `--target` is omitted", the usage block's `--target` line and the "Use as a library" example comment), the `targets.ts` row of `docs/architecture.md`, and the first non-negotiable in `CLAUDE.md` (it says the default is `package:js` until `2.0.0`; after this brief it is `js_interop`). "Coming from js_facade_gen" must tell those users to pass `--target package:js`. Propose changelog lines; don't edit `CHANGELOG.md` or the version. |

## Allowed dependencies

None.

## Non-goals (binding)

- Any change to `package:js` output or to `dart:js_interop` output: the PJS brief (D-44) changes `package:js` output later.
- The version number and the release.
- The site.
- No git operations.

## Acceptance

1. The full gate in `docs/process.md` → Verification passes, plus `pnpm test:parity` and `pnpm test:browser`.
2. The API3-2 list exists in the report, one line per test, and no snapshot, golden, ledger or baseline file changed
   (`git diff --stat` shows none).
3. The API3-4 tests exist and are shown failing on the unchanged code.
4. `grep` finds no remaining "the default" next to `package:js` in `README.md`, `src/` doc comments or the CLI help.

## Planner rulings

## History
