import { cpSync, mkdirSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { describe, expect, test } from "vitest";
import {
  createMemoryFileSystem,
  generate,
  linkPackage,
  type GenerateResult,
} from "../../src/api/index";
import { createNodeFileSystem, toCorePath } from "../../src/api/node";
import { scratchDirectory } from "./fixtures";

/**
 * Other packages' typings, linked in (API1-4, API1-9 e). Leaflet imports
 * `geojson`; the typings are the pinned dev dependency `geojson-typings` (an alias
 * of `@types/geojson`, named so that it does not sit where `def_files/leaflet`
 * would find it and change what the S2 and S3 corpus gates measure).
 */

const GEOJSON = resolve("node_modules/geojson-typings");
const geojsonFiles = () => ({
  "index.d.ts": readFileSync(join(GEOJSON, "index.d.ts"), "utf-8"),
  "package.json": readFileSync(join(GEOJSON, "package.json"), "utf-8"),
});
const LEAFLET = readFileSync(resolve("def_files/leaflet/leaflet.d.ts"), "utf-8");

/** References to `geojson` that resolve to nothing, by what was written. */
const geojsonGaps = (result: GenerateResult) =>
  result.reports.link.edges.filter(
    (edge) => edge.resolution.kind !== "resolved" && edge.writtenName.startsWith("geojson."),
  );

const generateInMemory = async (link: boolean, name = "@types/geojson") => {
  const fileSystem = createMemoryFileSystem({ "/proj/leaflet.d.ts": LEAFLET });
  if (link) linkPackage(fileSystem, name, geojsonFiles());
  return generate({ fileSystem, inputs: ["/proj/leaflet.d.ts"] });
};

describe("Leaflet and geojson", () => {
  test("without the package, the geojson references are unresolved and said so (D-09)", async () => {
    const result = await generateInMemory(false);
    expect(result.ok).toBe(true);
    expect(geojsonGaps(result).length).toBeGreaterThan(40);
    expect(result.reports.resolution.unresolved).toEqual([
      expect.objectContaining({ specifier: "geojson", kind: "import", reason: "notFound" }),
    ]);
    expect(result.diagnostics.filter((d) => d.code === "MODULE_NOT_FOUND")).toHaveLength(1);
  });

  test.each(["@types/geojson", "geojson"])("linked as %s, none is", async (name) => {
    const result = await generateInMemory(true, name);
    expect(result.ok).toBe(true);
    expect(geojsonGaps(result)).toEqual([]);
    expect(result.reports.resolution.unresolved).toEqual([]);
    expect(result.diagnostics.filter((d) => d.phase === "resolution")).toEqual([]);
  });

  test("on disk, node_modules gives the same result as linking in memory", async () => {
    const root = scratchDirectory();
    mkdirSync(join(root, "proj/node_modules/@types"), { recursive: true });
    // The installed copy is a link into the package store: copy what it points at.
    cpSync(GEOJSON, join(root, "proj/node_modules/@types/geojson"), { recursive: true, dereference: true });
    cpSync(resolve("def_files/leaflet/leaflet.d.ts"), join(root, "proj/leaflet.d.ts"));
    const input = toCorePath(join(root, "proj/leaflet.d.ts"));
    const onDisk = await generate({ fileSystem: createNodeFileSystem(), inputs: [input] });

    const fileSystem = createMemoryFileSystem({ [input]: LEAFLET });
    linkPackage(fileSystem, "@types/geojson", geojsonFiles(), {
      directory: toCorePath(join(root, "proj/node_modules")),
    });
    const inMemory = await generate({ fileSystem, inputs: [input] });

    expect(geojsonGaps(onDisk)).toEqual([]);
    expect(inMemory).toEqual(onDisk);
  });

  test("a linked package is read for its types, never an input: it is generated from like node_modules on disk", async () => {
    const result = await generateInMemory(true);
    // The Dart for Leaflet imports what the linked package declares, from a
    // library placed where the typings are, exactly as the CLI has always done
    // for a dependency found in node_modules.
    const paths = result.files.map((file) => file.path);
    expect(paths).toContain("node_modules/@types/geojson/index.dart");
    expect(result.reports.resolution.inputFiles).toEqual(["/proj/leaflet.d.ts"]);
    expect(result.reports.resolution.packageDependencies).toEqual(["/node_modules/@types/geojson/index.d.ts"]);
    const leaflet = result.files.find((file) => file.path === "leaflet.dart")!;
    expect(leaflet.content).toContain("node_modules/@types/geojson/index.dart");
  });

  test("a package that is not linked is not found, whatever else is linked", async () => {
    const fileSystem = createMemoryFileSystem({ "/proj/leaflet.d.ts": LEAFLET });
    linkPackage(fileSystem, "unrelated", { "index.d.ts": "export declare const u: number;\n" });
    const result = await generate({ fileSystem, inputs: ["/proj/leaflet.d.ts"] });
    expect(geojsonGaps(result).length).toBeGreaterThan(40);
  });
});
