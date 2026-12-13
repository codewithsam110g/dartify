// Keys package:js cannot express (HG-5 fix1, HD-26): an instance member whose key has a dot, a comma or
// is empty, and a static or enum member that is not a plain identifier. `probe.js` holds the JavaScript
// object each one reads, with a decoy at the nested or misread path. The Dart gate generates this input
// twice, bare and under `--js-root Root`, and reads, writes and calls every form from `main.dart`.
export interface Inst {
  "a.b": string;
  readonly "r.o": string;
  "1.5": string;
  "c,d": string;
  "": string;
  "m.n"(x: number): string;
  "list.x": string[];
  plain: string;
}
export declare const inst: Inst;

export declare class Cls {
  constructor();
  "i.j": string;
  static "a.b": string;
  static "light-blue": string;
  static 16: string;
  static "q\"t": string;
  static 1.5: string;
  static "c,d": string;
  static "m.n"(x: number): string;
  static "s-m"(x: number): string;
  static get "g-h"(): string;
  static set "g-h"(v: string);
  static plain: string;
}

export declare enum Color {
  Red = 1,
  "light-blue" = 2,
  16 = 3,
  "a.b" = 4,
  1.5 = 5,
  "q\"t" = 6,
  "c,d" = 7,
}
