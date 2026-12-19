import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "fs";
import { tmpdir } from "os";
import { join, relative, resolve } from "path";
import { afterAll } from "vitest";
import { createMemoryFileSystem, type MemoryFileSystem } from "../../src/api/index";
import { toCorePath } from "../../src/api/node";

/**
 * Corpora copied to a temporary directory so the same files can be read from
 * disk and from memory at the same absolute paths. The directory is below the
 * real path of the system temp directory, so no symbolic link or surrounding
 * `node_modules` can make one side see something the other does not.
 */

const KEPT = /\.(d\.(ts|mts|cts)|json)$/;

/** Every declaration file and `package.json` under `directory`, by core path. */
export function snapshot(directory: string): Record<string, string> {
  const files: Record<string, string> = {};
  const visit = (current: string) => {
    for (const name of readdirSync(current)) {
      const path = join(current, name);
      if (statSync(path).isDirectory()) visit(path);
      else if (KEPT.test(name)) files[toCorePath(path)] = readFileSync(path, "utf-8");
    }
  };
  visit(directory);
  return files;
}

export function memoryOf(directory: string): MemoryFileSystem {
  return createMemoryFileSystem(snapshot(directory));
}

const scratch: string[] = [];

/** A fresh temporary directory, removed after the test file. */
export function scratchDirectory(prefix = "dart-bindgen-api-"): string {
  const root = mkdtempSync(join(realpathSync(tmpdir()), prefix));
  scratch.push(root);
  return root;
}

afterAll(() => {
  for (const root of scratch.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Copies `source` (a path relative to the repository) into a new scratch directory; returns the copy. */
export function copyCorpus(source: string, into = scratchDirectory()): string {
  const target = join(into, relative(resolve("def_files"), resolve(source)));
  mkdirSync(join(target, ".."), { recursive: true });
  cpSync(resolve(source), target, { recursive: true });
  return target;
}
