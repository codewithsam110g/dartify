# Changelog

All notable changes to this project will be documented in this file.

## [Unreleased]

### Added

- A typed library API with two entry points (D-40). `dart_bindgen` runs in Node
  and in browsers: `generate()` over a file system you supply (in memory with
  `createMemoryFileSystem`, or the disk), `linkPackage()` for other packages'
  typings (emitted when your inputs use them, D-45), `getStandardLibrary()`
  (TypeScript's lib files and version) and `formatReport()` (the text `-l` and
  `-lv` print). `dart_bindgen/node` adds `createNodeFileSystem`,
  `collectInputs` and `writeFiles`. Both entries are ESM only with TypeScript
  declarations, and importing them has no side effects. See README "Use as a
  library".

### Fixed

- The in-memory entry point dropped every diagnostic of the Dart backends, so a
  declaration the emitter could not write appeared in the output as an
  `// ERROR emitting` line while no error was reported (I-02). `generate()`
  returns every diagnostic.

### Changed

- The package's `main` is the library, no longer the command line; the
  `dart_bindgen` command is unchanged. The command line's one-shot mode now
  runs on the public library API; its output and the generated files are
  byte-identical to `1.1.1` apart from the generated-name change below
  (checked by `pnpm test:parity`).
- Generated Dart says `dart_bindgen` instead of `dartify` (D-42): the shared
  support library is `dart_bindgen_support.dart` (was `dartify_support.dart`),
  with its `library` line and import prefix, and a file whose name is not a
  Dart identifier gets `library dart_bindgen_<name>` (was `dartify_<name>`).
  Nothing else in the output changes. Regenerate into a clean folder, or delete
  the old `dartify_support.dart` after regenerating.

- The project's public name is `dart_bindgen` everywhere (D-38): the GitHub
  repository is now `codewithsam110g/dart_bindgen` (old `dartify` URLs
  redirect), and the docs and the CLI's messages say `dart_bindgen`. The npm
  package and the command were already `dart_bindgen`; generated Dart follows
  with the D-42 change above.
- Branches (D-37): `dev` is the working branch; `main` holds only released
  code and moves only through a release pull request.

## [1.1.1] — 2026-12-13

### Documentation

- Updated `README.md` so the npm and GitHub landing page leads with both
  `--target js_interop` (`dart:js_interop`, `package:web`, `dart2wasm`) and
  default `package:js` usage, quick-start commands, and measured results for
  both targets.

## [1.1.0] — 2026-12-13

Adds the `dart:js_interop` output format (`--target js_interop`); the default
`package:js` output is unchanged (D-06, D-34, D-35, D-36).

### Added

- `--target js_interop` writes `dart:js_interop` bindings: extension types over
  `JSObject`, object-literal factories for interfaces, `package:web` for DOM
  types, `JSArray`, `JSPromise`, `JSFunction` and `JSAny?` at the boundary,
  `JSSymbol` for symbol index keys, `JS$toString` (matching HD-28) for `Object`
  members, `$`-prefixed public names for leading-underscore exports (with
  `@JS("_…")`), `{@inheritDoc}` stripped from doc comments, and
  `dart:js_interop_unsafe` for keys `@JS` cannot spell. Generated libraries
  need `web: ^1.1.0`. Also available as `target` on `Transpiler`,
  `WatchSession` and `Transpiler.transpileFromString`, and in watch mode.
- `--target package:js` names the default explicitly.
- `pnpm test:dart` runs a second Dart gate for the js_interop output:
  analysis, `dart compile js` and `dart compile wasm` compilation of every
  generated library, and the runtime probes of the package:js gate against the
  js_interop libraries.
- js_interop output compiles under dart2js for all 26 real npm packages in
  `pnpm real-packages` ([docs/v2-real-packages.md](docs/v2-real-packages.md)):
  type parameters are bounded by `JSAny?`, and heritage Dart forbids is left
  out with the new `HERITAGE_CYCLE`, `HERITAGE_GENERIC_CONFLICT` and
  `HERITAGE_OVERLAP` diagnostics.

### Fixed and improved

- Release-audit hardening (`REL-001`–`REL-015`): non-identifier keys and paths
  in `js_interop` route through `dart:js_interop_unsafe` (`dartString`-escaped,
  safe under both `dart2js` and `dart2wasm`), all-omitted-key property-bag
  interfaces allocate `JSObject()`, `js_interop` augmentations match
  `package:web` mappings and reject unsafe keys on primitive JS wrappers,
  `Partial`/`Required`/`Readonly` heritage unwraps in diamond conflict checks,
  `EXPORTS_OPEN`/`EXPORTS_CLOSE` markers stay escaped, and `package:js`
  structural shape pre-filtering keys by JS name.
- Performance: cached structural shape key summaries, fast-path comment
  escaping, and cached link targets speed up three.js emission by 2.1×–2.4×
  and incremental core edits by 2.1×.

### Unchanged

- Without `--target`, or with `--target package:js`, the output is
  byte-identical to `1.0.0`.

## [1.0.0] — 2026-12-13

The drop-in replacement for the archived `js_facade_gen`, targeting
`package:js`. Every gate below is measured on this repository's corpora.

### Breaking

- Requires Node `^22.12.0 || >=24` (`engines.node`); Node 20, past its
  end-of-life, is no longer supported. `0.5.0` declared no `engines` (D-32).
- Runs that used to exit 0 now exit 1 (HD-04, HD-13, HD-14): a TypeScript
  syntax error in an input or in a declaration file it imports; a missing,
  unreadable, directory or non-declaration explicit input, even beside valid
  ones; two inputs that would write the same `.dart` file; an unknown flag;
  `--generate-html`, `--rename-conflicting-types`, `--explicit-static` or
  `--trust-js-types` (each now explains what dartify does instead).
- A TypeScript `Date` is now `JSDate`, a generated `package:js` class for the
  JavaScript `Date`, instead of Dart `DateTime`, which `package:js` never
  converted (it compiled, then gave `NaN` and wrong objects under dart2js).
  Convert with `toDateTime({isUtc})` and `JSDate.fromDateTime(…)`;
  `JSDate(ms)` takes milliseconds since the epoch; `toDateTime` throws a
  `StateError` for an Invalid Date (HD-02, HD-24, `CA-01`). Multi-library
  output declares it once in `dartify_support.dart` (Leaflet now gets this
  file), single-library output inline. Upgrading from `0.5.0`: replace
  `DateTime` with `JSDate` at the interop boundary.
- A class whose TypeScript constructors are all `private` or `protected`
  (own or inherited) is `abstract` with no constructor, so Dart can no
  longer call a constructor TypeScript forbids (`CA-16`, `DAR-020`).
- Assertion functions (`asserts x`, `asserts x is T`, `asserts this is T`)
  return `void`, not `bool` (`DAR-015`).

### Upgrading from 0.5.0

Regenerate the bindings; they are not edited by hand. What changes for code
that calls them (`CA-24`; measured by generating the same inputs with
`dart_bindgen@0.5.0` from npm and with this release):

- **Inline object types are named by where they appear.** `AnonInterface$0`
  becomes the alias that names it (`typedef CoordIJ = AnonInterface$0` is
  now `class CoordIJ`) or, with no alias, a name built from its position,
  such as `Anon_lib_make_overload_0_param_0_o`. Replace the `AnonInterface$N`
  names in your code with the new ones.
- **Interfaces are one class.** The `…Extension` that carried an
  interface's or anonymous type's members is gone: the members are on the
  class, and a property-bag interface has a named-parameter factory
  (`Opts(name: …, size: …)`).
- **Optional members and parameters are nullable** (`num? size`,
  `String? tag`) under sound null safety.
- **Variables are getters.** `external String VERSION;` is now
  `external String get VERSION;`, with a setter only for `let`/`var`.
- **Constructors.** The first overload is a generative constructor; each
  further one is a named factory (`Point.overload2(…)`), where 0.5.0 emitted
  two factories with the same name, which did not compile.
- **Renamed instance overloads move to an extension** (`move_1`, `move_2`
  on `PointExtension`); call sites keep their names. Static methods are
  `static`.
- **Enums** are an `abstract class` of `external static` getters, typed by
  their values (`Object` for a mixed enum), not a class with an extension.
- **Unions** that Dart cannot express are `dynamic` with a doc comment, or
  the narrowest common type where one exists (`List<List<dynamic>>`).

Rollback: `npm install dart_bindgen@0.5.0` restores the old generator; keep
the generated files that went with it, since 0.5.0's output and 1.0.0's are
not interchangeable at call sites. The release steps, including how a bad
release is withdrawn, are in
[`docs/procedures/release.md`](docs/procedures/release.md).

### Hardening (HG)

- Dev toolchain: vitest, `@vitest/ui` and `@vitest/coverage-v8` 5.1.0 with
  vite 7.3.7; clears the 3 critical and 26 high advisories in dev tooling
  (`CA-19`). The production dependency tree has no critical or high
  advisories (`CA-20`); one moderate `minimatch` advisory remains, see
  `docs/hardening/findings.md`.
- CI: Dart SDK pinned to 3.13.7 together with the analyzer baseline
  (`CA-17`); actions pinned to commit SHAs with a read-only token (`CA-18`);
  Node matrix 22.12.0 / 24.x / 26.x.
- The shipped bundle no longer embeds `package.json`'s scripts and dev
  dependencies (`VFY-002`); the run-isolation test has a coverage-safe
  timeout (`VFY-001`).
- Syntax errors fail the run: every one is printed as `path:line:col TSnnnn
  message`, nothing is written, exit 1, in one-shot and watch mode alike;
  type-check errors still degrade to named typedefs (`DAR-001`, `CA-10`).
- Explicit inputs are checked by name before generation, regardless of `-l`;
  a glob that matches nothing prints a warning (`DAR-002`).
- `.d.mts` and `.d.cts` inputs are accepted and written as `<name>.dart`; a
  glob-matched sibling of an included `.d.ts` is skipped with a notice
  (`CA-14`).
- Number and bigint literal types with `_` separators (`1_000n`, `0x1_0`) no
  longer abort the run or become `NaN` (`CA-09`).
- Default output states the number of broken symbols and ambiguous
  references whenever there are any, with a pointer to `-lv` (`CA-08`).
- The link report is correct inside reference cycles and independent of
  declaration order; three.js now reports 1,178 broken symbols (was an
  undercount of 936) from its absent `webxr` / `@webgpu/types` packages
  (`CA-13`, `DAR-019`).
- Watch mode prints the same warnings, link and emission summaries and `-lv`
  records as a one-shot run, on the first build and every rebuild
  (`DAR-023`), and propagates upstream surface changes transitively through
  named/star barrels and chained type aliases (`PLN-014`).
- Glob patterns that explicitly name `node_modules` now scan inside it instead
  of being excluded by the default `node_modules/**` ignore (`RS-03`); `--help`
  lists the main `Options:` group before `js_facade_gen compatibility:`
  (`RS-08`).
- js_facade_gen command lines: positional inputs (like `-d`),
  `--destination` (like `-o`), `--base-path`, a single library printed to
  stdout when no destination is given, and `--skip-formatting` (a no-op).
  `-d` is no longer required; at least one input is (`CA-30`).
- Runtime paths follow the package's exports (HD-17): with `--js-root R` or
  a UMD `export as namespace R`, a default export binds `R.default`, an
  `export =` module is `R` itself (lodash: `@JS("_._")` → `@JS("_")`),
  renamed and re-exported declarations bind the exported name, and
  `export * as ns` adds `ns.` — bindings that used to compile and then throw
  `NoSuchMethodError` now reach the real JavaScript (`DAR-003`). Without a
  root nothing changes.
- Barrels expose the TypeScript public names (HD-18): named re-exports follow
  barrel chains, `import { A } …; export { A }` and `export { default as X }`
  are no longer lost (three.js `Nodes.dart` gains 136 names), and a renamed
  export is a typedef (types) or a second `external` binding (functions,
  variables), also inside `declare module` (`CA-03`, `DAR-004`).
- `export * as ns from './m'` writes `// … import 'm.dart' as ns;` in the
  barrel, always emits `m.dart`, and is counted (HD-19).
- Ambient `declare module "@scope/pkg"` without `--js-root` binds bare
  globals with a diagnostic instead of an `@JS` path that crashed dart2js;
  with `--js-root` it binds under the root (HD-20, `CA-06`).
- Global declarations merged across files are one Dart class owned by the
  first declaring file, including an interface in one file and its
  `declare var` constructor value in another; identical redeclarations are
  one binding (HD-06, `CA-07`).
- Augmenting a platform or core type (`interface Window { … }`,
  `interface Array<T> { … }`, `String`, …) is a typed extension on the Dart
  SDK type through `package:js/js_util.dart`, generic where the type is; it
  no longer generates a class that shadowed `dart:html`'s type, references
  keep the SDK type, and list-typed members are copied so dart2js does not
  throw a cast error (HD-22, HD-23).
- New diagnostics, counted in the default output and itemized with `-lv`:
  `EXPORT_ROUTE_MISSING` (once per library, HD-21), `EXPORT_PATH_CONFLICT`,
  `NAMESPACE_REEXPORT_NOT_FORWARDED`, `AMBIENT_MODULE_UNROOTED`,
  `PUBLIC_NAME_UNAVAILABLE`, `AUGMENTATION_MEMBER_UNSUPPORTED`;
  `MODULE_EXPORT_UNRESOLVED` also covers unresolvable export-list elements.
- `interface Date { … }` augmentations are an extension on `JSDate`
  (`DateAugment`); constructor and static members are reported as
  `AUGMENTATION_MEMBER_UNSUPPORTED` (HD-24).
- A type-only interface with a construct signature (own or inherited) is no
  longer `@anonymous`: it is an opaque class bound to its path, with a
  counted `CONSTRUCT_SIGNATURE_UNSUPPORTED` diagnostic (HD-11, `CA-31`;
  Leaflet 2, three.js 30).
- Generic signatures keep their type arguments: a missing argument takes the
  target's default in the target's environment (`Pair<string>` is
  `Pair<String, String>`, `DAR-009`); inherited constructors substitute the
  heritage arguments (`Child(String value)`, `DAR-021`); nullable generic
  aliases keep their arguments (`Maybe<String>`, `DAR-010`) while `dynamic`
  aliases still drop them (D-23); inline object types that use an enclosing
  type parameter are hoisted as generic declarations instead of an
  unresolved `typedef T = dynamic` (`DAR-011`); `this` in a generic owner is
  `Owner<T>` (`List<T>` in an `Array<T>` augmentation, `CA-26`); an
  overriding method's own type parameters stand for the overridden one's
  (`PLN-001`); an alias is read in its own scope (`PLN-002`). Leaflet and
  three.js `this`-returning members gain type arguments.
- A nullable function alias keeps its null
  (`typedef Cb<T> = void Function(T x)?;`, `PLN-003`).
- A generic construct signature merged into a class is a typed constructor,
  mapped through its return type (`new <U>(x: U): Foo<U>` → `Foo(T x)`); a
  type parameter it does not tie to the class is a documented typedef with
  a counted `CONSTRUCTOR_TYPE_PARAMETER_DEGRADED` diagnostic (HD-25,
  `PLN-004`).
- Doc comments can no longer turn into code: a lone CR, U+2028 or U+2029
  in a JSDoc comment used to end the `///` comment and inject Dart
  declarations that analyzed clean (`CA-32`, `DAR-022`). Every comment the
  output writes from input text (docs, `// ERROR emitting`, the file name in
  the header, public-name docs, `/* … */` type comments) goes through one
  renderer per comment form.
- A file named with `'`, `$`, `#`, `%`, `?`, a space or a non-ASCII letter is
  imported and exported through a percent-encoded, escaped URI (`CA-11`,
  `DAR-014`).
- Private-use characters in input can no longer be read as the backend's
  internal placeholders; they and bidirectional control characters appear as
  `\u{e000}`-style escapes (`CA-12`).
- A quoted or numeric property name binds the key JavaScript uses
  (`"q\"t"` is `q"t`, `0x10` is `"16"`, `1e3` is `"1000"`), not its source
  text; string literal types and string enum values carry the decoded value
  (`DAR-013`, `T-11`). An export alias written as a string is decoded, and
  `export { "a-b" as x } from` resolves.
- Keys `package:js` cannot express are bound through `js_util` (HD-26,
  `PLN-006`, `PLN-007`): an instance member whose key holds `.` or `,` or is
  empty (which `package:js` read as a nested path, cut, or replaced) is a
  member of the class's generated extension; a static or enum member named
  `"light-blue"` or `16` (which crashed dart2js) is a top-level
  `Owner_name` accessor. Output changes only for such keys (three.js
  `GPUFeatureMap`).
- Under `--js-root`, a value, function or class exported under a name that
  is not a JavaScript identifier (`export { f as "simple-alias" }`) is reached
  through `js_util` from the longest valid path prefix; it was
  `Root.simple-alias`, which failed at run time or crashed dart2js (HD-27,
  `PLN-009`). Its statics become `Owner_name` accessors, and Dart subclasses
  of such a class compile.
- Brackets in a type constraint's source text no longer hide a function from
  its library's public names.
- Every Dart name is allocated against the names Dart itself declares (HG-6,
  HD-28): a member named `hashCode`, `runtimeType`, `noSuchMethod`,
  `toString` (unless a valid override), like its owner, or (instance only)
  `call` binds as `JS$name` through the class's extension; such static and
  enum members become `Owner_JS$name` accessors (`CA-04`, `CA-05`,
  `PLN-012`). A method named `call` used to analyze clean and throw under
  dart2js.
- Two spellings of one JavaScript key (`a\u0062` and `"ab"`) are one member,
  the first kept, and two declarations of an interface that spell a key
  differently still merge (`PLN-008`).
- Destructured parameters get legal names that never collide with written or
  rest parameters (`{switch: s}` is `JS$switch`; a rest `args` beside `args1`
  is `args_1`…`args_5`) (`DAR-005`).
- Overrides: arity correction reaches through every inheritance level, and an
  override of a method with other type parameters takes the overridden
  method's, with a comment (`DAR-006`, `PLN-005`). A private constructor over
  a superclass that needs arguments emits a private external constructor
  (`PLN-010`).
- A hoisted static (`Child_foo`) and a minted alias keep the name the
  allocator gave them; a declaration that would collide is renamed instead
  (`DAR-007`, `DAR-008`). Two scopes such as `A` and `A$` no longer hoist
  their literal types to one class: a scope path that does not decode back
  to one scope gets a hash suffix (`Anon_A_property_0_x$6dc77b8d`)
  (`CA-25`). Output for names already unique does not change.
- Watch mode (HG-7): a file an input imports that did not exist when the
  watch started is picked up when it is created, and its deletion no longer
  breaks the next rebuild (`DAR-016`); a program that goes from one emitted
  library to several (an empty barrel getting its first declaration) moves
  shared support exactly as a cold build does (`DAR-017`); inputs in
  sibling directories that share a name prefix (`types`, `types2`) are all
  watched (`CA-15`), and so is a file the program imports from outside
  the inputs' directory, `node_modules` aside. A module's `declare global` reaching files that never
  import it was already rebuilt since HG-3; HG-7 adds the tests (`CA-02`).
- Platform types (HG-8): `Database`, `SqlResultSet`, `SqlResultSetRowList`,
  `SqlTransaction` and `SqlError` no longer map to `dart:web_sql`, which the
  Dart SDK removed; they become ordinary references like any other
  unmapped name (`PLN-013`). `pnpm browser-types` checks every registry
  entry against the installed SDK, and `pnpm test:dart` runs it (HD-10,
  `CA-29`).
- Tests (HG-8): `pnpm test:e2e` runs each Node oracle and requires its
  output to equal the Dart program's expected output (`CA-28`); regression
  tests for `this:` parameters, abstract-class constructors and the
  `NATIVE_NAME_CONFLICT` diagnostic, and the optional-parameter type test
  now has an optional parameter (`CA-23`). The finding registry no longer
  uses one ID twice and maps deleted locations to current files (`CA-22`).

### package:js backend (S5)

- New `Backend` seam (`src/engine/emitter/backend.ts`) consuming the owned
  `LinkedProgram`; the v1 backend lives in `src/engine/emitter/packagejs/`.
  The transitional `emitter/old` is deleted.
- Cross-file imports from linked identity, `show`-imported unless a name would
  be captured, otherwise prefixed (including self and `dart:core`). Barrel
  files become `export` libraries with ambiguity `hide`s.
- Platform types by checker identity: js_facade_gen's browser registry (500
  SDK-validated entries) for `dart:html`, `dart:svg`, `dart:web_gl`,
  `dart:web_audio`, `dart:indexed_db`, `dart:web_sql`, `dart:typed_data`.
- Type parameters and bounds; `extends`/`implements`; external generative
  constructors with named overload factories; inherited constructors;
  covariant and parent-typed override correction.
- Getter/setter variables, uninstantiable enum classes, const-enum constants,
  callable-interface typedefs, `@anonymous` factories with inherited fields,
  typed index operators, polyfilled rest parameters, `Promise<T>` with
  `toFuture()`, JSDoc as dartdoc, escaped `@JS` strings.
- Multi-library runs share one `dartify_support.dart` (`Promise`,
  `PromiseToFuture`, `JSBigInt`), re-exported by each library that uses it, so
  a `Promise` from one generated library is accepted by another (`E-40`).
- Named degradations for unions, unresolved references, unmapped host types
  and unrepresentable syntax; list unions take their upper bound; utility
  aliases `Partial`/`Required`/`Readonly`/`NonNullable` lower to their argument.
- lib.dom.d.ts analysis 100 s → 6.5 s (`R-15`).

### Conformance and gates (S6)

- `test/conformance/`: the 90 js_facade_gen reference cases run as executable
  tests — 67 parity, 16 deliberately improved, 2 differ, 5 out of scope.
- `test/conformance/h3-golden.test.ts`: all 63 declarations of the
  js_facade_gen bindings shipped in h3 are reproduced.
- `pnpm test:dart`: categorized `dart analyze` baseline over h3, Leaflet,
  three.js (420 libraries), fixtures and every conformance case — 0 errors, 0
  warnings — plus a dart2js runtime probe. Runs in CI.
- The CLI prints backend and module-export diagnostics; `pnpm ir` dumps the
  linked IR; `src/legacy` moved to `docs/history/legacy`.

### Watch mode and end-to-end testing

- `dart_bindgen -w` rebuilds on change through `WatchSession`, which caches
  per file, per top-level statement and per declaration fingerprint and writes
  only changed libraries. Measured by `pnpm bench` (three runs, HD-09,
  `CA-27`): an edit to a file few others import rebuilds in 27–35 ms (h3),
  100–109 ms (Leaflet) and 67–72 ms (three.js, 421 libraries); an edit to a
  file many others import rebuilds in 56–61 ms (Leaflet's `geojson.d.ts`) and
  0.55–0.73 s (three.js `Vector3.d.ts`, where rendering the dependent
  libraries dominates). Cold builds: h3 0.34–0.41 s, Leaflet 0.39–0.49 s,
  three.js 2.2–2.3 s.
- `pnpm test:incremental` and `pnpm bench` compare every incremental build
  byte for byte with a cold compilation (declaration merging, re-exports,
  inheritance, generics, `typeof`, added/removed files, structural shapes).
- `pnpm test:e2e` compiles Dart programs against generated h3, three.js and
  Leaflet bindings with dart2js and runs them against the real npm packages.
- `export as namespace L` libraries bind `L.<name>` (`E-42`); classes
  implement property-only shapes they structurally satisfy, e.g. three.js
  `Vector3` implements `Vector3Like` (`E-43`); `--js-root <name>` binds module
  libraries under a global (three.js: `--js-root THREE`), and bare-global
  classes that would clash with dart2js native classes are diagnosed (`E-44`).

## [Unreleased — pre-S5 barrier]

### Declaration identity and type truth (tasks 4.12–4.13)

- Anonymous default exports keep an absent source name; const enums are marked
  `isConst`; `export =`, default identifiers, export lists and star/namespace
  re-exports are resolved into `LinkedProgram.moduleExports` (`P-15`–`P-17`).
- Intersections that reduce to `never` (including `T & null`) now produce
  `Never` instead of widening to `T?` (`T-18`).
- The bare-name linker fallback no longer binds declarations exported from an
  unrelated module (`L-19`).

### Tooling (task 4.16)

- Declared `engines.node` as `^20.19.0 || ^22.12.0 || >=23` (`X-15`).
- `pnpm test:coverage` now runs with `@vitest/coverage-v8` (`X-16`).

### Host type provenance (task 4.17)

- References to TypeScript/Node/Undici host declarations carry a non-linkable
  `IRType.host` identity (family, libraries, qualified name), so platform
  substitutions can match checker identity instead of leaf spelling (`I-15`).

### Deterministic names (task 4.14)

- Minted alias names no longer depend on traversal order; colliding derived
  names are all hashed (`E-29`).
- Scope-derived collision names are revalidated as Dart identifiers, and
  underscore-leading JavaScript names emit as public `JS$_x` bindings (`E-30`).

### Run ownership (task 4.11)

- Deleted the process-global `context.ts` singleton and `reset.ts` seam. Every
  `analyze`, `analyzeProgram`, `render`, `transpile` and `transpileFromString`
  call owns its project, resolution maps, symbol table, namespace aliases and
  diagnostics; overlapping calls are independent (`R-14`).
- `SymbolTable` now deep-clones on register and read and exposes validated
  `transaction()` drafts (`L-10`).
- Symbol-generation failures are returned as `AnalysisReport.generation` and in
  `transpileFromString().errors`; `transpile()` refuses to write when any
  statement failed (`R-13`).
- The linker returns an owned `LinkedProgram`; `Transpiler.analyzeProgram()`
  exposes it and emission consumes it explicitly.

### Semantic layer

- Added atomic facet-based symbols, explicit module/global origins, positional
  anonymous identities, same-file structural canonicalization, and redirects.
- Added supported declaration merging for reopened interfaces,
  class/interface groups, constructor companions, default static values, and
  type/value facets. Unsafe groups are preserved with structured diagnostics.
- Added deterministic overload, Dart keyword, computed-member, dual-facet, and
  namespace collision naming while preserving exact JavaScript spellings.
- Hardened post-S4 semantics so unsupported callable/constructable and indexed
  value merges preserve their facets, and parser-hoisted anonymous declarations
  carry explicit provenance.
- Reserved backend-owned and generated Dart names, and made digit-leading
  declaration filenames produce valid library identifiers.
- Lowered renamed class overloads through runtime-valid extension or qualified
  top-level interop bindings; computed symbol keys now produce an explicit
  unsupported diagnostic rather than a false string-key binding.
- Added semantic counts, suppression records, normal CLI warnings, and verbose
  diagnostics. External module augmentations are modeled and visibly
  suppressed until a later merge policy is implemented.

### Validation and maintenance

- Added a four-file pre-S5 acceptance fixture and `pnpm test:s5:fixture`,
  snapshotting complete Dart output and normalized verbose CLI diagnostics.
- Completed a 107-file post-S4 line-by-line audit. It records 16 new findings,
  reopens `L-10` as partial, and assigns a correctness barrier before S5.
- Locked the first pre-S5 repair to delete the temporary context/reset
  singleton, move all compiler state per run, return generation diagnostics,
  and expose an owned linked program to emitters and future backends.
- Audited the original full browser-type library/name registries and added
  `I-15`: host-library provenance is currently discarded. S5 now requires
  identity-safe, SDK-validated platform substitutions and one collision-safe
  import planner instead of leaf-text replacements.
- Corrected the utility-type plan after verifying that `Record<K, V>` bypasses
  unsupported aliasing and emits an unresolved Dart name (`E-36`); S5 now owns
  a valid lowering-or-documented-fallback policy.
- Added a decision-complete root pre-S5 implementation ledger for tasks
  4.11–4.17, including phase contracts, commit boundaries, failure policy, and
  executable acceptance gates.
- Revalidated the expanded 1,654-file declaration corpus with no thrown errors;
  the known empty-output count remains 719.
- Made parsed `this` types link to their enclosing declaration so constructor-
  companion redirects update fluent return names after semantic merging.
- Expanded `pnpm test:s4` to 34 focused tests and retained the exact 2,530
  pre-semantic S3 declaration census.
- Removed the orphaned 1,684-line five-pass pipeline and its TypeScript aliases.
- Kept h3 output stable; removed all Stage 4 duplicate, keyword, and syntax
  analyzer errors from the legacy fixtures, Leaflet, and three.js.

## [0.5.0] - 2025-08-20

### Features
- **Logging**: New and Per run based Logging system for Full IR Dump between 5 stages. Integrated with `-l` cli flag

### Fixes
- **Data Loss for Hyrbid Augementation**: Fixed a critical data and ir loss issue from v0.4, where any combination of declaration statements not having same key and having function tag, are ignored

### Internal
- **Reorganization**: Reorganized entire `src/` folder to be more clean and correct pathing
- **Prefixed Imports**: Now entire codebase uses `import @smth/` like imports instead of relative imports.


## [0.4.0] - 2025-08-10

### 🚀 Features

-   **TypeLiteral Hoisting:** Anonymous object literal types (e.g., `{ name: string; }`) are now automatically "hoisted" into their own uniquely named, reusable `@JS()` `@anonymous` classes. This is a massive improvement for type safety and code clarity, replacing countless `dynamic` types with strong, concrete shapes.
-   **Function & Method Overload Resolution:** Multiple declarations for the same function or method are now correctly handled. The system intelligently groups them and emits uniquely named Dart functions (e.g., `myFunc_1`, `myFunc_2`) with a shared `@JS()` annotation, allowing developers to call the correct overload.

###  architectural

-   **New 5-Pass Compiler Architecture:** The transpiler's engine has been completely re-architected into a robust, multi-pass pipeline (`Type Pass` -> `Type Transformer` -> `Declaration Pass` -> `Declaration Transformer` -> `Emission Pass`). This provides a powerful foundation for more advanced semantic analysis and future features.
-   **IR Purification:** The Intermediate Representation (IR) is now fully decoupled from the TypeScript AST. It is a pure, serializable data structure, which simplifies transformations and improves system integrity.

### Improvements

-   **Blazing Performance:** Despite the more complex architecture, performance is now consistently **~2.7 seconds** for the entire test suite, a **~50% improvement** over v0.3.0. This is due to a new global type cache and the elimination of legacy parsing logic.
-   **Enhanced API Design:** Hoisted anonymous types now have idiomatic Dart factory constructors with **named parameters**, dramatically improving the developer experience.

### Internal

-   **Legacy Code Removal:** A significant amount of old, redundant parsing logic has been purged, resulting in a **~17% reduction** in the final bundled package size.
-   **State Management:** A new singleton `TranspilerContext` has been introduced to manage state cleanly across the new compiler passes.

## [0.3.0] - 2025-07-29

### Added

-   **Comprehensive Testing Framework:** Integrated `vitest` for robust unit and snapshot testing across the entire transpilation pipeline.
-   **`stdout` Output Option:** Added a new `--stdout` CLI flag to print transpiled code directly to the console.

### Improvements

-   **Major Performance Boost:** Refactored the emitter pipeline to use pure functions and a single file write, resulting in a **~4x speed improvement** over v0.2.0.
-   **Enhanced Type Correctness:** Fixed several type emission bugs, especially for `void` return types and complex unions.
-   **Improved Enum Generation:** Rewrote the enum emitter to generate valid `@JS()` classes with static getters.

### Internal

-   **Architectural Hardening:** Fully decoupled core logic from the filesystem.

## [0.2.0] - 2025-07-23

### Added

-   New modular, IR-based system for parsing and emitting types.

### Improvements

-   Improved performance and recursion depth by migrating to a modular architecture for type processing.
-   Better preservation of user-defined type references within generics.
-   Fixed issues with optional, rest, and nullable types.

## [0.1.0] - 2025-07-17

### Added

-   Initial public beta release of `dart_bindgen`.
-   Core functionality to transpile `.d.ts` files to `package:js` bindings.
-   Support for interfaces, classes, enums, functions, and type aliases.
