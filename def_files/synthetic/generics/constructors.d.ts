// Generic construct signatures (HD-25): a Dart constructor cannot be generic, so a
// signature's own type parameters stand for the class's through the return type.

export interface Shape {
  id: number;
}

// `new <U>(x: U): Foo<U>` is `Foo(T x)`.
export interface Foo<T> {
  v: T;
}
export declare var Foo: { new <U>(x: U): Foo<U> };

// Two class parameters, swapped: `U` is the second argument, so it is `B`.
export interface Pair<A, B> {
  a: A;
  b: B;
}
export declare var Pair: { new <U, V>(a: U, b: V): Pair<V, U> };

// A parameter that appears twice stands for the first position.
export interface Twice<A, B> {
  a: A;
  b: B;
}
export declare var Twice: { new <U>(a: U, b: U): Twice<U, U> };

// Only nested in an argument: not a whole argument, so a named typedef for dynamic.
export interface Nest<T> {
  v: T;
}
export declare var Nest: { new <U>(x: U): Nest<U[]> };

// The return type is not the class: every parameter is a named typedef for dynamic.
export interface Loose<T> {
  v: T;
}
export declare var Loose: { prototype: Loose<any>; new <U>(x: U): any };

// The class's own bound governs.
export interface Bnd<T extends Shape> {
  v: T;
}
export declare var Bnd: { new <U extends Shape>(x: U): Bnd<U> };

// Overloads mixing plain and generic signatures, and one with a second parameter nothing fixes.
export interface Mixed<T> {
  v: T;
}
export declare var Mixed: {
  new (): Mixed<string>;
  new <U>(x: U): Mixed<U>;
  new <U, V>(x: U, y: V): Mixed<U>;
};

// A parameter the signature never uses needs no typedef and is not reported.
export interface Absent<T> {
  v: T;
}
export declare var Absent: { new <U>(): Absent<string> };

// A default type argument of the class: only the written positions are fixed.
export interface Defaulted<T, S = T> {
  v: T;
}
export declare var Defaulted: { new <U>(x: U): Defaulted<U> };

// A plain construct signature is as it was.
export interface Plain<T> {
  v: T;
}
export declare var Plain: { new (x: number): Plain<number> };

// An interface that is its own constructor type, with a value of statics.
export interface Maker<T> {
  new <U>(x: U): Maker<U>;
  v: T;
}
export declare var Maker: { version: string };
