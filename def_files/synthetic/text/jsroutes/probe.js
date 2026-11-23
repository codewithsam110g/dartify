// The JavaScript the generated bindings of `probe.d.ts` and `barrel.d.ts` reach (HG-5 fix2, HD-27). `make`
// builds one world: the bare globals (tag "g", the declarations' own names) and the same objects under `Root`
// (tag "r", at the export routes: `Root["simple-alias"]`, `Root["ns-y"].nsFn`, ...). Every value says which
// world and route it came from, and each wrong spelling of a route holds a decoy (`Root.f`, `Root.sum.dot`,
// `Root["simple"]`...), so a binding that misreads `Root.simple-alias` as `Root.simple - alias`, a dotted
// export name as a nested path, or the local name as the route reads WRONG. `process.on("exit")` prints what
// the Dart program wrote.
globalThis.self = globalThis;

const log = [];

function make(tag, at, base) {
  class D {
    constructor(x, y) {
      this.x = x;
      this.y = y;
      this.made = tag + ":D(" + arguments.length + ")";
    }
    m() { return tag + ":D.m@" + this.x; }
    "q-m"() { return tag + ":D.q-m@" + this.x; }
  }
  Object.assign(D, {
    s: tag + ":D.s",
    "h-s": tag + ":D.h-s",
    sm: (n) => tag + ":D.sm(" + n + ")",
  });
  class Sub extends D {
    sub() { return tag + ":Sub.sub@" + this.x; }
  }
  class Plain extends D {
    plain() { return tag + ":Plain.plain@" + this.x; }
  }
  class Hidden extends D {}
  class Cross extends D {
    cross() { return tag + ":Cross.cross@" + this.x; }
  }
  class Cross2 extends Sub {
    cross2() { return tag + ":Cross2.cross2@" + this.x; }
  }
  class Box {
    constructor(value) { this.value = value; }
    get() { return this.value; }
  }
  class Ifc {
    constructor(n) { this.n = n; }
    static make() { return tag + ":Ifc.make"; }
  }
  class NsC {
    constructor() { this.made = tag + ":NsC()"; }
    m() { return tag + ":NsC.m"; }
  }
  NsC.s = tag + ":NsC.s";
  const world = {
    f: () => tag + ":f",
    sum: (...args) => tag + ":sum(" + args.join(",") + ")",
    items: () => [tag + "p", tag + "q"],
    gen: (value) => value,
    note: (text) => { log.push(tag + " note " + text); },
    c: tag + ":c",
    v: tag + ":v",
    vl: [tag + "l1", tag + "l2"],
    D,
    Sub,
    Plain,
    Hidden,
    Cross,
    Cross2,
    Box,
    En: { A: at === "r" ? 201 : 101, B: at === "r" ? 202 : 102, "c-d": at === "r" ? 203 : 103 },
    Ifc,
    Ns: { nsFn: () => tag + ":Ns.nsFn", nsV: tag + ":Ns.nsV", NsC },
  };
  if (at === "g") {
    // Bare: each declaration at its own name.
    Object.assign(base, world);
    return { world, base };
  }
  // Under the root: each declaration at its export routes. A function with several routes says which one it was called by.
  Object.assign(base, {
    "simple-alias": () => tag + ":simple-alias",
    "other-alias": () => tag + ":other-alias",
    "sum-alias": (...args) => tag + ":sum-alias(" + args.join(",") + ")",
    "sum.dot": (...args) => tag + ":sum.dot(" + args.join(",") + ")",
    "items-alias": world.items,
    "gen-alias": world.gen,
    "note-alias": world.note,
    "c-const": world.c,
    "v-let": world.v,
    "vl-list": world.vl,
    "d-alias": D,
    "d-other": D,
    "sub-alias": Sub,
    Plain,
    "hidden-alias": Hidden,
    Cross,
    "cross-two": Cross2,
    "box-class": Box,
    "en-alias": world.En,
    "ifc-alias": Ifc,
    "ns-y": world.Ns,
  });
  // Decoys at every misreading of a route: the local name, the part before the hyphen, the nested dotted key.
  Object.assign(base, {
    f: () => "WRONG-f",
    simple: { alias: () => "WRONG-nested" },
    sum: { dot: () => "WRONG-nested-dot" },
    c: "WRONG-c",
    v: "WRONG-v",
    D: class WrongD {},
    Box: class WrongBox {},
    En: { A: -1, B: -1 },
    Ifc: class WrongIfc {},
    Ns: { nsFn: () => "WRONG-Ns", nsV: "WRONG-Ns", NsC: class WrongNsC {} },
  });
  // The hyphenated name read as a subtraction (`Root.simple - alias`) finds these, not the route.
  globalThis.alias = () => "WRONG-global-alias";
  globalThis.simple = 1;
  return { world, base };
}

const g = make("g", "g", globalThis);
globalThis.Root = {};
const r = make("r", "r", globalThis.Root);

process.on("exit", () => {
  const show = (label, value) => console.log("state " + label + " = " + JSON.stringify(value));
  show('Root["v-let"]', globalThis.Root["v-let"]);
  show('Root["vl-list"]', globalThis.Root["vl-list"]);
  show("Root.v", globalThis.Root.v);
  show("global v", globalThis.v);
  show("global vl", globalThis.vl);
  show('Root["ns-y"].s', globalThis.Root["ns-y"].NsC.s);
  show("global Ns.NsC.s", globalThis.Ns.NsC.s);
  show('Root["d-other"].s', globalThis.Root["d-other"].s);
  show('Root["d-other"]["h-s"]', globalThis.Root["d-other"]["h-s"]);
  show("global D.s", globalThis.D.s);
  show("log", log);
});
