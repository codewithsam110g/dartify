import { describe, expect, test } from "vitest";
import { createMemoryFileSystem, DartBindgenError, linkPackage } from "../../src/api/index";

/** The in-memory file system and package linking (API1-2, API1-4). */

describe("createMemoryFileSystem", () => {
  test("holds files at absolute POSIX paths, with their directories", () => {
    const fs = createMemoryFileSystem({ "/proj/types/a.d.ts": "A", "/proj/b.d.ts": "B" });
    expect(fs.readFile("/proj/types/a.d.ts")).toBe("A");
    expect(fs.fileExists("/proj/b.d.ts")).toBe(true);
    expect(fs.fileExists("/proj/types")).toBe(false);
    expect(fs.directoryExists("/proj/types")).toBe(true);
    expect(fs.directoryExists("/proj")).toBe(true);
    expect(fs.directoryExists("/")).toBe(true);
    expect(fs.directoryExists("/other")).toBe(false);
    expect(fs.readFile("/proj/missing.d.ts")).toBeUndefined();
  });

  test("a path without a leading slash is relative to the root: there is no current directory", () => {
    const fs = createMemoryFileSystem({ "lib/a.d.ts": "A", "./b.d.ts": "B" });
    expect([...fs.files().keys()]).toEqual(["/b.d.ts", "/lib/a.d.ts"]);
    expect(fs.readFile("lib/a.d.ts")).toBe("A");
  });

  test("lists a directory's entries by name and kind, in name order", () => {
    const fs = createMemoryFileSystem({ "/p/z.d.ts": "", "/p/sub/a.d.ts": "", "/p/a.d.ts": "" });
    expect(fs.readDirectory("/p")).toEqual([
      { name: "a.d.ts", kind: "file" },
      { name: "sub", kind: "directory" },
      { name: "z.d.ts", kind: "file" },
    ]);
    expect(fs.readDirectory("/nowhere")).toEqual([]);
  });

  test("writeFile adds and replaces", () => {
    const fs = createMemoryFileSystem();
    fs.writeFile("/a/b.d.ts", "1");
    fs.writeFile("/a/b.d.ts", "2");
    expect(fs.readFile("/a/b.d.ts")).toBe("2");
    expect(fs.files().size).toBe(1);
  });

  test("a non-string content or an empty path is a named error", () => {
    const fs = createMemoryFileSystem();
    expect(() => fs.writeFile("", "x")).toThrow(DartBindgenError);
    expect(() => fs.writeFile("/a.d.ts", 3 as unknown as string)).toThrow(/must be a string/);
  });
});

describe("linkPackage", () => {
  test("puts a package's files under node_modules/<name>", () => {
    const fs = createMemoryFileSystem();
    linkPackage(fs, "geojson", { "index.d.ts": "G", "lib/util.d.ts": "U" });
    linkPackage(fs, "@types/node", { "./index.d.ts": "N" });
    expect([...fs.files().keys()]).toEqual([
      "/node_modules/@types/node/index.d.ts",
      "/node_modules/geojson/index.d.ts",
      "/node_modules/geojson/lib/util.d.ts",
    ]);
  });

  test("can link into another node_modules directory", () => {
    const fs = createMemoryFileSystem();
    linkPackage(fs, "pkg", { "index.d.ts": "P" }, { directory: "/proj/node_modules" });
    expect(fs.fileExists("/proj/node_modules/pkg/index.d.ts")).toBe(true);
  });

  test.each([
    ["an empty name", ""],
    ["a path in the name", "a/b"],
    ["a relative name", ".."],
    ["a scope without a name", "@scope"],
  ])("refuses %s", (_, name) => {
    expect(() => linkPackage(createMemoryFileSystem(), name, { "index.d.ts": "" })).toThrow(DartBindgenError);
  });

  test("refuses a file that would land outside the package", () => {
    expect(() => linkPackage(createMemoryFileSystem(), "pkg", { "../evil.d.ts": "" })).toThrow(/inside/);
  });
});
