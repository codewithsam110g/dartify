import { posix } from "path";
import { describe, expect, test } from "vitest";
import * as core from "../../src/paths";
import { fromCorePath, toCorePath } from "../../src/api/paths";

/**
 * The core's path helpers (D-40) follow `path.posix` where the pipeline uses
 * them, and never read a current directory. The node entry converts native
 * paths, Windows ones included, at the edge (API1-1, API1-9 h).
 */

const SAMPLES = [
  "/", "/a", "/a/b/c.d.ts", "/a//b/../c", "a/b", "./a", "../a/b", "", ".", "/a/b.c/d", "/x.tar.gz",
  "/.hidden", "/a/..", "/../a", "foo.d.mts", "/a/b/c.",
];

describe("core paths agree with path.posix", () => {
  test("normalize, dirname, basename, extname, isAbsolute", () => {
    for (const path of SAMPLES) {
      // The core drops a trailing separator; posix keeps it.
      const strip = (value: string) => (value.length > 1 ? value.replace(/\/+$/, "") : value);
      expect(core.normalize(path), `normalize ${path}`).toBe(strip(posix.normalize(path)));
      expect(core.dirname(path), `dirname ${path}`).toBe(posix.dirname(path));
      expect(core.basename(path), `basename ${path}`).toBe(posix.basename(path));
      expect(core.basename(path, ".ts"), `basename ${path} .ts`).toBe(posix.basename(path, ".ts"));
      expect(core.extname(path), `extname ${path}`).toBe(posix.extname(path));
      expect(core.isAbsolute(path), `isAbsolute ${path}`).toBe(posix.isAbsolute(path));
    }
  });

  test("join, resolve and relative between absolute paths", () => {
    const absolute = SAMPLES.filter((path) => path.startsWith("/"));
    for (const a of absolute) {
      for (const b of SAMPLES) {
        const strip = (value: string) => (value.length > 1 ? value.replace(/\/+$/, "") : value);
        expect(core.join(a, b), `join ${a} ${b}`).toBe(strip(posix.join(a, b)));
      }
      for (const b of absolute) {
        expect(core.resolve(a, b), `resolve ${a} ${b}`).toBe(posix.resolve(a, b));
        expect(core.relative(a, b), `relative ${a} ${b}`).toBe(posix.relative(a, b));
      }
    }
  });

  test("a relative path is taken relative to the root: there is no current directory", () => {
    expect(core.resolve("a/b")).toBe("/a/b");
    expect(core.resolve("../x")).toBe("/x");
    expect(core.relative("a/b", "c")).toBe("../../c");
    expect(core.join("./dart_out", "x.dart")).toBe("dart_out/x.dart");
  });

  test("isInside is not fooled by a sibling that shares a prefix", () => {
    expect(core.isInside("/a/b", "/a/b/c.d.ts")).toBe(true);
    expect(core.isInside("/a/b", "/a/b")).toBe(true);
    expect(core.isInside("/a/b", "/a/bc/c.d.ts")).toBe(false);
    expect(core.isInside("/a/b", "/a/c.d.ts")).toBe(false);
  });
});

describe("drive and share roots", () => {
  test("a drive path keeps its root", () => {
    expect(core.isAbsolute("C:/proj/a.d.ts")).toBe(true);
    expect(core.rootOf("C:/proj/a.d.ts")).toBe("C:/");
    expect(core.dirname("C:/proj/a.d.ts")).toBe("C:/proj");
    expect(core.dirname("C:/a.d.ts")).toBe("C:/");
    expect(core.resolve("C:/proj", "../x.d.ts")).toBe("C:/x.d.ts");
    expect(core.relative("C:/proj/a", "C:/proj/b/c.d.ts")).toBe("../b/c.d.ts");
    expect(core.join("C:/proj", "dir", "..", "a.d.ts")).toBe("C:/proj/a.d.ts");
  });

  test("two drives have no relative path", () => {
    expect(core.relative("C:/a", "D:/b")).toBe("D:/b");
    expect(core.isInside("C:/a", "D:/a/b")).toBe(false);
  });

  test("a share is one root", () => {
    expect(core.rootOf("//server/share/dir/a.d.ts")).toBe("//server/share/");
    expect(core.dirname("//server/share/dir/a.d.ts")).toBe("//server/share/dir");
    expect(core.relative("//server/share/a", "//server/share/b/c")).toBe("../b/c");
  });
});

describe("native paths at the edge (h)", () => {
  test("POSIX paths are the identity", () => {
    expect(toCorePath("/home/u/a.d.ts", "posix")).toBe("/home/u/a.d.ts");
    expect(fromCorePath("/home/u/a.d.ts", "posix")).toBe("/home/u/a.d.ts");
  });

  test("a Windows path becomes a drive path with forward slashes, and back", () => {
    expect(toCorePath("C:\\proj\\types\\a.d.ts", "win32")).toBe("C:/proj/types/a.d.ts");
    expect(toCorePath("C:\\proj\\types\\..\\a.d.ts", "win32")).toBe("C:/proj/a.d.ts");
    expect(toCorePath("c:/proj\\mixed/a.d.ts", "win32")).toBe("c:/proj/mixed/a.d.ts");
    expect(fromCorePath("C:/proj/types/a.d.ts", "win32")).toBe("C:\\proj\\types\\a.d.ts");
  });

  test("a share and an extended-length prefix", () => {
    expect(toCorePath("\\\\server\\share\\dir\\a.d.ts", "win32")).toBe("//server/share/dir/a.d.ts");
    expect(fromCorePath("//server/share/dir/a.d.ts", "win32")).toBe("\\\\server\\share\\dir\\a.d.ts");
    expect(toCorePath("\\\\?\\C:\\proj\\a.d.ts", "win32")).toBe("C:/proj/a.d.ts");
    expect(toCorePath("\\\\?\\UNC\\server\\share\\a.d.ts", "win32")).toBe("//server/share/a.d.ts");
  });

  test("the round trip is stable and core helpers work on the converted path", () => {
    for (const native of ["C:\\a\\b\\c.d.ts", "D:\\x.d.ts", "\\\\srv\\sh\\d\\e.d.ts"]) {
      const corePath = toCorePath(native, "win32");
      expect(fromCorePath(corePath, "win32")).toBe(native);
      expect(core.isAbsolute(corePath)).toBe(true);
      expect(core.basename(corePath)).toBe(native.split("\\").pop());
    }
  });
});
