# API-1 brief: public API (1.2.0)

**Status:** Done (2026-12-20, merged into `dev`)
**Implementer:** a fresh `implementer`
**Branch:** `api-1`, in a worktree the planner creates from `dev`.
**Decisions:** **D-40**, D-39, **D-41**, **D-42**, D-37, D-05, D-09, D-13, D-16, D-19 (refined by D-40), D-20, D-26, D-28, D-32,
HD-13, HD-14, HD-16. Read each entry in `docs/decisions-log.md` or `docs/hardening/decisions-log.md` (`### D-NN`).
**Read first:** `docs/process.md`, `docs/decisions.md` (the active index), this brief, the log entries above,
`docs/architecture.md` (Components, Data and control flow, Invariants), `docs/issues.md` (`I-02`, `RS-26`).
Code: `src/transpiler.ts` (`Transpiler`, `ResolutionRun`, `transpileFromString`), `src/resolution/`,
`src/engine/phase/emitterPhase.ts`, `src/reporting/`, `src/cli.ts`, `src/cliInputs.ts`, `src/cliOptions.ts`, the
emitter files that import `path` (`src/engine/emitter/packagejs/{index,library,routes}.ts`,
`src/engine/emitter/jsinterop/index.ts`), the `build` script in `package.json`, and the tests
`test/cli*.test.ts`, `test/generation-diagnostics.test.ts`, `test/input-boundary.test.ts`, `test/run-isolation.test.ts`.

## Outcome

Programs, and pages in a browser, can generate Dart bindings through a typed library API, from files in memory or on
disk, with other packages' typings linked in and TypeScript's standard library built in. Every diagnostic comes back as
data. The CLI's one-shot mode runs on that API like any outside user and prints exactly what `1.1.1` printed; no
generated file changes. An incremental (watch) session API follows in `1.3.0`.

## Background: the browser spike (2026-12-19)

`transpileFromString`, bundled with esbuild for the browser, ran in headless Chrome and produced output byte-identical
to Node and to the `1.1.1` CLI for h3 and Leaflet in both targets (~1.2 MB brotli, 55–130 ms per file). It needed a
`path` polyfill, a `fs/promises` stub (imported by `emitterPhase.ts` and `watch.ts`) and a `process` stub. Without the
`process` stub, path-browserify's `resolve()` called `process.cwd()` for a relative path and Leaflet's `MixinType`
silently became a `// ERROR emitting …` line while `errors` stayed empty: that is `I-02`. The core must need none of
those shims.

## Items

Names and signatures below are indicative. Where you choose differently, say why in Deviations.

| ID | Item |
|----|------|
| API1-1 | **Environment-agnostic core (D-40).** Everything reachable from the `dart_bindgen` entry imports no Node built-in, reads no `process`, never prints and never depends on a current directory. Paths inside the core are absolute POSIX paths; conversion to and from native paths (Windows included) happens in `dart_bindgen/node`. `packagejs/library.ts` uses `path.sep` today: output must not change on any platform. |
| API1-2 | **File systems.** The core works over a file system the caller supplies: an in-memory one (`createMemoryFileSystem(files)`) and the disk (`dart_bindgen/node`). Both use **one** project configuration and the same module resolution: today `transpileFromString` uses different compiler options and no resolution host compared with the disk path (`transpiler.ts:339` vs `ResolutionRun`). A tsconfig, when given, is read through the supplied file system. |
| API1-3 | **`generate()`, one shot.** Input: the files to emit, plus the options the CLI's one-shot mode accepts (target, js root, base path, tsconfig). Result: the generated files (output path relative to the base path, content), **every** diagnostic (TypeScript syntax errors with file, line and column; symbol generation; link and checker fallbacks; all backend diagnostics, including `EMIT_ERROR`, which fixes `I-02`), and the structured reports `-l`/`-lv` draw on, as data. An optional `log` callback receives exactly the lines `-l`/`-lv` print today; the core never prints. Syntax errors follow HD-13: no files and a failed result. Asynchronous (`Promise`). |
| API1-4 | **Linking other packages.** A way to add other packages' typings to an in-memory file system so imports resolve as they would from `node_modules` (e.g. `linkPackage(fs, "geojson", files)`); on disk, `node_modules` works as today. Linked files are read for types and never emitted. A dependency that is absent still gives the honest unresolved diagnostics (D-09). |
| API1-5 | **TypeScript's standard library.** Built in, with nothing to install or configure, and exported: the TypeScript version plus the lib file names and contents. Lib resolution is identical in memory and on disk. |
| API1-6 | **`transpileFromString`.** Becomes an internal wrapper over the new core and stays for the 26 test files that call it, so its `errors` now include backend diagnostics (`I-02`). Guardrail P6: run those files and report every test that now sees diagnostics it used to miss; do not change any expectation silently. |
| API1-7 | **Packaging.** `exports`: `.` (the core), `./node` (Node file system, input globbing, output writing) and `./package.json`. `.d.ts` types for both entries. `bin` unchanged; `main` no longer points at the CLI; importing either entry has no side effects; deep imports are blocked; ESM only. The IR, ts-morph and TypeScript objects appear in no public type (D-40). D-13 still holds. List the `npm pack --dry-run` contents in the report. |
| API1-8 | **The CLI's one-shot mode on the API.** Without `-w`, the CLI uses only the two public entries, like an outside user. Its stdout, stderr, exit codes and written files stay byte-identical to `1.1.1` for every CLI test and golden; any difference needs a named reason in Deviations. A test enforces the boundary: the CLI's one-shot path imports nothing from `src/` except the two entries and its own CLI-only modules (`cliOptions.ts` and the like). Watch mode (`-w`) keeps its internal path as the one documented exception until the `1.3.0` session API. |
| API1-9 | **Tests.** (a) **Parity with `1.1.1`** (opt-in tier with its own script): files generated by `dart_bindgen@1.1.1` from npm and by the new code, both targets, for h3, Leaflet, three.js (`--js-root THREE`), the S5 fixture, the synthetic fixtures and the conformance inputs, are identical. (b) **Memory equals disk:** the same inputs through the in-memory and the Node file system give identical files and diagnostics (h3, Leaflet, the S5 multi-file fixture, a three.js subset with cross-file imports). (c) **Browser:** the core entry bundles for the browser with no aliases, shims or polyfills; in the unit suite it runs in a context without Node globals; an opt-in tier runs it in headless Chrome (skipped where Chrome is absent, run in CI on GitHub's Ubuntu runners); output equals Node's. (d) **`I-02`:** a js_interop input whose heritage is left out (`HERITAGE_DROPPED`, D-35) and a forced emit error both reach `diagnostics`. (e) **Linking:** Leaflet with `@types/geojson` linked has 0 unresolved `geojson` references (45 today), the same in memory and on disk; a linked package is never emitted. (f) **Standard library:** the export contains `lib.es5.d.ts` and `lib.dom.d.ts` and names the TypeScript version; DOM types map identically in memory and on disk. (g) **Types and import:** a consumer fixture typechecks with `tsc --noEmit` against the built `.d.ts` of both entries; importing the packed package prints nothing and leaves the exit code alone. (h) **Windows paths:** the Node entry's conversion is tested with win32-style inputs. |
| API1-10 | **Docs.** `README.md`: a "Use as a library" section (in memory, on disk, linking a package, the standard library export, diagnostics), with examples that a test compiles. `docs/architecture.md` (the public entries and their boundary in Components; Data and control flow; the new invariants), `docs/process.md` (the new tiers, the gate, the counts), `docs/issues.md` (`I-02` → Fixed). Propose changelog lines; don't edit `CHANGELOG.md` or the version. |

## Allowed dependencies

Dev only: `esbuild` (pinned, the 0.25.x line tsup already uses) for the browser-bundle test; `@types/geojson` (pinned)
for the linking test; `dart_bindgen@1.1.1` for the parity tier (a pinned alias devDependency or a fetch into a temp
directory; say which). No new runtime dependency. Anything else is a proposal.

## Non-goals (binding)

- A public build-session (watch) API and moving `-w` onto it: **`1.3.0`** (roadmap row `API-W`).
- Version `1.2.0`, `CHANGELOG.md` and the release: the planner, after this merges.
- The site, and ready-made bindings for popular packages: the site repository (D-39, D-41).
- TypeScript 7 (`RS-26`). Fetching typings from a CDN (the site's job).
- Any change to generated output. The `dartify_*` identifiers in generated Dart are renamed in a separate, small
  change after this brief merges (**D-42**), so this brief's parity check against `1.1.1` stays exact.
- No git operations.

## Acceptance

1. The full gate in `docs/process.md` passes, and `pnpm test:stress` gives 1,729/1,729.
2. The new tiers pass: parity with `1.1.1`, memory equals disk, browser (no-Node-globals run in the suite; Chrome tier
   where Chrome exists).
3. Each item's named tests exist and pass; for `I-02`, show the new test failing before the fix.
4. `npm pack --dry-run` lists only `dist/` contents and package metadata; importing the packed package in a temp project
   prints nothing; the consumer fixture typechecks.
5. Hands-on (user): in a scratch project, install the packed tarball, call `generate()` on a `.d.ts` from memory and
   from disk, and get the same Dart.

## Planner rulings

**2026-12-20, review of the report (status `partial`, one clause).** Verified by the planner in the worktree:
`tsc --noEmit` clean; `pnpm test` 1015 passed / 121 skipped; `pnpm test:parity` 71/71 (33 fixture sets and 90
conformance inputs in both targets, plus 18 CLI command lines, byte-identical to `dart_bindgen@1.1.1`);
`pnpm test:browser` 1 passed (+1 CI-only). `exports` (`.`, `./node`, `./package.json`), `main` and `sideEffects`
checked by hand. The remaining gate tiers are taken from the report and run again at `/d3-merge`.

- **The brief was wrong on API1-4 and API1-9 (e), and so is D-40:** "linked files are read for types and never
  emitted" contradicts shipped behaviour. The `1.1.1` CLI already writes bindings for referenced `node_modules`
  typings (`@types/leaflet` also gives `geojson/index.dart`), and the Dart gate's imports rely on it. The implementer
  kept the shipped behaviour for disk and memory; accepted. The correction to D-40 is a new decision, pending the
  user's OK.
- **The brief's "45 unresolved geojson references" was a line count** taken by the planner, not a reference count.
  The implementer's figures stand: 61 missing `geojson.*` edges (11 names, 90 broken symbols) unlinked, 0 linked.
- Deviations 1 to 5 and 7 to 11 accepted. The CLI's imports of `src/reporting/*` count as its own CLI-only output
  modules, which API1-8 allows.
- **Deviation 6, should-fix:** the core answers `/` as its current directory, and `createNodeFileSystem` inherits that,
  so the CLI no longer finds type roots under the process's working directory. Fix: the Node entry passes the real
  current directory to the core (the core keeps `/` when none is given), plus a CLI parity case that depends on it.
  Fix round 1, pending the user's OK.
- Not verified on Windows: run the suite on a Windows host before the release.
- Proposals: `formatReport()` (the `-l`/`-lv` text as a function) is useful to the site; decided with the user.
  `generateFromDisk()`, a `strict` option and a Windows CI job are deferred.
- Version: per D-43 this ships in `2.0.0`, not `1.2.0`; the changelog lines are adjusted at merge.

**2026-12-20, fix round 1 (F1 to F3), accepted.** F1: `FileSystem.currentDirectory` (Node entry: the process's working
directory; memory: optional; core default `/`), with a 19th CLI parity case that failed before the fix. F2:
`formatReport()` returns `{ text, level, stage }` lines from one formatter (`src/reporting/format.ts`) shared by the
`log` callback, the CLI and the watch session. F3: README and doc comments follow D-45 and D-43. Planner check: the
implementer's numbers (`tsc` clean, suite 1,043 / 122 skipped, parity 72/72, browser 1/1, S5 3/3, build) are taken
from the report and re-run in the gate on the merged result. Deviations accepted: the CLI keeps printing the
`analysis` lines live through `log` (same functions, pinned by `test/api/format.test.ts`) so `-l` still shows progress
on large inputs; `createMemoryFileSystem` gained `currentDirectory`; `reporting/run.ts` is now reached only through
watch mode; the first report's "33 fixture sets" was 25, corrected in `process.md`. Open: Windows is untested (run the
suite on a Windows host before `2.0.0`); coverage is re-measured at the milestone close.

## History

- fix1 (2026-12-20): working directory (F1), `formatReport()` (F2), D-45/D-43 wording (F3); sent to the same
  implementer thread, accepted.
