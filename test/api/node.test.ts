import { chmodSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "fs";
import { join } from "path";
import { describe, expect, test, vi } from "vitest";
import { generate } from "../../src/api/index";
import { collectInputs, createNodeFileSystem, fromCorePath, toCorePath, writeFiles } from "../../src/api/node";
import { scratchDirectory } from "./fixtures";

/** `dart_bindgen/node`: the disk, input globbing and output writing (API1-2, API1-7). */

const file = (root: string, name: string, content = "export declare const x: number;\n") => {
  mkdirSync(join(root, name, ".."), { recursive: true });
  writeFileSync(join(root, name), content);
  return toCorePath(join(root, name));
};

describe("createNodeFileSystem", () => {
  test("reads files and directories as the compiler expects", () => {
    const root = scratchDirectory();
    const a = file(root, "dir/a.d.ts", "A");
    const fs = createNodeFileSystem();
    expect(fs.readFile(a)).toBe("A");
    expect(fs.fileExists(a)).toBe(true);
    expect(fs.fileExists(toCorePath(join(root, "dir")))).toBe(false);
    expect(fs.directoryExists(toCorePath(join(root, "dir")))).toBe(true);
    expect(fs.readFile(toCorePath(join(root, "dir/none.d.ts")))).toBeUndefined();
    expect(fs.readFile(toCorePath(join(root, "dir")))).toBeUndefined();
    expect(fs.fileExists(toCorePath(join(root, "nope/a.d.ts")))).toBe(false);
    expect(fs.readDirectory(toCorePath(join(root, "dir")))).toEqual([{ name: "a.d.ts", kind: "file" }]);
    expect(fs.readDirectory(toCorePath(join(root, "nope")))).toEqual([]);
  });

  test("follows symbolic links to files and directories, as a pnpm node_modules needs", () => {
    const root = scratchDirectory();
    const real = file(root, "store/pkg/index.d.ts", "export declare const p: number;\n");
    mkdirSync(join(root, "proj/node_modules"), { recursive: true });
    symlinkSync(join(root, "store/pkg"), join(root, "proj/node_modules/pkg"));
    const fs = createNodeFileSystem();
    const linked = toCorePath(join(root, "proj/node_modules/pkg/index.d.ts"));
    expect(fs.fileExists(linked)).toBe(true);
    expect(fs.readDirectory(toCorePath(join(root, "proj/node_modules")))).toEqual([{ name: "pkg", kind: "directory" }]);
    expect(fs.realpath!(linked)).toBe(real);
    expect(fs.realpath!(toCorePath(join(root, "missing")))).toBe(toCorePath(join(root, "missing")));
  });

  test("an import through a linked package resolves to the real file", async () => {
    const root = scratchDirectory();
    file(root, "store/pkg/index.d.ts", "export declare const p: number;\n");
    const input = file(root, "proj/lib.d.ts", 'import { p } from "pkg";\nexport declare const q: typeof p;\n');
    mkdirSync(join(root, "proj/node_modules"), { recursive: true });
    symlinkSync(join(root, "store/pkg"), join(root, "proj/node_modules/pkg"));
    const result = await generate({ fileSystem: createNodeFileSystem(), inputs: [input] });
    expect(result.reports.resolution.packageDependencies).toEqual([toCorePath(join(root, "store/pkg/index.d.ts"))]);
    expect(result.reports.resolution.unresolved).toEqual([]);
  });

  test.skipIf(process.platform === "win32" || process.getuid?.() === 0)("an unreadable file is a fault, not a missing file", () => {
    const root = scratchDirectory();
    const secret = file(root, "secret.d.ts");
    chmodSync(join(root, "secret.d.ts"), 0o000);
    try {
      expect(() => createNodeFileSystem().readFile(secret)).toThrow(/EACCES/);
    } finally {
      chmodSync(join(root, "secret.d.ts"), 0o644);
    }
  });
});

describe("the working directory (F1)", () => {
  test("is the process's by default, as a core path, and can be named", () => {
    expect(createNodeFileSystem().currentDirectory).toBe(toCorePath(process.cwd()));
    expect(createNodeFileSystem({ currentDirectory: "/elsewhere" }).currentDirectory).toBe("/elsewhere");
  });

  test("decides where type roots are found, as it did before the library existed", async () => {
    const root = scratchDirectory();
    file(root, "project/node_modules/@types/cwdonly/index.d.ts", "declare interface CwdOnlyProbe { n: number }\n");
    const input = file(root, "elsewhere/lib.d.ts", '/// <reference types="cwdonly" />\nexport declare const probe: CwdOnlyProbe;\n');
    const resolved = async (currentDirectory: string) =>
      (await generate({ fileSystem: createNodeFileSystem({ currentDirectory }), inputs: [input] })).reports.resolution.unresolved;
    expect(await resolved(toCorePath(join(root, "project")))).toEqual([]);
    expect(await resolved(toCorePath(join(root, "elsewhere")))).toEqual([expect.objectContaining({ specifier: "cwdonly" })]);

    // Created while the process is in the project directory, the default is that directory.
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(join(root, "project"));
    try {
      const fileSystem = createNodeFileSystem();
      expect(fileSystem.currentDirectory).toBe(toCorePath(join(root, "project")));
      expect((await generate({ fileSystem, inputs: [input] })).reports.resolution.unresolved).toEqual([]);
    } finally {
      cwd.mockRestore();
    }
  });
});

describe("writeFiles", () => {
  test("writes under the directory in order, creating directories, and reports each", async () => {
    const root = scratchDirectory();
    const seen: string[] = [];
    const written = await writeFiles(
      [
        { path: "b.dart", content: "B" },
        { path: "nested/deeper/a.dart", content: "A" },
      ],
      join(root, "out"),
      { onWrite: (item, target) => seen.push(`${item.path}=${target}`) },
    );
    expect(written).toEqual([join(root, "out/b.dart"), join(root, "out/nested/deeper/a.dart")]);
    expect(seen).toEqual([`b.dart=${written[0]}`, `nested/deeper/a.dart=${written[1]}`]);
    expect(readFileSync(written[1], "utf-8")).toBe("A");
  });
});

describe("collectInputs", () => {
  test("returns the core's absolute POSIX paths, ready for generate()", async () => {
    const root = scratchDirectory();
    const a = file(root, "types/a.d.ts");
    const b = file(root, "types/sub/b.d.ts");
    file(root, "node_modules/x/c.d.ts");
    const selection = await collectInputs(["types/**/*.d.ts"], root);
    expect(selection.errors).toEqual([]);
    expect(selection.files.sort()).toEqual([a, b].sort());
    expect(selection.files.every((path) => path === toCorePath(fromCorePath(path)))).toBe(true);
  });
});
