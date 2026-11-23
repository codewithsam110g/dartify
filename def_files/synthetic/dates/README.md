# JavaScript Date fixtures (HD-24)

Hand-written inputs for the generated `JSDate`. `test/decl/js-date.test.ts` renders
the same shapes inline; `pnpm test:dart` analyzes these generated libraries and
the runtime probe (`../runtime/`, `../runtime/shared/`) runs them under dart2js.

- `inline/collide.d.ts`: one library that declares `JSDate`, `JSDateToDateTime`,
  `DateTime` and `StateError` itself. The generated class takes another name and
  the dart:core names its conversion uses stay dart:core's.
- `shared/`: three libraries (`a`, `b`, and the barrel `c`); `b` declares its own
  `JSDate`. The shared support library holds the generated one, `b` reaches it
  through a prefix, and the barrel exports no name twice.
- `augment/`: `interface Date` in two script files is one extension on `JSDate`,
  owned by `one.d.ts`; the `declare var Date` companion's constructor and statics
  are reported as `AUGMENTATION_MEMBER_UNSUPPORTED`.
