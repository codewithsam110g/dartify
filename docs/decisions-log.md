# Decisions (full log)

Every decision ever made here, in order, with its reasons: accepted, superseded, deferred and pending alike. This file
is **append-only**. The only edit to an existing entry is its **Status** line, when a later decision supersedes or
refines it, or when a pending or observed one is settled.

What is in force now is listed in [decisions.md](decisions.md). Nobody needs to read this file through: open the
entries a brief cites, by ID (`### D-NN`). Hardening decisions (`HD-NN`) have their own log,
[hardening/decisions-log.md](hardening/decisions-log.md).

**Entry format**

```
### D-NN: short title
- **Status:** Accepted | Superseded by D-NN | Refined by D-NN | Deferred | Pending | Observed
- **Scope:** global | area: <name>
- **Date:** YYYY-MM-DD
- **Decision:** what was decided, as precisely as it needs to be.
- **Why:** the reasons, and the alternatives turned down.
- **Supersedes:** D-NN — what changed and why the old decision no longer holds.   (only when it replaces one)
- **Ref:** a doc, an ADR, a brief item.                                           (optional)
```

A superseding entry carries enough of the old decision's story that a reader understands the change without opening
the old entry; the old entry stays for the rest.

**History of this file.** D-01–D-32 were moved here unchanged from the one-table `decisions.md` at the D3 2.0.0 upgrade
(2026-11-23). In that format the reasons were written into the decision itself, so those entries have no separate
**Why** line. D-05–D-18 were the project's documented choices in `PLAN.md` / `CLAUDE.md` before D3 adoption; D-19–D-29
were recorded from the code as Observed and confirmed by the user at adoption (2026-11-05). Long-form reasoning for
D-05–D-15 is in [history/plan-s0-s6.md](history/plan-s0-s6.md).

---

### D-01: Project name
- **Status:** Superseded by D-38
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** Project name **dartify**, published to npm as **`dart_bindgen`**. Public GitHub repository `codewithsam110g/dartify`. Solo-developer project.
- **Ref:** `package.json`

### D-02: Licence
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** License: **Apache-2.0**.
- **Ref:** `LICENSE`

### D-03: Process
- **Status:** Refined by D-33
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** Process: **D3** (docs-driven development) with a planner/implementer loop, per `docs/process.md`.
- **Ref:** [process.md](process.md)

### D-04: Commits and attribution
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **No commits by implementation agents.** The planner commits verified checkpoints after review. **No AI attribution** in commits, PRs, code or docs.
- **Ref:** [process.md](process.md)

### D-05: v1 is a js_facade_gen drop-in targeting package:js
- **Status:** Superseded by D-43
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **v1 is a drop-in replacement for the archived `dart-lang/js_facade_gen`, targeting `package:js`.** Deliberate: existing users' `package:js` / `dart:html` dependencies extend past the generated bindings, so swapping the tool is near-zero friction where a migration is a project. v1 also emits the `dart:html` / `dart:typed_data` substitution imports js_facade_gen produced. Do not propose migrating the primary backend to `dart:js_interop`. The README states the `package:js` target explicitly.
- **Ref:** [history/plan-s0-s6.md](history/plan-s0-s6.md) "Product direction"

### D-06: v2 adds a dart:js_interop backend behind a flag
- **Status:** Refined by D-34
- **Scope:** area: v2
- **Date:** 2026-11-05
- **Decision:** **v2 adds a `dart:js_interop` backend behind a CLI flag** — a second `Backend` (`src/engine/emitter/backend.ts`) consuming the same owned `LinkedProgram`, not a second compiler. Platform types map to `package:web` instead of `dart:html`.
- **Ref:** [roadmap.md](roadmap.md)

### D-07: Versioning: the next published version is 1.0.0
- **Status:** Refined by D-36
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Versioning: the next published version is `1.0.0`.** No 0.6/0.7/0.8/0.9 (that ladder was drawn against the deleted 5-pass architecture and is void); no intermediate point releases. Optional `1.0.0-beta.n` under the npm `next` tag before the `latest` promotion. After v1: `2.0.0` (D-06). `0.5.0` stays on `main` until v1 replaces it wholesale.
- **Ref:** [history/plan-s0-s6.md](history/plan-s0-s6.md) "Release policy"

### D-08: The input contract is declaration files
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **The input contract is declaration files**, not arbitrary executable `.ts`: ambient/exported declarations, declaration merging, module/global augmentation and type syntax. No function-body, statement, implementation-inference or general expression lowering.

### D-09: Never degrade silently
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Never degrade silently.** Every unrepresentable construct survives into the output with its origin visible, and unsupported cases get a diagnostic.
- **Ref:** design principle 1

### D-10: Degrade to a named type, never bare dynamic
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Degrade to a *named* type, never bare `dynamic`** (`E-16`): mint a documented `typedef KeyOfBoxString = dynamic;` stated once, and use the name at every use site.
- **Ref:** design principle 2

### D-11: The IR is the contract
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **The IR is the contract**: anything not captured at parse time is unrecoverable. IR nodes retain the source `name`; output identity lives in `dartName` / `jsName` and reference `resolvedDartName`. Never recover a JS spelling by splitting a Dart identifier.
- **Ref:** design principle 3

### D-12: The linker owns cross-declaration semantics
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **The linker owns cross-declaration semantics** (overloads, augmentation, renaming, imports). Linking returns an owned `LinkedProgram` that backends consume explicitly.
- **Ref:** design principle 4

### D-13: Instruments are not pipeline stages
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Instruments are not pipeline stages.** The dependency graph, IR dumps and diagnostics consume phase output and live outside the shipped entry graph (`tools/graph.ts`, `tools/ir.ts`). When the graph was imported from `linkerPhase`, `@viz-js/viz` was 95% of the bundle (finding `D-07`).
- **Ref:** design principle 5

### D-14: dart analyze is the acceptance test; analyzer-clean is not "works"
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **`dart analyze` is the v1 acceptance test**, gated by an exact categorized census (`test/dart/baseline.json`): a new category, changed count or missing one fails. Analyzer-clean is **not** "works": dispatch and local type capture are proven by the dart2js runtime probe (`def_files/synthetic/runtime/`) and the e2e suite against the real npm packages.
- **Ref:** [history/plan-s0-s6.md](history/plan-s0-s6.md) "The v1 acceptance test"

### D-15: h3 is the real consumer and gate
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **h3 is the real consumer and gate.** The author maintains uber/h3's Dart bindings, generated by js_facade_gen; `def_files/h3/h3.d.ts` is the motivating input and `h3_web.golden.dart` (63/63 declarations reproduced) is a floor that must not break — never evidence that anything else works (h3 has no `extends`, `implements`, generics, interfaces or cross-file imports).
- **Ref:** [architecture.md](architecture.md) "Purpose"

### D-16: Watch output equals a cold build
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Watch mode output equals a cold build, byte for byte.** When unsure, invalidate more. Every new invalidation shortcut needs a differential edit in `test/watch-differential.test.ts`; heritage and structural-shape changes re-render everything.

### D-17: Finding IDs are stable
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Finding IDs are stable**: never renumbered or deleted (renumbering was considered at adoption and rejected: hundreds of commit messages, the CHANGELOG, tests and both release audits cite them, and history can't be rewritten); resolved ones are marked `[FIXED]`. Commit messages and PR text cite them. Pre-D3 finding prefixes (`R P T I L E D X W CA DAR`) coexist with D3's `D-NN` / `I-NN` as described under Rules above.
- **Ref:** [hardening/stage-register/README.md](hardening/stage-register/README.md)

### D-18: Branches
- **Status:** Superseded by D-37
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Branches:** `refactor/orchestration` is the working branch (broken states between briefs are fine); `main` is what ships to npm and is touched only at a release.
- **Ref:** [process.md](process.md)

### D-19: Three-phase pipeline
- **Status:** Refined by D-40
- **Scope:** area: pipeline
- **Date:** 2026-11-05
- **Decision:** **Three-phase pipeline**: symbol generation (`phase/symbolGeneration.ts` → `parser/*` → IR → `SymbolTable`) → semantic + linker (`semantic/*`, `linkerPhase.ts`) → emission (`phase/emitterPhase.ts` → `Backend`). `Transpiler` seams: `analyze()`, `analyzeProgram()`, `render()`, `transpile()`, static `transpileFromString()`.
- **Ref:** `src/transpiler.ts`

### D-20: Run-owned compiler state
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Run-owned compiler state** (task 4.11): each `Transpiler` call owns its project, resolution accumulators, symbol table, namespace aliases and diagnostics. No singleton, broad mutable `CompilationContext` or serialization lock; phases get narrow dependencies; generation diagnostics are returned, never logged through global state. The immutable parser `ParseContext` is unrelated and stays.
- **Ref:** [milestones/S4-pre-s5-barrier.md](milestones/S4-pre-s5-barrier.md)

### D-21: FQN scheme
- **Status:** Accepted
- **Scope:** area: symbols
- **Date:** 2026-11-05
- **Decision:** **FQN scheme**: `<abs file path>::<scope|segments|>Name`; `::` splits physical from logical, `|` splits scope segments; anonymous hoisted types are `<file>::Anon_<sanitised scope>`, marked explicitly (provenance is never inferred from the `Anon_` prefix).
- **Ref:** `src/symbol/fqn.ts`

### D-22: Platform types come from browserTypes.ts
- **Status:** Refined by HD-10
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** (a committed validator). **Platform types** come from `src/engine/emitter/packagejs/browserTypes.ts`, a port of js_facade_gen's `lib/dart_libraries_for_browser_types.ts` validated against Dart SDK 3.13 (500 of 633 entries kept). It is generated: regenerate and re-validate, never hand-edit. Entries match checker-confirmed `IRType.host` identity (`I-15`), never a leaf spelling. `Partial`/`Required`/`Readonly`/`NonNullable` lower to their argument; every other unmapped host type is a named `dynamic` typedef (`E-36`).
- **Ref:** `browserTypes.ts`

### D-23: Never emit the shapes that crash the Dart 3.13 analyzer
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Never emit the two shapes that crash the Dart 3.13 analyzer** (`E-37`): a type-parameter bound naming a `dynamic` typedef, and a `dynamic` typedef instantiated with a generic function's own type parameter. Bounds are emitted only when class-like; dynamic-like aliases drop their arguments.

### D-24: Overrides must be provable
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Overrides must be provable against every overridden declaration**, not only the nearest (TypeScript checks structurally, Dart nominally): `provableSubtype`, the inherited-member chain, `covariant` and parameter padding.
- **Ref:** `src/engine/emitter/packagejs/`

### D-25: Computed and symbol keys
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Computed / symbol keys** are retained in the IR and emitted as an explicit unsupported diagnostic; a symbol expression is never stringified.

### D-26: Emission errors are contained and visible
- **Status:** Accepted
- **Scope:** area: emitter
- **Date:** 2026-11-05
- **Decision:** **Emission errors are contained and visible**: each declaration is wrapped in a `try/catch` that produces a `// ERROR emitting …` marker plus an `EMIT_ERROR` diagnostic. The stress tier asserts on output (no markers, no returned errors), not merely on the absence of an exception; new tiers do the same.
- **Ref:** `test/stress.test.ts`

### D-27: Reference ledgers change only deliberately
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Reference ledgers change only deliberately.** `test/conformance/ledger.json` fails both when a parity case regresses and when a non-parity case starts matching (promote it with the reason removed); `test/dart/baseline.json` is exact.
- **Ref:** `test/conformance/`

### D-28: Toolchain
- **Status:** Refined by D-32
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** (Node floor). **Toolchain**: pnpm (`packageManager` pinned, `pnpm-lock.yaml`); Node `^20.19.0 \|\| ^22.12.0 \|\| >=23` (floor set by `yargs@18`); ESM bundle via tsup; `ts-morph` ≥ 28 (tuple `OptionalTypeNode`, `T-10`). Generated `*.dart` is git-ignored; hand-written Dart under `def_files/**` and `test/**` is allow-listed (`X-16`).
- **Ref:** `package.json`, `.gitignore`

### D-29: The legacy implementation is an exhibit
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **`docs/history/legacy/`** is the author's original 3-day implementation, kept as an architectural exhibit: not built, not type-checked, not to be "cleaned up".
- **Ref:** [history/README.md](history/README.md)

### D-30: Hardening before release and v2
- **Status:** Refined by D-36
- **Scope:** area: release
- **Date:** 2026-11-05
- **Decision:** **Hardening before release and v2.** Every verified finding of the v1 release audits (the 48 of the combined master report) and the open pre-D3 findings go through the hardening gate ([hardening/](hardening/README.md)) before the `1.0.0` publish; v2 starts after the publish. A finding that turns out impractical to fix is closed only by an explicit HD decision (Won't fix / known issue), never by omission.
- **Ref:** [roadmap.md](roadmap.md)

### D-31: js_facade_gen parity is a floor, not the goal
- **Status:** Refined by D-44
- **Scope:** global
- **Date:** 2026-11-05
- **Decision:** **Refines D-05: js_facade_gen parity is a floor, not the goal.** dartify's aim is type safety and a better developer experience instead of `dynamic` everywhere. Output matches js_facade_gen where that serves users and may be better where it can (named types, correct dispatch, typed interop). Every departure is deliberate: recorded in `test/conformance/ledger.json` (D-27) or, for a design-level one, in an HD. Command-line parity is best effort (HD-07).
- **Supersedes:** D-05 (refines it; the reason is in the Decision line above)
- **Ref:** [hardening/decisions.md](hardening/decisions.md) HD-02, HD-07

### D-32: Node 22.12 is the floor
- **Status:** Accepted
- **Scope:** area: toolchain
- **Date:** 2026-11-05
- **Decision:** **Refines D-28: Node 22.12 is the floor; Node 20 is dropped.** `engines.node` becomes `^22.12.0 \|\| >=24`; the CI Node matrix is 22.12.0, 24.x and 26.x (the floor of each supported line plus the current one); the bundle targets `node22`. Node 20 reached end-of-life on 2026-04-30, and the test runner chosen in HG-1 (vitest 5) supports only `^22.12.0 \|\| ^24.0.0 \|\| >=26.0.0`. Breaking for anyone running dartify on Node 20 — `0.5.0` declared no `engines` — so the `1.0.0` CHANGELOG states it.
- **Supersedes:** D-28 (refines it; the reason is in the Decision line above)
- **Ref:** [hardening/milestones/HG-1.md](hardening/milestones/HG-1.md)

### D-33: Who implements is chosen per piece of work
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-11-23
- **Decision:** **Refines D-03: who implements a piece of work is chosen per piece of work.** Process: D3, per `docs/process.md`. The planner does small work itself (a few files, no new design, reviewable in one sitting) and hands brief-sized work to an implementer agent; either way the work follows the same docs-first rules, gate and merge.
- **Supersedes:** D-03 (refines it; the reason is in the Decision line above)
- **Ref:** [process.md](process.md)

### D-34: The `dart:js_interop` backend
- **Status:** Refined by D-35
- **Scope:** area: v2
- **Date:** 2026-12-13
- **Decision:** **Refines D-06.** The `dart:js_interop` backend is `src/engine/emitter/jsinterop/`, a second `Backend` over the same `LinkedProgram`, selected by `--target js_interop` (`TranspilerOptions.target`, `WatchSessionOptions.target`, `transpileFromString`'s `target`); `--target package:js` is the default and its output stays byte-identical to v1, which the whole v1 gate enforces on the v2 branch. The backend follows the Dart interop documentation (https://dart.dev/interop/js-interop): every class and interface is an `extension type X._(JSObject _$X) implements JSObject` (each type its own representation name, so two same-library supertypes never both declare `_`); members are `external` with `@JS('key')` where the Dart name differs; an interface is an object-literal factory with named parameters for the keys that are Dart names; platform types are `package:web` extension types (the generated `WEB_TYPES` registry, checked against package:web in the Dart gate); arrays, promises and functions are `JSArray<T>`, `JSPromise<T>` and `JSFunction`; unions, `unknown` and `any` are `JSAny?`; symbol index keys are `JSSymbol`; generic parameters are bounded by `JSAny?` and type arguments are JavaScript types; `Date` is the same `JSDate` (with `toDateTime` / `fromDateTime`) as an extension type; keys and paths `@JS` cannot spell (`.`, `,`, empty) bind through `dart:js_interop_unsafe`; a call signature is a `call` method through `Reflect.apply`; a member named like an `Object` member binds as `JS$name` (matching HD-28); leading-underscore top-level exports (`_helper`) are renamed to `$helper` (suffixed on collision) with `@JS('_helper')` so other Dart libraries can call them, and `{@inheritDoc}` tags are stripped from JSDoc comments; a static that clashes with an inherited instance member is a top-level `Owner_name` binding; heritage on a JavaScript type with no extension type to implement is dropped with `HERITAGE_DROPPED`.
- **Why:** `dart analyze` does not check `dart:js_interop`'s static rules and `dart compile js` / `dart compile wasm` do (no Dart function types, `Object?`, `dynamic` or named parameters in externals; extension-type member conflicts; getter/setter subtyping), so each rule above is checked under Dart 3.13 in the gate (both JS and Wasm). The names PHASE2 allocates (HD-28) are kept, so both targets bind the same keys and the runtime probes of the package:js gate run unchanged against the js_interop output (10 programs, the same expected output except where a list arrives as a `List<String>`). Alternatives turned down: a separate IR walk (D-06: one compiler); `@staticInterop` classes (deprecated in favour of extension types); mapping arrays to `List` (needs a copy at every call; `toDart` is explicit); typed Dart callback wrappers (much heavier output).
- **Ref:** `test/dart/jsinterop-gate.test.ts`, `test/jsinterop-backend.test.ts`

### D-35: js_interop output on real packages
- **Status:** Accepted
- **Scope:** area: v2
- **Date:** 2026-12-13
- **Decision:** **Refines D-34 after generating 26 real npm packages ([v2-real-packages.md](v2-real-packages.md)).** In js_interop output: every type parameter is bounded by `JSAny?`, its TypeScript bound in a comment; a supertype is left out, with a comment and a diagnostic, when it would make the type implement itself (`HERITAGE_CYCLE`, seen through `Partial`, `Required`, `Readonly` and structural conformances), implement one generic type with two sets of type arguments (`HERITAGE_GENERIC_CONFLICT`, the first kept), or repeat a `package:web` type a project supertype already implements (`HERITAGE_OVERLAP`); a read-only member whose supertypes have setters of other types, or setters from two declarations, also declares a setter of the getter's type, and a redeclared getter restates its own setter; import prefixes avoid every identifier the library's code uses and Dart's built-in identifiers; only Dart primitives (`JSString`, `JSNumber`, `JSBoolean` and typedefs of them) are converted with `.toDart` / `.toJS` in call signatures. package:js output is unchanged (and v1 `package:js` output on those packages is left untouched for parity).
- **Why:** each was a dart2js or analyzer error on a real package (bounds: TypeScript checks structurally, Dart nominally; heritage and setters: extension types cannot implement themselves or two instantiations of one type, and inherited setters must agree and take the getter's type; prefixes: a local name shadows a prefix and `static` cannot be one; conversion: `.toDart` exists on primitives only). Before, 14 of 26 packages compiled; after, all 26 compile with no analyzer errors. Alternatives turned down: failing generation on these shapes (every large package would fail); keeping named bounds.
- **Ref:** [v2-real-packages.md](v2-real-packages.md), `tools/realPackages.ts`, `def_files/synthetic/jsinterop/realworld/`, `test/jsinterop-backend.test.ts`

### D-36: Release order and 1.1.0 versioning for `--target js_interop`
- **Status:** Accepted
- **Scope:** area: release
- **Date:** 2026-12-13
- **Decision:** **Refines D-07 and D-30.** `1.0.0` ships the hardened `package:js` generator on `main` first. The `dart:js_interop` backend (`--target js_interop`) was developed on the `v2` branch before publishing `1.0.0` and ships immediately after `1.0.0` as **`1.1.0`** (strictly additive: default target stays `package:js` and `package:js` output is byte-identical across 2,060 files).
- **Supersedes:** D-07, D-30 (refines them; the reason is in the Decision line above)
- **Ref:** D-06, D-07, D-30, D-34

### D-37: Branches: `dev` for work, `main` for releases only
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** **`dev` is the working branch**: each brief branches from it and merges back, it is pushed after every merge, and broken states between briefs are fine. **`main` holds only released code**: it moves only when the user merges a release pull request from `dev`, and that commit is the one tagged and published (`docs/procedures/release.md`). Nothing is committed to `main` directly, docs included. A fix that cannot wait for unreleased work on `dev` goes on a `hotfix/<id>` branch from `main`, is released through a pull request into `main`, and `main` is then merged back into `dev`. GitHub's default branch stays `main`, so the repository page shows what npm ships; contributions target `dev`.
- **Why:** `refactor/orchestration` named a refactor that is finished, and after `1.0.0`/`1.1.x` post-release fixes (the `1.1.1` README, roadmap status) were committed straight to `main`, which left the working branch behind it. One working branch and one release-only branch keeps both honest. Turned down: `main` as the working branch plus a separate release branch, which is conventional but would show unreleased docs on the repository page and invert the "`main` is what ships" rule the procedures already rely on.
- **Supersedes:** D-18. The working branch is renamed from `refactor/orchestration` to `dev` (same history, nothing lost: `refactor/orchestration`, `v2` and `codex-audit` were all merged into `main`), and `main`'s rule is tightened from "touched only at a release" to "moves only through a release pull request".
- **Ref:** [process.md](process.md), [procedures/release.md](procedures/release.md)

### D-38: Public name `dart_bindgen` everywhere
- **Status:** Refined by D-42
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** The project's public name is **`dart_bindgen`** everywhere a user meets it: the npm package and CLI command (unchanged), the GitHub repository (`codewithsam110g/dart_bindgen`, renamed from `codewithsam110g/dartify`; GitHub redirects the old URLs), the public site, the README and the docs. Solo-developer project (unchanged).
- **Why:** the npm name `dartify` belongs to an unrelated package for the same purpose (one version, `0.1.0`, published 2025-07-04, nothing since) that also installs a `dartify` command. A repository and a site called dartify send people to `npm i dartify`, which installs someone else's code. `dart-bindgen` and `dartbindgen` are unregistered on npm, and npm refuses new names that differ from an existing one only by punctuation. Turned down: keeping "dartify" as the project name and showing the install line everywhere (the confusion stays); asking the owner for the npm name (out of our hands, and a second rename if it works).
- **Supersedes:** D-01. The project name changes from dartify to `dart_bindgen` and the repository is renamed to match; the npm name, the command and the solo-developer setup do not change.
- **Ref:** `package.json`, D-39

### D-39: The public site
- **Status:** Refined by D-41 and D-46
- **Scope:** area: site
- **Date:** 2026-12-19
- **Decision:** The public site lives in **a separate public repository** and uses `dart_bindgen` only as a **published npm package**, never this repository's source. It is **fully static**: generation runs in the visitor's browser, and the example gallery is compiled with dart2js and dart2wasm in that repository's CI. It is hosted on **Cloudflare** at **`dart-bindgen.ssrk.dev`**. It depends on a public in-memory API from this package (planned for `1.2.0`).
- **Why:** an outside consumer tests what npm actually ships and catches packaging defects that importing this repository's source would hide (today `import "dart_bindgen"` runs the CLI, and `I-02` was found this way); site work also stays out of these docs and out of `main`. In-browser generation was measured in a spike: h3 and Leaflet, both targets, byte-identical to the CLI in headless Chrome, about 1.2 MB brotli, 55-130 ms per file. Cloudflare: the domain's DNS is already there and static requests are free without a cap. Turned down: a `site/` folder in this repository (needed an exception to the branch rule and hides packaging defects); generation on a server (cold starts, untrusted input on a server); Vercel (monthly bandwidth cap on the Hobby plan, while every playground visit downloads the TypeScript compiler).
- **Ref:** [issues.md](issues.md) (`I-02`, `RS-26`)

### D-40: The public API (`1.2.0`)
- **Status:** Refined by D-43 and D-45
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** From `1.2.0` the package has a **typed public API** with two entry points. **`dart_bindgen`** runs anywhere JavaScript runs: everything reachable from it imports no Node built-in, reads no `process`, never prints and never depends on a current directory. **`dart_bindgen/node`** adds the disk file system, input globbing and output writing. The API generates in one shot over a file system the caller supplies (in memory or on disk) and returns the generated files, every diagnostic (syntax, symbol generation, link and backend) and the structured reports as data, with an optional callback for the human-readable log lines. TypeScript's standard library is built in and exported; other packages' typings can be linked in, are read for types and are never emitted. **The CLI uses only these two entry points**, like an outside user; its watch mode (`-w`) is the one exception until a public build-session API ships in `1.3.0`. The IR, ts-morph and TypeScript objects never appear in a public type, and the package's `exports` block deep imports. Generated output does not depend on the file system or environment that produced it. Everything exported from the two entry points follows semver from `1.2.0`.
- **Why:** the public site (D-39) and any tool that embeds the generator need a library, and today the package's `main` is the CLI, so importing it runs the CLI. Keeping compiler objects out of the public types lets a later move to TypeScript 7's API (`RS-26`) happen without breaking users. Making the CLI a consumer keeps the CLI and the API from drifting. A browser spike (2026-12-19) showed the pipeline runs in a browser with output byte-identical to the CLI, and that a hidden `process.cwd()` dependency silently dropped a declaration (`I-02`), hence the strict boundary. The watch session was left for `1.3.0`: nothing in `1.2.0` needs it, and making it public freezes the incremental-build contract. Turned down: exporting `Transpiler` as it is (ts-morph types and Node-only paths in the public surface); separate browser and Node builds (two code paths that drift); exporting the IR (would freeze an internal contract, D-11).
- **Supersedes:** D-19 (refines it: `Transpiler` and its seams stay internal; the two public entry points sit in front of them).
- **Ref:** [milestones/API-1.md](milestones/API-1.md), [issues.md](issues.md) (`I-02`, `RS-26`)

### D-41: Ready-made bindings come from the site
- **Status:** Superseded by D-47
- **Scope:** area: site
- **Date:** 2026-12-19
- **Decision:** Ready-made, verified bindings for popular npm packages are built and published by the **site repository** (D-39) from the **published** `dart_bindgen` package: generated in both targets, checked with `dart analyze`, compiled with dart2js and dart2wasm and run where a runtime probe exists, and offered for download per package version and per `dart_bindgen` version. This repository ships no bindings; it keeps `pnpm real-packages` as its own release check.
- **Why:** bindings depend on the library's version, the generator's version and the target, so publishing them is a catalogue with its own cadence, and building them from the npm package tests what users actually get. Turned down: shipping bindings inside the npm package (Dart users don't install from npm, and every catalogue update would need a generator release); a pub.dev package per library for now (an ongoing commitment per upstream library; worth revisiting once the catalogue shows what people use).
- **Supersedes:** D-39 (refines it: the site also hosts the bindings catalogue).
- **Ref:** D-39

### D-42: Generated Dart says `dart_bindgen` too
- **Status:** Refined by D-43
- **Scope:** global
- **Date:** 2026-12-19
- **Decision:** `1.2.0` renames the project's name inside generated Dart: the support library file `dartify_support.dart` becomes `dart_bindgen_support.dart` (with its `library` line), and the fallback library name `dartify_<name>` (for files whose name is not a Dart identifier) becomes `dart_bindgen_<name>`; the internal keys `dartify-support` and `dartify:generated` follow for consistency. This is the **only** deliberate change to generated output in `1.2.0`: from then on, "`package:js` output is byte-identical to `1.0.0`" means identical once these names are mapped. It lands as its own change after API-1, checked by comparing every corpus with `1.1.1` under that mapping. The changelog tells users to regenerate into a clean folder and delete the old `dartify_support.dart`.
- **Why:** one name everywhere (D-38) is cheapest now, before the package is publicised and while no user depends on these names. Generated libraries import and re-export the support library themselves, so users only regenerate. Strictly it is a change to output files in a minor release; shipping it as `2.0.0` was turned down because nobody depends on these names yet. Keeping it out of API-1 keeps that brief's "no output change" proof exact.
- **Supersedes:** D-38 (refines it: the name now also covers generated Dart).
- **Ref:** D-05, D-36, D-38

### D-43: The next release is `2.0.0`, and `dart:js_interop` becomes the default
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-20
- **Decision:** The next release is **`2.0.0`**, not `1.2.0`. It carries the public API (D-40), the generated-name rename (D-42) and a new **default output: `--target js_interop`**. `package:js` output stays available with `--target package:js`, for projects coming from js_facade_gen, and both outputs are supported (what that means for the `package:js` output is a separate decision). The watch-session API planned for `1.3.0` becomes `2.1.0`. Wherever D-40 and D-42 say `1.2.0`, read `2.0.0`.
- **Why:** dart:js_interop is the interop Dart is moving to and the only one that compiles to WebAssembly, and on 26 real packages it compiles for all 26. Changing the default and renaming generated files both change what an existing user gets when they regenerate without new flags, which semver treats as breaking; a major version tells anyone on `^1.x` to regenerate deliberately, and npm does not upgrade them by itself (npm counted 667 downloads in the week after `1.1.1`, mostly release activity). Turned down: shipping it as `1.2.0` with a CHANGELOG note.
- **Supersedes:** D-05 (`package:js` is no longer the primary output or the default). Refines D-40 and D-42 (their version).
- **Ref:** D-36, D-40, D-42

### D-44: `package:js` output: working bindings in js_facade_gen's shape
- **Status:** Accepted
- **Scope:** global
- **Date:** 2026-12-20
- **Decision:** From `2.0.0`, `package:js` output aims to compile and work for the same libraries as `dart:js_interop` output (the measure: the 26 real packages of `docs/v2-real-packages.md` compile in both), while keeping js_facade_gen's shape of code, meaning the same names, classes and members a js_facade_gen user already calls, so that moving to dart_bindgen needs few code changes. The promise that `package:js` output is byte-identical to `1.0.0` ends with `2.0.0`: every change to `package:js` output is deliberate and recorded, and the js_facade_gen conformance cases (`test/conformance/ledger.json`, D-27) keep checking the shape. There is no flag that reproduces `1.x` output; the `1.x` line stays on npm (`npm i dart_bindgen@1`). The work is part of `2.0.0`, so every change to generated output lands in one major release.
- **Why:** people switch generators to get working bindings, not the same errors. 17 of the 26 packages fail in `package:js` output today because of Dart class rules (an override must accept its parent's parameter types, a field cannot share a name with a method, a class cannot inherit from itself) that the frozen output never handled; `dart:js_interop` output got the equivalent fixes in D-35. Turned down: a strict flag reproducing `1.x` output (a second, frozen emitter to maintain inside `2.x` for output `1.x` already provides); doing the fixes in a `2.x` minor (they are likely to change output that compiles today, as D-35 did).
- **Supersedes:** D-31 (refines it: parity stays a floor, and working output in both formats becomes the goal; ends for `2.0.0` the byte-identity promise stated with D-36).
- **Ref:** D-27, D-35, D-36, D-43, [v2-real-packages.md](v2-real-packages.md)

### D-45: Linked packages are emitted when they are used
- **Status:** Accepted
- **Scope:** area: api
- **Date:** 2026-12-20
- **Decision:** Typings linked into the library API (an in-memory `node_modules`) behave exactly like `node_modules` on disk for the CLI: they are not inputs, but when the inputs use their types, bindings for those files are generated and returned (Leaflet with `@types/geojson` linked also yields `geojson/index.dart`). A package that is absent still gives the unresolved-reference diagnostics. D-40's clause "are read for types and are never emitted" is withdrawn.
- **Why:** the `1.1.1` CLI has always written bindings for the dependency typings the inputs reference, so that the inputs' bindings can import them; the Dart gate relies on those imports, and "never emitted" would have changed generated output and left the inputs' bindings with dangling imports. The planner's API-1 brief repeated D-40's clause; the implementer found the contradiction and kept the shipped behaviour (API-1 planner rulings, 2026-12-20). Turned down: a types-only mode for linked packages, which nothing needs yet.
- **Supersedes:** D-40 (refines it: corrects the clause on linked typings).
- **Ref:** [milestones/API-1.md](milestones/API-1.md)

### D-46: The site develops against a local build; it deploys only published versions
- **Status:** Accepted
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** While a dart_bindgen release is unpublished, the site repository may develop and test against a local build of the generator's `dev` branch (a packed tarball installed as its dependency), served and previewed locally. A public deployment of the site uses only a dart_bindgen version published on npm. The site's pages are named Examples (text examples), Live demos (running web apps built from generated bindings) and Generator (generation in the browser, formerly Playground).
- **Why:** the Generator and the live demos need the `2.0.0` library API, and testing them locally against `dev` unblocks that work without publishing a prerelease; deploying only published versions keeps the public site showing what users can install (D-39). Turned down: publishing `2.0.0-beta.1` on npm `next` only to unblock the site.
- **Supersedes:** D-39 (refines it: adds the local-development rule and the page names).
- **Ref:** D-39, D-40

### D-47: Verifiable ready-made bindings, installed with `dart pub` from the site
- **Status:** Accepted
- **Scope:** area: site
- **Date:** 2026-12-20
- **Decision:** Ready-made bindings for supported npm libraries come from a public repository, `codewithsam110g/dart_bindgen-bindings`, which works like DefinitelyTyped but holds no hand-written code: one config per library (npm package, exact version, where its typings come from, the dart_bindgen version and flags) and a runtime test. CI generates the Dart, and users install it with `dart pub` from a package repository the site serves at `https://dart-bindgen.ssrk.dev/pub` (a `hosted:` dependency); nothing is published to pub.dev. Package names are `bindgen_<library>`, where `<library>` is the npm name lowercased with every other character turned into `_` (`h3-js` → `bindgen_h3_js`, `@codemirror/view` → `bindgen_codemirror_view`); an index file in the repository maps each npm package to its name, and CI refuses a duplicate. A package's major and minor version follow the library's, and its patch counts the bindings' own revisions. Packages carry `dart:js_interop` output. Every package must meet all of these, enforced by CI: it is generated only by CI from the recorded inputs; regenerating it from the same inputs gives byte-identical files; its typings match npm's integrity hash; the archive contains only `lib/**/*.dart`, `pubspec.yaml`, `LICENSE`, `README.md` and `CHANGELOG.md` (no `hook/`, no `bin/`, nothing else); the listing carries each archive's SHA-256; each archive has a signed GitHub build attestation; the typings' licence is permissive (MIT, BSD, Apache-2.0 or ISC) and travels with the package; and it passes `dart analyze`, dart2js, dart2wasm and its runtime test against the real library. At the `2.0.0` launch the repository offers the 26 libraries of `docs/v2-real-packages.md`, or the subset of them that meets the bar; after that, libraries are added by pull request. The live demos are a separate, smaller set chosen for being fun and showing variety; the two sets may overlap. Before anything is built, a spike confirms that `dart pub` accepts the repository served as static files.
- **Why:** the owner wants broad support, because ready-made bindings help everyone who would otherwise generate their own, but not as opaque downloads: a zip asks users to trust its contents. Building only in CI from public, recorded inputs, checking that the build reproduces, allow-listing the archive's files and having `dart pub` verify a published hash and an attestation let anyone check a package instead of trusting it. `dart pub get` runs no package code, and with `hook/` excluded installing a binding runs nothing. Turned down: zip downloads from the site (opaque, no versions); publishing to pub.dev (the owner does not want packages there, and names there are permanent and global); a registry of hand-written or hand-edited bindings (unreviewable at scale).
- **Supersedes:** D-41 (the bindings come from their own repository and are installed through `dart pub`, not offered as downloads).
- **Ref:** D-39, D-46, [v2-real-packages.md](v2-real-packages.md)
