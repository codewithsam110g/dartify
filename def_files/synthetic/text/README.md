# Text and URI legality (HG-5)

Whatever text a declaration file contains (comments, quoted names, file names), the generated
Dart must mean exactly what the TypeScript means and nothing more: documentation can never become
code, a file name can never break an `import`, a quoted or numeric property name binds the key
JavaScript uses, and no input character can be mistaken for the backend's own markers.
Findings `CA-32`/`DAR-022` (comments), `CA-11`/`DAR-014` (file names), `CA-12` (markers),
`DAR-013`/`T-11` (names and literal values).

The inputs of the hostile-text fixture are **not stored here**: a file with a lone CR or U+2028
in it is the first thing a checkout or an editor normalises, and some of its file names cannot
exist on every platform. `test/dart/hostile-text.ts` builds them; this folder holds what is
written by hand:

- `consumers/hostile_ok.dart` calls the names the fixture really declares and must analyze clean.
- `negative/*.dart` call the names the fixture's text tries to inject (`injectedDocLF`,
  `injectedKey`, `injectedPua`, ...) and must fail analysis; the gate lists the codes.
- `runtime/` is the dart2js probe for property keys: `probe.d.ts`, the JavaScript object
  `probe.js` it describes (with a decoy under every undecoded spelling), `main.dart` reading each
  key and `main.expected`.
- `jsutil/` is the dart2js probe for keys `package:js` cannot express (HD-26): instance members with
  a dotted, comma or empty key, statics and enum members that are not identifiers. `probe.js` holds
  the objects they read, with a decoy at the nested or misread path, bare and under `Root`;
  `main.dart` and `main_root.dart` (the same program against the library generated bare and with
  `--js-root Root`) read, write and call every form, and `main.expected` / `main_root.expected`
  also show where each write landed.

- `jsroutes/` is the dart2js probe for export routes `package:js` cannot express (HD-27): `probe.d.ts`,
  `barrel.d.ts` and `cross.d.ts` export functions, variables, classes (with subclasses in the same and
  another library, a private-constructor one among them), a generic class, an enum, an interface with a value
  companion and a namespace under names that are not identifiers (`export { f as "simple-alias" }`, a dotted
  `"sum.dot"`), and an alias of an alias through the barrel. `probe.js` has the objects each route reaches
  with a decoy at every misreading (`Root.simple - alias`, the nested `Root.sum.dot`, the local name);
  `main.dart` and `main_root.dart` call every form against the library generated bare and under
  `--js-root Root` (the same program except that a class reached through `js_util` has `D_s`, not `D.s`),
  and `main.expected` / `main_root.expected` also show where each write landed.

`pnpm test:dart` runs all of it in a second Dart package with its own `HOME` (see
`test/dart/dart-gate.test.ts`): the Dart 3.13 analysis server crashes (`Duplicate reference key:
loadLibrary`) when two files in a package are named `a b.dart` and `a%20b.dart`, and has crashed
re-reading its cache for a library named `a#b.dart`, so these runs must not share the cache of
every other analysis. Do not add `a%20b` next to `a b` to the file-name matrix.

A key `package:js` cannot express is read through `js_util` (HD-26): `package:js` reads `@JS("a.b")`
as the nested path `o["a"]["b"]`, so a dotted key (`"a.b"`, `1.50`) would bind the wrong property;
it cuts a key at a comma and reads the Dart name for the empty key; and dart2js crashes compiling a
static or enum binding whose path has a segment that is not an identifier (`E.light-blue`, `E.16`).

An export route `package:js` cannot express is read through `js_util` too (HD-27): `Root.simple-alias` is
compiled by dart2js to `self.Root.simple - alias` for a function or a variable and crashes it for a class
(`new #.Root.d-alias(#)`), and a dotted export name (`"sum.dot"`) would bind the nested path. A function or
variable is called or read on the longest valid prefix of its route by key; a class keeps an `@JS` annotation
only to type it, constructs through `callConstructor` and has its statics as accessors; Dart wants a
generative constructor behind a subclass's own, so a class built from factories keeps one that is never called.
