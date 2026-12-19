import { spawnSync } from "child_process";
import { copyFileSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { beforeAll, describe, expect, test } from "vitest";
import { scratchDirectory } from "./fixtures";
import { readmeExamples } from "./readmeExamples";

/**
 * The package as a user receives it (API1-7, API1-9 g): built into a scratch
 * directory, packed, unpacked into a scratch project and used from there. The
 * dependencies are the repository's own, linked in, so nothing is downloaded.
 */

const run = (command: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) =>
  spawnSync(command, args, { cwd, encoding: "utf-8", env: { ...process.env, ...env } });

let pack: string; // the directory npm packs
let project: string; // the consumer, with the tarball unpacked in node_modules
let listing: string[];

beforeAll(() => {
  const root = scratchDirectory("dart-bindgen-package-");
  pack = join(root, "pack");
  project = join(root, "project");
  mkdirSync(pack, { recursive: true });

  const build = run(process.execPath, [resolve("node_modules/tsup/dist/cli-default.js"), "--out-dir", join(pack, "dist")], resolve("."));
  expect(build.status, build.stdout + build.stderr).toBe(0);
  for (const file of ["package.json", "README.md", "LICENSE"]) copyFileSync(resolve(file), join(pack, file));

  const packed = run("npm", ["pack", "--ignore-scripts", "--json"], pack);
  expect(packed.status, packed.stderr).toBe(0);
  const [info] = JSON.parse(packed.stdout) as { filename: string; files: { path: string }[] }[];
  listing = info.files.map((file) => file.path).sort();

  const installed = join(project, "node_modules/dart_bindgen");
  mkdirSync(installed, { recursive: true });
  const unpacked = run("tar", ["-xzf", join(pack, info.filename), "-C", installed, "--strip-components=1"], pack);
  expect(unpacked.status, unpacked.stderr).toBe(0);
  // The runtime dependencies, as `npm install` would have placed them.
  for (const dependency of ["ts-morph", "fast-glob", "yargs"]) {
    symlinkSync(resolve("node_modules", dependency), join(project, "node_modules", dependency));
  }
  writeFileSync(join(project, "package.json"), JSON.stringify({ name: "consumer", type: "module", private: true }));
}, 120_000);

describe("what npm packs", () => {
  test("only dist/ and the package metadata", () => {
    expect(listing.filter((path) => !path.startsWith("dist/"))).toEqual(["LICENSE", "README.md", "package.json"]);
    expect(listing).toEqual(
      expect.arrayContaining(["dist/cli.js", "dist/index.js", "dist/index.d.ts", "dist/node.js", "dist/node.d.ts"]),
    );
    // No source, test, fixture or instrument ships (D-13).
    expect(listing.filter((path) => /\.(ts|mts)$/.test(path) && !path.endsWith(".d.ts"))).toEqual([]);
    expect(listing.some((path) => /viz|graph|\.map$/.test(path))).toBe(false);
  });

  test("the declarations name no compiler: no ts-morph, TypeScript or IR in a public type", () => {
    const dist = join(project, "node_modules/dart_bindgen/dist");
    const declarations = readdirSync(dist).filter((name) => name.endsWith(".d.ts"));
    expect(declarations.length).toBeGreaterThanOrEqual(3);
    for (const name of declarations) {
      const text = readFileSync(join(dist, name), "utf-8");
      expect(text, name).not.toMatch(/from ["'](ts-morph|typescript|@ts-morph\/common)["']/);
      expect(text, name).not.toMatch(/\b(SourceFile|IRDecl\w*|IRType\w*|IRNode\w*)\b|\bts\.\w/);
    }
  });
});

describe("what each entry loads", () => {
  /** Every module specifier the entry's built files import, following the relative ones. */
  const importsOfEntry = (entry: string) => {
    const dist = join(project, "node_modules/dart_bindgen/dist");
    const external = new Set<string>();
    const seen = new Set<string>();
    const queue = [entry];
    while (queue.length > 0) {
      const file = queue.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const text = readFileSync(join(dist, file), "utf-8");
      for (const [, specifier] of text.matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?\bfrom\s*"([^"]+)"|(?:^|\n)\s*import\s*"([^"]+)"|import\("([^"]+)"\)/g)) {
        const target = specifier ?? "";
        if (target.startsWith("./")) queue.push(target.slice(2));
        else if (target) external.add(target);
      }
    }
    return [...external].sort();
  };

  test("the library entry loads ts-morph and nothing else outside itself", () => {
    expect(importsOfEntry("index.js")).toEqual(["ts-morph"]);
  });

  test("the node entry is fast-glob and Node's own modules: it loads no compiler", () => {
    expect(importsOfEntry("node.js")).toEqual(["fast-glob", "fs", "fs/promises", "path"]);
  });
});

describe("importing the packed package", () => {
  const script = (name: string, body: string) => {
    writeFileSync(join(project, name), body);
    return run(process.execPath, [name], project);
  };

  test("prints nothing and leaves the exit code alone", () => {
    const result = script(
      "import.mjs",
      'import "dart_bindgen"; import "dart_bindgen/node"; import * as core from "dart_bindgen"; process.stdout.write(`${Object.keys(core).sort().join(",")}|${process.exitCode}`);\n',
    );
    expect(result.stderr).toBe("");
    expect(result.status).toBe(0);
    expect(result.stdout).toBe("DEFAULT_TARGET,DartBindgenError,OUTPUT_TARGETS,createMemoryFileSystem,formatReport,generate,getStandardLibrary,linkPackage|undefined");
  });

  test("deep imports and require() are blocked: ESM only, two entries", () => {
    const deep = script("deep.mjs", 'await import("dart_bindgen/dist/index.js").catch((error) => process.stdout.write(error.code));\n');
    expect(deep.stdout).toBe("ERR_PACKAGE_PATH_NOT_EXPORTED");
    const cjs = run(process.execPath, ["-e", 'try { require("dart_bindgen"); } catch (error) { process.stdout.write(error.code); }'], project);
    expect(cjs.stdout).toBe("ERR_PACKAGE_PATH_NOT_EXPORTED");
    const meta = script("meta.mjs", 'import meta from "dart_bindgen/package.json" with { type: "json" }; process.stdout.write(meta.name);\n');
    expect(meta.stdout).toBe("dart_bindgen");
  });

  test("a .d.ts generates the same Dart from memory and from disk (acceptance 5)", () => {
    const result = script(
      "generate.mjs",
      `
      import { writeFileSync } from "node:fs";
      import { resolve } from "node:path";
      import { createMemoryFileSystem, generate } from "dart_bindgen";
      import { createNodeFileSystem, toCorePath } from "dart_bindgen/node";
      const source = "export declare class Counter { count: number; next(): number }\\nexport declare function make(): Counter;\\n";
      writeFileSync("lib.d.ts", source);
      const input = toCorePath(resolve("lib.d.ts"));
      const disk = await generate({ fileSystem: createNodeFileSystem(), inputs: [input] });
      const memory = await generate({ fileSystem: createMemoryFileSystem({ [input]: source }), inputs: [input] });
      process.stdout.write(JSON.stringify({ same: JSON.stringify(disk) === JSON.stringify(memory), ok: disk.ok, files: disk.files.map((file) => file.path), has: disk.files[0].content.includes("class Counter") }));
      `,
    );
    expect(result.stderr).toBe("");
    expect(JSON.parse(result.stdout)).toEqual({ same: true, ok: true, files: ["lib.dart"], has: true });
  });

  test("the bin still runs the CLI", () => {
    const result = run(process.execPath, [join(project, "node_modules/dart_bindgen/dist/cli.js"), "--version"], project);
    expect(result.status).toBe(0);
    expect(result.stdout.trim()).toBe(JSON.parse(readFileSync(resolve("package.json"), "utf-8")).version);
  });
});

describe("a consumer typechecks against the built declarations", () => {
  const CONSUMER = `
import { createMemoryFileSystem, formatReport, generate, getStandardLibrary, linkPackage, DartBindgenError, OUTPUT_TARGETS } from "dart_bindgen";
import type { Diagnostic, GenerateOptions, GenerateResult, GeneratedFile, LogLevel, MemoryFileSystem, OutputTarget, ReportLine } from "dart_bindgen";
import { collectInputs, createNodeFileSystem, fromCorePath, toCorePath, writeFiles } from "dart_bindgen/node";

const fileSystem: MemoryFileSystem = createMemoryFileSystem({ "/p/lib.d.ts": "export declare const x: number;" });
linkPackage(fileSystem, "@types/geojson", { "index.d.ts": "export {};" });
const options: GenerateOptions = { fileSystem, inputs: ["/p/lib.d.ts"], target: "js_interop" satisfies OutputTarget, log: (line: string, level: LogLevel) => void [line, level] };
export async function main(): Promise<string[]> {
  const result: GenerateResult = await generate(options);
  const errors: Diagnostic[] = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
  const file: GeneratedFile | undefined = result.files[0];
  const library = getStandardLibrary();
  const disk = await generate({ fileSystem: createNodeFileSystem(), inputs: (await collectInputs(["*.d.ts"])).files });
  await writeFiles(disk.files, "out", { onWrite: (item, target) => void [item.path, target] });
  const broken: number = result.reports.link.broken + result.reports.resolution.unresolved.length;
  const lines: ReportLine[] = formatReport(result, { verbose: true, outputPath: (item: GeneratedFile) => item.path, displayPath: (item: string) => item });
  const stderr: string = lines.filter((line) => line.level !== "info").map((line) => line.stage + line.text).join();
  return [file?.content ?? "", stderr, library.typescriptVersion, String(errors.length), String(broken), OUTPUT_TARGETS.join(), fromCorePath(toCorePath("/a")), String(DartBindgenError.name)];
}
`;
  const check = (file: string, extra: Record<string, unknown>) => {
    writeFileSync(join(project, file), CONSUMER);
    writeFileSync(
      join(project, `tsconfig.${file}.json`),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, target: "ES2022", lib: ["ES2022"], types: [], skipLibCheck: false, ...extra },
        files: [file],
      }),
    );
    return run(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-p", `tsconfig.${file}.json`], project);
  };

  test("with bundler resolution, no Node types and no skipLibCheck", () => {
    const result = check("consumer.ts", { module: "ESNext", moduleResolution: "Bundler" });
    expect(result.stdout + result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  test("as an ES module under node16 resolution", () => {
    const result = check("consumer.mts", { module: "NodeNext", moduleResolution: "NodeNext" });
    expect(result.stdout + result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  test("and so does every example in the README's library section", () => {
    readmeExamples.forEach((example, index) => writeFileSync(join(project, `readme${index}.ts`), `${example}\nexport {};\n`));
    writeFileSync(
      join(project, "tsconfig.readme.json"),
      JSON.stringify({
        compilerOptions: { strict: true, noEmit: true, target: "ES2022", module: "ESNext", moduleResolution: "Bundler", lib: ["ES2022", "DOM"], types: [] },
        files: readmeExamples.map((_, index) => `readme${index}.ts`),
      }),
    );
    expect(readmeExamples).toHaveLength(6);
    const result = run(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-p", "tsconfig.readme.json"], project);
    expect(result.stdout + result.stderr).toBe("");
    expect(result.status).toBe(0);
  });

  test("and a deep import does not typecheck", () => {
    writeFileSync(join(project, "deep.ts"), 'import { generate } from "dart_bindgen/dist/index.js";\nvoid generate;\n');
    writeFileSync(
      join(project, "tsconfig.deep.json"),
      JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: "ESNext", moduleResolution: "Bundler", types: [] }, files: ["deep.ts"] }),
    );
    const result = run(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-p", "tsconfig.deep.json"], project);
    expect(result.status).not.toBe(0);
    expect(result.stdout).toMatch(/dart_bindgen\/dist\/index\.js/);
  });
});
