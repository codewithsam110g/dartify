// Property names are the keys JavaScript uses at run time (HG-5): a quoted name binds its decoded
// value, a numeric one JavaScript's canonical key. `probe.js` holds an object with exactly those keys.
export interface Keys {
  "a\u0062": string;
  "q\"t": string;
  "\x41": string;
  0x10: string;
  1e3: string;
  "nl\nx": string;
  "a-b": string;
  "$dollar": string;
  plain: string;
}
export declare const keys: Keys;
