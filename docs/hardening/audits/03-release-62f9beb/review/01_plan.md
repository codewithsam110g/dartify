# Audit Plan and Coverage Map — dartify at `62f9beb`

- **Audited commit:** `62f9bebd8c9ca5fbbb60593981d007dae73f59f4` (branch `v2`, version `1.1.0`, stacked directly on `refactor/orchestration` at `ac25f517ad4c527cd89e6cb635e5c5c07e27575e`, version `1.0.0`).
- **Baseline comparison commits:** `3cfb9df` (pre-HG-6 checkpoint), `ac25f51` (`1.0.0`), `bc38f80` (`1.1.0` pre-perf).
- **Environment:** macOS arm64, Node `v24.22.1`, Dart SDK `3.13.5` (CI pins `3.13.7`), `package:web` `1.1.2`, `package:js` `0.6.7`.
- **Mode:** Strictly read-only on tracked files, git state, PRs, and remotes. All reproducer scripts, Dart packages, and extracted snapshots were written solely under `audit/03-release-62f9beb/repro/gemini-repro/`. Prior artifacts left under `audit/03-release-62f9beb/repro/` were treated skeptically; every finding and parity diff cited in this report was independently reproduced from scratch.

---

## 1. Intent Sources Reviewed (IVI Baseline)

All authoritative intent documents named in `00_REQUEST.md` were read before code inspection:

- `CLAUDE.md`, `AGENTS.md`, `README.md`, `CHANGELOG.md`, `ROADMAP.md`
- `docs/architecture.md`, `docs/process.md`, `docs/roadmap.md`, `docs/issues.md`
- `docs/decisions.md`, `docs/decisions-log.md` (`D-01`–`D-36`, focusing on `D-04`–`D-36`)
- `docs/hardening/README.md`, `docs/hardening/decisions.md`, `docs/hardening/decisions-log.md` (`HD-01`–`HD-29`), `docs/hardening/pending.md`, `docs/hardening/findings.md`
- `docs/hardening/milestones/HG-6.md`, `HG-7.md`, `HG-8.md`
- `docs/hardening/stage-register/FINDINGS.md`
- `docs/procedures/release.md`, `docs/v2-real-packages.md`
- `package.json`, `.github/workflows/ci.yml`, `.gitignore`, `test/dart/baseline.json`

---

## 2. Coverage Map (Static vs Dynamic Verification)

| Audit Area | Files & Scope Inspected Statically | Dynamic / Runtime Verification Performed |
|---|---|---|
| **A. Built-in Project Gates** | `package.json`, `test/decl/corpus.test.ts`, `test/dart/jsinterop-gate.test.ts`, `test/e2e/e2e.test.ts`, `test/jsinterop-backend.test.ts`, `test/decl/registered-fixes.test.ts` | Ran `pnpm exec tsc --noEmit` (0 errors), `d3-check-decisions` (ok), `pnpm test` (896 passed / 47 skipped), `pnpm test:s2` (2/2), `pnpm test:s3` (2/2), `pnpm test:s4` (54/54), `pnpm test:s5:fixture` (3/3), `pnpm test:dart` (35/35: 15 `package:js` + 20 `js_interop`), `pnpm test:e2e` (6/6), `pnpm browser-types` (495/495), `pnpm web-types` (1110/1110). *(Note: `pnpm test:stress` and `pnpm real-packages` were not run in full during this time-boxed audit; targeted corpus parity runs covered `lib.dom.d.ts`, `typescript.d.ts`, and `def_files/three/**/*.d.ts`.)* |
| **B. Closing Audit (`3cfb9df..ac25f51`: HG-6, HG-7, HG-8, PLN-014)** | Full diffs of `c51c466` (HG-6), `3f3c634` (HG-7), `530baf9` (HG-8), and `ac25f51` (PLN-014 + RS-03/05/08 + HD-28/29); full read of `src/watch.ts`, `src/engine/semantic/names.ts`, `src/engine/parser/type/typeLiterals.ts`, `src/engine/alias/register.ts`, `src/engine/emitter/packagejs/declarations.ts`, `tools/browserTypes.ts` | Tested watch differential edge cases (`run_audit_repros.ts` §11, `run_audit_repros_part2.ts` §2.8) comparing `WatchSession` against cold `Transpiler.render()` in both targets; verified `enum` member shadowing in `package:js` (`§2.9`) and `browser-types` / `e2e` oracle execution (`CA-28`, `CA-29`, `PLN-013`). |
| **C. Performance & Linker Changes (`bc38f80..62f9beb`)** | Line-by-line review of all 4 files changed in `62f9beb`: `src/engine/emitter/packagejs/declarations.ts`, `src/engine/emitter/jsinterop/declarations.ts`, `src/engine/emitter/packagejs/text.ts`, `src/engine/phase/linkerPhase.ts`, plus `src/engine/emitter/packagejs/markers.ts` and `index.ts` | Clean `git archive` extraction of `ac25f51` and `bc38f80` compared byte-for-byte against `62f9beb` (`HEAD`) on `shape.d.ts`, `def_files/lib.dom/lib.dom.d.ts`, `def_files/typescript/typescript.d.ts`, and `def_files/three/**/*.d.ts`. Executed `\uE010EXPORTS\uE011` comment & filename injection reproducer under `dart analyze` (`run_audit_repros.ts` §1). |
| **D. `1.1.0` `--target js_interop` Backend (`ac25f51..62f9beb`)** | Complete read of `src/engine/emitter/targets.ts`, `src/engine/emitter/jsinterop/{index,types,declarations,names,support}.ts`, `tools/webTypes.ts`, `tools/realPackages.ts`, plus shared edits in `src/engine/emitter/packagejs/{index,library,program,publicNames,declarations}.ts`, `src/cli.ts`, `src/cliOptions.ts`, `src/transpiler.ts`, `src/watch.ts` | Built isolated Dart package (`audit_repro`) with `package:web 1.1.2` + `package:js 0.6.7` and ran `dart analyze`, `dart compile js`, `dart compile wasm`, Node JS execution, and Node WebAssembly execution (plus `.mjs` glue inspection) across 25+ adversarial cases in `run_audit_repros.ts`, `run_audit_repros_part2.ts`, `run_audit_repros_part3.ts`, and `run_wasm_injection.ts`. |
| **E. Packaging, CI, Release, D-04, Docs** | `package.json`, `.github/workflows/ci.yml`, `docs/procedures/release.md`, `README.md`, `CHANGELOG.md`, `ROADMAP.md`, `docs/v2-real-packages.md`, `docs/architecture.md`, `docs/process.md`, `docs/hardening/*` | Ran `npm pack --dry-run` (6 files, 589.1 kB unpacked), inspected `dist/cli.js` shebang/permissions/external imports (`grep` confirmed 0 `@viz-js/viz`, `vitest`, or `devDependencies` leaks per `D-13`/`VFY-002`), executed `node dist/cli.js --version` and `--help`, ran `git grep` + `git log` D-04 attribution scan, ran `d3-check-decisions`. |

---

## 3. Falsification Log (Suspected Issues Investigated and Ruled Out)

Every suspected issue was tested to falsify it before entering `findings.md`. The following hypotheses were **falsified** and excluded from the findings list:

1. **Private named parameter `_id` in `js_interop` object-literal factory:** Tested `export interface Opts { _id: string; name?: string; }` (`run_audit_repros.ts` §4). Phase 2 (`legalDartName("_id", "member")`) already renames `_id` to `JS$_id`, so `dartName !== jsName` and `propertyBag` omits `_id` cleanly. *(However, when ALL properties are omitted — e.g. `{ _id: string }` alone — it triggers `REL-002`.)*
2. **`void` as parameter / property type in `js_interop` (`f(x: void)`, `g(x?: void)`, `Box { v: void }`):** Tested compiling and calling under both `dart2js` and `dart2wasm` (`run_audit_repros_part3.ts` §3.2). Dart 3.13.5 `dart analyze`, `dart compile js`, `dart compile wasm`, and both runtimes accept `void` parameters/getters/setters and print `ok`. Only `NonNullable<void> | null` fails (`void?` syntax error → kept as `REL-012`).
3. **Hostile text fixture compilation under `dart compile wasm`:** Verified that `def_files` hostile-text (`hostile` and `hostile_root` with empty `main()`) compiles cleanly under `dart compile wasm` (exit 0) once imports are URI-encoded (`run_audit_repros_part3.ts` §3.4). *(The `dart2wasm` bug `REL-001` manifests at `.mjs` JS-load / runtime, which compile-only tests miss.)*
4. **Method vs writable property conflict in `js_interop` (`interface MA { foo(): void } interface MB { foo: string } interface MC extends MA, MB {}`):** Tested (`run_audit_repros.ts` §10 `method_setter.dart`). Dart extension types allow redeclared `external void foo();` to hide inherited `foo` without error (0 diagnostics, `dart2js` and `dart2wasm` exit 0).
5. **Representation field collision (`class Foo { _$Foo: number }`):** Tested (`run_audit_repros.ts` §10 `rep_field.dart`). Phase 2 renames leading-`_` member `_$Foo` to `JS$_$Foo`, avoiding `_$Foo`.
6. **`computeLinkResults` `targetsCache` mutation / stale cache (`62f9beb` `linkerPhase.ts:326-340`):** Static inspection confirmed `targetsCache` is local to one `computeLinkResults` invocation and callers (`frame.targets[frame.next++]`, `for (const target of targetsOf(member))`, `targetsOf(member).find(...)`) never mutate the returned array. Semantically equivalent.
7. **`blockComment` fast path (`62f9beb` `text.ts:111`):** Static inspection confirmed `/(?<=\/)(?=\*)|(?<=\*)(?=\/)/g` matches only adjacent `"/*"` or `"*/"` pairs, and `/* ${flat} */` adds leading/trailing spaces, so skipping the regex when `!flat.includes("/*") && !flat.includes("*/")` is semantically identical (once `escapedForComment` is fixed for `REL-004`).
8. **`js_interop` `shapeKeys` key mismatch (`62f9beb` `jsinterop/declarations.ts:1081-1116`):** Unlike `packagejs/declarations.ts`, `jsinterop/declarations.ts` correctly uses `jsName(...)` everywhere in `shapeKeys` and mirrors `projectParent` (both ignore `Partial`/`Required`/`Readonly`, matching `providedProperties` in `jsinterop`). Verified `Item` and `Item2` keep `implements HasKeyword` / `implements HasQuoted` in `js_interop`.
9. **Watch divergence on `js_interop` leading-`_` overload collision (`2.8B`) and `Partial<A>` member edit (`11D`):** Tested (`run_audit_repros.ts` §11, `run_audit_repros_part2.ts` §2.8). `2.8B` stayed consistent because `exportKeyOf` includes `index.dartNameOf(facet)` of re-exported targets; `11D` stayed consistent because `C` didn't emit `A` in `heritage.parents` (that static defect is `REL-007`).

---

## 4. Reproducer Artifacts Index

All independent audit scripts and logs live under `audit/03-release-62f9beb/repro/gemini-repro/`:

- `run_audit_repros.ts` → `results.txt` (CAND-01 through CAND-11)
- `run_audit_repros_part2.ts` → `results_part2.txt` (Wasm `.mjs` checks, `BROWSER_TYPES \ WEB_TYPES`, token-prefixed `declareTopLevel`, overloaded `_helper` barrel collision, 2-hop watch divergence)
- `run_audit_repros_part3.ts` → `results_part3.txt` (`dart2js` & `dart2wasm` runtime checks for `REL-002`, `REL-005` `JSString`, `REL-001` initial syntax error, `hostile` Wasm compile)
- `run_audit_repros_part4.ts` → `results_part4.txt` (`JSString` runtime `TypeError` under `dart2js`, `NonNullable<void> | null` in `package:js`)
- `run_wasm_injection.ts` (`REL-001` `dart2wasm` runtime proof: `SyntaxError` on `"don't"` / `"line\nbreak"`, wrong property read on `"a\\b"`, arbitrary JS execution `PWNED_BY_DTS=EXECUTED_ARBITRARY_JS`)
- `parity_verify/` (clean `git archive` extractions of `ac25f51` and `bc38f80` compared against `62f9beb` on `shape.d.ts`, `lib.dom.d.ts`, `typescript.d.ts`, and `def_files/three/**/*.d.ts`)
