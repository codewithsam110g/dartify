// Subclasses inherit a generic construct signature through their heritage arguments.
import { Foo, Defaulted, Nest } from "./constructors";

export interface Item {
  n: number;
}
export declare class Sub extends Foo<Item> {}
export declare class Sub2<X> extends Defaulted<X[], boolean> {}
export declare class SubNest extends Nest<string> {}
