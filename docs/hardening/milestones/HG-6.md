# HG-6 brief: name allocation

**Status:** Done (2026-12-12, merged into `refactor/orchestration`)
**Implementer:** the owner's assistant, in one session, at the owner's request to finish v1 without stopping for
questions (2026-12-12). Planner and implementer roles were one session; the planner rulings below say what was checked.
**Branch:** `hg-6`, from `refactor/orchestration` at `3cfb9df`.
**Decisions:** D-09, D-11, D-14, D-24, D-27, E-30, HD-23, HD-26. One new rule, **HD-28** (names Dart reserves or decodes
alike), applied and proposed in [../pending.md](../pending.md) for the owner's agreement
([open questions](../../open-questions.md) 1–3).
**Read first:** `docs/process.md` (P5, P6), `docs/hardening/findings.md` (the HG-6 rows), the finding records in
`docs/hardening/audits/01-closing-17e8aa9/review/findings.md` (CA-04, CA-05, CA-25) and
`docs/hardening/audits/02-release-17e8aa9/review/findings.md` (DAR-005–DAR-008), and the HG-4 and HG-5 rulings that
registered `PLN-005`, `PLN-008` and `PLN-010`.
Code: `src/engine/semantic/names.ts` (allocation), `src/engine/semantic/merge.ts`, `src/engine/alias/register.ts`,
`src/engine/parser/type/typeLiterals.ts` (hoisted literal names), `src/engine/emitter/packagejs/declarations.ts`
(parameters, overrides, constructors).

## Outcome

Every Dart name the generator writes is allocated once, against every other name in its scope and against the names
Dart declares itself, and the name it allocates is the one every reference uses. No member collides with `Object`, its
owner or `call`; no two parameters, type parameters, hoisted literals or top-level declarations share a name; and every
renamed member still reaches the key JavaScript uses, which a dart2js runtime probe shows.

## Items

| ID | Item |
|----|------|
| HG6-1 | **Names Dart reserves** (`CA-04`, `CA-05`, `PLN-012`). A member named `hashCode`, `runtimeType`, `noSuchMethod`, `toString` (unless a valid override), its owner's name or (instance only) `call` is bound as `JS$name` through the extension with `@JS("name")`; statics and enum members as `Owner_JS$name`; augmentations of platform types keep HD-23's report. |
| HG6-2 | **Parameters after expansion** (`DAR-005`). Joined destructuring names go through `legalDartName`; written names, binding names and rest expansions are allocated together (`signatureParameterNames`), in the plain, mixed and `js_util` signatures. |
| HG6-3 | **Override signatures** (`DAR-006`, `PLN-005`). Arity correction walks every ancestor from the furthest; an override whose method has other type parameters takes the overridden method's, renamed apart, with a comment. |
| HG6-4 | **Generated top-level names** (`DAR-007`, `DAR-008`). Every static hoisted to `Owner_member` and every non-const enum companion reserves its name before top-level allocation; minted aliases are re-pointed to their allocated name after allocation (`rebind`). |
| HG6-5 | **Hoisted literal names** (`CA-25`). A scope path that decodes back to one scope keeps its readable name; any other gets `$` and the FNV-1a hash of the exact path. |
| HG6-6 | **One key, one member** (`PLN-008`). Members of one type that bind the same key are collapsed, the first kept (`DUPLICATE_MEMBER_KEY` when the types differ); merging and accessor pairing key on the JavaScript key; each node keeps its own spelling as `jsName`. Library names stay (HD-28). |
| HG6-7 | **Private constructors** (`PLN-010`). Over a superclass without a zero-argument constructor, a private `external Name._();` replaces the implicit one. |
| HG6-8 | **Gate** (`PLN-011`). The negative-consumer test analyzes with its own `HOME`, as RS-23 already did for the positive run. |
| HG6-9 | **Tests.** `test/decl/name-allocation.test.ts` (17 tests, every finding's trigger as text); fixture set `def_files/synthetic/names/` analyzed by the Dart gate at 0 diagnostics, and a dart2js runtime probe (`main.dart`, `probe.js`, `main.expected`, 28 lines) with a decoy wherever a wrong binding would read something else. |

## P6: every site that writes a Dart name

| Site | Allocated against |
|------|-------------------|
| Top-level declarations (`assignSemanticNames`) | each other per library, keywords, generated companions (`Owner_member`, `E_member`), extension names (`XExtension_2` when taken) |
| Class and interface members (`allocateMemberGroups`) | each other, keywords, `Object` members, owner, `call` (HG6-1) |
| Enum members | each other, keywords, `Object` members, owner |
| Parameters (`signatureParameterNames`) | each other after destructuring and rest expansion |
| Type parameters of overrides (`genericOverride`) | the method's own type parameters (`$` suffix) |
| Minted aliases (`AliasRegistration.rebind`) | follow the declaration's allocated name |
| Hoisted literal types (`anonymousStem`) | injective by construction (HG6-5) |
| Private constructors (`freshName`) | the class's members |
| `library` names | not allocated (HD-28, duplicates are legal) |

Residual, recorded and not fixed: a member named like its owner's *final* Dart name when the owner itself was renamed
(`Foo_2`) is not reserved; no corpus or fixture has the shape, and Dart reports it if it ever appears.

## Acceptance

1. The gate in `docs/process.md` passes; `pnpm test:stress` passes at the closing check.
2. Every HG6-9 test passes; each trigger was reproduced on `3cfb9df` before the fix (scratch files, analyzer errors
   `invalid_override`, `member_with_class_name`, `duplicate_definition`, `no_default_super_constructor`, and the
   `call$1` runtime failure).
3. Snapshot, corpus and golden output unchanged except where a finding explains it.

## Planner rulings

**Review (2026-12-12).** Baseline gate on `3cfb9df`: tsc clean, suite 825/23, S2 2/2, S3 2/2, S4 54/54, S5 3/3, Dart
12/13 (the negative-consumer crash, registered as `PLN-011`), incremental 11/11, e2e 3/3, build.
- `PLN-012` found by the runtime probe: a JavaScript method named `call` analyzes clean as an instance member but
  dart2js compiles its call as `call$N`; registered and fixed with HG6-1.
- An identifier spelling for quoted keys (binding `"x"` as a plain `x`) was tried and reverted: HD-26's tests pin the
  `JS$quoted` form; not a finding.
- Two edge cases found while writing the tests and fixed in this round: a setter paired with a quoted getter took the
  getter's quoted spelling as its key (`@JS("\"v\"")`), and two declarations of one interface spelling a key
  differently stopped merging (`M`, `M_2`).

## History
- Done 2026-12-12; registers updated in the merge commit.
