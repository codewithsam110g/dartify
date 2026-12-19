/**
 * TypeScript's standard library (`lib.es5.d.ts`, `lib.dom.d.ts`, ...), built
 * in. ts-morph carries these files with its own TypeScript and serves them at
 * one fixed virtual directory whatever file system a project reads, so the
 * library is identical in memory and on disk by construction.
 */
import { Project, ts } from "ts-morph";
import type { StandardLibrary } from "./types";

/** Where the compiler finds the library files, in memory and on disk alike. */
export const STANDARD_LIBRARY_DIRECTORY = "/node_modules/typescript/lib";

let cached: StandardLibrary | undefined;

/**
 * The TypeScript version the generator parses with and every standard library
 * file it ships, by name. Read once; the result is shared and frozen.
 */
export function getStandardLibrary(): StandardLibrary {
  if (cached) return cached;
  // `libMap` is a runtime table of the compiler's library names the public
  // typings leave out; a test pins that the names it yields stay complete.
  const libMap = (ts as unknown as { libMap?: ReadonlyMap<string, string> }).libMap;
  const names = new Set<string>(["lib.d.ts", ...(libMap ? libMap.values() : [])]);
  // A throwaway project is the only door to the embedded files: it serves them
  // through its own file system wrapper, not through the host it was given.
  const project = new Project({ useInMemoryFileSystem: true });
  const files: Record<string, string> = {};
  for (const name of [...names].sort()) {
    const sourceFile = project.addSourceFileAtPathIfExists(`${STANDARD_LIBRARY_DIRECTORY}/${name}`);
    if (sourceFile) files[name] = sourceFile.getFullText();
  }
  cached = Object.freeze({
    typescriptVersion: ts.version,
    files: Object.freeze(files),
    directory: STANDARD_LIBRARY_DIRECTORY,
  });
  return cached;
}
