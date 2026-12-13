# Detailed Audit Findings — dartify at `62f9beb`

Each finding carries a stable ID (`REL-001`…), severity (`critical | high | medium | low`), reach (`R` ordinary use / `M` multi-file / `A` adversarial / `T` test-only / `D` docs), status (`Verified incorrect | Incomplete | Unverified`), exact `file:line`, clearly separated **Static Evidence** and **Runtime Evidence**, and a concrete **Recommendation**.

---

## `REL-001` — `dart2wasm` `@JS(...)` keys containing `'`, `\`, or line terminators cause `.mjs` syntax errors, wrong property reads, and arbitrary JavaScript code injection

- **Severity:** `critical`
- **Reach:** `A` *(also hits `R` on any benign quoted key containing `'`, `\`, or `\n` under `dart2wasm`)*
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / text & runtime safety (`dart2wasm`)
- **Location:** `src/engine/emitter/jsinterop/declarations.ts:90-93` (`isInteropPath`), `src/engine/emitter/jsinterop/declarations.ts:383,415,438,452,502,518` (reusing `isInstanceKey` from `src/engine/emitter/packagejs/declarations.ts`)

### Summary
The `js_interop` backend assumes any key accepted by `packagejs`'s `isInstanceKey` (every non-empty string without `.` or `,`) is safe in `@JS("...")` for both `dart2js` and `dart2wasm`. While `dart2js` escapes these keys safely, `dart2wasm` (Dart SDK 3.13.5) interpolates non-identifier `@JS` keys raw inside single-quoted bracket notation `x0['...']` in the generated `.mjs` glue file without escaping `'`, `\`, or line terminators. Ordinary keys break Wasm loading or silently read the wrong JS property, and hostile `.d.ts` property keys achieve arbitrary JavaScript execution in the generated `.mjs` loader.

### Static Evidence
- `src/engine/emitter/jsinterop/declarations.ts:90-93`:
  ```ts
  export function isInteropPath(segments: readonly string[]): boolean {
    return segments.length > 0 && segments.every(isInstanceKey);
  }
  ```
- `isInstanceKey` only rejects `""`, `"."`, and `","`. It accepts `'`, `\`, `\n`, `\r`, `\u2028`, `\u2029`, `;`, `]`, `(`, `)`, etc.
- `test/dart/jsinterop-gate.test.ts:214-218` only runs `dart compile wasm` on an empty `void main() {}` (dead-code elimination strips unused trampolines and `.mjs` is never loaded or executed), and lines `283-290` run only `dart compile js` on `hostile` / `hostile_root`.

### Runtime Evidence
Reproduced with `audit/03-release-62f9beb/repro/gemini-repro/run_wasm_injection.ts` (`dart analyze`, `dart compile js`, `dart compile wasm`, Node `v24.22.1`, Dart `3.13.5`):

1. **Ordinary keys `"don't"`, `"back\\slash"`, `"line\nbreak"`:**
   - Emits `@JS("don't")`, `@JS("back\\slash")`, `@JS("line\nbreak")`.
   - `dart analyze`: 0 diagnostics; `dart compile js` + Node: prints `OK1 / OK2 / OK3`; `dart compile wasm`: **exit 0**.
   - Generated `p5_inj.mjs` contains invalid JS:
     ```js
     M: x0 => x0['line
     N: x0 => x0['back\slash'],
     O: x0 => x0['don't'],
     ```
   - Loading `p5_inj.mjs` under Node fails immediately with `SyntaxError: Invalid or unexpected token` (and `SyntaxError: Unexpected identifier 'y'` for `"x'y"` in `run_audit_repros_part3.ts`).
2. **Backslash key `"a\\b"` (`p5_bs`):**
   - `dart2js` prints `bs=BACKSLASH_OK`.
   - `dart2wasm` emits `M: x0 => x0['a\b'],` (interpreting `\b` as ASCII backspace `0x08`), which reads `undefined` instead of `b["a\\b"]` and crashes at runtime with `Invalid argument(s): JS reference is not a string` / `WebAssembly.Exception`.
3. **Arbitrary JavaScript execution (`p5_pwn`):**
   - Input `.d.ts`: `export interface Hostile { "a'] + (globalThis['PWNED_BY_DTS'] = 'EXECUTED_ARBITRARY_JS') + x0['a": string; }`
   - `dart analyze`: 0 diagnostics; `dart compile wasm`: **exit 0**.
   - Generated `p5_pwn.mjs`:
     ```js
     M: x0 => x0['a'] + (globalThis['PWNED_BY_DTS'] = 'EXECUTED_ARBITRARY_JS') + x0['a'],
     ```
   - Executing under Node prints:
     ```
     val=XEXECUTED_ARBITRARY_JSX
     PWNED_BY_DTS=EXECUTED_ARBITRARY_JS
     ```

### Recommendation
Replace `isInstanceKey` inside `src/engine/emitter/jsinterop/declarations.ts` with a `js_interop`-specific `isInteropKey(key)` that rejects keys containing `'`, `\`, `\n`, `\r`, `\u2028`, `\u2029` (or, simplest and safest, restricts `@JS` segments to plain JS identifiers `/^[A-Za-z_$][\w$]*$/` and routes all other keys through `dart:js_interop_unsafe` where `dartString(..., "'").toJS` escapes every character safely). Add a Node Wasm runtime probe in `test/dart/jsinterop-gate.test.ts` covering quoted/hostile keys.

---

## `REL-002` — `js_interop` emits a broken `external factory X();` constructor call instead of an object literal `{}` when a property-bag interface has only omitted keys

- **Severity:** `high`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / runtime interop correctness
- **Location:** `src/engine/emitter/jsinterop/declarations.ts:1617-1624`

### Summary
When a TypeScript property-bag interface has properties, none of which can be named parameters of an object-literal factory (e.g. quoted keys like `"a-b"` / HTTP headers / CSS custom properties, Dart keywords like `default`/`in`, or leading-underscore keys like `_id`), `emitInterface` emits `external factory BadKeys();` with zero parameters. In `dart:js_interop`, a parameterless `external factory` is NOT an object-literal factory — Dart compiles it as a JS constructor call (`new BadKeys()`), which crashes at runtime because the TypeScript interface does not exist as a JS constructor.

### Static Evidence
- `src/engine/emitter/jsinterop/declarations.ts:1617-1624`:
  ```ts
  const bag = propertyBag(declaration, inner);
  if (bag && bag.fields.length + bag.omitted.length > 0) {
    if (bag.omitted.length > 0) {
      owner.sink.body.push(...commentLines("//", `Not parameters of the factory, whose parameter names are the JavaScript keys; set after construction: ${bag.omitted.join(", ")}`, "  "));
    }
    const params = bag.fields.map((field) => `${field.required ? "required " : ""}${field.type} ${field.name}`);
    owner.sink.body.push(`  external factory ${name}(${params.length > 0 ? `{${params.join(", ")}}` : ""});`);
  }
  ```
- When `bag.fields.length === 0 && bag.omitted.length > 0`, `params` is empty and line 1623 emits `external factory BadKeys();`.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§3) and `run_audit_repros_part3.ts` (§3.1) on `export interface BadKeys { "a-b": string; default: number; }`:
- Emits:
  ```dart
  extension type BadKeys._(JSObject _$BadKeys) implements JSObject {
    // Not parameters of the factory, whose parameter names are the JavaScript keys; set after construction: "a-b", default
    external factory BadKeys();
    ...
  }
  ```
- `dart analyze`: 0 diagnostics. `dart compile js`: exit 0. `dart compile wasm`: exit 0.
- `dart2js` execution (`final o = BadKeys();`): crashes with `TypeError: init.G.BadKeys is not a constructor` at `var o = A._asJSObject(new init.G.BadKeys());`.
- `dart2wasm` generated `p2_cand03.mjs`: `M: () => new BadKeys(),` → crashes at runtime with uncaught `WebAssembly.Exception`.

### Recommendation
When `bag.fields.length === 0` (and `bag.omitted.length > 0`), emit a Dart factory that creates an empty JS object literal rather than an `external` constructor call:
```dart
factory BadKeys() => BadKeys._(JSObject());
```
(using `jsType("JSObject", inner)`). Add a `dart2js` + `dart2wasm` runtime test constructing and mutating an all-omitted-keys interface.

---

## `REL-003` — `62f9beb` `shapeKeys` optimization in `package:js` keys by `dartName` instead of `jsName`, breaking `1.0.0` byte parity and dropping structural `implements` clauses on real corpora

- **Severity:** `high`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** `package:js` emitter / performance optimization regression (`62f9beb`)
- **Location:** `src/engine/emitter/packagejs/declarations.ts:1049-1058` (vs `providedProperties` at `990-1003`)

### Summary
Commit `62f9beb` added a `shapeKeys()` pre-filter in `structuralConformances()` to speed up emission. In `packagejs/declarations.ts`, `providedProperties()` keys its map by `jsName(...)`, but `shapeKeys()` keys its map by `dartName(...)`. Whenever a structural shape interface has any property where `dartName !== jsName` (quoted keys, leading-`_` keys, Dart keywords like `in`/`default`, or `Object` members), `provided.get(key)` always misses and the `implements Shape` clause is silently dropped — breaking `1.0.0` byte-for-byte parity (`D-34`, `D-36`, `CLAUDE.md`) on `lib.dom.d.ts` and `typescript.d.ts`. Additionally, early shape rejection skips `emitType()`'s side-effect on `LibraryPlan.support`, changing fallback doc comments in 6 `def_files/three/` files.

### Static Evidence
- `src/engine/emitter/packagejs/declarations.ts:990-1003` (`providedProperties`): keys `into` by `jsName(property)` / `jsName(getter)` and `setters` by `jsName(s)`.
- `src/engine/emitter/packagejs/declarations.ts:1049-1058` (`shapeKeys`):
  ```ts
  for (const setter of decl.setAccessors) if (!setter.isStatic) setters.add(dartName(setter));
  for (const property of decl.properties) {
    if (property.isStatic) continue;
    const key = dartName(property);
    ...
  }
  for (const getter of decl.getAccessors) {
    if (getter.isStatic) continue;
    const key = dartName(getter);
    ...
  }
  ```
- `src/engine/emitter/packagejs/declarations.ts:1095`: `const own = provided.get(key);` looks up a `dartName` in a `jsName`-keyed map. (Note: `src/engine/emitter/jsinterop/declarations.ts:1091-1099` used `jsName` and does not have this key mismatch.)

### Runtime Evidence
Independently verified by extracting clean `ac25f51` (`1.0.0`) and `bc38f80` (`1.1.0` pre-perf) via `git archive` and diffing `package:js` output against `62f9beb` (`HEAD`) (`audit/03-release-62f9beb/repro/gemini-repro/parity_verify/`):

- **`ac25f51` vs `bc38f80`:** **100% byte-identical** on `shape.d.ts`, `def_files/lib.dom/lib.dom.d.ts`, `def_files/typescript/typescript.d.ts`, and `GTAOShader.d.ts`.
- **`bc38f80` vs `62f9beb`:**
  1. Minimal repro (`interface HasKeyword { in: number; label: string; } class Item { in: number; label: string; extra: boolean; }`): `class Item implements HasKeyword {` regresses to `class Item {`.
  2. `def_files/lib.dom/lib.dom.d.ts`: **17 diff hunks** dropping structural `implements` clauses (e.g. `DocumentEventMap` drops `ElementEventMap, OffscreenCanvasEventMap`; `HTMLBodyElementEventMap` drops `BroadcastChannelEventMap, MessageEventTargetEventMap, MessagePortEventMap, OffscreenCanvasEventMap` because event-map keys are quoted strings).
  3. `def_files/typescript/typescript.d.ts`: **10 diff hunks** dropping structural `implements` clauses (e.g. `FunctionOrConstructorTypeNodeBase`, `FunctionTypeNode`, `ConstructorTypeNode`, `NamedTupleMember`, `TypeOperatorNode`, `MappedTypeNode` drop `OptionalTypeNode, ParenthesizedTypeNode, RestTypeNode, InferTypeNode` due to `_typeNodeBrand`).
  4. `def_files/three/**/*.d.ts`: **6 files** (`GTAOShader.dart`, `PoissonDenoiseShader.dart`, `SSRShader.dart`, `GTAONode.dart`, `Lut3DNode.dart`, `SSGINode.dart`) change `/// Unresolved TypeScript reference \`IUniform<Vector2>\`` to `/// Unresolved TypeScript reference \`IUniform\`` due to `emitType()` side-effect ordering.

### Recommendation
Change `dartName` to `jsName` at `src/engine/emitter/packagejs/declarations.ts:1049,1052,1057` and add a regression test asserting `package:js` structural conformance for shapes containing keyword/quoted/leading-`_` properties. For the 6 `three` doc-comment shifts, either record the minor doc improvement deliberately or guard `structuralConformances` probes from mutating `plan.support` docs (for true parity).

---

## `REL-004` — `62f9beb` `MUST_ESCAPE_RE` fast path omits `EXPORTS_OPEN` (`\uE010`) and `EXPORTS_CLOSE` (`\uE011`), regressing `CA-12` and allowing `EXPORTS_MARKER` injection

- **Severity:** `high`
- **Reach:** `A`
- **Status:** `Verified incorrect`
- **Area:** Text legality / marker escaping (`62f9beb` perf regression of `CA-12`)
- **Location:** `src/engine/emitter/packagejs/text.ts:44` (vs `src/engine/emitter/packagejs/markers.ts:15-16`)

### Summary
Commit `62f9beb` added a regex pre-check `MUST_ESCAPE_RE` in `escapedForComment()` to skip per-character iteration when no marker or bidi control character is present. The regex covers `\uE000-\uE005` but omits `EXPORTS_OPEN = "\uE010"` and `EXPORTS_CLOSE = "\uE011"` from `markers.ts`. As a result, raw `\uE010`/`\uE011` in JSDoc or filenames bypass escaping in both `package:js` and `js_interop`, and a filename containing `\uE010EXPORTS\uE011` causes the barrel pass to splice `export '...'` directives into line 2 before `library`.

### Static Evidence
- `src/engine/emitter/packagejs/markers.ts:10-16`: defines `\uE000`–`\uE004` plus `EXPORTS_OPEN = "\uE010"` and `EXPORTS_CLOSE = "\uE011"`.
- `src/engine/emitter/packagejs/text.ts:44-48`:
  ```ts
  const MUST_ESCAPE_RE = /[\uE000-\uE005\u202A-\u202E\u2066-\u2069]/;
  function escapedForComment(text: string): string {
    if (!MUST_ESCAPE_RE.test(text)) return text;
    ...
  ```
- Both `packagejs/index.ts:342` and `jsinterop/index.ts:302` emit `commentLines("//", "Generated by dart_bindgen from " + basename(input.sourceFile))` on line 1, *before* `EXPORTS_MARKER` in the header; `draft.content.replace(EXPORTS_MARKER, ...)` (`packagejs/index.ts:118`, `jsinterop/index.ts:180`) replaces the *first* match.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§1):
- JSDoc `/** Marker \uE010EXPORTS\uE011 test */` outputs raw `\uE010` and `\uE011` unescaped (`c1a has raw E010? true has raw E011? true`).
- File `bad\uE010EXPORTS\uE011.d.ts` containing `export { a } from './a';` emits (in both `package:js` and `js_interop`):
  ```dart
  // Generated by dart_bindgen from bad
  export 'a.dart' show a;.d.ts
  // Do not edit directly

  @JS()
  library bad_EXPORTS_;

  import 'package:js/js.dart';
  \uE010EXPORTS\uE011
  ```
- `dart analyze` fails with **12 errors** (`EXPECTED_EXECUTABLE`, `LIBRARY_DIRECTIVE_NOT_FIRST`, `DIRECTIVE_AFTER_DECLARATION`, `ILLEGAL_CHARACTER '57360'`, `ILLEGAL_CHARACTER '57361'`).

### Recommendation
Export a regex (or character class) directly derived from `MARKER_CHARACTERS` in `markers.ts` so `MUST_ESCAPE_RE` cannot drift from `isMarker` (`[\uE000-\uE004\uE010\uE011\u202A-\u202E\u2066-\u2069]`), and add `EXPORTS_MARKER` (`\uE010`/`\uE011`) cases in JSDoc and filenames to `test/decl/text-legality.test.ts`.

---

## `REL-005` — `js_interop` host augmentations use `package:js`'s `sdkAugmentation` (`BROWSER_TYPES`), mis-emitting 708 `package:web` types + `Promise` as shadowing types, 93 legacy types onto `JSObject`, and crashing on `JSString` unsafe keys

- **Severity:** `high`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / host-type augmentations (`HD-22`, `HD-23`, `D-34`)
- **Location:** `src/engine/emitter/jsinterop/index.ts:17,138,361,363`; `src/engine/emitter/packagejs/program.ts:87,101,228-233`; `src/engine/emitter/jsinterop/declarations.ts:209,1654-1745`

### Summary
`js_interop` shares `ProgramIndex` and `sdkAugmentation()` from `packagejs/program.ts`. `sdkAugmentation()` queries `packagejs/types.ts`'s `sdkMapping()` (which uses legacy `dart:html` `BROWSER_TYPES`, 495 entries, and excludes `Promise`) instead of `jsinterop/types.ts`'s `jsMapping()` (`package:web` `WEB_TYPES`, 1,110 entries, plus `Promise` → `JSPromise`). This causes three distinct failures:

1. **708 `package:web` types not in `BROWSER_TYPES`** (e.g. `AbortController`, `AbortSignal`, `ResizeObserver`, `IntersectionObserver`, `ReadableStream`, `PointerEvent`, `ShadowRoot`, `TextEncoder`) and **`Promise<T>`**: augmenting one emits a standalone `extension type AbortController` / `extension type Promise<T>` that shadows `package:web` / `dart:js_interop` and strips all standard members (reintroducing `I-01` / `HD-22`).
2. **93 legacy `BROWSER_TYPES` not in `WEB_TYPES`** (e.g. `Body`, `ChildNode`, `AbstractWorker`, `Console`, `CSS`): `sdkAugmentation()` returns truthy, `emitAugmentation()` finds `jsMapping(identity) === undefined`, and emits `extension BodyAugment on JSObject` (polluting every `JSObject` in Dart), while use sites degrade to `typedef Body = JSAny?;` (which cannot even call `JSObject` extension methods without a cast).
3. **Primitive host augmentations (`String`, `Number`, `Boolean`) with non-`@JS` keys (`"a.b"`):** `emitAugmentation` emits `(this as JSObject).getProperty(...)` on `JSString` (`JSNumber`, `JSBoolean`), which compiles clean and crashes at runtime under `dart2js`.

### Static Evidence
- `src/engine/emitter/jsinterop/index.ts:17,138,361,363` imports `ProgramIndex` and `sdkAugmentation` from `../packagejs/program`.
- `src/engine/emitter/packagejs/program.ts:228-233` calls `sdkMapping(identity)` from `../packagejs/types`.
- `src/engine/emitter/jsinterop/declarations.ts:208-210`: `unsafeReceiver` casts `this` unconditionally to `(this as JSObject)`, even when `emitAugmentation` emits `extension JS$StringAugment on JSString`.
- Exact set difference (`run_audit_repros.ts` §0): `WEB_TYPES.size = 1110`, `BROWSER_TYPES = 495`, `|WEB_TYPES \ BROWSER_TYPES| = 708`, `|BROWSER_TYPES \ WEB_TYPES| = 93`.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§7), `run_audit_repros_part2.ts` (§2.5), and `run_audit_repros_part4.ts` (§4.2):
- `declare global { interface AbortController { myTag: string; } interface Promise<T> { myFinally(): Promise<T>; } } export declare function getAC(): AbortController;` emits shadowing `extension type AbortController._(JSObject _$AbortController) implements JSObject` and `extension type Promise<T extends JSAny?>._(JSObject _$Promise)` with no `package:web` import and no `JSPromise`.
- `declare global { interface Body { myBodyProp: string; } } export declare function useBody(b: Body): ChildNode;` emits `extension BodyAugment on JSObject` alongside `typedef Body = JSAny?;`.
- `export {}; declare global { interface String { "a.b": string; plainExt(): string; } }` emits `extension JS$StringAugment on JSString { String get JS$a_b => (this as JSObject).getProperty<JSString>('a.b'.toJS).toDart; ... }`. Under `dart2js`, `dart analyze` and `dart compile js` succeed (exit 0), then calling `"hello".toJS.JS$a_b` throws:
  ```
  TypeError: "hello": type 'String' is not a subtype of type 'JSObject'
  ```

### Recommendation
Pass a backend-specific `hasHostMapping` callback (defaulting to `sdkMapping` for `package:js`, and `jsMapping` for `js_interop`) into `ProgramIndex` and `sdkAugmentation`. In `jsinterop/declarations.ts` `emitAugmentation`, do not emit `(this as JSObject)` on primitive wrappers (`JSString`, `JSNumber`, `JSBoolean`): either report `AUGMENTATION_MEMBER_UNSUPPORTED` for non-`@JS` keys on primitives, or box through JS `Object(this)` before calling `getProperty`.

---

## `REL-006` — `declareTopLevel` misses `abstract final class` (`const enum` in `js_interop`) and token-prefixed unsafe top-level declarations (both backends)

- **Severity:** `high`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** Shared library planner / barrel export resolution (`package:js` & `js_interop`)
- **Location:** `src/engine/emitter/packagejs/index.ts:443-481` (`declareTopLevel`, lines `446`, `454`, `467`), called by `packagejs/index.ts:272,357` and `jsinterop/index.ts:227,312`

### Summary
`declareTopLevel()` parses emitted lines with regexes to populate `LibraryPlan.declared` (used for import prefixing, support-typedef collision avoidance, and `PUBLIC_NAME_UNAVAILABLE` checks) and `LibraryDraft.publicNames` (used by `resolveExports` to hide ambiguous barrel exports). It misses two declaration shapes:
1. **`abstract final class Name`** (emitted for every `const enum` in `js_interop` at `jsinterop/declarations.ts:1894`), because line 446 only matches `/^(?:abstract )?class ([A-Za-z_$][\w$]*)/`.
2. **Top-level unsafe functions/getters whose return type starts with an import token (`\uE000...`) or support token (`\uE003...`)** during pre-`finish` scanning (`packagejs/index.ts:272`, `jsinterop/index.ts:227`), because lines 454 and 467 require the line to start with `[A-Za-z_$]`.

### Static Evidence
- `src/engine/emitter/packagejs/index.ts:446`: `/^(?:abstract )?class ([A-Za-z_$][\w$]*)/` does not match `abstract final class Flags {`.
- `src/engine/emitter/packagejs/index.ts:454`: `/^(?!abstract\b)[A-Za-z_$][^()]*\sget ([A-Za-z_$][\w$]*)\s*(?:=>|\{)/` and line `467`: `/^[A-Za-z_$]/.test(line)` fail when the return type is an unresolved token such as `\uE0000\uE001HTMLElement\uE002 Window() => ...`.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§8) and `run_audit_repros_part2.ts` (§2.6):
1. **Barrel ambiguity (`c8a`, `js_interop`):** `a.d.ts` and `b.d.ts` both export `const enum Flags`; `index.d.ts` has `export * from './a'; export * from './b';`. `index.dart` emits `export 'a.dart'; export 'b.dart';` with no `hide Flags` → `dart analyze`, `dart compile js`, and `dart compile wasm` all fail with `ERROR AMBIGUOUS_EXPORT`.
2. **Support typedef & import collision (`c8b`, `js_interop`):** `export const enum StringOrNum { A = 1 } export declare function f(x: string | number): void; export const enum Window { B = 2 } export declare function w(x: globalThis.Window): void;` → emits both `abstract final class StringOrNum` and `typedef StringOrNum = JSAny?;` (**`ERROR DUPLICATE_DEFINITION`** in `dart analyze`/`dart2js`/`dart2wasm`) and leaves `import 'package:web/web.dart' show Window;` unprefixed (silently shadowing `package:web`'s `Window` with the enum, `WARNING UNUSED_IMPORT`).
3. **Token-prefixed unsafe top-level function (`c8c`, BOTH `js_interop` AND `package:js`):** `declare function Window(): HTMLElement; export { Window as "a.b" }; export declare function useWin(w: globalThis.Window): void;` under `--js-root Root` → emits `import 'package:web/web.dart' show HTMLElement, Window;` (or `dart:html`) unprefixed alongside `HTMLElement Window() => ...` → fails `dart analyze`, `dart compile js`, and `dart compile wasm` with **`ERROR NOT_A_TYPE (Window isn't a type)`** in both backends.

### Recommendation
1. Update `src/engine/emitter/packagejs/index.ts:446` to `/^(?:abstract\s+)?(?:final\s+)?class ([A-Za-z_$][\w$]*)/`.
2. In `declareTopLevel()`, normalize import and support marker tokens (e.g. `withoutImportTokens(line).replace(/\uE003\d+\uE004/g, "T")`) before running regexes on lines 445–480.

---

## `REL-007` — `js_interop` `computeHeritage` does not unwrap `Partial`/`Required`/`Readonly` in `projectParent`, breaking conflict redeclaration, partner setters, and generic-conflict pruning

- **Severity:** `high`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / heritage (`D-35`)
- **Location:** `src/engine/emitter/jsinterop/declarations.ts:633-642` (`projectParent`), `src/engine/emitter/jsinterop/declarations.ts:691-747` (`computeHeritage`)

### Summary
In `jsinterop/declarations.ts`, `heritageClause()`, `heritageFqn()`, and `isWebHeritage()` all unwrap `Partial<T>`, `Required<T>`, and `Readonly<T>` so an extension type implements `T`. However, `projectParent()` does not unwrap those wrappers. Consequently, `T` is emitted in the `implements` clause, but is missing from `heritage.parents` and skipped by `genericAncestry()`, `conflictingMembers()`, `partnerSetters()`, and `reachesWeb()`.

### Static Evidence
- `src/engine/emitter/jsinterop/declarations.ts:697-734`:
  - `heritageClause(Partial<A>)` returns `"A"` (via lines `662-667`).
  - `projectParent(Partial<A>)` calls `heritageTarget(Partial<A>)` which returns `undefined` because `Partial<A>` is a host utility type (`reference?.resolvedFQN` is absent).
  - Lines `712-733` (`genericAncestry`, `heritage.parents.push`) are skipped completely for `Partial<A>`.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§9) on:
```ts
export interface A { x: number; }
export interface B { x: string; }
export interface C extends Partial<A>, B {}
export interface Gen<T> { v: T; }
export interface D extends Partial<Gen<number>>, Gen<string> {}
export interface E extends Partial<A> { readonly x: string; }
```
Emits `implements A, B, JSObject`, `implements Gen<JSNumber>, Gen<JSString>, JSObject`, and `implements A, JSObject { external String get x; }` without conflict resolution, generic pruning, or partner setter. Fails `dart analyze`, `dart compile js`, and `dart compile wasm` with **5 errors**:
- `ERROR EXTENSION_TYPE_INHERITED_MEMBER_CONFLICT` (`C`, `x` and `x=`)
- `ERROR CONFLICTING_GENERIC_INTERFACES` (`D`, `Gen<JSNumber>` vs `Gen<JSString>`)
- `ERROR IMPLEMENTS_REPEATED` (`D`, `Gen`)
- `ERROR GETTER_NOT_SUBTYPE_SETTER_TYPES` (`E`, `String` vs `A.x` `num`)

### Recommendation
Unwrap `Partial`, `Required`, and `Readonly` inside `projectParent()` (returning the unwrapped `IRType` alongside `{ ir, target }` so `withSubstitution` and `genericAncestry` read the unwrapped `genericArgs`), and apply the same unwrapping in `heritageDependents()` (`src/watch.ts:886-896`) so watch mode tracks member edits through `Partial<Base>` as well.

---

## `REL-008` — Watch mode (`PLN-014`) still diverges from cold builds across `import { X as Y }` aliases in barrels and chained type aliases

- **Severity:** `high`
- **Reach:** `M`
- **Status:** `Incomplete` *(closing audit of `PLN-014` in `ac25f51`)*
- **Area:** Watch mode / incremental invalidation (`D-16`, `PLN-014`)
- **Location:** `src/watch.ts:816-865` (`forwardedThrough`, `facetReferencesAny`)

### Summary
The `PLN-014` fix in `ac25f51` added `forwardedThrough()` to propagate changed upstream symbol names through `export { X as Y } from`, `export *`, and type aliases. However, it only checks whether `incoming` contains the *local* identifier written in `export { local }` or on a type alias's RHS — it does not translate upstream names through local `import { Orig as Local } from './upstream'` bindings. As a result, editing an upstream declaration behind an import alias leaves downstream consumers stale in watch mode, violating `D-16` in both `package:js` and `js_interop`.

### Static Evidence
- `src/watch.ts:823-830`: for `export { Shade }` (no `from` clause), `element.propertyName` is `undefined`, so `local = "Shade"`. When upstream `a.d.ts` changes `Color`, `incoming` is `{"Color"}`, so `incoming.has("Shade")` is `false`.
- `src/watch.ts:852-865` (`facetReferencesAny`): inspects `type.reference?.writtenName ?? type.name` (`"E2"` for `import { E as E2 } from './a'; export type Alias = E2;`), which does not contain `"E"`, so `Alias` is not added to `outgoing`.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§11, `11A`) and `run_audit_repros_part2.ts` (§2.8, `2.8A`):
1. **Import-as-then-export barrel (`11A`, BOTH `package:js` AND `js_interop`):**
   - `a.d.ts`: `export enum Color { Red = 1 }` → edited to `export enum Color { Red = "red" }`
   - `b.d.ts`: `import { Color as Shade } from './a'; export { Shade };`
   - `c.d.ts`: `import { Shade } from './b'; export declare function paint(c: Shade): void;`
   - Watch output for `c.dart`: `external void paint(num c);` (stale!)
   - Cold output for `c.dart`: `external void paint(String c);`
2. **Import-as-then-type-alias (`2.8A`, `js_interop`):**
   - `a.d.ts`: `export enum E { A = 1 }` → edited to `export enum E { A = "a" }`
   - `b.d.ts`: `import { E as E2 } from './a'; export type Alias = E2;`
   - `c.d.ts`: `import { Alias } from './b'; export declare function list(xs: Alias[]): void;`
   - Watch output for `c.dart`: `external void list(JSArray<JSNumber> xs);` (stale!)
   - Cold output for `c.dart`: `external void list(JSArray<JSString> xs);`

### Recommendation
Record each file's import alias map (`sourceFile -> Map<importedName | "default" | "*", localName[]>`) on `FileState` during `regenerate()`, and translate `incoming` names through that map before calling `forwardedThrough()` / `facetReferencesAny()`. Add `import { X as Y }; export { Y }` and `import { X as Y }; export type Z = Y` cases to `test/watch-differential.test.ts`.

---

## `REL-009` — `js_interop` `emitMethod` passes `owner.context` instead of `context` (`owner.staticContext`) for unsafe static methods, causing `TYPE_PARAMETER_REFERENCED_BY_STATIC` errors

- **Severity:** `medium`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / generic static methods
- **Location:** `src/engine/emitter/jsinterop/declarations.ts:503`

### Summary
In `emitMethod`, callers pass `context = owner.staticContext` (where the enclosing class's type parameters are mapped to `JSAny?`) for static methods. However, the unsafe static branch at line 503 constructs `const site = { receiver: ownerObject(owner), context: owner.context }`, discarding `context` and re-introducing the class's type parameters into the static method signature.

### Static Evidence
- `src/engine/emitter/jsinterop/declarations.ts:500-509`:
  ```ts
  if (method.isStatic) {
    const binding = staticBinding(method, owner, name);
    if (!owner.expressible || !isInstanceKey(key)) {
      const site = { receiver: ownerObject(owner), context: owner.context };
      ...
      ...unsafeMethod(site, ...),
  ```
- `unsafeMethod()` (`line 232`) evaluates return and parameter types in `withTypeParams(site.context, callable.typeParams)`.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§10, `static_unsafe.dart`) on:
```ts
export interface T { a: number; }
export declare class Box<T> { static "a.b"(x: T): T; }
```
Emits `static T JS$a_b(T x) => _Box$object.callMethodVarArgs<T>('a.b'.toJS, <JSAny?>[x]);`. Fails `dart analyze`, `dart compile js`, and `dart compile wasm` with `ERROR TYPE_PARAMETER_REFERENCED_BY_STATIC` (`Static members can't reference type parameters of the class`).

### Recommendation
Change `context: owner.context` to `context` on `src/engine/emitter/jsinterop/declarations.ts:503`.

---

## `REL-010` — Members shadowing `dart:js_interop` / `package:web` types and enum members shadowing `dart:core` (`String`, `num`, `Object`) emit `UNDEFINED_CLASS` / `NOT_A_TYPE` compile errors

- **Severity:** `medium`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** Name shadowing / import prefixing (`js_interop`, and enum shadowing in `package:js`)
- **Location:** `src/engine/emitter/jsinterop/types.ts:54-56,561`; `src/engine/emitter/jsinterop/declarations.ts:1863,1887`; `src/engine/emitter/packagejs/declarations.ts:2594,2624`

### Summary
1. Inside a `js_interop` extension type, `core()` checks `context.shadowed` (every member Dart name of the type) to prefix `dart:core` types, but `jsType()` (`dart:js_interop`) and `host()` (`package:web`) do not. A member named `JSObject`, `JSArray`, `JSAny`, or `HTMLElement` shadows the unprefixed imported type inside the extension type body.
2. In `emitEnum` (both `js_interop` and `package:js`), `context.shadowed` is never populated with the enum's member names (`String`, `num`, `Object`), so `enum N { num = 1 }` and `const enum E { String = "a" }` shadow their own member value types.

### Static Evidence
- `src/engine/emitter/jsinterop/types.ts:54-56`: `jsType()` calls `context.plan.importName(JS_INTEROP, name)` without checking `context.shadowed`; line `561` calls `context.plan.importName(PACKAGE_WEB, web)` without checking `context.shadowed`.
- `src/engine/emitter/jsinterop/declarations.ts:1863,1887`: `core(valueType, context)` uses an unshadowed `context`, and line `1887` writes literal `"Object"`.
- `src/engine/emitter/packagejs/declarations.ts:2594,2624`: writes raw `${valueType}` without checking member shadowing.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§10) and `run_audit_repros_part2.ts` (§2.9):
- `member_shadow.d.ts` (`export interface Weird { JSObject: string; other: object; HTMLElement: number; el: globalThis.HTMLElement; }`): fails `dart analyze`, `dart compile js`, and `dart compile wasm` with **6 `ERROR UNDEFINED_CLASS`** (`'JSObject' isn't a type`, `'HTMLElement' isn't a type`).
- `enum_shadow.d.ts` (`export const enum E { String = "a" } export enum N { num = 1 }`): fails `dart analyze`, `dart compile js`, and `dart compile wasm` with `ERROR NOT_A_TYPE` (`String isn't a type`, `num isn't a type`) in **both** `js_interop` and `package:js`.

### Recommendation
Support a forced-prefix import request on `LibraryPlan` (or register `context.shadowed` names against import prefixes) whenever `jsType()` / `host()` emits a name present in `context.shadowed`. In `emitEnum` (both backends), populate `shadowed` with `declaration.members.map(dartName)` and emit `valueType` (including `Object`) through `core(...)`.

---

## `REL-011` — `js_interop` inherited getter vs child union setter and inherited `toString()` vs static `JS$toString` emit `GETTER_NOT_SUBTYPE_SETTER_TYPES` and `CONFLICTING_STATIC_AND_INSTANCE` errors

- **Severity:** `medium`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / extension type member rules
- **Location:** `src/engine/emitter/jsinterop/declarations.ts:566-576,912-933,989-1010`

### Summary
Two extension-type inheritance edge cases fail Dart analysis and compilation:
1. **Child setter-only over inherited getter:** `emitAccessors` aligns mismatched getter/setter types on the *same* class, and `partnerSetters` handles a child *getter* over inherited *setters*, but neither checks a child *setter-only* declaration over an inherited *getter*. When `Base` has `readonly x: number` (`num get x`) and `Sub extends Base` has `set x(v: number | string)` (`set x(NumOrString value)` where `NumOrString = JSAny?`), `num` is not a subtype of `JSAny?` in Dart.
2. **Inherited `toString()` vs child `static JS$toString`:** `Base` with `toString(): string` keeps IR `dartName = "toString"` from Phase 2, which `memberName()` emits as `JS$toString()`. However, `memberDartNames()` (`line 994`) reads raw `dartName(member)` (`"toString"`), so `Sub.instanceNames` omits `"JS$toString"`, failing to hoist `Sub`'s `static JS$toString` to top-level `Sub_JS$toString`.

### Static Evidence
- `src/engine/emitter/jsinterop/declarations.ts:566-576`: emits standalone setters directly without checking inherited getters.
- `src/engine/emitter/jsinterop/declarations.ts:993-995`: `memberDartNames` records `dartName(member)` rather than the `js_interop` emitted name (`OBJECT_MEMBERS.has(raw) ? "JS$" + raw : raw`).

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§10):
- `setter_inherit.d.ts`: fails `dart analyze`, `dart compile js`, and `dart compile wasm` with `ERROR GETTER_NOT_SUBTYPE_SETTER_TYPES` (`The return type of getter 'Base.x' is 'num' which isn't a subtype of the type 'NumOrString' of its setter 'x'`).
- `static_tostring.d.ts`: fails `dart analyze`, `dart compile js`, and `dart compile wasm` with `ERROR CONFLICTING_STATIC_AND_INSTANCE` (`Class 'Sub' can't define static member 'JS$toString' and have instance member 'Base.JS$toString' with the same name`).

### Recommendation
1. In `emitAccessors`, for setter-only members on an extension type with `heritage.parents`, check inherited getters for the same key and align the setter parameter type (or restate a compatible getter) when the types differ.
2. In `memberDartNames`, include `JS$${name}` for inherited instance members whose `dartName` is in `OBJECT_MEMBERS`.

---

## `REL-012` — `NonNullable<void> | null` emits illegal Dart syntax `void?` in both `package:js` and `js_interop`

- **Severity:** `medium`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** Type lowering (`package:js` & `js_interop`)
- **Location:** `src/engine/emitter/jsinterop/types.ts:545-554`; `src/engine/emitter/packagejs/types.ts:794-799`

### Summary
In both backends, lowering `NonNullable<T>` strips `?` from `inner.text` and forces `admitsNull: false`. When `T` is `void`, `inner.text` is `"void"`. A nullable outer type (`NonNullable<void> | null` or an optional parameter `x?: NonNullable<void>`) then appends `?`, producing illegal Dart syntax `void?`.

### Static Evidence
- `src/engine/emitter/jsinterop/types.ts:545-554`: checks only `if (inner.text === jsAny(context).text) return inner;`, not `inner.text === "void"` (nor `inner.admitsNull && !inner.text.endsWith("?")`).
- `src/engine/emitter/packagejs/types.ts:794-799`: calls `nullable(plain(stripNullable(inner.text)), type.isNullable)` unconditionally; `plain("void")` has `admitsNull: false`.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§5) and `run_audit_repros_part4.ts` (§4.3) on `export declare function nn(x: NonNullable<void> | null): void;`:
- Both `js_interop` and `package:js` emit `external void nn(void? x);`.
- Fails `dart analyze`, `dart compile js`, and `dart compile wasm` with `ERROR MISSING_IDENTIFIER` / `Error: Expected an identifier, but got '?'`.

### Recommendation
In both `jsinterop/types.ts` and `packagejs/types.ts`, return `inner` unchanged inside `NonNullable` when `inner.text === "void"` (or `inner.text === "dynamic"` / `inner.admitsNull && !inner.text.endsWith("?")`).

---

## `REL-013` — `js_interop` barrel re-exports of overloaded leading-underscore exports duplicate bindings under `JS$_...` and drop overloads on name collision

- **Severity:** `medium`
- **Reach:** `M`
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / public names & barrels (`D-34`, `HD-18`)
- **Location:** `src/engine/emitter/jsinterop/index.ts:64,73-110`; `src/engine/emitter/packagejs/publicNames.ts:154-164`

### Summary
For overloaded functions whose name starts with `_` (e.g. `_helper(a: number)` / `_helper(a: string)`), Phase 2's `renameOverloads` assigns `dartName = "_helper_1"`, `"_helper_2"` (skipping `legalDartName`), and `allocatePublicTopLevelNames` renames them to `$helper_1`, `$helper_2` (or `$helper_1_2` when `$helper_1` already exists). When a barrel re-exports `{ _helper }` from that file:
1. `publicNames.ts:154-155` calls `legalDartName("_helper", "value")` first, which yields `"JS$_helper"` (no leading `_`), making `emitters.publicName` a no-op. Because `expected` (`"JS$_helper_..."`) ≠ `own` (`"$helper_..."`), the barrel never re-exports `$helper_*` and instead emits duplicate `JS$_helper_*` declarations.
2. When `$helper_1` collides and is suffixed to `$helper_1_2`, `own.match(/_\d+$/)` (`publicNames.ts:158`) extracts the collision suffix `_2` instead of overload suffix `_1`, giving *both* overloads `expected = "JS$_helper_2"`. Overload 2 collides with `declaredAliases` and is silently dropped from the barrel.

### Static Evidence
- `src/engine/emitter/packagejs/publicNames.ts:154-164`:
  ```ts
  const legal = legalDartName(element.name, facet.namespace === "value" ? "value" : "type");
  const base = emitters.publicName ? emitters.publicName(legal) : legal;
  let expected = dual && facet.namespace === "value" ? valuePrefix(base) : base;
  if (overloaded && facet.ir.kind === IRDeclKind.Function) {
    expected += own.match(/_\d+$/)?.[0] ?? "";
  }
  ```

### Runtime Evidence
Reproduced in `run_audit_repros_part2.ts` (§2.7) on `under_a.d.ts` (`_helper(a: number)`, `_helper(a: string)`, `$helper_1()`) + `under_b.d.ts` (`export { _helper, $helper_1 } from './under_a';`):
- `under_a.dart` emits `$helper_1_2(num a)`, `$helper_2(String a)`, `$helper_1()`.
- `under_b.dart` emits ONLY `export 'under_a.dart' show $helper_1;` and `external String JS$_helper_2(num a);` — the `(String a)` overload of `_helper` is **completely missing** from `under_b.dart`.

### Recommendation
Apply `emitters.publicName` to `element.name` before `legalDartName` (or unify leading-`_` renaming between `names.ts` and `jsinterop/index.ts`), and compute the overload suffix from the overload's position (or from `facet.ir.dartName` before `allocatePublicTopLevelNames` suffixes it) rather than matching trailing `_\d+` on the collision-suffixed `own` name.

---

## `REL-014` — `js_interop` emits `WARNING UNUSED_IMPORT` for `dart:js_interop` when all references are prefixed or a `const enum` string contains `.toJS` / `@JS(` / `.toDart`

- **Severity:** `low`
- **Reach:** `R`
- **Status:** `Verified incorrect`
- **Area:** `js_interop` emitter / import planning
- **Location:** `src/engine/emitter/packagejs/library.ts:264-265`; `src/engine/emitter/jsinterop/index.ts:290-295`

### Summary
Two import-detection shortcuts emit an unnecessary unprefixed `import 'dart:js_interop';` that triggers `WARNING UNUSED_IMPORT` under `dart analyze`:
1. In `LibraryPlan.finish()` (`library.ts:264`), `if (this.wholeImports.has(uri))` emits unprefixed `import 'dart:js_interop';` even when `shown.get(index)` is empty (every reference was prefixed as `js_interop.JSObject`, e.g. because the library declares `export interface JSObject { x: number; }`).
2. In `jsinterop/index.ts:295`, `/@JS\(|\.toJS\b|\.toDart/.test(codeOnly)` does not strip string literals, so `export const enum Pure { A = ".toJS" }` imports `dart:js_interop` unused.

### Static Evidence
- `src/engine/emitter/packagejs/library.ts:263-268`: checks `this.wholeImports.has(uri)` before checking `if (names)`.
- `src/engine/emitter/jsinterop/index.ts:290-295`: filters only `//` lines, leaving string literals intact.

### Runtime Evidence
Reproduced in `run_audit_repros.ts` (§10):
- `export interface JSObject { x: number; }` → emits both `import 'dart:js_interop';` and `import 'dart:js_interop' as js_interop;` → `dart analyze`: `WARNING UNUSED_IMPORT`.
- `export const enum Pure { A = ".toJS" }` → emits `import 'dart:js_interop';` → `dart analyze`: `WARNING UNUSED_IMPORT`.

### Recommendation
In `library.ts:264`, emit the unprefixed whole-import line only when `names` (`shown.get(index)`) is non-empty (`if (names) { imports.push(this.wholeImports.has(uri) ? ... : ...); }`). In `jsinterop/index.ts:290-295`, strip Dart string literals before testing `/@JS\(|\.toJS\b|\.toDart/`.

---

## `REL-015` — Release documentation and CI branch drift across `ROADMAP.md`, `docs/v2-real-packages.md`, `CHANGELOG.md`, `docs/architecture.md`, and `.github/workflows/ci.yml`

- **Severity:** `low`
- **Reach:** `D`
- **Status:** `Verified incorrect`
- **Area:** Documentation, registers & CI metadata
- **Location:** `ROADMAP.md:3-6,40,45,49-57,77,82-87`; `docs/v2-real-packages.md:81-93,138`; `CHANGELOG.md:235`; `docs/architecture.md:112-115`; `.github/workflows/ci.yml:5`

### Summary
Several user-facing and engineering documents were not updated alongside `HG-8`, `ac25f51`, and `bc38f80`:

### Static Evidence
1. **`ROADMAP.md` (repo root, user-facing):**
   - Lines `3-6`, `49-57`: describes hardening as unfinished future work ("Before it is published, a hardening pass fixes…").
   - Line `40`: states `Leaflet (2 libraries)` (Leaflet emits 3 libraries since `HG-4` added `dartify_support.dart`).
   - Line `45`: keeps stale pre-`HG-8` watch latency numbers (`Leaflet ≤ 94 ms, three.js ~53 ms`) that `CA-27`/`HD-09` replaced in `README.md:465-467`.
   - Line `77`: still lists `dart:web_sql` (removed in `HG-8` per `PLN-013`).
   - Lines `82-87`: labels `--target js_interop` as `v2.0.0` (future tense), contradicting `D-36` (`1.1.0`, implemented on `v2`).
2. **`docs/v2-real-packages.md`:**
   - Lines `81-93`, `138`: still cites deleted `open question 23` and `open question 24` (`docs/open-questions.md` was deleted in `ac25f51`) and states that `UNUSED_ELEMENT` (leading-`_` exports) and `DOC_DIRECTIVE_UNKNOWN` (`{@inheritDoc}`) remain in `js_interop` output — contradicting `bc38f80`, `D-34`, `README.md:411-412`, and `CHANGELOG.md:16-17`.
3. **`CHANGELOG.md:235`:** states `(HG-6, HD-28 pending)` even though `HD-28` was accepted on `2026-12-13`.
4. **`docs/architecture.md:112-115`:** "Known gaps" still describes the 48 v1 audit findings as "open findings ... fixed by the hardening gate before the 1.0.0 publish" (0 Open).
5. **`.github/workflows/ci.yml:5`:** `push.branches: [main, refactor/orchestration]` omits `v2`, so direct pushes to `v2` do not trigger CI until a PR is opened.

### Recommendation
Sync `ROADMAP.md`, `docs/v2-real-packages.md`, `CHANGELOG.md:235`, and `docs/architecture.md:112-115` with the `1.0.0` / `1.1.0` state (and optionally add `v2` to `.github/workflows/ci.yml` `push.branches` while `v2` is active).
