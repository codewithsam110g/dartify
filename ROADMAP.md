# Roadmap

**`1.0.0` (`package:js`) and `1.1.0` / `1.1.1` (`--target js_interop`) are
shipped on `main` and npm.** The full compiler rebuild, hardening gate
(HG-1–HG-8 + release audit `03-release-62f9beb`), and `dart:js_interop` +
`package:web` backend are live.

The engineering detail lives in [`docs/`](docs/README.md): milestone status in
[`docs/roadmap.md`](docs/roadmap.md), decisions in
[`docs/decisions.md`](docs/decisions.md), and the defect register in
[`docs/hardening/`](docs/hardening/README.md). This file is the short version.

---

## Where things stand

Since `0.5.0`, the project was rebuilt as a three-phase compiler,
**symbol generation → linker → emission**, around a target-agnostic IR, and
released as `1.0.0` (`package:js`) and `1.1.0` / `1.1.1` (`--target js_interop`):

- **S0–S4** made the IR lossless, the link graph truthful, and the semantic
  layer own merging, overloads and naming.
- **The pre-S5 barrier** removed all process-global state (every compiler run
  owns its project, symbol table and diagnostics), preserved module exports,
  const enums and TypeScript host-type identity, normalized impossible
  intersections to `Never`, stopped bare-name links across unrelated modules,
  and made generated names order-independent.
- **S5** rebuilt the `package:js` emitter once, behind a backend seam.
- **S6** made the `js_facade_gen` reference cases and the shipped h3 bindings
  executable gates, added a Dart analyzer + dart2js runtime gate and CI.
- **After S6**, an end-to-end suite runs generated bindings against the real
  h3-js, three and leaflet packages, and `--watch` rebuilds incrementally in
  well under 100 ms, verified byte for byte against cold builds.

Measured results:

| | |
|---|---|
| h3 | 0 analyzer errors/warnings; reproduces all 63 declarations of the js_facade_gen bindings h3 ships today |
| Leaflet (3 libraries) | 0 errors/warnings |
| three.js (420 libraries) | 0 errors/warnings |
| js_facade_gen reference cases | 67/90 parity, 16 improved, 2 differ, 5 out of scope |
| runtime | dart2js probe passes: overloads, rest args, constructors, renames, index operators, factories, promises, `JSDate` |
| end-to-end | Dart programs using the h3, three.js and Leaflet bindings produce the same results as the JavaScript libraries |
| watch | rebuild after an edit (`pnpm bench`, HD-09): leaf edits 14–109 ms, three.js `Vector3.d.ts` core edit 0.12–0.73 s |

---

## v1.0.0 hardening (complete)

The 48 verified findings of the v1 release audits plus the follow-up `VFY`/`PLN`
defects went through briefs HG-1 to HG-8 on `refactor/orchestration`:
`JSDate` for JavaScript `Date`, export-graph runtime paths (`--js-root` / UMD),
fail-closed syntax errors and input validation, full name/text/URI legality,
generic type environments, incremental watch state, SDK-validated
`browserTypes.ts`, and e2e Node oracle checks. Every register row is closed.

## v1.0.0 — the drop-in replacement

`js_facade_gen` users swap the tool, rerun the command, and get strictly
better output. v1 targets **`package:js`** deliberately: those codebases depend
on `package:js` and `dart:html` beyond the generated files, and swapping a
generator is an afternoon where a `dart:js_interop` migration is a project.

What v1 does:

- **Every degradation is named.** `keyof`, conditional and mapped types,
  unions, unresolved references and unmapped host types become documented
  typedefs stated once, not `dynamic` comments at every use site.
- **Correct cross-file imports** from the linker's graph, with collision-safe
  prefixes; barrels become `export` libraries.
- **Overloads, augmentation, generics, inheritance and `implements`**, lowered so
  dart2js dispatches correctly.
- **Platform types by checker identity**: the reference tool's `dart:html`,
  `dart:svg`, `dart:web_gl`, `dart:web_audio`, `dart:indexed_db` and
  `dart:typed_data` registry (495 entries), validated against the current Dart
  SDK by `pnpm browser-types` (`HD-10`, `HD-29`).
- **Standard utilities stay valid Dart**: `Partial`/`Readonly`/`Required` lower
  to their argument; others (`Record`, `Omit`, …) are named fallbacks.

## v1.1.0 — modern interop (`--target js_interop`, shipped)

A **`dart:js_interop` backend behind `--target js_interop`** (shipped in `1.1.0`
/ `1.1.1`, additive over `1.0.0` so default `package:js` output stays at `1.0.0`
parity). The backend seam (`src/engine/emitter/backend.ts`) consumes the same
owned `LinkedProgram`; platform types map to `package:web` instead of `dart:html`,
and generated bindings compile and run under both `dart2js` and `dart2wasm`.

## Later

- Checker evaluation of utility and mapped types (`Record`, `Omit`, `Pick`),
  so v1's named fallbacks can resolve to precise shapes where provable.
- Emitting external-module augmentations (modeled and visibly suppressed
  today).
