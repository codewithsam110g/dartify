# HG-4 fix1 brief: nullable function aliases and generic construct signatures

**Status:** Done (2026-11-23), awaiting the user's review and `/d3-merge HG-4`
**Implementer:** continues the HG-4 Phase B agent (SendMessage); the planner may hand it to a fresh `implementer`.
**Branch:** `hg-4`, in its existing worktree (`.claude/worktrees/hg-4`), after the planner merges this brief in.
**Decisions:** D-09, D-10, D-23, D-27, **HD-25** (agreed for this round). Read HD-25 in
`docs/hardening/decisions-log.md`.
**Read first:** this brief, HD-25, the HG-4 brief's Phase B review under "Planner rulings" (`PLN-003`, `PLN-004`).
Code: `src/engine/emitter/packagejs/declarations.ts` (`emitTypeAlias`, constructor emission for merged construct
signatures), `src/engine/emitter/packagejs/types.ts`.

## Outcome

Two leftovers of HG-4's defect classes, both present before HG-4 and without an instance in a gated corpus, are closed:
a nullable function alias stays nullable, and a generic construct signature gives a typed Dart constructor instead of
an "unresolved" `dynamic` typedef.

## Items

| ID | Item |
|----|------|
| F1 | **Nullable function aliases** (`PLN-003`; DAR-010's class). `type Cb<T> = ((x: T) => void) \| null` (or `\| undefined`) emits a nullable alias (`typedef Cb<T> = void Function(T x)?;`) and use sites do not add a second `?`. P6: every alias form whose `null`/`undefined` member could be dropped in `emitTypeAlias` (function types, a union of a function and `null`, generic and non-generic): list them with their status. D-23's crash shapes stay unemitted. |
| F2 | **Generic construct signatures** (`PLN-004`). Exactly per HD-25: map through the return type's whole arguments when the return type is the class (first position wins); everything else a named, documented typedef plus a counted diagnostic (a named code in the default output's count, itemized with `-lv`). Cases: `new <U>(x: U): Foo<U>`; two class parameters `Foo<A, B>` with `new <U, V>(a: U, b: V): Foo<V, U>` (swapped); `U` appearing twice (`Foo<U, U>`); `U` only nested (`Foo<U[]>`) → degraded; return type not the class → degraded; a bound on `U` (the class's bound governs); overloads mixing generic and plain signatures. |
| F3 | **Tests.** Unit tests for every F1/F2 case; Dart consumer files in the gate: `on(null)` accepted for F1, `Foo<String>(42)` rejected and `Foo<String>('a')` accepted for F2. Watch: one differential edit that adds `\| null` to a function alias. |
| F4 | **Docs and report.** Every Dart change counted per corpus and kind (expected: none outside the new fixtures; h3 byte-identical); the diagnostic code and message; proposed `CHANGELOG.md` lines. |

## Allowed dependencies

None new.

## Non-goals (binding)

`PLN-005` (non-generic override of a generic method: HG-6), `RS-20`, `RS-21`, `CA-25`. No new decisions; no edits to
decision records, the findings register, `docs/issues.md`, `CHANGELOG.md` or the briefs. No git operations.

## Acceptance

1. The gate in `docs/process.md` passes; `pnpm test:stress` once at the end.
2. Every F3 test passes; F1 and F2 triggers shown failing on the Phase B checkpoint (`21c16a4`) via a temporary copy
   outside the repo.
3. By hand from the built CLI, quoted: the F1 alias and the F2 class for the first two F2 cases, and the diagnostic for
   a degraded one.

## Planner rulings

**Review (2026-11-23).** Planner reran `tsc` (clean), `pnpm test` (641/16) and `pnpm test:dart` (7/7); read the source
diff (+159/−84) including `merge.ts` (a construct signature with type parameters keeps its return type; plain ones are
unchanged). Every existing Dart set is byte-identical to `21c16a4` per the report; the changes are confined to the new
`generics` fixtures.
- F1–F4 accepted as built; the diagnostic is `CONSTRUCTOR_TYPE_PARAMETER_DEGRADED`.
- Deviation 1 (a typedef cycle is `dynamic`-like, so a recursive function alias drops its arguments, per D-23;
  `typedefCycle`/`isCallableOnly` moved unchanged to `typedefs.ts`) accepted: it closes a gap Phase B's DAR-010 change
  opened, and no gated corpus changes.
- Deviation 2 (one diagnostic per degraded signature; a parameter the signature does not use gets neither typedef nor
  diagnostic) accepted: nothing is lost there, so nothing is reported (D-09 concerns losses).
- Deviations 3–4 accepted (`Mid<U> | null` counts as the class; `forEachIRTypeIn` exported from the existing walker).
- Planner findings: none.

## History

- Done 2026-11-23 by the Phase B agent. Gate: suite 641/16, S2 2/2, S3 2/2, S4 54/54, S5 3/3, Dart 7/7, incremental
  10/10, e2e 3/3, build, stress 1,714 files, coverage 90.65 % lines.
