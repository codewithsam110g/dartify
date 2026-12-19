import { join } from "path";
import { describe, expect, test } from "vitest";
import { generate, type GenerateOptions, type GenerateResult } from "../../src/api/index";
import { createNodeFileSystem, toCorePath } from "../../src/api/node";
import { copyCorpus, memoryOf } from "./fixtures";

/**
 * One configuration, one module resolution: the same inputs through the
 * in-memory and the Node file system give identical files, diagnostics and
 * reports (API1-2, API1-9 b). The in-memory side holds the very files the disk
 * side reads, at the same paths.
 */

type Case = {
  name: string;
  directory: string;
  inputs: string[];
  options?: Partial<GenerateOptions>;
  timeout?: number;
  /** Files the inputs pull in beyond themselves: the case really crosses files. */
  minDependencies?: number;
};

const CASES: Case[] = [
  { name: "h3", directory: "def_files/h3", inputs: ["h3.d.ts"] },
  { name: "Leaflet with its geojson typings", directory: "def_files/leaflet", inputs: ["leaflet.d.ts", "geojson.d.ts"] },
  {
    name: "the S5 multi-file fixture",
    directory: "def_files/synthetic/s5_emitter",
    inputs: ["ambient.d.ts", "augmentation.d.ts", "consumer.d.ts", "foundation.d.ts"],
  },
  {
    name: "a three.js subset whose files import each other",
    directory: "def_files/three/src",
    inputs: ["core/Object3D.d.ts", "math/Matrix4.d.ts", "cameras/PerspectiveCamera.d.ts"],
    options: { jsRoot: "THREE" },
    timeout: 120_000,
    minDependencies: 20,
  },
];

const comparable = (result: GenerateResult) => ({
  ok: result.ok,
  files: result.files,
  diagnostics: result.diagnostics,
  reports: result.reports,
});

describe("memory equals disk", () => {
  for (const { name, directory, inputs, options, timeout, minDependencies = 0 } of CASES) {
    for (const target of ["package:js", "js_interop"] as const) {
      test(`${name}, ${target}`, async () => {
        const root = copyCorpus(directory);
        const memory = memoryOf(root);
        const files = inputs.map((input) => toCorePath(join(root, input)));
        expect(files.filter((file) => !memory.fileExists(file)), "every input exists").toEqual([]);

        const common = { inputs: files, target, ...options };
        const onDisk = await generate({ fileSystem: createNodeFileSystem(), ...common });
        const inMemory = await generate({ fileSystem: memory, ...common });

        expect(onDisk.ok).toBe(true);
        expect(onDisk.files.length).toBeGreaterThan(0);
        expect(onDisk.reports.resolution.packageDependencies.length).toBeGreaterThanOrEqual(minDependencies);
        expect(comparable(inMemory)).toEqual(comparable(onDisk));
      }, timeout ?? 60_000);
    }
  }
});
