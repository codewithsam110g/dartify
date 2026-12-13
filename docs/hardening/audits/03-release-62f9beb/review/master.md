# Release Audit Master Report — dartify at `62f9beb`

- **Audited target:** `62f9bebd8c9ca5fbbb60593981d007dae73f59f4` (`v2`, version `1.1.0`), stacked on `ac25f517ad4c527cd89e6cb635e5c5c07e27575e` (`refactor/orchestration`, version `1.0.0`).
- **Audit date:** 2026-12-13.
- **Audit type:** Combined closing audit (`HG-6`, `HG-7`, `HG-8`, `PLN-014` on `ac25f51`) + adversarial release audit (`--target js_interop` backend `1.1.0`, `62f9beb` perf optimizations, packaging/CI/docs).

---

## 1. Executive Summary & Release Recommendation

| Release Candidate | Recommendation | Summary |
|---|---|---|
| **`1.0.0`** (`refactor/orchestration` at `ac25f51`) | **HOLD FOR SMALL FIX ROUND** *(or explicit user deferral on watch/edge cases)* | All built-in gates pass; packaging, `D-04`, `D-13`, `VFY-002`, `HG-6`, `HG-7`, and `HG-8` are largely verified correct. However, **`PLN-014` is Incomplete (`REL-008`, high)**: watch mode still diverges from cold builds across `import { X as Y }; export { Y }` barrels. Three smaller pre-existing/shared defects (`REL-006` part 2, `REL-010` part 2, `REL-012`) and stale docs (`REL-015`: `ROADMAP.md`, `CHANGELOG.md`, `docs/architecture.md`) also affect `ac25f51`. `ac25f51` is **unaffected** by all `js_interop` and `62f9beb` perf regressions. |
| **`1.1.0`** (`v2` at `62f9beb`) | **DO NOT RELEASE — FIX ROUND REQUIRED** | **1 critical + 7 high** verified defects block `1.1.0`. Most urgently: **(1)** `dart2wasm` emits unescaped `'`, `\`, and `\n` from `@JS(...)` into `.mjs`, causing Wasm module `SyntaxError`, wrong property reads, and arbitrary JS execution from a `.d.ts` key (`REL-001`, critical); **(2)** `62f9beb`'s perf pass broke `package:js` `1.0.0` byte parity on `lib.dom.d.ts` (17 interfaces), `typescript.d.ts` (10 interfaces), and `three` (6 files) (`REL-003`, high) and regressed `CA-12` for `\uE010`/`\uE011` `EXPORTS_MARKER` injection (`REL-004`, high); **(3)** `js_interop` property-bag interfaces with all-omitted keys emit `external factory X();` which crashes at runtime on both `dart2js` and `dart2wasm` as `new X()` (`REL-002`, high); **(4)** `js_interop` host augmentations still check `dart:html` `BROWSER_TYPES` instead of `package:web` `WEB_TYPES` (`REL-005`, high); **(5)** `declareTopLevel` misses `const enum` `abstract final class` (`REL-006`, high) and `computeHeritage` omits `Partial`/`Required`/`Readonly` parents (`REL-007`, high). |

---

## 2. Finding Counts

**Total findings: 15** (`REL-001` – `REL-015`)

| Severity | Count | Finding IDs |
|---|---:|---|
| **Critical** | 1 | `REL-001` |
| **High** | 7 | `REL-002`, `REL-003`, `REL-004`, `REL-005`, `REL-006`, `REL-007`, `REL-008` |
| **Medium** | 5 | `REL-009`, `REL-010`, `REL-011`, `REL-012`, `REL-013` |
| **Low** | 2 | `REL-014`, `REL-015` |

| Reach (`00_REQUEST.md` scale) | Count | Finding IDs |
|---|---:|---|
| **`R`** (ordinary use) | 10 | `REL-002`, `REL-003`, `REL-005`, `REL-006`, `REL-007`, `REL-009`, `REL-010`, `REL-011`, `REL-012`, `REL-014` |
| **`M`** (multi-file) | 2 | `REL-008`, `REL-013` |
| **`A`** (adversarial / hostile input) | 2 | `REL-001`, `REL-004` *(note: `REL-001` also breaks ordinary keys with `'`, `\`, `\n` under `dart2wasm`)* |
| **`T`** (test-only) | 0 | — |
| **`D`** (docs / CI metadata) | 1 | `REL-015` |

| Status | Count |
|---|---:|
| **Verified incorrect** | 14 |
| **Incomplete** | 1 (`REL-008`) |
| **Unverified** | 0 |

---

## 3. Priority Findings (Critical & High First)

| ID | Sev | Reach | Applies To | Status | Summary |
|---|---|---|---|---|---|
| **`REL-001`** | critical | A *(+R on Wasm)* | `1.1.0` (`js_interop`) | Verified incorrect | `isInteropPath` / `isInstanceKey` permits `'`, `\`, and line terminators in `@JS(...)`; `dart2wasm` interpolates them unescaped into `.mjs` `x0['...']`, causing `SyntaxError` (`"don't"`, `"line\nbreak"`), silent wrong key read (`"a\\b"` → `x0['a\b']`), and **arbitrary JS code execution** (`PWNED_BY_DTS=EXECUTED_ARBITRARY_JS`). |
| **`REL-002`** | high | R | `1.1.0` (`js_interop`) | Verified incorrect | Property-bag interfaces whose keys are all omitted from the factory (`{ "a-b": string; default: number }`) emit `external factory BadKeys();` (0 named params), which both `dart2js` and `dart2wasm` compile as `new BadKeys()` — analyzes & compiles clean, then crashes at runtime (`TypeError: init.G.BadKeys is not a constructor` / `WebAssembly.Exception`). |
| **`REL-003`** | high | R | `1.1.0` (`62f9beb` perf) | Verified incorrect | `shapeKeys()` in `packagejs/declarations.ts:1049-1058` keys by `dartName` instead of `jsName`, breaking `1.0.0` `package:js` parity and dropping structural `implements` clauses on **17 interfaces in `lib.dom.d.ts`** and **10 interfaces in `typescript.d.ts`** (plus fallback doc-comment drift in 6 `three` files). |
| **`REL-004`** | high | A | `1.1.0` (`62f9beb` perf) | Verified incorrect | `MUST_ESCAPE_RE` in `packagejs/text.ts:44` omits `EXPORTS_OPEN` (`\uE010`) and `EXPORTS_CLOSE` (`\uE011`), regressing `CA-12` in both backends and allowing `EXPORTS_MARKER` in a filename (`bad\uE010EXPORTS\uE011.d.ts`) to inject `export '...'` onto line 2 before `library` (12 Dart analyzer errors). |
| **`REL-005`** | high | R | `1.1.0` (`js_interop`) | Verified incorrect | `js_interop` calls `package:js`'s `sdkAugmentation()` (`BROWSER_TYPES`): 708 `package:web` types (e.g. `AbortController`) + `Promise` emit shadowing `extension type`s (reintroducing `I-01`/`HD-22`); 93 legacy `dart:html` types (`Body`, `ChildNode`) emit extensions directly on `JSObject`; `JSString`/`JSNumber`/`JSBoolean` unsafe keys crash at runtime under `dart2js` (`TypeError: type 'String' is not a subtype of type 'JSObject'`). |
| **`REL-006`** | high | R | `1.1.0` *(part 2 also `1.0.0`)* | Verified incorrect | `declareTopLevel` (`packagejs/index.ts:446,454,467`) fails to match `abstract final class` (`const enum` in `js_interop`), causing `AMBIGUOUS_EXPORT`, `DUPLICATE_DEFINITION`, and unprefixed import shadowing; and misses token-prefixed (`\uE000`/`\uE003`) unsafe top-level declarations in both backends (`ERROR NOT_A_TYPE`). |
| **`REL-007`** | high | R | `1.1.0` (`js_interop`) | Verified incorrect | `computeHeritage` unwraps `Partial`/`Required`/`Readonly` when emitting `implements` clauses, but `projectParent` does not, causing `EXTENSION_TYPE_INHERITED_MEMBER_CONFLICT`, `CONFLICTING_GENERIC_INTERFACES`, `IMPLEMENTS_REPEATED`, and `GETTER_NOT_SUBTYPE_SETTER_TYPES` compile errors. |
| **`REL-008`** | high | M | `1.0.0` & `1.1.0` | Incomplete | `PLN-014` watch propagation ignores local `import { X as Y }` aliases in `forwardedThrough()` (`src/watch.ts:816-865`). Watch output diverges from cold builds (violating `D-16`) across `import { Color as Shade }; export { Shade }` (both targets) and `import { E as E2 }; export type Alias = E2` (`js_interop`). |

Medium & Low summary: `REL-009` (unsafe static method on generic class references class type param), `REL-010` (member shadowing of `dart:js_interop`/`package:web` types + enum member shadowing of `String`/`num`/`Object`), `REL-011` (inherited getter vs child union setter + inherited `toString()` vs static `JS$toString`), `REL-012` (`NonNullable<void> | null` emits `void?` syntax error in both targets), `REL-013` (overloaded leading-`_` export barrel re-export drops overloads on collision), `REL-014` (`WARNING UNUSED_IMPORT` on `interface JSObject` or `const enum` containing `".toJS"`), `REL-015` (stale release docs and `ci.yml` missing `v2`).

---

## 4. Closing-Audit Verification Table (`HG-6`–`HG-8` + `PLN-014`, `3cfb9df..ac25f51`)

Every finding closed after the `3cfb9df` checkpoint was checked against `docs/hardening/findings.md`, its commit diff, its tests, and targeted edge-case probes.

| Finding / Brief | Claimed Fix | Static & Runtime Verification | Verdict |
|---|---|---|---|
| **`HG-6`: `CA-04`, `CA-05`, `PLN-012`** (reserved member names: `Object`, owner, `call`) | `src/engine/semantic/names.ts:360-390`, `def_files/synthetic/names/` + dart2js probe | Code, `name-allocation.test.ts`, and `pnpm test:dart` probe verified. *(Note: in `js_interop`, `Base.toString()` vs `Sub.static JS$toString` has a separate backend gap, `REL-011`; in both targets, enum members named `String`/`num`/`Object` shadow `dart:core`, `REL-010`.)* | **Verified correct** *(on `package:js` scope)* |
| **`HG-6`: `CA-25`** (hoisted literal FQN collisions) | `anonymousStem()` in `src/engine/parser/type/typeLiterals.ts:264-296` | Injective lossless-check + 8-hex FNV-1a suffix after `$` verified by static analysis and `name-allocation.test.ts`. | **Verified correct** |
| **`HG-6`: `DAR-005`** (destructured & rest parameter allocation) | `signatureParameterNames()` in `src/engine/emitter/packagejs/declarations.ts:213-262,570,2140` | Written names allocated first, then destructured via `legalDartName`, then rest expansions across plain, mixed, and `js_util` signatures. Verified. | **Verified correct** |
| **`HG-6`: `DAR-006`, `PLN-005`** (multi-level override arity & generic override) | `effectiveParameters()` & `genericOverride()` in `packagejs/declarations.ts` | Walks ancestors furthest-first; aligns override type params with comment. Verified in `name-allocation.test.ts` and `pnpm test:dart`. | **Verified correct** |
| **`HG-6`: `DAR-007`, `DAR-008`** (hoisted static/enum reservation & minted alias rebind) | `generatedCompanionNames()` in `names.ts:215-269`; `aliases.rebind()` in `register.ts:189-197`, `run.ts:84` | Every static/non-const enum companion reserved before top-level allocation; `rebind()` updates every `IRType.aliasName` after allocation. Verified. | **Verified correct** |
| **`HG-6`: `PLN-008`** (duplicate keys under two spellings) | `collapseDuplicateKeys()` & `memberKey()` in `names.ts:81,335,544-572` | Properties/accessors collapse by `(isStatic, jsKey)` with `DUPLICATE_MEMBER_KEY`; overloads group by `jsKey`. Verified. | **Verified correct** |
| **`HG-6`: `PLN-010`, `PLN-011`** (private ctor over arg-taking super; isolated analyzer `HOME`) | `hasZeroArgumentConstructor()` in `packagejs/declarations.ts:1654-1671`; `test/dart/dart-gate.test.ts` | Verified in `name-allocation.test.ts` and `pnpm test:dart` (15/15). | **Verified correct** |
| **`HG-7`: `CA-02`** (watch mode + `declare global` changes) | Escalation in `src/watch.ts:255,316-320`; tested in `watch-differential.test.ts` (with & without tsconfig) | Verified via `pnpm test` (`watch-differential.test.ts` 20/20 passed). | **Verified correct** |
| **`HG-7`: `CA-15` / `DAR-018`** (segment-wise watch root + `RS-25` outside imports) | `resolvedInputRoot(files)` & `watchImports()` in `src/cli.ts:302-340`; `WatchSession.sourceFiles()` | Verified statically and via `test/cli.test.ts` (37/37 passed). | **Verified correct** |
| **`HG-7`: `DAR-016`** (missing imported file created/deleted in watch) | `invalidateResolutions()`, `addSourceFileAtPath()`, `importersOfDeleted`, `seedFiles()` in `src/watch.ts` & `moduleHost.ts` | Verified statically and via `watch-differential.test.ts` + `test/cli.test.ts`. | **Verified correct** |
| **`HG-7`: `DAR-017`** (transition 1 ↔ ≥2 emitted libraries / shared support) | `input.supportPath ?? null` included in `exportKeyOf()` in `packagejs/index.ts:383` and `jsinterop/index.ts:327` | Verified statically and via `watch-differential.test.ts` (both with & without tsconfig). | **Verified correct** |
| **`HG-8`: `CA-21`, `CA-27`** (re-measured gate numbers & watch latency) | Updated `CLAUDE.md`, `README.md`, `CHANGELOG.md`, `docs/process.md` | `docs/process.md` counts match our live runs (896/47 suite, 35/35 Dart, 6/6 e2e, S2 2/2, S3 2/2, S4 54/54, S5 3/3). **However**, root `ROADMAP.md` was missed (`CA-27` stale watch numbers, stale `dart:web_sql`, stale `Leaflet (2 libraries)` → `REL-015`). | **Incomplete** *(minor doc omission in `ROADMAP.md`, `REL-015`)* |
| **`HG-8`: `CA-22`** (finding registry integrity, `X-16` duplicate, `Where` key) | `X-17` renumbered in `stage-register/FINDINGS.md`, location keys added | Verified in `docs/hardening/stage-register/FINDINGS.md` and `d3-check-decisions` (`ok`). | **Verified correct** |
| **`HG-8`: `CA-23`** (regression tests for `P-18`, `E-20`, `E-44`, optional param) | `test/decl/registered-fixes.test.ts` & `test/type/type-parser.test.ts` | Verified: all assertions check real output/diagnostics (not just no-throw) and pass. | **Verified correct** |
| **`HG-8`: `CA-24`** (0.5.0 upgrade & rollback notes) | `CHANGELOG.md` "Upgrading from 0.5.0" & `docs/procedures/release.md` | Verified: clear, actionable upgrade & rollback guide; external publish steps marked. | **Verified correct** |
| **`HG-8`: `CA-28`** (e2e oracle execution) | `test/e2e/e2e.test.ts:91-92` runs `expected.cjs` and compares to `main.expected` | Verified live: `pnpm test:e2e` ran all 3 oracles + 6 Dart e2e tests (`6/6` passed). | **Verified correct** |
| **`HG-8`: `CA-29`, `PLN-013`** (`browserTypes.ts` validator & `dart:web_sql` removal) | `tools/browserTypes.ts`, `test/tools/browser-types.test.ts`, 5 `dart:web_sql` entries removed | Verified live: `pnpm browser-types` checked 495 entries against Dart 3.13.5, 0 missing. | **Verified correct** |
| **Post-HG-8: `PLN-014`** (transitive barrel & chained alias watch invalidation) | `forwardedThrough()` & `propagate()` in `src/watch.ts:274-295,344-365,816-865` | Works for direct `export { X as Y } from` and `export *`, **but fails when a file locally aliases an import** (`import { Color as Shade } from './a'; export { Shade };` or `import { E as E2 } from './a'; export type Alias = E2;`). Reproduced D-16 divergence in both targets (`REL-008`). | **Incomplete** (`REL-008`) |
| **Post-HG-8: `RS-03`, `RS-05`, `RS-08`** (`node_modules` glob, three.js note, `--help` group order) | `src/cliInputs.ts`, `README.md`, `src/cli.ts` | Verified statically, in `test/cli.test.ts`, and by running `node dist/cli.js --help` (`Options:` now precedes `js_facade_gen compatibility:`). | **Verified correct** |
| **Regression check on `HG-5`: `CA-12`** (private-use marker escaping) | Regressed by `62f9beb` (`src/engine/emitter/packagejs/text.ts:44`) | `MUST_ESCAPE_RE` omitted `\uE010` and `\uE011` (`REL-004`). `ac25f51` and `bc38f80` are unaffected; `62f9beb` regressed it. | **Verified incorrect** *(regressed in `62f9beb`, `REL-004`)* |

---

## 5. Packaging, CI, Release & Policy Checks

- **`npm pack --dry-run`:** **Verified correct** — 6 files (`LICENSE`, `README.md`, `package.json`, `dist/cli.js`, `dist/chunk-LSJHYNXF.js`, `dist/watch-ZYY6SS55.js`), 142.9 kB compressed / 589.1 kB unpacked. Zero `src/`, `test/`, `def_files/`, or `tools/` files included.
- **Bundle hygiene (`D-13`, `VFY-002`):** **Verified correct** — `dist/cli.js` has `#!/usr/bin/env node` and `+x` permissions; `dist/*.js` imports only Node built-ins plus runtime `dependencies` (`fast-glob`, `ts-morph`, `yargs`); 0 occurrences of `@viz-js/viz`, `vitest`, or `devDependencies`.
- **`d3-check-decisions`:** **Verified correct** — 36 `D-NN` entries (30 global, 12 area-scoped), 29 `HD-NN` entries (3 global, 25 area-scoped), `ok`.
- **`D-04` (no AI attribution):** **Verified correct** — scanned tracked repo and recent 50 commits; zero `Co-Authored-By`, `Generated with`, or AI authorship notices in shipped code, tests, tools, README, CHANGELOG, or commit messages.
- **CI (`.github/workflows/ci.yml`):** Actions pinned to full commit SHAs, explicit `permissions: contents: read`, Node matrix `22.12.0` / `24.x` / `26.x` matching `engines.node` (`^22.12.0 || >=24`), Dart SDK pinned to `3.13.7` matching `test/dart/baseline.json` (`HD-08`). Minor note: `v2` is not listed in `push.branches` (included in `REL-015`).

---

## 6. Residual Risks (Not Defective Today, Worth Watching)

1. **`dart2wasm` runtime coverage gap:** `test/dart/jsinterop-gate.test.ts` compiles `everything.dart` with `dart compile wasm` (`void main() {}`), which neither compiles `hostile`/`hostile_root` nor executes any runtime probe under Wasm. `REL-001` slipped straight through this gap; executing at least the `keys`/`jsutil`/`jsroutes`/`realworld` probes under Node Wasm in `test:dart:jsinterop` would close this permanently.
2. **Local SDK vs CI SDK patch drift:** Local audit ran on Dart `3.13.5` while CI pins `3.13.7`. Both `dart analyze` and `dart2js`/`dart2wasm` checks matched CI expectations cleanly, though `REL-001` should be re-checked on `3.13.7` in CI (the Dartify fix via `dart:js_interop_unsafe` is SDK-independent).
3. **Full `test:stress` (1,726 files) & `real-packages` (26 npm packages):** Not re-run end-to-end during this audit; after the fix round for `REL-001`–`REL-015`, re-run `pnpm test:stress`, `pnpm real-packages`, and a full `ac25f51` vs `v2` `package:js` corpus byte-parity diff before cutting `1.1.0`.
