# HG-5 fix2 brief: export routes package:js cannot express

**Status:** Done (2026-11-23, merged into `refactor/orchestration` with HG-5)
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

**Review (2026-11-23).** Planner reran `tsc` (clean), `pnpm test` (826/22) and `pnpm test:dart` (13/13), read the source
diff (5 files, +316/−84) and the trigger from the built CLI (`num f() => callMethod<num>(_f$object, "simple-alias", [])`
with `@JS("Root")` for the owner). The implementer generated 6,102 files (22 program sets bare, under `Root` and under
`THREE`, the 90 conformance cases, all 1,716 earlier def_files) on both trees: no byte differs.
- Accepted: F1–F4 as built; routes carry segments so a key `"sum.dot"` and the path `sum`→`dot` stay distinct; a class
  built from factories keeps a private, never-called `external Name._();` so subclasses compile.
- Deviations accepted: enums, interfaces with a value companion and namespace members under such a route get the same
  treatment (the brief's Outcome, "no `@JS` string anywhere", covers them); `declareTopLevel` registers bodied
  functions; fix1's `args` parameter clash fixed in `jsUtilMethod`; counts in `process.md` re-measured by the planner at
  merge.
- The brief said "dart2js crash" for every form: only the class form crashes; functions and variables compile and fail
  at run time (`ReferenceError`, `SyntaxError`). Corrected here; the defect stands.
- Proposal 1 (keep such statics and enum members inside the class as `static` `js_util` members, so bare and rooted
  output have the same API; verified to compile under dart2js): a superseding decision, not taken in this round.
  Registered as `RS-24` for the user.
- Issue: a class whose only constructor is private, extending a class whose constructors take arguments, fails analysis
  (`no_default_super_constructor`), present at baseline: registered as `PLN-010` for HG-6.
- Planner findings: none.

## History

- Done 2026-11-23 by a fresh implementer (high). Gate: suite 826/22, S2 2/2, S3 2/2, S4 54/54, S5 3/3, Dart 13/13,
  incremental 11/11, e2e 3/3, build, stress passed.
