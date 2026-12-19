# Development process

Decisions: D-03, D-04, D-33. D3 version: 2.5.1.

## D3: docs-driven development

dart_bindgen is built **docs-first**, much as TDD is tests-first. Decisions, briefs and registers are written before
the code, and the code is written to satisfy them. `docs/` is the **only shared, persistent state**. Conversations, agent
transcripts and auto-memory are ephemeral. Anything decided in a conversation (a principle, a limit, a workaround, a
trade-off) is written into `docs/` before the session ends. New directions are discussed with the user before anything
is written.

**Decisions** are kept in two files. `docs/decisions.md` is the active index: what is in force, one line each, read by
every session. `docs/decisions-log.md` is the full, append-only history with the reasons and everything superseded; it
is read by ID, when a brief cites an entry. The planner writes both in the same commit. The hardening gate keeps the
same pair for `HD-NN` in `docs/hardening/`.

**Restart points.** Because continuity lives in `docs/`, the planner's session does not have to. When a brief is
merged (a numbered brief counts; a fix round or a phase does not), the planner says that this is a restart point and
that the next brief can start in a fresh session from `docs/`. The user decides whether to restart or carry on; nothing
forces it. If a fresh session could not pick the work up from `docs/`, something is missing from the docs: write it
down first.

## Roles

- **User:** product owner and final decision-maker. Tests hands-on and reports findings.
- **Planner** (the main session, on the model the user picks for it): designs, keeps `docs/` authoritative, writes
  briefs, reviews implementation diffs and verification output, reports to the user, merges. Makes small changes itself
  (a few files, no new design, reviewable in one sitting) instead of spawning an agent (D-33).
- **Implementer** (subagent `implementer`; its model and default effort are set in its agent file): implements exactly
  one brief. One agent is kept for a whole milestone section, so context carries across rounds (small follow-ups go back
  to it via SendMessage). Each new section gets a fresh agent. A brief may name a different effort (`high` for light
  work); the planner passes it when spawning. The same implementer may run as its own thread when the user wants to
  watch or steer it.
- **Outside auditor and architect** (Codex): audits into the git-ignored `/audit/` (taken in with
  `/d3-audit intake`), design dossiers into the git-ignored `/dossier/`. It may also make small standalone changes when
  the user asks (its `$d3-change` follows this file), never while an implementer round is open.
- **Helpers** (a small, fast model): `Explore` for searches; mechanical, checked work such as running the gate and
  summarising its output, or merge bookkeeping. Not for judgement calls or normal briefs.

## Pushback

Every role pushes back. The planner tells the user when a request is contradictory, wrong, or workable but clearly worse
than an alternative, and builds it as asked only after the user explicitly confirms with the concern on the table; the
choice and its trade-off are then recorded as a decision. The implementer raises the same about its brief under Issues /
conflicts instead of complying silently. The planner verifies implementer reports and audit findings rather than
accepting them. The outside auditor pushes back on the request itself and on the design, not only on the code.

**The planner sees the whole; the implementer has read the code.** Neither outranks the other on facts. When an
implementer deviates, stops an item or says the brief is wrong, that is a finding about the brief: the planner checks
it against the code before ruling, and where the brief was wrong, the brief is corrected and the user is told. A
planner never overrules an implementer's evidence with the brief's wording, and never answers pushback by repeating
the instruction. Whatever the two cannot settle goes to the user with both sides. Nothing in this process (shorter
reading lists, fresh planner sessions, graded findings) is a reason for any role to stay quiet.

## Sizing work

Split by weight: one brief when a milestone fits one agent; sub-milestones (M3a, M3b) for a heavy milestone; numbered
briefs (M3a-1, M3a-2) for a big sub-milestone; phases inside a brief (phase A, phase B) when one brief is truly big. The
planner proposes the split, and the user decides.

## Loop

```
plan (user + planner) → brief in docs/milestones/ → implementer builds
   → implementer report (done / verified / deviations / questions)
   → planner reviews diff, reruns checks, records rulings → user decides (ok / changes / new info)
   → implementer continues … → acceptance criteria verified → user review
   → merge (registers inside the merge commit) → gate on the merged result
```

## Guardrails for the implementer

The general guardrails (build only the brief, propose the rest, stop on conflict, never edit decision records or the
changelog, no git operations, no private data, never touch `/audit/` unless the brief says so, verify before claiming,
background-task limits) and the **report format** are written once, in the D3 package's `agents/implementer.md`. They are binding here. The
planner holds an implementer to them and reads its report in that format.

This section holds only what is specific to dart_bindgen. These take precedence over the agent file where they differ.

P1. **Verify by running the tool, not by reading alone.** Tag claims `[verified]` (reproduced by running) or
    `[inspection]` (established by reading), and say which.
P2. **`def_files/` is third-party fixture data** — read-only, except to add a deliberate synthetic case under
    `def_files/synthetic/`.
P3. **Scratch files go in the session scratchpad**, never in the repo. A new hand-written Dart fixture outside
    `def_files/**` / `test/**` must be allow-listed in `.gitignore` or it silently never reaches CI (D-28).
P4. **Before `pnpm test:update`, inspect the Dart diffs.** `test/conformance/ledger.json` and `test/dart/baseline.json`
    change only deliberately, and the report says why (D-27).
P5. **When a change dispatches differently at runtime, extend the dart2js probe** (`def_files/synthetic/runtime/`);
    analyzer-clean is not evidence (D-14). Any watch-cache shortcut needs a differential edit (D-16).
P6. **Before closing a finding, enumerate every site of the *class* it describes**, not just the wording (finding
    `T-05` was fixed as worded while `T-17` had the same bug). A brief that fixes a finding names the class and the grep
    or test that proves every site.
P7. **`browserTypes.ts` is generated** — regenerate and re-validate, never hand-edit (D-22).
P8. Coding style: strict TypeScript, two-space indentation, ESM imports, path aliases such as `@ir/*`; no `any` (narrow
    `unknown` or extend explicit IR types); pure, deterministic transformations; `camelCase` values/functions/files,
    `PascalCase` types/classes; comment *why* an AST case is special. Tests are `*.test.ts`, assert diagnostics and
    output (never merely "did not throw"), and use minimal synthetic fixtures. Tests are grouped in `test/type/`,
    `test/decl/`, `test/linker/`, `test/conformance/` (js_facade_gen cases and the h3 golden), `test/dart/` (the Dart
    gate), `test/e2e/`, `test/api/` (the public API, D-40); snapshots belong in `test/__snapshots__/`.

## Data

dart_bindgen handles no private data. `def_files/` (1,729 `.d.ts` files: h3, Leaflet, three.js, js_facade_gen fixtures,
synthetic probes) is third-party or hand-written fixture data, tracked in git and not shipped to npm (`package.json`
`files` is `dist` only). Generated output goes to the git-ignored `output/`. Never commit secrets, npm tokens or
machine-local paths; outside-audit run artifacts stay in the git-ignored `/audit/`.

## Token budget rules for implementer agents

These are cost controls. An agent's cost grows with its context size multiplied by its number of tool calls, not with
the amount of code it writes.

1. **300–400k tokens is a soft guideline, not a cutoff.** An agent that already holds a task's context works better than
   a fresh one that has to re-read it, so it keeps going through its brief and small dependent follow-ups. Around
   300–400k the planner decides: **continue** the same agent when the next work is small and depends on its context, or
   **start a fresh agent** (a short handoff: the brief plus the last report) when it doesn't. Continuity lives in
   `docs/`, not in transcripts.
2. **Batch feedback.** Collect the user's hands-on findings into one fix round. Don't send one issue at a time.
3. **Small fixes get small agents.** A fix of a few dozen lines goes to a fresh agent (a small model is a candidate) with a
   tight brief that names the exact files to read — or the planner just makes it.
4. **Lean verification.** Targeted tests while iterating; the full suite **once**, at the end.
5. **Lean reading and reporting.** Read the decisions index, the brief, and what the brief names: the log entries it
   cites and the sections of `architecture.md` it points at. Not the whole log, not every doc. Don't re-read unchanged large files. Reports carry
   pass/fail lines and trimmed excerpts, not full output.

## Branches, worktrees and commits

- **Branches (D-37).** `dev` is the working branch: each brief gets a short-lived branch `<brief-id>` from it and
  merges back at `/d3-merge`. `main` holds only released code: it moves only when the user merges a release pull
  request from `dev`, and that commit is tagged and published ([procedures/release.md](procedures/release.md)).
  Nothing is committed to `main` directly, docs included; a fix that cannot wait for unreleased work on `dev` goes on
  `hotfix/<id>` from `main`, and `main` is merged back into `dev` after that release. Commit messages follow
  Conventional Commits (`fix(E-32): …`, `docs(hardening): …`) and cite finding IDs (D-17). A PR (only when the user asks for one)
  explains the behaviour change, lists the validation commands run, and shows before/after Dart for emitter changes.
- **Worktrees.** Each implementer works in its own git worktree, which **the planner creates from the milestone branch**
  (`git worktree add .claude/worktrees/<brief-id> -b <brief-id> <branch>`) **after committing the approved brief**, so
  the agent's tree already holds the brief.
  (The harness's own `isolation: worktree` branches from the default branch, which may lack the brief.) Git-ignored
  inputs such as test data are symlinked from the main checkout. Each worktree runs its own `pnpm install --frozen-lockfile` (the pnpm store is shared, so this is fast).
- **One agent at a time** by default. Parallel agents only on the user's request, in separate worktrees, with the files
  each may touch written into the briefs.
- **Commits.** The planner commits an approved brief (`Docs: <id> brief approved`), and verified work after the user's
  review (`/d3-merge`). Messages are descriptive (`HG-2: input boundary and CLI reporting`) with no AI attribution.
  A phase checkpoint inside a long brief may be committed on the brief's branch.
- **Merging** (`/d3-merge`): review and commit on the brief's branch; `git merge --no-ff --no-commit` from the main
  checkout; the registers below updated **inside the merge commit**; then the gate on the merged result. A failure there
  is fixed on the milestone branch before anything else merges. After the merge, `dev` is pushed
  (standing approval); `main`, tags and publishing still need the user.
- **At every merge**, in the merge commit: `CHANGELOG.md` Unreleased, `roadmap.md`'s status, `issues.md`, the brief's
  status line, any procedure in `docs/procedures/` whose steps the round changed; when a stage-register finding is touched, its row in `docs/hardening/stage-register/FINDINGS.md` and its area file; for an HG brief,
  its rows in `docs/hardening/findings.md`.
- **Audits** are done outside the loop, in the git-ignored `/audit/` folder, and taken in with `/d3-audit intake`: the
  planner verifies every finding and the user agrees the triage before anything enters `docs/hardening/`.
- **Nothing public without the user's explicit approval:** no publishing, upstream issues or PRs.

## Verification

- **Gate** — the implementer runs it before reporting done; the planner runs it on the merged result. Both must pass:

  ```
  pnpm exec tsc --noEmit && pnpm test && pnpm test:s2 && pnpm test:s3 && pnpm test:s4 \
    && pnpm test:s5:fixture && pnpm test:dart && pnpm test:incremental && pnpm test:e2e && pnpm build
  ```

  `test:dart` and `test:e2e` need a Dart SDK on `PATH` (the baseline is Dart 3.13). `pnpm test:stress` (1,729-file
  corpus, ~2 min), `pnpm test:parity` (the files and the CLI's output against the published `dart_bindgen@1.1.1`, ~2
  min) and `pnpm test:browser` (the `dart_bindgen` entry in headless Chrome, seconds) run once when a gate or
  milestone closes, not every round. CI (`.github/workflows/ci.yml`) runs `tsc`, `test`, `build`, `test:coverage`,
  `test:incremental`, `test:parity`, `test:dart`, `test:e2e` and, in its own job on the Ubuntu runner (Chrome is
  installed there; the job fails rather than skips without it), `test:browser` on every push. `pnpm test` itself
  includes the public-API tiers of `test/api/`, among them the core's typecheck without Node types, its browser bundle
  and its run in a context without Node globals, memory-equals-disk, and building, packing and using the package
  (`npm pack` must be on `PATH`).
- **Current gate counts** (re-measured at every milestone close; drift is a finding — `CA-21`; last measured
  2026-12-20, `2.0.0` `API-1`): suite 1,043 passed /
  122 skipped (`test/cli.test.ts` bundles the CLI into the git-ignored `output/` and spawns it, ~1 s; the skips are the
  opt-in tiers run by their own commands: Dart gate 36 [15 package:js + 21 js_interop incl. dart2wasm & Wasm runtime
  probe], e2e 6 [3 per target], S2 2, S3 2, stress 1, parity 72, browser 2 [the Chrome run, and the check that Chrome exists where CI asks for it], the three.js watch sequence 1; the unreadable-file test also skips
  when run as root); e2e 6/6; incremental 23/23; S2 2/2; S3 2/2; S4 54/54; S5 fixture 3/3; Dart gate 36/36; conformance
  67/90 parity + 16 improved + 2 differ + 5 out of scope; h3 golden 63/63; stress
  1,729/1,729 files (one run each; 728 empty outputs, barrels and comment-only files; 0 `EMIT_ERROR`, and 2,162 backend
  notes, which `transpileFromString` now returns in `errors` and the tier counts by code instead of failing on:
  `AUGMENTATION_MEMBER_UNSUPPORTED` 1,241, `HERITAGE_DROPPED` 862, `CONSTRUCT_SIGNATURE_UNSUPPORTED` 46, `NATIVE_NAME_CONFLICT` 7,
  `CONSTRUCTOR_TYPE_PARAMETER_DEGRADED` 3, `AMBIENT_MODULE_UNROOTED` 2, `PUBLIC_NAME_UNAVAILABLE` 1); parity 72/72
  (25 fixture sets × 2 targets, the 90 conformance inputs × 2 targets, 19 CLI command lines byte-identical in stdout,
  stderr, exit code and files, one of them depending on the working directory's type roots); browser 1/1 (h3, Leaflet and Leaflet with geojson linked, both targets, 82–161 ms each). The
  protected S3 input floor is 2,530 declarations. Coverage (v8, `output/coverage/`) ~93 % lines (93.4 %), 83 % branches, no threshold.
- **Test tiers:** `simple` (sanity) · `smoke` (3 files, byte-exact snapshots) · `conformance` (90 js_facade_gen cases +
  the h3 golden, default suite) · `test:s2` (link corpus) · `test:s3` (declaration-fidelity census) · `test:s4`
  (semantic contract + backend behaviour) · `test:s5:fixture` (multi-file golden) · `test:dart` (analyzer + dart2js; its text-legality tests run in a second Dart package with its own `HOME`, see `def_files/synthetic/text/README.md`) ·
  `test:stress` (fails on throws, returned errors that are not a backend note, `EMIT_ERROR` and `// ERROR emitting` markers) · `test:e2e` (dart2js programs
  against the real npm packages) · `test:incremental` (watch output equals a cold build after every scripted edit) ·
  the **public-API tiers** in `test/api/` (D-40): `core` (the `dart_bindgen` entry typechecks with no Node types, bundles for
  the browser with no alias or shim, uses no Node global or built-in, and runs in a context without Node globals),
  `memory-equals-disk`, `linking`, `stdlib`, `generate`, `node`, `package` (the built, packed and installed package: its
  contents, exports, declarations, a consumer typechecked under two resolution modes, importing it prints nothing),
  `readme` (the library examples), `format` (`formatReport`: its lines equal the `log` callback's and the watch session's), `cli-boundary` (the CLI's one-shot mode imports only the two entries) · `test:parity`
  (opt-in: every corpus in both targets and 19 CLI command lines against `dart_bindgen@1.1.1`, the pinned dev
  dependency `dart_bindgen_1_1_1`) · `test:browser` (opt-in: headless Chrome, throwaway profile, output equals Node's).
- **Cross-platform notes:** Linux and Windows builds run headless (CI and remote build hosts). On Windows,
  `test:stress`'s inline `DARTIFY_STRESS=1` is POSIX syntax: set the variable separately and run
  `pnpm test:run test/stress.test.ts`.
