# The hardening gate (HG)

**Baseline: `17e8aa932bd42aa9c667f40c2ac8567764799380`** (`refactor/orchestration`, the `1.0.0` candidate, 2026-11-05). Every finding, decision and brief in this folder is written against
that commit, and every HG fix lands after it. The baseline is recorded in names (this README, `audits/01-closing-17e8aa9/`, `audits/02-release-17e8aa9/`),
not as a git tag.

The hardening gate is an engineering gate, not a feature milestone (D-30). It starts from an **outside audit** and the
planner's **independent verification** of it, and it carries any hardening items already on the roadmap. When the gate is
done, a fresh, clean audit checks the fixes against [findings.md](findings.md).

## What's here

| Path | What |
|---|---|
| [decisions.md](decisions.md) | The gate's decisions in force, **HD-NN**, one line each. As binding as `D-NN`; a global one also has a row in [../decisions.md](../decisions.md) |
| [decisions-log.md](decisions-log.md) | Every HD with its reasons and history, append-only; where one changes a `D-NN`, that entry in [../decisions-log.md](../decisions-log.md) points here |
| [pending.md](pending.md) | Decisions proposed but not yet agreed, kept until their brief comes up |
| [findings.md](findings.md) | The register: every finding with its reach, decision, brief and status |
| [milestones/](milestones/) | The gate's briefs, **HG-N** |
| [audits/](audits/README.md) | The audits, one numbered folder each (`NN-<kind>-<sha7>`), **documents only** |

## How an audit comes in

1. **Outside.** The audit runs outside this repo's normal loop (another session, model or tool, or a person), from a request
   written with `/d3-audit request`. It works only inside the repository's **git-ignored `/audit/`** folder: its reports,
   logs, build trees, reproducers and fixtures live there and are **never committed**.
2. **Verification** (the planner, `/d3-audit intake`). Every finding gets a verdict against the audited commit and the
   current tree: *Agree*, *Agree with qualification*, *Probable* (mechanism plausible, evidence incomplete), *Duplicate of*,
   *Disagree* (pushed back, with evidence), *Already fixed*. New defects found while verifying are `VFY-NNN`. The
   verification is a document of its own; it is not softened to agree with the audit, and not inflated to look thorough.
3. **Triage with the user.** The verdicts, the proposed decisions, the **fix set** (which findings this gate fixes;
   the rest are Deferred or Accepted, by the user's choice) and the brief split for it are agreed before anything is
   imported.
4. **Import.** The audit's documents are copied into `audits/NN-<kind>-<sha7>/` (renamed to lowercase, links rewritten,
   local paths and private details removed; every rename listed in that folder's README). Run artifacts stay in `/audit/`.
5. **Register and plan.** Findings go into [findings.md](findings.md); agreed decisions into [decisions.md](decisions.md),
   the rest into [pending.md](pending.md); briefs HG-1… into [milestones/](milestones/); a roadmap row for the gate.
6. **Close.** Each HG brief updates its rows at merge. The gate closes when the fix set is done, no row is still Open
   and the exit criteria hold. A closing audit checks the fix set's rows when the fix set was large or held high
   findings; a small one may close on the planner's check. Deferred rows stay in the register with their triggers and
   are fixed by ordinary briefs or the next gate.

## IDs

- **CA-NN** (closing audit), **DAR-NNN** (v1 release audit), and **REL-NNN** (combined v1 closing & v2 release audit
  `03-release-62f9beb`): the outside audits' findings, keeping their own IDs. `CA-32` and `CA-33` were added by the
  fresh-session verification of the v1 audits.
- **Pre-D3 IDs** (`R- P- T- I- L- E- D- X- W-`): the stage register in [stage-register/](stage-register/README.md);
  its still-open findings are carried into [findings.md](findings.md) with their IDs unchanged (D-17).
- **VFY-NNN**: new findings from the planner's verification.
- **PLN-NNN**: defects the planner finds during the gate, outside the audits.
- **HD-NN**: hardening decisions. **HG-N**: hardening briefs.

## The fix set

Agreed with the user on 2026-11-05 (D-30) and confirmed at the D3 2.3.0 upgrade on 2026-11-23: **every v1 row of
[findings.md](findings.md)** — the 48 distinct defects of the two v1 release audits, their duplicates, `T-11` and the
two `VFY` findings, plus the `PLN` defects found during the gate — was fixed (65 rows fixed, 0 Open). The combined
closing & `1.1.0` release audit ([03-release-62f9beb](audits/03-release-62f9beb/README.md)) added 15 rows
(`REL-001`–`REL-015`): 12 were fixed in one bounded fix round and 3 low-incidence edge cases (`REL-010`, `REL-011`,
`REL-013`) were deferred with explicit revisit triggers (88 total rows: 77 fixed, 3 deferred, 8 duplicate, 0 Open). The
risks and suggestions `RS-NN` in [../issues.md](../issues.md) were triaged on 2026-12-13 (`RS-03`, `RS-05`, `RS-08`
fixed; the remaining 19 deferred / documented as known limitations).

## Exit criteria

- No row of [findings.md](findings.md) is `Open`: every finding in the fix set is `Fixed`, or closed by an explicit HD
  decision (Won't fix / known issue, with the reason) — none by omission (D-30).
- Each fix carries a regression test (a reproducer from the audit becomes a test) and every site of the finding's
  *class* was checked, not only its wording (process.md guardrail P6).
- The gate in [../process.md](../process.md) is green on macOS and Linux (CI), and `pnpm test:stress` is clean.
- The documented numbers (README, ROADMAP, CLAUDE.md, process.md) are re-measured (`CA-21`).
- A fresh closing audit has checked every row.

## The split

| Brief | Scope | Findings | Decisions | Status |
|---|---|---|---|---|
| HG-1 | Toolchain and CI first, so every later fix is tested on the final toolchain | CA-19, CA-20, CA-17, CA-18, VFY-001, VFY-002 | HD-08, HD-12 | Done 2026-11-05 — [brief](milestones/HG-1.md) (fix1: D-32) |
| HG-2 | Input boundary and CLI reporting (high: DAR-001) | DAR-001, DAR-002, CA-14, CA-09, CA-08, CA-13, CA-30, DAR-023 | HD-04, HD-13, HD-14, HD-15, HD-16 | Done 2026-11-06 — [brief](milestones/HG-2.md) |
| HG-3 | Module and export identity (high: DAR-003) | DAR-003, CA-03, CA-06, CA-07 | HD-05, HD-06, HD-17–HD-23 | Done 2026-11-09 — [brief](milestones/HG-3.md) (fix1: HD-23) |
| HG-4 | Type and class fidelity (high: CA-01) | CA-01, DAR-009, DAR-010, DAR-011, DAR-021, DAR-015, CA-16, CA-26, CA-31 | HD-02, HD-11, HD-24, HD-25 | Done 2026-11-23 — [brief](milestones/HG-4.md) (fix1: HD-25, PLN-003, PLN-004; PLN-001, PLN-002 fixed in Phase B) |
| HG-5 | Text and URI legality | CA-32, CA-11, CA-12, DAR-013, T-11 | HD-26, HD-27 | Done 2026-11-23 — [brief](milestones/HG-5.md) (fix1: HD-26, PLN-006, PLN-007; fix2: HD-27, PLN-009) |
| HG-6 | Name allocation | CA-04, CA-05, DAR-005, DAR-006, DAR-007, DAR-008, CA-25, PLN-005, PLN-008, PLN-010 | HD-28 | Done 2026-12-12 — [brief](milestones/HG-6.md) (also PLN-011, PLN-012) |
| HG-7 | Watch state | CA-02, DAR-016, DAR-017, CA-15 | — | Done 2026-12-12 — [brief](milestones/HG-7.md) (CA-02 already fixed by HG-3 Phase B; proven here) |
| HG-8 | Records, tests and docs; every documented number re-measured last | CA-21, CA-22, CA-23, CA-24, CA-27, CA-28, CA-29 | HD-09, HD-10, HD-29 | Done 2026-12-12 — [brief](milestones/HG-8.md) (also `PLN-013`, found by the HD-10 validator) |

Duplicates (`CA-10`, `DAR-004`, `DAR-012`, `DAR-014`, `DAR-018`, `DAR-019`, `DAR-020`, `DAR-022`) close with their twin
in the same brief. `CA-33` was fixed at D3 adoption. Briefs are written one at a time with `/d3-brief HG-N`.
