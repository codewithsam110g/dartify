import { Base } from "./base";

// A public constructor of its own makes the subclass concrete; a subclass with
// none inherits the hidden one, at any depth.
export declare class Sub extends Base {
  constructor(label: string);
}
export declare class Inherits extends Base {}
export declare class Deep extends Inherits {
  extra: string;
}
