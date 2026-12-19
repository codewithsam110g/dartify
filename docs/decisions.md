# Decisions (active index)

What is in force now, one line each. The full text of every decision, its reasons and everything it replaced are in
[decisions-log.md](decisions-log.md). This page is what every session and every implementer reads; the log is read by
ID, when a brief cites an entry.

**Rules**

- IDs are `D-NN`, assigned in order and never reused or renumbered.
- **A decision's text lives in the log, once.** A row here is its one-line statement, nothing more.
- **Global** decisions bind all work: a decision is global if an implementer on an unrelated brief could break it
  without knowing it exists. Everything else is **area-scoped**: it is listed under "By area" by ID only, and reaches
  an implementer when a brief cites it.
- A decision is changed only by a new entry in the log that **supersedes** it (or *refines* it, when the new one
  narrows rather than replaces). The superseded entry stays in the log, marked; its row leaves this page.
- Deferred and Pending items stay here until they are decided, because they are open.
- Code, docs and briefs refer to decisions by ID ("per D-09"). Code comments cite only decision IDs, never brief or
  finding IDs, which are temporary.
- Implementers never edit this page or the log. They propose decisions in their report; the planner writes them after
  the user agrees, in the log and here in the same commit. `d3-check-decisions` checks that the two agree.
- **ID namespaces (D-17).** The pre-D3 stage register uses `D-01`–`D-07` and `I-01`–`I-15` as *finding* IDs (dead code,
  IR). They keep their numbers, so `D-01`–`D-07` exist as both decisions and findings. Outside the stage register a bare
  `D-NN` / `I-NN` means a D3 decision / issue; a pre-D3 finding is written "finding `D-07`" wherever it could be read
  either way. Inside `hardening/stage-register/` the old meaning stands. Hardening decisions are `HD-NN`
  ([hardening/decisions.md](hardening/decisions.md), log [hardening/decisions-log.md](hardening/decisions-log.md));
  risks and suggestions are `RS-NN` ([issues.md](issues.md)).

## Global

| ID | Decision | Date |
|----|----------|------|
| D-02 | License: **Apache-2.0**. | 2026-11-05 |
| D-03 | Process: **D3**, per `docs/process.md` (refined by D-33). | 2026-11-05 |
| D-04 | **No commits by implementation agents**; the planner commits after review. **No AI attribution** anywhere. | 2026-11-05 |
| D-07 | **The next published version is `1.0.0`**; no intermediate point releases; optional `1.0.0-beta.n` under npm `next` (refined by D-36). | 2026-11-05 |
| D-08 | **Input is declaration files only**: no function-body, statement, implementation-inference or expression lowering. | 2026-11-05 |
| D-09 | **Never degrade silently**: every unrepresentable construct stays visible and gets a diagnostic. | 2026-11-05 |
| D-10 | **Degrade to a named, documented typedef**, never bare `dynamic` at a use site. | 2026-11-05 |
| D-11 | **The IR is the contract**: source `name` is kept; output identity lives in `dartName`/`jsName`/`resolvedDartName`; never split a Dart identifier to recover JS. | 2026-11-05 |
| D-12 | **The linker owns cross-declaration semantics** and returns an owned `LinkedProgram` that backends consume. | 2026-11-05 |
| D-13 | **Instruments are not pipeline stages**: `tools/graph.ts`, `tools/ir.ts` stay out of `src/` and the shipped bundle. | 2026-11-05 |
| D-14 | **`dart analyze` with an exact census is the acceptance test**; analyzer-clean is not "works": runtime is proven by the dart2js probe and e2e. | 2026-11-05 |
| D-15 | **h3 is the real consumer**: its 63-declaration golden is a floor, never evidence that anything else works. | 2026-11-05 |
| D-16 | **Watch output equals a cold build, byte for byte**; every invalidation shortcut needs a differential edit. | 2026-11-05 |
| D-17 | **Finding IDs are stable**: never renumbered or deleted; commits cite them. | 2026-11-05 |
| D-20 | **Run-owned compiler state**: no singleton, broad mutable context or serialization lock. | 2026-11-05 |
| D-22 | **`browserTypes.ts` is validated against the Dart SDK** (`tools/browserTypes.ts`, refined by HD-10, HD-29). | 2026-11-05 |
| D-27 | **Reference ledgers change only deliberately**: `test/conformance/ledger.json` and `test/dart/baseline.json`. | 2026-11-05 |
| D-28 | **Toolchain**: pnpm with a pinned lockfile, tsup ESM bundle, `ts-morph` ≥ 28; generated `*.dart` git-ignored except allow-listed fixtures (refined by D-32). | 2026-11-05 |
| D-29 | **`docs/history/legacy/` is an exhibit**: not built, not type-checked, not cleaned up. | 2026-11-05 |
| D-31 | **js_facade_gen parity is a floor, not the goal**: type safety and better DX over `dynamic`; every departure is recorded (refined by D-44). | 2026-11-05 |
| D-33 | **Who implements is chosen per piece of work**: the planner does small work itself, an implementer takes brief-sized work; same rules either way. | 2026-11-23 |
| D-34 | **The `dart:js_interop` backend**: `--target js_interop` emits extension types over `dart:js_interop` and `package:web` from the same IR and names as package:js output (`JS$toString` for `Object` members, `$name` for leading-`_` exports). | 2026-12-13 |
| D-35 | **js_interop output on real packages**: bounds become `JSAny?`; heritage Dart forbids is left out with a diagnostic; partner setters; strict import prefixes; primitive-only conversion. | 2026-12-13 |
| D-36 | **Release order and `1.1.0` versioning**: `1.0.0` ships `package:js` first; `--target js_interop` is strictly additive and ships next as `1.1.0` (refines D-07, D-30). | 2026-12-13 |
| D-37 | **Branches**: `dev` is the working branch; `main` holds only released code and moves only through a release pull request from `dev` (supersedes D-18). | 2026-12-19 |
| D-38 | **Public name `dart_bindgen` everywhere**: npm, CLI, GitHub repo `codewithsam110g/dart_bindgen`, site, README and docs (supersedes D-01). | 2026-12-19 |
| D-40 | **Public API (`1.2.0`)**: entries `dart_bindgen` (runs anywhere: no Node built-ins, `process`, printing or cwd) and `dart_bindgen/node`; files, diagnostics and reports returned as data; the CLI uses only these entries (`-w` excepted until `1.3.0`); no IR or compiler objects in public types. | 2026-12-19 |
| D-42 | **Generated Dart says `dart_bindgen`** (`dart_bindgen_support.dart`, `dart_bindgen_<name>`): the one deliberate output change in `1.2.0`; byte-identity with `1.0.0` holds once these names are mapped. | 2026-12-19 |
| D-43 | **Next release is `2.0.0`; the default output becomes `--target js_interop`**; `package:js` stays available for js_facade_gen projects (supersedes D-05; D-40/D-42 read `2.0.0`). | 2026-12-20 |
| D-44 | **`package:js` output: working bindings in js_facade_gen's shape** (aim: the 26 real packages compile in both outputs); byte-identity with `1.0.0` ends at `2.0.0`; no strict `1.x` flag (refines D-31). | 2026-12-20 |
| HD-01 | The hardening gate keeps its decisions, register and briefs in `docs/hardening/`; imported audits are documents only. | 2026-11-05 |
| HD-08 | CI pins the exact Dart SDK of the analyzer baseline; the SDK and `test/dart/baseline.json` change together. | 2026-11-05 |
| HD-13 | **TypeScript syntax errors are generation failures**: every one reported with `file:line:col TSnnnn`, nothing written, exit 1 (refined by HD-16). | 2026-11-05 |

## By area

| Area | Active decisions |
|------|------------------|
| v2 | D-06, D-34, D-35 |
| pipeline | D-19 |
| symbols | D-21 |
| emitter | D-23, D-24, D-25, D-26 |
| release | D-30, D-36 |
| toolchain | D-32 |
| site | D-39, D-46, D-47 |
| api | D-45 |

Hardening decisions by area are listed in [hardening/decisions.md](hardening/decisions.md).

## Deferred

| ID | Decision | Revisit when |
|----|----------|--------------|

## Pending

| ID | Question | Owner milestone |
|----|----------|-----------------|
