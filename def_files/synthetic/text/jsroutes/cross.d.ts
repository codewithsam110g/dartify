// Subclasses in another library of classes that are reached through js_util (HD-27): one under an
// ordinary name, one under a name that is not an identifier, and one that cannot be constructed.
import { "d-alias" as D, "hidden-alias" as Hidden, "sub-alias" as Sub } from "./probe";

export declare class Cross extends D {
  cross(): string;
}

declare class Cross2 extends Sub {
  cross2(): string;
}
export { Cross2 as "cross-two" };

export declare class CrossHidden extends Hidden {
  private constructor();
}
