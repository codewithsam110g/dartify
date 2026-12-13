// Alias public names (HD-18) keep the declaration's type parameters and bounds:
// `typedef B<T extends Bound> = A<T>`.

export interface Bound {
  id: number;
}
export declare class A<T extends Bound, U = T> {
  x: T;
  y: U;
}
export { A as B };

export type Mapper<T> = (x: T) => T[];
export { Mapper as Fn };

export interface Shape<T extends Bound> {
  v: T;
}
export { Shape as Form };

export declare function identity<T extends Bound>(x: T): T;
export { identity as same };
