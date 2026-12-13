# HG-5 brief: text and URI legality

**Status:** Done (2026-11-23, merged into `refactor/orchestration`)
**Implementer:** a fresh `implementer` (agent default).
**Branch:** `hg-5`, in a worktree the planner creates from `refactor/orchestration`.
**Decisions:** D-09, D-11, D-14, D-16, D-25, D-26, D-27. No new decision: each item below follows from these and from
the central-escaper rule of finding `E-32` (every emitted string goes through one escaper).
**Read first:** `docs/process.md` (guardrails P1–P8, especially P5 and P6), this brief, `docs/decisions.md` (the index),
the log entries above, `docs/architecture.md` (Components, Invariants), `docs/hardening/findings.md` (the HG-5 rows),
and the finding records: `docs/hardening/audits/01-closing-17e8aa9/review/findings.md` (CA-11, CA-12),
`docs/hardening/audits/01-closing-17e8aa9/verification-pass1.md` (CA-32), `docs/hardening/audits/02-release-17e8aa9/review/findings.md`
(DAR-013, DAR-014, DAR-022: each has a "Minimal trigger"), and `docs/hardening/stage-register/04-parser-type.md` (T-11).
**Reproducers (read-only; the `/audit/` rule is lifted for these paths only):** `audit/10-closing-17e8aa9/fixtures/backend/lonecr/`,
`…/backend/filenames/`, `…/backend/pua/`, and under `audit/10-release-17e8aa9/probes/`: `outputs/{escaped-member,hash-uri,quote-uri,multiline-fallback}/`,
`controls/{cr-doc,crlf-doc-control,escape-control,uri-control}/`. Turn them into tests and fixtures under `test/` or
`def_files/synthetic/`; never modify `/audit/`.
Code: `src/engine/emitter/packagejs/text.ts` (`dartString`, `dartDocLines`, `codeSpan`),
`src/engine/emitter/packagejs/library.ts` (placeholder tokens, `siblingUri`, import rendering, `finish`),
`src/engine/emitter/packagejs/index.ts` (export directives, `EXPORTS_MARKER`), `src/engine/emitter/packagejs/types.ts`
(the `/* … */` type comments and token stripping around line 380), `src/engine/emitter/packagejs/declarations.ts`
(`unquote`, member annotations, `//` comments), `src/symbol/exports.ts` (`unquote` for export names),
`src/engine/parser/type/literals.ts` (T-11), `src/engine/parser/enum.ts` (string enum fallback).

## Outcome

Whatever text a declaration file contains (comments, quoted names, file names), the generated Dart means exactly what
the TypeScript means and nothing more. Documentation can never turn into code, a file name can never break an
`import`, a quoted or numeric property name binds the JavaScript key the runtime actually uses, and no input character
can be mistaken for the emitter's internal markers.

The planner reproduced every trigger on `f92624c` (2026-11-23): a lone CR leaves `external void injected();` outside
the `///` comment; `import 'it's.dart'`, `import 'cost$x.dart'` and `import 'a#b.dart'` are emitted raw; a doc
` 0  Foo ` becomes `Foo`; `"q\"t"` binds `@JS("q\\\"t")`, `"\x41"` binds `"\\x41"`, `0x10` binds
`"0x10"` (JavaScript's key is `"16"`), `1e3` binds `"1e3"` (key `"1000"`). `"ab"` already binds `"ab"`: find out
why, so the fix is one rule and not two.

## Items

| ID | Item |
|----|------|
| HG5-1 | **Comments carry text, never code** (CA-32, DAR-022). Every emitted comment that contains input-derived text goes through one renderer per comment form, so no input can end the comment early or start code: `///` and `//` lines split on every line terminator TypeScript or Dart recognises (LF, CR, CRLF, U+2028, U+2029), each piece prefixed; `/* … */` comments never contain `*/` from input (nor an unbalanced `/*`, which nests in Dart). P6: list every site that writes input text into a comment (JSDoc, "Not settable through the factory", public-name docs, typedef docs, `HERITAGE_DROPPED`, `// ERROR emitting …` markers with exception text, `/* original */` type comments, the `export * as ns` pointer) and route each through the renderer. Note that HG5-4's decoded names can contain real newlines and `*/`, so the renderer is what keeps HG5-4 safe. |
| HG5-2 | **File names in directives** (CA-11, DAR-014). Every `import`/`export` URI (sibling libraries, the shared support library, `export * as ns` pointers) is the relative path of the file the emitter actually wrote, percent-encoded per path segment where URI syntax requires it (at least `#`, `?`, `%`, space, non-ASCII, and anything else your test shows Dart resolves differently), then written through the central Dart-string escaper (`'`, `$`, `\`). Prove with the analyzer and dart2js on files named with `'`, `$`, `#`, `%`, `?`, a space, `ü` and `{}` that import each other and are imported by a consumer; `library` names stay valid identifiers as today. Watch: one differential edit to a file with such a name. |
| HG5-3 | **Internal markers cannot come from input** (CA-12). No input text can be read as an import, support, export or type-comment placeholder (U+E000–U+E004, U+E010–U+E011 today, and the token stripping in `types.ts`). The mechanism is yours (escape the sentinel range in all input-derived text before it reaches the library body, or tokens input cannot contain) — choose and justify. Constraints: a Dart string literal keeps the input's exact code points (`\u{e000}` escapes); a doc comment may show an escaped form. Test: private-use sequences in a doc, a quoted member name, a string enum value and a module specifier, in a library that has imports and support, leave the output identical to the same input without them except for that text. |
| HG5-4 | **Property names are the runtime keys** (DAR-013). A quoted name binds its decoded value (`"q\"t"` → `q"t`, `"\x41"` → `A`, `"nl\nx"` → a key with a newline, written through `dartString`); a numeric name binds JavaScript's canonical property key (`0x10` → `"16"`, `1e3` → `"1000"`, `1.50` → `"1.5"`); the TypeScript checker or AST supplies the value (`getLiteralValue`, the symbol name), never a regex over source text. P6: every site that strips quotes or reads a name's text: interface and class members, object-literal members, enum members, export and import specifiers (`export { x as "a-b" }`), ambient module specifiers, computed keys that are literals (D-25 keeps symbol keys unsupported). Dart identifiers derived from these names keep today's sanitisation; collisions after decoding are HG-6's. Runtime probe (P5): a JS object with keys `ab`, `q"t`, `A`, `16`, `1000` and a newline key, read through the generated getters under dart2js. |
| HG5-5 | **Literal values decoded** (T-11). String literal types and the string enum fallback carry the decoded value in the IR (`"a\"b"` → `a"b`), from the AST, not `slice(1, -1)`. Literal values are not emitted today, so prove it at the IR level (`pnpm ir` or a unit test on the parser), and say whether anything downstream reads `literalValue`. |
| HG5-6 | **Tests.** Each finding's trigger; one hostile-text fixture that puts LF, CR, CRLF, U+2028, U+2029, `*/`, `/*`, `'`, `"`, `$`, `\`, a backtick run and private-use characters into every text position (doc, quoted member, enum string value, export alias, module specifier, file name) and asserts that the output is analyzer-clean **and** declares no top-level or member name that the input did not declare (a consumer calling an injected name must fail analysis); the HG5-2 file-name matrix through the Dart gate; the HG5-4 runtime probe. Snapshot and corpus output unchanged except where a finding explains it. |
| HG5-7 | **Docs.** `README.md` where it describes names, doc comments or file names; `docs/architecture.md` if a component's responsibility changed (the escaper's reach); `docs/process.md` → Verification counts. Propose `CHANGELOG.md` lines, including every user-visible output change. |

## Allowed dependencies

None new.

## Non-goals (binding)

- Dart name collisions and keyword handling after decoding (`CA-04`, `CA-05`, `DAR-005`–`DAR-008`, `CA-25`, `PLN-005`):
  HG-6. Report collisions you see.
- Watch root and watch state (`CA-02`, `CA-15`, `DAR-016`, `DAR-017`): HG-7. Documented numbers and records (`CA-21`…):
  HG-8.
- Emitting literal values as Dart constants (T-11 is about the IR value only).
- No new decisions: if an item needs one, stop that item and report with evidence. No edits to `docs/decisions*.md`,
  `docs/hardening/decisions*.md`, `docs/hardening/findings.md`, `docs/issues.md`, `CHANGELOG.md` or this brief. No git
  operations, including read-only ones.

## Acceptance

1. The gate in `docs/process.md` passes (`tsc`, `pnpm test`, S2–S5, `test:dart`, `test:incremental`, `test:e2e`,
   `pnpm build`); `pnpm test:stress` passes once at the end.
2. Every HG5-6 test exists and passes; a representative trigger per finding is shown failing on `refactor/orchestration`
   (via a temporary copy outside the repo).
3. The runtime probe passes under dart2js; the hostile-text fixture's negative consumer fails analysis.
4. Every changed snapshot, baseline, ledger or golden hunk is accounted for by kind and count; h3 is byte-identical
   unless a finding explains a hunk; the analyzer census stays at 0 errors / 0 warnings on every gated corpus.
5. The P6 site lists (HG5-1, HG5-4) and the HG5-3 mechanism are in the report.
6. By hand from the built CLI, quoted in the report: the lone-CR trigger, the `it's`/`cost$x`/`a#b` imports, the
   private-use doc, and the `Weird`/`N` member annotations from the outcome above.

## Planner rulings

**Review (2026-11-23).** Planner reran `tsc` (clean), `pnpm test` (728/20) and `pnpm test:dart` (11/11); read the
source diff (15 files, +285/−145, plus `markers.ts` and `parser/propertyKey.ts`). The implementer generated every
fixture set, the 90 conformance cases and the 1,714 stress outputs on base and head: 0 of 2,302 differ.
- Accepted: HG5-1 to HG5-7 as built. One rule for keys: the parser reads the key from the AST into `jsName` once, the
  emitter never strips quotes; both `unquote` helpers are gone. `"a\u0062"` worked before only because a quoted name
  always differed from its Dart name and the delimiters were its only syntax.
- HG5-3 mechanism (escape the marker range at the three sinks `dartString`, `commentLines`, `blockComment`) accepted:
  no code point is unavailable to input, so tokens cannot be made collision-free. The two same-class leaks fixed with it
  (`$&`/`$'` in `String.replace`, brackets in a type comment hiding a public name) accepted.
- Deviations accepted: the scanner's numeric text instead of ts-morph's `getLiteralValue()` (wrong for `1e21`); bidi
  controls escaped like the markers (they draw analyzer warnings); factory and const-enum comments keep the source
  spelling; export-list descriptions quote with `JSON.stringify`; a builder for hostile files instead of committed
  files with lone CRs.
- Issue 1 (a key with a dot binds a nested path) and issue 2 (a static or enum key that is not a JavaScript identifier
  crashes dart2js): real, both present at baseline. Registered as `PLN-006` and `PLN-007`; the user agreed **HD-26**
  and a fix round, [fix1](HG-5-fix1.md).
- Issue 3 (computed literal keys `["a-b"]`): D-25 stands, no change; 0 corpus occurrences. Registered as a suggestion
  (`RS-22`).
- Issue 4 (Dart 3.13.5 analyzer crashes on `a#b.dart` with a persistent cache, and on `a b.dart` beside `a%20b.dart`):
  not a dartify defect; the gate isolates them with its own `HOME`. Registered as a risk (`RS-23`) and noted in
  `docs/procedures/dart-analyze-single-file.md` at merge.
- Issue 5 (collisions after decoding: two source names binding one key as two members, `library` names colliding):
  name allocation, registered as `PLN-008` for HG-6.
- Planner findings: none at blocker or should-fix grade beyond `PLN-006`/`PLN-007`.

## History
- Main round done 2026-11-23 (implementer report; checkpoint commit on `hg-5`). Gate: suite 728/20, S2 2/2, S3 2/2,
  S4 54/54, S5 3/3, Dart 11/11, incremental 11/11, e2e 3/3, build, stress 1,715 files. No existing output changed.
- fix1 ([brief](HG-5-fix1.md), HD-26): keys package:js cannot express bound through `js_util` (`PLN-006`, `PLN-007`).
- fix2 ([brief](HG-5-fix2.md), HD-27): export routes with non-identifier segments through `js_util` (`PLN-009`).
- Approved by the user and merged 2026-11-23 (`/d3-merge HG-5`); registers updated in the merge commit.
