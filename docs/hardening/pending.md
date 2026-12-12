# Pending hardening decisions

Proposed by the planner and **not yet agreed**. Each keeps the number it was proposed with and is taken up when its brief
comes up. Once agreed (as proposed or changed), it moves to [decisions.md](decisions.md) under the same number.

Each entry: **HD-NN: title** (the findings it governs). The planner's recommendation, in a few lines; the options, where
the choice is open.

**HD-28: Names Dart reserves or decodes alike** (`CA-04`, `CA-05`, `CA-25`, `PLN-008`, `PLN-012`; proposed 2026-12-12,
applied on `hg-6` because the user asked for the whole of v1 to be finished without questions; listed in
[`docs/open-questions.md`](../open-questions.md) for their answer). Recommendation, as built:
- A member whose Dart name would be its owner's name, an `Object` member (`hashCode`, `runtimeType`, `noSuchMethod`,
  `toString` unless it is a valid override: one non-static method, no type parameters, a non-null `String` return, every
  parameter optional) or, for an instance member, `call`, is bound as `JS$name` through the class's extension with
  `@JS("name")`, as keywords already are (E-30); a static or enum member as the `Owner_JS$name` top-level accessor.
  Augmentations of platform types keep HD-23's report instead.
- Two members of one type that bind the same JavaScript key (`a\u0062` and `"ab"`, `1e3` and `1_000`) are one member: the
  first declaration is kept, a `DUPLICATE_MEMBER_KEY` diagnostic reports the dropped one when its type differs; two
  declarations of one interface merge although they spell the key differently.
- A hoisted literal type's name is its readable scope path when that path decodes back to one scope, else the readable
  path plus `$` and the FNV-1a hash of the exact path, so two scopes never share a name.
- Generated `library` names may repeat (`a b.d.ts` and `a#b.d.ts` both give `library a_b;`): Dart 3 accepts duplicate
  library names, even imported together (checked on 3.13.7), and `js_facade_gen` writes them the same way, so they stay.
- Options left open: prefix (`JS$`, as built) or suffix (`hashCode_`) for reserved names; keep the first or the
  identifier spelling of a duplicated key (first, as built).
