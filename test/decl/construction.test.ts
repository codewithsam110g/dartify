import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import { join } from "path";
import { afterEach, describe, expect, test, vi } from "vitest";
import { reportRun } from "../../src/reporting/run";
import { Transpiler } from "../../src/transpiler";
import { withTestProgram } from "../linker/test-program";

/**
 * Construction TypeScript forbids stays forbidden in Dart (HD-11, `CA-16`,
 * `CA-31`): a class whose constructors are all private or protected has no
 * public Dart constructor, and a type-only interface that describes a
 * constructor says so instead of silently becoming an empty object-literal
 * class. The analyzer errors for the consumers are in the Dart gate
 * (`def_files/synthetic/runtime/negative/`).
 */

const dart = async (source: string, diagnostics: readonly string[] = []) => {
  const result = await Transpiler.transpileFromString(source, { fileName: "/lib.d.ts" });
  // Backend diagnostics are errors too (`I-02`): a case that expects some names their codes.
  expect(result.errors.map((error) => error.code)).toEqual(diagnostics);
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

describe("a class TypeScript cannot construct has no Dart constructor (CA-16, DAR-020)", () => {
  test("the audit's trigger: a private-only constructor is abstract, with no constructor line", async () => {
    const text = await dart("export declare class Private { private constructor(); x: number }");
    const declaration = declarationOf(text, /abstract class Private/);
    expect(declaration).toContain("abstract class Private {");
    expect(declaration).not.toMatch(/external (factory )?Private\(/);
    expect(declaration).toContain("external num get x;");
    expect(text).toContain("/// Not constructible from Dart: its TypeScript constructor is private.");
  });

  test("instances from other APIs still bind: statics and factory functions are untouched", async () => {
    const text = await dart(
      [
        "export declare class Singleton { private constructor(); static instance(): Singleton; value: number }",
        "export declare function make(): Singleton;",
      ].join("\n"),
    );
    expect(text).toContain("external static Singleton instance();");
    expect(text).toContain("external Singleton make();");
    expect(text).toContain("external num get value;");
  });

  test("a protected-only constructor is not public either", async () => {
    const text = await dart("export declare class Base { protected constructor(n: number); y: number }");
    const declaration = declarationOf(text, /abstract class Base/);
    expect(declaration).not.toMatch(/external (factory )?Base\(/);
    expect(text).toContain("its TypeScript constructor is protected.");
  });

  test("a subclass that declares a public constructor is concrete and extends the abstract base", async () => {
    const text = await dart(
      [
        "export declare class Base { protected constructor(n: number); y: number }",
        "export declare class Sub extends Base { constructor(label: string); }",
      ].join("\n"),
    );
    expect(text).toMatch(/^abstract class Base \{/m);
    const sub = declarationOf(text, /class Sub extends Base/);
    expect(sub).not.toContain("abstract");
    expect(sub).toContain("external Sub(String label);");
  });

  // P6: a subclass with no constructor of its own inherits its parent's, visibility included.
  test("inherited: a subclass of a protected or private base stays unconstructable, at any depth", async () => {
    const text = await dart(
      [
        "export declare class Prot { protected constructor(n: number) }",
        "export declare class Priv { private constructor() }",
        "export declare class A extends Prot {}",
        "export declare class B extends A { extra: number }",
        "export declare class C extends Priv {}",
        "export declare class D extends B { constructor() }",
      ].join("\n"),
    );
    for (const name of ["A", "B", "C"]) {
      const declaration = declarationOf(text, new RegExp(`(?:abstract )?class ${name} extends`));
      expect(declaration, name).toMatch(/^abstract class /);
      expect(declaration, name).not.toMatch(new RegExp(`external (factory )?${name}\\(`));
    }
    // D declares its own, and a public one resets the chain.
    const d = declarationOf(text, /class D extends B/);
    expect(d).not.toContain("abstract");
    expect(d).toContain("external D();");
    // The hiding visibility is named once per class.
    expect(declarationOf(text, /abstract class A extends/)).toBeDefined();
    expect(text).toMatch(/constructor is protected\.\n@JS\("A"\)/);
    expect(text).toMatch(/constructor is private\.\n@JS\("C"\)/);
  });

  test("a subclass in another library: concrete with its own constructor, abstract without (analyzed by the Dart gate)", async () => {
    await withTestProgram(
      {
        "base.d.ts": "export declare class Base { protected constructor(n: number); n: number }",
        "sub.d.ts": [
          'import { Base } from "./base";',
          "export declare class Sub extends Base { constructor(label: string) }",
          "export declare class Inherits extends Base {}",
        ].join("\n"),
      },
      {},
      ({ dart }) => {
        const sub = dart.get("sub.d.ts")!;
        expect(sub).toContain("import 'base.dart' show Base;");
        expect(declarationOf(sub, /class Sub extends Base/)).toContain("external Sub(String label);");
        expect(declarationOf(sub, /class Sub extends Base/)).not.toContain("abstract");
        expect(sub).toMatch(/^abstract class Inherits extends Base \{\}/m);
      },
    );
  });

  test("inherited: a subclass of a public-constructor base keeps inheriting it", async () => {
    const text = await dart(
      [
        "export declare class Base { constructor(n: number) }",
        "export declare class Child extends Base {}",
      ].join("\n"),
    );
    const child = declarationOf(text, /class Child extends Base/);
    expect(child).toContain("external Child(num n);");
    expect(child).not.toContain("abstract");
  });

  test("overloads: the public ones are bound, the private ones are not", async () => {
    const text = await dart(
      [
        "export declare class Mixed {",
        "  constructor();",
        "  private constructor(secret: string);",
        "  protected constructor(a: number, b: number);",
        "  constructor(label: number);",
        "}",
      ].join("\n"),
    );
    const mixed = declarationOf(text, /class Mixed/);
    expect(mixed).not.toContain("abstract");
    expect(mixed).toContain("external Mixed();");
    expect(mixed).toContain("external factory Mixed.overload2(num label);");
    expect(mixed).not.toContain("secret");
    expect(mixed).not.toContain("num a, num b");
  });

  test("a TypeScript abstract class keeps its constructor rule; a hidden constructor adds the note", async () => {
    const text = await dart(
      [
        "export declare abstract class Plain { constructor(n: number) }",
        "export declare abstract class Guarded { protected constructor() }",
      ].join("\n"),
    );
    expect(declarationOf(text, /abstract class Plain/)).toContain("external Plain(num n);");
    const guarded = declarationOf(text, /abstract class Guarded/);
    expect(guarded).not.toMatch(/external (factory )?Guarded\(/);
    expect(text).not.toMatch(/Not constructible from Dart.*\n@JS\("Plain"\)/);
  });

  test("a class with no constructor and no parent still gets the explicit default (E-35's rule is unchanged)", async () => {
    const text = await dart("export declare class Plain { x: number }\nexport declare class Sub extends Plain {}");
    expect(declarationOf(text, /class Plain/)).toContain("external Plain();");
    expect(declarationOf(text, /class Sub extends Plain/)).toContain("external Sub();");
  });

  test("a generic class keeps its type parameters", async () => {
    const text = await dart("export declare class Box<T> { private constructor(); get(): T }");
    expect(text).toMatch(/^abstract class Box<T> \{/m);
    expect(text).toContain("external T get();");
  });

  test("an interface with a value that has no construct signature is still abstract and carries no note (E-35)", async () => {
    const text = await dart(
      "export interface Config { instance: string }\nexport declare const Config: { readonly version: string };",
    );
    expect(declarationOf(text, /abstract class Config/)).not.toMatch(/external (factory )?Config\(/);
    expect(text).not.toContain("Not constructible from Dart");
  });

  test("a value with an explicit construct signature is still constructible", async () => {
    const text = await dart(
      "export interface Widget { label: string }\nexport declare var Widget: { new (label: string): Widget; prototype: Widget };",
    );
    expect(text).toMatch(/^class Widget \{/m);
    expect(declarationOf(text, /class Widget/)).toContain("external Widget(String label);");
  });

  test("an extends cycle or an unresolved parent does not loop or hide a constructor", async () => {
    const text = await dart(
      "export declare class Loop extends Loop2 {}\nexport declare class Loop2 extends Loop {}\nexport declare class Host extends Error {}",
      ["HERITAGE_DROPPED"],
    );
    expect(declarationOf(text, /class Host/)).toContain("external Host();");
    expect(text).toContain("class Loop extends");
  });
});

describe("a construct signature on a type-only interface is reported (HD-11, CA-31)", () => {
  test("the audit's trigger: Constructable loses @anonymous and says why", async () => {
    await withTestProgram(
      { "c.d.ts": "export interface Constructable { new (n: number): Box<number> }\nexport interface Box<T> { v: T }" },
      {},
      ({ dart, diagnostics }) => {
        const text = dart.get("c.d.ts")!;
        const declaration = declarationOf(text, /abstract class Constructable/);
        expect(declaration).toBe("abstract class Constructable {}");
        // `@anonymous` says "an object literal"; the value is a constructor function.
        expect(text).toContain('@JS("Constructable")\nabstract class Constructable {}');
        expect(text).not.toMatch(/@anonymous\nabstract class Constructable/);
        // The property-only sibling is an object literal still.
        expect(text).toMatch(/@JS\(\)\n@anonymous\nabstract class Box<T>/);
        expect(diagnostics).toEqual([
          "[CONSTRUCT_SIGNATURE_UNSUPPORTED] Constructable: its construct signature is not bound; Dart cannot call a constructor through a type, so Constructable is an opaque class",
        ]);
      },
    );
  });

  test("the S5 fixture's Registry: members are bound, the constructor is reported", async () => {
    const text = await dart(
      [
        "export interface Registry<T> {",
        "  new (value: T): Registry<T>;",
        "  readonly size: number;",
        "  get(key: string): T | undefined;",
        "}",
      ].join("\n"),
      ["CONSTRUCT_SIGNATURE_UNSUPPORTED"],
    );
    const declaration = declarationOf(text, /abstract class Registry/);
    expect(declaration).toContain("external num get size;");
    expect(declaration).toContain("external T? get(String key);");
    expect(text).not.toContain("@anonymous");
    expect(declaration).not.toMatch(/external (factory )?Registry\(/);
  });

  test("a construct signature inherited through extends is the same gap", async () => {
    await withTestProgram(
      {
        "i.d.ts": [
          "export interface Maker { new (): Maker }",
          "export interface Named extends Maker { name: string }",
          "export interface Deeper extends Named { size: number }",
          "export interface Plain { name: string }",
        ].join("\n"),
      },
      {},
      ({ dart, diagnostics }) => {
        const text = dart.get("i.d.ts")!;
        expect(text).not.toMatch(/@anonymous\nabstract class (Maker|Named|Deeper)\b/);
        expect(text).toMatch(/@anonymous\nabstract class Plain\b/);
        expect(diagnostics).toHaveLength(3);
        expect(diagnostics[1]).toContain("Named: the construct signature it inherits from Maker is not bound");
        expect(diagnostics[2]).toContain("Deeper: the construct signature it inherits from Maker is not bound");
      },
    );
  });

  test("an inline constructor type in a signature hoists to an interface that is reported", async () => {
    await withTestProgram(
      { "h.d.ts": "export declare function register(factory: { new (n: number): object; kind: string }): void;" },
      {},
      ({ dart, diagnostics }) => {
        const text = dart.get("h.d.ts")!;
        expect(text).not.toContain("@anonymous");
        expect(diagnostics).toHaveLength(1);
        expect(diagnostics[0]).toMatch(/^\[CONSTRUCT_SIGNATURE_UNSUPPORTED\] Anon_/);
      },
    );
  });

  test("a value-backed construct signature is unchanged: bound as a constructor, no diagnostic", async () => {
    await withTestProgram(
      {
        "v.d.ts": [
          "export interface Gadget { label: string }",
          "export declare var Gadget: { new (label: string): Gadget; prototype: Gadget };",
        ].join("\n"),
      },
      {},
      ({ dart, diagnostics }) => {
        const text = dart.get("v.d.ts")!;
        expect(text).toContain("external Gadget(String label);");
        expect(diagnostics).toEqual([]);
      },
    );
  });

  test("a native-looking name keeps dart2js's rule visible: the path-bound class reports NATIVE_NAME_CONFLICT", async () => {
    await withTestProgram(
      { "n.d.ts": "export interface AudioContext { new (): AudioContext; sampleRate: number }" },
      {},
      ({ dart, diagnostics }) => {
        expect(dart.get("n.d.ts")).toContain('@JS("AudioContext")\nabstract class AudioContext {');
        expect(diagnostics.map((line) => line.match(/^\[\w+\]/)![0])).toEqual([
          "[CONSTRUCT_SIGNATURE_UNSUPPORTED]",
          "[NATIVE_NAME_CONFLICT]",
        ]);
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
    const root = await mkdtemp(join(tmpdir(), "dartify-ctor-"));
    roots.push(root);
    const file = join(root, "x.d.ts");
    await writeFile(
      file,
      "export interface Constructable { new (n: number): object }\nexport interface Other { new (): object }\n",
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
    expect(lines).toContain("warn: ⚠️  Emission: 2 diagnostic(s); rerun with -lv for complete records");
    expect(lines.some((line) => line.includes("CONSTRUCT_SIGNATURE_UNSUPPORTED"))).toBe(false);
  });

  test("with -lv: one line per interface, with its code", async () => {
    const lines = await printedRun(true);
    expect(lines).toContain("warn: ⚠️  Emission: 2 diagnostic(s)");
    expect(lines.filter((line) => line.includes("[CONSTRUCT_SIGNATURE_UNSUPPORTED]"))).toHaveLength(2);
  });
});
