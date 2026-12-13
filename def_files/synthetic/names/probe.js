// JavaScript implementation of the HG-6 name fixtures for the dart2js runtime gate.
// Every binding renamed by HG-6 reads the key JavaScript uses; a decoy sits at
// each spelling a wrong binding would read.
globalThis.self = globalThis;

globalThis.makeBig = () => ({
  toString(base) { return "big:" + (255).toString(base); },
  hashCode: "hash",
  runtimeType: 7,
  noSuchMethod(x) { globalThis.lastNoSuchMethod = x; },
  JS$toString() { return "WRONG"; },
});
class Num {
  constructor(value) { this.value = value; this.hashCode = "num-hash"; }
  toString(radix) { return this.value.toString(radix); }
}
Num.runtimeType = "static-runtime-type";
globalThis.Num = Num;
class Plain {
  toString(radix) { return radix === undefined ? "plain" : "plain:" + radix; }
}
globalThis.Plain = Plain;
globalThis.makeCaller = () => ({ call(x) { return x * 3; } });
globalThis.callable = Object.assign((x) => "invoked:" + x, { call(x) { return "WRONG"; } });
globalThis.makeItem = () => ({ Item: 42 });
class Node2 {
  Node2() { return "node-method"; }
}
Node2.Node2 = 3;
globalThis.Node2 = Node2;
globalThis.Mode = { Mode: 10, toString: 11, hashCode: 12, Other: 13 };
globalThis.makeKeys = () => ({ ab: 1, "1000": "thousand", "a-b": true, a_b: false });

globalThis.keyword = (o, p_d) => o.switch * 100 + p_d;
globalThis.joined = (o, p_d) => o.p * 100 + o.d * 10 + p_d;
globalThis.rest = (args1, ...args) => args1 * 1000 + args.length * 100 + args.reduce((a, b) => a + b, 0);
globalThis.both = (o, ...rest) => o.a + o.b + rest.length * 100;
class Holder {
  constructor(args1, ...args) { this.label = [args1, ...args].join("+"); }
  call(o, x_y) { return o.x + o.y + x_y; }
}
globalThis.Holder = Holder;

class Base { f(x, y) { return arguments.length * 100 + (x ?? 0) + (y === undefined ? 0 : y.length); } }
class Mid extends Base {}
class Leaf extends Mid {}
globalThis.Base = Base;
globalThis.Mid = Mid;
globalThis.Leaf = Leaf;
class Generic { id(x) { return x; } }
class Concrete extends Generic { id(x) { return "concrete:" + x; } }
globalThis.Generic = Generic;
globalThis.Concrete = Concrete;
class Owner { foo() {} }
class Heir extends Owner { static foo() { return "static foo"; } }
globalThis.Owner = Owner;
globalThis.Heir = Heir;
globalThis.Heir_foo = () => 99;

globalThis.x = "x";
globalThis.pick = (key) => key + key;

globalThis.makeA = () => ({ x: { p: "p-value" } });
globalThis["makeA$"] = () => ({ x: { q: 5 } });
globalThis.one = 1;
globalThis.two = 2;
