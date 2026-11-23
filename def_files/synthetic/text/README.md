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

`pnpm test:dart` runs all of it in a second Dart package with its own `HOME` (see
`test/dart/dart-gate.test.ts`): the Dart 3.13 analysis server crashes (`Duplicate reference key:
loadLibrary`) when two files in a package are named `a b.dart` and `a%20b.dart`, and has crashed
re-reading its cache for a library named `a#b.dart`, so these runs must not share the cache of
every other analysis. Do not add `a%20b` next to `a b` to the file-name matrix.

Not covered: a key that contains a dot (`"a.b"`, `1.50`) cannot be bound through `@JS("a.b")`:
`package:js` reads the string as a nested path (`o["a"]["b"]`, verified under dart2js). That is
older than this round and is reported, not fixed, here.
