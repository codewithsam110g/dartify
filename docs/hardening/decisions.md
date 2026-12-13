# Hardening decisions (active index)

IDs are `HD-NN`, as binding as `D-NN`, same rules as [../decisions.md](../decisions.md): one line each here, the full
text and history in [decisions-log.md](decisions-log.md). An active HD that is **global** also has a row in
[../decisions.md](../decisions.md). A decision proposed but not yet agreed lives in [pending.md](pending.md) under the
number it will keep.

## Global

| ID | Decision | Date |
|----|----------|------|
| HD-01 | The gate keeps its own decisions, register and briefs in `docs/hardening/`; the baseline is recorded in names; imported audits are documents only, reproducers stay in `/audit/`. | 2026-11-05 |
| HD-08 | CI pins the exact Dart SDK the analyzer baseline was taken with; the SDK and `test/dart/baseline.json` are bumped together. | 2026-11-05 |
| HD-13 | TypeScript syntactic diagnostics of every parsed file are generation failures: each reported, nothing written, exit 1; type-check diagnostics stay non-fatal (refined by HD-16). | 2026-11-05 |

## By area

| Area | Active decisions |
|------|------------------|
| types | HD-02, HD-11, HD-24, HD-25, HD-26, HD-27 |
| names | HD-28 |
| CLI | HD-04, HD-07, HD-14, HD-15 |
| generation | HD-16 |
| exports | HD-05, HD-17, HD-18, HD-19, HD-20, HD-21 |
| globals | HD-06, HD-22, HD-23 |
| CI and dependencies | HD-12 |
| docs and tools | HD-09, HD-10, HD-29 |
