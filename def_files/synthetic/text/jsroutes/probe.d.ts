// Export routes package:js cannot express (HG-5 fix2, HD-27): a function, variable, class, enum or
// interface exported under a name that is not a JavaScript identifier, or reached through a namespace
// exported under one. Under `--js-root Root` its route is `Root.simple-alias`, which is not an `@JS`
// path. `probe.js` holds the objects each route reaches, with a decoy where an invalid route would
// misread; `main.dart` and `main_root.dart` call every form against the library generated bare and
// under a root. `barrel.d.ts` re-exports some of it under further names (an alias of an alias) and
// exports `inner.d.ts` as the namespace `"ns-x"`.
declare function f(): string;
export { f as "simple-alias" };

declare function sum(a: number, b?: number): string;
export { sum as "sum-alias" };
export { sum as "sum.dot" };

declare function items(): string[];
export { items as "items-alias" };

declare function gen<T>(value: T): T;
export { gen as "gen-alias" };

declare function note(text: string): void;
export { note as "note-alias" };

declare const c: string;
export { c as "c-const" };

declare let v: string;
export { v as "v-let" };

declare let vl: string[];
export { vl as "vl-list" };

declare class D {
  constructor();
  constructor(x: number, y?: number);
  x: number;
  made: string;
  m(): string;
  "q-m"(): string;
  static s: string;
  static "h-s": string;
  static sm(n: number): string;
}
export { D as "d-alias" };

// Both extend a class whose route is not expressible: one is itself exported under such a name, the
// other under an ordinary one.
declare class Sub extends D {
  sub(): string;
}
export { Sub as "sub-alias" };
export declare class Plain extends D {
  plain(): string;
}
// A subclass that cannot be constructed from TypeScript (its constructor is private) is abstract in Dart.
declare class Hidden extends D {
  private constructor();
}
export { Hidden as "hidden-alias" };

declare class Box<T> {
  constructor(value: T);
  get(): T;
}
export { Box as "box-class" };

declare enum En {
  A = 1,
  B = 2,
  "c-d" = 3,
}
export { En as "en-alias" };

interface Ifc {
  n: number;
}
declare var Ifc: {
  new (n: number): Ifc;
  make(): string;
};
export { Ifc as "ifc-alias" };

// A namespace exported under such a name: its members are reached through a middle segment.
declare namespace Ns {
  function nsFn(): string;
  const nsV: string;
  class NsC {
    constructor();
    made: string;
    m(): string;
    static s: string;
  }
}
export { Ns as "ns-y" };
