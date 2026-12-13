# HG-7 brief: watch state

**Status:** Done (2026-12-12, merged into `refactor/orchestration`)
**Implementer:** the owner's assistant, in the same session as HG-6 (owner's instruction of 2026-12-12 to finish v1
without stopping for questions).
**Branch:** `hg-7`, from `refactor/orchestration` at `003d07e` (HG-6 merged).
**Decisions:** D-16 (watch output equals a cold build byte for byte), HD-06, E-40. No new decision.
**Read first:** `docs/architecture.md` (watch), `src/watch.ts` header, the finding records in
`docs/hardening/audits/01-closing-17e8aa9/review/findings.md` (CA-02, CA-15) and
`docs/hardening/audits/02-release-17e8aa9/review/findings.md` (DAR-016, DAR-017; DAR-018 is CA-15's duplicate).

## Outcome

Whatever happens to the files of a watched program between two builds (edits, a file created where an import found
nothing, a file deleted, an empty barrel getting its first declaration), the next incremental build equals a cold build
of the same files: Dart output, linked IR, link report and generation diagnostics. Every input is watched.

## Items

| ID | Item |
|----|------|
| HG7-1 | **Globals across modules** (`CA-02`). Reproduced on `003d07e` and on `3cfb9df`: already equal to a cold build. HG-3 Phase B (`29f4c49`, CA-07, the shared root cause) made any regenerated file that declares globals escalate the build to the whole program. HG-7 adds the proof: a module's global moved, removed, brought back and augmented from a second module. |
| HG7-2 | **Created and deleted imports** (`DAR-016`). The resolution host's module cache kept failed lookups, the session never loaded a file it had not seen, and an unchanged file's statement replay kept its old binding. Now: a created or deleted file clears the resolution cache (`ResolutionRun.invalidateResolutions`), a changed file the project never loaded is added (and pruned if unreachable), a file whose resolved imports differ re-binds without statement replay, and importers of a deleted file are re-read so the compiler resolves them again instead of handing back the deleted file's forgotten nodes. Works with a tsconfig and without. |
| HG7-3 | **One library or several** (`DAR-017`). The session decided "several libraries" from the number of loaded files; the emitter places support by emitted libraries. The session's heuristic is gone: the package:js backend's render cache key now holds the support placement a library was rendered under, so a library rendered for the other placement is never reused. |
| HG7-4 | **Watch root** (`CA-15`, `DAR-018`). The CLI watches `resolvedInputRoot(files)`, the segment-wise common directory a cold run already uses for output paths. |
| HG7-5 | **Tests.** `test/watch-differential.test.ts` "watch state" (3 scenarios × with and without a tsconfig, 12 steps, each compared with a cold build in full); `test/cli.test.ts` drives the built CLI with inputs in `types` and `types2`, edits the second, then creates a missing import and waits for `a.dart` to import it. The scenario test and the CLI test fail on `003d07e` (DAR-016, DAR-017, CA-15). |

## Found and fixed in this round

- Files a program imports from outside the inputs' common directory were not watched by the CLI. The session handled
  them when told; the file-system watch never saw them. Registered as `RS-25` and fixed here: the CLI also watches the
  directory of every file the last build read outside the inputs' directory and outside `node_modules`
  (`WatchSession.sourceFiles`); the CLI test edits `shared/s.d.ts` beside inputs under `src/`.

## Acceptance

1. The gate in `docs/process.md` passes.
2. Each finding's trigger fails on `003d07e` and passes here (CA-02: passes on both, explained above).

## History
- Done 2026-12-12; registers updated in the merge commit.
