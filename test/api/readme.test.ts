import { spawnSync } from "child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import * as esbuild from "esbuild";
import { describe, expect, onTestFinished, test } from "vitest";
import { readmeExamples } from "./readmeExamples";

/**
 * The README's "Use as a library" examples: the ones that need no disk are run
 * here; all of them are typechecked against the built declarations in
 * `package.test.ts` (API1-10).
 */

const blocks = readmeExamples;

describe("the README's library examples", () => {
  test("there are examples for memory, disk, diagnostics, the formatted report, linking and the standard library", () => {
    expect(blocks).toHaveLength(6);
    expect(blocks.map((block) => block.match(/\b(createNodeFileSystem|formatReport|linkPackage|getStandardLibrary|result\.diagnostics)\b/)?.[1])).toEqual([
      undefined,
      "createNodeFileSystem",
      "result.diagnostics",
      "formatReport",
      "linkPackage",
      "getStandardLibrary",
    ]);
  });

  test("the examples that need no disk run, and print what they say", async () => {
    // Below the repository (git-ignored `output/`), so the bundle's own imports resolve.
    const dir = join(resolve("output"), `readme-${process.pid}`);
    mkdirSync(dir, { recursive: true });
    onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
    const run = async (index: number, setup = "") => {
      const bundle = await esbuild.build({
        stdin: { contents: `${setup}\n${blocks[index].replace(/^declare const .*$/gm, "")}`, resolveDir: dir, loader: "ts" },
        bundle: true,
        packages: "external",
        format: "esm",
        platform: "node",
        write: false,
        logLevel: "silent",
        alias: { dart_bindgen: resolve("src/api/index.ts") },
        tsconfig: resolve("tsconfig.json"),
        // esbuild keeps the scratch module's own `await` at the top level.
        target: "node22",
      });
      const file = join(dir, `run${index}.mjs`);
      writeFileSync(file, bundle.outputFiles[0].text);
      const result = spawnSync(process.execPath, [file], { encoding: "utf-8" });
      expect(result.stderr, `example ${index}`).toBe("");
      expect(result.status, `example ${index}`).toBe(0);
      return result.stdout;
    };

    const memory = await run(0);
    expect(memory).toContain("lib.dart\n");
    expect(memory).toContain("external num add(num a, num b);");

    const diagnostics = (await run(2)).trim().split("\n");
    expect(diagnostics.some((line) => line.startsWith("warning HERITAGE_DROPPED /p/lib.d.ts"))).toBe(true);
    expect(diagnostics.some((line) => line.startsWith("warning MODULE_NOT_FOUND /p/lib.d.ts"))).toBe(true);

    // The linking example needs the typings it names; give it the real ones.
    const geojson = readFileSync(resolve("node_modules/geojson-typings/index.d.ts"), "utf-8");
    const leaflet = readFileSync(resolve("def_files/leaflet/leaflet.d.ts"), "utf-8");
    const linked = await run(4, `const leaflet = ${JSON.stringify(leaflet)}; const geojson = ${JSON.stringify(geojson)};`);
    expect(linked.trim().split("\n")[0]).toBe("[]");
    // The linked package's declarations the input uses are generated and emitted too (D-45).
    expect(linked).toContain("node_modules/@types/geojson/index.dart");

    const formatted = (await run(3)).trim().split("\n");
    expect(formatted.some((line) => line.startsWith("[analysis/info] "))).toBe(true);
    expect(formatted).toContain("[summary/info] Module resolution: 0 unresolved references");
    expect(formatted).toContain("[summary/warn] ⚠️  Emission: 1 diagnostic(s)");

    const library = (await run(5)).trim().split("\n");
    expect(library[0]).toMatch(/^\d+\.\d+\.\d+/);
    expect(library[1]).toBe("true");
  }, 120_000);
});
