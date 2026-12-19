# Dart Bindgen

A TypeScript declaration (`.d.ts`) to Dart JS-interop binding generator. It emits
both `dart:js_interop` bindings (`--target js_interop`, with `package:web` and
`dart2wasm` support) and `package:js` bindings (the default, a drop-in
replacement for the archived `js_facade_gen`), from the same TypeScript compiler
pipeline and IR.

[![npm version](https://img.shields.io/npm/v/dart_bindgen.svg)](https://www.npmjs.com/package/dart_bindgen)
[![license](https://img.shields.io/badge/license-Apache%202.0-blue.svg)](https://opensource.org/licenses/Apache-2.0)
[![made with ts-morph](https://img.shields.io/badge/made%20with-ts--morph-563d7c.svg)](https://ts-morph.com/)

```bash
npm install -g dart_bindgen

# Modern dart:js_interop + package:web output (dart2js and dart2wasm)
dart_bindgen -d "types/**/*.d.ts" -o ./generated --target js_interop

# Default package:js output (drop-in replacement for js_facade_gen)
dart_bindgen -d "types/**/*.d.ts" -o ./generated
```

---

## Two output targets, one compiler

Both targets share symbol generation, semantic linking, declaration merging, and
name allocation, and sit behind a single backend seam.

- **`--target js_interop`** writes `dart:js_interop` extension types over
  `JSObject`, object-literal factories, `package:web` DOM types (`web: ^1.1.0`),
  `JSArray`, `JSPromise`, `JSFunction`, `JSSymbol`, and `dart:js_interop_unsafe`
  for non-identifier keys. Generated bindings compile under both `dart2js` and
  `dart2wasm` ([full comparison below](#dartjs_interop-output---target-js_interop)).
- **`--target package:js`** (the default when `--target` is omitted) emits
  `package:js` and `dart:html` bindings for existing codebases migrating off the
  archived `js_facade_gen`. Those projects often depend on `package:js` outside
  the generated files, so keeping `package:js` as the default lets them swap the
  generator without rewriting the rest of the package first.

## Measured results

Measured on Dart SDK 3.13 (`package:js` 0.6.7 and `package:web` 1.1.2):

| Gate | Result |
|---|---|
| `dart:js_interop` on 26 real npm packages (`three`, `pixi.js`, `chart.js`, `d3`, `maplibre-gl`, `ol`, `tone`, `rxjs`, `phaser`, `cesium`, `dayjs`, `marked`, and 14 others) | 26 of 26 compile under `dart2js` with 0 analyzer errors ([details](docs/v2-real-packages.md)) |
| `dart:js_interop` Wasm & runtime gate | All fixture sets, 90 reference cases, and hostile-text inputs analyze with 0 diagnostics and compile under both `dart2js` and `dart2wasm`; live Node probes pass on both `dart2js` and `dart2wasm` |
| h3 (`h3.d.ts`) | `dart analyze`: 0 errors, 0 warnings in both targets; reproduces all 63 declarations of the `js_facade_gen` output shipped in h3 |
| Leaflet (`leaflet.d.ts` + `geojson.d.ts`) | 0 errors, 0 warnings in both targets (was 239 issues) |
| three.js (`Three.Core.d.ts`, 420 libraries) | 0 errors, 0 warnings in both targets (was 8,342 errors) |
| `js_facade_gen` reference cases (90) | 67 parity, 16 deliberately improved, 2 differ, 5 out of scope, all analyzer-clean |
| End-to-end runtime suite (`h3-js`, `three`, `leaflet`) | Generated Dart programs match the real JavaScript libraries at runtime in both targets |
| 1,729-file stress corpus | No throws, no returned errors, no emission-error markers |

On `package:js`, the only analyzer output on the gated corpora is the expected
`dart:html` deprecation info. On `dart:js_interop`, analyzer output is empty.

### What the compiler handles beyond `js_facade_gen`

- **Named degradations instead of inline `dynamic /*…*/`.** Anything Dart
  cannot spell becomes a documented typedef, stated once:

  ```dart
  /// A JavaScript union of `String | List<num>`; Dart has no union types.
  typedef H3IndexInput = dynamic;
  ```

  Use sites say `H3IndexInput`; one edit upgrades all of them.
- **Real generics, heritage and imports.** Type parameters and bounds, `extends`
  / `implements` with restated members, covariant overrides, and
  collision-safe cross-file imports (`import 'a.dart' show X;`, prefixed only
  when a name would be captured).
- **Generic signatures keep their type arguments.** A missing type argument
  takes the declaration's default with the earlier arguments in place
  (`Pair<string>` with `Pair<T, U = T>` is `Pair<String, String>`), a subclass
  that inherits a constructor gets the superclass's with its heritage arguments
  (`Child extends Base<string>` has `Child(String value)`), a nullable alias
  keeps its arguments (`Maybe<String>`), an inline object type that uses an
  enclosing type parameter becomes a generic declaration over it, and `this`
  in a generic class is the class with its own type parameters
  (`Gen<T> clone()`). A nullable function alias stays nullable
  (`typedef Cb<T> = void Function(T x)?;`), and a generic construct signature
  (`declare var Foo: { new <U>(x: U): Foo<U> }`) is a typed constructor
  (`Foo(T x)`): a type parameter its return type does not tie to the class's is
  a documented typedef and a `CONSTRUCTOR_TYPE_PARAMETER_DEGRADED` diagnostic.
  Dart rejects the calls TypeScript rejects.
- **Correct runtime dispatch.** Overloads keep exact signatures (`f_1`, `f_2`
  bound to JavaScript `f`), overloaded constructors become named factories,
  rest parameters reach JavaScript as separate arguments, enums cannot be
  instantiated, const enums become compile-time constants.
- **Names, docs and file names say exactly what they say.** A quoted or
  numeric property name binds the key JavaScript uses (`"q\"t"` binds `q"t`,
  `"\x41"` binds `A`, `0x10` binds `"16"`, `1e3` binds `"1000"`); a doc comment
  stays a comment whatever line ending or character it holds (a lone CR, U+2028,
  `*/`, backticks, private-use characters), and so does every other text the
  output repeats; a file named `it's.d.ts`, `cost$x.d.ts`, `a#b.d.ts` or `ü.d.ts`
  is imported by a correctly encoded and escaped URI. A key `package:js` cannot
  express as an `@JS` name is read through `js_util` with its exact key, never
  through a path: an instance member whose key contains a dot (`"a.b"`, `1.50`,
  which `package:js` would read as the nested path `a`, `b`) or a comma, or is
  empty, becomes a member of the class's generated extension, and a static or
  enum member that is not an identifier (`"light-blue"`, `16`, which crash
  dart2js as a path) becomes a top-level accessor that reads its owner's object.
  The Dart names do not change.
- **Platform types by identity.** `HTMLElement` → `dart:html` `HtmlElement`,
  `Uint8Array` → `dart:typed_data` `Uint8List` and ~500 more (the reference
  tool's registry, re-validated against the current SDK) — matched on the
  TypeScript checker's declaration identity, never on spelling, so your own
  `HtmlElement` is never confused with the platform's.
- **Barrels become libraries** that expose the TypeScript public names:
  `export * from "./x"` becomes `export 'x.dart';` (names two sources both
  supply are hidden, as TypeScript does), names are followed through chains of
  barrels, and a renamed export gets its public name (see
  [Modules, barrels and runtime paths](#modules-barrels-and-runtime-paths)).
- `Promise<T>` is a typed interop class: `await load().toFuture()`.
- **A JavaScript `Date` is a `JSDate`**, with explicit conversion to and from
  `DateTime` ([details](#the-javascript-date)), instead of a `DateTime` that
  yields `NaN` under dart2js.
- **Construction TypeScript forbids is forbidden in Dart.** A class whose
  constructors are all `private` or `protected` (its own, or inherited by a
  subclass that declares none) is an `abstract` class with no constructor:
  `Private()` fails analysis, while instances from other APIs and static
  factories still bind. A subclass that declares a public constructor stays
  concrete.
- **A constructor type on an interface says what was dropped.** An interface
  that only describes a constructor (`interface Maker { new (n: number): Box }`
  with no value of its own) cannot be called through a type in Dart: it is an
  opaque class, not an object-literal class, and each one is reported as
  `CONSTRUCT_SIGNATURE_UNSUPPORTED` (counted by default, itemized with `-lv`).
  A value that has the construct signature (`declare var X: { new (): X }`) is
  bound as a constructor as before.
- **Assertion functions return `void`.** `asserts x is T`, `asserts x` and
  `asserts this is T` return nothing when they hold and throw when they do not,
  so a Dart caller cannot read a `bool` that JavaScript never returns. Type
  guards (`x is T`, `this is T`) stay `bool`.

## Getting started

**Prerequisites:** Node.js `^22.12.0 || >=24`.

```bash
npm install -g dart_bindgen
```

```bash
Usage: dart_bindgen [options] [inputs...]

Inputs (declaration files or glob patterns; positional inputs are the same as -d):
  -d, --def-files <patterns...>   .d.ts, .d.mts and .d.cts files or glob patterns

Options:
  -o, --output <directory>        Output directory for generated .dart files
                                  (alias --destination; default ./dart_out)
      --base-path <directory>     Directory output paths are relative to; every input must lie under it
  -p, --tsconfig <path>           Use a tsconfig for authoritative module resolution
  -l, --enable-logs               Enable phase and module-resolution logging
  -v, --verbose                   Print structured linker and emission details; implies -l
      --dry-run                   Show what would be processed without writing files
  -w, --watch                     Rebuild incrementally whenever an input changes
      --js-root <name>            Global that module libraries are reached through (e.g. THREE)
      --target <format>           package:js (the default, js_facade_gen-compatible) or js_interop
                                  (dart:js_interop with package:web)
  -h, --help                      Show help
      --version                   Show version number
```

```bash
# Generate bindings for every .d.ts under types/ into ./generated
dart_bindgen -d "types/**/*.d.ts" -o ./generated

# Show resolution, linking and emission diagnostics in full
dart_bindgen -d "path/to/my-lib.d.ts" -lv

# Print one library to stdout (js_facade_gen's basic usage)
dart_bindgen path/to/my-lib.d.ts

# Keep bindings current while you edit; most rebuilds take under 0.1 s (see below)
dart_bindgen -d "types/**/*.d.ts" -o ./generated --watch

# A module library loaded as a <script> global (three.js exposes THREE)
dart_bindgen -d "node_modules/@types/three/index.d.ts" -o ./generated --js-root THREE

# dart:js_interop bindings (extension types, package:web) instead of package:js
dart_bindgen -d "types/**/*.d.ts" -o ./generated --target js_interop
```

Libraries that declare `export as namespace X` (Leaflet's `L`) get that root
automatically. When generating `@types/three`, the link report prints missing
symbols for optional `webxr` and `@webgpu/types` declarations unless those type
packages are installed alongside `@types/three` (they degrade cleanly to named
typedefs).

### Modules, barrels and runtime paths

**Dispatch follows the exports.** With a root (`--js-root R`, or the library's
own `export as namespace R`) every value binds to the path its package really
exports it under, read off the declaration files you pass, not off where the
declaration happens to be written:

- `export { Widget as Gadget } from "./widgets"` binds `R.Gadget`;
- a default export of an input file binds `R.default`
  (`export { default as Tool } from "./tool"` binds `R.Tool`);
- `export = fn` makes `fn` the root itself, so `declare namespace fn { … }`
  members bind `R.member` (the lodash shape), not `R.fn.member`;
- `export * as ns from "./m"` adds `ns.` to the path (`R.ns.foo`);
- a declaration reachable by several routes takes the most direct one, then the
  first input in path order; they all denote one JavaScript object.

Only the files you name are entry points; their dependencies are followed.
A value no input exports (an internal class a signature mentions) keeps
`R.<its name>` and is reported as `EXPORT_ROUTE_MISSING`, once per library with
every such name listed (three.js leaves 740 of them in 218 libraries, so
that is 218 diagnostics, not 740); two different values at one path are
reported as `EXPORT_PATH_CONFLICT`. Without a root nothing changes: module
declarations bind bare globals.

**Barrels expose the TypeScript public names.** Dart cannot rename on `export`,
so a name a module exports under a different name is declared in its library:

| TypeScript | Dart |
|---|---|
| `export { A } from "./b"` (b re-exports `./a`), `import { A } from "./a"; export { A }` | `export 'a.dart' show A;` |
| `declare function hidden(): void; export { hidden as publicName }` | emitted as `publicName` |
| `export { A as B } from "./a"` (class, interface, enum, type alias) | `typedef B<T> = A<T>;` (constructors and static members work through it) |
| `export { f as g } from "./a"` (function, variable) | a second `external` binding of `g` |
| `export { default as X } from "./a"` | `X` (a bare `default` keeps the declaration's name) |

**`export * as ns from "./m"`** has no Dart spelling that carries types, so the
barrel does not re-export `ns`. It carries a comment with the line that gives
the same names, and `m.dart` is always generated:

```dart
// export * as ns from './m': import 'm.dart' as ns;
```

Write that import where you use it: `ns.foo()` and `ns.Widget` both work. The
run counts it as a `NAMESPACE_REEXPORT_NOT_FORWARDED` diagnostic.

**Ambient modules** (`declare module "@scope/pkg" { … }` in a script file) bind
under `--js-root` like any module. Without a root, a specifier that is a valid
JavaScript property path (`h3`) is kept as the path prefix (`@JS("h3.fn")`);
any other specifier (`@scope/pkg`, `my-lib`) cannot appear in an `@JS` string
(dart2js crashes on it), so its values bind bare globals and the run reports
`AMBIENT_MODULE_UNROOTED`; pass `--js-root` to bind them under one global.
An export list inside an ambient module gives Dart the TypeScript public name
as it does for a file (`export { hidden as shown }` declares `shown`).

### Globals declared in several files

TypeScript merges a global declaration across files: `interface Settings` in
two script files (or in a script file and a `declare global { … }` block) is one
symbol. dart_bindgen makes it one Dart class, owned by the first declaring file in
the run's file order (the inputs, then their dependencies, each sorted). The
members of every part are merged by the same rules as parts in one file; the
other files emit no partial class and import the owner where they use it. A
file left with nothing to declare produces no library. Watch mode keeps the
same owner as a cold run.

An interface in one file and its constructor-shaped value
(`declare var Counter: { prototype: Counter; new (): Counter; … }`) in another
are one class too, with the constructor and statics of the value.

The same global declared identically in several script files
(`declare var shared: number;`, one function signature) is one declaration to
TypeScript and gets one binding, owned by the first file. "Identical" is the
declarations' structure, parameter names included, not their source text.
Declarations that differ keep today's behaviour: overloads become `f_1`, `f_2`,
and a conflicting `declare var` stays visible as `UNSUPPORTED_DECLARATION_GROUP`.

**Augmenting a lib type.** `interface Window { myProp: string }` or
`interface Array<T> { second(): T }` in a script file or `declare global` does
not declare a new type; it adds to the type TypeScript's lib already has. When
dart_bindgen lowers that lib type to a Dart SDK type, the members become an
extension on the SDK type, reached through `package:js/js_util.dart`, in the
owning file's library, and every use of the lib type keeps the SDK type:

```dart
extension WindowAugment on Window {            // dart:html
  String get myProp => getProperty<String>(this, "myProp");
  set myProp(String value) => setProperty(this, "myProp", value);
}

extension ArrayAugment<T> on List<T> {         // Array<T>; type parameters and bounds are kept
  T second() => callMethod<T>(this, "second", []);
}
```

The lib types covered are those of `dart:html`, `dart:svg` and the other
platform libraries dart_bindgen maps (`Window`, `Document`, `Float32Array`, …) and
the core ones: `Array` and `ReadonlyArray` (`List`), `String`, `Number`
(`num`), `Boolean` (`bool`), `Object` and `Function`. `Array<string>` written
elsewhere stays a `List<String>`, never a project class. If the same file also
declares the lib type's value (`declare var Window: { prototype: Window; new
(): Window; … }`), in this file or another, the interface is still the
extension; the value's members, which would be statics on the SDK type, are
reported.

Readonly members get no setter; optional parameters admit null and trailing
unset ones are not sent, so JavaScript sees exactly the arguments given. What
an extension cannot carry (call, construct and index signatures, statics,
`extends`, computed names) is not bound and is reported as
`AUGMENTATION_MEMBER_UNSUPPORTED`.

An array that comes from JavaScript is a `List<dynamic>` to dart2js, which
rejects `getProperty<List<String>>` on it. A member typed with a list
(`string[]`, `Array<number>`, `string[][]`, an alias for one, with or without
`null`) is therefore read as a `List<dynamic>` and copied with `List<E>.from`,
level by level. The result is a correctly typed, real JavaScript array that can
be handed back to JavaScript, but it is a snapshot: adding to it does not change
the array the property holds. A member typed with a bare type parameter (`T`)
is read as is.

The extension works on values that are the JavaScript value itself. A list from
JavaScript or a Dart list literal under dart2js is an array, so `Array.prototype`
additions reach it; a `List` made another way (an unmodifiable view, a
`ListBase` subclass) is not. A Dart closure is not a JavaScript function, so an
extension on `Function` reaches functions that came from JavaScript.

`interface Date { … }` is an extension too, on the generated `JSDate` (see
[The JavaScript `Date`](#the-javascript-date)), because a Dart `DateTime` is not
a JavaScript `Date` and an extension on it would compile and then throw:

```dart
extension DateAugment on JSDate {
  JSDate shifted(num days) => callMethod<JSDate>(this, "shifted", [days]);
}
```

Its constructor and static members (the `DateConstructor` side, such as
`declare var Date: { new (label: string): Date; … }`) are not bound and are
reported as `AUGMENTATION_MEMBER_UNSUPPORTED`. `Promise` (a generated class,
not an SDK type) and every lib type with no Dart mapping (`Math`, an
`HTMLElementTagNameMap` of your own entries) stay an ordinary merged global: a
class holding only the members the project declares.

### The JavaScript `Date`

A TypeScript `Date` is a JavaScript `Date` in Dart: the generated class
`JSDate`, never a `DateTime`. `package:js` does not convert between them, so a
`DateTime` in a binding compiles, analyzes clean and then reads `NaN` or hands
JavaScript an object that is not a `Date`.

```dart
@JS("Date")
class JSDate {
  external factory JSDate(num millisecondsSinceEpoch);
  factory JSDate.fromDateTime(DateTime value);        // to the millisecond
  external num getTime();
  external String toISOString();
}
extension JSDateToDateTime on JSDate {
  DateTime toDateTime({bool isUtc = false});          // StateError for an Invalid Date
}
```

- **Both ways.** `created.toDateTime()` (local time) or
  `toDateTime(isUtc: true)` makes a `DateTime`; `JSDate.fromDateTime(value)`
  makes the `JSDate` to hand to JavaScript. `JSDate(ms)` builds one from
  milliseconds since the epoch; it takes exactly one argument, because an
  omitted one would reach JavaScript as `new Date(undefined)`, an Invalid Date.
- **An Invalid Date** (`new Date(NaN)`) has no instant: `toDateTime()` throws a
  `StateError` naming it.
- **Nothing more is bound.** The rest of the ES `Date` surface is reached by
  converting to `DateTime`, or by augmenting `interface Date` yourself (above).
  The value side (`DateConstructor`, `typeof Date`) is not part of this binding.
- **One class per program.** Every use of `Date` (plain, `Date | null`, in a
  list, a generic argument or an alias) is the same `JSDate`. In a run that
  writes several libraries it lives once in `dart_bindgen_support.dart` and every
  library that uses it imports and re-exports it with its conversion; a single
  library states it inline. Your own `JSDate` is never captured: the generated
  class takes another name.

### `dart:js_interop` output (`--target js_interop`)

`--target js_interop` writes bindings in the form the
[Dart interop documentation](https://dart.dev/interop/js-interop) recommends,
for code that has moved to `dart:js_interop` and `package:web` (and for Wasm).
Each library needs `package:web`:

```yaml
dependencies:
  web: ^1.1.0
```

The same input gives the same names and binds the same JavaScript keys as the
`package:js` output; the shapes are those of `dart:js_interop`:

```dart
@JS("Point")
extension type Point._(JSObject _$Point) implements JSObject {
  external Point(num x, [num? y]);
  external num get x;
  external set x(num value);
  external static Point origin();
  @JS("toString")
  external String JS$toString();
}

extension type Options._(JSObject _$Options) implements JSObject {
  external factory Options({required String name, num? size});   // a JavaScript object literal
  external String get name;
  external set name(String value);
  external num? get size;
  external set size(num? value);
}

@JS("when")
external JSPromise<JSArray<JSDate>> when(JSDate d);
```

| TypeScript | `package:js` (default) | `js_interop` |
|---|---|---|
| class, interface | `@JS() class`, `@anonymous` factory | `extension type … implements JSObject`, object-literal factory |
| DOM types (`HTMLElement`) | `dart:html` | `package:web` |
| `T[]`, `Promise<T>` | `List<T>`, `Promise<T>` class | `JSArray<T>`, `JSPromise<T>` |
| function types | Dart function types | `JSFunction` (pass a Dart function with `.toJS`) |
| unions, `unknown`, `any` | named typedef for `dynamic` | named typedef for `JSAny?` |
| generic `<T>` | `<T>` | `<T extends JSAny?>`; type arguments are `JSString`, `JSNumber`, … |
| `Date` | `JSDate` class | `JSDate` extension type, same conversions |
| non-identifier keys (`"data-id"`, `"a.b"`, `""`) | `js_util` (when `@JS` cannot spell them) | `dart:js_interop_unsafe` (`dart2wasm`-safe) |
| a call signature | `call` on the class | `call` method through `Reflect.apply` |

What `dart:js_interop` rules out is never silent: a member named like an
`Object` member (`toString`) binds as `JS$toString` (matching HD-28) and keeps
its key; leading-underscore exports (`_helper`) become public `$`-prefixed names
(`$helper` with `@JS("_helper")`); a static
that clashes with an inherited instance member is a top-level `Owner_name`
binding; heritage on a JavaScript type with no extension type to implement is
dropped with the `HERITAGE_DROPPED` diagnostic and a comment on the type; a
supertype that would make a type implement itself, implement one generic type
twice with different type arguments, or repeat a `package:web` type is left out
the same way (`HERITAGE_CYCLE`, `HERITAGE_GENERIC_CONFLICT`,
`HERITAGE_OVERLAP`). A type parameter's TypeScript bound is kept in a comment,
because TypeScript checks bounds structurally and Dart nominally. The design is
decisions D-34 and D-35.

Measured on the same corpora: every Dart-gate fixture set (h3, Leaflet, the
420 three.js libraries, the synthetic sets), the 90 js_facade_gen reference
cases and the hostile-text fixture analyze with no diagnostics and compile under
both `dart2js` and `dart2wasm`, which check the `dart:js_interop` rules
`dart analyze` does not; the runtime probes of the `package:js` gate run against
the js_interop libraries with the same expected output, alongside a live
`dart2js` + `dart2wasm` Node probe.

On 26 widely used npm packages (three.js, PixiJS, Chart.js, D3, MapLibre,
OpenLayers, Tone.js, RxJS, Phaser, Cesium and others), the js_interop output of
every one analyzes with no errors and compiles under dart2js; the package:js
output, held to v1's, compiles for 9 of them. The run, its method and the
remaining warnings are in [docs/v2-real-packages.md](docs/v2-real-packages.md).

### What counts as input, and when a run fails

The input is declaration files: `.d.ts`, `.d.mts` and `.d.cts` (each written
as `<name>.dart`). dart_bindgen never reports success for input it did not
understand.

- **Every explicit path must be a readable declaration file.** A missing or
  unreadable path, a directory, or a file that is not a declaration file
  (`foo.ts`) is reported by name and the run exits 1 before generating
  anything, even when the other inputs are fine.
- **A glob that matches nothing warns**, naming the pattern; the run continues
  if other inputs remain, and exits 1 if none do.
- **Dual-package typings:** when a glob matches `x.d.ts` and also `x.d.mts` or
  `x.d.cts`, they describe one API, so the `.d.ts` is used and a notice names
  the skipped file. Two inputs that would still be written to the same `.dart`
  file (for example `x.d.mts` and `x.d.cts` with no `x.d.ts`, or an explicitly
  named sibling) are an error naming both.
- **Syntax errors fail the run.** A TypeScript syntax error in any file
  dart_bindgen reads (inputs, and the files they import) is printed as
  `path:line:column TSnnnn message`, one line per error; the run exits 1 and
  writes nothing, because the parser's error recovery would otherwise produce
  plausible but wrong bindings. Type-check errors do not fail the run: a name
  that is declared nowhere degrades to a documented typedef, and the run
  prints `Link report: N broken symbol(s), M ambiguous reference(s)` (exit 0;
  `-lv` itemizes them).
- **Watch mode reports the same things** on the first build and on every
  rebuild: syntax errors (nothing is written while one stands), warnings, the
  link summary and, with `-lv`, the detailed records. Each rebuild writes the
  same files a cold run would (`pnpm test:incremental`, `pnpm bench`). An edit
  to a file few others import rebuilds in about 30–110 ms on the bundled
  corpora; an edit to a file most of three.js imports (`Vector3.d.ts`) takes
  about 0.5–0.7 s, against 2.2–2.3 s for a cold build (`pnpm bench`, HD-09).

### Coming from js_facade_gen

The common invocation shapes work unchanged:

| js_facade_gen | dart_bindgen |
|---|---|
| `dart_js_facade_gen lib.d.ts` (Dart to stdout) | `dart_bindgen lib.d.ts`: positional inputs without `-o`/`--destination` print the single resulting library to stdout, everything else goes to stderr. A multi-library result is an error asking for `--destination`. |
| `--destination=<dir>` | `--destination=<dir>` (the same as `-o`) |
| `--base-path=<dir>` | `--base-path=<dir>`: output paths are relative to it; an input outside it is an error |
| positional input files | positional inputs (the same as `-d`) |
| `--skip-formatting` | accepted and ignored: dart_bindgen never runs a formatter |
| `--generate-html`, `--rename-conflicting-types`, `--explicit-static`, `--trust-js-types` | exit 1 with a one-line message stating what dart_bindgen does instead: these flags changed js_facade_gen's output, so they are never silently ignored |

Unknown flags are rejected.

**Where the generated Dart differs from js_facade_gen's.** dart_bindgen matches the
reference tool where that serves users and departs from it on purpose where the
reference is wrong at run time or less safe; each departure is recorded
(`test/conformance/ledger.json`, or a decision for a design-level one):

- `Date` is `JSDate`, not `DateTime`. js_facade_gen maps `Date` to `DateTime`,
  which only worked under Dartium's `dart:js` conversion; `package:js` under
  dart2js never converts. Moving existing bindings means replacing `DateTime`
  with `JSDate` at the interop boundary and converting with `toDateTime()` /
  `JSDate.fromDateTime` ([details](#the-javascript-date)).

Constructors TypeScript forbids, constructor-only interfaces and assertion
functions are not among js_facade_gen's reference cases; what dart_bindgen generates
for them, and the other improvements, is described under "What the compiler
handles beyond `js_facade_gen`".

The generated libraries need `package:js` in your `pubspec.yaml`:

```yaml
dependencies:
  js: ^0.6.7
```

The input contract is declaration files: ambient and exported declarations,
declaration merging, module/global augmentation and type syntax.
Implementation code is out of scope.

### Known limitations (`package:js`)

- **JavaScript arrays at runtime:** a `List<T>` returned from JavaScript is a
  `JSArray<dynamic>` under dart2js, so typed closures such as
  `dates().map((JSDate d) => …)` can fail a runtime cast; use untyped closures,
  `for` loops, or `List<T>.from(…)`.
- **Dual-package typings without `.d.ts`:** a glob matching both `x.d.mts` and
  `x.d.cts` with no `x.d.ts` exits with an output-collision error; narrow the
  glob or pass one file explicitly.
- **CommonJS `export import` / `import x = require(…)`:** not followed by the
  export graph; affected export lists report `MODULE_EXPORT_UNRESOLVED`.
- **`export *` barrels:** forward the target library as `export 'a.dart';`,
  including declarations omitted from the target's own export list.
- **Ambient modules in dependencies under `--js-root`:** an ambient
  `declare module "fs"` pulled in from a dependency binds under the given root
  with a route diagnostic.
- **Unmapped lib augmentations:** augmenting a TypeScript lib type with no Dart
  SDK mapping (such as `Math`) emits a standalone merged class containing only
  the project's added members.

## Use as a library

Everything the command line does is also a typed library with two entry points,
ESM only, with its own TypeScript declarations. New in `2.0.0`:

| Import | Runs in | Provides |
|---|---|---|
| `dart_bindgen` | Node and browsers | `generate()`, `formatReport()`, an in-memory file system (`createMemoryFileSystem`), `linkPackage()`, TypeScript's standard library (`getStandardLibrary()`), and every type |
| `dart_bindgen/node` | Node | the disk as a file system (`createNodeFileSystem`), input globbing (`collectInputs`), output writing (`writeFiles`), and the native-to-POSIX path conversion |

The `dart_bindgen` entry imports no Node built-in, reads no `process`, never
prints and has no working directory of its own, so the same bundle runs in a
browser (about 1.2 MB with brotli; it needs `structuredClone` and
`TextEncoder`, which every browser since 2022 has). Importing either entry has
no side effects. Paths inside the library are absolute POSIX paths
(`/types/lib.d.ts`; `C:/types/lib.d.ts` for a drive): `dart_bindgen/node`
converts native paths at the edge, Windows ones included. The generated Dart
depends on the declaration files read, not on the machine that read them. (A file
system may name a working directory: it decides where TypeScript looks for the
default type roots, `node_modules/@types` upward from it, for
`/// <reference types="…" />`. `createNodeFileSystem()` names the process's, as
the CLI always has; `createMemoryFileSystem(files, { currentDirectory })` takes
one, and without one it is `/`.)

### Generate from memory

```ts
import { createMemoryFileSystem, generate } from "dart_bindgen";

const fileSystem = createMemoryFileSystem({
  "/types/lib.d.ts": "export declare function add(a: number, b: number): number;",
});

const result = await generate({
  fileSystem,
  inputs: ["/types/lib.d.ts"],
  target: "js_interop", // or "package:js" (the default)
});

for (const file of result.files) {
  console.log(file.path); // "lib.dart": relative to the base path, "/" separators
  console.log(file.content); // the Dart source
}
```

### Generate from disk

```ts
import { generate } from "dart_bindgen";
import { collectInputs, createNodeFileSystem, writeFiles } from "dart_bindgen/node";

const selection = await collectInputs(["types/**/*.d.ts"]); // globs, as -d takes them
if (selection.errors.length > 0) throw new Error(selection.errors.join("\n"));

const result = await generate({
  fileSystem: createNodeFileSystem(),
  inputs: selection.files, // absolute POSIX paths, ready for generate()
  jsRoot: "THREE", // the CLI's --js-root
});
if (result.ok) await writeFiles(result.files, "./generated");
```

The same inputs give the same files, diagnostics and reports from the Node and
the in-memory file system. `generate()` reads a tsconfig (`tsconfig: "/abs/tsconfig.json"`)
through the file system you give it, too.

### Diagnostics are data

A run never throws for what it finds in your declarations. `result.ok` is
`false` when generation failed, and then `result.files` is empty: a TypeScript
syntax error, or a statement that could not be processed, is reported with its
file, line and column, and nothing is produced (output that silently omits a
declaration is worse than none). Everything else is a warning next to the files,
so nothing is degraded silently: a module that was not found, a reference that
resolves to nothing or to several declarations, a declaration the generator had
to merge or rename, a heritage `dart:js_interop` forbids and the generator left
out, an emission error contained to one declaration.

```ts
import { createMemoryFileSystem, generate } from "dart_bindgen";

const result = await generate({
  fileSystem: createMemoryFileSystem({
    "/p/lib.d.ts": 'import { Gone } from "gone";\nexport declare class Host extends Error { gone: Gone }',
  }),
  inputs: ["/p/lib.d.ts"],
  target: "js_interop",
});

for (const diagnostic of result.diagnostics) {
  // severity "error" | "warning"; phase "syntax" | "symbols" | "resolution" | "link" | "semantic" | "exports" | "emit"
  const where = diagnostic.file ? ` ${diagnostic.file}:${diagnostic.line ?? 1}` : "";
  console.log(`${diagnostic.severity} ${diagnostic.code}${where} ${diagnostic.message}`);
}
console.log(result.reports.link.broken, result.reports.resolution.unresolved.length); // the reports -l and -lv print
```

A call with a bad argument (no inputs, a path that is not in the file system, an
unknown target) rejects with a `DartBindgenError` whose `code` says which. The
library never prints itself.

### The text the CLI prints

`formatReport(result, { logs, verbose })` returns exactly the text the CLI's `-l`
and `-lv` print for a run, as lines you can show anywhere: a terminal, a page, a
test. The CLI prints these very lines, so the two cannot say different things.

```ts
import { createMemoryFileSystem, formatReport, generate } from "dart_bindgen";

const result = await generate({
  fileSystem: createMemoryFileSystem({ "/p/lib.d.ts": "export declare class A extends Error {}" }),
  inputs: ["/p/lib.d.ts"],
  target: "js_interop",
});

for (const line of formatReport(result, { verbose: true })) {
  // level: "info" is standard output, "warn" and "error" standard error.
  // stage: "analysis" (-l: what was resolved and linked), "emission" (-l: libraries with notes),
  //        "summary" (the failures of a failed run, or the warnings, counts and, with -lv, the linker report).
  console.log(`[${line.stage}/${line.level}] ${line.text}`);
}
```

A caller that writes the files puts its own lines between `emission` and
`summary`, as the CLI does. The `log` option of `generate()` delivers the
`analysis` lines while the run is under way, for a caller that wants progress.

### Link other packages

Imports of another package resolve as they would from `node_modules`. On disk
that is `node_modules`; in memory, add the package's typings with
`linkPackage`:

```ts
import { createMemoryFileSystem, generate, linkPackage } from "dart_bindgen";

declare const leaflet: string; // the text of leaflet's index.d.ts
declare const geojson: string; // the text of @types/geojson's index.d.ts

const fileSystem = createMemoryFileSystem({ "/proj/leaflet.d.ts": leaflet });
linkPackage(fileSystem, "@types/geojson", { "index.d.ts": geojson });

const result = await generate({ fileSystem, inputs: ["/proj/leaflet.d.ts"] });
console.log(result.reports.resolution.unresolved); // [] once geojson is linked
console.log(result.files.map((file) => file.path)); // includes "node_modules/@types/geojson/index.dart"
```

A linked package is not an input, and is treated as a dependency found in
`node_modules` on disk is: its files are read for types, and **the declarations
your inputs use from it are generated and emitted too**, under
`node_modules/<package>/` in the output (Leaflet's Dart imports
`node_modules/@types/geojson/index.dart`, in memory and on disk alike). That is
what the CLI has always done with `node_modules`; the result lists those files
in `files` like any other, and `GeneratedFile.source` names the typings they come
from. A package that is not linked leaves its imports unresolved, and the
diagnostics say so; the references degrade to named typedefs, never to bare
`dynamic`.

### TypeScript's standard library

`lib.es5.d.ts`, `lib.dom.d.ts` and the rest are built in: nothing to install or
configure, and the same in memory and on disk. They are exported, with the
version of TypeScript they belong to:

```ts
import { getStandardLibrary } from "dart_bindgen";

const library = getStandardLibrary();
console.log(library.typescriptVersion); // e.g. "6.0.2"
console.log(Object.keys(library.files).includes("lib.dom.d.ts")); // true
console.log(library.files["lib.es5.d.ts"].length);
```

Everything exported from the two entries follows semver; the IR, `ts-morph` and
TypeScript objects are in no public type.

## Developing

```bash
pnpm install
pnpm test                 # unit, smoke, conformance and h3-golden tests
pnpm test:dart            # both targets: dart analyze + dart2js/dart2wasm runtime probes (needs a Dart SDK)
pnpm test:dart:jsinterop  # the dart:js_interop target alone
pnpm test:e2e             # generated bindings run against real h3-js, three and leaflet (needs Dart)
pnpm test:incremental     # watch mode must equal a cold build after every scripted edit
pnpm test:parity          # files and CLI output equal the published dart_bindgen@1.1.1 (opt-in, ~2 min)
pnpm test:browser         # the library entry in headless Chrome equals Node's output (opt-in; needs Chrome)
pnpm bench                # watch rebuild latency per corpus, each build verified
pnpm browser-types        # platform-type registry checked against the installed Dart SDK
pnpm web-types            # js_interop's package:web registry checked against package:web
pnpm real-packages        # both outputs on real npm packages (docs/v2-real-packages.md)
pnpm test:stress          # the full 1,729-file corpus (opt-in, ~2 min)
pnpm exec tsc --noEmit
pnpm build
```

Two internal instruments consume the compiler's output without being part of
it (they are not in the published bundle):

```bash
pnpm graph -d "def_files/leaflet/*.d.ts" -o graph.svg   # dependency graph; red nodes are broken links
pnpm ir -d "def_files/h3/h3.d.ts" -o h3.ir.json          # the linked IR as JSON
```

See [`ROADMAP.md`](ROADMAP.md) for direction, [`docs/`](docs/README.md) for the
design, decisions and milestone status, and
[`docs/hardening/findings.md`](docs/hardening/findings.md) for every known
defect with a stable ID. Bug reports and pull requests are welcome:

*   [Create a Bug Report or Issue](https://github.com/codewithsam110g/dart_bindgen/issues/new)
*   [Start a Discussion](https://github.com/codewithsam110g/dart_bindgen/discussions)

---

## Author

Made with ❤️, a lot of coffee, and a deep belief in good tooling by [@codewithsam110g](https://github.com/codewithsam110g).
