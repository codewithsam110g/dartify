import * as ts from "ts-morph";
import { describe, expect, test } from "vitest";
import { IRInterface } from "../../src/ir/interface";
import { IRDeclarationUnion } from "../../src/ir/declaration";
import { TypeKind } from "../../src/ir/type";
import { ParseContext } from "../../src/engine/parser/context";
import { parseType } from "../../src/engine/parser/type/type";
import {
  freeTypeParameters,
  thisTypeParameters,
} from "../../src/engine/parser/type/typeScope";
import { createStatementNode } from "../test-helper";

/**
 * What a hoisted object type closes over and what `this` stands for (`DAR-011`,
 * `CA-26`): read from the syntax tree, with the declaration each name resolves
 * to. The emitted Dart is in test/decl/generic-environments.test.ts.
 */

const names = (parameters: readonly ts.TypeParameterDeclaration[]) =>
  parameters.map((parameter) => parameter.getName());

/** The first type literal in `source`, however deeply it is written. */
function literalIn(source: string): ts.TypeLiteralNode {
  const statement = createStatementNode(source);
  return statement.getFirstDescendantByKindOrThrow(ts.SyntaxKind.TypeLiteral);
}

describe("freeTypeParameters", () => {
  test("the parameters a literal uses that are declared outside it", () => {
    expect(names(freeTypeParameters(literalIn("declare function f<T, U>(x: { a: T }): void;")))).toEqual(["T"]);
    expect(names(freeTypeParameters(literalIn("declare function f(x: { a: number }): void;")))).toEqual([]);
  });

  test("source order: the class's parameter before the method's", () => {
    const literal = literalIn("declare class C<K, T> { m<U>(x: { u: U; t: T; k: K }): void }");
    expect(names(freeTypeParameters(literal))).toEqual(["K", "T", "U"]);
  });

  test("a parameter the literal declares itself is not free", () => {
    const literal = literalIn("declare function f<V>(x: { m<V>(v: V): V }): void;");
    // The literal's own `V` hides the function's: nothing outside is used.
    expect(names(freeTypeParameters(literal))).toEqual([]);
  });

  test("a parameter only a nested literal mentions is free in the outer one", () => {
    const outer = createStatementNode("declare function f<T>(x: { inner: { v: T } }): void;")
      .getFirstDescendantByKindOrThrow(ts.SyntaxKind.TypeLiteral);
    expect(names(freeTypeParameters(outer))).toEqual(["T"]);
  });

  test("this stands for the owner's parameters, and for none when one is hidden", () => {
    const own = literalIn("declare class C<T, K> { m(): { self: this } }");
    expect(names(freeTypeParameters(own))).toEqual(["T", "K"]);
    const hidden = literalIn("declare class C<T, K> { m<K>(): { self: this } }");
    expect(names(freeTypeParameters(hidden))).toEqual([]);
  });

  test("a qualified name is a namespace member, never a type parameter", () => {
    const literal = literalIn("declare function f<T>(x: { a: ns.T }): void; declare namespace ns { type T = string }");
    expect(names(freeTypeParameters(literal))).toEqual([]);
  });
});

describe("thisTypeParameters", () => {
  const thisIn = (source: string) =>
    createStatementNode(source).getFirstDescendantByKindOrThrow(ts.SyntaxKind.ThisType);

  test("the owner's type parameters, in order", () => {
    expect(names(thisTypeParameters(thisIn("declare class C<A, B> { m(): this }")))).toEqual(["A", "B"]);
    expect(names(thisTypeParameters(thisIn("interface I<A> { m(): this }")))).toEqual(["A"]);
    expect(thisTypeParameters(thisIn("declare class C { m(): this }"))).toEqual([]);
  });

  test("none when a signature in between declares one of the same name", () => {
    expect(thisTypeParameters(thisIn("declare class C<A, B> { m<B>(): this }"))).toEqual([]);
    expect(names(thisTypeParameters(thisIn("declare class C<A, B> { m<X>(): this }")))).toEqual(["A", "B"]);
  });
});

/** Parses the first literal of `source` with the hoisted declarations captured. */
function hoist(source: string): { type: ReturnType<typeof parseType>; hoisted: Map<string, IRDeclarationUnion> } {
  const hoisted = new Map<string, IRDeclarationUnion>();
  const context = new ParseContext("/virtual.d.ts::scope", (fqn, declaration) => {
    hoisted.set(fqn, declaration);
  });
  return { type: parseType(literalIn(source), 0, context), hoisted };
}

describe("handleTypeLiterals closes over the free type parameters", () => {
  test("the hoisted declaration is generic over them and the use passes them on", () => {
    const { type, hoisted } = hoist("declare function f<T, U extends string>(x: { a: T; b: U; n: number }): void;");
    const declaration = [...hoisted.values()][0] as IRInterface;
    expect(declaration.typeParams.map((parameter) => parameter.name)).toEqual(["T", "U"]);
    // A bound is carried, so the declaration's own uses satisfy the bounds of the types they name.
    expect(declaration.typeParams[0].constraint).toBeUndefined();
    expect(declaration.typeParams[1].constraint?.kind).toBe(TypeKind.String);
    expect(type.kind).toBe(TypeKind.TypeReference);
    expect(type.genericArgs?.map((arg) => [arg.kind, arg.name, arg.reference])).toEqual([
      [TypeKind.TypeReference, "T", undefined],
      [TypeKind.TypeReference, "U", undefined],
    ]);
  });

  test("a literal using no type parameter is as plain as it was", () => {
    const { type, hoisted } = hoist("declare function f<T>(x: { a: number }): void;");
    expect((hoisted.values().next().value as IRInterface).typeParams).toEqual([]);
    expect(type.genericArgs).toEqual([]);
  });

  test("a parameter only an unrepresentable construct mentions is left out", () => {
    const { type, hoisted } = hoist("declare function f<T>(x: { k: keyof T; v: number }): void;");
    expect((hoisted.values().next().value as IRInterface).typeParams).toEqual([]);
    expect(type.genericArgs).toEqual([]);
  });

  test("a bound that holds a literal is not parsed again: no second hoisting, no endless F-bound", () => {
    const { hoisted } = hoist("interface I<T extends { next: T }> { n: { v: T } }");
    // The literal in the bound is the first one; the property's literal is the second.
    expect(hoisted.size).toBe(1);
    const declaration = [...hoisted.values()][0] as IRInterface;
    expect(declaration.typeParams.map((parameter) => parameter.name)).toEqual(["T"]);
    expect(declaration.typeParams[0].constraint).toBeUndefined();
  });

  test("a bound that names another parameter brings it along, transitively", () => {
    const { type, hoisted } = hoist("declare function f<A, B extends A[], C extends B, D>(x: { c: C }): void;");
    const declaration = [...hoisted.values()][0] as IRInterface;
    expect(declaration.typeParams.map((parameter) => parameter.name)).toEqual(["A", "B", "C"]);
    expect(type.genericArgs?.map((arg) => arg.name)).toEqual(["A", "B", "C"]);
  });

  test("a nested literal passes the outer's parameters on", () => {
    const { hoisted } = hoist("declare function f<T>(x: { outer: { inner: T } }): void;");
    // Registered inner first: it is parsed while the outer's members are.
    const declared = [...hoisted.values()] as IRInterface[];
    expect(declared).toHaveLength(2);
    expect(declared.map((declaration) => declaration.typeParams.map((parameter) => parameter.name))).toEqual([
      ["T"],
      ["T"],
    ]);
    const outer = declared[1];
    expect(outer.properties[0].type.genericArgs?.map((arg) => arg.name)).toEqual(["T"]);
  });
});
