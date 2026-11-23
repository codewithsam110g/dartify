import { describe, expect, test } from "vitest";
import { isExpressiblePath } from "../../src/engine/emitter/packagejs/declarations";
import { invalidJsSegments, jsAnnotations, withTestProgram } from "../linker/test-program";

/**
 * Export routes package:js cannot express (HD-27, `PLN-009`). Under `--js-root` a declaration exported as
 * `"simple-alias"` has the route `Root.simple-alias`, which is not an `@JS` path: dart2js compiles it to
 * `self.Root.simple - alias` (a function, a variable) or crashes (a class, `new #.Root.d-alias(#)`), and a
 * dotted export name (`"sum.dot"`) would be read as the nested path `Root.sum.dot`. Such a declaration is
 * reached through `js_util` from the longest valid prefix of its route. Proof under dart2js is the routes
 * probe of the Dart gate (`def_files/synthetic/text/jsroutes/`); these read the text.
 */

/** The library generated under `Root`, or under no root when `jsRoot` is `null`. */
const render = (source: string, jsRoot: string | null = "Root") =>
  withTestProgram({ "lib.d.ts": source }, { ...(jsRoot ? { jsRoot } : {}) }, ({ dart }) => dart.get("lib.d.ts")!);

describe("which routes package:js cannot express", () => {
  test.each([
    [["Root", "f"], true],
    [["Root", "ns", "f"], true],
    [["a", "b", "c"], true],
    [["Root", "simple-alias"], false],
    [["Root", "ns-y", "f"], false],
    [["Root", "sum.dot"], false],
    [["Root", "16"], false],
    [["Root", ""], false],
    [[], true],
  ] as [string[], boolean][])("%j is expressible: %s", (segments, expressible) => {
    expect(isExpressiblePath(segments)).toBe(expressible);
  });
});

describe("functions and variables (F1)", () => {
  test("the trigger: a function exported under a hyphenated name is called on the root by key", async () => {
    const text = await render(`declare function f(): number;\nexport { f as "simple-alias" };`);
    expect(text).not.toContain('@JS("Root.simple-alias")');
    // The declaration's own binding and the public name's second binding.
    expect(text).toContain('num f() => callMethod<num>(_f$object, "simple-alias", []);\n@JS("Root")\nexternal Object get _f$object;');
    expect(text).toContain('num JS$simple_alias() => callMethod<num>(_JS$simple_alias$object, "simple-alias", []);');
    expect(text).toContain("import 'package:js/js_util.dart' show callMethod;");
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("bare, nothing changes: no root, no route, no js_util", async () => {
    const text = await render(`declare function f(): number;\nexport { f as "simple-alias" };`, null);
    expect(text).not.toContain("js_util");
    expect(text).toContain('@JS("f")\nexternal num f();');
    expect(text).toContain('@JS("f")\nexternal num JS$simple_alias();');
  });

  test("routes that are identifiers keep their annotation (existing output does not change)", async () => {
    const text = await render(
      `declare function f(): number;\ndeclare const c: string;\nexport { f as renamed, c as plain };`,
    );
    expect(text).not.toContain("js_util");
    // A declaration exported only under another identifier is declared directly under it (HD-18).
    expect(text).toContain('@JS("Root.renamed")\nexternal num renamed();');
    expect(text).toContain('@JS("Root.plain")\nexternal String get plain;');
  });

  test("a dotted export name is one key, not the nested path", async () => {
    const text = await render(
      `declare function sum(a: number): string;\ndeclare const k: string;\nexport { sum as "sum.dot", k as "k.v" };`,
    );
    expect(text).toContain('callMethod<String>(_sum$object, "sum.dot", [a])');
    expect(text).toContain('getProperty<String>(_k$object, "k.v")');
    expect(text).not.toMatch(/@JS\("Root\.(?:sum\.dot|k\.v)"\)/);
    expect(jsAnnotations(text).map(({ value }) => value)).not.toContain("Root.sum.dot");
  });

  test("a const has a getter only, a let a getter and a setter, a list is converted (HD-23)", async () => {
    const text = await render(
      `declare const c: string;\ndeclare let v: string;\ndeclare let l: string[];\nexport { c as "c-const", v as "v-let", l as "l-list" };`,
    );
    expect(text).toContain('String get c => getProperty<String>(_c$object, "c-const");');
    expect(text).not.toMatch(/set c\(/);
    expect(text).toContain('String get v => getProperty<String>(_v$object, "v-let");');
    expect(text).toContain('set v(String value) => setProperty(_v$object, "v-let", value);');
    expect(text).toContain('List<String>.from(getProperty<List<dynamic>>(_l$object, "l-list"))');
    expect(text).toContain('set l(List<String> value) => setProperty(_l$object, "l-list", value);');
  });

  test("optional and rest parameters drop the unset arguments; a parameter called args does not clash", async () => {
    const text = await render(
      `declare function g(args: number, y?: number): void;\ndeclare function r(first: string, ...rest: number[]): void;\nexport { g as "g-x", r as "r-x" };`,
    );
    expect(text).toContain("void g(num args, [num? y]) {\n  final args2 = <Object?>[args, y];");
    expect(text).toContain('while (args2.length > 1 && args2.last == null) {');
    expect(text).toContain('callMethod<void>(_g$object, "g-x", args2);');
    expect(text).toContain("void r(String first, [num? rest1,");
    expect(text).toContain('callMethod<void>(_r$object, "r-x", args);');
  });

  test("overloads each bind the key", async () => {
    const text = await render(
      `declare function o(a: string): string;\ndeclare function o(a: number): number;\nexport { o as "o-x" };`,
    );
    expect(text).toContain('String o_1(String a) => callMethod<String>(_o_1$object, "o-x", [a]);');
    expect(text).toContain('num o_2(num a) => callMethod<num>(_o_2$object, "o-x", [a]);');
  });

  test("a library function named like a js_util one is not captured by the call", async () => {
    // `getProperty` is a top-level name of the library, so the read of `Root["n-x"]` goes through a prefixed import.
    const text = await render(
      `declare namespace N { function getProperty(x: number): number }\nexport { N as "n-x" };`,
    );
    expect(text).toContain("import 'package:js/js_util.dart' as js_util;");
    expect(text).toContain('Object get _getProperty$object => js_util.getProperty<Object>(_getProperty$object$root, "n-x");');
    expect(text).toContain('num getProperty(num x) => callMethod<num>(_getProperty$object, "getProperty", [x]);');
  });

  test("a namespace exported under such a name is reached through the middle segment", async () => {
    const text = await render(
      `declare namespace Ns { function nsFn(): string; const nsV: string; class NsC { constructor(); static s: string } }\nexport { Ns as "ns-y" };`,
    );
    expect(text).toContain('@JS("Root")\nexternal Object get _nsFn$object$root;');
    expect(text).toContain('Object get _nsFn$object => getProperty<Object>(_nsFn$object$root, "ns-y");');
    expect(text).toContain('String nsFn() => callMethod<String>(_nsFn$object, "nsFn", []);');
    expect(text).toContain('String get nsV => getProperty<String>(_nsV$object, "nsV");');
    expect(text).toContain('getProperty<Object>(getProperty<Object>(_NsC$object$root, "ns-y"), "NsC")');
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("a root that is itself a dotted path is read as its segments", async () => {
    const text = await render(`declare function f(): number;\nexport { f as "f-x" };`, "a.b");
    expect(text).toContain('@JS("a.b")\nexternal Object get _f$object;');
    expect(text).toContain('callMethod<num>(_f$object, "f-x", [])');
  });

  test("a function declared with no root and exported by an input with no root keeps `@JS`", async () => {
    // Routes exist only under a root; a bare library binds the declaration's own name whatever it is exported as.
    const text = await render(`export declare function f(): number;`, null);
    expect(text).toContain('@JS("f")\nexternal num f();');
  });
});

describe("classes (F2)", () => {
  const source = `declare class D {
  constructor();
  constructor(x: number, y?: number);
  x: number;
  m(): string;
  "q-m"(): string;
  static s: string;
  static "h-s": string;
  static sm(n: number): string;
}
export { D as "d-alias" };`;

  test("the class keeps a valid annotation of its own, its constructors are factories, its statics read the object", async () => {
    const text = await render(source);
    expect(text).not.toContain('@JS("Root.d-alias")');
    // The typing path is the one the declaration would have with no route.
    expect(text).toContain('@JS("Root.D")\nclass D {');
    expect(text).toContain("factory D() => callConstructor<D>(_D$object, []);");
    expect(text).toContain("factory D.overload2(num x, [num? y]) {\n    final args = <Object?>[x, y];");
    expect(text).toContain("return callConstructor<D>(_D$object, args);");
    expect(text).toContain('Object get _D$object => getProperty<Object>(_D$object$root, "d-alias");');
    // Statics, identifier keys included, are top-level accessors; instance members stay members.
    expect(text).toContain('String get D_s => getProperty<String>(_D$object, "s");');
    expect(text).toContain('set D_s(String value) => setProperty(_D$object, "s", value);');
    expect(text).toContain('String get D_JS$h_s => getProperty<String>(_D$object, "h-s");');
    expect(text).toContain('String D_sm(num n) => callMethod<String>(_D$object, "sm", [n]);');
    expect(text).not.toContain("external static");
    expect(text).toContain("  external String m();");
    expect(text).toContain('@JS("q-m")\n  external String JS$q_m();');
    // The public name is a typedef of the class, as before.
    expect(text).toContain("typedef JS$d_alias = D;");
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("a private constructor keeps a generative one for subclasses to declare theirs", async () => {
    const text = await render(source);
    expect(text).toContain("  // ignore: unused_element\n  external D._();");
  });

  test("the same class exported under an identifier keeps `external` constructors and static members", async () => {
    const text = await render(source.replace('"d-alias"', "DD"));
    expect(text).toContain('@JS("Root.DD")\nclass DD {');
    expect(text).toContain("  external DD();");
    expect(text).toContain("  external static String get s;");
    expect(text).not.toContain("callConstructor");
    expect(text).not.toContain("DD_s");
  });

  test("bare, the class keeps its path and its static members", async () => {
    const text = await render(source, null);
    expect(text).toContain('@JS("D")\nclass D {');
    expect(text).toContain("  external static String get s;");
    expect(text).not.toContain("callConstructor");
  });

  test("a generic class is built with its type arguments", async () => {
    const text = await render(`declare class Box<T> { constructor(value: T); get(): T }\nexport { Box as "box-class" };`);
    expect(text).toContain("factory Box(T value) => callConstructor<Box<T>>(_Box$object, [value]);");
    expect(text).toContain("  external T get();");
  });

  test("an interface with a value companion, and an enum, are reached the same way", async () => {
    const text = await render(
      `interface Ifc { n: number }\ndeclare var Ifc: { new (n: number): Ifc; make(): string };\ndeclare enum En { A = 1, "c-d" = 2 }\nexport { Ifc as "ifc-alias", En as "en-alias" };`,
    );
    expect(text).toContain("factory Ifc(num n) => callConstructor<Ifc>(_Ifc$object, [n]);");
    expect(text).toContain('String Ifc_make() => callMethod<String>(_Ifc$object, "make", []);');
    // An enum keeps `@JS` only to type it: every member, `A` too, reads its object.
    expect(text).toContain('@JS("Root.En")\nabstract class En {}');
    expect(text).toContain('num get En_A => getProperty<num>(_En$object, "A");');
    expect(text).toContain('num get En_JS$c_d => getProperty<num>(_En$object, "c-d");');
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("a member named like a js_util function does not capture the constructor's call", async () => {
    const text = await render(
      `declare class W { constructor(); callConstructor(): void }\nexport { W as "w-x" };`,
    );
    expect(text).toContain("import 'package:js/js_util.dart' as js_util;");
    expect(text).toContain("factory W() => js_util.callConstructor<W>(_W$object, []);");
  });

  test("a constructor argument called args does not clash with the collected list", async () => {
    const text = await render(`declare class W { constructor(args: number, b?: number) }\nexport { W as "w-x" };`);
    expect(text).toContain("factory W(num args, [num? b]) {\n    final args2 = <Object?>[args, b];");
    expect(text).toContain("return callConstructor<W>(_W$object, args2);");
  });
});

describe("subclasses of a class reached through js_util (F2)", () => {
  const files = {
    "a.d.ts": `declare class D { constructor(); constructor(x: number); m(): string }
export { D as "d-alias" };
declare class Sub extends D { sub(): string }
export { Sub as "sub-alias" };
export declare class Plain extends D { plain(): string }
declare class Hidden extends D { private constructor() }
export { Hidden as "hidden-alias" };
declare class Gone extends Plain { private constructor() }
export { Gone as "gone-alias" };`,
    "b.d.ts": `import { "d-alias" as D, "sub-alias" as Sub, "hidden-alias" as Hidden } from "./a";
export declare class Cross extends D { cross(): string }
declare class Cross2 extends Sub { cross2(): string }
export { Cross2 as "cross-two" };
export declare class CrossHidden extends Hidden { private constructor() }`,
  };

  test("a subclass under an identifier keeps its external constructors and a private-constructor subclass gets a generative one", async () => {
    await withTestProgram(files, { jsRoot: "Root" }, ({ dart }) => {
      const a = dart.get("a.d.ts")!;
      expect(a).toContain('@JS("Root.Plain")\nclass Plain extends D {\n  external Plain();');
      // Its superclass has only factories: the implicit constructor would not compile (Dart's
      // `no_generative_constructors_in_superclass`), so a generative one is declared.
      expect(a).toMatch(/\/\/ Its superclass D has only factory constructors[^\n]*\n {2}external Hidden\(\);/);
      // `Gone` extends a class that has `external` constructors: nothing to add.
      expect(a).toContain("abstract class Gone extends Plain {}");
      // A subclass that is itself reached through js_util has its factories and its own generative anchor.
      expect(a).toContain("class Sub extends D {\n  factory Sub() => callConstructor<Sub>(_Sub$object, []);");
      expect(a).toContain("external Sub._();");
      const b = dart.get("b.d.ts")!;
      expect(b).toContain("class Cross extends D {\n  external Cross();");
      expect(b).toContain("class Cross2 extends Sub {\n  factory Cross2()");
      expect(b).toContain("external Cross2._();");
      // `Hidden` declares a generative constructor of its own (above), which `CrossHidden` inherits implicitly.
      expect(b).toContain("abstract class CrossHidden extends Hidden {}");
      for (const [file, text] of dart) expect(invalidJsSegments(text), file).toEqual([]);
    });
  });

  test("bare, the subclasses and their constructors are as they were", async () => {
    await withTestProgram(files, {}, ({ dart }) => {
      const a = dart.get("a.d.ts")!;
      expect(a).not.toContain("callConstructor");
      expect(a).not.toContain("Its superclass");
      expect(a).toContain("class Sub extends D {\n  external Sub();");
    });
  });
});

describe("an alias of an alias through a barrel (F3)", () => {
  test("every binding of the declaration is reached through js_util, each by its own route", async () => {
    await withTestProgram(
      {
        "a.d.ts": `declare function f(): number;\nexport { f as "simple-alias" };`,
        "barrel.d.ts": `export { "simple-alias" as "other-alias" } from "./a";`,
      },
      { jsRoot: "Root" },
      ({ dart }) => {
        const a = dart.get("a.d.ts")!;
        const barrel = dart.get("barrel.d.ts")!;
        expect(a).toContain('callMethod<num>(_JS$simple_alias$object, "simple-alias", [])');
        expect(barrel).toContain('callMethod<num>(_JS$other_alias$object, "other-alias", [])');
        // The declaration's own binding takes one of its routes, the same under every build.
        expect(a).toMatch(/num f\(\) => callMethod<num>\(_f\$object, "(?:simple|other)-alias", \[\]\);/);
        for (const text of dart.values()) expect(invalidJsSegments(text)).toEqual([]);
      },
    );
  });
});
