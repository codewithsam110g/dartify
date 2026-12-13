import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { reportRun } from "../../src/reporting/run";
import { Transpiler } from "../../src/transpiler";
import { withTestProgram } from "../linker/test-program";

/**
 * A generic construct signature (HD-25): a Dart constructor cannot be generic, so
 * the signature's own type parameters stand for the class's through the return
 * type, and the ones that cannot are a named, documented typedef with a counted
 * diagnostic. The analyzer's verdict on the same inputs, positive and negative, is
 * the Dart gate (`def_files/synthetic/generics/constructors*.d.ts`).
 */

/** A one-file program: the Dart text and the backend diagnostics, `[code] message`. */
async function program(source: string): Promise<{ text: string; diagnostics: string[] }> {
  let out = { text: "", diagnostics: [] as string[] };
  await withTestProgram({ "lib.d.ts": source }, {}, ({ dart, diagnostics }) => {
    out = { text: dart.get("lib.d.ts")!, diagnostics };
  });
  return out;
}

/** The declaration starting at `header`, up to and including its closing brace. */
function declarationOf(text: string, header: RegExp): string {
  const start = text.search(header);
  expect(start, `no declaration matching ${header}`).toBeGreaterThanOrEqual(0);
  const open = text.indexOf("{", start);
  if (text[open + 1] === "}") return text.slice(start, open + 2);
  const end = text.indexOf("\n}", start);
  return text.slice(start, end + 2);
}

const DEGRADED = "CONSTRUCTOR_TYPE_PARAMETER_DEGRADED";

function expectNoUnresolvedParameters(text: string): void {
  expect(text).not.toContain("Unresolved TypeScript reference");
  expect(text).not.toMatch(/^typedef [A-Z]\w? = dynamic;/m);
}

describe("a construct signature's type parameters map to the class's through the return type", () => {
  test("the trigger: new <U>(x: U): Foo<U> is Foo(T x)", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Foo<T> { v: T }",
        "export declare var Foo: { new <U>(x: U): Foo<U> };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Foo</)).toContain("external Foo(T x);");
    expect(diagnostics).toEqual([]);
    expectNoUnresolvedParameters(text);
  });

  test("two class parameters, swapped: Foo<V, U> puts the first argument at the second position", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Pair<A, B> { a: A; b: B }",
        "export declare var Pair: { new <U, V>(a: U, b: V): Pair<V, U> };",
      ].join("\n"),
    );
    // `U` is the return type's second argument, so it is the class's `B`; `V` is its `A`.
    expect(declarationOf(text, /class Pair</)).toContain("external Pair(B a, A b);");
    expect(diagnostics).toEqual([]);
  });

  test("a parameter that appears twice stands for the first position", async () => {
    const { text } = await program(
      [
        "export interface Twice<A, B> { a: A; b: B }",
        "export declare var Twice: { new <U>(a: U, b: U): Twice<U, U> };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Twice</)).toContain("external Twice(A a, A b);");
  });

  test("the class's own bound governs: nothing of the signature's bound is written", async () => {
    const { text } = await program(
      [
        "export interface Shape { id: number }",
        "export interface Bnd<T extends Shape> { v: T }",
        "export declare var Bnd: { new <U extends Shape>(x: U): Bnd<U> };",
      ].join("\n"),
    );
    const bnd = declarationOf(text, /class Bnd</);
    expect(bnd).toContain("class Bnd<T extends Shape> {");
    expect(bnd).toContain("external Bnd(T x);");
  });

  test("overloads: plain and generic signatures, each in its own environment", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Mixed<T> { v: T }",
        "export declare var Mixed: {",
        "  new (): Mixed<string>;",
        "  new <U>(x: U): Mixed<U>;",
        "  new <U, V>(x: U, y: V): Mixed<U>;",
        "};",
      ].join("\n"),
    );
    const mixed = declarationOf(text, /class Mixed</);
    expect(mixed).toContain("external Mixed();");
    expect(mixed).toContain("external factory Mixed.overload2(T x);");
    // `U` is fixed, `V` is in no argument of the return type.
    expect(mixed).toContain("external factory Mixed.overload3(T x, MixedConstructorV y);");
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatch(new RegExp(`^\\[${DEGRADED}\\] Mixed: type parameter V of a construct signature`));
  });

  test("a default type argument of the class: only the written positions are fixed", async () => {
    const { text } = await program(
      [
        "export interface Defaulted<T, S = T> { v: T }",
        "export declare var Defaulted: { new <U>(x: U): Defaulted<U> };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Defaulted</)).toContain("external Defaulted(T x);");
  });

  test("a plain construct signature is as it was", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Plain<T> { v: T }",
        "export declare var Plain: { new (x: number): Plain<number> };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Plain</)).toContain("external Plain(num x);");
    expect(diagnostics).toEqual([]);
  });

  test("an interface that is its own constructor type, with a value of statics", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Maker<T> { new <U>(x: U): Maker<U>; new <U, V>(x: U, y: V): Maker<U>; v: T }",
        "export declare var Maker: { version: string };",
      ].join("\n"),
    );
    const maker = declarationOf(text, /abstract class Maker</);
    expect(maker).toContain("external factory Maker(T x);");
    expect(maker).toContain("external factory Maker.overload2(T x, MakerConstructorV y);");
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toContain("Maker: type parameter V");
  });
});

describe("a parameter the return type does not fix is a named, documented typedef with a counted diagnostic", () => {
  test("only nested in an argument: Foo<U[]>", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Nest<T> { v: T }",
        "export declare var Nest: { new <U>(x: U): Nest<U[]> };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Nest</)).toContain("external Nest(NestConstructorU x);");
    expect(text).toContain(
      "/// Type parameter `U` of a TypeScript construct signature of `Nest`: a Dart constructor cannot declare type parameters, and the signature's return type does not tie it to one of the class's.\ntypedef NestConstructorU = dynamic;",
    );
    expectNoUnresolvedParameters(text);
    expect(diagnostics).toEqual([
      `[${DEGRADED}] Nest: type parameter U of a construct signature cannot be mapped to a type parameter of Nest (it must be a whole type argument of the return type Nest<…>); Dart constructors cannot be generic, so it is a documented typedef for dynamic`,
    ]);
  });

  test("the return type is not the class", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Loose<T> { v: T }",
        "export declare var Loose: { prototype: Loose<any>; new <U, V>(x: U, y: V): any };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Loose</)).toContain("external Loose(LooseConstructorU x, LooseConstructorV y);");
    expectNoUnresolvedParameters(text);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toContain("Loose: type parameters U, V of a construct signature");
  });

  test("a nullable argument is not a whole argument", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Opt<T> { v: T }",
        "export declare var Opt: { new <U>(x: U | null): Opt<U | null> };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Opt</)).toContain("external Opt(OptConstructorU x);");
    expect(diagnostics).toHaveLength(1);
  });

  test("a parameter the signature never uses needs no typedef and no diagnostic", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Absent<T> { v: T }",
        "export declare var Absent: { new <U>(): Absent<string> };",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Absent</)).toContain("external Absent();");
    expect(text).not.toContain("AbsentConstructorU");
    expect(diagnostics).toEqual([]);
  });

  test("the name is allocated against the library's own names", async () => {
    const { text } = await program(
      [
        "export interface Nest<T> { v: T }",
        "export declare var Nest: { new <U>(x: U): Nest<U[]> };",
        "export interface NestConstructorU { taken: true }",
      ].join("\n"),
    );
    // The user's `NestConstructorU` keeps its name; the typedef is allocated another.
    expect(text).toMatch(/abstract class NestConstructorU \{/);
    const used = /external Nest\((\w+) x\);/.exec(text)![1];
    expect(used).not.toBe("NestConstructorU");
    expect(text).toContain(`/// Type parameter \`U\` of a TypeScript construct signature of \`Nest\``);
    expect(text).toContain(`typedef ${used} = dynamic;`);
  });
});

describe("a subclass inherits the generic construct signature through its heritage", () => {
  test("mapped parameters read the heritage arguments, at every level", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Item { n: number }",
        "export interface Foo<T> { v: T }",
        "export declare var Foo: { new <U>(x: U): Foo<U> };",
        "export interface Defaulted<T, S = T> { v: T }",
        "export declare var Defaulted: { new <U>(x: U): Defaulted<U> };",
        "export declare class Sub extends Foo<Item> {}",
        "export declare class Sub2<X> extends Defaulted<X[], boolean> {}",
        "export declare class Deep extends Sub {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Sub extends/)).toContain("external Sub(Item x);");
    expect(declarationOf(text, /class Sub2<X> extends/)).toContain("external Sub2(List<X> x);");
    expect(declarationOf(text, /class Deep extends/)).toContain("external Deep(Item x);");
    expect(diagnostics).toEqual([]);
  });

  test("a degraded parameter is reported on the subclass too, naming the class it comes from", async () => {
    const { text, diagnostics } = await program(
      [
        "export interface Nest<T> { v: T }",
        "export declare var Nest: { new <U>(x: U): Nest<U[]> };",
        "export declare class SubNest extends Nest<string> {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class SubNest extends/)).toContain("external SubNest(NestConstructorU x);");
    expect(diagnostics.map((line) => line.split(" ")[1])).toEqual(["Nest:", "SubNest:"]);
    expect(diagnostics[1]).toContain("(inherited from Nest)");
  });

  test("across libraries: the substituted types are named relative to the subclass's library", async () => {
    await withTestProgram(
      {
        "base.d.ts": [
          "export interface Foo<T> { v: T }",
          "export declare var Foo: { new <U>(x: U): Foo<U> };",
        ].join("\n"),
        "sub.d.ts": [
          'import { Foo } from "./base";',
          "export interface Item { n: number }",
          "export declare class Sub extends Foo<Item> {}",
        ].join("\n"),
      },
      {},
      ({ dart, diagnostics }) => {
        expect(declarationOf(dart.get("sub.d.ts")!, /class Sub extends/)).toContain("external Sub(Item x);");
        expect(diagnostics).toEqual([]);
      },
    );
  });
});

describe("the diagnostic is counted by default and itemized with -lv", () => {
  const roots: string[] = [];
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  async function printedRun(verbose: boolean): Promise<string[]> {
    const root = await mkdtemp(join(tmpdir(), "dartify-generic-ctor-"));
    roots.push(root);
    const file = join(root, "x.d.ts");
    await writeFile(
      file,
      [
        "export interface Nest<T> { v: T }",
        "export declare var Nest: { new <U>(x: U): Nest<U[]> };",
        "export interface Foo<T> { v: T }",
        "export declare var Foo: { new <U>(x: U): Foo<U> };",
      ].join("\n"),
    );
    const rendered = await new Transpiler({ files: [file], outDir: join(root, "out") }).render();
    const lines: string[] = [];
    for (const stream of ["log", "warn", "error"] as const) {
      vi.spyOn(console, stream).mockImplementation((...args: unknown[]) => {
        lines.push(`${stream}: ${args.map(String).join(" ")}`);
      });
    }
    reportRun(rendered, { verbose });
    return lines;
  }

  test("without -lv: a count and the way to the list", async () => {
    const lines = await printedRun(false);
    expect(lines).toContain("warn: ⚠️  Emission: 1 diagnostic(s); rerun with -lv for complete records");
    expect(lines.some((line) => line.includes(DEGRADED))).toBe(false);
  });

  test("with -lv: one line for the signature, with its code", async () => {
    const lines = await printedRun(true);
    expect(lines).toContain("warn: ⚠️  Emission: 1 diagnostic(s)");
    expect(lines.filter((line) => line.includes(`[${DEGRADED}]`))).toHaveLength(1);
  });
});
