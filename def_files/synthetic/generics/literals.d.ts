// DAR-011: an inline object type is hoisted as a declaration generic over the
// type parameters it uses, and every use passes them.

export declare function fn<T>(x: { value: T }): T;
export type Box<T> = { value: T };
export declare function other<U>(x: { value: U }): U;

// Class and method parameters both free; static members; `this`.
export declare class Holder<T extends object, K = string> {
  m<U extends T>(x: { a: T; b: U }): { u: U; t: T };
  nested(x: { outer: { inner: T } }): void;
  static make<S>(x: { s: S }): S;
  cb: (x: { p: T }) => void;
  withDefault(x: { k: K }): void;
  me(): { self: this; t: T };
  // A parameter used only by an unrepresentable construct is not passed.
  keys(x: { keys: keyof T; v: number }): void;
}

// A literal's own method type parameter is not free.
export interface Local {
  pick(x: { choose<V>(v: V): V }): void;
}

// Function types, bounds, defaults and heritage arguments.
export declare function withCallback<T>(cb: <U>(x: { a: T; b: U }) => U): void;
export interface Bounded<T extends { next: T }> {
  link: { to: T };
}
export interface WithDefault<T, U = { a: T }> {
  u: U;
}
export declare function usesDefault<X>(x: WithDefault<X>): void;
export declare class Sub<T> extends Holder<{ z: T }> {}

// A bound that names another parameter brings that parameter along.
export declare function dependent<U, T extends U[]>(x: { v: T }): void;

// A recursive alias over a literal.
export type Tree<T> = { value: T; children: Tree<T>[] };
export declare function walk<T>(x: Tree<T>): { value: T };

// Literals that use no type parameter stay plain.
export declare function plain(x: { a: number }): void;
