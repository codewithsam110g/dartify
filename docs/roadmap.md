# Roadmap

Each milestone gets one or more briefs in [`milestones/`](milestones/) before implementation starts. A milestone closes
when its acceptance criteria are verified and the user has reviewed it. Status is updated at every merge.

S0–S6 predate D3: they were internal stages on `refactor/orchestration`, not releases (D-07). Their full task tables and
per-stage metrics are in [history/plan-s0-s6.md](history/plan-s0-s6.md) (Tracking section).

| M | Title | Outcome | Status |
|---|-------|---------|--------|
| S0 | Restore the floor | Render-to-string, a passing suite, `tsc` clean. Suite 1,654 failed → 57 passed; `tsc` 15 → 0 errors; `dist` 1.59 MB → 75 KB | Done |
| S1 | Types: nothing is anonymous | Named degradation (D-10); unsupported nodes 1,410 → 112; 68 minted typedefs, 0 dangling | Done |
| S2 | Links: the graph tells the truth | Leaflet 1,050/1,050 edges; three.js 8,184 resolved, 0 ambiguous, 31 honest misses (absent `webxr`, `@webgpu/types`) | Done |
| S3 | Declarations: the IR is complete | Complete metadata/signature IR; census 2,530 declarations / 26,240 types | Done |
| S4 | Semantic layer | Canonical bindings, merges, naming, module scopes, CLI diagnostics — [milestones/S4-semantic-layer.md](milestones/S4-semantic-layer.md); evidence in [hardening/stage-register/S4-EVIDENCE.md](hardening/stage-register/S4-EVIDENCE.md) | Done |
| S4b | Pre-S5 correctness barrier (4.11–4.17) | Run-owned state (D-20), export identity, host identity, deterministic names, executable Dart gate — [milestones/S4-pre-s5-barrier.md](milestones/S4-pre-s5-barrier.md) | Done |
| S5 | Emitter rebuilt once (`package:js` backend) | h3, Leaflet, 420 three.js libraries, all fixtures and 90 conformance cases: 0 analyzer errors/warnings (three.js was 8,342 errors) | Done |
| S6 | Conformance and ship (6.1–6.8) | js_facade_gen cases 67/90 parity + 16 improved; h3 golden 63/63; Dart gate in CI; version 1.0.0 | Done |
| S6+ | Watch mode and end-to-end (6.11–6.13) | `test:e2e` 3/3 against real h3-js/three/leaflet; `-w` incremental rebuilds verified byte-for-byte against cold builds | Done |
| HG | Hardening gate | Every verified finding of the v1 release audits (48: 3 high, 26 medium, 19 low), the open pre-D3 findings, and the release-level audit `03-release-62f9beb` (`REL-001`–`REL-015`) fixed or explicitly deferred with triggers — [hardening/](hardening/README.md) | Done (2026-12-13) — HG-1…HG-8 done; release audit [03-release-62f9beb](hardening/audits/03-release-62f9beb/README.md) imported and 1 bounded fix round closed (12 fixed, 3 deferred) |
| R1 | Release `1.0.0` | Merge `refactor/orchestration` to `main`, tag `v1.0.0`, and publish `1.0.0` (D-07, D-36) | Done (2026-12-13) — PR #2 merged (`4f31c69`), `v1.0.0` tagged & published on npm |
| V2 | `dart:js_interop` backend (`1.1.0`) | Second `Backend` (`--target js_interop`) over the same `LinkedProgram`; platform types via `package:web` (D-06, D-34, D-35, D-36) | Done (2026-12-13) — PR #3 merged (`4f037f9`), `v1.1.0` and `v1.1.1` tagged & published on npm |
| API | `2.0.0`: public API, `js_interop` default | Typed library API that runs anywhere JavaScript runs, plus a Node entry; the CLI's one-shot mode as its consumer; `I-02` fixed; generated names renamed; default output `js_interop` (D-40, D-42, D-43) — briefs [API-1](milestones/API-1.md) (Done 2026-12-20: public API, I-02), [API-2](milestones/API-2.md) (Done 2026-12-20: D-42 rename); [API-3](milestones/API-3.md) (`js_interop` as the default, D-43) | In progress |
| PJS | `package:js` output that works (`2.0.0`) | The 26 real packages compile in `package:js` output too, keeping js_facade_gen's shape of code (D-44) | Planned |
| BND | Ready-made bindings at the `2.0.0` launch | The 26 tested libraries (or the subset that meets D-47's bar) installable with `dart pub` from the site, each reproducible, attested and runtime-tested; separate repository `dart_bindgen-bindings` (D-47) | Planned |
| API-W | Watch session API (`2.1.0`) | A public incremental build session; the CLI's `-w` moves onto it, so the CLI uses nothing internal (D-40) | Planned |
| L1 | Checker-evaluated utility types | `Record`, `Omit`, `Pick` and mapped types resolve to precise shapes where provable, replacing named fallbacks | Planned |
| L2 | External-module augmentations | Emit them (modeled and visibly suppressed today) | Planned |

**Status values:** Planned · Brief drafted · In progress · Done (date, links to brief and fix rounds) · Dropped (reason).
