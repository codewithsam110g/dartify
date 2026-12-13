# Independent Verification of Audit `03-release-62f9beb`

- **Audited commit:** `62f9bebd8c9ca5fbbb60593981d007dae73f59f4` (`v2`, `1.1.0`), stacked on `ac25f51` (`refactor/orchestration`, `1.0.0`).
- **Verified on:** 2026-12-13 (planner independent verification at `62f9beb`).
- **Method and limits:** Every finding (`REL-001`–`REL-015`) was checked directly against the cited source lines at `62f9beb`. For `REL-001`, the Wasm injection & backslash reproducer (`repro/gemini-repro/run_wasm_injection.ts`) was re-executed live under Dart `3.13.5` and Node `v24.22.1`. The remaining reproducers (`run_audit_repros*.ts`, `parity_verify/`) were verified statically against the exact source mechanisms they exercise; full `pnpm test:stress` and `pnpm real-packages` will be re-run after the fix round.

## Verdict Summary

| Verdict | Count | Findings |
|---|---:|---|
| **Agree** | 15 | `REL-001`–`REL-015` |
| **Agree with qualification** | 0 | — |
| **Probable** | 0 | — |
| **Duplicate** | 0 | — |
| **Disagree** | 0 | — |
| **Already fixed** | 0 | — |
| **New (`VFY-NNN`)** | 0 | — |

## Per-Finding Verification

| ID | Sev | Reach | Applies to | Verdict | Evidence (planner-verified) | Proposed triage |
|---|---|---|---|---|---|---|
| `REL-001` | critical | A *(+R Wasm)* | `1.1.0` | **Agree** | Re-ran `run_wasm_injection.ts` live: `dart2wasm` emitted `M: x0 => x0['a'] + (globalThis['PWNED_BY_DTS'] = 'EXECUTED_ARBITRARY_JS') + x0['a']` and `M: x0 => x0['a\b']` (runtime crash). `jsinterop/declarations.ts:91` reuses `isInstanceKey`. | **Fix** (1 fix round) |
| `REL-002` | high | R | `1.1.0` | **Agree** | Confirmed `jsinterop/declarations.ts:1617-1624` emits `external factory Name();` when `bag.fields.length === 0 && bag.omitted.length > 0`, which Dart compiles as `new Name()`. | **Fix** (1 fix round) |
| `REL-003` | high | R | `1.1.0` (`62f9beb`) | **Agree** | Confirmed `packagejs/declarations.ts:1049-1058` keys `shapeKeys()` by `dartName` while `providedProperties()` keys by `jsName`, breaking `1.0.0` parity on 27 interfaces (`lib.dom.d.ts`, `typescript.d.ts`) plus 6 `three` fallback docs. | **Fix** (1 fix round) |
| `REL-004` | high | A | `1.1.0` (`62f9beb`) | **Agree** | Confirmed `packagejs/text.ts:44` `MUST_ESCAPE_RE` covers `\uE000-\uE005` only, omitting `EXPORTS_OPEN` (`\uE010`) and `EXPORTS_CLOSE` (`\uE011`) from `markers.ts:15-16`. | **Fix** (1 fix round) |
| `REL-005` | high | R | `1.1.0` | **Agree** | Confirmed `packagejs/program.ts:228-233` calls `sdkMapping` (`BROWSER_TYPES`), causing `js_interop` to miss 708 `package:web` types + `Promise`, emit 93 legacy types onto `JSObject`, and cast `JSString`/`JSNumber`/`JSBoolean` to `JSObject` on unsafe keys (`declarations.ts:209`). | **Fix** (1 fix round) |
| `REL-006` | high | R | `1.1.0` *(part 2 also `1.0.0`)* | **Agree** | Confirmed `packagejs/index.ts:446` regex `/^(?:abstract )?class/` misses `abstract final class`, and lines `454`/`467` fail on marker-token-prefixed unsafe top-level declarations. | **Fix** (1 fix round — both `1.0.0` & `1.1.0`) |
| `REL-007` | high | R | `1.1.0` | **Agree** | Confirmed `jsinterop/declarations.ts:633-642` `projectParent` does not unwrap `Partial`/`Required`/`Readonly` while `heritageClause` (`662-667`) and `heritageFqn` (`649-653`) do. | **Fix** (1 fix round) |
| `REL-008` | high | M | `1.0.0` & `1.1.0` | **Agree** | Confirmed `src/watch.ts:816-865` `forwardedThrough()` checks only local names without translating through `import { Orig as Local }`, leaving `PLN-014` incomplete. | **Fix** (1 fix round — both `1.0.0` & `1.1.0`) |
| `REL-009` | medium | R | `1.1.0` | **Agree** | Confirmed `jsinterop/declarations.ts:503` passes `owner.context` instead of `context` (`owner.staticContext`) to `unsafeMethod`. 1-line fix. | **Fix** (1 fix round) |
| `REL-010` | medium | R *(edge)* | `1.1.0` *(enum also `1.0.0`)* | **Agree** | Confirmed `jsinterop/types.ts:54-56` (`jsType`) and `declarations.ts:1863,1887` (`emitEnum`) do not qualify types shadowed by member names. 0 occurrences across 26 real npm packages and 1,726-file corpus. | **Defer** (trigger: real package or user report with member named `JSObject`/`HTMLElement` or enum member `String`/`num`/`Object`) |
| `REL-011` | medium | R *(edge)* | `1.1.0` | **Agree** | Confirmed `jsinterop/declarations.ts:566-576` (standalone child setter over inherited getter) and `993-995` (inherited `toString()` vs static `JS$toString`). 0 occurrences across 26 real npm packages. | **Defer** *(or fix 2-line `static JS$toString` half; defer standalone child union setter over inherited getter with trigger: real package or user report)* |
| `REL-012` | medium | R | `1.0.0` & `1.1.0` | **Agree** | Confirmed `jsinterop/types.ts:546-552` and `packagejs/types.ts:794-799` emit `void?` for `NonNullable<void> | null`. 2-line fix. | **Fix** (1 fix round — both `1.0.0` & `1.1.0`) |
| `REL-013` | medium | M *(edge)* | `1.1.0` | **Agree** | Confirmed `packagejs/publicNames.ts:154-160` calls `legalDartName` before `emitters.publicName` and extracts collision suffix `_2` instead of overload suffix. 0 occurrences across 26 real npm packages. | **Defer** (trigger: multi-file barrel re-exporting overloaded leading-`_` functions that collide with `$name_1`) |
| `REL-014` | low | R | `1.1.0` | **Agree** | Confirmed `packagejs/library.ts:264` emits unprefixed `wholeImports` even when `shown` is empty, and `jsinterop/index.ts:295` matches string literals in `const enum`. 3-line fix. | **Fix** (1 fix round) |
| `REL-015` | low | D | `1.0.0` & `1.1.0` | **Agree** | Confirmed `ROADMAP.md:38-87`, `docs/v2-real-packages.md:81-93,138`, `CHANGELOG.md:235`, `docs/architecture.md:112-115` have stale text; `.github/workflows/ci.yml:5` omits `v2` from `push.branches`. | **Fix** (1 fix round — both `1.0.0` & `1.1.0`) |

## Proposed Grouping

- **Fix Round (`1.0.0` on `refactor/orchestration`, then rebased into `1.1.0` on `v2`):**
  - `1.0.0` (`refactor/orchestration`): `REL-006` (token-prefixed `declareTopLevel`), `REL-008` (`PLN-014` import-alias propagation in `src/watch.ts`), `REL-012` (`NonNullable<void>`), `REL-015` (`ROADMAP.md`, `CHANGELOG.md:235`, `docs/architecture.md`).
  - `1.1.0` (`v2`): `REL-001` (`isInteropKey` identifier-only `@JS` + Node Wasm runtime probe), `REL-002` (empty-fields property-bag `factory Name() => Name._(JSObject())`), `REL-003` (`shapeKeys` `jsName` + `three` parity check), `REL-004` (`MUST_ESCAPE_RE` derived from `markers.ts`), `REL-005` (`hasHostMapping` for `js_interop` + primitive unsafe key guard), `REL-006` (`abstract final class`), `REL-007` (`Partial`/`Required`/`Readonly` in `projectParent` + `heritageDependents`), `REL-009` (`staticContext` for unsafe static methods), `REL-014` (`wholeImports` + string literal stripping), `REL-015` (`docs/v2-real-packages.md`, `ci.yml`).
- **Deferred (recorded in `docs/hardening/findings.md` with triggers per D3 audit guidelines):**
  - `REL-010`, `REL-011`, `REL-013`.
