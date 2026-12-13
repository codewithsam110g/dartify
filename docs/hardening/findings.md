# Findings register

Every finding of the two v1 release audits ([01-closing](audits/01-closing-17e8aa9/README.md), [02-release](audits/02-release-17e8aa9/README.md)) at baseline `17e8aa9` (plus VFY-NNN from the verification and PLN-NNN found by the planner), the release-level independent audit ([03-release](audits/03-release-62f9beb/README.md)) at `62f9beb` (`REL-001`–`REL-015`),
plus the open pre-D3 finding `T-11` from the [stage register](stage-register/FINDINGS.md), with planner triage. The brief or fix round that resolves a finding updates its row at merge; closing audits check
each row.

- **Severity** is the audit's (high, medium, low), unless the verification changed it (then both, `medium→low`).
- **Verdict** is the verification's: Agree · Qualified · Probable · Duplicate · Disagree · Already fixed.
- **Reach** is how real use gets there: **R** ordinary inputs or user actions; **M** malformed inputs that real-world
  producers can emit; **A** only through a direct API call or a hostile input; **T** only in tests or tools; **D** docs.
- **Decision**: the HD that governs the fix ([decisions.md](decisions.md) or [pending.md](pending.md)); — means a plain
  defect against existing decisions.
- **Status**: `Open` (in the fix set, not yet fixed), `Fixed (HG-N[, version])`, `Deferred (revisit when …)` (real, not
  in this gate's fix set; names what brings it back), `Accepted (reason, date)` (a risk the user chose to live with),
  `Won't fix (reason)` (decided never to), `Duplicate of …`, `Not a defect (evidence)`. The gate closes when no row is
  `Open`. The fix set is every row ([README](README.md#the-fix-set)).

| ID | Finding | Severity | Verdict | Reach | Decision | Brief | Status |
|----|---------|----------|---------|-------|----------|-------|--------|

| `CA-01` | TypeScript `Date` is bound as Dart `DateTime`, which silently produces wrong values under dart2js | high | Agree | R | HD-02, HD-24 | HG-4 | Fixed (HG-4) |
| `CA-02` | Watch mode diverges from a cold build when a module file's `declare global` declarations change | medium | Agree | R | — | HG-7 | Fixed (HG-3 Phase B; verified HG-7) |
| `CA-03` | Barrel re-exports are silently lost or renamed: import-then-export, `export * as ns`, and `export { A as B }` | medium | Agree | R | HD-18, HD-19 | HG-3 | Fixed (HG-3) |
| `CA-04` | Members named like dart:core `Object` members produce analyzer errors (INVALID_OVERRIDE) | medium | Agree | R | HD-28 | HG-6 | Fixed (HG-6) |
| `CA-05` | A member that shares its enclosing type's name produces analyzer errors | low | Agree | R | HD-28 | HG-6 | Fixed (HG-6) |
| `CA-06` | Ambient external modules bind `@JS("<module specifier>.<name>")`; non-identifier specifiers crash dart2js | medium | Agree | R | HD-05, HD-20 | HG-3 | Fixed (HG-3) |
| `CA-07` | Cross-file global declaration merging is unsupported: partial duplicate classes and `dynamic` use sites | medium | Agree | R | HD-06, HD-22 | HG-3 | Fixed (HG-3) |
| `CA-08` | Default CLI output omits link failures (missing/ambiguous type references) | low | Agree | R | — | HG-2 | Fixed (HG-2) |
| `CA-09` | A bigint literal type with numeric separators (`1_000n`) aborts the whole run | low | Agree | R | — | HG-2 | Fixed (HG-2) |
| `CA-10` | The CLI/programmatic path does not report TypeScript syntax errors; malformed input yields plausible output and exit 0 | low→high | Duplicate | M | HD-13, HD-16 | HG-2 | Duplicate of DAR-001; fixed (HG-2) |
| `CA-11` | File names containing `'` or `$` produce invalid Dart import/export directives | low→medium | Agree | M | — | HG-5 | Fixed (HG-5) |
| `CA-12` | Private-use characters in source text are interpreted as backend placeholder tokens | low | Agree | A | — | HG-5 | Fixed (HG-5) |
| `CA-13` | Link report memoisation misreports symbols inside a reference cycle | low→medium | Agree | R | — | HG-2 | Fixed (HG-2) |
| `CA-14` | `.d.mts` / `.d.cts` inputs are silently dropped | low | Agree | R | HD-04 | HG-2 | Fixed (HG-2) |
| `CA-15` | Watch mode computes its root directory by string prefix, not by path segment | low→medium | Agree | R | — | HG-7 | Fixed (HG-7) |
| `CA-16` | A class whose constructors are all private/protected gets Dart's implicit public constructor | low→medium | Agree | R | — | HG-4 | Fixed (HG-4) |
| `CA-17` | CI installs Dart `stable` while the analyzer baseline is an exact census for Dart 3.13 | low | Qualified | T | HD-08 | HG-1 | Fixed (HG-1) |
| `CA-18` | CI hardening: actions pinned to mutable tags and no explicit `permissions:` | low | Agree | T | — | HG-1 | Fixed (HG-1) |
| `CA-19` | Lockfile pins dev tooling with critical advisories (Vitest UI arbitrary file read/execute, tinypool RCE gadgets) | medium | Agree | T | HD-12 | HG-1 | Fixed (HG-1) |
| `CA-20` | Production transitive glob libraries carry high ReDoS advisories | low | Agree | A | HD-12 | HG-1 | Fixed (HG-1): 0 critical/high; 1 moderate remains (`minimatch` GHSA-g3hv-75wg-m249 via `ts-morph > @ts-morph/common`, patched only in 11.x while the dependent declares `^10`; reach A, input globs only; recorded per HD-12, revisit when ts-morph widens the range) |
| `CA-21` | Documented gate numbers drifted from measured values | low | Agree | D | — | HG-8 | Fixed (HG-8) |
| `CA-22` | Finding registry integrity: `X-16` is assigned to two different findings; `Where` columns point to deleted files | low | Qualified | D | — | HG-8 | Fixed (HG-8) |
| `CA-23` | Several registered fixes work but have no regression test. Mutation re-run: reverting P-18 or E-20 fails the normal suite (conformance `type_aliases`/2.5, Leaflet smoke); only E-44's diagnostic and the misnamed optional-parameter test are uncovered | low | Qualified | T | — | HG-8 | Fixed (HG-8) |
| `CA-24` | No upgrade or rollback notes for existing 0.5.0 users | low | Agree | D | — | HG-8 | Fixed (HG-8) |
| `CA-25` | Distinct inline object types can hoist to the same anonymous FQN and be merged into one wrong shape | medium | Agree | R | HD-28 | HG-6 | Fixed (HG-6) |
| `CA-26` | `this` in a generic class is emitted as the raw type; the rationale in the code is stale | low | Agree | R | — | HG-4 | Fixed (HG-4) |
| `CA-27` | Watch-latency claims are only partly reproduced (Leaflet edit and three.js core edit) | low | Agree | D | HD-09 | HG-8 | Fixed (HG-8) |
| `CA-28` | The e2e oracle script is never executed by the suite | low | Agree | T | — | HG-8 | Fixed (HG-8) |
| `CA-29` | The platform-type registry has no committed generator or SDK validation script | low | Agree | T | HD-10 | HG-8 | Fixed (HG-8) |
| `CA-30` | The CLI is not invocation-compatible with js_facade_gen, and its semantics-changing flags are silently ignored | low | Agree | R | HD-07, HD-14, HD-15 | HG-2 | Fixed (HG-2) |
| `CA-31` | Construct signatures on type-only interfaces are dropped without a diagnostic (and the class is marked `@anonymous`) | low | Agree | R | HD-11 | HG-4 | Fixed (HG-4) |
| `CA-32` | A lone CR in JSDoc escapes the `///` comment and injects Dart declarations (found by the independent re-run and, independently, as codex `DAR-022`; it overturns the closing audit's "falsified" lone-CR row) | medium | Agree | M | — | HG-5 | Fixed (HG-5) |
| `CA-33` | The closing-audit registration corrupted this file: a `$`-pattern in the `CA-11` title spliced a copy of the header and every pre-CA row into that row, and `CA-30`/`CA-31` sit outside any table | low | Already fixed | D | — | — | Fixed (D3 adoption, `18a3b0b`) |
| `DAR-001` | Filesystem compilation accepts malformed declarations and reports success | high | Agree | M | HD-13, HD-16 | HG-2 | Fixed (HG-2) |
| `DAR-002` | Explicit input failures are silently dropped when another file is readable | medium | Agree | R | HD-04 | HG-2 | Fixed (HG-2) |
| `DAR-003` | Export identity is ignored when choosing JavaScript dispatch paths | high | Agree | R | HD-17, HD-21 | HG-3 | Fixed (HG-3) |
| `DAR-004` | Named re-exports lose aliases and cannot traverse barrels | medium | Duplicate | R | HD-18, HD-19 | HG-3 | Duplicate of CA-03; fixed (HG-3) |
| `DAR-005` | Parameter lowering introduces keywords and duplicate names after allocation | medium | Agree | R | — | HG-6 | Fixed (HG-6) |
| `DAR-006` | Override arity correction fails through a second inheritance level | medium | Agree | R | — | HG-6 | Fixed (HG-6) |
| `DAR-007` | Inherited static-member hoisting creates unreserved top-level names | medium | Agree | R | — | HG-6 | Fixed (HG-6) |
| `DAR-008` | Minted alias references retain a name that semantic allocation renames | medium | Agree | R | — | HG-6 | Fixed (HG-6) |
| `DAR-009` | Dependent generic defaults resolve against the caller binder | medium | Agree | R | — | HG-4 | Fixed (HG-4) |
| `DAR-010` | Nullable generic aliases discard their explicit type arguments | medium | Agree | R | — | HG-4 | Fixed (HG-4) |
| `DAR-011` | Hoisted object literals lose enclosing generic parameters | medium | Agree | R | — | HG-4 | Fixed (HG-4) |
| `DAR-012` | JavaScript Date is exposed as Dart DateTime without conversion | high | Duplicate | R | HD-02, HD-24 | HG-4 | Duplicate of CA-01; fixed (HG-4) |
| `DAR-013` | Quoted member names keep TypeScript escape text instead of the decoded key | medium | Agree | R | — | HG-5 | Fixed (HG-5) |
| `DAR-014` | Sibling Dart imports embed raw filenames as unescaped URIs | medium | Duplicate | M | — | HG-5 | Duplicate of CA-11 (union: adds `#`); fixed (HG-5) |
| `DAR-015` | Assertion signatures are emitted as boolean-returning functions | medium | Agree | R | — | HG-4 | Fixed (HG-4) |
| `DAR-016` | Watch cannot recover when a previously missing imported file is created | medium | Agree | R | — | HG-7 | Fixed (HG-7) |
| `DAR-017` | Watch misses the transition from one emitted library to shared support | medium | Agree | R | — | HG-7 | Fixed (HG-7) |
| `DAR-018` | CLI watch chooses a common root by textual prefix | medium | Duplicate | R | — | HG-7 | Duplicate of CA-15 |
| `DAR-019` | Linker caches successful members of cycles before discovering a missing dependency | medium | Duplicate | R | — | HG-2 | Duplicate of CA-13; fixed (HG-2) |
| `DAR-020` | Private-only constructors leave a public implicit Dart constructor | medium | Duplicate | R | — | HG-4 | Duplicate of CA-16; fixed (HG-4) |
| `DAR-021` | Inherited constructors do not substitute superclass generic arguments | medium | Agree | R | — | HG-4 | Fixed (HG-4) |
| `DAR-022` | Carriage-return-only JSDoc escapes the generated Dart comment | medium | Duplicate | M | — | HG-5 | Duplicate of CA-32; fixed (HG-5) |
| `DAR-023` | Watch CLI suppresses diagnostic warnings that one-shot mode reports | medium | Agree | R | — | HG-2 | Fixed (HG-2) |
| `T-11` | String literal values are unquoted but not unescaped (`type/literals.ts:43`); same class as DAR-013 | low | Agree (inspection) | R | — | HG-5 | Fixed (HG-5) |
| `VFY-001` | The run-isolation test has no explicit timeout and fails under coverage instrumentation (32.8 s vs 30 s) | low | Agree | T | — | HG-1 | Fixed (HG-1) |
| `VFY-002` | The CLI bundle inlines all of `package.json` (scripts, devDependencies) to read `version` | low | Agree | R | — | HG-1 | Fixed (HG-1) |
| `PLN-001` | An overriding method's own type parameters are unbound in the overridden signature it restates (`covariant U Function(String) f`); found in HG-4 Phase B (P6 of DAR-009's class) | medium | Agree | R | D-24 | HG-4 | Fixed (HG-4) |
| `PLN-002` | A generic alias's right-hand side is read in the caller's type-parameter scope (`Id<T> = T` used from `g<U>` loses its arguments); found in HG-4 Phase B | medium | Agree | R | — | HG-4 | Fixed (HG-4) |
| `PLN-003` | A nullable function alias drops its `\| null` / `\| undefined` (`type Cb<T> = ((x: T) => void) \| null` → non-nullable typedef); found in HG-4 Phase B (DAR-010's class) | low | Agree | R | — | HG-4 | Fixed (HG-4 fix1) |
| `PLN-004` | A generic construct signature merged into a class emits `external Foo(U x)` plus `typedef U = dynamic` labelled "Unresolved TypeScript reference"; found in HG-4 Phase B (DAR-021's class) | low | Agree | R | HD-25 | HG-4 | Fixed (HG-4 fix1) |
| `PLN-005` | A non-generic override of a generic method (`id(x: string): string` over `id<T>(x: T): T`) is an analyzer `invalid_override`; found in HG-4 Phase B, present at baseline (override arity, DAR-006's class) | medium | Agree | R | D-24 | HG-6 | Fixed (HG-6) |
| `PLN-006` | An instance member whose key holds `.` or `,`, or is empty, binds the wrong property: `package:js` reads `@JS("a.b")` as `o["a"]["b"]`, cuts at `,`, and reads the Dart name for `""`; found in HG-5, present at baseline | medium | Agree | R | HD-26 | HG-5 | Fixed (HG-5 fix1) |
| `PLN-007` | A static or enum member whose key is not a JavaScript identifier (`"light-blue"`, `16`) makes dart2js crash on its `@JS` path; found in HG-5, present at baseline (three.js `GPUFeatureMap`, ungated) | medium | Agree | R | HD-26 | HG-5 | Fixed (HG-5 fix1) |
| `PLN-008` | Names that decode to one key or one Dart name collide: two source names binding one JavaScript key emit two members (`JS$a_u0062`, `JS$ab`), generated `library` names collide (`a b`, `a#b` → `library a_b;`); found in HG-5 | low | Agree | R | HD-28 | HG-6 | Fixed (HG-6) |
| `PLN-009` | Under a root, a value, function or class exported under a non-identifier name binds `@JS("Root.simple-alias")`: functions and variables fail at run time, a class crashes dart2js; found in HG-5 fix1, present at baseline (HG-3 routes) | medium | Agree | R | HD-27 | HG-5 | Fixed (HG-5 fix2) |
| `PLN-010` | A class whose only constructor is private, extending a class whose constructors take arguments, fails analysis (`no_default_super_constructor`); found in HG-5 fix2, present at baseline | low | Agree | R | — | HG-6 | Fixed (HG-6) |
| `PLN-011` | `pnpm test:dart`'s negative-consumer test crashes the Dart 3.13.7 analysis server on Linux: it reuses the shared analyzer cache of the hostile-text run (`a#b.dart`), the case RS-23 isolated for the positive run only; found in HG-6, present at baseline (12/13) | low | Agree | R | — | HG-6 | Fixed (HG-6) |
| `PLN-012` | A JavaScript method named `call` binds as an instance member `call` on a `@JS` class: it analyzes clean, but dart2js compiles a call of it as `call$N` and it throws at run time; found in HG-6's runtime probe, present at baseline | medium | Agree | R | HD-28 | HG-6 | Fixed (HG-6) |
| `PLN-013` | The platform-type registry maps five types (`Database`, `SqlResultSet`, `SqlResultSetRowList`, `SqlTransaction`, `SqlError`) to `dart:web_sql`, a library the Dart SDK no longer has; an input using one would import a library that does not exist. Found by the HD-10 validator in HG-8, present at baseline | low | Agree | R | HD-10, HD-29 | HG-8 | Fixed (HG-8) |
| `PLN-014` | Watch mode stopped invalidation at one hop through barrels (`export { … } from`, `export * from`) and chained type aliases: editing an upstream enum's value type or alias RHS left downstream consumers stale relative to a cold build (violating D-16); found in post-HG-8 audit | medium | Agree | R | D-16 | post-HG-8 | Fixed |
| `REL-001` | `isInteropPath` / `isInstanceKey` permits `'`, `\\`, and line terminators in `@JS(...)`; `dart2wasm` interpolates non-identifier keys unescaped into `.mjs` `x0['...']`, causing `SyntaxError`, wrong lookups, or arbitrary JS execution | critical | Agree | A/+R (Wasm) | D-34 | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-002` | Property-bag interfaces whose keys are all omitted from the factory emit 0-param `external factory Name();`, crashing at runtime under `dart2js` and `dart2wasm` | high | Agree | R | D-34 | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-003` | `shapeKeys()` pre-filter in `package:js` keyed by `dartName` instead of `jsName`, dropping structural `implements` on 17 `lib.dom` and 10 `typescript` interfaces | high | Agree | R | D-35 | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-004` | `MUST_ESCAPE_RE` covered `\uE000-\uE005` and omitted `EXPORTS_OPEN`/`EXPORTS_CLOSE` (`\uE010`/`\uE011`), regressing `CA-12` in both backends | high | Agree | A | — | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-005` | `js_interop` reused `package:js` `sdkAugmentation()` (`BROWSER_TYPES`), misclassifying 708 `package:web`-only types, `Promise<T>`, 93 `dart:html`-only types, and emitting `(this as JSObject)` on primitive wrappers (`JSString`/`JSNumber`/`JSBoolean`) | high | Agree | R | D-06, D-34 | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-006` | `declareTopLevel` missed `abstract final class` (`js_interop` `const enum`) and token-prefixed (`\uE000`/`\uE003`) unsafe top-level declarations in both backends | high | Agree | R | — | audit-03 fix round | Fixed (`c8562b7`, audit-03 fix round) |
| `REL-007` | `js_interop` `projectParent` (and watch `heritageDependents`) did not unwrap `Partial`/`Required`/`Readonly`, causing diamond heritage conflicts | high | Agree | R | D-35 | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-008` | `forwardedThrough()` in `src/watch.ts` ignored local `import { X as Y }` aliases, leaving watch mode diverged from cold builds (D-16) | high | Agree | M | D-16 | audit-03 fix round | Fixed (`c8562b7`, audit-03 fix round) |
| `REL-009` | `js_interop` unsafe static methods used `owner.context` instead of `owner.staticContext`, putting class type params out of scope | medium | Agree | R | D-34 | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-010` | Member shadowing of `JSObject`/`HTMLElement` and enum member shadowing of `String`/`num`/`Object` in `js_interop` | medium | Agree | R | D-34 | — | Deferred (revisit when a real package triggers `JSObject`/DOM or enum member shadowing; 0 occurrences across 26 real packages and 1,726-file stress corpus) |
| `REL-011` | Inherited getter vs wider union setter and inherited `toString()` vs `static JS$toString` in `js_interop` | medium | Agree | R | D-35 | — | Deferred (revisit when a real package combines inherited getter with wider union setter or inherited `Object` member with same-named static; 0 occurrences across 26 real packages and 1,726-file stress corpus) |
| `REL-012` | `NonNullable<void> \| null` emitted illegal `void?` in both backends | medium | Agree | R | — | audit-03 fix round | Fixed (`c8562b7`, audit-03 fix round) |
| `REL-013` | Overloaded leading-`_` barrel re-exports can drop overloads on collision | medium | Agree | M | D-34 | — | Deferred (revisit when a real package exports overloaded leading-`_` symbols colliding across a barrel; 0 occurrences across 26 real packages and 1,726-file stress corpus) |
| `REL-014` | `WARNING UNUSED_IMPORT` on `interface JSObject` or `const enum` containing `".toJS"` in `js_interop` | low | Agree | R | D-34 | audit-03 fix round | Fixed (audit-03 fix round) |
| `REL-015` | Stale `ROADMAP.md`, `docs/v2-real-packages.md`, `CHANGELOG.md:235`, `docs/architecture.md:112-115`, and `.github/workflows/ci.yml` missing `v2` | low | Agree | D | — | audit-03 fix round | Fixed (`c8562b7`, audit-03 fix round) |

**Counts:** 88 rows = 48 prior distinct defects (3 high, 26 medium, 19 low) + 8 duplicates + `T-11` + 2 VFY + 14 PLN + 15 audit-03 `REL-001`–`REL-015` (1 critical, 7 high, 5 medium, 2 low). Open: 0 · Fixed: 77 (65 prior through `PLN-014`; audit-03 fix round: `REL-001`–`REL-009`, `REL-012`, `REL-014`, `REL-015`) · Deferred: 3 (`REL-010`, `REL-011`, `REL-013`) · Duplicate: 8 (`CA-10` and seven `DAR`); each duplicate closes with its twin. (Until HG-4 the prior count said 31 Open where 32 rows were Open; corrected 2026-11-23.)
