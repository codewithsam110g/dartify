// DAR-021 and the inherited-member chain (D-24): what a subclass inherits is
// written in the environment its heritage gives it.

export declare class Base<T, U = T> {
  constructor(value: T, ...rest: U[]);
  value: T;
  map<V>(f: (x: T) => V): V;
  pair<V>(a: V, b: V): V;
}
export declare class Child extends Base<string> {}
export declare class Mid<T> extends Base<T[]> {}
export declare class Leaf extends Mid<number> {}
export declare class Other extends Leaf {}

// A subclass with a constructor of its own takes none of the inherited ones.
export declare class Own extends Base<string> {
  constructor(label: number);
}

// Optional, rest and defaulted parameters survive the substitution.
export declare class Opt<T, U = T> {
  constructor(a: T, b?: U);
}
export declare class OptKid extends Opt<boolean> {}

// A method overriding a generic one: the parent's own type parameters stand for
// the overrider's, so the parent's types never leave a lexical name unbound.
export declare class Over extends Base<string> {
  map<W>(f: (x: string) => W): W;
  pair<W>(a: W): W;
}

// A constructor-less generic class and an abstract subclass.
export declare abstract class Abs<T> {
  constructor(seed: T);
}
export declare class Conc extends Abs<number> {}
