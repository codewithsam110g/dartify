import { basename, dirname, resolve } from "path";
import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { siblingUri } from "../../src/engine/emitter/packagejs/library";
import { blockComment, commentLines, dartString } from "../../src/engine/emitter/packagejs/text";
import { parseEnum } from "../../src/engine/parser/enum";
import { parseType } from "../../src/engine/parser/type/type";
import { TypeKind } from "../../src/ir/type";
import { codeOnly, fileNameMatrix, hostileFiles, injectedNames, MARKERS, TERMINATORS } from "../dart/hostile-text";
import { withTestProgram } from "../linker/test-program";
import { createStatementNode, createTypeNode } from "../test-helper";
import * as ts from "ts-morph";

/**
 * Text and URI legality (HG-5): whatever text a declaration file contains,
 * the generated Dart means what the TypeScript means and nothing more.
 * `CA-32`/`DAR-022` (comments), `CA-11`/`DAR-014` (file names), `CA-12`
 * (markers), `DAR-013` (property keys), `T-11` (literal values). The Dart
 * gate (`pnpm test:dart`) analyzes the same hostile fixture and runs the key
 * probe under dart2js; these read the output as text.
 */

const BS = "\\";
const LS = String.fromCharCode(0x2028);
const PS = String.fromCharCode(0x2029);

const dart = async (source: string, fileName = "/lib.d.ts") => {
  const result = await Transpiler.transpileFromString(source, { fileName });
  expect(result.errors).toEqual([]);
  return result.content;
};

/** The value of a double-quoted Dart string literal the backend wrote (its own escapes only). */
function dartStringValue(literal: string): string {
  return literal
    .slice(1, -1)
    .replace(/\\(u\{([0-9a-f]+)\}|[\s\S])/g, (_, escape: string, hex?: string) =>
      hex ? String.fromCodePoint(parseInt(hex, 16)) : ({ n: "\n", r: "\r", t: "\t" } as Record<string, string>)[escape] ?? escape,
    );
}

/** `[dart name, JavaScript key]` for every getter or method the output binds with an `@JS("…")` annotation. */
function bindings(text: string): [string, string][] {
  const found = [
    ...text.matchAll(/@JS\(("(?:[^"\\]|\\[\s\S])*")\)\n\s*external (?:static )?[\w<>?]+ (?:get |set )?([\w$]+)[;(]/g),
  ].map((match): [string, string] => [match[2], dartStringValue(match[1])]);
  // A getter and its setter bind the same key: list each binding once.
  return found.filter(([name], index) => found.findIndex(([other]) => other === name) === index);
}

/**
 * Every JavaScript key the output binds, in order, whether through an `@JS("…")` annotation or as the key
 * argument of a `js_util` call (HD-26); a getter and its setter name one key once.
 */
function keysOf(text: string): string[] {
  const keys = [
    ...text.matchAll(
      /@JS\(("(?:[^"\\]|\\[\s\S])*")\)|(?:getProperty|setProperty|callMethod)(?:<[^>\n]*>)?\((?:this|_[\w$]+), ("(?:[^"\\]|\\[\s\S])*")/g,
    ),
  ].map((match) => dartStringValue(match[1] ?? match[2]));
  return keys.filter((key, index) => key !== keys[index - 1]);
}

/** The hostile fixture, written to disk and rendered: output text by source file name. */
async function hostileOutput(): Promise<{ dart: ReadonlyMap<string, string>; files: Map<string, { content: string }> }> {
  return withTestProgram(hostileFiles(), {}, ({ dart, report }) => ({ dart: new Map(dart), files: new Map(report.files) }));
}

describe("HG5-1: comments carry text, never code (CA-32, DAR-022)", () => {
  test("CA-32's trigger: a lone CR in a doc cannot leave the `///` comment", async () => {
    const text = await dart(
      `/**\r * Harmless summary.\r external void injected();\r */\nexport declare function documented(): void;\n`,
    );
    expect(text).toContain("/// Harmless summary.\n/// external void injected();\n@JS(\"documented\")");
    expect(text).not.toMatch(/\r/);
    expect(injectedNames(text)).toEqual([]);
  });

  test("DAR-022's trigger: a CR-only file keeps its description lines in the comment", async () => {
    const text = await dart(`/**\r * Description\r * Text\r */\rexport declare const a: number;\r`);
    expect(text).toContain("/// Description\n/// Text\n@JS(\"a\")");
    expect(text).not.toMatch(/\r/);
  });

  test.each(Object.entries(TERMINATORS))("every line of a doc ends at %s and starts with `///`", async (label, term) => {
    const text = await dart(
      ["/**", " * one", " external void injectedDoc();", " * two", " */"].join(term) + `${term}export declare function f(): void;`,
    );
    expect(text, label).toContain("/// one\n/// external void injectedDoc();\n/// two\n@JS(\"f\")");
    expect(text).not.toMatch(/[\r\u2028\u2029]/);
    expect(injectedNames(text)).toEqual([]);
  });

  test("`commentLines` splits on LF, CR, CRLF, U+2028 and U+2029, and escapes markers and bidi controls", () => {
    const input = `a\r\nb\rc\nd${LS}e${PS}f${MARKERS[0]}g${String.fromCharCode(0x202e)}h`;
    expect(commentLines("//", input, "  ")).toEqual([
      "  // a",
      "  // b",
      "  // c",
      "  // d",
      "  // e",
      `  // f${BS}u{e000}g${BS}u{202e}h`,
    ]);
    expect(commentLines("///", "")).toEqual(["///"]);
    expect(commentLines("///", "a\n\nb")).toEqual(["/// a", "///", "/// b"]);
  });

  test.each(["*/", "/*", "/*/", "**/", "/**/", "a */ b /* c", "x\ny\rz", `${LS}*/${PS}`])(
    "`blockComment` keeps %j on one line with no closer and no nested opener",
    (input) => {
      const comment = blockComment(input);
      expect(comment.startsWith("/* ") && comment.endsWith(" */")).toBe(true);
      const inner = comment.slice(3, -3);
      expect(inner).not.toContain("*/");
      expect(inner).not.toContain("/*");
      expect(comment).not.toMatch(/[\r\n\u2028\u2029]/);
    },
  );

  test("`blockComment` shows `*/` as `* /`, as the type comments always did", () => {
    expect(blockComment('extends "a*/b"')).toBe('/* extends "a* /b" */');
  });

  test("the type comments of a constraint stay one inert comment", async () => {
    const text = await dart(`export declare function f<T extends "*/ /* ${BS}n">(x: T): void;`);
    const line = text.split("\n").find((each) => each.includes("external void f<"))!;
    expect(line).toBe(`external void f<T /* extends "* / / * ${BS}n" */>(T x);`);
  });

  test("brackets in a type comment cannot change which names the library is read to declare", async () => {
    // The scan that records a declaration's name finds the parameter list; a `<(` in the comment of a bound
    // once hid `f` from the library's public names, so the barrel did not hide the name two files supply.
    await withTestProgram(
      {
        "a.d.ts": `export declare function f<T extends "<(">(x: T): void;\n`,
        "b.d.ts": "export declare function f(x: number): void;\n",
        "index.d.ts": `export * from "./a";\nexport * from "./b";\n`,
      },
      { inputs: ["a.d.ts", "b.d.ts", "index.d.ts"] },
      ({ dart: output }) => {
        const index = output.get("index.d.ts")!;
        expect(index).toContain("export 'a.dart' hide f;");
        expect(index).toContain("export 'b.dart' hide f;");
      },
    );
  });

  test("a hostile `export *` alias and a hostile public name stay in their comments", async () => {
    await withTestProgram(
      {
        "dep.d.ts": "export interface Dep { d: number }\n",
        "main.d.ts": [
          `import { Dep } from "./dep";`,
          `export declare function f(x: Dep): void;`,
          `export { f as "x${BS}nexternal void injectedAlias();" };`,
          `export * as "ns${BS}nexternal void injectedNs();" from "./dep";`,
        ].join("\n"),
      },
      {},
      ({ dart: output }) => {
        const main = output.get("main.d.ts")!;
        expect(injectedNames(main)).toEqual([]);
        expect(main).toContain(`// export * as "ns${BS}nexternal void injectedNs();" from './dep': import 'dep.dart' as ns`);
      },
    );
  });
});

describe("HG5-1 on the whole hostile fixture", () => {
  test("no output declares a name the input only mentioned, and none holds a raw terminator, marker or bidi control", async () => {
    const { dart: output } = await hostileOutput();
    expect([...output.keys()].sort()).toContain("main.d.ts");
    for (const [file, text] of output) {
      expect(injectedNames(text), file).toEqual([]);
      expect(text, file).not.toMatch(/[\r\u2028\u2029\u202a-\u202e\u2066-\u2069]/);
      for (const marker of MARKERS) expect(text.includes(marker), `${file}: marker ${marker.charCodeAt(0).toString(16)}`).toBe(false);
    }
  });

  test("every doc line of the five terminators is a `///` line", async () => {
    const { dart: output } = await hostileOutput();
    const lines = output.get("main.d.ts")!.split("\n");
    for (const label of Object.keys(TERMINATORS)) {
      const at = lines.indexOf(`@JS("documented${label}")`);
      expect(at, label).toBeGreaterThan(0);
      // The run of lines directly above the annotation is the whole doc: all `///`, and what the
      // input put on its second line is a doc line like the rest.
      let start = at;
      while (start > 0 && lines[start - 1].startsWith("///")) start--;
      const doc = lines.slice(start, at);
      expect(doc.length, label).toBeGreaterThan(4);
      expect(doc.slice(0, 2), label).toEqual([`/// Summary of ${label}.`, `/// external void injectedDoc${label}();`]);
      // Above it: a blank line or an earlier comment, never code.
      expect(lines[start - 1] === "" || lines[start - 1].startsWith("//"), `${label}: ${lines[start - 1]}`).toBe(true);
    }
  });

  test("the fixture's output is code and comments only: what is left of a library without them is declarations", async () => {
    const { dart: output } = await hostileOutput();
    for (const [file, text] of output) {
      // The shared support library is one fixed text, with bodies; nothing in it comes from the input.
      if (file === "dart_bindgen_support.dart") continue;
      const code = codeOnly(text);
      // Every statement of the code that remains starts a known Dart construct: nothing the input wrote
      // can add a statement of its own.
      // A member bound through `js_util` (HD-26) is a getter, setter or method with a body.
      const bodied = String.raw`(?:set [\w$]+\(.*\) => |[\w$<>?,\[\] ]+ (?:get )?[\w$]+(?:<.*>)?(?:\(.*\))? (?:=>|\{))`;
      const known = [
        /^(?:@JS\(|@anonymous|library |import |export |typedef |abstract class |class |extension |external |\})/,
        new RegExp(`^${bodied}`),
        new RegExp(`^  (?:external |static const |@JS\\(|\\}|${bodied})`),
        /^    (?:final |while |args\.|return |\}|<)/,
        /^\s*\/\*/,
      ];
      for (const line of code.split("\n")) {
        if (line.trim() === "") continue;
        expect(known.some((pattern) => pattern.test(line)), `${file}: ${line}`).toBe(true);
      }
    }
  });
});

describe("HG5-2: file names in directives (CA-11, DAR-014)", () => {
  const out = (from: string, to: string) => siblingUri(`/o/${from}`, `/o/${to}`);

  test.each([
    ["main.dart", "it's.dart", "it's.dart"],
    ["main.dart", "cost$x.dart", "cost$x.dart"],
    ["main.dart", "a#b.dart", "a%23b.dart"],
    ["main.dart", "a?b.dart", "a%3Fb.dart"],
    ["main.dart", "a%41b.dart", "a%2541b.dart"],
    ["main.dart", "a b.dart", "a%20b.dart"],
    ["main.dart", "ü.dart", "%C3%BC.dart"],
    ["main.dart", "a{b}.dart", "a%7Bb%7D.dart"],
    ["main.dart", "a:b.dart", "a%3Ab.dart"],
    ["main.dart", "a\\b.dart", "a%5Cb.dart"],
    ["main.dart", "a\"b<c>d|e.dart", "a%22b%3Cc%3Ed%7Ce.dart"],
    ["main.dart", "😀.dart", "%F0%9F%98%80.dart"],
    ["main.dart", "sub dir/x#.dart", "sub%20dir/x%23.dart"],
    ["a/main.dart", "b/c d.dart", "../b/c%20d.dart"],
    ["main.dart", "dart_bindgen_support.dart", "dart_bindgen_support.dart"],
    ["main.dart", "dart:core.dart", "dart%3Acore.dart"],
    ["main.dart", "package:x.dart", "package%3Ax.dart"],
  ])("%s → %s is %s", (from, to, uri) => {
    expect(out(from, to)).toBe(uri);
  });

  test("a URI is written through the central string escaper: `'`, `$` and `\\` cannot end or interpolate it", () => {
    expect(dartString("it's", "'")).toBe("'it\\'s'");
    expect(dartString("cost$x", "'")).toBe("'cost\\$x'");
    expect(dartString("a\\b", "'")).toBe("'a\\\\b'");
    expect(dartString('say "hi"', "'")).toBe("'say \"hi\"'");
    expect(dartString('say "hi"')).toBe('"say \\"hi\\""');
  });

  test("every import and export of the hostile fixture is the file the emitter wrote, spelled as a URI", async () => {
    const { files } = await hostileOutput();
    const written = new Set([...files.keys()].map((path) => resolve(path)));
    expect(written.size).toBeGreaterThan(Object.keys(fileNameMatrix()).length);
    let checked = 0;
    for (const [path, { content }] of files) {
      for (const match of content.matchAll(/^(?:import|export) '((?:[^'\\]|\\[\s\S])*)'/gm)) {
        const literal = match[1].replace(/\\([\s\S])/g, "$1");
        if (/^(?:dart|package):/.test(literal)) continue;
        expect(written.has(resolve(dirname(path), decodeURIComponent(literal))), `${basename(path)}: ${literal}`).toBe(true);
        checked++;
      }
    }
    // Every matrix file is imported by main and by its successor; the support library is exported.
    expect(checked).toBeGreaterThanOrEqual(Object.keys(fileNameMatrix()).length * 2);
  });

  test("CA-11's and DAR-014's triggers: the imports are the encoded, escaped spelling", async () => {
    await withTestProgram(
      {
        "it's.d.ts": "export interface Quote { q: number }\n",
        "cost$x.d.ts": "export interface Cost { c: number }\n",
        "a#b.d.ts": "export interface Hash { h: number }\n",
        "main.d.ts": [
          `import { Quote } from "./it's";`,
          `import { Cost } from "./cost$x";`,
          `import { Hash } from "./a#b";`,
          "export declare function use(q: Quote, c: Cost, h: Hash): void;",
        ].join("\n"),
      },
      {},
      ({ dart: output }) => {
        const main = output.get("main.d.ts")!;
        expect(main).toContain("import 'a%23b.dart' show Hash;");
        expect(main).toContain("import 'cost\\$x.dart' show Cost;");
        expect(main).toContain("import 'it\\'s.dart' show Quote;");
      },
    );
  });

  test("a barrel's export directives use the same spelling", async () => {
    await withTestProgram(
      {
        "it's.d.ts": "export interface Quote { q: number }\n",
        "a#b.d.ts": "export interface Hash { h: number }\n",
        "sub dir/a b.d.ts": "export interface Spaced { s: number }\n",
        "index.d.ts": [`export * from "./it's";`, `export { Hash } from "./a#b";`, `export * from "./sub dir/a b";`].join("\n"),
      },
      { inputs: ["index.d.ts"] },
      ({ dart: output }) => {
        const index = output.get("index.d.ts")!;
        expect(index).toContain("export 'it\\'s.dart';");
        expect(index).toContain("export 'a%23b.dart' show Hash;");
        expect(index).toContain("export 'sub%20dir/a%20b.dart';");
      },
    );
  });
});

describe("HG5-3: internal markers cannot come from input (CA-12)", () => {
  /** Forged import, support and exports tokens, and every marker once. */
  const forged = [
    `${MARKERS[0]}0${MARKERS[1]}injectedPua${MARKERS[2]}`,
    `${MARKERS[3]}0${MARKERS[4]}`,
    `${MARKERS[5]}EXPORTS${MARKERS[6]}`,
    MARKERS.join(""),
  ].join(" ");
  /** The markers alone: a name made from them has no letters or digits to leak into a Dart name. */
  const bare = MARKERS.join("");
  /** How a text shows in a comment or a string literal after the backend has made it inert. */
  const escaped = (text: string) => [...text].map((char) => (MARKERS.includes(char) ? `${BS}u{${char.charCodeAt(0).toString(16)}}` : char)).join("");

  /** A library with imports and support (a union typedef, bigint) and the text in each position. */
  const sources = (doc: string, name: string) => ({
    "dep.d.ts": "export interface Dep { d: number }\n",
    "main.d.ts": [
      `import { Dep } from "./dep";`,
      `/** A doc ${doc} end. */`,
      `export declare function f(x: Dep, u: string | number, b: bigint): void;`,
      `export interface Q { "key${name}": number; plain: number }`,
      `export declare const q: Q;`,
      `export declare const enum E { A = "v${doc}" }`,
      `export * as "ns-${doc}" from "./dep";`,
      `declare function g(): void;`,
      `export { g as "a-lias${name}" };`,
    ].join("\n"),
  });

  test("private-use sequences in a doc, a quoted member, a string enum value, an alias and a module specifier change only that text", async () => {
    const outputOf = (doc: string, name: string) =>
      withTestProgram(sources(doc, name), { inputs: ["main.d.ts"] }, ({ dart: output }) => output.get("main.d.ts")!);
    const plain = await outputOf("", "");
    const hostile = await outputOf(forged, bare);
    // The library really has imports and support to forge into.
    expect(plain).toContain("import 'dep.dart' show Dep;");
    expect(plain).toContain("typedef StringOrNum = dynamic;");
    expect(plain).toContain("JSBigInt");
    for (const marker of MARKERS) expect(hostile.includes(marker)).toBe(false);
    expect(hostile).toContain(escaped(forged));
    expect(hostile.split(escaped(forged)).join("").split(escaped(bare)).join("")).toBe(plain);
  });

  test("CA-12's trigger: a forged import token in a doc stays a doc and adds no name to an import", async () => {
    const text = await dart(
      `/** Doc with private-use chars: ${MARKERS[0]}0${MARKERS[1]}Foo${MARKERS[2]} end */\nexport declare function pua(): void;\n`,
    );
    expect(text).toContain(`/// Doc with private-use chars: ${BS}u{e000}0${BS}u{e001}Foo${BS}u{e002} end`);
    expect(text).not.toMatch(/[\ue000-\ue004\ue010\ue011]/);
  });

  test("a string literal keeps the input's exact code points through `\\u{e000}`", () => {
    const value = `x${MARKERS.join("")}y`;
    expect(dartString(value)).toBe(`"x${MARKERS.map((marker) => `${BS}u{${marker.charCodeAt(0).toString(16)}}`).join("")}y"`);
    expect(dartStringValue(dartString(value))).toBe(value);
  });

  test("an alias that reads as a replacement pattern cannot rewrite the export marker's line", async () => {
    await withTestProgram(
      {
        "dep.d.ts": "export interface Dep { d: number }\n",
        "main.d.ts": [`import { Dep } from "./dep";`, `export * as "$&$'$$$\`" from "./dep";`, "export declare const x: Dep;"].join("\n"),
      },
      { inputs: ["main.d.ts"] },
      ({ dart: output }) => {
        const main = output.get("main.d.ts")!;
        expect(main).toContain("// export * as \"$&$'$$$`\" from './dep': import 'dep.dart' as $&$'$$$`;");
        for (const marker of MARKERS) expect(main.includes(marker)).toBe(false);
      },
    );
  });

  test("REL-004: EXPORTS_OPEN/EXPORTS_CLOSE markers in file names or docs cannot splice exports into the header", async () => {
    const exportsMarker = `\uE010EXPORTS\uE011`;
    for (const target of ["package:js", "js_interop"] as const) {
      await withTestProgram(
        {
          "dep.d.ts": "export interface Dep { d: number }\n",
          [`bad${exportsMarker}.d.ts`]: `/** doc ${exportsMarker} */\nexport * from "./dep";\n`,
        },
        { inputs: [`bad${exportsMarker}.d.ts`], target },
        ({ dart: output }) => {
          const text = output.get(`bad${exportsMarker}.d.ts`)!;
          expect(text.includes("\uE010")).toBe(false);
          expect(text.includes("\uE011")).toBe(false);
          // Export directive must appear after `library ...;`, never spliced onto line 1/2.
          expect(text.indexOf("library ")).toBeGreaterThan(-1);
          expect(text.indexOf("export 'dep.dart';")).toBeGreaterThan(text.indexOf("library "));
        },
      );
    }
  });
});

describe("HG5-6: `dartString` is exact", () => {
  const samples = [
    "",
    "plain",
    `q"t`,
    "it's",
    "cost$x ${y} $",
    `back${BS}slash ${BS}${BS} ${BS}n`,
    "nl\nx\rcr\r\ncrlf\ttab",
    `${LS}ls${PS}ps`,
    String.fromCharCode(0, 1, 0x1f, 0x7f, 0x85),
    MARKERS.join(""),
    `${String.fromCharCode(0x202a)}${String.fromCharCode(0x202e)}${String.fromCharCode(0x2066)}${String.fromCharCode(0x2069)}`,
    "emoji \u{1F600} and ü and 日本",
    `lone ${String.fromCharCode(0xd800)} high and ${String.fromCharCode(0xdc00)} low`,
    "```` backticks",
    "/* */ // comment-like",
  ];

  test.each(samples.map((sample) => [JSON.stringify(sample), sample]))("%s survives a round trip, double and single quoted", (_, sample) => {
    for (const quote of ['"', "'"] as const) {
      const literal = dartString(sample, quote);
      expect(literal.startsWith(quote) && literal.endsWith(quote)).toBe(true);
      expect(literal).not.toMatch(/[\r\n\u2028\u2029\u0085]/);
      expect(literal).not.toMatch(/[\ue000-\ue004\ue010\ue011\u202a-\u202e\u2066-\u2069]/);
      // Unescaped inside: no bare quote of its own kind, no bare `$`, no lone backslash.
      const inner = literal.slice(1, -1);
      expect(inner.replace(/\\[\s\S]/g, "")).not.toMatch(new RegExp(`[${quote === '"' ? '"' : "'"}$\\\\]`));
      expect(dartStringValue(literal)).toBe(sample);
    }
  });
});

describe("HG5-4: property names are the runtime keys (DAR-013)", () => {
  test("DAR-013's trigger and its relatives: a quoted name binds its decoded value", async () => {
    const text = await dart(
      `export interface K { "a${BS}u0062": number; "q${BS}"t": number; "${BS}x41": number; "nl${BS}nx": number; "ab": number; "a-b": number; plain: number }\nexport declare const k: K;`,
    );
    expect(bindings(text)).toEqual([
      ["JS$a_u0062", "ab"],
      ["JS$q_t", 'q"t'],
      ["JS$x41", "A"],
      ["JS$nl_nx", "nl\nx"],
      // `"ab"` binds the key `a\u0062` already binds: one property, the first
      // declaration kept (PLN-008).
      ["JS$a_b", "a-b"],
      ["k", "k"],
    ]);
  });

  test("a numeric name binds JavaScript's canonical key", async () => {
    const text = await dart(
      `export interface N { 0x10: number; 1e3: number; 1.50: number; 0b11: number; 0o17: number; 1_000: number; .5: number; 5.: number; 1e21: number }\nexport declare const n: N;`,
    );
    // A key with a dot cannot be an `@JS` name (HD-26): those read through `js_util`, with the same key.
    // `1_000` is the key `1e3` already binds: one property (PLN-008).
    expect(keysOf(text)).toEqual(["16", "1000", "1.5", "3", "15", "0.5", "5", "1e+21", "n"]);
  });

  test("class members: methods, accessors and statics", async () => {
    const text = await dart(
      `export declare class C { "q${BS}"t"(): void; get "g-h"(): number; set "g-h"(v: number); static "s${BS}x41": number; static 0x10: string }`,
    );
    const keys = Object.fromEntries(bindings(text));
    expect(keys["JS$q_t"]).toBe('q"t');
    expect(keys["JS$g_h"]).toBe("g-h");
    expect(keys["C_JS$s_x41"]).toBe("C.sA");
    // `16` is not an identifier: a path through it crashes dart2js, so the static is read through `js_util`.
    expect(keys["C_JS$0x10"]).toBeUndefined();
    expect(text).toContain('String get C_JS$0x10 => getProperty<String>(_C$object, "16");');
  });

  test("an object type literal's members", async () => {
    const text = await dart(`export declare const o: { "lit'${BS}"eral": number; 0x2: string; "${BS}x41"(): void };`);
    expect(Object.fromEntries(bindings(text))).toEqual({
      "JS$lit_eral": `lit'"eral`,
      "JS$0x2": "2",
      "JS$x41": "A",
      o: "o",
    });
  });

  test("enum members: names and const values", async () => {
    const text = await dart(
      `export declare enum E { "a-b" = 1, 0x10 = 2, 'x${BS}ny' = 3, plain = 4 }\nexport declare const enum C { "q${BS}"" = "v${BS}"1" }`,
    );
    // None of the keys is a path segment dart2js compiles (HD-26): each is read from the enum's object.
    expect(bindings(text)).toEqual([["_E$object", "E"]]);
    expect(text).toContain('num get E_JS$a_b => getProperty<num>(_E$object, "a-b");');
    expect(text).toContain('num get E_JS$0x10 => getProperty<num>(_E$object, "16");');
    expect(text).toContain('num get E_JS$x_ny => getProperty<num>(_E$object, "x\\ny");');
    expect(text).toContain('static const String JS$q = "v\\"1";');
  });

  test("a quoted name that looks like a computed key is a plain property, a real computed key stays unsupported (D-25)", async () => {
    const text = await dart(`export declare class C { "[x]": number; [Symbol.iterator](): void; ["lit-key"]: number }`);
    expect(bindings(text)).toEqual([["JS$x", "[x]"]]);
    expect(text).toContain("// Unsupported computed JavaScript member preserved in IR: [Symbol.iterator]");
    expect(text).toContain('// Unsupported computed JavaScript member preserved in IR: ["lit-key"]');
  });

  test("export specifiers: a string alias is the decoded name, in the public-name doc and in what resolves", async () => {
    await withTestProgram(
      {
        "dep.d.ts": `declare function f(): void;\nexport { f as "a-b", f as "q${BS}"t" };\n`,
        "main.d.ts": `export { "a-b" as x, "q${BS}"t" as y } from "./dep";\n`,
      },
      { inputs: ["dep.d.ts", "main.d.ts"] },
      ({ dart: output, diagnostics }) => {
        expect(diagnostics.filter((message) => message.includes("MODULE_EXPORT"))).toEqual([]);
        const dep = output.get("dep.d.ts")!;
        expect(dep).toContain('/// Public name `"a-b"` of `f` (`export { f as "a-b" }`).');
        expect(dep).toContain(`/// Public name \`"q${BS}"t"\` of \`f\``);
        const main = output.get("main.d.ts")!;
        expect(main).toContain("external void x();");
        expect(main).toContain("external void y();");
      },
    );
  });

  test("an ambient module's specifier is the decoded text", async () => {
    const text = await dart(`declare module "a${BS}x62" { export const m: number; }`);
    expect(bindings(text)).toEqual([["m", "ab.m"]]);
  });

  test("the key is read from the syntax tree, never the source text: the IR carries `jsName`", async () => {
    await withTestProgram(
      { "k.d.ts": `export interface K { "q${BS}"t": number; 0x10: number; plain: number }\n` },
      {},
      ({ program: linked }) => {
        const facet = [...linked.symbols.values()][0][0].facets[0];
        const properties = (facet.ir as unknown as { properties: { name: string; jsName?: string }[] }).properties;
        expect(properties.map(({ name, jsName }) => [name, jsName])).toEqual([
          [`"q${BS}"t"`, 'q"t'],
          ["0x10", "16"],
          ["plain", "plain"],
        ]);
      },
    );
  });
});

describe("HG5-5: literal values are decoded (T-11)", () => {
  const literalOf = (type: string) => {
    const ir = parseType(createTypeNode(type));
    expect(ir.kind).toBe(TypeKind.StringLiteral);
    return ir.literalValue;
  };

  test("T-11's trigger: `\"a\\\"b\"` is `a\"b`", () => {
    expect(literalOf(`"a${BS}"b"`)).toBe('a"b');
  });

  test.each([
    [`"${BS}x41"`, "A"],
    [`"${BS}u0041"`, "A"],
    [`"${BS}u{1F600}"`, "\u{1F600}"],
    [`"a${BS}nb"`, "a\nb"],
    [`"${BS}${BS}"`, BS],
    [`'it${BS}'s'`, "it's"],
    [`"${BS}0"`, "\0"],
    [`\`tick${BS}\`s\``, "tick`s"],
    ['""', ""],
    [`"plain"`, "plain"],
  ])("string literal type %s is %j", (type, value) => {
    expect(literalOf(type)).toBe(value);
  });

  test("the string enum's value is the decoded value too", () => {
    const node = createStatementNode(`enum E { A = "a${BS}"b", B = 'x${BS}x41', C = \`t${BS}nick\`, D = "plain" }`) as ts.EnumDeclaration;
    const members = parseEnum(node).members.map((member) => member.initializer);
    expect(members.map((initializer) => (initializer.kind === "string" ? initializer.value : undefined))).toEqual([
      'a"b',
      "xA",
      "t\nick",
      "plain",
    ]);
  });

  test("a const enum's decoded string reaches the Dart constant exactly", async () => {
    const text = await dart(`export declare const enum C { A = "a${BS}"b${BS}n", B = "${BS}x41" }`);
    expect(text).toContain('static const String A = "a\\"b\\n";');
    expect(text).toContain('static const String B = "A";');
  });
});
