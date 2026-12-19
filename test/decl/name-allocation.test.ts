import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { anonymousStem } from "../../src/engine/parser/type/typeLiterals";
import { signatureParameterNames } from "../../src/engine/emitter/packagejs/declarations";
import { IRParameter } from "../../src/ir/signature";
import { TypeKind } from "../../src/ir/type";

/**
 * HG-6: every Dart name the generator writes is allocated against every other
 * name in its scope, including the ones Dart declares itself. Each finding's
 * trigger is here as text; `pnpm test:dart` analyzes the same shapes
 * (`def_files/synthetic/names/`) and runs them under dart2js.
 */

const dart = async (source: string, diagnostics: readonly string[] = []) => {
  const result = await Transpiler.transpileFromString(source, { fileName: "/lib.d.ts" });
  // Backend diagnostics are errors too (`I-02`): a case that expects some names their codes.
  expect(result.errors.map((error) => error.code)).toEqual(diagnostics);
  return result.content;
};

/** The Dart lines of the output, without comments or blank lines. */
const code = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("//"));

describe("CA-04: Object member names", () => {
  test("an interface member named like an Object member is bound under JS$ through the extension", async () => {
    const text = await dart(
      "export interface Big { toString(base: number): string; hashCode: string; runtimeType: number; noSuchMethod(x: number): void; }",
    );
    const lines = code(text);
    expect(lines).toContain('@JS("toString")');
    expect(lines).toContain("external String JS$toString(num base);");
    expect(lines).toContain("external String get JS$hashCode;");
    expect(lines).toContain("external num get JS$runtimeType;");
    expect(lines).toContain("external void JS$noSuchMethod(num x);");
    expect(text).not.toMatch(/ (toString|hashCode|runtimeType|noSuchMethod)\b[(;]/);
  });

  test("a valid toString override keeps its name; a required parameter or a nullable return does not", async () => {
    const text = await dart(
      [
        "export declare class Ok { toString(radix?: number): string }",
        "export declare class Rest { toString(...parts: number[]): string }",
        "export declare class Required { toString(radix: number): string }",
        "export declare class Nullable { toString(): string | null }",
        "export declare class Generic { toString<T>(): string }",
        "export declare class Field { toString: string }",
      ].join("\n"),
    );
    const lines = code(text);
    expect(lines).toContain("external String toString([num radix]);");
    expect(lines.some((line) => line.startsWith("external String toString([num parts1"))).toBe(true);
    expect(lines).toContain("external String JS$toString(num radix);");
    expect(lines.filter((line) => line.includes("JS$toString")).length).toBe(4 + 1);
  });

  test("static members and enum members named like Object members leave the class", async () => {
    const lines = code(
      await dart(
        [
          "export declare class S { static toString(): string; static hashCode: number }",
          "export declare enum E { toString, hashCode, A }",
          "export declare const enum C { hashCode = 2 }",
        ].join("\n"),
      ),
    );
    expect(lines).toContain("external String S_JS$toString();");
    expect(lines).toContain("external num get S_JS$hashCode;");
    expect(lines).toContain('@JS("E.toString")');
    expect(lines).toContain("external num get E_JS$toString;");
    expect(lines).toContain("external static num get A;");
    expect(lines).toContain("static const num JS$hashCode = 2;");
  });

  test("an augmentation of a platform type still reports the member instead (HD-23)", async () => {
    const text = await dart("interface String { hashCode: number }", ["AUGMENTATION_MEMBER_UNSUPPORTED"]);
    expect(text).not.toContain("JS$hashCode");
  });
});

describe("CA-05: members named like their owner", () => {
  test("instance, static and enum members", async () => {
    const lines = code(
      await dart(
        [
          "export interface Item { Item: number }",
          "export declare class Node2 { Node2(): void; static Node2: number }",
          "export declare enum Mode { Mode, Other }",
        ].join("\n"),
      ),
    );
    expect(lines).toContain('@JS("Item")');
    expect(lines).toContain("external num get JS$Item;");
    expect(lines).toContain("external num get Node2_JS$Node2;");
    expect(lines).toContain("external void JS$Node2_2();");
    expect(lines).toContain("external num get Mode_JS$Mode;");
    expect(lines).not.toContain("external num get Item;");
    expect(lines).not.toContain("external void Node2();");
    expect(lines).not.toContain("external static num get Mode;");
  });
});

describe("PLN-012: a method named call", () => {
  test("is bound through the extension; a call signature keeps call", async () => {
    const lines = code(
      await dart(
        [
          "export interface Caller { call(x: number): number }",
          "export declare class Holder { call(x: number): number; static call(): void }",
          "export interface Both { (x: string): string; call(x: number): number }",
        ].join("\n"),
      ),
    );
    expect(lines.filter((line) => line === "external num JS$call(num x);").length).toBe(3);
    expect(lines).toContain("external static void call();");
    expect(lines).toContain("external String call(String x);");
  });
});

describe("PLN-008: names that decode to one key", () => {
  test("two spellings of one key are one member, the first kept", async () => {
    const lines = code(
      await dart('export interface K { a\\u0062: number; "ab": string; 1e3: number; 1_000: string; "a-b": number; "a_b": number }'),
    );
    expect(lines.filter((line) => line.includes("get ab") || line.includes("get JS$ab")).length).toBe(1);
    expect(lines).toContain("external num get ab;");
    expect(lines.filter((line) => line === '@JS("1000")').length).toBe(2);
    expect(lines).toContain("external num get JS$1e3;");
    // Distinct keys keep distinct names.
    expect(lines).toContain("external num get JS$a_b;");
    expect(lines).toContain("external num get JS$a_b_2;");
  });

  test("accessors and merged declarations collapse by key too", async () => {
    const lines = code(
      await dart(
        [
          'export declare class C { get "v"(): number; get v(): number; set v(x: number); }',
          'export interface M { "m": number }',
          "export interface M { m: number }",
        ].join("\n"),
      ),
    );
    expect(lines.filter((line) => line.endsWith("get v;") || line.endsWith("get JS$v;")).length).toBe(1);
    expect(lines.filter((line) => line.endsWith("get m;") || line.endsWith("get JS$m;")).length).toBe(1);
    // One key, one JavaScript name: the setter binds "v", not the getter's quoted spelling.
    expect(lines.filter((line) => line === '@JS("v")').length).toBe(2);
    expect(lines.some((line) => line.includes('\\"v\\"'))).toBe(false);
    // The two declarations of M still merge into one class.
    expect(lines.some((line) => line.startsWith("abstract class M_2"))).toBe(false);
  });
});

describe("DAR-005: parameter names after expansion", () => {
  test("joined destructuring names are legal and allocated against the written names", async () => {
    const lines = code(
      await dart(
        [
          "export declare function one({switch: s}: {switch: number}, p_d: number): number;",
          "export declare function two({p, d}: {p: number, d: number}, p_d: number): number;",
          "export declare function three(args1: number, ...args: number[]): number;",
        ].join("\n"),
      ),
    );
    expect(lines.find((line) => line.includes(" one("))).toMatch(/ JS\$switch, num p_d\);$/);
    expect(lines.find((line) => line.includes(" two("))).toMatch(/ p_d_, num p_d\);$/);
    expect(lines).toContain("external num three(num args1, [num args_1, num args_2, num args_3, num args_4, num args_5]);");
  });

  test("signatureParameterNames gives every expansion a distinct name", () => {
    const parameter = (name: string, extra: Partial<IRParameter> = {}): IRParameter =>
      ({
        name,
        type: { kind: TypeKind.Number, name: "number", isNullable: false },
        isOptional: false,
        isRest: false,
        ...extra,
      }) as IRParameter;
    const names = signatureParameterNames([
      parameter("__0", { bindingPattern: { kind: "object", text: "{ a, b }" } }),
      parameter("a_b"),
      parameter("a_b1"),
      parameter("a_b", { isRest: true }),
    ]);
    expect(names).toEqual([
      ["a_b_"],
      ["a_b"],
      ["a_b1"],
      ["a_b_1", "a_b_2", "a_b_3", "a_b_4", "a_b_5"],
    ]);
    const flat = names.flat();
    expect(new Set(flat).size).toBe(flat.length);
  });
});

describe("DAR-006 and PLN-005: override signatures", () => {
  test("arity correction through two inheritance levels", async () => {
    const lines = code(
      await dart(
        [
          "export declare class Base { f(x: number, y: string): number }",
          "export declare class Mid extends Base { f(x: number): number }",
          "export declare class Leaf extends Mid { f(): number }",
        ].join("\n"),
      ),
    );
    expect(lines).toContain("external num f(covariant num x, [covariant String y]);");
    expect(lines).toContain("external num f([covariant num x, covariant String y]);");
  });

  test("an override takes the overridden method's type parameters", async () => {
    const lines = code(
      await dart(
        [
          "export declare class G { id<T>(x: T): T }",
          "export declare class H extends G { id(x: string): string }",
          "export declare class P { f(x: number): number }",
          "export declare class Q extends P { f<U extends number>(x: U): U }",
        ].join("\n"),
      ),
    );
    expect(lines).toContain("external T id<T>(covariant T x);");
    expect(lines).toContain("external num f(covariant num x);");
  });
});

describe("DAR-007: hoisted statics reserve their names", () => {
  test("a free function named like a hoisted static is renamed, not the static", async () => {
    const lines = code(
      await dart(
        [
          "export declare class Base { foo(): void }",
          "export declare class Child extends Base { static foo(): void }",
          "export declare function Child_foo(): void;",
        ].join("\n"),
      ),
    );
    expect(lines).toContain('@JS("Child.foo")');
    expect(lines).toContain("external void Child_foo();");
    expect(lines).toContain('@JS("Child_foo")');
    expect(lines).toContain("external void Child_foo_2();");
  });
});

describe("DAR-008: minted aliases follow allocation", () => {
  test("a use site names the alias's allocated name", async () => {
    const text = await dart(
      "export interface KeyOfFoo {}\nexport interface FooExtension { x: number }\nexport declare const x: keyof FooExtension;",
    );
    expect(text).toContain("external KeyOfFooExtension_2 get x;");
    expect(text).toContain("typedef KeyOfFooExtension_2 = dynamic;");
  });
});

describe("CA-25: hoisted literal names are injective", () => {
  test("A and A$ get two types", async () => {
    const text = await dart("export interface A { x: { p: string } }\nexport interface A$ { x: { q: number } }");
    expect(text).toContain("abstract class Anon_A_property_0_x {");
    expect(text).toMatch(/abstract class Anon_A_property_0_x\$[0-9a-f]{8} \{/);
    expect(text).toContain("external factory Anon_A_property_0_x({required String p});");
  });

  test("anonymousStem keeps readable stems and tags every lossy one", () => {
    expect(anonymousStem("A|property_0_x")).toBe("A_property_0_x");
    expect(anonymousStem("withInline|overload_0|param_0_options|property_1_nested")).toBe(
      "withInline_overload_0_param_0_options_property_1_nested",
    );
    const lossy = [
      "A$|property_0_x",
      'ns|"mod"|A|property_0_x',
      "A_property_0_x|property_0_y",
      "A|property_0_x_property_0_y",
      "f|overload_0|param_0_{p,d}",
    ];
    for (const scope of lossy) expect(anonymousStem(scope)).toMatch(/\$[0-9a-f]{8}$/);
    const stems = [...lossy, "A|property_0_x"].map(anonymousStem);
    expect(new Set(stems).size).toBe(stems.length);
  });
});

describe("PLN-010: private constructor over a superclass that takes arguments", () => {
  test("a private external constructor replaces the implicit one", async () => {
    const lines = code(
      await dart(
        [
          "export declare class P { constructor(x: number) }",
          "export declare class Q extends P { private constructor() }",
          "export declare class P2 { constructor(x?: number) }",
          "export declare class Q2 extends P2 { private constructor() }",
        ].join("\n"),
      ),
    );
    expect(lines).toContain("external Q._();");
    expect(lines).toContain("abstract class Q2 extends P2 {}");
  });
});
