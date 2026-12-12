# Issues log

This lists problems found in hands-on testing or released builds (audit findings live in [hardening/findings.md](hardening/findings.md), not here), and which version or brief fixed each one. It's
documentation: work on a fix still goes through a brief in `milestones/`.

**Rules**

- IDs are `I-NN`, assigned in order and never reused.
- An entry gets **Found in** (a version or brief), **Platform** (or "all"), a short symptom, and **Status**: `Open`,
  `Fixed`, `Won't fix` (with the reason) or `Duplicate of I-NN`.
- When a cause is found, it's appended to the symptom as **Cause (brief-id):** …, so the entry tells the whole story.
- No private data or identifying details in an entry: describe the kind of data involved.

## Log

| ID | Found in | Platform | Symptom | Status | Fixed in |
|----|----------|----------|---------|--------|----------|
| I-01 | HG-3 Phase A | all | A user declaration that augments a browser type (`interface Window { myProp: string }`, in a script file or `declare global`) generates a standalone anonymous Dart class `Window` holding only the user's members: it silently shadows `dart:html`'s `Window` in that library, with no diagnostic. **Cause (HG-3):** the augmentation is treated as a new global declaration; nothing relates it to the SDK type `browserTypes.ts` maps the lib declaration to. Fix decided as HD-22 (typed extension on the SDK type), widened to core-mapped types and value companions by HD-23. | Fixed | HG-3 (`c06dd62`) |

## Risks and suggestions

Not defects: things that can bite under conditions the corpora don't exercise (**Risk**), or improvements nobody has
committed to (**Suggestion**). IDs are `RS-NN`, never reused. Each says where it was found and what would settle it. A
risk that turns into a real failure becomes an issue above (or a register finding) that cites its `RS` ID; a suggestion
that is taken up goes into a brief.

| ID | Kind | Found in | Description | Status |
|----|------|----------|-------------|--------|
| RS-01 | Risk | HG-2 | **Dual-package typings without a plain `.d.ts`.** A glob matching `x.d.mts` and `x.d.cts` with no `x.d.ts` (some bundlers emit only the two) stops the run with an output-collision error, since both map to `x.dart` (HD-04, HD-15). Fails loudly and writes nothing; workaround: narrow the glob or name one file. Possible fix: prefer `.d.mts` (the ESM typings a browser bundle loads) with the same notice the `.d.ts` rule prints; needs a decision refining HD-04. | Open |
| RS-02 | Risk | HG-2 | **Dependency typings in newer syntax.** Syntax errors in dependency files fail the run (HD-16), so a package whose typings use syntax newer than ts-morph's bundled TypeScript stops it. The e2e libraries (h3-js, leaflet, three) parse cleanly. Mitigation: keep ts-morph current; revisit if a real package hits it. | Accepted (HD-16) |
| RS-03 | Risk | HG-2 (behaviour predates it) | **Globs never reach `node_modules/`.** Glob patterns carry an `ignore: node_modules/**`, so `-d "node_modules/@types/x/*.d.ts"` matches nothing; since HG-2 that is a named warning (and exit 1 when nothing else is left) instead of a silent drop. Explicit paths into `node_modules` work. Possible fix: drop the ignore for a pattern that itself names `node_modules`. | Open |
| RS-04 | Risk | HG-2 | **Deep broken chains and memory.** Each indirect link result stores its full `viaChain`, so a very long, entirely broken dependency chain grows memory quadratically (predates HG-2; the cycle rewrite kept it). Real corpora are shallow. Possible fix: store the next hop only and expand the chain when reporting. | Open |
| RS-05 | Suggestion | HG-2 | three.js runs now always print `Link report: 1178 broken symbol(s)…` (the absent `webxr` and `@webgpu/types` packages; the count became correct with the cycle fix). The README's three.js usage could say why and how to clear it (install those type packages). | Open |
| RS-06 | Suggestion | HG-2 | `tools/graph.ts` and `tools/ir.ts` still accept only `.d.ts` explicit inputs and fail with "No .d.ts files"; they could reuse `collectInputs()` (`src/cliInputs.ts`). | Open |
| RS-07 | Suggestion | HG-2 | Watch mode prints the same report as a one-shot run but not the `-l` pipeline and module-resolution logs (`debug` is not passed to `WatchSession`). Candidate for HG-7 (watch state). | Open |
| RS-08 | Suggestion | HG-2 | `--help` lists the "js_facade_gen compatibility" group before the main options; list it last. | Open |
| RS-09 | Risk | HG-3 Phase A | **`export *` forwards the whole target library** (`export 'a.dart';`), so declarations the target's own export list omits stay visible to Dart consumers of the barrel. Possible fix: a `hide` list of the target's non-exported names. | Open |
| RS-10 | Risk | HG-3 Phase A | **Ambient modules in dependency files under a root.** With `--js-root R`, an ambient `declare module "fs"` pulled in from a dependency (e.g. `@types/node`) now binds `R.<name>` with route diagnostics (HD-17, HD-20), where it bound `fs.<name>` before; both are guesses for a browser. Possible fix: apply the root only to ambient modules declared in input files. | Open |
| RS-11 | Risk | HG-3 Phase A | **`import x = require("…")` and `export import x = …` are not followed by the export graph**; an export list that depends on one reports `MODULE_EXPORT_UNRESOLVED` (visible, not silent). | Open |
| RS-12 | Suggestion | HG-3 Phase A | Barrel output formatting (predates HG-3, kept byte-exact): the `export` block runs straight into the body with no blank line, and export-only barrels end without a trailing newline. Fix in a change that re-baselines snapshots deliberately. | Open |
| RS-13 | Suggestion | HG-3 Phase A | Documented corpus size drifted: docs say 1,654 `.d.ts` files, 1,661 are tracked (1,676 with the HG-3 fixtures). Re-measure at HG-8 (`CA-21`). | Closed (HG-8: 1,726 tracked `.d.ts` files, every document updated) |
| RS-14 | Risk | HG-3 Phase B | **Augmented lib types with no Dart mapping** (`interface Math { … }`, `HTMLElementTagNameMap`) become one merged class holding only the project's members, so references to them see only those members, not the lib's. Nothing in the SDK is shadowed (there is no SDK type), and Phase A behaved the same. Possible fix: bind the class to the global (`@JS("Math")`) and say in a diagnostic that only the project's members are bound. | Open |
| RS-15 | Risk | HG-3 fix1 | **Bare type-parameter results in augmentations.** `callMethod<T>` / `getProperty<T>` where `T` is instantiated with a list type (an `Array<T>` augmentation used on `List<List<String>>`) fails the same dart2js cast that HD-23's list copy fixes for concrete list types. | Open |
| RS-16 | Suggestion | HG-3 fix1 | Augmentations of primitive-mapped types (`String`, `Number`, `Boolean`) emit setters, which are meaningless on primitives (a data property throws in strict mode, an accessor is ignored). Skip them with a diagnostic. | Open |
| RS-17 | Risk | HG-3 fix1 | **`Function` augmentations reach only JavaScript functions**: called on a Dart closure, the `js_util` member throws `NoSuchMethodError` (scratch probe). Document, or diagnose at the declaration. | Open |
| RS-18 | Risk | HG-3 fix1 | **SDK types that may not be JavaScript objects** (`dart:math` `Rectangle`, mapped from `ClientRect`/`DOMRect`): an augmentation extension reads them with `js_util`, which fails on a pure Dart value. Not verified at runtime. | Open |
| RS-19 | Suggestion | HG-3 fix1 | Augmentation extensions on `String`, `Object`, `Function` are named `JS$StringAugment` etc. (the allocator's collision-free rename); allocate them without the `JS$` prefix. `Promise`/`PromiseLike` are not augmentable today (`Promise` lowers to a generated class). The `Date` half is closed: HG-4 made `interface Date { … }` an extension on `JSDate` (HD-24). | Open (the `JS$` prefix and `Promise`; `Date` done in HG-4) |
| RS-20 | Risk | HG-4 Phase A | **JavaScript arrays are `JSArray<dynamic>` under dart2js.** A value typed `List<X>` that comes from JavaScript (`List<JSDate> dates()`) is a `JSArray<dynamic>` at runtime, so a typed closure over it (`dates().map((JSDate d) => d.getTime())`) throws `(JSDate) => num is not a subtype of (dynamic) => num`; untyped closures and `for` loops work. Existing behaviour for every `List<T>` returned from JavaScript, not specific to HG-4; same root as `RS-15`. Document, or copy at the boundary as HD-23 does for augmentations. | Open |
| RS-21 | Risk | HG-4 Phase B | **A `this`-typed result of an `Array<T>` augmentation is a copy.** Since CA-26, `self(): this` in `interface Array<T>` lowers to `List<T>`, and HD-23's typed-list conversion returns `List<T>.from(…)`, so identity is lost (a fluent call then mutates the copy); before HG-4 it was an uncopied `List<dynamic>`. Option: return the receiver for `this`-typed results. | Open |
| RS-22 | Suggestion | HG-5 | **Computed literal keys** (`["a-b"]`, `[0x10]`) stay an unsupported diagnostic under D-25, although their key is fixed; binding them as plain keys is a few lines in `parser/propertyKey.ts`. 0 corpus occurrences. Needs a decision refining D-25. | Open |
| RS-23 | Risk | HG-5 | **The Dart 3.13.5 analyzer crashes** (`Duplicate reference key: loadLibrary`) on a library file named `a#b.dart` analyzed repeatedly against a persistent cache (flaky), and on `a b.dart` beside `a%20b.dart` in one package. Not a dartify defect: the text-legality gate analyzes with its own `HOME`, and since HG-6 (`PLN-011`, Dart 3.13.7) so does the negative-consumer test; see `docs/procedures/dart-analyze-single-file.md`. Revisit at the next SDK bump (HD-08). | Open |
| RS-24 | Suggestion | HG-5 fix2 | **Statics and enum members reached through `js_util` (HD-26, HD-27) are top-level accessors** (`D_s`, `En_A`), so a class's API differs between bare and rooted output when only its route is affected. A `static` member with a `js_util` body inside the `@JS` class compiles and runs under dart2js (scratch probe), which would keep `D.s` / `En.A`. Needs a decision superseding that part of HD-26/HD-27. | Open |
| RS-25 | Suggestion | HG-7 | **The CLI watches only the inputs' common directory**: a file the program imports from outside it (`../shared/x.d.ts`) is regenerated when an input changes, but editing it alone triggers no rebuild. Fixed in HG-7: the CLI also watches the directory of every file the last build read outside the inputs' directory and outside `node_modules` (`WatchSession.sourceFiles`). | Closed (HG-7) |
