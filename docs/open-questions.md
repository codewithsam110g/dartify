# Open questions for the owner

Written while v1 was finished and v2 was started without stopping to ask (owner's instruction, 2026-12-12). Each entry
says what was done in the meantime, so the work never waited on an answer; each lists options where there are clear ones,
and is left open otherwise. Answer by number; an answer that changes the work becomes a decision (`HD-NN` or `D-NN`) and a
fix on the branch it concerns.

## v1 (hardening gate and release)

1. **Decision HD-28 (name allocation), applied before agreement.** HG-6 needed a rule for names Dart reserves
   (`hashCode`, `toString`, `call`, the owner's own name) and for two spellings of one key. The rule built is in
   [hardening/pending.md](hardening/pending.md). Agree as built, or pick:
   - a. as built: `JS$hashCode` through the extension; static and enum members `Owner_JS$hashCode`;
   - b. suffix instead of prefix: `hashCode_`;
   - c. another spelling (say which).
2. **A key spelled two ways in one type** (`ab` and `"ab"`): one member is kept. Which one?
   - a. the first declaration (as built; matches how TypeScript reports the second as a duplicate);
   - b. the identifier spelling when there is one, so the member stays a plain class member and a factory parameter.
3. **Duplicate `library` names** (`a b.d.ts` and `a#b.d.ts` both give `library a_b;`). Kept, because Dart 3 accepts
   them, even imported together, and `js_facade_gen` writes the same. Keep, or make them unique?
4. **Commit and pull request attribution.** The repository's rule D-04 says no AI attribution anywhere; my tooling asks
   for a `Co-Authored-By` line and a "Generated with" line in pull requests. D-04 was followed. Keep it that way?
5. **The closing audit.** The process ends the hardening gate with an independent closing audit of every register row.
   I ran the closing check myself (gate, stress, register walk). Is that enough for v1, or should an outside audit run
   before release?
6. **"Perfect parity" and the conformance ledger.** You asked for perfect output parity with `js_facade_gen` in v1
   mode. The ledger records 67 exact matches, 16 cases where dartify's output is deliberately better (D-31: parity is a
   floor), 2 that differ and 5 out of scope. I kept the 16 improvements and the 2 recorded differences (5.1 namespace
   flattening, 8.5 the `x_2` suffix) as decided, because changing them back would reintroduce output that fails analysis
   or binds the wrong name. Should any of them be byte-for-byte `js_facade_gen` instead?
7. **Merging to `main`.** v1 ends as a pull request from `refactor/orchestration` to `main`; nothing is merged, tagged or
   published. Merge it yourself, or tell me to.
8. **Publishing.** Publishing to npm and pub.dev, tags and releases wait for your yes.

10. **The `RS-NN` risks and suggestions** in [issues.md](issues.md) are outside the fix set; the process asks for a
    triage before release. 22 are open (RS-13 was closed by HG-8's re-measurement). For each: fix before `1.0.0`, or
    record as a known limitation in the README? Left for you to answer; nothing was changed for them.
11. **The platform-type registry is hand-maintained.** D-22 says `browserTypes.ts` is generated from js_facade_gen's
    table; that generator could not be reconstructed, so HG-8 added the validator HD-10 asks for and removed the five
    `dart:web_sql` entries it rejected (`PLN-013`). Accept a validated hand-maintained table, or should the generator be
    rebuilt from js_facade_gen's sources?

## v2

9. **Order of v2 and publishing.** D-30 planned v2 after v1 is published; you asked for both now. v2 was started from
   the finished v1 without publishing. Recorded here so the decision log can be updated.

<!-- Further questions are added below as the work reaches them. -->
