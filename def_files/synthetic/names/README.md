# Name allocation fixtures (HG-6)

Each file holds the trigger of the HG-6 findings in the shape a real declaration file has it. The Dart gate
(`pnpm test:dart`, set `names`) analyzes the generated Dart (0 diagnostics, `test/dart/baseline.json`), and one test
compiles `main.dart` with dart2js and runs it against `probe.js`, comparing the output with `main.expected`, so every
renamed member is shown to reach the key JavaScript uses.

| File | Findings |
|------|----------|
| `members.d.ts` | `CA-04` (`Object` member names, a valid `toString` override), `CA-05` (member named like its owner), `PLN-012` (a method named `call`; a call signature beside it), `PLN-008` (one key under two spellings, merged interfaces) |
| `params.d.ts` | `DAR-005` (keyword and colliding destructured names, rest expansion), `PLN-012` in a class with a rest constructor |
| `heritage.d.ts` | `DAR-006` (arity through two levels), `PLN-005` (generic override), `DAR-007` (hoisted static versus a free function), `PLN-010` (private constructor over a superclass that needs arguments) |
| `aliases.d.ts` | `DAR-008` (a minted alias renamed by allocation) |
| `anon.d.ts` | `CA-25` (scopes `A` and `A$`, and a declaration named like a hoisted literal) |
| `libname/{one,two}/index.d.ts` | `PLN-008`: two libraries with one generated `library` name, imported together |

`probe.js` holds a decoy wherever a wrong binding would read something else (a Dart `hashCode`, a nested path, the
other spelling of a key), so a mistake prints a different line, not an exception that might be caught.
