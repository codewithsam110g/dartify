// JavaScript implementation of probe.d.ts for the dart2js runtime gate.
globalThis.self = globalThis;
class Counter {
  constructor(start, step) {
    this.value = start;
    this.step = step === undefined ? 1 : step;
    this._secret = "hidden";
  }
  increment(by) {
    this.value += by === undefined ? this.step : by;
    return this.value;
  }
  static create() {
    return new Counter(100);
  }
}
class Doubler extends Counter {
  double() {
    return this.value * 2;
  }
}
class Private {
  constructor() {
    this.x = 7;
  }
  static instance() {
    return new Private();
  }
}
class Guarded {
  constructor(n) {
    this.n = n;
  }
}
class Derived extends Guarded {
  constructor() {
    super(11);
  }
}
// The augmentation of Date (probe.d.ts `interface Date`).
Date.prototype.shifted = function (days) {
  return new Date(this.getTime() + days * 86400000);
};
Object.defineProperty(Date.prototype, "epochDays", {
  get() {
    return this.getTime() / 86400000;
  },
});
globalThis.probe = {
  join: (sep, ...values) => `${values.length}:${values.join(sep)}`,
  overloaded: (value) => `${typeof value}:${value}`,
  Counter,
  Doubler,
  makeDict: () => ({ a: 1 }),
  describe: (options) => `${options.name}/${options.size}/${Object.keys(options).sort().join(",")}`,
  delay: (value) => new Promise((resolve) => setTimeout(() => resolve(value * 2), 1)),
  Color: { Red: 0, Green: 1 },
  Config: { version: "1.2.3" },
  epoch: (ms) => new Date(ms),
  // What JavaScript itself sees of the argument: a real Date, and its time.
  dateInfo: (d) => `${d instanceof Date}:${d.getTime()}:${d.toISOString()}`,
  invalid: () => new Date(NaN),
  maybeDate: (present) => (present ? new Date(0) : null),
  dates: () => [new Date(1000), new Date(2000)],
  assertString: (x) => {
    if (typeof x !== "string") throw new TypeError("not a string");
  },
  assertTruthy: (x) => {
    if (!x) throw new TypeError("not truthy");
  },
  isString: (x) => typeof x === "string",
  Private,
  makePrivate: () => Private.instance(),
  Guarded,
  Derived,
  makeGuarded: () => new Derived(),
};
