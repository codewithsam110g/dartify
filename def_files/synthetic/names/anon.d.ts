// HG-6: hoisted object literals whose readable names would collide (CA-25).
export interface A {
  x: { p: string };
}
export interface A$ {
  x: { q: number };
}
export interface A_property_0_x {
  y: { r: boolean };
}
export interface B {
  x_property_0_y: { s: string };
}
export declare function makeA(): A;
export declare function makeA$(): A$;
