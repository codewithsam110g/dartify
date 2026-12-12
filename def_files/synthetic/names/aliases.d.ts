// HG-6: a minted alias whose preferred name allocation gives to something
// else (DAR-008). `keyof FooExtension` mints `KeyOfFooExtension`, which is also
// the extension name reserved for the interface `KeyOfFoo`, so allocation
// renames the alias, and every use site must follow it.
export interface KeyOfFoo {
  k: number;
}
export interface FooExtension {
  x: number;
}
export declare const x: keyof FooExtension;
export declare function pick(key: keyof FooExtension): keyof FooExtension;
