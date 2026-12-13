import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { renderTestProject } from "../linker/test-project";

/**
 * CA-23: fixes registered before the hardening gate that worked but had no test of their own. Each case is the
 * finding's trigger, asserted on the output text (or the backend diagnostic) it fixed.
 */
const dart = async (source: string) => {
  const result = await Transpiler.transpileFromString(source, { fileName: "/lib.d.ts" });
  expect(result.errors).toEqual([]);
  return result.content;
};

describe("registered fixes without a test until HG-8 (CA-23)", () => {
  test("P-18: a `this` parameter is not a parameter of the Dart function type", async () => {
    const content = await dart(
      [
        "export declare function on(handler: (this: Window, ev: number) => void): void;",
        "export declare type H = (this: Element, x: string) => number;",
        "export declare function bare(handler: (this: void) => void): void;",
      ].join("\n"),
    );
    expect(content).toContain("external void on(void Function(num) handler);");
    expect(content).toContain("typedef H = num Function(String x);");
    expect(content).toContain("external void bare(void Function() handler);");
    expect(content).not.toMatch(/Function\([^)]*\bWindow\b/);
  });

  test("E-20: a TypeScript abstract class is a Dart abstract class that keeps its constructor", async () => {
    const content = await dart("export declare abstract class Shape { abstract area(): number; constructor(name: string); }");
    expect(content).toContain('@JS("Shape")\nabstract class Shape {');
    expect(content).toContain("external Shape(String name);");
    expect(content).toContain("external num area();");
  });

  test("E-44: a module class bound to a bare global dart2js implements natively is reported", async () => {
    const report = await renderTestProject({
      "audio.d.ts": "export declare class AudioContext { x: number }\nexport declare class Mixer { y: number }\n",
    });
    const diagnostics = [...report.files.values()].flatMap((file) => file.diagnostics);
    const conflicts = diagnostics.filter((diagnostic) => diagnostic.code === "NATIVE_NAME_CONFLICT");
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].message).toContain("'AudioContext'");
    expect(conflicts[0].message).toContain("--js-root");
  });

  test("E-44: a root qualifies the path, so nothing is reported", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-e44-"));
    try {
      const file = join(root, "audio.d.ts");
      writeFileSync(file, "export declare class AudioContext { x: number }\n");
      const report = await new Transpiler({ files: [file], outDir: join(root, "out"), jsRoot: "Lib" }).render();
      const [library] = [...report.files.values()];
      expect(library.content).toContain('@JS("Lib.AudioContext")');
      expect(library.diagnostics.filter((diagnostic) => diagnostic.code === "NATIVE_NAME_CONFLICT")).toEqual([]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("REL-012: NonNullable<void> | null does not emit illegal void?", async () => {
    const content = await dart(
      "export declare function nn(x: NonNullable<void> | null, y?: NonNullable<void>): void;\n",
    );
    expect(content).not.toContain("void?");
    expect(content).toContain("external void nn(void x, [void y]);");
  });

  test("REL-006: token-prefixed unsafe top-level function still registers its declared name so SDK imports qualify", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-rel006-"));
    try {
      const file = join(root, "win.d.ts");
      writeFileSync(
        file,
        'declare function Window(): HTMLElement;\nexport { Window as "a.b" };\nexport declare function useWin(w: globalThis.Window): void;\n',
      );
      const report = await new Transpiler({ files: [file], outDir: join(root, "out"), jsRoot: "Root" }).render();
      const [library] = [...report.files.values()];
      expect(library.content).toContain("import 'dart:html' as html;");
      expect(library.content).toContain("external void useWin(html.Window w);");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("REL-003: package:js structural shape matching keys by JS name for keyword and quoted properties", async () => {
    const content = await dart(
      [
        'export interface Shape { default: string; "a-b": number; }',
        'export declare class Impl { default: string; "a-b": number; extra: boolean; }',
      ].join("\n"),
    );
    expect(content).toContain("class Impl implements Shape {");
  });
});
