// DAR-009: a missing type argument takes the target's default, written in the
// target's environment with the earlier arguments in place of its parameters.

export interface Pair<T, U = T> {
  a: T;
  b: U;
}
export interface Chain<A, B = A, C = B[]> {
  a: A;
  b: B;
  c: C;
}
// A default naming an outer type: the same whoever asks.
export interface WithOuter<T, U = Date> {
  t: T;
  u: U;
}
// A default that is itself a generic reference.
export interface Wrapped<T, U = Pair<T>> {
  value: U;
  t: T;
}

// The caller's own parameter names (`T`, `U`) are the target's by coincidence only.
export declare function sameName<T>(x: Pair<string>): T;
export declare function swapped<U, T>(x: Pair<U[]>): T;
export declare function chained<T, U>(x: Chain<number>, y: Chain<T>, z: Chain<T, U>): void;
export declare function outer<T>(x: WithOuter<string>): void;
export declare function wrapped<T>(x: Wrapped<boolean>): T;

// The zero-argument raw generic stays raw.
export declare function raw(x: Pair): void;

// A type-parameter bound is written in the same environment.
export interface Bounded<T extends Pair<string>> {
  value: T;
}

// Heritage clauses take the defaults too.
export interface Sub extends Pair<string> {}
export declare class Impl<X> implements Pair<X> {
  a: X;
  b: X;
}

// A generic alias with a default, and a default that is an inline object type.
export type Items<T, U = T[]> = { items: U; first: T };
export declare function aliased<T>(x: Items<string>): T;
export interface Holds<T, U = { held: T }> {
  value: U;
}
export declare function holds<X>(x: Holds<X>): void;
