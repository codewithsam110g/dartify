import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createMemoryFileSystem,
  DartBindgenError,
  generate,
  type Diagnostic,
  type GenerateOptions,
} from "../../src/api/index";

/** `generate()` over an in-memory file system (API1-2, API1-3). */

const run = (files: Record<string, string>, inputs: string[], extra: Partial<GenerateOptions> = {}) =>
  generate({ fileSystem: createMemoryFileSystem(files), inputs, ...extra });

afterEach(() => vi.restoreAllMocks());

describe("a successful run", () => {
  test("returns the Dart library, ok, with no diagnostics", async () => {
    const result = await run({ "/p/lib.d.ts": "export declare function add(a: number, b: number): number;\n" }, ["/p/lib.d.ts"]);
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toEqual([]);
    expect(result.files).toHaveLength(1);
    const [file] = result.files;
    expect(file.path).toBe("lib.dart");
    expect(file.source).toBe("/p/lib.d.ts");
    expect(file.symbolCount).toBe(1);
    expect(file.diagnostics).toEqual([]);
    expect(file.content).toContain("external num add(num a, num b);");
  });

  test("output paths are relative to the deepest directory holding every input", async () => {
    const result = await run(
      { "/p/a/x.d.ts": "export declare const x: number;\n", "/p/b/c/y.d.ts": "export declare const y: number;\n" },
      ["/p/a/x.d.ts", "/p/b/c/y.d.ts"],
    );
    expect(result.files.map((file) => file.path)).toEqual(["a/x.dart", "b/c/y.dart"]);
  });

  test("basePath moves the root outputs are relative to", async () => {
    const files = { "/p/types/lib.d.ts": "export declare const x: number;\n" };
    expect((await run(files, ["/p/types/lib.d.ts"])).files[0].path).toBe("lib.dart");
    expect((await run(files, ["/p/types/lib.d.ts"], { basePath: "/p" })).files[0].path).toBe("types/lib.dart");
  });

  test("several libraries share one support library, which has no source file", async () => {
    const result = await run(
      {
        "/p/a.d.ts": "export declare function load(): Promise<string>;\n",
        "/p/b.d.ts": "export declare function when(): Date;\n",
      },
      ["/p/a.d.ts", "/p/b.d.ts"],
    );
    expect(result.files.map((file) => file.path)).toEqual(["a.dart", "b.dart", "dart_bindgen_support.dart"]);
    const support = result.files[2];
    expect(support.source).toBeUndefined();
    expect(support.symbolCount).toBe(0);
  });

  test("the target and the JS root reach the backend", async () => {
    const source = "export declare class Widget { size: number }\n";
    const files = { "/p/lib.d.ts": source };
    const packageJs = (await run(files, ["/p/lib.d.ts"])).files[0].content;
    const jsInterop = (await run(files, ["/p/lib.d.ts"], { target: "js_interop" })).files[0].content;
    expect(packageJs).toContain("package:js/js.dart");
    expect(jsInterop).toContain("dart:js_interop");
    const rooted = (await run(files, ["/p/lib.d.ts"], { jsRoot: "THREE" })).files[0].content;
    expect(rooted).toContain('@JS("THREE.Widget")');
  });

  test("a result is plain data: it survives a JSON round trip", async () => {
    const result = await run({ "/p/lib.d.ts": "export declare const x: Missing;\n" }, ["/p/lib.d.ts"]);
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });
});

describe("generation failures (HD-13)", () => {
  const files = {
    "/p/ok.d.ts": "export declare const fine: string;\n",
    "/p/bad.d.ts": "export declare const ok: number;\nexport declare const bad: ;\n",
  };

  test("a syntax error is a failed result with its position, and no file at all", async () => {
    const result = await run(files, ["/p/ok.d.ts", "/p/bad.d.ts"]);
    expect(result.ok).toBe(false);
    expect(result.files).toEqual([]);
    expect(result.diagnostics).toEqual([
      {
        severity: "error",
        phase: "syntax",
        code: "TS1110",
        message: "Type expected.",
        file: "/p/bad.d.ts",
        line: 2,
        column: 27,
      },
    ]);
  });

  test("every syntax error is reported, in every file", async () => {
    const result = await run(
      { "/p/a.d.ts": "export declare const a: ;\n", "/p/b.d.ts": "declare function (\n" },
      ["/p/a.d.ts", "/p/b.d.ts"],
    );
    expect(result.ok).toBe(false);
    const files = result.diagnostics.filter((d) => d.phase === "syntax").map((d) => d.file);
    expect(new Set(files)).toEqual(new Set(["/p/a.d.ts", "/p/b.d.ts"]));
    expect(result.diagnostics.every((d) => d.severity === "error" && d.line !== undefined && d.column !== undefined)).toBe(true);
  });

  test("a syntax error in a file an input imports fails the run too (HD-16)", async () => {
    const result = await run(
      { "/p/main.d.ts": 'import { T } from "./dep";\nexport declare const x: T;\n', "/p/dep.d.ts": "export type T = ;\n" },
      ["/p/main.d.ts"],
    );
    expect(result.ok).toBe(false);
    expect(result.diagnostics.map((d) => d.file)).toEqual(["/p/dep.d.ts"]);
  });

  test("the reports of a failed run still come back", async () => {
    const result = await run(files, ["/p/ok.d.ts", "/p/bad.d.ts"]);
    expect(result.reports.resolution.inputFiles).toEqual(["/p/bad.d.ts", "/p/ok.d.ts"]);
  });
});

describe("warnings beside the files (D-09)", () => {
  test("a module that is not found, and the reference that degrades with it", async () => {
    const result = await run(
      { "/p/lib.d.ts": 'import { Gone } from "gone-pkg";\nexport declare const x: Gone;\n' },
      ["/p/lib.d.ts"],
    );
    expect(result.ok).toBe(true);
    const byCode = (code: string): Diagnostic[] => result.diagnostics.filter((d) => d.code === code);
    expect(byCode("MODULE_NOT_FOUND")).toEqual([
      expect.objectContaining({ severity: "warning", phase: "resolution", file: "/p/lib.d.ts" }),
    ]);
    expect(byCode("MODULE_NOT_FOUND")[0].message).toContain('"gone-pkg"');
    expect(byCode("REFERENCE_UNRESOLVED")).toHaveLength(1);
    expect(byCode("REFERENCE_UNRESOLVED")[0]).toMatchObject({ phase: "link", file: "/p/lib.d.ts" });
    expect(result.reports.resolution.unresolved).toHaveLength(1);
    expect(result.reports.link.broken).toBeGreaterThan(0);
  });

  test("backend notes are listed per file and in the run's diagnostics (I-02)", async () => {
    const result = await run(
      { "/p/x.d.ts": "export declare class Host extends Error {}\n" },
      ["/p/x.d.ts"],
      { target: "js_interop" },
    );
    expect(result.ok).toBe(true);
    const note = result.diagnostics.find((d) => d.code === "HERITAGE_DROPPED");
    expect(note).toEqual({
      severity: "warning",
      phase: "emit",
      code: "HERITAGE_DROPPED",
      message: "Host: Error has no Dart extension type to implement",
      file: "/p/x.d.ts",
    });
    expect(result.files[0].diagnostics).toEqual([note]);
  });
});

describe("arguments are checked, not guessed", () => {
  const files = { "/p/lib.d.ts": "export declare const x: number;\n", "/p/notes.txt": "x" };
  const code = async (options: Partial<GenerateOptions>) => {
    try {
      await generate({ fileSystem: createMemoryFileSystem(files), inputs: ["/p/lib.d.ts"], ...options });
    } catch (error) {
      expect(error).toBeInstanceOf(DartBindgenError);
      return (error as DartBindgenError).code;
    }
    return undefined;
  };

  test.each([
    ["no inputs", { inputs: [] }, "INVALID_FILES"],
    ["an input that is not in the file system", { inputs: ["/p/nope.d.ts"] }, "INPUT_NOT_FOUND"],
    ["a relative input", { inputs: ["p/lib.d.ts"] }, "INVALID_INPUT"],
    ["an input that is not a declaration file", { inputs: ["/p/notes.txt"] }, "INVALID_INPUT"],
    ["an empty input", { inputs: [""] }, "INVALID_FILE_PATH"],
    ["an unknown target", { target: "dart2" as never }, "INVALID_INPUT"],
    ["a relative base path", { basePath: "p" }, "INVALID_INPUT"],
    ["an input outside the base path", { basePath: "/q" }, "INPUT_OUTSIDE_BASE_PATH"],
    ["a relative tsconfig", { tsconfig: "tsconfig.json" }, "INVALID_INPUT"],
    ["something that is not a file system", { fileSystem: {} as never }, "INVALID_INPUT"],
  ])("rejects %s", async (_, options, expected) => {
    expect(await code(options)).toBe(expected);
  });

  test("a tsconfig that is not in the file system fails with the compiler's own message", async () => {
    await expect(
      generate({ fileSystem: createMemoryFileSystem(files), inputs: ["/p/lib.d.ts"], tsconfig: "/p/tsconfig.json" }),
    ).rejects.toThrow(/not found/i);
  });
});

describe("a tsconfig is read through the file system", () => {
  const files = {
    "/p/types/lib.d.ts": 'import { Thing } from "@alias/thing";\nexport declare const x: Thing;\n',
    "/p/shared/thing.d.ts": "export interface Thing { n: number }\n",
    "/p/tsconfig.json": JSON.stringify({
      compilerOptions: { baseUrl: ".", paths: { "@alias/*": ["shared/*"] } },
    }),
  };

  test("its paths resolve what the default configuration cannot", async () => {
    const without = await run(files, ["/p/types/lib.d.ts"]);
    expect(without.diagnostics.map((d) => d.code)).toContain("MODULE_NOT_FOUND");

    const withConfig = await run(files, ["/p/types/lib.d.ts"], { tsconfig: "/p/tsconfig.json" });
    expect(withConfig.ok).toBe(true);
    expect(withConfig.diagnostics.map((d) => d.code)).not.toContain("MODULE_NOT_FOUND");
    expect(withConfig.reports.resolution.packageDependencies).toEqual(["/p/shared/thing.d.ts"]);
  });
});

describe("the current directory is a value the file system supplies (F1)", () => {
  const files = {
    "/project/node_modules/@types/cwdonly/index.d.ts": "declare interface CwdOnlyProbe { n: number }\n",
    "/elsewhere/lib.d.ts": '/// <reference types="cwdonly" />\nexport declare const probe: CwdOnlyProbe;\n',
  };
  const unresolved = async (currentDirectory?: string) =>
    (await generate({ fileSystem: createMemoryFileSystem(files, { currentDirectory }), inputs: ["/elsewhere/lib.d.ts"] })).reports
      .resolution.unresolved;

  test("type roots are searched upward from it: the default / finds nothing, a project directory finds them", async () => {
    expect(await unresolved()).toEqual([expect.objectContaining({ specifier: "cwdonly", kind: "types" })]);
    expect(await unresolved("/project")).toEqual([]);
    expect(await unresolved("/project/deeper/still")).toEqual([]);
    expect(await unresolved("/elsewhere")).toEqual([expect.objectContaining({ specifier: "cwdonly" })]);
  });

  test("a current directory that is not absolute is refused", async () => {
    expect(() => createMemoryFileSystem(files, { currentDirectory: "project" })).toThrow(DartBindgenError);
    const memory = createMemoryFileSystem(files);
    const fileSystem = { ...memory, readFile: memory.readFile.bind(memory), fileExists: memory.fileExists.bind(memory), directoryExists: memory.directoryExists.bind(memory), readDirectory: memory.readDirectory.bind(memory), currentDirectory: "project" };
    await expect(generate({ fileSystem, inputs: ["/elsewhere/lib.d.ts"] })).rejects.toThrow(/absolute/);
  });

  test("the core itself never asks the process for one", async () => {
    const cwd = vi.spyOn(process, "cwd");
    const first = await generate({ fileSystem: createMemoryFileSystem(files), inputs: ["/elsewhere/lib.d.ts"] });
    expect(cwd).not.toHaveBeenCalled();
    expect(first.reports.resolution.unresolved).toHaveLength(1);
  });
});

describe("logging and printing (D-40)", () => {
  const files = { "/p/lib.d.ts": "export declare const x: number;\n" };

  test("the log callback receives the lines -l prints, with their stream", async () => {
    const lines: [string, string][] = [];
    await run(files, ["/p/lib.d.ts"], { log: (line, level) => lines.push([line, level]) });
    const text = lines.map(([line]) => line).join("\n");
    expect(text).toContain("Source Path Resolution Summary");
    expect(text).toContain("Input files (from CLI):     1");
    expect(text).toContain("✅ All dependencies resolved successfully.");
    expect(text).toContain("Graph Verification Complete: 1 valid, 0 broken.");
    expect(lines.every(([, level]) => level === "info")).toBe(true);
  });

  test("failures are logged on the error stream", async () => {
    const lines: [string, string][] = [];
    await run({ "/p/bad.d.ts": "export declare const a: ;\n" }, ["/p/bad.d.ts"], {
      log: (line, level) => lines.push([line, level]),
    });
    const failure = lines.filter(([, level]) => level === "error").map(([line]) => line);
    expect(failure[0]).toContain("Symbol generation: 1 statement(s) failed");
    expect(failure[1]).toBe("  [TS1110] /p/bad.d.ts:1 — Type expected.");
  });

  test("without a log callback nothing is printed at all, and with one the core still does not print", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => vi.spyOn(console, method));
    const stdout = vi.spyOn(process.stdout, "write");
    await run(files, ["/p/lib.d.ts"]);
    await run(files, ["/p/lib.d.ts"], { log: () => undefined });
    await run({ "/p/bad.d.ts": "export declare const a: ;\n" }, ["/p/bad.d.ts"], { log: () => undefined });
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    expect(stdout).not.toHaveBeenCalled();
  });
});

describe("runs are independent (D-20)", () => {
  test("overlapping calls over different file systems cannot see each other", async () => {
    const make = (name: string) => ({ [`/p/${name}.d.ts`]: `export declare const ${name}Value: number;\n` });
    const [a, b, c] = await Promise.all([
      run(make("alpha"), ["/p/alpha.d.ts"]),
      run(make("beta"), ["/p/beta.d.ts"]),
      run(make("alpha"), ["/p/alpha.d.ts"]),
    ]);
    expect(a.files[0].content).toContain("alphaValue");
    expect(a.files[0].content).not.toContain("betaValue");
    expect(b.files[0].content).toContain("betaValue");
    expect(c.files[0].content).toBe(a.files[0].content);
  });
});
