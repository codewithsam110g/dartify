// HG-6: names and signatures across the heritage chain.

// DAR-006: arity correction through two levels.
export declare class Base {
  constructor();
  f(x: number, y: string): number;
}
export declare class Mid extends Base {
  constructor();
  f(x: number): number;
}
export declare class Leaf extends Mid {
  constructor();
  f(): number;
}

// PLN-005: type parameter counts that differ from the overridden method's.
export declare class Generic {
  constructor();
  id<T>(x: T): T;
}
export declare class Concrete extends Generic {
  constructor();
  id(x: string): string;
}
export declare class Plain {
  constructor();
  f(x: number): number;
}
export declare class Bounded extends Plain {
  constructor();
  f<U extends number>(x: U): U;
}

// DAR-007: a static hoisted for an inherited instance member, and a free function of that name.
export declare class Owner {
  constructor();
  foo(): void;
}
export declare class Heir extends Owner {
  constructor();
  static foo(): string;
}
export declare function Heir_foo(): number;

// PLN-010: a private-only constructor over a superclass whose constructor takes arguments.
export declare class Needs {
  constructor(x: number);
}
export declare class Sealed extends Needs {
  private constructor();
}
export declare class Deeper extends Sealed {
  protected constructor();
}
