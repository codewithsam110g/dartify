# Hardening decisions (full log)

Append-only, in the entry format of [../decisions-log.md](../decisions-log.md). What is in force is listed in
[decisions.md](decisions.md). Where an HD changes a `D-NN`, its **Supersedes** line names it and that entry's Status
line in the main log points here.

**History of this file.** HD-01–HD-23 were moved here unchanged from the one-table `decisions.md` at the D3 2.0.0
upgrade (2026-11-23); their reasons are written into the Decision line. HD-02–HD-12 were agreed with the user at the
intake of the `17e8aa9` release audits (2026-11-05). Each governs the findings named in it; the brief that fixes them
implements the decision and may not reopen it without a superseding HD.

---

### HD-01: Where the gate's records live
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** The gate keeps its own decisions, register and briefs in `docs/hardening/`; the baseline commit is recorded in names, not as a git tag. Imported audits keep **documents only**: reproducers, probes, evidence scripts and logs of the two `17e8aa9` audits were untracked at D3 adoption and stay in the git-ignored `/audit/` (and in git history up to `c46a128`); each HG fix turns its reproducer into a test.

### HD-02: TS Date binds to a generated JS-interop Date class
- **Status:** Refined by HD-24
- **Scope:** area: types
- **Date:** 2026-11-05
- **Decision:** **TS `Date` binds to a generated JS-interop class for the JavaScript `Date`** (core members such as `getTime()`, `toISOString()`, plus `toDateTime()` and a `fromDateTime()` factory), never to Dart `DateTime` (`CA-01` = `DAR-012`). js_facade_gen maps `'Date': 'DateTime'` (`lib/dart_libraries_for_browser_types.ts:955`), which only worked under Dartium's automatic `dart:js` conversion; `package:js` under dart2js has never converted `Date` (dart-lang/sdk #14443, #25886, #28329), and `dart:js_interop` forbids `DateTime` in external signatures, so the same shape carries to v2. A deliberate departure from js_facade_gen under D-31, recorded in the conformance ledger if a case covers it. The class name and member set are settled in the HG-4 brief.
- **Ref:** D-31, [findings](findings.md)

### HD-03: Syntax errors are errors (per-file write)
- **Status:** Superseded by HD-13
- **Scope:** area: history
- **Date:** 2026-11-05
- **Decision:** (the per-file write clause conflicted with the all-or-nothing write rule of task 4.11). **TypeScript syntax errors in an input file are errors** (`DAR-001`, `CA-10`): each is reported with `file:line`, **no output is written for that file** (other files still emit), and the run **exits 1** — the same contract `transpileFromString` already has. Error recovery never produces bindings.
- **Ref:** D-09

### HD-04: Explicit inputs must be readable declaration files
- **Status:** Accepted
- **Scope:** area: CLI
- **Date:** 2026-11-05
- **Decision:** **Every explicit input must be a readable declaration file** (`DAR-002`, `CA-14`): a missing, unreadable or directory `-d` path is a named error and the run exits 1, even when other inputs are fine. `.d.mts` and `.d.cts` are accepted as declaration inputs.
- **Ref:** D-08, D-09

### HD-05: Ambient declare module bindings
- **Status:** Refined by HD-20
- **Scope:** area: exports
- **Date:** 2026-11-05
- **Decision:** **Ambient `declare module "<specifier>"` bindings** (`CA-06`): `--js-root` applies to them as it does to module files. Without a root, a specifier that is not a valid JavaScript property path gets an explicit diagnostic and is **never** emitted as an `@JS("<specifier>.<name>")` path (which crashes dart2js).
- **Ref:** D-09

### HD-06: Global declarations merged across files
- **Status:** Accepted
- **Scope:** area: globals
- **Date:** 2026-11-05
- **Decision:** **Global declarations merged across files are supported** (`CA-07`): the linker merges them into one class (D-12), owned by the first declaring file in the deterministic input order; other files import it. No partial duplicate classes and no `dynamic` use sites.
- **Ref:** D-12

### HD-07: CLI compatibility with js_facade_gen is best effort
- **Status:** Refined by HD-14
- **Scope:** area: CLI
- **Date:** 2026-11-05
- **Decision:** **Command-line compatibility with js_facade_gen is best effort, decided by the planner** (`CA-30`), per D-31: accept the common invocation shapes (positional input files, `--destination` as an alias of `-o`); reject unknown flags; js_facade_gen flags dartify does not implement fail with a clear message naming the replacement where one exists — never silently accepted.
- **Ref:** D-31

### HD-08: CI pins the Dart SDK of the analyzer baseline
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **CI pins the exact Dart SDK the analyzer baseline was taken with** (`CA-17`); the SDK and `test/dart/baseline.json` are bumped together in one change.
- **Ref:** D-14

### HD-09: Watch latency claims corrected to measured numbers
- **Status:** Accepted
- **Scope:** area: docs and tools
- **Date:** 2026-11-05
- **Decision:** **Watch latency claims are corrected to measured numbers** (`CA-27`), including the worst measured cases (Leaflet leaf ~205 ms, three.js core ~909 ms); no performance work before `1.0.0`. `pnpm bench` stays the source of the numbers.

### HD-10: A committed validator for browserTypes.ts
- **Status:** Refined by HD-29
- **Scope:** area: docs and tools
- **Date:** 2026-11-05
- **Decision:** **`browserTypes.ts` gets a committed validator** in `tools/` that checks every entry against the Dart SDK (`CA-29`); a generator is added if the original port can be reconstructed. *Refines D-22* ("regenerate and re-validate" now names the tool).
- **Supersedes:** D-22 (refines it; the reason is in the Decision line above)
- **Ref:** D-22

### HD-11: Construct signatures on type-only interfaces
- **Status:** Accepted
- **Scope:** area: types
- **Date:** 2026-11-05
- **Decision:** **Construct signatures on type-only interfaces** (`CA-31`) get an explicit unsupported diagnostic, and such an interface is no longer marked `@anonymous`.
- **Ref:** D-09

### HD-12: Dependency advisories
- **Status:** Accepted
- **Scope:** area: CI and dependencies
- **Date:** 2026-11-05
- **Decision:** **Dependency advisories** (`CA-19`, `CA-20`): upgrade to patched versions first, then `pnpm.overrides` for transitive ones; any advisory left is recorded with its reason and reach.

### HD-13: Syntax errors follow the all-or-nothing write rule
- **Status:** Refined by HD-16
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Supersedes HD-03. Syntax errors follow the all-or-nothing write rule** (`DAR-001`, `CA-10`): TypeScript **syntactic** diagnostics of every file dartify parses for symbols (inputs and the dependency files it generates from) are generation failures — each reported with `file:line:column` and its `TSnnnn` code, **nothing is written**, and the run exits 1, exactly like every other generation failure (task 4.11, `src/transpiler.ts` `transpile()`; watch mode already writes nothing on failure). Recovery output never reaches disk. Type-check (semantic) diagnostics stay non-fatal: unresolved names degrade to named typedefs (D-10) and are reported by the link report.
- **Supersedes:** HD-03 (supersedes it; the reason is in the Decision line above)
- **Ref:** D-09, D-10

### HD-14: js_facade_gen invocation mapping
- **Status:** Refined by HD-15
- **Scope:** area: CLI
- **Date:** 2026-11-05
- **Decision:** **js_facade_gen invocation mapping** (the planner's choice under HD-07, `CA-30`): positional arguments are input files/globs, equivalent to `-d`; `--destination` is an alias of `-o`; `--base-path` overrides the input root that output paths are relative to (every input must lie under it, else an error); with positional inputs and no `-o`/`--destination`, a run that yields exactly one library prints it to stdout (logs to stderr), as js_facade_gen's basic usage did, and a multi-library result is an error asking for `--destination`. `--skip-formatting` is accepted as a no-op (dartify never runs a formatter). `--generate-html`, `--rename-conflicting-types`, `--explicit-static` and `--trust-js-types` exit 1 with a message stating what dartify does instead. Unknown flags are rejected (`yargs` strict mode). Without positional inputs, today's behaviour (`-o` default `./dart_out`) is unchanged.
- **Supersedes:** HD-07 (refines it; the reason is in the Decision line above)
- **Ref:** D-31

### HD-15: CLI details settled in HG-2
- **Status:** Accepted
- **Scope:** area: CLI
- **Date:** 2026-11-06
- **Decision:** **Refines HD-14: CLI details settled in HG-2** (agreed 2026-11-06). `--watch` in stdout mode (positional inputs, no `-o`/`--destination`) is a usage error asking for `-o`/`--destination`: a rebuild loop cannot print one library, and silently writing `./dart_out` would hide where output went. Giving the output directory (`-o`/`--output`/`--destination`) or `--base-path` more than once is a usage error, not a silent pick. A leading `!` makes an argument a negation glob, so `-d "**/*.d.ts" -d "!x.d.ts"` works. Each refused js_facade_gen flag's one-line message states what dartify does, read off the code (`src/cliOptions.ts`). Other output collisions among `.d.ts`/`.d.mts`/`.d.cts` inputs stay errors (HD-04); the `.d.mts`+`.d.cts`-without-`.d.ts` case is tracked as risk `RS-01` in [../issues.md](../issues.md).
- **Supersedes:** HD-14 (refines it; the reason is in the Decision line above)
- **Ref:** HD-04, HD-14

### HD-16: Scope and reporting of syntax failures
- **Status:** Accepted
- **Scope:** area: generation
- **Date:** 2026-11-06
- **Decision:** **Refines HD-13: scope and reporting of syntax failures** (agreed 2026-11-06). Dependency declaration files dartify generates from, including typings under `node_modules`, are in scope: a syntax error there fails the run like one in an input. Accepted trade-off: typings written in syntax newer than the TypeScript bundled with ts-morph stop the run where they were silently accepted before (risk `RS-02`, mitigated by keeping ts-morph current; h3-js, leaflet and three parse cleanly). A failing build prints every failure (`TranspileException.diagnostics` carries them all) and only the failures: its link and emission counts describe a recovered program, so they are not printed, in one-shot and watch mode alike.
- **Supersedes:** HD-13 (refines it; the reason is in the Decision line above)
- **Ref:** HD-13, D-10

### HD-17: Runtime dispatch follows module exports
- **Status:** Refined by HD-21
- **Scope:** area: exports
- **Date:** 2026-11-06
- **Decision:** **Runtime dispatch follows module exports** (`DAR-003`; agreed 2026-11-06 at the HG-3 brief). With a root — `--js-root R`, or `export as namespace R` (UMD) — a value's JavaScript path is `R.` plus the property path under which an **input file** exports it, following the export graph: `export *`, `export { a as b }` with or without `from`, a declaration imported and then exported (`import { A } from "./a"; export { A }`), `export { default as X }`, and `export * as ns` (which adds `ns.` to the path). A default export of the input file itself binds `R.default`. `export = x` makes `x` the root itself: a namespace merged with `x` binds its members as `R.member`, not `R.x.member` (the lodash shape a naive fix gets wrong). A value reachable by several routes takes the first in a deterministic order (they all denote one JavaScript object). Several input files: their exports are combined, and two different values at one path are a counted diagnostic. A value with **no runtime export route** from an input (an internal class) keeps `R.<local name>` with a counted diagnostic — not dropped, because dropping it would also remove a type other declarations use. **Without a root, nothing changes**: module declarations bind bare globals, as in js_facade_gen (D-31). Why: three.js re-exports 162 default exports by name (`export { default as ConstNode } from "./ConstNode.js"`), so the naive "`export default` → `R.default`" fix would break it; the path must be the name the entry exports. Proof is runtime, not analyzer (D-14): the runtime probe grows these cases.
- **Ref:** D-09, D-14, D-31

### HD-18: Dart public names follow the TypeScript export names
- **Status:** Accepted
- **Scope:** area: exports
- **Date:** 2026-11-06
- **Decision:** **Public names in Dart follow the TypeScript export names** (`CA-03`, `DAR-004`; agreed 2026-11-06). Dart cannot rename on export, so: a declaration exported **only** under an alias (`declare function hidden(): void; export { hidden as publicName }`) is emitted directly as `publicName` — no typedef needed. An **additional** public name is a `typedef B<T> = A<T>;` (type parameters and bounds kept) for classes, interfaces, enums and type aliases — Dart 3 allows constructors and static members through a class typedef — and, for functions and variables, a second `external` binding with the correct `@JS` path (no tear-off of an external function: tear-offs are fragile with `package:js` interop). Named re-exports resolve through barrel chains (`export { A } from "./b"` where `b` only `export *`s `a`) and through import-then-export to the real declaration. `export { default as X }` gives `X`; a bare `default` export name keeps the local declaration name (Dart has no `default` identifier). Consumers of a barrel see the TypeScript public names, not the internal ones.
- **Ref:** D-09, D-11, D-31

### HD-19: export * as ns points to the Dart import-as idiom
- **Status:** Accepted
- **Scope:** area: exports
- **Date:** 2026-11-06
- **Decision:** **`export * as ns from "./m"` points to Dart's own idiom** (`CA-03`, `DAR-004`; agreed 2026-11-06). In Dart the namespace is written by the consumer: `import 'm.dart' as ns;` gives exactly `ns.foo()` **and** `ns.Widget` with full types. A generated forwarding class was rejected: it could carry functions and variables but never types (Dart has no nested types), so users would get `ns.foo()` from the barrel yet still have to import `m.dart` to write `ns.Widget` — half an API, and inconsistent. So: the barrel does not re-export `ns`; it carries the comment `// export * as ns from './m': import 'm.dart' as ns;`; `m.dart` is **always emitted**, even when `ns` is its only route (today it can go missing); a counted diagnostic gives the same import line; dispatch stays correct (`R.ns.<name>` under a root, HD-17).
- **Ref:** D-09, HD-17

### HD-20: What an ambient module without a root binds
- **Status:** Accepted
- **Scope:** area: exports
- **Date:** 2026-11-06
- **Decision:** **Refines HD-05: what an ambient module without a root binds** (`CA-06`; agreed 2026-11-06). HD-05 forbids an invalid `@JS` path but did not say what to emit instead. For `declare module "<specifier>" { … }`: with `--js-root`, the same export-following rule as module files (HD-17). Without a root and with a specifier that **is** a valid JavaScript property path (e.g. `h3`), keep `<specifier>.<name>` as today — h3 depends on it. Without a root and with a specifier that is **not** one (`@scope/pkg`, `pkg/sub`, `my-lib`), bind the module's values as **bare globals**, exactly as module files without a root already do, plus a counted diagnostic suggesting `--js-root`: bindings that compile and are consistent with module files. The alternative, skipping those values, was rejected: it loses bindings for no gain.
- **Supersedes:** HD-05 (refines it; the reason is in the Decision line above)
- **Ref:** HD-05, HD-17, D-31

### HD-21: EXPORT_ROUTE_MISSING once per Dart library
- **Status:** Accepted
- **Scope:** area: exports
- **Date:** 2026-11-06
- **Decision:** **Refines HD-17: `EXPORT_ROUTE_MISSING` is reported once per Dart library** (agreed 2026-11-06 at the HG-3 Phase A review). One diagnostic per library names every declaration in it that no input exports at runtime (each still binds `R.<local name>`), instead of one diagnostic per declaration. Why: under `--js-root THREE`, `Three.Core.d.ts` leaves 740 declarations unexported (610 in `nodes/`, which only the WebGPU entry exports); per-declaration reporting made `-lv` 740 lines long without telling the user more. Nothing is hidden: every name is still listed, and the default output's `Emission:` count stays a count of diagnostics.
- **Supersedes:** HD-17 (refines it; the reason is in the Decision line above)
- **Ref:** HD-17, D-09

### HD-22: Augmenting a lib type becomes a typed extension on the SDK type
- **Status:** Refined by HD-23
- **Scope:** area: globals
- **Date:** 2026-11-06
- **Decision:** **Augmenting a browser/lib type becomes a typed Dart extension on the SDK type** (issue `I-01`, found in HG-3 Phase A; agreed 2026-11-06). When a global declaration merges with a TypeScript default-lib declaration that dartify maps to a Dart SDK type (`browserTypes.ts`, D-22) — `interface Window { myProp: string }` in a script file or in `declare global { … }` — dartify no longer emits a standalone anonymous class of that name (which silently shadowed `dart:html`'s `Window` in that library). It emits an extension on the SDK type in the declaring library, e.g. `extension WindowAugment on Window { String get myProp => js_util.getProperty(this, 'myProp'); … }`: getters via `js_util.getProperty`, setters via `js_util.setProperty` (not for `readonly`), methods via `js_util.callMethod`, with the same type lowering and degradations as every other member (D-10), and the extension name allocated collision-free. Users keep the SDK type and get typed access to their additions. A member Dart cannot express this way (call, construct or index signatures, statics) gets a counted diagnostic. Augmentations from several files follow HD-06's ownership (one extension, owned by the first declaring file). A lib type with **no** SDK mapping is not covered here: it follows HD-06 and the implementer reports what happens. Proof is runtime (D-14): the dart2js probe reads, writes and calls an augmented member.
- **Ref:** HD-06, D-09, D-10, D-14, D-22

### HD-23: Every lib type mapped to a Dart SDK type is covered
- **Status:** Accepted
- **Scope:** area: globals
- **Date:** 2026-11-06
- **Decision:** **Refines HD-22: every lib type dartify maps to a Dart SDK type is covered** (agreed 2026-11-06 at the HG-3 Phase B review). HD-22's parenthetical "(`browserTypes.ts`, D-22)" was read literally, but dartify also maps core lib types in its type lowering (`Array`/`ReadonlyArray` → `List`, `String` → `String`, and the rest of the core table in `src/engine/emitter/packagejs/types.ts`). An augmentation of **any** lib type with a Dart SDK mapping, from either table, becomes an extension on that SDK type, and every reference keeps the SDK type: `interface Array<T> { myExt(): void }` gives `extension ArrayAugment<T> on List<T>` (type parameters and bounds kept; Dart supports generic extensions), and the user's `Array<string>` stays `List<String>`. It applies too when the same file also declares the lib type's value companion (`interface Window { … }` + `declare var Window: { … }`): the interface still becomes the extension, and the companion's members, which would be statics on the SDK type, each get `AUGMENTATION_MEMBER_UNSUPPORTED`. Augmented members typed with collections or other generics must work at runtime under dart2js, proven by the probe (a `js_util` read of a JS array as `List<String>` must not fail a cast). Lib types with **no** Dart mapping (`Math`, `HTMLElementTagNameMap`) are unchanged: one merged class holding only the project's members (risk `RS-14`).
- **Supersedes:** HD-22 (refines it; the reason is in the Decision line above)
- **Ref:** HD-22, D-10, D-14


### HD-24: The JavaScript Date binding is a generated `JSDate`
- **Status:** Accepted
- **Scope:** area: types
- **Date:** 2026-11-23
- **Decision:** **Refines HD-02: TS `Date` lowers to a generated `package:js` class `JSDate`** bound to the global `Date` (`@JS("Date")`), agreed 2026-11-23 for the HG-4 brief. Its text is fixed: `external factory JSDate(num millisecondsSinceEpoch)` (one required argument, because an optional or omitted one can reach JavaScript as `new Date(undefined)`, an Invalid Date); `factory JSDate.fromDateTime(DateTime value)` (millisecond precision; a static method instead if `package:js` rejects a non-external factory); `external num getTime()`; `external String toISOString()`; and an extension `JSDateToDateTime` with `DateTime toDateTime({bool isUtc = false})`, which throws a `StateError` naming the invalid date when `getTime()` is NaN. Nothing more: the rest of the ES `Date` surface is reached by converting to `DateTime`, or by the user augmenting `interface Date`. The name `JSDate` (not `Date`) follows `JSBigInt`, says at every use site that the value is a JavaScript object rather than a `DateTime`, matches `dart:js_interop`'s naming for v2, and avoids a user's own `Date`; the Dart 3.13 SDK declares no `Date` or `JSDate` and no native `Date` class (checked 2026-11-23). It is emitted once per program by the existing support mechanism (`E-40`, as `Promise`): in the shared support library for multi-library output, re-exported by every library that uses it, and inline with a collision-free name in single-library output; the shared support library stays one fixed text, whatever the libraries use. A user's augmentation of `interface Date` becomes `extension DateAugment on JSDate` under HD-23's rules (members through `js_util`; constructor and static members, the `DateConstructor` side, each get `AUGMENTATION_MEMBER_UNSUPPORTED`), which closes the `Date` half of `RS-19`. A departure from js_facade_gen (`DateTime`) under D-31: every `DateTime` in existing output becomes `JSDate`, which the `0.5.0` upgrade notes (`CA-24`) must state. Proof is runtime (D-14): the dart2js probe reads a JavaScript `Date`, converts both ways, checks `instanceof Date` in JavaScript, the invalid-date error and an augmented member.
- **Ref:** HD-02, HD-23, D-14, D-31

### HD-25: Type parameters of a construct signature
- **Status:** Accepted
- **Scope:** area: types
- **Date:** 2026-11-23
- **Decision:** **A construct signature's own type parameters map to the class's through its return type** (`PLN-004`, found in HG-4 Phase B; agreed 2026-11-23). Dart constructors cannot be generic, so when a construct signature that becomes a Dart constructor declares type parameters (`interface Foo<T>` + `declare var Foo: { new <U>(x: U): Foo<U> }`), each of its parameters that appears as a whole type argument of the return type, when the return type is the class itself, stands for the class's type parameter at that position (the first, if it appears at several): `new <U>(x: U): Foo<U>` becomes `Foo(T x)`. The class's own bound governs. A type parameter not fixed that way (absent from the return type, only nested inside an argument such as `Foo<U[]>`, or the return type is not the class) degrades to a named, documented typedef with a counted diagnostic (D-09, D-10), never the "Unresolved TypeScript reference" fallback, which misstates a lexical parameter as a missing type.
- **Ref:** D-09, D-10, HG-4

### HD-26: Keys package:js cannot express as an @JS path
- **Status:** Refined by HD-27
- **Scope:** area: types
- **Date:** 2026-11-23
- **Decision:** **A member whose JavaScript key `package:js` cannot express as an `@JS` path is bound through `js_util` with its exact key** (`PLN-006`, `PLN-007`, found in HG-5; agreed 2026-11-23), never through an `@JS` string. `package:js` reads `@JS("a.b")` as the nested path `o["a"]["b"]`, so a key containing a dot (`"a.b"`, numeric `1.5`) binds the wrong property silently; and dart2js crashes compiling a static or enum binding whose path has a segment that is not a JavaScript identifier (`E.light-blue`, `E.16`). Instance members with such a key move to a generated extension on the class, with `js_util` getters, setters (not `readonly`) and methods typed by the usual lowering and HD-23's runtime-safe list handling, as augmentation extensions already are (HD-22). Static members and enum members with such a key are top-level accessors that read the owner's JavaScript object (bound by its own valid `@JS` path) and then the exact key through `js_util`. Keys `package:js` can express keep today's `@JS` annotation, so existing output does not change. Proof is runtime (D-14): dart2js reads, writes and calls each form against a JavaScript object that has a decoy at the nested or misread path.
- **Ref:** HD-22, HD-23, D-09, D-14

### HD-27: Export routes package:js cannot express
- **Status:** Accepted
- **Scope:** area: types
- **Date:** 2026-11-23
- **Decision:** **Refines HD-26 to declarations: no generated `@JS` string holds a path segment that is not a JavaScript identifier** (`PLN-009`, found in HG-5 fix1; agreed 2026-11-23). Under a root, a top-level value, function or class whose export route (HD-17) has such a segment (`export { f as "simple-alias" }` → `Root.simple-alias`, which dart2js cannot compile) is reached through `js_util` from the longest valid prefix of its path, as HD-26 already reads an owner object: a function as a top-level function calling the property, a variable as a top-level getter and setter (not for `const`/`readonly`), a class through non-external factories that construct it (`callConstructor`) and its statics as HD-26 accessors; the class keeps a valid `@JS` annotation of its own for typing. Declarations whose route is expressible keep today's `@JS` path, so existing output does not change. Proof is runtime (D-14) under dart2js, bare and under `--js-root`.
- **Supersedes:** HD-26 (refines it; the reason is in the Decision line above)
- **Ref:** HD-17, HD-26, D-14

### HD-28: Names Dart reserves or decodes alike
- **Status:** Accepted
- **Scope:** area: names
- **Date:** 2026-12-13
- **Decision:** **Names Dart reserves or decodes alike** (`CA-04`, `CA-05`, `CA-25`, `PLN-008`, `PLN-012`; built in HG-6, agreed 2026-12-13):
  - A member whose Dart name would be its owner's name, an `Object` member (`hashCode`, `runtimeType`, `noSuchMethod`, or `toString` unless it is a valid override: one non-static method, no type parameters, a non-null `String` return, every parameter optional), or (for an instance member) `call` is bound as `JS$name` through the class's extension with `@JS("name")` (as keywords already are, E-30); a static or enum member is bound as a top-level `Owner_JS$name` accessor. Augmentations of platform types keep HD-23's reporting.
  - Two members of one type that bind the same JavaScript key (`a\u0062` and `"ab"`, `1e3` and `1_000`) collapse to one member: the first declaration is kept and `DUPLICATE_MEMBER_KEY` reports a dropped member whose type differs; separate declarations of one interface merge even when they spell a key differently.
  - A hoisted literal type keeps its readable scope path when that path decodes back to one scope; otherwise it appends `$` and the FNV-1a hash of the exact path so two scopes never share a name.
  - Generated `library` names may repeat (`a b.d.ts` and `a#b.d.ts` both emit `library a_b;`): Dart 3 accepts duplicate library names even when imported together, matching `js_facade_gen`.
- **Ref:** D-11, D-14, HD-23, HD-26, HG-6

### HD-29: Validated hand-maintained browserTypes.ts
- **Status:** Accepted
- **Scope:** area: docs and tools
- **Date:** 2026-12-13
- **Decision:** **Refines HD-10 (and D-22): `src/engine/emitter/packagejs/browserTypes.ts` stays a hand-maintained table validated against the installed Dart SDK by `tools/browserTypes.ts`** (`pnpm browser-types` and `pnpm test:dart`), agreed 2026-12-13. Reconstructing js_facade_gen's original table generator is not required; every SDK bump validates the table and removes or updates invalid entries (as HG-8 did for the five removed `dart:web_sql` entries, `PLN-013`).
- **Supersedes:** HD-10 (refines it; the reason is in the Decision line above)
- **Ref:** D-22, HD-08, HD-10, HG-8
