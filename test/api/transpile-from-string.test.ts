import { describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { createMemoryFileSystem, generate } from "../../src/api/index";

/**
 * `Transpiler.transpileFromString` is an internal wrapper over `generate()`
 * (API1-6). Its `errors` now include the backend's diagnostics (I-02).
 */
describe("transpileFromString over the public pipeline", () => {
  test("lists backend diagnostics among its errors", async () => {
    const result = await Transpiler.transpileFromString("export declare class Host extends Error {}\n", {
      fileName: "/probe.d.ts",
      target: "js_interop",
    });
    expect(result.errors.map((error) => [error.code, error.file])).toEqual([["HERITAGE_DROPPED", "/probe.d.ts"]]);
    expect(result.content).toContain("extension type Host");
  });

  test("reports syntax errors with their position yet still renders the recovered program", async () => {
    const result = await Transpiler.transpileFromString("export declare const ok: number;\nexport declare const bad: ;\n");
    expect(result.errors.map((error) => [error.code, error.line, error.column])).toEqual([["TS1110", 2, 27]]);
    expect(result.content).toContain("ok");
  });

  test("link and resolution findings are reports, not errors", async () => {
    const result = await Transpiler.transpileFromString('import { Gone } from "gone";\nexport declare const x: Gone;\n');
    expect(result.errors).toEqual([]);
    expect(result.program?.report.broken).toBeGreaterThan(0);
  });

  test("renders what generate() renders, from the same configuration", async () => {
    const source = "export declare class A { b(): B }\nexport declare class B {}\n";
    const wrapped = await Transpiler.transpileFromString(source, { fileName: "lib.d.ts" });
    const direct = await generate({
      fileSystem: createMemoryFileSystem({ "/lib.d.ts": source }),
      inputs: ["/lib.d.ts"],
      basePath: "/",
    });
    expect(wrapped.content).toBe(direct.files[0].content);
  });
});
