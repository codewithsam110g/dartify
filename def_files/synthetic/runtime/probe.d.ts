/**
 * Runtime interop probe (task 4.15, X-14). Compiled with dart2js and executed
 * against `probe.js` by `pnpm test:dart`; analyzer-clean output is not enough
 * evidence for JavaScript dispatch.
 */
declare namespace probe {
  /** Rest parameters must reach JavaScript as separate arguments (E-31). */
  function join(sep: string, ...values: string[]): string;

  /** Overloads bind distinct Dart names to one JavaScript function. */
  function overloaded(value: string): string;
  function overloaded(value: number): string;

  class Counter {
    constructor(start: number);
    constructor(start: number, step: number);
    value: number;
    readonly _secret: string;
    increment(): number;
    increment(by: number): number;
    static create(): Counter;
  }

  class Doubler extends Counter {
    double(): number;
  }

  interface Dict {
    [key: string]: number;
  }
  function makeDict(): Dict;

  interface Options {
    name: string;
    size?: number;
  }
  function describe(options: Options): string;

  function delay(value: number): Promise<number>;

  enum Color {
    Red,
    Green,
  }

  /** Non-constructable value merge: no implicit Dart constructor (E-35). */
  interface Config {
    instance: string;
  }
  const Config: { readonly version: string };

  /** A JavaScript Date crosses the boundary as a JSDate, never as a DateTime (HD-24). */
  function epoch(ms: number): Date;
  function dateInfo(d: Date): string;
  function invalid(): Date;
  function maybeDate(present: boolean): Date | null;
  function dates(): Date[];

  /** Assertions return nothing when they hold and throw when they do not (DAR-015). */
  function assertString(x: unknown): asserts x is string;
  function assertTruthy(x: unknown): asserts x;
  function isString(x: unknown): x is string;

  /** TypeScript forbids `new Private()`: Dart gets no constructor either (CA-16). */
  class Private {
    private constructor();
    readonly x: number;
    static instance(): Private;
  }
  function makePrivate(): Private;

  /** A protected constructor: abstract in Dart, and a subclass with its own constructor still compiles. */
  class Guarded {
    protected constructor(n: number);
    readonly n: number;
  }
  class Derived extends Guarded {
    constructor();
  }
  function makeGuarded(): Guarded;
}

/** An augmentation of the JavaScript Date becomes an extension on JSDate (HD-24). */
interface Date {
  shifted(days: number): Date;
  readonly epochDays: number;
  tag?: string;
}

declare const enum Mode {
  A = 1,
  B = A << 2,
}
