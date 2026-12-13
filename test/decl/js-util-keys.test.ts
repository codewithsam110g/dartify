import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { isInstanceKey, isPathSegment } from "../../src/engine/emitter/packagejs/declarations";
import { hostileFiles } from "../dart/hostile-text";
import { invalidJsSegments, jsAnnotations, withTestProgram } from "../linker/test-program";

/**
 * Keys package:js cannot express (HD-26, `PLN-006`, `PLN-007`). `package:js` reads `@JS("a.b")` as the nested
 * path `o["a"]["b"]`, so a key with a dot binds the wrong property silently, and dart2js crashes compiling a
 * static or enum binding whose path has a segment that is not a JavaScript identifier (`E.light-blue`, `E.16`).
 * Such a member is bound through `js_util` with its exact key: an instance member in the class's generated
 * extension, a static or enum member as a top-level accessor reading the owner's JavaScript object. Proof
 * under dart2js is the key probe of the Dart gate (`def_files/synthetic/text/jsutil/`); these read the text.
 */

const BS = "\\";

const dart = async (source: string, fileName = "/lib.d.ts") => {
  const result = await Transpiler.transpileFromString(source, { fileName });
  expect(result.errors).toEqual([]);
  return result.content;
};

/** The lines of one declaration's extension: from `extension <name>` to its closing brace. */
function extensionOf(text: string, name: string): string {
  const lines = text.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`extension ${name}`));
  expect(start, `extension ${name}`).toBeGreaterThanOrEqual(0);
  const end = lines.indexOf("}", start);
  return lines.slice(start, end + 1).join("\n");
}

describe("which keys package:js cannot express (F1's rule)", () => {
  // The keys dart2js was run against for getters, setters and methods: only these three misread.
  test.each([
    ["a.b", false],
    [".a", false],
    ["a.", false],
    ["a..b", false],
    ["1.5", false],
    ["a,b", false],
    [",a", false],
    ["", false],
    ["a-b", true],
    ["a b", true],
    ["a/b", true],
    [`a${BS}b`, true],
    ["a'b", true],
    ['a"b', true],
    ["a$b", true],
    ["a`b", true],
    ["a\nb", true],
    ["a\u2028b", true],
    ["a\0b", true],
    ["a\ud800b", true],
    ["\u{1F600}", true],
    ["ü", true],
    ["16", true],
    ["[x]", true],
    ["a(b)", true],
    ["a;b", true],
    ["a=b", true],
    ["@a", true],
    ["#a", true],
    ["%41", true],
    ["a:b", true],
    ["a|b", true],
    ["a<b>", true],
    ["constructor", true],
    ["static", true],
  ])("an instance key %j is expressible: %s", (key, expressible) => {
    expect(isInstanceKey(key)).toBe(expressible);
  });

  test.each([
    ["plain", true],
    ["_x", true],
    ["$x", true],
    ["class", true],
    ["light-blue", false],
    ["16", false],
    ["a.b", false],
    ['q"t', false],
    ["", false],
    ["a,b", false],
    ["ü", false],
    ["a b", false],
  ])("a static or enum key %j is a path segment: %s", (key, segment) => {
    expect(isPathSegment(key)).toBe(segment);
  });
});

describe("F1: instance members (PLN-006)", () => {
  test("PLN-006's trigger: a key with a dot is read through js_util, not as a nested path", async () => {
    const text = await dart(`export interface I { "a.b": number }\nexport declare const i: I;`);
    expect(text).toContain("extension IExtension on I {");
    expect(text).toContain('  num get JS$a_b => getProperty<num>(this, "a.b");');
    expect(text).toContain('  set JS$a_b(num value) => setProperty(this, "a.b", value);');
    expect(text).toContain("import 'package:js/js_util.dart' show getProperty, setProperty;");
    expect(text).not.toContain('@JS("a.b")');
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("every misread key moves, every other key keeps today's `@JS` annotation", async () => {
    const text = await dart(
      `export interface I { "a.b": number; "1.5": number; "c,d": number; "": number; "a-b": number; "a b": number; "q${BS}"t": number; "${BS}x41": number; "a${BS}nb": number; "[x]": number }\nexport declare const i: I;`,
    );
    const annotated = jsAnnotations(text).filter(({ member }) => member).map(({ value }) => value);
    expect(new Set(annotated)).toEqual(new Set(["a-b", "a b", 'q"t', "A", "a\nb", "[x]"]));
    for (const key of ["a.b", "1.5", "c,d", ""]) {
      expect(text, key).toContain(`getProperty<num>(this, ${JSON.stringify(key)})`);
    }
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("getters, setters (not for readonly), accessor pairs, methods, optionals, rest and lists keep their types", async () => {
    const text = await dart(
      [
        `export interface I {`,
        `  "a.b": number;`,
        `  readonly "r.o": string;`,
        `  "o.p"?: number;`,
        `  "list.x": string[];`,
        `  get "g.h"(): number;`,
        `  set "g.h"(v: number);`,
        `  "m.n"(x: number, y?: string): boolean;`,
        `  "rest.m"(x: number, ...rest: string[]): string[];`,
        `  "void.m"(): void;`,
        `}`,
        `export declare const i: I;`,
      ].join("\n"),
    );
    const extension = extensionOf(text, "IExtension");
    expect(extension).toContain('  String get JS$r_o => getProperty<String>(this, "r.o");');
    expect(extension).not.toContain("set JS$r_o");
    expect(extension).toContain('  num? get JS$o_p => getProperty<num?>(this, "o.p");');
    expect(extension).toContain('  set JS$o_p(num? value) => setProperty(this, "o.p", value);');
    // An array comes back from JavaScript as a List<dynamic>: copied to a typed one (HD-23).
    expect(extension).toContain(
      '  List<String> get JS$list_x => List<String>.from(getProperty<List<dynamic>>(this, "list.x"));',
    );
    expect(extension).toContain('  set JS$list_x(List<String> value) => setProperty(this, "list.x", value);');
    expect(extension).toContain('  num get JS$g_h => getProperty<num>(this, "g.h");');
    expect(extension).toContain('  set JS$g_h(num v) => setProperty(this, "g.h", v);');
    expect(extension).toContain("  bool JS$m_n(num x, [String? y]) {");
    expect(extension).toContain('    return callMethod<bool>(this, "m.n", args);');
    expect(extension).toContain("  List<String> JS$rest_m(num x, [String? rest1, String? rest2, String? rest3, String? rest4, String? rest5]) {");
    expect(extension).toContain('    return List<String>.from(callMethod<List<dynamic>>(this, "rest.m", args));');
    expect(extension).toContain('  void JS$void_m() => callMethod<void>(this, "void.m", []);');
  });

  test("an `@anonymous` interface keeps today's note that the factory cannot set such a key", async () => {
    const text = await dart(`export interface I { "a.b": number; plain: string }\nexport declare const i: I;`);
    expect(text).toContain('  // Not settable through the factory: "a.b"');
    expect(text).toContain("  external factory I({required String plain});");
  });

  test("a class: type parameters stay in scope, its own members stay external", async () => {
    const text = await dart(
      `export declare class C<T> { "a.b": T; "m.n"(x?: T): T[]; plain: number; static s: number }`,
    );
    expect(text).toContain("  external num get plain;");
    const extension = extensionOf(text, "CExtension<T> on C<T>");
    expect(extension).toContain('  T get JS$a_b => getProperty<T>(this, "a.b");');
    expect(extension).toContain("  List<T> JS$m_n([T? x]) {");
  });

  test("a subclass and an overriding member each get their own extension; the rest of the override machinery is unchanged", async () => {
    const text = await dart(
      [
        `export declare class A<T> { "a.b": T; plain: T; method(x: T): void }`,
        `export declare class B extends A<string> { "a.b": string; plain: string; method(x: string): void; "b.c": number }`,
      ].join("\n"),
    );
    expect(extensionOf(text, "AExtension<T> on A<T>")).toContain('  T get JS$a_b => getProperty<T>(this, "a.b");');
    const b = extensionOf(text, "BExtension on B");
    expect(b).toContain('  String get JS$a_b => getProperty<String>(this, "a.b");');
    expect(b).toContain('  num get JS$b_c => getProperty<num>(this, "b.c");');
    // The members the key rule does not touch are emitted as before: a narrowed override is `covariant`.
    expect(text).toContain("class B extends A<String> {");
    expect(text).toContain("external void method(covariant String x);");
  });

  test("a class that implements an interface restates a js_util member in its own extension", async () => {
    const text = await dart(`export interface P { "a.b": number }\nexport declare class Impl implements P { other: number }`);
    expect(text).toContain("class Impl implements P {");
    expect(extensionOf(text, "ImplExtension on Impl")).toContain('  num get JS$a_b => getProperty<num>(this, "a.b");');
    expect(extensionOf(text, "PExtension on P")).toContain('  num get JS$a_b => getProperty<num>(this, "a.b");');
  });

  test("a class member named like a js_util function cannot capture the extension's calls", async () => {
    const text = await dart(
      `export declare class C { "a.b": number; getProperty(): void; setProperty: number; callMethod(): void }`,
    );
    expect(text).toContain("import 'package:js/js_util.dart' as js_util;");
    expect(extensionOf(text, "CExtension on C")).toContain('  num get JS$a_b => js_util.getProperty<num>(this, "a.b");');
    expect(extensionOf(text, "CExtension on C")).toContain('  set JS$a_b(num value) => js_util.setProperty(this, "a.b", value);');
  });

  test("a member of the key rule's edge cases keeps its Dart name", async () => {
    const text = await dart(`export interface I { "a.b": number; "a-b": number }\nexport declare const i: I;`);
    expect(text).toContain("JS$a_b");
    // Both names are sanitised from different keys: collisions are allocated apart, not merged (HG-6).
    expect(text).toContain("JS$a_b_2");
  });
});

describe("F2: statics and enum members (PLN-007)", () => {
  test("PLN-007's trigger: a static or enum key that is not an identifier is read from the owner's object", async () => {
    const text = await dart(`export declare enum E { "light-blue" = 1, 16 = 2 }\nexport declare class C { static "light-blue": number }`);
    expect(text).toContain('@JS("E")\nexternal Object get _E$object;');
    expect(text).toContain('num get E_JS$light_blue => getProperty<num>(_E$object, "light-blue");');
    expect(text).toContain('num get E_JS$16 => getProperty<num>(_E$object, "16");');
    expect(text).toContain('@JS("C")\nexternal Object get _C$object;');
    expect(text).toContain('num get C_JS$light_blue => getProperty<num>(_C$object, "light-blue");');
    expect(text).toContain('set C_JS$light_blue(num value) => setProperty(_C$object, "light-blue", value);');
    expect(text).not.toContain('@JS("E.light-blue")');
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("every static and enum form: property, readonly, accessors, method; the Dart names are the same", async () => {
    const text = await dart(
      [
        `export declare class C {`,
        `  static "a.b": number;`,
        `  static readonly "r-o": string;`,
        `  static 16: string;`,
        `  static "q${BS}"t"(x: number): string;`,
        `  static get "g-h"(): number;`,
        `  static set "g-h"(v: number);`,
        `  static "list.x": string[];`,
        `  static ok: number;`,
        `  static "foo": number;`,
        `}`,
      ].join("\n"),
    );
    expect(text).toContain('num get C_JS$a_b => getProperty<num>(_C$object, "a.b");');
    expect(text).toContain('String get C_JS$r_o => getProperty<String>(_C$object, "r-o");');
    expect(text).not.toContain("set C_JS$r_o");
    expect(text).toContain('String get C_JS$16 => getProperty<String>(_C$object, "16");');
    expect(text).toContain('String C_JS$q_t(num x) => callMethod<String>(_C$object, "q\\"t", [x]);');
    expect(text).toContain('num get C_JS$g_h => getProperty<num>(_C$object, "g-h");');
    expect(text).toContain('set C_JS$g_h(num v) => setProperty(_C$object, "g-h", v);');
    expect(text).toContain('List<String> get C_JS$list_x => List<String>.from(getProperty<List<dynamic>>(_C$object, "list.x"));');
    // What dart2js compiles as a path keeps its annotation: a plain name in the class body, a quoted identifier top-level.
    expect(text).toContain("  external static num get ok;");
    expect(text).toContain('@JS("C.foo")\nexternal num get C_JS$foo;');
    // The owner's object is declared once.
    expect(text.split("get _C$object;").length - 1).toBe(1);
    expect(invalidJsSegments(text)).toEqual([]);
  });

  test("a generic class's statics cannot use its type parameters", async () => {
    const text = await dart(`export declare class G<T> { static "a.b": T; static "m-n"(x: T): void }`);
    expect(text).toContain('dynamic get G_JS$a_b => getProperty<dynamic>(_G$object, "a.b");');
    expect(text).toContain('void G_JS$m_n(dynamic x) => callMethod<void>(_G$object, "m-n", [x]);');
  });

  test("a string enum and a const enum: the object is read for the first, nothing is read for the second", async () => {
    const text = await dart(
      `export declare enum S { "a.b" = "x", plain = "y" }\nexport declare const enum K { "a.b" = 1, "light-blue" = 2 }`,
    );
    expect(text).toContain('String get S_JS$a_b => getProperty<String>(_S$object, "a.b");');
    expect(text).toContain("  external static String get plain;");
    // A const enum has no JavaScript object: its members are Dart constants, whatever they are called.
    expect(text).toContain("static const num JS$a_b = 1;");
    expect(text).not.toContain("_K$object");
  });

  test("under --js-root the owner's object is the rooted, routed path", async () => {
    await withTestProgram(
      { "m.d.ts": `export declare class C { static "light-blue": number }\nexport declare enum E { "a.b" = 1 }\nexport declare namespace N { class In { static 16: string } }\n` },
      { jsRoot: "Root" },
      ({ dart: output }) => {
        const text = output.get("m.d.ts")!;
        expect(text).toContain('@JS("Root.C")\nexternal Object get _C$object;');
        expect(text).toContain('@JS("Root.E")\nexternal Object get _E$object;');
        expect(text).toContain('@JS("Root.N.In")\nexternal Object get _In$object;');
        expect(text).toContain('getProperty<num>(_C$object, "light-blue")');
        expect(invalidJsSegments(text)).toEqual([]);
      },
    );
  });

  test("an owner exported under a name that is not an identifier is read from the longest valid prefix", async () => {
    const source = [`declare class D { static "k-l": number }`, `export { D as "d-alias" };`, ""].join("\n");
    await withTestProgram({ "m.d.ts": source }, { jsRoot: "Root" }, ({ dart: output }) => {
      const text = output.get("m.d.ts")!;
      expect(text).toContain('@JS("Root")\nexternal Object get _D$object$root;');
      expect(text).toContain('Object get _D$object => getProperty<Object>(_D$object$root, "d-alias");');
      expect(text).toContain('num get D_JS$k_l => getProperty<num>(_D$object, "k-l");');
    });
    // Without a root nothing is routed: the class binds its own name.
    await withTestProgram({ "m.d.ts": source }, {}, ({ dart: output }) => {
      expect(output.get("m.d.ts")!).toContain('@JS("D")\nexternal Object get _D$object;');
    });
    // A root that is not itself an identifier: nothing of the path is a valid `@JS` binding, so it starts from `globalThis`.
    await withTestProgram({ "m.d.ts": `export declare class C { static "k-l": number }\n` }, { jsRoot: "my-root" }, ({ dart: output }) => {
      expect(output.get("m.d.ts")!).toContain(
        'Object get _C$object => getProperty<Object>(getProperty<Object>(globalThis, "my-root"), "C");',
      );
    });
  });

  test("a static that collides with an inherited instance member is a top-level accessor on the same rules", async () => {
    const text = await dart(
      [
        `export declare class Base { m(): void; "light-blue"(): void }`,
        `export declare class Child extends Base { static m: number; static "light-blue": number }`,
      ].join("\n"),
    );
    // `m` is a path segment: its annotated top-level binding is unchanged. `light-blue` is not: it is read.
    expect(text).toContain('@JS("Child.m")\nexternal num get Child_m;');
    expect(text).toContain('num get Child_JS$light_blue => getProperty<num>(_Child$object, "light-blue");');
  });

  test("the accessors are public names of the library: a barrel hides the ones two files supply", async () => {
    await withTestProgram(
      {
        "a.d.ts": `export declare enum E { "light-blue" = 1 }\n`,
        "b.d.ts": `export declare enum E { "light-blue" = 2 }\n`,
        "index.d.ts": `export * from "./a";\nexport * from "./b";\n`,
      },
      { inputs: ["a.d.ts", "b.d.ts", "index.d.ts"] },
      ({ dart: output }) => {
        const index = output.get("index.d.ts")!;
        expect(index).toContain("export 'a.dart' hide E, E_JS$light_blue;");
        expect(index).toContain("export 'b.dart' hide E, E_JS$light_blue;");
      },
    );
  });
});

describe("existing output does not change (HD-26: keys package:js can express keep their annotation)", () => {
  test("identifier keys, quoted identifiers and hyphenated instance keys are annotated as before", async () => {
    const text = await dart(
      `export interface I { plain: number; "quoted": number; "a-b": number }\nexport declare class C { static plain: number; static "quoted": number; "x-y"(): void }\nexport declare enum E { A = 1, "B" = 2 }\nexport declare const i: I;`,
    );
    expect(text).not.toContain("js_util");
    expect(text).not.toContain("$object");
    expect(text).toContain('@JS("a-b")');
    expect(text).toContain('@JS("C.quoted")\nexternal num get C_JS$quoted;');
    expect(text).toContain('@JS("E.B")\nexternal num get E_JS$B;');
  });
});

describe("every generated @JS string is one package:js and dart2js read as written", () => {
  test("the hostile fixture binds no member key as a path and no path through a non-identifier", async () => {
    await withTestProgram(hostileFiles(), {}, ({ dart: output }) => {
      expect(output.size).toBeGreaterThan(8);
      for (const [file, text] of output) expect(invalidJsSegments(text), file).toEqual([]);
    });
  });

  test("under --js-root the same holds everywhere: no `@JS` string holds a non-identifier segment, routes included (HD-27)", async () => {
    await withTestProgram(hostileFiles(), { jsRoot: "Root" }, ({ dart: output }) => {
      for (const [file, text] of output) expect(invalidJsSegments(text), file).toEqual([]);
      // Not vacuous: the fixture exports a function and a value under names that are not identifiers, which
      // used to bind `@JS("Root.<alias>")` and now read the key from `Root` through js_util.
      const main = output.get("main.d.ts")!;
      expect(main).toContain('num get exportedValue => getProperty<num>(_exportedValue$object, "simple-alias");');
      expect(main).toMatch(/void exported\(\) => callMethod<void>\(_exported\$object, "alias/);
      expect(main).not.toMatch(/@JS\("Root\.(?:simple-)?alias/);
    });
  });
});
