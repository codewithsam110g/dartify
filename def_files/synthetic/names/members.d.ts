// HG-6 name allocation: members whose Dart names collide with what Dart
// already declares (CA-04, CA-05) or with each other after decoding (PLN-008).

/** Every `Object` member name, none of them a valid Dart override. */
export interface Big {
  toString(base: number): string;
  hashCode: string;
  runtimeType: number;
  noSuchMethod(x: number): void;
}

export declare class Num {
  constructor(value: number);
  /** Not a valid override of `Object.toString`: its parameter is required. */
  toString(radix: number): string;
  hashCode: string;
  static runtimeType: string;
}

/** A valid override keeps its name: every parameter is optional. */
export declare class Plain {
  constructor();
  toString(radix?: number): string;
}

/** Members named like their owner. */
export interface Item {
  Item: number;
}

export declare class Node2 {
  constructor();
  Node2(): string;
  static Node2: number;
}

export declare enum Mode {
  Mode,
  toString,
  hashCode,
  Other,
}

export declare const enum Level {
  Level = 1,
  hashCode = 2,
}

/** Two spellings of one key are one property (PLN-008). */
export interface Keys {
  ab: number;
  "ab": number;
  1e3: string;
  1_000: string;
  "a-b": boolean;
  "a_b": boolean;
}

/** A method named `call` is not the object's own invocation (PLN-012). */
export interface Caller {
  call(x: number): number;
}

/** A call signature beside such a method: the signature keeps `call`. */
export interface Both {
  (x: string): string;
  call(x: number): number;
}

export declare function makeBig(): Big;
export declare function makeCaller(): Caller;
export declare const callable: Both;
export declare function makeItem(): Item;
export declare function makeKeys(): Keys;

// PLN-008: one key under two spellings, across accessors and merged declarations.
export declare class Spelled {
  get "v"(): number;
  set v(x: number);
}
export interface Merged {
  "m": number;
}
export interface Merged {
  m: number;
}
