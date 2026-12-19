# Real packages, both output formats

The Dart gates check fixture sets written for the purpose. This run checks what
users will feed the generator: 26 widely used npm packages, each generated in
both output formats, analyzed with `dart analyze`, and compiled under dart2js
with a program that imports every generated library. dart2js checks the static
rules of `dart:js_interop`, which `dart analyze` leaves out.

Run on 2026-12-12 with Dart SDK 3.13.7, `package:js` 0.6.7 and `package:web`
1.1.2. The instrument is `tools/realPackages.ts` (`pnpm real-packages`); its
header says how to run it.

## Result

| Output | Packages that compile under dart2js | Analyzer errors | Generator errors |
|---|---|---|---|
| `js_interop` | **26 of 26** | **0** | 0 |
| `package:js` | 9 of 26 | 1,592 | 0 |

The generator never threw and never returned a generation error, in either
format. It wrote 2,436 libraries in `package:js` output and 2,429 in
`js_interop` output, in about 23 and 21 seconds of generation.

| Package | Version | Libraries (`package:js` / `js_interop`) | `package:js` errors | `package:js` dart2js | `js_interop` errors | `js_interop` dart2js |
|---|---|---|---|---|---|---|
| h3-js | 4.5.0 | 1 / 1 | 0 | ok | 0 | ok |
| @types/leaflet | 1.9.23 | 3 / 3 | 0 | ok | 0 | ok |
| @types/three | 0.187.0 | 418 / 417 | 52 | failed | 0 | ok |
| chart.js | 4.6.3 | 88 / 87 | 7 | failed | 0 | ok |
| @types/d3 | 7.4.3 | 33 / 33 | 5 | failed | 0 | ok |
| maplibre-gl | 6.22.0 | 9 / 9 | 183 | failed | 0 | ok |
| pixi.js | 8.23.0 | 705 / 704 | 868 | failed | 0 | ok |
| @types/google.maps | 3.67.1 | 1 / 1 | 3 | failed | 0 | ok |
| monaco-editor | 0.58.0 | 1 / 1 | 4 | failed | 0 | ok |
| konva | 10.14.0 | 34 / 33 | 53 | failed | 0 | ok |
| phaser | 4.3.0 | 2 / 2 | 71 | failed | 0 | ok |
| pdfjs-dist | 6.5.438 | 56 / 56 | 22 | failed | 0 | ok |
| @types/lodash | 4.17.28 | 4 / 4 | 0 | ok | 0 | ok |
| rxjs | 7.8.2 | 190 / 190 | 32 | failed | 0 | ok |
| dayjs | 1.11.23 | 4 / 4 | 0 | ok | 0 | ok |
| socket.io-client | 4.8.4 | 24 / 24 | 18 | failed | 0 | ok |
| hls.js | 1.7.5 | 1 / 1 | 24 | failed | 0 | ok |
| marked | 18.4.1 | 1 / 1 | 0 | ok | 0 | ok |
| highlight.js | 11.12.0 | 1 / 1 | 0 | ok | 0 | ok |
| @types/jquery | 4.0.1 | 4 / 4 | 0 | ok | 0 | ok |
| ol | 10.11.0 | 176 / 175 | 48 | failed | 0 | ok |
| @types/howler | 2.2.13 | 1 / 1 | 2 | failed | 0 | ok |
| @types/matter-js | 0.20.2 | 1 / 1 | 0 | ok | 0 | ok |
| @codemirror/view | 6.44.3 | 4 / 3 | 1 | failed | 0 | ok |
| tone | 15.1.22 | 673 / 672 | 199 | failed | 0 | ok |
| cesium | 1.148.1 | 1 / 1 | 0 | ok | 0 | ok |

Entry points: the `types` file of each package, or `index.d.ts` for the
`@types` packages; `ol` adds `Map`, `View`, `layer/Tile` and `source/OSM`;
`--js-root` is the global the package's script build defines where its typings
are modules (listed in `tools/realPackages.ts`).

## What the run changed in the `js_interop` output

The first run compiled 14 of 26 packages in `js_interop` output. Each failure
was a TypeScript shape that `dart:js_interop` rejects; each fix is decision
D-35, pinned in `test/jsinterop-backend.test.ts` and analyzed, compiled and run
in the Dart gate (`def_files/synthetic/jsinterop/realworld`, with a runtime
probe).

| Shape (first seen in) | Dart's rule | What the output does now |
|---|---|---|
| A type argument TypeScript accepts structurally for a named bound (chart.js, ol, maplibre, konva, socket.io, tone, codemirror, monaco, pixi) | type arguments must be nominal subtypes of the bound | every bound is `JSAny?`, the TypeScript bound in a comment |
| An interface extending `Partial` of a class that implements it; a global interface extending the module class of its own name (pixi, three, howler) | an extension type cannot implement itself | the supertype that closes the loop is left out (`HERITAGE_CYCLE`) |
| Read-only members whose supertypes have setters of other types; two supertypes with their own declarations of one setter (pixi, tone) | a getter hides inherited getters only; inherited setters must agree and take the getter's type | the type declares the setter too, with the getter's type, or restates the setter with the getter |
| A DOM event subclass whose project supertype already is a DOM event and redeclares DOM members (pixi's federated events) | members from two supertypes must be one declaration | the second `package:web` supertype is left out (`HERITAGE_OVERLAP`) |
| One generic interface reached with two sets of type arguments (pixi) | a type cannot implement `I<A>` and `I<B>` | the later supertype is left out (`HERITAGE_GENERIC_CONFLICT`) |
| An import prefix named like a member or parameter (konva's `node`, socket.io's `socket`) or a built-in identifier (ol's `static`) | a local name shadows a prefix; built-in identifiers cannot be prefixes | prefixes avoid every name the library's code uses and every built-in identifier |
| A call signature over a union typedef or returning `Event & T` (d3, jquery) | `.toJS` / `.toDart` exist on Dart primitives only | only Dart primitives, and typedefs of them, are converted |

The `package:js` output is unchanged by all of this. Besides the whole v1 gate
on the v2 branch, the `package:js` output of three.js, PixiJS, Tone.js,
Chart.js and OpenLayers from the v2 branch was compared with the v1 branch's:
the 2,060 files are byte-identical.

## What is left in the `js_interop` output

No errors. In the 2026-12-12 baseline run, three kinds of warning and info appeared from the declarations themselves:

- `UNUSED_ELEMENT` (4) and `UNUSED_ELEMENT_PARAMETER` (1), in chart.js:
  exported overloaded functions whose TypeScript names start with `_` were emitted as Dart-private names; subsequent `js_interop` fixes (D-34) rename overloaded leading-underscore exports to `$name` public names so they are callable from other libraries.
- `DOC_DIRECTIVE_UNKNOWN` (maplibre, 16): the TypeScript doc tag
  `{@inheritDoc}` was copied into the doc comment, where Dart reads it as a doc
  directive; `js_interop` now strips `{@inheritDoc}` tags from emitted doc comments (D-34).

The generator's own diagnostics, for declarations it could not bind
faithfully, in `js_interop` output: `EXPORT_ROUTE_MISSING` 599, `HERITAGE_DROPPED` 573,
`CONSTRUCT_SIGNATURE_UNSUPPORTED` 91, `HERITAGE_CYCLE` 36,
`NAMESPACE_REEXPORT_NOT_FORWARDED` 9, `HERITAGE_OVERLAP` 3,
`PUBLIC_NAME_UNAVAILABLE` 3, `HERITAGE_GENERIC_CONFLICT` 2,
`EXPORT_PATH_CONFLICT` 2, `ANONYMOUS_DEFAULT_NOT_BOUND` 1 and
`AMBIENT_MODULE_UNROOTED` 1. The `package:js` output reports the same export
codes, with `HERITAGE_DROPPED` 638, `CONSTRUCT_SIGNATURE_UNSUPPORTED` 95 and
`NATIVE_NAME_CONFLICT` 2, and none of the three new heritage codes.

## The `package:js` output on these packages

v1's output is held byte-identical to what it was (and, for the documented
cases, to js_facade_gen's), so these results describe v1 as released. 17 of
the 26 packages do not compile. The errors by kind:

| Error | Count |
|---|---|
| `DUPLICATE_DEFINITION` | 405 |
| `INVALID_USE_OF_COVARIANT_IN_EXTENSION` | 333 |
| `CONFLICTING_METHOD_AND_FIELD` | 221 |
| `INVALID_OVERRIDE` | 213 |
| `TYPE_ARGUMENT_NOT_MATCHING_BOUNDS` | 147 |
| `INVALID_IMPLEMENTATION_OVERRIDE` | 60 |
| `UNDEFINED_CLASS` | 50 |
| `RECURSIVE_INTERFACE_INHERITANCE` | 38 |
| `CONFLICTING_FIELD_AND_METHOD` | 30 |
| `NON_TYPE_AS_TYPE_ARGUMENT` | 18 |
| `INCONSISTENT_INHERITANCE` | 14 |
| `NON_ABSTRACT_CLASS_INHERITS_ABSTRACT_MEMBER` | 12 |
| `NOT_INSTANTIATED_BOUND` | 12 |
| `IMPLEMENTS_SUPER_CLASS` | 11 |
| `GETTER_NOT_SUBTYPE_SETTER_TYPES` | 9 |
| `INCONSISTENT_INHERITANCE_GETTER_AND_METHOD` | 6 |
| `PREFIX_SHADOWED_BY_LOCAL_DECLARATION` | 6 |
| `CONFLICTING_INHERITED_METHOD_AND_SETTER` | 3 |
| `CONFLICTING_GENERIC_INTERFACES` | 2 |
| `TYPE_ALIAS_CANNOT_REFERENCE_ITSELF` | 1 |
| `BUILT_IN_IDENTIFIER_IN_DECLARATION` | 1 |

Most are Dart class rules that extension types do not have: every override
must be a valid override, a field cannot share a name with a method, a
`covariant` parameter is not allowed in an extension, and a class cannot
inherit from itself. Per D-35, v1's `package:js` output is held byte-identical
for 1.0.0 parity; new projects targeting modern Dart should use `--target js_interop`.

## Reproducing

```sh
mkdir real && cd real && npm init -y
npm install --ignore-scripts h3-js @types/leaflet @types/three chart.js @types/d3 maplibre-gl pixi.js \
  @types/google.maps monaco-editor konva phaser pdfjs-dist @types/lodash rxjs dayjs socket.io-client \
  hls.js marked highlight.js @types/jquery ol @types/howler @types/matter-js @codemirror/view tone cesium
cd ../dart_bindgen
pnpm real-packages --modules ../real/node_modules --out ../real-output
```

Versions move; the table above is for the versions it names.
