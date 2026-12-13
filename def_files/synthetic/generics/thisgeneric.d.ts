// CA-26: `this` in a generic owner is the owner with its own type parameters; in
// what a subclass inherits or overrides (D-24) it reads through the heritage.

export declare class Gen<T> {
  value: T;
  clone(): this;
  chain(other: this): this;
  maybe(): this | null;
}
export declare class Sub extends Gen<string> {}
export declare class Over extends Gen<number> {
  clone(): this;
}
export declare class Mid<T> extends Gen<T[]> {
  clone(): this;
}

export interface Fluent<T> {
  me(): this;
  items: T[];
}
export declare class Impl implements Fluent<string> {
  items: string[];
  me(): this;
}
export declare class Restated implements Fluent<number> {}
export interface Narrow extends Fluent<boolean> {
  me(): this;
}

// A method that hides the class's type parameter hides it from `this` too: raw.
export declare class Shadow<T> {
  shadowed<T>(): this;
}

// A non-generic owner is unchanged.
export declare class Plain {
  me(): this;
}
