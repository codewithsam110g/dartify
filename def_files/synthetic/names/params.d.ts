// HG-6: parameter names allocated after destructuring and rest expansion (DAR-005).
export declare function keyword({ switch: s }: { switch: number }, p_d: number): number;
export declare function joined({ p, d }: { p: number; d: number }, p_d: number): number;
export declare function rest(args1: number, ...args: number[]): number;
export declare function both({ a, b }: { a: number; b: number }, ...a_b: number[]): number;
export declare class Holder {
  constructor(args1: string, ...args: string[]);
  call({ x, y }: { x: number; y: number }, x_y: number): number;
}
