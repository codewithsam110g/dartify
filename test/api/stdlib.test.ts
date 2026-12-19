import { mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { ts } from "ts-morph";
import { afterAll, describe, expect, test } from "vitest";
import { createMemoryFileSystem, generate, getStandardLibrary } from "../../src/api/index";
import { createNodeFileSystem, toCorePath } from "../../src/api/node";

/** TypeScript's standard library is built in and exported (API1-5, API1-9 f). */

describe("getStandardLibrary", () => {
  const library = getStandardLibrary();

  test("names the TypeScript version it belongs to", () => {
    expect(library.typescriptVersion).toBe(ts.version);
    expect(library.typescriptVersion).toMatch(/^\d+\.\d+\.\d+/);
  });

  test("contains lib.es5.d.ts and lib.dom.d.ts with their text", () => {
    expect(Object.keys(library.files)).toEqual(expect.arrayContaining(["lib.es5.d.ts", "lib.dom.d.ts", "lib.d.ts"]));
    expect(library.files["lib.es5.d.ts"]).toContain("interface Array<T>");
    expect(library.files["lib.dom.d.ts"]).toContain("interface HTMLElement");
  });

  test("holds every lib file the compiler knows, and only lib files", () => {
    const names = Object.keys(library.files);
    expect(names.length).toBeGreaterThan(80);
    expect(names.every((name) => /^lib(\..+)?\.d\.ts$/.test(name))).toBe(true);
    // Every `/// <reference lib>` between them resolves inside the set.
    for (const text of Object.values(library.files)) {
      for (const [, reference] of text.matchAll(/\/\/\/\s*<reference lib="([^"]+)"/g)) {
        expect(names, `lib ${reference}`).toContain(`lib.${reference}.d.ts`);
      }
    }
  });

  test("is shared and frozen", () => {
    expect(getStandardLibrary()).toBe(library);
    expect(Object.isFrozen(library)).toBe(true);
    expect(Object.isFrozen(library.files)).toBe(true);
    expect(library.directory).toBe("/node_modules/typescript/lib");
  });
});

describe("the library resolves identically in memory and on disk", () => {
  const roots: string[] = [];
  afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

  const source = [
    "export declare function title(element: HTMLElement): string;",
    "export declare function find(document: Document, id: string): HTMLElement | null;",
    "export declare const handlers: Map<string, (event: Event) => void>;",
    "",
  ].join("\n");

  test("DOM types map to the same Dart in both", async () => {
    const root = mkdtempSync(join(tmpdir(), "dart-bindgen-stdlib-"));
    roots.push(root);
    writeFileSync(join(root, "dom.d.ts"), source);
    const file = toCorePath(join(root, "dom.d.ts"));

    for (const target of ["package:js", "js_interop"] as const) {
      const onDisk = await generate({ fileSystem: createNodeFileSystem(), inputs: [file], target });
      const inMemory = await generate({ fileSystem: createMemoryFileSystem({ [file]: source }), inputs: [file], target });
      expect(inMemory.files, target).toEqual(onDisk.files);
      expect(inMemory.diagnostics, target).toEqual(onDisk.diagnostics);
      expect(inMemory.reports.resolution.stdlibFiles, target).toEqual(onDisk.reports.resolution.stdlibFiles);
      expect(inMemory.reports.resolution.stdlibFiles).toContain("/node_modules/typescript/lib/lib.dom.d.ts");
      expect(inMemory.files[0].content).toMatch(target === "js_interop" ? /HTMLElement/ : /HtmlElement/);
    }
  });

  test("nothing needs installing: an empty file system still has the library", async () => {
    const result = await generate({
      fileSystem: createMemoryFileSystem({ "/only.d.ts": "export declare const e: HTMLElement;\n" }),
      inputs: ["/only.d.ts"],
    });
    expect(result.diagnostics.filter((d) => d.phase === "link")).toEqual([]);
  });
});
