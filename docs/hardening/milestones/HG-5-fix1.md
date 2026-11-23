# HG-5 fix1 brief: keys package:js cannot express

**Status:** Approved (2026-11-23)
**Implementer:** continues the HG-5 agent (SendMessage); the planner may hand it to a fresh `implementer`.
**Branch:** `hg-5`, in its existing worktree (`.claude/worktrees/hg-5`), after the planner merges this brief in.
**Decisions:** D-09, D-14, D-16, D-27, HD-22, HD-23, **HD-26** (agreed for this round). Read HD-26, HD-22 and HD-23 in
`docs/hardening/decisions-log.md` (hardening).
**Read first:** this brief, HD-26, the HG-5 brief's "Planner rulings" (issues 1 and 2 are `PLN-006`, `PLN-007`).
Code: `src/engine/emitter/packagejs/declarations.ts` (member annotations, static and enum emission, the augmentation
extension emitter to reuse), `src/engine/parser/propertyKey.ts`, `test/linker/test-program.ts` (`invalidJsSegments`).

## Outcome

Every member TypeScript can name is callable from Dart and reaches the right JavaScript property: a dotted key no
longer binds a nested path, and an enum or static member named `"light-blue"` or `16` no longer crashes dart2js.

## Items

| ID | Item |
|----|------|
| F1 | **Instance members** (`PLN-006`). Per HD-26: a member whose key `package:js` cannot express (a key containing `.`; check which other characters `package:js` misreads in an instance `@JS` name and report them) moves to a generated extension on its class (name allocated collision-free), with `js_util` getters, setters (not `readonly`) and methods, typed and list-converted as augmentation extensions are. Classes, interfaces (including `@anonymous` ones), inherited and overridden members (the override machinery, D-24, must still prove the rest); the anonymous factory keeps today's "Not settable through the factory" comment for such keys. |
| F2 | **Statics and enum members** (`PLN-007`). Per HD-26: a static or enum member whose path would hold a non-identifier segment, or a dotted key, is a top-level accessor reading the owner's JavaScript object (through a valid `@JS` binding of the owner, honouring `--js-root` and HD-17's routes) and then the exact key through `js_util`. Enum members keep their Dart names. P6: every site that builds a path from a member key (`jsPath`, static paths, enum paths, hoisted inherited statics) and the `invalidJsSegments` assertion in `test/linker/test-program.ts`, which must now hold for every generated `@JS` string in the hostile fixture. |
| F3 | **Tests.** Unit tests per form; the dart2js probe reads, writes and calls each form (instance getter, setter, method; static getter and method; enum member; under `--js-root`) against JavaScript that has a decoy at the nested or misread path; `"a.b"`, `1.5`, `"light-blue"`, `16`, `"q\"t"` as enum and static names. Watch: one differential edit that turns an identifier key into a dotted one. |
| F4 | **Report.** Every Dart change per corpus and kind (expected: none outside the new fixtures; say so if any gated corpus has such a key), the P6 site list, proposed `CHANGELOG.md` lines. |

## Allowed dependencies

None new.

## Non-goals (binding)

Name collisions after decoding (`PLN-008`, HG-6); computed literal keys (`RS-22`, D-25 stands). No new decisions; no
edits to decision records, the findings register, `docs/issues.md`, `CHANGELOG.md` or the briefs. No git operations.

## Acceptance

1. The gate in `docs/process.md` passes; `pnpm test:stress` once at the end.
2. Every F3 test passes; the `PLN-006` and `PLN-007` triggers shown failing (wrong value, dart2js crash) on the HG-5
   checkpoint `828d517` via a temporary copy outside the repo.
3. By hand from the built CLI, quoted: an interface with `"a.b"`, a class with a static `"light-blue"`, an enum with
   `"light-blue"` and `16`.

## Planner rulings

## History
