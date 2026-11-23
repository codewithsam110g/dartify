# HG-4 brief: type and class fidelity

**Status:** Done (2026-11-23, merged into `refactor/orchestration`)
**Implementer:** a fresh `implementer` (agent default) for Phase A; Phase B by the same agent or a fresh one, the
planner's call at the Phase A review.
**Branch:** `hg-4`, in a worktree the planner creates from `refactor/orchestration`.
**Decisions:** D-09, D-10, D-11, D-14, D-16, D-20, D-23, D-24, D-26, D-27, D-31, HD-02, HD-11, HD-23, **HD-24** (agreed
for this brief). Read each in `docs/decisions-log.md` or `docs/hardening/decisions-log.md` (`### HD-NN`); HD-24 is the
spec for the JavaScript `Date`, word for word.
**Read first:** `docs/process.md` (guardrails P1–P8 especially P5 and P6), this brief, `docs/decisions.md` and
`docs/hardening/decisions.md` (the indexes), the log entries above, `docs/architecture.md` (Components, Invariants),
`docs/hardening/findings.md` (the HG-4 rows), and the finding records: `docs/hardening/audits/01-closing-17e8aa9/review/findings.md`
(CA-01, CA-16, CA-26, CA-31) and `docs/hardening/audits/02-release-17e8aa9/review/findings.md` (DAR-009, DAR-010,
DAR-011, DAR-015, DAR-020, DAR-021: each has a "Minimal trigger").
**Reproducers (read-only; the `/audit/` rule is lifted for these paths only):** `audit/10-closing-17e8aa9/fixtures/runtime-date/`,
`audit/10-closing-17e8aa9/fixtures/backend/privatector/`, `…/backend/thisgeneric/`, and under
`audit/10-release-17e8aa9/probes/`: `outputs/{date,asserts,private-constructor,construct-interface,generic-default-outer,generics,generic-literal,generic-constructor}/`,
`outputs/generic-consumer-{typescript,dart}.json`, `controls/{predicate-control,generic-named-control,constructor-explicit-control,public-constructor-control}/`,
`controls/extra-results.json`, and the scripts `generic-proofs.ts`, `final-analyzers.py`, `runtime-probes.py` (to read,
not to run in place). Turn them into tests and fixtures under `test/` or `def_files/synthetic/`; never modify `/audit/`.
Code: `src/engine/emitter/packagejs/types.ts` (`CORE_TYPES`, `host`, `promiseSupport`, `reference`, `padTypeArguments`,
`withSubstitution`, `irAdmitsNull`), `src/engine/emitter/packagejs/support.ts` and `index.ts` (the shared support
library and its re-exports), `src/engine/emitter/packagejs/library.ts` (`support`, name allocation),
`src/engine/emitter/packagejs/program.ts` (`sdkAugmentation`), `src/engine/emitter/packagejs/declarations.ts`
(`emitClass`, `inheritedConstructors`, `emitInterface`, `propertyBag`, the augmentation extensions),
`src/engine/parser/type/typeOperator.ts` (`handleTypePredicate`), `src/engine/parser/type/thisType.ts`,
`src/engine/parser/type/typeLiterals.ts` (hoisting), `src/engine/semantic/shape.ts` (canonical shape identity).
Runtime probe: `def_files/synthetic/runtime/` and `test/dart/dart-gate.test.ts`. Pinned behaviour that changes on
purpose: `test/decl/global-merge.test.ts` ("lib types that lower to no SDK type…", for `Date` only),
`test/type/tier-a.test.ts` (`Date | null`; "drops type arguments on a generic owner"),
`test/type/normalisation.test.ts` (`Date` cases).

## Outcome

A binding's types say what the JavaScript really does. A TypeScript `Date` is a JavaScript `Date` in Dart (`JSDate`),
with explicit conversion to and from `DateTime`, instead of a `DateTime` that compiles and then yields `NaN` and wrong
objects. Classes that TypeScript forbids constructing cannot be constructed from Dart, constructor-only interfaces say
what was dropped, and assertion functions return `void`. Generic signatures keep their type arguments: defaults,
inherited constructors, nullable aliases, inline object types and `this` all carry the real types, so Dart rejects the
calls TypeScript rejects and accepts the ones it accepts.

All nine findings were reproduced by the planner on `4b233e6` (2026-11-23) with one input: `Date` → `DateTime`;
`f<T>(x: Pair<String, T>)`; `Maybe accept(Maybe x)`; hoisted `{value: T}` with `typedef T = dynamic` and `Box<T>`
aliased to `g`'s parameter shape; `external bool JS$assert(dynamic x)`; `Child(T value)`; `Private` with an implicit
public constructor; `external Gen clone()`; `@anonymous abstract class Constructable {}`.

## Phase A: runtime fidelity (stop and report at its end)

| ID | Item |
|----|------|
| HG4-1 | **JavaScript `Date`** (HD-02, HD-24; CA-01, DAR-012). Exactly per HD-24: the class `JSDate`, its four members, the `JSDateToDateTime` extension with `toDateTime({bool isUtc = false})` and its `StateError` on an invalid date, emitted once per program by the support mechanism `Promise` uses (shared support library for multi-library output, re-exported with `show`; inline and collision-free for one library). The shared support library stays one fixed text. Every reference to the default-lib `Date` lowers to it: plain, nullable, in lists, unions, generics and typedef targets. `Date` leaves the `DateTime` mapping; `DateTime` stays reserved (the extension returns it). Before closing, enumerate every site that could still produce `DateTime` for `Date` (P6: grep `DateTime` and `"Date"` over `src/`). The value side (`DateConstructor`, `typeof Date`, `declare var Date`) is not in scope: report what it emits today and after. |
| HG4-2 | **`Date` augmentation** (HD-24, HD-23; `RS-19`). `interface Date { … }` in a script file or `declare global` becomes `extension DateAugment on JSDate` (or its allocated name) under HD-23's rules: getters, setters (not `readonly`), methods through `js_util`; constructor and static members each `AUGMENTATION_MEMBER_UNSUPPORTED`; several augmenting files give one extension (HD-06 ownership); references in the augmenting file keep `JSDate`. `Promise` and `Math` stay as they are (the pinned test keeps them). |
| HG4-3 | **No forbidden construction** (CA-16, DAR-020). A class whose source constructors are all `private` or `protected` gets no public Dart constructor: Dart code calling `Private()` must fail analysis, while instances obtained from other APIs still bind and subclasses declared in TypeScript (`protected constructor`) still compile in Dart. The mechanism is yours (an `abstract` class is the audit's suggestion; a private named constructor breaks subclasses in other libraries): choose and justify. P6: inherited private/protected constructors (a subclass with no constructor of its own inherits them) and the interaction with E-35's rule for non-constructable types. |
| HG4-4 | **Construct signatures on type-only interfaces** (HD-11; CA-31). Exactly per HD-11: an explicit unsupported diagnostic (a named code, counted in the default output and itemized with `-lv`) for each such interface, and no `@anonymous` on it. Value-backed construct signatures (`declare var X: { new(): X }`, merged as today) are unchanged. P6: list every other reason an interface is marked `@anonymous` while it has members the property bag drops (call signatures, index signatures): report them; fix only construct signatures. |
| HG4-5 | **Assertion signatures** (DAR-015). `asserts x is T`, `asserts x` and `asserts this is T` return `void`; type guards (`x is T`, `this is T`) stay `bool`. P6: functions, methods, function types, call signatures and overloads. |
| HG4-6 | **Phase A runtime probe and tests** (P5, D-14). Extend `def_files/synthetic/runtime/` (or add a probe beside it wired into `test/dart/dart-gate.test.ts`) so dart2js proves: a JS-created `Date` read as `JSDate` (`getTime`, `toISOString`, `toDateTime` equal to the expected instant, local and UTC); `JSDate.fromDateTime` passed to JavaScript, checked there with `instanceof Date` and its time value; a `JSDate` constructed in Dart; the invalid-date `StateError`; an augmented `Date` member read and called; an assertion function returning normally and throwing; `Private` reached through a factory function. Negative analyzer checks (consumer Dart files that must **fail** analysis, with the expected error code): `Private()`, using `JSDate` where `DateTime` is expected, using an assertion's result as `bool`. Unit tests: every lowering listed in HG4-1 (including single- and multi-library output, with a user's own top-level `JSDate` in the library: collision-free); CA-01's trigger; HG4-2 (one file, two files, `readonly`, a static → diagnostic); HG4-3 (private, protected, protected with a subclass, inherited); HG4-4 (CA-31's `Constructable`, the S5 fixture's `Registry`); HG4-5 (each form). Watch: a differential edit that adds a `Date` use to a file in a program that already uses support, and one that removes the last one. |

**Phase A report:** the usual format, plus every Dart change: snapshots, analyzer baseline (`test/dart/baseline.json`),
conformance ledger, h3 golden, S5 fixture, Leaflet, three.js (`--js-root THREE`), the shared support library: counted
per corpus and per kind of change, each kind explained by its finding or HD. **h3 output must be byte-identical.**
Expected: Leaflet's `loaded` becomes `JSDate?`, the S5 fixture's `Registry` and the probe's `Constructable` lose
`@anonymous`, and every shared support library gains `JSDate`; anything else is reported and explained. Then stop.

## Phase B: generic type environments

One defect class: **a signature rendered outside the type-parameter environment it was declared in.** Before closing
Phase B, enumerate every site of that class (P6), at least: use-site default arguments, inherited constructors, the
inherited-member and override chain (D-24), alias public names (`typedef B<T> = A<T>`, HD-18), augmentation extensions
(HD-23), hoisted object literals, `this`. List each site in the report with its status (fixed here, already correct
with the test that shows it, or out of scope with the brief it belongs to).

| ID | Item |
|----|------|
| HG4-7 | **Defaults in the target's environment** (DAR-009). A missing type argument takes the target's default with the earlier arguments substituted in the target's environment: `Pair<string>` with `Pair<T, U = T>` is `Pair<String, String>`, whatever type parameters the caller has. Chained defaults (`<A, B = A, C = B[]>`), defaults that name outer types, and a default that refers to the caller's own parameter name by coincidence. The zero-argument raw generic stays as it is (intentional, per the audit). |
| HG4-8 | **Inherited constructors substitute** (DAR-021). A subclass that inherits its constructor gets the superclass parameters with the heritage arguments substituted: `Child extends Base<string>` gives `Child(String value)`; through two levels (`C extends B<number>`, `B<T> extends A<T[]>`), with defaults, optional and rest parameters. No unresolved-parameter typedef may appear. |
| HG4-9 | **Nullable generic aliases keep their arguments** (DAR-010). `Maybe<string>` with `type Maybe<T> = T \| null` stays `Maybe<String>` at use sites (no redundant `?`). Aliases that are `dynamic`-like keep dropping their arguments as D-23 requires: tell the two apart by what the alias is, not by whether it admits null, and test both (D-23's two crash shapes must stay unemitted). |
| HG4-10 | **Hoisted object literals keep enclosing type parameters** (DAR-011). An inline object type that uses an enclosing type parameter hoists to a generic declaration parameterized by the free type parameters it uses, and each use passes them: `f<T>(x: {value: T})` gives a hoisted `…<T>` used as `…<T>`. Canonical shape identity becomes binder-sensitive, so `{value: T}` under `f<T>` and `type Box<T> = {value: T}` are not the same unbound shape; alpha-equivalent shapes may still share one declaration if the type arguments are passed correctly. Nested literals, literals inside method signatures of a generic class (class and method parameters both free), and no `typedef T = dynamic` for a lexical parameter. The anonymous-FQN collision of distinct literals is `CA-25` (HG-6): don't fix it here, report what you see. |
| HG4-11 | **`this` in a generic owner** (CA-26). `this` in a generic class or interface is the owner with its own type parameters (`Gen<T> clone()`); in an augmentation extension, the extended type with its arguments (`List<T>`); in a member a subclass inherits or overrides (D-24), what the override machinery requires to stay provable: report what you chose. Update `thisType.ts`'s stale docblock (it cites E-03 as unfixed) and the tier-a test that locks the raw type. |
| HG4-12 | **Phase B tests.** Each finding's minimal trigger with a Dart **consumer** file analyzed by the Dart gate, positive and negative, as the audit did (`generic-consumer-dart.json`): `f<num>(Pair<String, String>(…))` accepted; `accept(42)` rejected; `Box<String>(value: 42)` rejected; `Child(42)` rejected and `Child('a')` accepted; `Gen<int>().clone()` typed `Gen<int>`. Plus the variants named in HG4-7 to HG4-11, and the P6 site list's tests. |

## Both phases

| ID | Item |
|----|------|
| HG4-13 | **Docs.** `README.md`: the JavaScript `Date` (`JSDate`, converting both ways, the invalid-date error, augmenting `Date`) and the list of departures from js_facade_gen (D-31); constructors that cannot be called from Dart; assertion functions. `docs/architecture.md` where a component's responsibility changed. `docs/process.md` → Verification counts. Conformance ledger and analyzer baseline (D-27) only deliberately, each change explained. Propose `CHANGELOG.md` lines, including every user-visible output change, and a line for the `0.5.0` upgrade notes (`DateTime` → `JSDate`, for `CA-24` in HG-8). |

## Allowed dependencies

None new.

## Non-goals (binding)

- The full ES `Date` surface, `Date` value-side bindings (`DateConstructor`, `typeof Date`), and `Promise` augmentation
  (`RS-19`'s other half): not this brief. Report what you see.
- Name legality after allocation, including the `JS$` prefix on augmentation extensions (`RS-19`), parameter keywords
  and hoisted-static names (`CA-04`, `CA-05`, `CA-25`, `DAR-005`–`DAR-008`): HG-6. Text and URI legality (`CA-11`,
  `CA-12`, `CA-32`, `DAR-013`, `T-11`): HG-5. Watch state, including the single-library → shared-support transition
  (`DAR-017`) and `CA-02`: HG-7. Note anything you see in Proposals.
- `L1` (checker-evaluated utility types) and any change to `browserTypes.ts` (D-22).
- No new decisions: if HD-24 or HD-11 proves unworkable (for example the non-external factory), take HD-24's stated
  fallback where it gives one, otherwise stop that item and report with evidence. No edits to `docs/decisions.md`,
  `docs/decisions-log.md`, `docs/hardening/decisions*.md`, `docs/hardening/findings.md`, `docs/issues.md`,
  `CHANGELOG.md`. No git operations.

## Acceptance

1. The gate in `docs/process.md` passes after each phase (`tsc`, `pnpm test`, S2–S5, `test:dart`, `test:incremental`,
   `test:e2e`, `pnpm build`); `pnpm test:stress` passes once at the end of Phase B.
2. Every HG4-6 and HG4-12 test exists and passes; a representative trigger per finding is shown failing on
   `refactor/orchestration` (via a temporary copy, not git operations in the worktree).
3. The runtime probe passes under dart2js and covers every HG4-6 case; the negative consumer files fail analysis with
   the expected codes.
4. Every changed snapshot, baseline, ledger or golden hunk is accounted for by kind and count; h3 is byte-identical; the
   analyzer census stays at 0 errors / 0 warnings on every gated corpus.
5. The P6 site lists (HG4-1, HG4-3, HG4-4, HG4-5, Phase B) are in the reports.
6. By hand from the built CLI, quoted in the report: CA-01's trigger (`JSDate` in the signature and the support text);
   a two-file run (the shared support library and the `show` line); `interface Date { shifted(): Date }` (the
   extension); `Private`; `Constructable` and its diagnostic in the default output; `assert`; and (Phase B) the
   combined trigger file of the five generic findings.

## Planner rulings

**Phase A review (2026-11-23).** Planner reran `tsc` (clean), `pnpm test` (566/15) and `pnpm test:dart` (6/6) in the
worktree: they match the report. Read the source diff (8 files, +261/−68), the `JSDate` text against HD-24, the
predicate change and `constructorPlan`; checked the probe's expected output and the negative consumer files.
- Accepted: HG4-1 to HG4-6 as built. `class JSDate` (not `abstract`) is right: it has a public external factory.
- Deviation 1 (`StateError` reserved like `DateTime`) accepted: the extension's body must not be captured by a user
  name; no corpus declares one.
- Deviation 2 (`SupportDeclaration.companions`) accepted: the allocator has to keep `JSDateToDateTime` free.
- Deviation 3 (inherited construct signatures also reported and not `@anonymous`) accepted: the same defect class (P6).
- Deviation 4 (`@JS(<path>)` instead of `@JS()` on constructor-only interfaces) accepted, and it is the brief's miss:
  without `@anonymous`, dart2js's native-name rule applies, so the brief's "drop `@anonymous`" alone would break
  programs whose interface shares a native class name. Binding the path keeps `--js-root` effective and reports
  `NATIVE_NAME_CONFLICT`. The path is never dereferenced: the class has no constructor or statics.
- Deviations 5–6 accepted (doc line on unconstructable classes, error wording, counts after the corpus grew to 1,704).
- The read-only `git diff --stat` before the implementer noticed the no-git rule: no effect, noted.
- Issue "a JS array typed `List<X>` is `JSArray<dynamic>` under dart2js" (a typed closure over it throws): real, not
  HG-4's, existing for every `List<T>` from JavaScript; registered as a risk at merge (`RS-20`, beside `RS-15`).
- Stale corpus counts in `CLAUDE.md` and the roadmap: `CA-21`, HG-8.
- Proposals: `extends Date` → `extends JSDate` (heritage, today `HERITAGE_DROPPED`) recorded for a later brief;
  `companions` for `PromiseToFuture` goes to HG-6 (name allocation).
- Planner findings: none at blocker or should-fix grade.
- Phase B: a fresh implementer (the Phase A agent is past the 300–400k guideline and Phase B is a different defect
  class), from the checkpoint commit.

**Phase B review (2026-11-23).** Planner reran `tsc` (clean), `pnpm test` (618/16) and `pnpm test:dart` (7/7); read
the source diff (5 files, +258/−64) and reproduced the leftovers below from the built CLI.
- Accepted: HG4-7 to HG4-12 as built, with the P6 site list as reported. The `this` choice for D-24 (`Owner<own
  params>`, substituted like any type; overrides proved by `reachesSupertype`) accepted.
- Deviations 1–4 accepted (bounds carried with hoisted parameters, parameters used only by `keyof` not passed, the
  globals fixture gaining `self(): this`, corpus count 1,712). The read-only `git diff --stat` slip: noted, no effect.
- The brief was wrong that `shape.ts` needed binder-sensitive identity: `typeParams` were already in the key; corrected
  here.
- "No corpus instance" of a generic construct signature merged into a class: verified. three.js's 20 `new<T>`
  signatures sit on `declare const X: { new<T>(…) }` with a type-alias companion, which Phase A reports as
  `CONSTRUCT_SIGNATURE_UNSUPPORTED`.
- New defects, registered at merge as PLN rows: `PLN-001` an overriding method's own type parameters were unbound in
  the overridden signature (fixed here); `PLN-002` an alias's right-hand side read in the caller's scope (fixed here);
  `PLN-003` a nullable function alias drops `| null` (`type Cb<T> = ((x: T) => void) | null` → non-nullable typedef;
  base behaviour, no gated-corpus instance); `PLN-004` a generic construct signature merged into a class gives
  `external Foo(U x)` plus `typedef U = dynamic` labelled "Unresolved TypeScript reference" (base behaviour, no corpus
  instance); `PLN-005` a non-generic override of a generic method is an analyzer `invalid_override` (base behaviour;
  override arity, `DAR-006`'s class: HG-6).
- Risks, registered at merge: `RS-20` a JS array typed `List<X>` is `JSArray<dynamic>` under dart2js, so a typed
  closure over it throws (Phase A); `RS-21` a `this`-typed result of an `Array<T>` augmentation is now a `List<T>.from`
  copy (HD-23's typed-list conversion), so identity is lost where it was an untyped `List<dynamic>` before.
- Planner findings: none at blocker grade; `PLN-003` and `PLN-004` are should-fix (same defect classes as DAR-010 and
  HG4-8, P6), proposed to the user as fix1.

## History

- Phase A done 2026-11-23 (implementer report; checkpoint commit on `hg-4`): `JSDate` (HD-24), `Date` augmentation,
  no forbidden construction (`abstract`), `CONSTRUCT_SIGNATURE_UNSUPPORTED`, assertions → `void`. Gate: suite 566/15,
  S2 2/2, S3 2/2, S4 54/54, S5 3/3, Dart 6/6, incremental 10/10, e2e 3/3, build, stress 1,704 files. h3 byte-identical;
  Leaflet `loaded` → `JSDate?` and gains `dartify_support.dart`; 35 `CONSTRUCT_SIGNATURE_UNSUPPORTED` (Leaflet 2,
  S5 1, synthetic 2, three.js 30).
- Phase B done 2026-11-23 (fresh implementer; checkpoint commit on `hg-4`): defaults in the target environment,
  inherited constructors substituted, nullable generic aliases keep arguments, generic hoisted literals, `this` with type
  arguments; two more sites of the class fixed (`PLN-001`, `PLN-002`). Gate: suite 618/16, S2 2/2, S3 2/2, S4 54/54,
  S5 3/3, Dart 7/7, incremental 10/10, e2e 3/3, build, stress 1,712 files, coverage 90.57 % lines. h3, S5 and the 90
  conformance cases byte-identical; Leaflet 31 lines, three.js 26 files (95 `this` lines, hoisted generics, 28 lines
  of unresolved `typedef … = dynamic` gone).
- fix1 ([brief](HG-4-fix1.md), HD-25) done 2026-11-23: nullable function aliases keep `?` (`PLN-003`), generic construct
  signatures map through the return type (`PLN-004`).
- Approved by the user and merged 2026-11-23 (`/d3-merge HG-4`); registers updated in the merge commit.
