import { spawnSync } from "child_process";
import { readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { createContext, runInContext } from "vm";
import * as esbuild from "esbuild";
import ts from "typescript";
import { beforeAll, describe, expect, test } from "vitest";
import { createMemoryFileSystem, generate } from "../../src/api/index";
import { scratchDirectory } from "./fixtures";

/**
 * The environment-agnostic core (D-40, API1-1, API1-9 c): everything reachable
 * from the `dart_bindgen` entry needs no Node built-in, no `process`, no
 * printing and no current directory. Four independent checks, because each
 * catches what the others cannot: the compiler's types, a browser bundle with
 * no aliases or shims, a scan of the bundled sources, and a run in a context
 * that has no Node globals at all.
 */

const ENTRY = resolve("src/api/index.ts");

const typecheck = (config: string) =>
  spawnSync(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-p", config], { encoding: "utf-8" });

describe("the core typechecks without Node's types", () => {
  test("tsconfig.core.json passes", () => {
    const result = typecheck("tsconfig.core.json");
    expect(result.stdout + result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  test("and the check would fail on Node's globals and built-ins (a control)", () => {
    const dir = scratchDirectory();
    writeFileSync(join(dir, "probe.ts"), 'import { readFileSync } from "fs";\nexport const here = process.cwd() + Buffer.from("x");\nexport { readFileSync };\n');
    writeFileSync(
      join(dir, "tsconfig.json"),
      JSON.stringify({
        extends: resolve("tsconfig.core.json"),
        compilerOptions: { rootDir: "/" },
        files: [ENTRY, join(dir, "probe.ts")],
      }),
    );
    const result = typecheck(join(dir, "tsconfig.json"));
    expect(result.status).not.toBe(0);
    expect(result.stdout).toMatch(/Cannot find (name 'process'|module 'fs')/);
  });
});

describe("the core bundles for the browser as it is", () => {
  let build: esbuild.BuildResult<{ metafile: true; write: false }>;
  beforeAll(async () => {
    // No alias, no inject, no define, no external, no stub: a Node built-in
    // anywhere in the graph is a build error on this platform.
    build = await esbuild.build({
      entryPoints: [ENTRY],
      bundle: true,
      format: "iife",
      globalName: "DartBindgen",
      platform: "browser",
      target: "es2022",
      write: false,
      metafile: true,
      logLevel: "silent",
      tsconfig: resolve("tsconfig.json"),
    });
  }, 60_000);

  test("without errors or warnings", () => {
    expect(build.errors).toEqual([]);
    expect(build.warnings).toEqual([]);
  });

  test("no source it bundles uses a Node global, a built-in module or the console", () => {
    const FORBIDDEN = new Set(["process", "Buffer", "console", "require", "__dirname", "__filename", "setImmediate"]);
    const sources = Object.keys(build.metafile.inputs).filter((input) => input.startsWith("src/"));
    expect(sources.length).toBeGreaterThan(50);
    expect(sources).not.toEqual(expect.arrayContaining([expect.stringMatching(/watch|cli|node|transpiler\.ts$/)]));
    const found: string[] = [];
    for (const input of sources) {
      const file = ts.createSourceFile(input, readFileSync(resolve(input), "utf-8"), ts.ScriptTarget.ES2022, true);
      const visit = (node: ts.Node): void => {
        if (ts.isIdentifier(node) && FORBIDDEN.has(node.text)) {
          const parent = node.parent;
          const isMemberName = ts.isPropertyAccessExpression(parent) && parent.name === node;
          const isKey = (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) && parent.name === node;
          if (!isMemberName && !isKey) found.push(`${input}: ${node.text}`);
        }
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const specifier = node.moduleSpecifier.text;
          if (/^(node:|fs|path|os|url|util|crypto|child_process|module|stream|events|worker_threads)(\/|$)/.test(specifier)) {
            found.push(`${input}: import ${specifier}`);
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(file);
    }
    expect(found).toEqual([]);
  });

  describe("and runs in a context with no Node globals", () => {
    const CASES = [
      ["h3", "def_files/h3/h3.d.ts"],
      ["Leaflet", "def_files/leaflet/leaflet.d.ts"],
    ] as const;
    const calls: unknown[][] = [];

    test.each(CASES.flatMap(([name, file]) => (["package:js", "js_interop"] as const).map((target) => [name, file, target] as const)))(
      "%s (%s) as %s equals Node's result",
      async (name, file, target) => {
        const source = readFileSync(resolve(file), "utf-8");
        const path = `/${name}.d.ts`;
        // Only what a browser provides (`structuredClone` is a web standard,
        // not a Node API). `process`, `Buffer`, `require` and `fs` are absent;
        // the console records any attempt to print.
        const record = (...args: unknown[]) => void calls.push(args);
        const sandbox = createContext({
          TextEncoder,
          TextDecoder,
          structuredClone,
          console: { log: record, info: record, warn: record, error: record, debug: record },
        });
        runInContext(build.outputFiles[0].text, sandbox);
        expect(runInContext("typeof process + typeof Buffer + typeof require", sandbox)).toBe("undefinedundefinedundefined");

        sandbox.input = { path, source, target };
        const text: string = await runInContext(
          `(async () => {
            const fileSystem = DartBindgen.createMemoryFileSystem({ [input.path]: input.source });
            return JSON.stringify(await DartBindgen.generate({ fileSystem, inputs: [input.path], target: input.target }));
          })()`,
          sandbox,
        );
        const inNode = await generate({ fileSystem: createMemoryFileSystem({ [path]: source }), inputs: [path], target });

        expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(inNode)));
        expect(JSON.parse(text).files.length).toBeGreaterThan(0);
        expect(calls).toEqual([]);
      },
      120_000,
    );
  });
});
