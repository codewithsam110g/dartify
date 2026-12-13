// The JavaScript the generated bindings read (HG-5 fix1, HD-26). `make` builds one world: the bare globals
// (tag "g") and the same objects under `Root` (tag "r"). Every value says where it came from, so a binding
// that reads the other world, the nested path (`o.a.b` for the key `a.b`), the cut key (`c` for `c,d`) or the
// Dart name (for the empty key) reads a decoy that does not match. `process.on("exit")` prints what the
// Dart program wrote and shows that each write landed on the exact key.
globalThis.self = globalThis;

function make(tag, base) {
  const inst = {
    "a.b": tag + ":a.b", a: { b: "NEST" },
    "r.o": tag + ":r.o", r: { o: "NEST" },
    "1.5": tag + ":1.5", "1": { "5": "NEST" },
    "c,d": tag + ":c,d", c: "WRONG-c",
    "": tag + ":empty", JS$binding: "WRONG-name",
    "m.n": (x) => tag + ":m.n(" + x + ")", m: { n: () => "NEST" },
    "list.x": [tag + "p", tag + "q"], list: { x: ["NEST"] },
    plain: tag + ":plain",
  };
  class Cls {}
  Cls.prototype["i.j"] = tag + ":i.j";
  Object.assign(Cls, {
    "a.b": tag + ":S.a.b", a: { b: "NEST" },
    "light-blue": tag + ":S.light-blue", light: { blue: "NEST" },
    "16": tag + ":S.16",
    'q"t': tag + ':S.q"t',
    "1.5": tag + ":S.1.5", "1": { "5": "NEST" },
    "c,d": tag + ":S.c,d", c: "WRONG-c",
    "m.n": (x) => tag + ":S.m.n(" + x + ")", m: { n: () => "NEST" },
    "s-m": (x) => tag + ":S.s-m(" + x + ")",
    "g-h": tag + ":S.g-h",
    plain: tag + ":S.plain",
  });
  const n = tag === "g" ? 100 : 200;
  const Color = {
    Red: n + 1,
    "light-blue": n + 2,
    "16": n + 3,
    "a.b": n + 4, a: { b: -1 },
    "1.5": n + 5, "1": { "5": -1 },
    'q"t': n + 6,
    "c,d": n + 7, c: -1,
  };
  base.inst = inst;
  base.Cls = Cls;
  base.Color = Color;
  return { inst, Cls, Color };
}

const g = make("g", globalThis);
globalThis.Root = {};
const r = make("r", globalThis.Root);

process.on("exit", () => {
  for (const [tag, w] of [["g", g], ["r", r]]) {
    const show = (label, value) => console.log(tag + " state " + label + " = " + JSON.stringify(value));
    show('inst["a.b"]', w.inst["a.b"]);
    show("inst.a.b", w.inst.a.b);
    show('inst["1.5"]', w.inst["1.5"]);
    show('inst["c,d"]', w.inst["c,d"]);
    show("inst.c", w.inst.c);
    show('inst[""]', w.inst[""]);
    show("inst.JS$binding", w.inst.JS$binding);
    show('inst["list.x"]', w.inst["list.x"]);
    show('Cls["a.b"]', w.Cls["a.b"]);
    show("Cls.a.b", w.Cls.a.b);
    show('Cls["light-blue"]', w.Cls["light-blue"]);
    show('Cls["16"]', w.Cls["16"]);
    show('Cls["q\\"t"]', w.Cls['q"t']);
    show('Cls["g-h"]', w.Cls["g-h"]);
    show('Cls["1.5"]', w.Cls["1.5"]);
  }
});
