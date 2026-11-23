// DAR-010 and D-23: a nullable alias is a real type and keeps its arguments; an
// alias that lowers to `dynamic` drops them, because the Dart 3.13 analyzer
// crashes on both shapes below when they are emitted.

export type Maybe<T> = T | null;
export type Callback<T> = ((x: T) => void) | null;
export type Pairs<K, V> = [K, V][] | undefined;

export declare function accept(x: Maybe<string>): Maybe<number>;
export declare function accepts<U>(x: Maybe<U>, cb: Callback<U>): Pairs<string, U>;
export interface Slot<T> {
  current: Maybe<T>;
  maybe?: Maybe<string>;
}

// `dynamic` aliases: a mapped type, `any`, a distinct-member union, a nullable
// one that is still a union.
export type Mapped<T> = { [K in keyof T]: T[K] };
export type Anything<T> = any;
export type Either<A, B> = A | B;
export type EitherOrNull<A> = A | number | null;

// Crash shape 2: such an alias instantiated with a generic function's own type
// parameter.
export declare function mapped<P>(x: Mapped<P>): P;
export declare function anything<P>(x: Anything<P>, y: Either<P, string>, z: EitherOrNull<P>): void;

// Crash shape 1: a bound naming such an alias.
export interface Bounds<T extends Mapped<string>, U extends Maybe<string>> {
  t: T;
  u: U;
}
