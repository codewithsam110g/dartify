// The five generic findings of the release audits in one input (DAR-009, DAR-010,
// DAR-011, DAR-021, CA-26). Each declaration is the audit's minimal trigger; the
// consumer files in consumers/ and negative/ call the generated Dart.

// DAR-009: `Pair<string>` is `Pair<string, string>` whatever `f` is parameterized by.
export interface Pair<T, U = T> {
  a: T;
  b: U;
}
export declare function f<T>(x: Pair<string>): T;

// DAR-010: a nullable alias keeps its arguments.
export type Maybe<T> = T | null;
export declare function accept(x: Maybe<string>): Maybe<number>;

// DAR-011: an inline object type keeps the type parameters it uses.
export declare function g<T>(x: { value: T }): T;
export type Box<T> = { value: T };

// DAR-021: an inherited constructor takes the superclass's parameters with the
// heritage arguments in place of its type parameters.
export declare class Base<T> {
  constructor(value: T);
  value: T;
}
export declare class Child extends Base<string> {}

// CA-26: `this` in a generic class is the class with its own type parameters.
export declare class Gen<T> {
  value: T;
  clone(): this;
}
