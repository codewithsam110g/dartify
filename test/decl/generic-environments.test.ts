import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { withTestProgram } from "../linker/test-program";

/**
 * A signature is written in the type-parameter environment it was declared in
 * (`DAR-009`, `DAR-010`, `DAR-011`, `DAR-021`, `CA-26`). The sites of that
 * class are each pinned here: use-site default arguments, inherited
 * constructors, the inherited-member and override chain (D-24), alias
 * public names, augmentation extensions, hoisted object literals and `this`.
 * The analyzer's verdict on the same inputs, positive and negative, is the Dart
 * gate (`def_files/synthetic/generics/`).
 */

const dart = async (source: string) => {
  const result = await Transpiler.transpileFromString(source, { fileName: "/lib.d.ts" });
  expect(result.errors).toEqual([]);
  return result.content;
};

/** The declaration starting at `header`, up to and including its closing brace. */
function declarationOf(text: string, header: RegExp): string {
  const start = text.search(header);
  expect(start, `no declaration matching ${header}`).toBeGreaterThanOrEqual(0);
  const open = text.indexOf("{", start);
  if (text[open + 1] === "}") return text.slice(start, open + 2);
  const end = text.indexOf("\n}", start);
  return text.slice(start, end + 2);
}

/** A lexical name the output states as an unresolved reference is a signature rendered out of its environment. */
function expectNoUnresolvedParameters(text: string): void {
  expect(text).not.toContain("Unresolved TypeScript reference");
  expect(text).not.toMatch(/^typedef [A-Z]\w? = dynamic;/m);
}

describe("DAR-009: defaults are written in the target's environment", () => {
  const PAIR = "export interface Pair<T, U = T> { a: T; b: U }\n";

  test("the audit's trigger: Pair<string> is Pair<String, String> whatever f is parameterized by", async () => {
    const text = await dart(`${PAIR}export declare function f<T>(x: Pair<string>): T;`);
    expect(text).toContain("external T f<T>(Pair<String, String> x);");
    expectNoUnresolvedParameters(text);
  });

  test("the caller's own parameter names are the target's by coincidence only", async () => {
    const text = await dart(
      [
        PAIR,
        // `U[]` is Pair's `T`; its `U = T` is that same `List<U>`, never the caller's `T`.
        "export declare function swapped<U, T>(x: Pair<U[]>): T;",
        // The caller's `T` is passed on as the target's `T`, so its default is that `T`.
        "export declare function same<T>(x: Pair<T>): T;",
        "export declare function none(x: Pair<string>): void;",
      ].join("\n"),
    );
    expect(text).toContain("external T swapped<U, T>(Pair<List<U>, List<U>> x);");
    expect(text).toContain("external T same<T>(Pair<T, T> x);");
    expect(text).toContain("external void none(Pair<String, String> x);");
  });

  test("chained defaults: <A, B = A, C = B[]>", async () => {
    const text = await dart(
      [
        "export interface Chain<A, B = A, C = B[]> { a: A; b: B; c: C }",
        "export declare function chained<T, U>(x: Chain<number>, y: Chain<T>, z: Chain<T, U>, w: Chain<T, U, string>): void;",
      ].join("\n"),
    );
    expect(text).toContain(
      "external void chained<T, U>(Chain<num, num, List<num>> x, Chain<T, T, List<T>> y, Chain<T, U, List<U>> z, Chain<T, U, String> w);",
    );
    expectNoUnresolvedParameters(text);
  });

  test("a default naming an outer type is the same for every caller", async () => {
    const text = await dart(
      [
        "export interface Opts { x: number }",
        "export interface WithOuter<T, U = Opts> { t: T; u: U }",
        "export declare function a<T>(x: WithOuter<string>): void;",
        "export declare function b(x: WithOuter<string>): void;",
      ].join("\n"),
    );
    expect(text).toContain("external void a<T>(WithOuter<String, Opts> x);");
    expect(text).toContain("external void b(WithOuter<String, Opts> x);");
  });

  test("a default that is itself a generic reference is written in the same environment", async () => {
    const text = await dart(
      [
        PAIR,
        "export interface Wrapped<T, U = Pair<T>> { value: U; t: T }",
        "export declare function wrapped<T>(x: Wrapped<boolean>): T;",
      ].join("\n"),
    );
    expect(text).toContain("external T wrapped<T>(Wrapped<bool, Pair<bool, bool>> x);");
  });

  test("the zero-argument raw generic stays raw", async () => {
    const text = await dart(`${PAIR}export declare function raw(x: Pair): void;`);
    expect(text).toContain("external void raw(Pair x);");
  });

  test("a bound, a heritage clause and an inherited property bag take the defaults too", async () => {
    const text = await dart(
      [
        PAIR,
        "export interface Bounded<T extends Pair<string>> { value: T }",
        "export interface Sub extends Pair<string> {}",
        "export declare class Impl<X> implements Pair<X> { a: X; b: X }",
        "export declare class Base<T, U = T> { u: U }",
        "export declare class Kid<X> extends Base<X> {}",
      ].join("\n"),
    );
    expect(text).toContain("abstract class Bounded<T extends Pair<String, String>>");
    expect(text).toContain("abstract class Sub implements Pair<String, String> {");
    // The property bag of `Sub` is the inherited one, in `Pair<string, string>`'s environment.
    expect(text).toContain("external factory Sub({required String a, required String b});");
    expect(text).toContain("class Impl<X> implements Pair<X, X> {");
    expect(text).toContain("class Kid<X> extends Base<X, X> {");
    expectNoUnresolvedParameters(text);
  });

  test("an alias default and a default that is an inline object type", async () => {
    const text = await dart(
      [
        "export type Items<T, U = T[]> = { items: U; first: T };",
        "export declare function aliased<T>(x: Items<string>): T;",
        "export interface Holds<T, U = { held: T }> { value: U }",
        "export declare function holds<X>(x: Holds<X>): void;",
      ].join("\n"),
    );
    expect(text).toContain("external T aliased<T>(Items<String, List<String>> x);");
    // The hoisted default is generic over `T` and instantiated with the argument written for it.
    expect(text).toMatch(/external void holds<X>\(Holds<X, (Anon_\w+)<X>> x\);/);
    expectNoUnresolvedParameters(text);
  });

  test("an inherited member's types read the parent's defaults in the parent's environment", async () => {
    const text = await dart(
      [
        "export declare class Base<T, U = T> { u: U; set(x: U): T }",
        "export declare class Kid extends Base<string> { set(x: string): string }",
      ].join("\n"),
    );
    // `Base.set(x: U)` is `String` under `Kid` (`U = T = string`), so the override is provable as written;
    // `covariant` is the marker of every inherited parameter.
    expect(declarationOf(text, /class Kid extends/)).toContain("external String set(covariant String x);");
  });
});

describe("DAR-021: inherited constructors substitute the heritage arguments", () => {
  test("the audit's trigger: Child extends Base<string> has Child(String value)", async () => {
    const text = await dart(
      [
        "export declare class Base<T> { constructor(value: T); value: T }",
        "export declare class Child extends Base<string> {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Child extends/)).toContain("external Child(String value);");
    expectNoUnresolvedParameters(text);
  });

  test("through two levels: C extends B<number>, B<T> extends A<T[]>", async () => {
    const text = await dart(
      [
        "export declare class A<T> { constructor(value: T) }",
        "export declare class B<T> extends A<T[]> {}",
        "export declare class C extends B<number> {}",
        "export declare class D extends C {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class B<T> extends/)).toContain("external B(List<T> value);");
    expect(declarationOf(text, /class C extends/)).toContain("external C(List<num> value);");
    expect(declarationOf(text, /class D extends/)).toContain("external D(List<num> value);");
    expectNoUnresolvedParameters(text);
  });

  test("defaults, optional and rest parameters", async () => {
    const text = await dart(
      [
        "export declare class Opt<T, U = T> { constructor(a: T, b?: U, ...rest: T[]) }",
        "export declare class Kid extends Opt<boolean> {}",
        "export declare class Gen<X> extends Opt<X> {}",
      ].join("\n"),
    );
    const rest = (type: string) => [1, 2, 3, 4, 5].map((n) => `${type} rest${n}`).join(", ");
    expect(declarationOf(text, /class Kid extends/)).toContain(`external Kid(bool a, [bool b, ${rest("bool")}]);`);
    expect(declarationOf(text, /class Gen<X> extends/)).toContain(`external Gen(X a, [X b, ${rest("X")}]);`);
    expectNoUnresolvedParameters(text);
  });

  test("a constructor of the subclass's own is not substituted, and an abstract chain still is", async () => {
    const text = await dart(
      [
        "export declare class Base<T> { constructor(value: T) }",
        "export declare class Own extends Base<string> { constructor(label: number) }",
        "export declare abstract class Abs<T> { constructor(seed: T) }",
        "export declare class Conc extends Abs<number> {}",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Own extends/)).toContain("external Own(num label);");
    expect(declarationOf(text, /class Conc extends/)).toContain("external Conc(num seed);");
  });

  test("the types of the inherited constructor are named relative to the subclass's library", async () => {
    await withTestProgram(
      {
        "base.d.ts": [
          "export interface Opts { x: number }",
          "export declare class Base<T> { constructor(value: T, opts: Opts) }",
        ].join("\n"),
        "sub.d.ts": [
          'import { Base } from "./base";',
          "export interface Item { n: number }",
          "export declare class Sub extends Base<Item> {}",
        ].join("\n"),
      },
      {},
      ({ dart }) => {
        const sub = dart.get("sub.d.ts")!;
        expect(sub).toContain("import 'base.dart' show Base, Opts;");
        expect(declarationOf(sub, /class Sub extends/)).toContain("external Sub(Item value, Opts opts);");
        expectNoUnresolvedParameters(sub);
      },
    );
  });

  test("visibility still comes with the constructor: a subclass of a protected generic base stays abstract", async () => {
    const text = await dart(
      [
        "export declare class Base<T> { protected constructor(value: T) }",
        "export declare class Sub extends Base<string> {}",
      ].join("\n"),
    );
    const sub = declarationOf(text, /abstract class Sub extends/);
    expect(sub).not.toMatch(/external (factory )?Sub\(/);
  });
});

describe("DAR-010: a nullable alias keeps its arguments, a dynamic one drops them (D-23)", () => {
  test("the audit's trigger: Maybe<string> stays Maybe<String>, with no redundant ?", async () => {
    const text = await dart(
      [
        "export type Maybe<T> = T | null;",
        "export declare function accept(x: Maybe<string>): Maybe<number>;",
        "export interface Slot<T> { current: Maybe<T>; maybe?: Maybe<string> }",
      ].join("\n"),
    );
    expect(text).toContain("typedef Maybe<T> = T?;");
    expect(text).toContain("external Maybe<num> accept(Maybe<String> x);");
    expect(text).toContain("external Maybe<T> get current;");
    expect(text).toContain("external factory Slot({required Maybe<T> current, Maybe<String> maybe});");
    expect(text).not.toContain("Maybe<String>?");
  });

  test("other representable nullable aliases: a function, a list, a union with null", async () => {
    const text = await dart(
      [
        "export type Cb<T> = ((x: T) => void) | null;",
        "export type Rows<T> = T[][] | undefined;",
        "export type Opt<T> = T | undefined;",
        "export declare function f<U>(cb: Cb<U>, rows: Rows<U>, opt: Opt<string>): Opt<U>;",
      ].join("\n"),
    );
    expect(text).toContain("external Opt<U> f<U>(Cb<U> cb, Rows<U> rows, Opt<String> opt);");
  });

  test("an alias is read in its own environment, not the caller's", async () => {
    // `Id<T> = T`: its `T` is the alias's own. A caller with no `T` of its own
    // used to make it look unresolved, so the whole reference was dropped to `Id`.
    const text = await dart(
      [
        "export type Id<T> = T;",
        "export declare function g<U>(x: Id<string>): U;",
        "export declare function h<T>(x: Id<string>): T;",
      ].join("\n"),
    );
    expect(text).toContain("external U g<U>(Id<String> x);");
    expect(text).toContain("external T h<T>(Id<String> x);");
  });

  test("dynamic aliases drop their arguments, however they came to be dynamic", async () => {
    const text = await dart(
      [
        "export type Mapped<T> = { [K in keyof T]: T[K] };",
        "export type Anything<T> = any;",
        "export type Either<A, B> = A | B;",
        "export type EitherOrNull<A> = A | number | null;",
        "export type Chained<T> = Mapped<T>;",
        "export declare function f<P>(a: Mapped<P>, b: Anything<P>, c: Either<P, string>, d: EitherOrNull<P>, e: Chained<P>): void;",
      ].join("\n"),
    );
    // D-23's second crash shape: such an alias instantiated with the function's own parameter.
    expect(text).toContain("external void f<P>(Mapped a, Anything b, Either c, EitherOrNull d, Chained e);");
    expect(text).toContain("typedef Mapped<T> = dynamic;");
    expect(text).toContain("typedef Anything<T> = dynamic;");
    expect(text).toContain("typedef Either<A, B> = dynamic;");
  });

  test("D-23's first crash shape: a bound naming a dynamic or nullable alias stays a comment", async () => {
    const text = await dart(
      [
        "export type Mapped<T> = { [K in keyof T]: T[K] };",
        "export type Maybe<T> = T | null;",
        "export interface Bounds<T extends Mapped<string>, U extends Maybe<string>> { t: T; u: U }",
      ].join("\n"),
    );
    expect(text).toContain("abstract class Bounds<T /* extends Mapped<string> */, U /* extends Maybe<string> */>");
  });

  test("a recursive alias is a dynamic typedef and drops its arguments", async () => {
    const text = await dart(
      [
        "export type Json<T> = T | Json<T>[] | { [k: string]: Json<T> };",
        "export declare function f<P>(x: Json<P>): void;",
      ].join("\n"),
    );
    expect(text).toMatch(/external void f<P>\(Json x\);/);
  });
});

describe("a nullable function alias keeps its nullability (DAR-010's class)", () => {
  test("the trigger: a generic function | null is a nullable typedef, and use sites add no second ?", async () => {
    const text = await dart(
      [
        "export type Cb<T> = ((x: T) => void) | null;",
        "export declare function on<U>(cb: Cb<U>, opt?: Cb<string>): Cb<U> | undefined;",
        "export interface Hooks { before: Cb<string>; after?: Cb<number> }",
      ].join("\n"),
    );
    expect(text).toContain("typedef Cb<T> = void Function(T x)?;");
    expect(text).toContain("external Cb<U> on<U>(Cb<U> cb, [Cb<String> opt]);");
    expect(text).toContain("external factory Hooks({required Cb<String> before, Cb<num> after});");
    expect(text).not.toContain("Cb<String>?");
    expect(text).not.toContain("Cb<U>?");
  });

  test("every form of the alias that could drop its null or undefined", async () => {
    const text = await dart(
      [
        // Non-generic, `| undefined`, both, rest parameters, a generic function type.
        "export type Plain = (() => void) | null;",
        "export type Undef = (() => void) | undefined;",
        "export type Both<T> = ((x: T, ...rest: number[]) => T) | null | undefined;",
        "export type Generic = (<U>(x: U) => U) | null;",
        // Not nullable: unchanged.
        "export type Strict<T> = (x: T) => void;",
        // An alias of a nullable alias adds no second `?`; a nullable use of a strict one adds it.
        "export type Chained = Plain | null;",
        "export type Loose = Strict<number> | null;",
      ].join("\n"),
    );
    expect(text).toContain("typedef Plain = void Function()?;");
    expect(text).toContain("typedef Undef = void Function()?;");
    expect(text).toMatch(/typedef Both<T> = T Function\(T x, \[num rest1, num rest2, num rest3, num rest4, num rest5\]\)\?;/);
    expect(text).toContain("typedef Generic = U Function<U>(U x)?;");
    expect(text).toContain("typedef Strict<T> = void Function(T x);");
    expect(text).toContain("typedef Chained = Plain;");
    expect(text).toContain("typedef Loose = Strict<num>?;");
  });

  test("forms that already kept their null: a union of functions, a callable interface, a tuple, the public name", async () => {
    const text = await dart(
      [
        "export type Fns = (() => void) | ((x: number) => void) | null;",
        "export interface Callable { (x: number): void }",
        "export type CallableOrNull = Callable | null;",
        "export type Tup = [() => void, number] | null;",
        "export type Cb<T> = ((x: T) => void) | null;",
        "export { Cb as PublicCb };",
      ].join("\n"),
    );
    // A degraded union is a `dynamic` typedef, which admits null by itself.
    expect(text).toContain("typedef Fns = dynamic;");
    expect(text).toContain("typedef CallableOrNull = Callable?;");
    expect(text).toContain("typedef Tup = List<Object?>?;");
    expect(text).toContain("typedef PublicCb<T> = Cb<T>;");
  });

  test("a recursive function alias is a dynamic typedef and drops its arguments (D-23)", async () => {
    const text = await dart(
      [
        "export type Rec<T> = (x: Rec<T>, y: T) => void;",
        "export type RecNull<T> = ((x: RecNull<T>, y: T) => void) | null;",
        "export declare function f<U>(a: Rec<U>, b: RecNull<U>): void;",
      ].join("\n"),
    );
    expect(text).toContain("typedef Rec<T> = dynamic;");
    expect(text).toContain("typedef RecNull<T> = dynamic;");
    expect(text).toContain("external void f<U>(Rec a, RecNull b);");
  });

  test("a nullable function alias used with a generic function's own parameter keeps it; a dynamic alias drops it", async () => {
    const text = await dart(
      [
        "export type Cb<T> = ((x: T) => void) | null;",
        "export type Mapped<T> = { [K in keyof T]: T[K] };",
        "export declare function f<P>(a: Cb<P>, b: Mapped<P>): void;",
      ].join("\n"),
    );
    expect(text).toContain("external void f<P>(Cb<P> a, Mapped b);");
  });
});

describe("DAR-011: a hoisted object type is generic over the type parameters it uses", () => {
  test("the audit's trigger: f<T>(x: {value: T}) and Box<T> share one declaration, passed T", async () => {
    const text = await dart(
      [
        "export declare function f<T>(x: { value: T }): T;",
        "export type Box<T> = { value: T };",
      ].join("\n"),
    );
    const anonymous = [...text.matchAll(/abstract class (Anon_\w+)<T> \{/g)].map((match) => match[1]);
    expect(anonymous).toHaveLength(1);
    const [name] = anonymous;
    expect(text).toContain(`external factory ${name}({required T value});`);
    expect(text).toContain(`external T f<T>(${name}<T> x);`);
    expect(text).toContain(`typedef Box<T> = ${name}<T>;`);
    expectNoUnresolvedParameters(text);
  });

  test("binders count: a different parameter name or bound is a different shape, no parameter is the same", async () => {
    const text = await dart(
      [
        "export declare function a<T>(x: { v: T }): void;",
        "export declare function b<T>(x: { v: T }): void;",
        "export declare function c<U>(x: { v: U }): void;",
        "export declare function d<T extends string>(x: { v: T }): void;",
        "export declare function e<T extends number>(x: { v: T }): void;",
        "export declare function p(x: { v: string }): void;",
        "export declare function q(x: { v: string }): void;",
      ].join("\n"),
    );
    const declared = [...text.matchAll(/abstract class (Anon_\w+)(<[^>{]*>)? \{/g)].map((match) => match[2] ?? "");
    // `a`/`b` (T), `c` (U), `d` (T extends String), `e` (T extends num), `p`/`q` (none).
    expect(declared.sort()).toEqual(["", "<T /* extends number */>", "<T /* extends string */>", "<T>", "<U>"].sort());
    expect(text).toMatch(/external void a<T>\((Anon_\w+)<T> x\);/);
    const aName = /external void a<T>\((Anon_\w+)<T> x\);/.exec(text)![1];
    expect(text).toContain(`external void b<T>(${aName}<T> x);`);
    const pName = /external void p\((Anon_\w+) x\);/.exec(text)![1];
    expect(text).toContain(`external void q(${pName} x);`);
  });

  test("class and method parameters both free, nested literals, static members", async () => {
    const text = await dart(
      [
        "export declare class Holder<T extends object, K = string> {",
        "  m<U extends T>(x: { a: T; b: U }): { u: U; t: T };",
        "  nested(x: { outer: { inner: T } }): void;",
        "  static make<S>(x: { s: S }): S;",
        "  withDefault(x: { k: K }): void;",
        "}",
      ].join("\n"),
    );
    const holder = declarationOf(text, /class Holder</);
    expect(holder).toMatch(/Anon_\w+<T, U> m<U \/\* extends T \*\/>\(Anon_\w+<T, U> x\);/);
    expect(holder).toMatch(/void nested\(Anon_\w+<T> x\);/);
    expect(holder).toMatch(/static S make<S>\(Anon_\w+<S> x\);/);
    expect(holder).toMatch(/void withDefault\(Anon_\w+<K> x\);/);
    // The nested literal is generic too, and the outer one passes its parameter on.
    expect(text).toMatch(/abstract class Anon_\w+_outer<T \/\* extends object \*\/> \{/);
    expect(text).toMatch(/external Anon_\w+_outer<T> get outer;/);
    expectNoUnresolvedParameters(text);
  });

  test("a parameter only an unrepresentable construct mentions is not passed; a literal's own parameter is not free", async () => {
    const text = await dart(
      [
        "export declare class Keys<T> { keys(x: { k: keyof T; v: number }): void }",
        "export interface Local { pick(x: { choose<V>(v: V): V }): void }",
      ].join("\n"),
    );
    expect(declarationOf(text, /class Keys</)).toMatch(/void keys\(Anon_\w+ x\);/);
    expect(text).toMatch(/abstract class Anon_\w+ \{\n {2}external V choose<V>\(V v\);/);
    expect(text).toMatch(/void pick\(Anon_\w+ x\);/);
  });

  test("function types, heritage arguments, bounds and defaults close over their parameters", async () => {
    const text = await dart(
      [
        "export declare function withCallback<T>(cb: <U>(x: { a: T; b: U }) => U): void;",
        "export declare class Base<A> {}",
        "export declare class Sub<T> extends Base<{ z: T }> {}",
        "export interface Bounded<T extends { next: T }> { link: { to: T } }",
      ].join("\n"),
    );
    expect(text).toMatch(/external void withCallback<T>\(U Function<U>\(Anon_\w+<T, U>\) cb\);/);
    expect(text).toMatch(/class Sub<T> extends Base<Anon_\w+<T>> \{/);
    // A bound with a literal of its own is hoisted once, passed T, and is not parsed again for the uses.
    expect(text).toMatch(/abstract class Bounded<T extends Anon_\w+_constraint<T>> \{/);
    expectNoUnresolvedParameters(text);
  });

  test("a bound that names another type parameter brings that parameter along", async () => {
    const text = await dart(
      [
        "export declare function dependent<U, T extends U[], V extends T>(x: { v: V }): void;",
      ].join("\n"),
    );
    expect(text).toMatch(/abstract class (Anon_\w+)<U, T \/\* extends U\[\] \*\/, V \/\* extends T \*\/> \{/);
    expect(text).toMatch(/external void dependent<U, T \/\* extends U\[\] \*\/, V \/\* extends T \*\/>\(Anon_\w+<U, T, V> x\);/);
    expectNoUnresolvedParameters(text);
  });

  test("a literal that uses no type parameter stays plain", async () => {
    const text = await dart("export declare function plain(x: { a: number }): void;");
    expect(text).toMatch(/abstract class Anon_\w+ \{\n {2}external factory Anon_\w+\(\{required num a\}\);/);
    expect(text).toMatch(/external void plain\(Anon_\w+ x\);/);
  });

  test("a recursive alias over a literal", async () => {
    const text = await dart(
      [
        "export type Tree<T> = { value: T; children: Tree<T>[] };",
        "export declare function walk<T>(x: Tree<T>): T;",
      ].join("\n"),
    );
    expect(text).toMatch(/typedef Tree<T> = Anon_Tree<T>;/);
    expect(text).toContain("external List<Tree<T>> get children;");
    expectNoUnresolvedParameters(text);
  });
});

describe("CA-26: this in a generic owner is the owner with its own type parameters", () => {
  test("the audit's trigger: clone(): this is Gen<T>", async () => {
    const text = await dart("export declare class Gen<T> { value: T; clone(): this }");
    expect(text).toContain("external Gen<T> clone();");
  });

  test("in a parameter, a union and an interface; none for a non-generic owner", async () => {
    const text = await dart(
      [
        "export declare class Gen<T, U = T> { chain(other: this): this; maybe(): this | null }",
        "export interface Fluent<T> { me(): this; items: T[] }",
        "export declare class Plain { me(): this }",
      ].join("\n"),
    );
    expect(text).toContain("external Gen<T, U> chain(Gen<T, U> other);");
    expect(text).toContain("external Gen<T, U>? maybe();");
    expect(text).toContain("external Fluent<T> me();");
    expect(text).toContain("external Plain me();");
  });

  test("what a subclass inherits or an implementer restates reads through the heritage (D-24)", async () => {
    const text = await dart(
      [
        "export declare class Gen<T> { value: T; clone(): this }",
        "export declare class Sub extends Gen<string> {}",
        "export declare class Over extends Gen<number> { clone(): this }",
        "export declare class Mid<T> extends Gen<T[]> { clone(): this }",
        "export interface Fluent<T> { me(): this }",
        "export declare class Impl implements Fluent<string> { me(): this }",
        "export declare class Restated implements Fluent<number> {}",
        "export interface Narrow extends Fluent<boolean> { me(): this }",
      ].join("\n"),
    );
    // A subclass that overrides returns itself: provably a `Gen<...>`, so the override stays valid.
    expect(declarationOf(text, /class Over extends/)).toContain("external Over clone();");
    expect(declarationOf(text, /class Mid<T> extends/)).toContain("external Mid<T> clone();");
    expect(declarationOf(text, /class Impl implements/)).toContain("external Impl me();");
    expect(declarationOf(text, /class Narrow|abstract class Narrow/)).toContain("external Narrow me();");
    // Without an override the member keeps the parent's type, in the parent's arguments.
    expect(declarationOf(text, /class Restated implements/)).toContain("external Fluent<num> me();");
    expect(declarationOf(text, /class Sub extends/)).not.toContain("clone");
  });

  test("a method that hides the owner's type parameter hides it from this: the owner is raw", async () => {
    const text = await dart("export declare class Shadow<T> { shadowed<T>(): this; fine(): this }");
    expect(text).toContain("external Shadow shadowed<T>();");
    expect(text).toContain("external Shadow<T> fine();");
  });

  test("in an augmentation extension this is the extended type with its arguments", async () => {
    const text = await dart(
      [
        "interface Array<T> { self(): this; box(x: { v: T }): this; wrap(): { inner: T } }",
        "interface Date { me(): this }",
      ].join("\n"),
    );
    expect(text).toContain("extension ArrayAugment<T> on List<T> {");
    expect(text).toMatch(/List<T> self\(\) => List<T>\.from\(callMethod<List<dynamic>>\(this, "self", \[\]\)\);/);
    // The literal keeps the lib type's parameter, like any other hoisted literal.
    expect(text).toMatch(/List<T> box\(Anon_\w+<T> x\) =>/);
    expect(text).toMatch(/Anon_\w+<T> wrap\(\) => callMethod<Anon_\w+<T>>\(this, "wrap", \[\]\);/);
    expect(text).toContain("JSDate me() => callMethod<JSDate>(this, \"me\", []);");
    expectNoUnresolvedParameters(text);
  });
});

describe("the inherited-member and override chain (D-24)", () => {
  test("an overridden method's own type parameters stand for the overrider's", async () => {
    const text = await dart(
      [
        "export declare class Base<T> { map<U>(f: (x: T) => U): U; pair<U>(a: U, b: U): U }",
        "export declare class Over extends Base<string> {",
        "  map<V>(f: (x: string) => V): V;",
        "  pair<V>(a: V): V;",
        "}",
      ].join("\n"),
    );
    const over = declarationOf(text, /class Over extends/);
    // Before: `covariant U Function(String) f`, the parent's parameter written with a `U` nothing binds.
    expect(over).toContain("external V map<V>(covariant V Function(String) f);");
    // The parent's extra parameter is appended in the overrider's own parameter.
    expect(over).toContain("external V pair<V>(covariant V a, [covariant V b]);");
    expectNoUnresolvedParameters(text);
  });
});

describe("alias public names keep the declaration's parameters and bounds (HD-18)", () => {
  test("typedef B<T extends Bound, U> = A<T, U>", async () => {
    const text = await dart(
      [
        "export interface Bound { id: number }",
        "export declare class A<T extends Bound, U = T> { x: T }",
        "export { A as B };",
        "export type Mapper<T> = (x: T) => T[];",
        "export { Mapper as Fn };",
        "export declare function identity<T extends Bound>(x: T): T;",
        "export { identity as same };",
      ].join("\n"),
    );
    expect(text).toContain("typedef B<T extends Bound, U> = A<T, U>;");
    expect(text).toContain("typedef Fn<T> = Mapper<T>;");
    expect(text).toContain("external T same<T extends Bound>(T x);");
    expectNoUnresolvedParameters(text);
  });
});
