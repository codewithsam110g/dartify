import { describe, expect, test } from "vitest";
import { TypeKind } from "../../src/ir/type";
import { parseType } from "../../src/engine/parser/type/type";
import { Transpiler } from "../../src/transpiler";
import { createTypeNodeInContext } from "../test-helper";

/**
 * `asserts x is T`, `asserts x` and `asserts this is T` return `undefined` when
 * they hold and throw when they do not (`DAR-015`); a type guard (`x is T`,
 * `this is T`) returns a boolean. Calling an assertion a `bool` hands callers a
 * value JavaScript never returns, through a non-nullable type.
 */

const dart = async (source: string) => {
  const result = await Transpiler.transpileFromString(source, { fileName: "/lib.d.ts" });
  expect(result.errors).toEqual([]);
  return result.content;
};

describe("assertion signatures are void, type guards stay bool (DAR-015)", () => {
  test("the audit's trigger", async () => {
    const text = await dart("export declare function assert(x: unknown): asserts x is string;");
    // `assert` is a Dart reserved word, so the name is renamed; the return type is the point.
    expect(text).toContain("external void JS$assert(dynamic x);");
    expect(text).not.toContain("bool");
  });

  test.each([
    ["asserts x is T", "declare function f(x: unknown): asserts x is string;", "external void f(dynamic x);"],
    ["asserts x", "declare function f(x: unknown): asserts x;", "external void f(dynamic x);"],
    ["x is T", "declare function f(x: unknown): x is string;", "external bool f(dynamic x);"],
  ])("a function: %s", async (_form, source, expected) => {
    expect(await dart(source)).toContain(expected);
  });

  test("methods of classes and interfaces, every form", async () => {
    const text = await dart(
      [
        "export declare class C {",
        "  check(x: unknown): asserts x is string;",
        "  ensure(x: unknown): asserts x;",
        "  guard(x: unknown): x is string;",
        "  isThing(): this is C;",
        "  mustBeThing(): asserts this is C;",
        "  static verify(x: unknown): asserts x is number;",
        "}",
        "export interface I {",
        "  check(x: unknown): asserts x is string;",
        "  isThing(): this is I;",
        "  mustBeThing(): asserts this is I;",
        "}",
      ].join("\n"),
    );
    expect(text).toContain("external void check(dynamic x);");
    expect(text).toContain("external void ensure(dynamic x);");
    expect(text).toContain("external bool guard(dynamic x);");
    expect(text).toContain("external bool isThing();");
    expect(text).toContain("external void mustBeThing();");
    expect(text).toContain("external static void verify(dynamic x);");
    // Both classes bind a `check`, and the interface's methods are void/bool the same way.
    expect(text.match(/external void check\(dynamic x\);/g)).toHaveLength(2);
    expect(text.match(/external void mustBeThing\(\);/g)).toHaveLength(2);
    expect(text.match(/external bool isThing\(\);/g)).toHaveLength(2);
  });

  test("function types, call signatures and type literals", async () => {
    const text = await dart(
      [
        "export type Assert = (x: unknown) => asserts x is string;",
        "export type Guard = (x: unknown) => x is string;",
        "export declare function take(check: (x: unknown) => asserts x, guard: (x: unknown) => x is number): void;",
        "export interface Callable { (x: unknown): asserts x is string; named: (x: unknown) => asserts x }",
        "export declare const literal: { run(x: unknown): asserts x is string; test(x: unknown): x is string };",
      ].join("\n"),
    );
    expect(text).toContain("typedef Assert = void Function(dynamic x);");
    expect(text).toContain("typedef Guard = bool Function(dynamic x);");
    expect(text).toContain("external void take(void Function(dynamic) check, bool Function(dynamic) guard);");
    // `Callable` has a member next to its call signature, so it is a class with `call`.
    expect(text).toContain("external void call(dynamic x);");
    expect(text).toMatch(/external void Function\(dynamic\) get named;/);
    expect(text).toMatch(/external void run\(dynamic x\);/);
    expect(text).toMatch(/external bool test\(dynamic x\);/);
  });

  test("overloads: each signature keeps its own return type", async () => {
    const text = await dart(
      [
        "export declare function check(x: string): asserts x is string;",
        "export declare function check(x: number): x is number;",
        "export declare function check(x: boolean): asserts x;",
        "export declare class Checker {",
        "  run(x: string): asserts x is string;",
        "  run(x: number): x is number;",
        "}",
      ].join("\n"),
    );
    expect(text).toContain("external void check_1(String x);");
    expect(text).toContain("external bool check_2(num x);");
    expect(text).toContain("external void check_3(bool x);");
    expect(text).toContain("external void run_1(String x);");
    expect(text).toContain("external bool run_2(num x);");
  });

  test("a call signature next to members becomes `call`", async () => {
    const text = await dart(
      "export interface Asserter { (x: unknown): asserts x is string; label: string }",
    );
    expect(text).toContain("external void call(dynamic x);");
  });

  test("the IR says void for an assertion and boolean for a guard, and keeps the narrowing text", () => {
    const parse = (predicate: string) =>
      parseType(createTypeNodeInContext("declare const x: unknown;", `(x: unknown) => ${predicate}`)).returnType!;
    const asserting = parse("asserts x is string");
    expect(asserting.kind).toBe(TypeKind.Void);
    expect(asserting.originalText).toBe("asserts x is string");
    expect(parse("asserts x").kind).toBe(TypeKind.Void);
    const guard = parse("x is string");
    expect(guard.kind).toBe(TypeKind.Boolean);
    expect(guard.originalText).toBe("x is string");
  });
});
