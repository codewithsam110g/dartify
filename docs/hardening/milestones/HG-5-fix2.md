# HG-5 fix2 brief: export routes package:js cannot express

**Status:** Approved (2026-11-23)
**Implementer:** a fresh `implementer` (effort: high).
**Branch:** `hg-5`, in its existing worktree (`.claude/worktrees/hg-5`), after the planner merges this brief in.
**Decisions:** D-14, D-16, D-27, HD-17, HD-18, HD-26, **HD-27** (agreed for this round). Read HD-17, HD-26 and HD-27 in
`docs/hardening/decisions-log.md`.
**Read first:** `docs/process.md`, this brief, HD-27, `docs/hardening/milestones/HG-5-fix1.md` (what fix1 built and its
rulings: `PLN-009` is its issue 1). Code: `src/engine/emitter/packagejs/declarations.ts` (`jsPath`, `ownerObject` and
the HD-26 accessors fix1 added), `src/engine/emitter/packagejs/routes.ts` (`routed`, `routedAs`),
`src/engine/emitter/packagejs/publicNames.ts` (`aliasFor`, `pathOverride`), `test/linker/test-program.ts`
(`invalidJsSegments`), `test/dart/hostile-text.ts`, `def_files/synthetic/text/jsutil/`.

## Outcome

Under `--js-root`, a value, function or class exported under a name that is not a JavaScript identifier compiles with
dart2js and reaches the right object, so no generated `@JS` string anywhere holds an invalid segment.

## Items

| ID | Item |
|----|------|
| F1 | **Functions and variables** (`PLN-009`). Per HD-27: a top-level function or variable whose route has a non-identifier segment (the primary binding and HD-18's additional public names) is a `js_util` call or getter/setter from the longest valid prefix of its path, reusing fix1's owner-object code. `const`/`readonly` gets no setter. |
| F2 | **Classes.** Per HD-27: a class whose route has such a segment keeps a valid `@JS` annotation for typing, its constructors become non-external factories that construct it through `js_util` from the prefix object, and its statics (identifier keys included) become HD-26 accessors on that object. Subclasses that extend it still compile. |
| F3 | **Tests.** `export { f as "simple-alias" }`, a `const`, a `let`, a class `export { D as "d-alias" }` with a constructor, an identifier static and a hyphenated static, an alias of an alias through a barrel, all bare and under `--js-root Root`, in the dart2js probe (`def_files/synthetic/text/jsutil/` or beside it) with decoys; `invalidJsSegments` holds over the hostile fixture under a root with **no** remaining offenders (fix1's test that expects exactly the two offenders is updated); one watch differential edit that renames an export to a quoted non-identifier name. |
| F4 | **Report.** Every Dart change per corpus and kind (expected none outside new fixtures), proposed `CHANGELOG.md` lines, and these by hand from the built CLI: `export { f as "simple-alias" }` and the class case under `--js-root Root`. |

## Allowed dependencies

None new.

## Non-goals (binding)

Name collisions (`PLN-008`, HG-6); computed literal keys (`RS-22`). No new decisions: if HD-27 proves unworkable for a
form (for example a subclass of a factory-only class), stop that form and report with evidence. No edits to decision
records, the findings register, `docs/issues.md`, `CHANGELOG.md` or the briefs. No git operations, including read-only
ones.

## Acceptance

1. The gate in `docs/process.md` passes; `pnpm test:stress` once at the end.
2. Every F3 test passes; the `PLN-009` trigger shown failing (dart2js crash) on the fix1 commit `e0174f5` via a
   temporary copy outside the repo.

## Planner rulings

## History
