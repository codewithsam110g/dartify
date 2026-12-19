import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { GENERATED_LIBRARY, sdkMapping } from "../../src/engine/emitter/packagejs/types";
import { renderSupportLibrary } from "../../src/engine/emitter/packagejs/support";
import { withTestProgram } from "../linker/test-program";

/**
 * The JavaScript `Date` is a generated `JSDate` (HD-24, `CA-01`): a Dart
 * `DateTime` is not the JavaScript object, so a `DateTime` in a binding
 * compiles, analyzes clean and then yields `NaN` or hands JavaScript the wrong
 * object. Runtime proof is the dart2js probe (`def_files/synthetic/runtime/`);
 * these lock the lowering, where the class is stated and how names are kept
 * apart.
 */

const dart = async (source: string, fileName = "/lib.d.ts") => {
  const result = await Transpiler.transpileFromString(source, { fileName });
  expect(result.errors).toEqual([]);
  return result.content;
};

/** Everything before the type-definitions section, where the support text starts. */
function bodyOf(text: string): string {
  const marker = text.indexOf("// Type definitions");
  return marker < 0 ? text : text.slice(0, marker);
}

/** The top-level names a library declares (classes, typedefs, extensions, externals). */
function topLevelNames(text: string): string[] {
  return [
    ...text.matchAll(
      /^(?:abstract )?(?:class|typedef|extension|enum) ([A-Za-z_$][\w$]*)|^external (?:[\w$<>?, ]+ )?(?:get |set )?([A-Za-z_$][\w$]*)[(;<]/gm,
    ),
  ].map((match) => match[1] ?? match[2]);
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

describe("a TypeScript Date lowers to JSDate, never to DateTime", () => {
  test("CA-01's trigger: the signature says JSDate, and the class and conversion are stated once", async () => {
    const text = await dart(
      "export declare function now(): Date;\nexport declare function yearOf(d: Date): number;",
    );
    expect(text).toContain("external JSDate now();");
    expect(text).toContain("external num yearOf(JSDate d);");
    // `DateTime` appears only where JSDate converts to it.
    expect(bodyOf(text)).not.toMatch(/\bDateTime\b/);
    expect(count(text, '@JS("Date")\nclass JSDate {')).toBe(1);
    expect(count(text, "extension JSDateToDateTime on JSDate {")).toBe(1);
    // HD-24's members, word for word.
    expect(text).toContain("external factory JSDate(num millisecondsSinceEpoch);");
    expect(text).toContain("factory JSDate.fromDateTime(DateTime value) => JSDate(value.millisecondsSinceEpoch);");
    expect(text).toContain("external num getTime();");
    expect(text).toContain("external String toISOString();");
    expect(text).toContain("DateTime toDateTime({bool isUtc = false}) {");
    expect(text).toContain("throw StateError(");
  });

  // HG4-1: every lowering of the lib Date, so none can still produce DateTime.
  test.each([
    ["Date", "JSDate"],
    ["Date | null", "JSDate?"],
    ["Date | undefined", "JSDate?"],
    ["(Date | null)[]", "List<JSDate?>"],
    ["Date[]", "List<JSDate>"],
    ["Array<Date>", "List<JSDate>"],
    ["ReadonlyArray<Date | null>", "List<JSDate?>"],
    ["Date[][]", "List<List<JSDate>>"],
    ["[Date, Date]", "List<JSDate>"],
    ["Promise<Date>", "Promise<JSDate>"],
    ["Promise<Date | null>", "Promise<JSDate?>"],
    ["Wrapper<Date>", "Wrapper<JSDate>"],
    ["Wrapper<Date[]>", "Wrapper<List<JSDate>>"],
    ["Wrapper<Date | null>", "Wrapper<JSDate?>"],
    ["Alias", "Alias"],
    ["(d: Date) => Date", "JSDate Function(JSDate)"],
    ["(d?: Date | null) => void", "void Function([JSDate?])"],
    ["Partial<Date>", "JSDate"],
    ["Readonly<Date>", "JSDate"],
    ["NonNullable<Date | null>", "JSDate"],
    ["Date & { extra: number }", "JSDate /* Date&Anon"],
  ])("a parameter of type %s is %s", async (type, expected) => {
    const text = await dart(
      [
        "interface Wrapper<T> { value: T }",
        "type Alias = Date;",
        `declare function f(x: ${type}): void;`,
      ].join("\n"),
    );
    expect(text).toContain(`external void f(${expected}`);
    expect(bodyOf(text)).not.toMatch(/\bDateTime\b/);
    expect(count(text, "class JSDate {")).toBe(1);
  });

  test("members, aliases and type arguments: every position a type can stand in", async () => {
    const text = await dart(
      [
        "export type When = Date;",
        "export type Maybe<T> = T | null;",
        "export interface Event { when: Date; until?: Date; readonly list: Date[]; at(d: Date): Date | null }",
        "export declare class Clock { now: Date; static epoch: Date; tick(since: Date): Date; constructor(start: Date) }",
        "export declare var origin: Date;",
        "export declare const stamp: Date | undefined;",
        "export declare function within<T extends Date>(d: T): T;",
        "export declare function either(d: Date | string): void;",
      ].join("\n"),
    );
    const body = bodyOf(text);
    expect(body).toContain("typedef When = JSDate;");
    expect(body).toContain("external JSDate get when;");
    expect(body).toContain("external JSDate? get until;");
    expect(body).toContain("external List<JSDate> get list;");
    expect(body).toContain("external JSDate? at(JSDate d);");
    expect(body).toContain("external JSDate get now;");
    expect(body).toContain("external static JSDate get epoch;");
    expect(body).toContain("external JSDate tick(JSDate since);");
    expect(body).toContain("external Clock(JSDate start);");
    expect(body).toContain("external JSDate get origin;");
    expect(body).toContain("external JSDate? get stamp;");
    // A host-type bound is a comment, as for every lib type (it was before JSDate too).
    expect(body).toContain("external T within<T /* extends Date */>(T d);");
    // A union with a non-Date is the named degradation; its doc says what it was.
    expect(body).toContain("external void either(DateOrString d);");
    expect(text).toContain("A JavaScript union of `Date | String`");
    expect(body).not.toMatch(/\bDateTime\b/);
    expect(count(text, "class JSDate {")).toBe(1);
  });

  test("the value side is not part of the Date binding: DateConstructor stays a named degradation", async () => {
    const text = await dart(
      "export declare var ctor: DateConstructor;\nexport declare function make(c: typeof Date): void;",
    );
    // Reported as before the change (HD-24 does not cover `DateConstructor`, `typeof Date`).
    expect(text).toContain("external DateConstructor get ctor;");
    expect(text).toContain("typedef DateConstructor = dynamic;");
    expect(bodyOf(text)).not.toMatch(/\bDateTime\b/);
  });

  test("a program with no Date states no JSDate", async () => {
    const text = await dart("export declare function f(x: string): number;");
    expect(text).not.toContain("JSDate");
  });

  test("DateTime stays reserved: a user's own DateTime is renamed, never captured", async () => {
    const text = await dart("export declare class DateTime { x: number }\nexport declare function f(d: Date): DateTime;");
    expect(text).toContain("class JS$DateTime {");
    expect(text).toContain("external JS$DateTime f(JSDate d);");
    // The conversion inside the extension still means dart:core's DateTime.
    expect(text).toContain("DateTime toDateTime({bool isUtc = false}) {");
  });

  test("StateError is reserved too: the conversion's error cannot be captured by a user's class", async () => {
    const text = await dart("export declare class StateError { x: number }\nexport declare function f(d: Date): void;");
    expect(text).toContain("class JS$StateError {");
    expect(text).toContain("throw StateError(");
  });

  test("a module's own interface named Date is the user's type, not the JavaScript Date", async () => {
    const text = await dart(
      "export interface Date { year: number }\nexport declare function f(d: Date): Date;",
    );
    expect(text).toContain("abstract class Date {");
    expect(text).toContain("external Date f(Date d);");
    // No JSDate is stated, because no use means the JavaScript Date.
    expect(text).not.toContain("JSDate");
  });

  test("sdkMapping: Date is a generated mapping, not a Dart SDK type", () => {
    const identity = { family: "typescript" as const, libraries: ["lib.es5.d.ts"], qualifiedName: "Date" };
    expect(sdkMapping(identity)).toEqual({ library: GENERATED_LIBRARY, name: "JSDate", typeArgs: 0 });
    expect(sdkMapping({ ...identity, family: "node" })).toBeUndefined();
  });
});

describe("one JSDate per program (the support mechanism of Promise)", () => {
  test("one library: the class and extension are inline, once, however often Date is used", async () => {
    await withTestProgram(
      {
        "one.d.ts": [
          "export declare function a(d: Date): Date;",
          "export declare function b(d: Date | null, l: Date[]): void;",
          "export interface Holder { when: Date }",
        ].join("\n"),
      },
      {},
      ({ dart }) => {
        const text = dart.get("one.d.ts")!;
        expect(dart.has("dart_bindgen_support.dart")).toBe(false);
        expect(count(text, "class JSDate {")).toBe(1);
        expect(count(text, "extension JSDateToDateTime on JSDate")).toBe(1);
        expect(text).not.toContain("dart_bindgen_support");
      },
    );
  });

  test("several libraries: JSDate lives in the shared support library, imported and re-exported with `show`", async () => {
    await withTestProgram(
      {
        "a.d.ts": "export declare function a(d: Date): void;",
        "b.d.ts": "export declare function b(): Date | null;\nexport declare function p(): Promise<string>;",
        "c.d.ts": "export declare function c(n: number): string;",
      },
      {},
      ({ dart }) => {
        const support = dart.get("dart_bindgen_support.dart")!;
        expect(count(support, '@JS("Date")\nclass JSDate {')).toBe(1);
        expect(count(support, "extension JSDateToDateTime on JSDate {")).toBe(1);
        const a = dart.get("a.d.ts")!;
        expect(a).toContain("import 'dart_bindgen_support.dart' show JSDate;");
        expect(a).toContain("export 'dart_bindgen_support.dart' show JSDate, JSDateToDateTime;");
        expect(a).toContain("external void a(JSDate d);");
        expect(a).not.toContain("class JSDate");
        const b = dart.get("b.d.ts")!;
        expect(b).toContain("import 'dart_bindgen_support.dart' show JSDate, Promise;");
        expect(b).toContain("export 'dart_bindgen_support.dart' show JSDate, JSDateToDateTime, Promise, PromiseToFuture;");
        // A library that never uses it neither imports nor re-exports it.
        expect(dart.get("c.d.ts")).not.toContain("dart_bindgen_support");
      },
    );
  });

  test("the shared support library is one fixed text, whatever the libraries use", async () => {
    const supportOf = (sources: Record<string, string>) =>
      withTestProgram(sources, {}, ({ dart }) => dart.get("dart_bindgen_support.dart"));
    const viaDate = await supportOf({
      "a.d.ts": "export declare function a(d: Date): void;",
      "b.d.ts": "export declare function b(): number;",
    });
    const viaPromise = await supportOf({
      "a.d.ts": "export declare function a(): Promise<void>;",
      "b.d.ts": "export declare function b(): number;",
    });
    const viaBigInt = await supportOf({
      "a.d.ts": "export declare function a(n: bigint): void;",
      "b.d.ts": "export declare function b(): number;",
    });
    expect(viaDate).toBe(renderSupportLibrary().replace(/\n$/, "") + "\n");
    expect(viaPromise).toBe(viaDate);
    expect(viaBigInt).toBe(viaDate);
    expect(viaDate).toContain('@JS("Date")\nclass JSDate {');
  });

  test("the inline and the shared text are the same class", async () => {
    const inline = await dart("export declare function a(d: Date): void;");
    const shared = renderSupportLibrary();
    const block = (text: string) => text.slice(text.indexOf("/// A JavaScript `Date`."));
    expect(block(inline).trimEnd()).toBe(block(shared).trimEnd());
  });
});

describe("JSDate keeps clear of the program's own names", () => {
  test("one library: a user's own JSDate is kept, the generated class takes another name", async () => {
    const text = await dart(
      "export declare class JSDate { x: number }\nexport declare function f(d: Date): JSDate;",
    );
    expect(text).toMatch(/^class JSDate \{/m);
    const generated = text.match(/^class (JSDate_[0-9a-f]+) \{/m);
    expect(generated, "the generated class has an allocated name").not.toBeNull();
    const name = generated![1];
    expect(text).toContain(`external JSDate f(${name} d);`);
    expect(text).toContain(`extension ${name}ToDateTime on ${name} {`);
    expect(text).toContain(`factory ${name}.fromDateTime(DateTime value) => ${name}(value.millisecondsSinceEpoch);`);
    // No top-level name is declared twice.
    const names = topLevelNames(text);
    expect(names.filter((value, index) => names.indexOf(value) !== index)).toEqual([]);
  });

  test("one library: a user's own JSDateToDateTime blocks the plain names too", async () => {
    const text = await dart(
      "export declare function JSDateToDateTime(x: number): number;\nexport declare function f(d: Date): void;",
    );
    // The extension cannot take the user's name, so neither the class nor the extension keeps the plain pair.
    expect(text).not.toMatch(/^class JSDate \{/m);
    const generated = text.match(/^class (JSDate_[0-9a-f]+) \{/m);
    expect(generated).not.toBeNull();
    expect(text).toContain(`extension ${generated![1]}ToDateTime on ${generated![1]} {`);
    expect(text).toContain("external num JSDateToDateTime(num x);");
    const names = topLevelNames(text);
    expect(names.filter((value, index) => names.indexOf(value) !== index)).toEqual([]);
  });

  test("several libraries: a library with its own JSDate reaches the shared one through a prefix, and hides the clash", async () => {
    await withTestProgram(
      {
        "a.d.ts": "export declare function a(d: Date): void;",
        "b.d.ts": "export declare class JSDate { x: number }\nexport declare function b(d: Date): JSDate;",
      },
      {},
      ({ dart }) => {
        const b = dart.get("b.d.ts")!;
        expect(b).toContain("import 'dart_bindgen_support.dart' as dart_bindgen_support;");
        expect(b).toContain("external JSDate b(dart_bindgen_support.JSDate d);");
        // Two JSDate exports would be ambiguous: only the extension is re-exported.
        expect(b).toContain("export 'dart_bindgen_support.dart' show JSDateToDateTime;");
        expect(b).toMatch(/^class JSDate \{/m);
        expect(dart.get("a.d.ts")).toContain("export 'dart_bindgen_support.dart' show JSDate, JSDateToDateTime;");
      },
    );
  });
});

describe("augmenting interface Date (HD-24, HD-23)", () => {
  test("a script file's interface Date is an extension on JSDate, members through js_util", async () => {
    await withTestProgram(
      {
        "ext.d.ts": [
          "interface Date {",
          "  shifted(days: number): Date;",
          "  readonly epochSeconds: number;",
          "  label: string;",
          "  zone?: string;",
          "}",
          "declare function use(d: Date): Date;",
        ].join("\n"),
      },
      {},
      ({ dart, diagnostics }) => {
        const text = dart.get("ext.d.ts")!;
        expect(text).toContain("extension DateAugment on JSDate {");
        expect(text).toContain('JSDate shifted(num days) => callMethod<JSDate>(this, "shifted", [days]);');
        // `readonly` has a getter only; a writable member has both.
        expect(text).toContain('num get epochSeconds => getProperty<num>(this, "epochSeconds");');
        expect(text).not.toContain("set epochSeconds");
        expect(text).toContain('String get label => getProperty<String>(this, "label");');
        expect(text).toContain('set label(String value) => setProperty(this, "label", value);');
        expect(text).toContain('String? get zone => getProperty<String?>(this, "zone");');
        // No class stands in for Date, and the augmenting file's own reference keeps JSDate.
        expect(text).not.toMatch(/^(?:abstract )?class Date\b/m);
        expect(text).toContain("external JSDate use(JSDate d);");
        expect(count(text, "class JSDate {")).toBe(1);
        expect(diagnostics).toEqual([]);
      },
    );
  });

  test("a declare global block in a module augments Date the same way", async () => {
    await withTestProgram(
      {
        "mod.d.ts": [
          "export declare function now(): Date;",
          "declare global { interface Date { quarter(): number } }",
        ].join("\n"),
      },
      {},
      ({ dart, diagnostics }) => {
        const text = dart.get("mod.d.ts")!;
        expect(text).toContain("extension DateAugment on JSDate {");
        expect(text).toContain('num quarter() => callMethod<num>(this, "quarter", []);');
        expect(text).toContain("external JSDate now();");
        expect(diagnostics).toEqual([]);
      },
    );
  });

  test("a constructor and a static member are each reported, not bound (the DateConstructor side)", async () => {
    await withTestProgram(
      {
        "ext.d.ts": [
          "interface Date { shifted(): Date }",
          "declare var Date: { new (label: string): Date; stamp(): number; readonly epoch: number; prototype: Date };",
        ].join("\n"),
      },
      {},
      ({ dart, diagnostics }) => {
        const text = dart.get("ext.d.ts")!;
        expect(text).toContain("extension DateAugment on JSDate {");
        expect(text).toContain('JSDate shifted() => callMethod<JSDate>(this, "shifted", []);');
        const unsupported = diagnostics.filter((line) => line.startsWith("[AUGMENTATION_MEMBER_UNSUPPORTED]"));
        expect(unsupported).toEqual(
          expect.arrayContaining([
            expect.stringContaining("a construct signature cannot be added to JSDate (generated)"),
            expect.stringContaining("static method stamp cannot be added to JSDate (generated)"),
            expect.stringContaining("static member epoch cannot be added to JSDate (generated)"),
          ]),
        );
        expect(unsupported.length).toBeGreaterThanOrEqual(3);
        // The companion is not a class of its own either.
        expect(text).not.toMatch(/^(?:abstract )?class Date\b/m);
      },
    );
  });

  test("two augmenting files give one extension, owned by the first declaring file (HD-06)", async () => {
    await withTestProgram(
      {
        "a.d.ts": "interface Date { first(): number }\n",
        "b.d.ts": "interface Date { second(): string }\ndeclare function g(d: Date): void;\n",
      },
      {},
      ({ dart, diagnostics }) => {
        const a = dart.get("a.d.ts")!;
        const b = dart.get("b.d.ts")!;
        expect(count(a, "extension DateAugment on JSDate")).toBe(1);
        expect(a).toContain('num first() => callMethod<num>(this, "first", []);');
        expect(a).toContain('String second() => callMethod<String>(this, "second", []);');
        expect(b).not.toContain("extension DateAugment");
        expect(b).toContain("external void g(JSDate d);");
        expect(diagnostics).toEqual([]);
      },
    );
  });

  test("a Date-typed member of the augmentation, and a list of Dates, keep JSDate", async () => {
    await withTestProgram(
      {
        "ext.d.ts": "interface Date { next(): Date; history: Date[]; maybe(): Date | undefined }\n",
      },
      {},
      ({ dart }) => {
        const text = dart.get("ext.d.ts")!;
        expect(text).toContain('JSDate next() => callMethod<JSDate>(this, "next", []);');
        // A list from JavaScript is read as List<dynamic> and copied (HD-23).
        expect(text).toContain("List<JSDate>.from(");
        expect(text).toContain('JSDate? maybe() => callMethod<JSDate?>(this, "maybe", []);');
        expect(bodyOf(text)).not.toMatch(/\bDateTime\b/);
      },
    );
  });
});
