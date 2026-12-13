# HG-8 brief: records, tests and docs

**Status:** Done (2026-12-12, merged into `refactor/orchestration`)
**Implementer:** the owner's assistant, in the same session as HG-6 and HG-7 (owner's instruction of 2026-12-12 to
finish v1 without stopping for questions).
**Branch:** `hg-8`, from `refactor/orchestration` at `25b7fc9` (HG-7 merged).
**Decisions:** HD-09 (watch latency stated as measured, `pnpm bench` the source), HD-10 (a committed validator for
`browserTypes.ts`), D-22. No new decision.
**Read first:** the finding records in `docs/hardening/audits/01-closing-17e8aa9/review/findings.md` (CA-21 to CA-29).

## Outcome

Every registered fix has a test that fails without it, the platform-type registry is checked against the SDK by a
committed tool, the registry of findings is consistent, a 0.5.0 user has upgrade and rollback notes, and every number
the documentation states was measured on this branch, last.

## Items

| ID | Item |
|----|------|
| HG8-1 | **Platform-type validator** (`CA-29`, HD-10). `tools/browserTypes.ts` writes one Dart library that names every registry entry's class from its SDK library, analyzes it offline in a temporary package and maps each diagnostic back to its entry. `pnpm browser-types` runs it; `pnpm test:dart` runs it with its own analyzer cache; `test/tools/browser-types.test.ts` checks the program covers every entry. js_facade_gen's generator for the table could not be reconstructed, so the registry stays hand-maintained and validated. |
| HG8-2 | **`dart:web_sql`** (`PLN-013`, found by HG8-1). Five entries named a library the SDK no longer has. Removed; those TypeScript names now resolve like any other unmapped reference. Registry: 495 entries, all declared by Dart 3.13.7. |
| HG8-3 | **E2E oracle** (`CA-28`). `test/e2e/e2e.test.ts` runs each `expected.cjs` with Node against the real npm package and requires its output to equal `main.expected` before comparing the Dart program's output with it. h3, three.js and Leaflet oracles agree. |
| HG8-4 | **Regression tests** (`CA-23`). `test/decl/registered-fixes.test.ts`: `P-18` (`this:` dropped from methods, typedefs and function types), `E-20` (abstract class keeps its constructor), `E-44` (`NATIVE_NAME_CONFLICT` for a global that shadows a platform type, and none under `--js-root`). `test/type/type-parser.test.ts`: the "optional parameter" test has an optional parameter and asserts it; the old test is renamed for what it covers. |
| HG8-5 | **Registry integrity** (`CA-22`). The `.gitignore` finding recorded as a second `X-16` is `X-17`, with the old number noted on the row; the coverage finding keeps `X-16` (CHANGELOG and plan references). Each stage-register file that cites `src/engine/emitter/old/` has a location key mapping the deleted files to `src/engine/emitter/packagejs/`; the `Where` columns keep the location as recorded. |
| HG8-6 | **Upgrade and rollback** (`CA-24`). CHANGELOG "Upgrading from 0.5.0", measured by generating the same inputs with `dart_bindgen@0.5.0` from npm and with this branch; `docs/procedures/release.md` (publish to `next`, promote, tag; roll back by dist-tag and deprecation), every external step marked as the user's. |
| HG8-7 | **Watch latency** (`CA-27`, HD-09). `pnpm bench`, three runs: leaf edits 27–35 ms (h3), 100–109 ms (Leaflet), 67–72 ms (three.js); core edits 56–61 ms (Leaflet `geojson.d.ts`), 0.55–0.73 s (three.js `Vector3.d.ts`); cold builds 0.34–0.41 s, 0.39–0.49 s, 2.2–2.3 s. README and CHANGELOG state these. |
| HG8-8 | **Documented numbers** (`CA-21`, `RS-13`), measured last: see Acceptance. |

## Acceptance

1. The gate in `docs/process.md` passes: tsc 0; suite 855 passed / 25 skipped (57 files); S2 2/2; S3 2/2; S4 54/54;
   S5 fixture 3/3; Dart gate 15/15; incremental 17/17; e2e 3/3; build.
2. `pnpm test:stress` passes on the 1,726-file corpus.
3. Every row of `docs/hardening/findings.md` is Fixed or Duplicate.

## History
- Done 2026-12-12; registers updated in the merge commit.
