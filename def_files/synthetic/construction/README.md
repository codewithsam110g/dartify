# Construction fixtures (CA-16, HD-11)

`base.d.ts` and `sub.d.ts` are two libraries: a class with a `protected` (or
`private`) constructor is an `abstract` Dart class with no constructor, a
subclass in the other library with a constructor of its own is concrete and
extends it, and subclasses without one stay abstract. `pnpm test:dart` analyzes
the generated pair; the single-library runtime proof and the consumer files that
must fail analysis (`Private()`, `Guarded(1)`) are in `../runtime/`.
