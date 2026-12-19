/**
 * The in-memory file system and package linking. Pure data structures: no
 * environment is read, so it runs anywhere JavaScript does.
 */
import { DartBindgenError } from "../errors";
import { basename, dirname, isAbsolute, join, normalize, resolve, rootOf } from "../paths";
import type { DirectoryEntry, FileMap, MemoryFileSystem } from "./types";

/** The key under which a path is stored: absolute, normalized, no trailing slash. */
function keyOf(path: string): string {
  return resolve(path);
}

class MemoryFiles implements MemoryFileSystem {
  readonly caseSensitive = true;
  readonly currentDirectory: string | undefined;
  private readonly contents = new Map<string, string>();
  /** Every directory that holds a file, directly or not, as its absolute path. */
  private readonly directories = new Map<string, Set<string>>();

  constructor(files: FileMap | undefined, currentDirectory: string | undefined) {
    this.currentDirectory = currentDirectory;
    for (const [path, content] of Object.entries(files ?? {})) this.writeFile(path, content);
  }

  writeFile(path: string, content: string): void {
    if (typeof path !== "string" || path === "") {
      throw new DartBindgenError("A file path must be a non-empty string", "INVALID_INPUT");
    }
    if (typeof content !== "string") {
      throw new DartBindgenError(`The content of ${path} must be a string`, "INVALID_INPUT");
    }
    const key = keyOf(path);
    this.contents.set(key, content);
    // Register the file in its directory and every directory above it.
    let child = key;
    for (let directory = dirname(child); ; directory = dirname(directory)) {
      let entries = this.directories.get(directory);
      if (!entries) this.directories.set(directory, (entries = new Set()));
      entries.add(child);
      if (directory === dirname(directory)) break;
      child = directory;
    }
  }

  readFile(path: string): string | undefined {
    return this.contents.get(keyOf(path));
  }

  fileExists(path: string): boolean {
    return this.contents.has(keyOf(path));
  }

  directoryExists(path: string): boolean {
    return this.directories.has(keyOf(path));
  }

  readDirectory(path: string): readonly DirectoryEntry[] {
    const entries = this.directories.get(keyOf(path));
    if (!entries) return [];
    return [...entries]
      .map((entry): DirectoryEntry => ({
        name: basename(entry),
        kind: this.contents.has(entry) ? "file" : "directory",
      }))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  files(): ReadonlyMap<string, string> {
    return new Map([...this.contents].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  }
}

/**
 * A file system in memory, holding `files`. Paths are absolute and POSIX; one
 * without a leading `/` is taken relative to the root `/`, since there is no
 * current directory to be relative to. `options.currentDirectory` is what the
 * compiler takes as the working directory for type roots (see
 * `FileSystem.currentDirectory`); the default is `/`.
 */
export function createMemoryFileSystem(
  files?: FileMap,
  options: { currentDirectory?: string } = {},
): MemoryFileSystem {
  const { currentDirectory } = options;
  if (currentDirectory !== undefined && !isAbsolute(currentDirectory)) {
    throw new DartBindgenError(
      `currentDirectory is an absolute POSIX path (got ${JSON.stringify(currentDirectory)})`,
      "INVALID_INPUT",
    );
  }
  return new MemoryFiles(files, currentDirectory === undefined ? undefined : resolve(currentDirectory));
}

/**
 * Adds another package's typings to an in-memory file system so imports of it
 * resolve as they would from `node_modules`: the files go under
 * `/node_modules/<name>/`. Both `linkPackage(fs, "geojson", files)` and
 * `linkPackage(fs, "@types/geojson", files)` satisfy `import "geojson"`.
 *
 * A linked package is not an input, and is treated as a dependency found in
 * `node_modules` on disk is: its files are read for types, and the declarations
 * the inputs use from them are generated and emitted too, under
 * `node_modules/<name>/` in the output. A package that is not linked leaves its
 * imports unresolved, which the diagnostics say (D-09).
 *
 * @param files The package's files by path inside the package (`index.d.ts`,
 *   `lib/util.d.ts`, `package.json` when its `types` field matters).
 * @param options.directory The `node_modules` directory to link into. Default `/node_modules`.
 */
export function linkPackage(
  fileSystem: MemoryFileSystem,
  name: string,
  files: FileMap,
  options: { directory?: string } = {},
): void {
  if (typeof name !== "string" || !/^(@[^/\s]+\/)?[^/\s@][^/\s]*$/.test(name) || name === "." || name === "..") {
    throw new DartBindgenError(
      `A package name is "name" or "@scope/name" (got ${JSON.stringify(name)})`,
      "INVALID_INPUT",
    );
  }
  const directory = options.directory ?? "/node_modules";
  if (!isAbsolute(directory)) {
    throw new DartBindgenError(`The node_modules directory must be absolute (got ${JSON.stringify(directory)})`, "INVALID_INPUT");
  }
  const packageRoot = join(directory, name);
  for (const [path, content] of Object.entries(files)) {
    const inside = normalize(path.replace(/^\/+/, ""));
    if (inside === "." || inside === ".." || inside.startsWith("../") || rootOf(inside) !== "") {
      throw new DartBindgenError(
        `A file of package ${name} must lie inside it (got ${JSON.stringify(path)})`,
        "INVALID_INPUT",
      );
    }
    fileSystem.writeFile(join(packageRoot, inside), content);
  }
}
