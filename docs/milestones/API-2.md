# API-2 brief: generated Dart says `dart_bindgen` (D-42)

**Status:** Done (2026-12-20, merged into `dev` after API-1)
**Implementer:** a fresh agent on Qwen4 35B-A3B (local, through OpenCode), as a trial of that model on a small,
exactly checkable brief.
**Branch:** a worktree the planner creates from `dev` after this brief's commit. Built in parallel with API-1; it
merges **after** API-1 (D-42).
**Decisions:** **D-42**, D-38, D-05, D-36, D-27, D-17. Read each entry in `docs/decisions-log.md` (`### D-NN`).
**Read first:** `docs/process.md`, `docs/decisions.md` (the active index), this brief, the log entries above,
`CLAUDE.md` ("Non-negotiables" and the first entry under "Non-obvious things").
Code: `src/engine/emitter/backend.ts` (`SUPPORT_LIBRARY`), `src/engine/emitter/packagejs/support.ts`
(`SUPPORT_FILE_NAME`, the `library` line), `src/engine/emitter/jsinterop/support.ts` (the `library` line),
`src/engine/emitter/packagejs/index.ts` (`libraryName()`, the fallback prefix),
`src/engine/emitter/packagejs/types.ts` and `src/engine/emitter/jsinterop/types.ts` (`GENERATED_LIBRARY`).

## Outcome

No generated Dart file contains the old project name: the shared support library is `dart_bindgen_support.dart`
(`library dart_bindgen_support;`), and a file whose name is not a Dart identifier gets the library name
`dart_bindgen_<name>`. Everything else in the output is byte for byte what `1.1.1` generates.

## Items

| ID | Item |
|----|------|
| API2-1 | **Rename in generated output.** `dartify_support.dart` → `dart_bindgen_support.dart`; `library dartify_support;` → `library dart_bindgen_support;` in both targets; the fallback library name `dartify_<name>` → `dart_bindgen_<name>`; the internal keys `\u0000dartify-support` → `\u0000dart_bindgen-support` and `dartify:generated` → `dart_bindgen:generated`. Nothing else in the output changes. |
| API2-2 | **Enumerate the class (guardrail P6).** List every occurrence of `dartify` under `src/` and say for each whether it can reach generated output. Code comments may stay as they are. If you find a site the brief did not name that reaches output, rename it too and say so. |
| API2-3 | **Tests and snapshots, changed deliberately.** Update only expectations that refer to the generated names: `test/__snapshots__/decl/s5-emitter-fixture.test.ts.snap` (via `pnpm test:update`, after reading the diff), and the generated-name references in `test/decl/decl-emitter.test.ts`, `test/decl/js-date.test.ts`, `test/decl/text-legality.test.ts`, `test/linker/semantic.test.ts`, `test/watch-differential.test.ts`, plus any other the suite shows. Do not touch `DARTIFY_*` environment variables, temp-directory prefixes or comments. Add tests: an input whose file name is a Dart reserved word (e.g. `class.d.ts`) gets `library dart_bindgen_class;`; a multi-library output imports `dart_bindgen_support.dart`, in both targets. |
| API2-4 | **Parity with `1.1.1` under the mapping.** Generate h3 (`def_files/h3/h3.d.ts`), Leaflet (`def_files/leaflet/leaflet.d.ts`), three.js (`def_files/three/**/*.d.ts` with `--js-root THREE`), the S5 fixture (`def_files/synthetic/s5_emitter/*.d.ts`) and the synthetic fixtures, in both targets, with the new code and with `dart_bindgen@1.1.1` from npm (install it into a temp directory, not the repo). Apply the mapping to the `1.1.1` output (support file name and its imports, the `library` lines, the fallback prefix) and compare every file byte for byte. Expected: 0 differences. Report file counts per corpus and target, and confirm that no new-code output contains `dartify`. Keep the comparison script in a temp directory; paste it in the report. |
| API2-5 | **Docs.** `CLAUDE.md`: the non-negotiable "`package:js` output stays byte-identical to `1.0.0`" gains "once the D-42 names are mapped", and the first "Non-obvious things" entry is rewritten (generated Dart now says `dart_bindgen`; `DARTIFY_*` test variables, code comments, historical docs and the local folder keep the old name). `docs/architecture.md` Invariants: the same wording as the non-negotiable. `README.md` (the `dartify_support.dart` mention). Propose changelog lines, including: regenerate into a clean folder and delete the old `dartify_support.dart`. Don't edit `CHANGELOG.md`. |

## Allowed dependencies

None new. `dart_bindgen@1.1.1` is installed only into a temp directory for API2-4.

## Non-goals (binding)

- Any other change to generated output.
- `DARTIFY_*` variables, code comments, historical docs (`docs/history/`, `docs/hardening/`), the local folder name.
- Anything API-1 does (public API, packaging, CLI). Do not touch `src/transpiler.ts`, `src/cli*.ts` or `package.json`.
- No git operations.

## Acceptance

1. The full gate in `docs/process.md` → Verification passes, including `pnpm test:dart` and `pnpm test:e2e`.
2. API2-4 reports 0 differences under the mapping, for every corpus and both targets, and no `dartify` in new output.
3. The new tests from API2-3 exist and pass; show one of them failing on the unchanged code.
4. `git diff --stat` touches only the files this brief names, plus any API2-2 finds, each explained.

## Planner rulings

**2026-12-19, review of the report (status `done`).** Accepted, to merge **after API-1** (D-42).

- Verified by the planner in the worktree: the `src/` diff is exactly the seven literals in six emitter files; no
  `dartify` remains in `src/` outside comments; no `DARTIFY_*` line in the test diff; the six changed test files pass
  (218/218) and `tsc --noEmit` is clean. The implementer's full gate (910 passed / 48 skipped, Dart 36/36, e2e 6/6,
  incremental 23/23) and its parity run (24 corpora x 2 targets, 1,973 files, 0 differences under the mapping) are
  taken from the report; the full gate runs again on the merged result.
- Deviations 1 to 5 accepted. Widening "the synthetic fixtures" to the Dart gate's 20 sets was the right reading.
- Nit (planner): the rewritten `CLAUDE.md` entry still ends "Generated identifiers must not be renamed"; at merge it
  becomes "must not change again without a decision".
- Note for the changelog: the support library's import prefix (`as dart_bindgen_support`) follows from the file name,
  so it changes with it; covered by D-42.
- **Merge interaction:** API-1's parity tier compares with `1.1.1` byte for byte. After this merges on top of API-1,
  that tier must apply the D-42 mapping exactly as this report's script does, or it fails. Handled at the API-2 merge.
- Proposal 2 (keep the parity comparison as a repeatable release check) is covered by API-1's parity tier.
- Proposal 3 (gate counts 908 to 910) is done at milestone close.

**2026-12-20, merge.** Merged after API-1 as D-42 requires. At the merge the planner (a) made API-1's parity tier
apply the D-42 mapping to `1.1.1`'s output (file names and content) and assert that no generated file contains
`dartify`, so the rename stays the only accepted difference; (b) updated one API-1 test written before the rename
(`test/api/generate.test.ts`); (c) corrected the `CHANGELOG.md` entry from the D-38 round that said generated Dart
was unchanged; (d) applied the planner's nit to `CLAUDE.md` ("must not change again without a decision").

## History
