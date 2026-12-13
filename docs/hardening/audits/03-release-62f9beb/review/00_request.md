# Audit request: dartify at `62f9beb`

*Written by `/d3-audit request` into `/audit/03-release-62f9beb/00_REQUEST.md` (git-ignored). Because Codex is offline and Claude hit quota mid-run, this independent release-level audit is run by a fresh Gemini 4 Neon (`xhigh`) session (`role: "review"`), with zero shared planner context. Read-only on the repository: write audit documents and any reproducer artifacts ONLY inside `audit/03-release-62f9beb/`.*

## What to audit

- **Commit:** `62f9bebd8c9ca5fbbb60593981d007dae73f59f4` (`v2`, version `1.1.0`; stacked directly on `refactor/orchestration` at `ac25f51`, version `1.0.0`). Read-only: never modify tracked files, git state, PRs, or remote settings.
- **Kind:** Combined **closing audit** (for v1 hardening gate `HG-1`–`HG-8` + `PLN-014` at `ac25f51`) + **adversarial release audit** (for the `1.1.0` `--target js_interop` backend `src/engine/emitter/jsinterop/`, the `1.1.0` decisions `D-34`–`D-36`, and the `62f9beb` perf optimizations).
- **Scope:** Whole repository (`src/`, `tools/`, `package.json`, `.github/workflows/ci.yml`, `README.md`, `CHANGELOG.md`, `docs/`), with primary focus on:
  1. **Closing verification of v1 (`ac25f51`):** Spot-check the `Fixed` rows of `docs/hardening/findings.md` (especially `HG-6` name allocation, `HG-7` watch state, `HG-8` docs/tools/oracles, and `PLN-014` transitive barrel/alias watch invalidation — all landed after the `3cfb9df` checkpoint without prior outside review). Check whether each fix is real, tested, and complete, and whether any regression was introduced. Rows marked `Deferred` or `Accepted` (and the deferred `RS-NN` rows in `docs/issues.md`) are known and left out on purpose: do not re-raise them unless a fix made one worse or a deferral trigger has already fired.
  2. **Adversarial correctness audit of `1.1.0` (`--target js_interop`, `62f9beb`):** `src/engine/emitter/jsinterop/*`, `src/engine/emitter/targets.ts`, shared edits in `src/engine/emitter/packagejs/{index,library,program,publicNames,text}.ts`, `src/transpiler.ts`, `src/watch.ts`, `src/cli.ts`, `src/cliOptions.ts`, `tools/webTypes.ts`, `tools/realPackages.ts`, `test/dart/jsinterop-gate.test.ts`, `test/jsinterop-backend.test.ts`.
  3. **Performance & linker changes (`62f9beb`):** Verify `shapeKeys` pre-filtering in `packagejs/declarations.ts` and `jsinterop/declarations.ts`, `escapedForComment`/`blockComment` fast paths in `packagejs/text.ts`, and `computeLinkResults` caching in `linkerPhase.ts` preserve exact semantics (especially `package:js` byte-for-byte parity!).
  4. **Release / publication readiness (`1.0.0` & `1.1.0`):** Packaging (`package.json`, `files`, `engines`, `bin`, `npm pack`), CI workflow (`.github/workflows/ci.yml`), `docs/procedures/release.md`, `CHANGELOG.md`, `README.md`, D-04 compliance (no AI attribution anywhere), `d3-check-decisions` integrity.
- **Out of scope:** `docs/history/legacy/` (exhibit per D-29), `def_files/` third-party corpora (read-only), npm/GitHub publish actions.
- **Finding-ID prefix:** `REL` (`REL-001`, `REL-002`, …).
- **Intent sources (IVI):** `CLAUDE.md`, `docs/architecture.md`, `docs/decisions.md`, `docs/decisions-log.md`, `docs/hardening/decisions.md`, `docs/hardening/decisions-log.md`, `docs/hardening/findings.md`, `docs/issues.md`, `docs/process.md`, `docs/procedures/release.md`, `docs/v2-real-packages.md`, `README.md`, `CHANGELOG.md`. Treat documented invariants as requirements, challenge undocumented assumptions, and separate defects from design disagreements.

## Priorities for this project

- **Silent wrong JS interop bindings** (compiles / analyzes clean in Dart, then fails or reads the wrong property/value at runtime under `dart2js` or `dart2wasm` — D-14).
- **Silent degradation or swallowed errors** (`dynamic` / `JSAny?` without named documented typedef, or `// ERROR emitting` markers, or syntax errors exiting 0 — D-09, D-10, D-26, HD-13).
- **`package:js` parity regression** between `1.0.0` (`ac25f51`) and `1.1.0` (`62f9beb`).
- **Watch-mode divergence from cold builds** (D-16), in either `package:js` or `js_interop`.
- **Unsafe text/URI escaping** or invalid Dart / `@JS(...)` syntax on hostile TypeScript inputs (HG-5, HD-26, HD-27).
- **Publication/packaging/CI defects** that would ship a broken npm package or stale docs/metadata.

## Deliverables (write ONLY under `audit/03-release-62f9beb/`)

1. `01_PLAN.md` — Audit plan, coverage map, what was checked statically vs dynamically.
2. `MASTER.md` — Executive summary, verdict counts, P0/P1/High findings first, closing-audit verification table for `HG-6`–`HG-8` + `PLN-014`, residual risks, and release recommendation.
3. `findings.md` — Every finding (`REL-001`, …) with severity (`critical | high | medium | low`), reach (`R` ordinary use / `M` multi-file / `A` adversarial / `T` test-only / `D` docs), status label (`Verified incorrect | Incomplete | Unverified`), exact `file:line`, concrete reproduction or static proof (try to falsify every finding before keeping it!), and suggested fix.
4. `findings.json` — Structured JSON array of all findings (`id`, `title`, `severity`, `reach`, `area`, `file`, `line`, `summary`, `evidence`, `recommendation`).

## Constraints

- **Strictly read-only on tracked files and git state:** Do NOT edit any file outside `audit/03-release-62f9beb/`. Do NOT run `git commit`, `git checkout`, `git push`, `gh pr edit`, or `npm publish`.
- Any temporary test scripts, reproducers, or Dart packages you run MUST live inside `audit/03-release-62f9beb/repro/` (never in tracked repo paths).
- Verify claims by running reproducers or targeted tests where cheap and safe; keep static evidence and runtime evidence clearly separated.
- No AI attribution anywhere in any repo text (D-04).

---

## The user's request (verbatim, 2026-12-13)

> ask all the open questions so we will wire those along with the v1 and v2 final fixes then a final release level audit and 1 fix round with if needed couple issues as noticed but defer fixing under newer audit d3 guidelines and then i will see some of the packages and working in action and then release etc?(some where we will also a perf+profile testing too)
> everything default and one change is audit will be done by either claude or gemini models as codex is offline as of now till further notice
