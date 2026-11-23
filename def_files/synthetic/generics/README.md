# Generic type environments (DAR-009, DAR-010, DAR-011, DAR-021, CA-26)

A signature must be written in the type-parameter environment it was declared in.
These inputs are the findings' triggers and the variants of the site classes:

- `triggers.d.ts`: the five findings in one input, as the audits wrote them.
- `defaults.d.ts`, `nullable.d.ts` (with the nullable function aliases), `inherit.d.ts`,
  `literals.d.ts`, `thisgeneric.d.ts`, `names.d.ts`: one file per defect site, with its variants.
- `constructors.d.ts`, `constructors_sub.d.ts`: generic construct signatures (HD-25) on a class,
  mapped through the return type, degraded to a named typedef, and inherited by subclasses.
- `augment/augment.d.ts`: a script file that augments `Array` and `Date` with members
  using `this` and inline object types.

`pnpm test:dart` generates them (sets `generics` and `generics_augment`), analyzes them
with the census, and analyzes the consumer files:

- `consumers/*.dart` call the generated Dart the way TypeScript allows and must analyze clean.
- `negative/*.dart` call it the way TypeScript rejects; each must fail with the codes the
  gate lists (`test/dart/dart-gate.test.ts`).

The `Array` augmentation's `this` is also run under dart2js by `../globals/`.
