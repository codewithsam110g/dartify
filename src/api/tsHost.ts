/**
 * Adapts a public `FileSystem` to the file system host ts-morph's `Project`
 * reads through. Internal: ts-morph types stay out of every public type.
 *
 * The compiler only reads: nothing here writes, deletes or moves a file, and
 * every path the compiler sees is the absolute one the caller supplied. Its
 * current directory is the one the file system names (default `/`), never the
 * process's.
 */
import * as morph from "ts-morph";
import type { FileSystemHost, RuntimeDirEntry } from "ts-morph";
import { join } from "../paths";
import type { FileSystem } from "./types";

// ts-morph exports its error classes at run time but leaves them out of its
// typings; the compiler wrapper recognises these exact classes.
const { FileNotFoundError, DirectoryNotFoundError, InvalidOperationError } = morph as unknown as Record<
  "FileNotFoundError" | "DirectoryNotFoundError" | "InvalidOperationError",
  new (message: string) => Error
>;

const READ_ONLY = "dart_bindgen reads declaration files and never writes through a file system";

function isLiteralPath(pattern: string): boolean {
  return !/[*?{}[\]!]/.test(pattern);
}

export function toTsHost(fileSystem: FileSystem): FileSystemHost {
  const fileExists = (path: string) => fileSystem.fileExists(path);
  const directoryExists = (path: string) => fileSystem.directoryExists(path);
  const readFile = (path: string): string => {
    const text = fileSystem.readFile(path);
    if (text === undefined) throw new FileNotFoundError(path);
    return text;
  };
  const readDir = (path: string): RuntimeDirEntry[] => {
    if (!fileSystem.directoryExists(path)) throw new DirectoryNotFoundError(path);
    return fileSystem.readDirectory(path).map((entry) => ({
      // ts-morph wants the full path of the entry in `name`.
      name: join(path, entry.name),
      isFile: entry.kind === "file",
      isDirectory: entry.kind === "directory",
      isSymlink: false,
    }));
  };
  // Only literal paths are supported: input files are named, never globbed,
  // and a pattern here would silently match nothing.
  const glob = (patterns: ReadonlyArray<string>): string[] =>
    patterns.map((pattern) => {
      if (!isLiteralPath(pattern)) {
        throw new InvalidOperationError(`dart_bindgen file systems do not expand glob patterns (${pattern})`);
      }
      return pattern;
    }).filter(fileExists);
  const refuse = (): never => {
    throw new InvalidOperationError(READ_ONLY);
  };

  return {
    isCaseSensitive: () => fileSystem.caseSensitive ?? true,
    delete: async () => refuse(),
    deleteSync: refuse,
    readDirSync: readDir,
    readFile: async (path) => readFile(path),
    readFileSync: readFile,
    writeFile: async () => refuse(),
    writeFileSync: refuse,
    mkdir: async () => refuse(),
    mkdirSync: refuse,
    move: async () => refuse(),
    moveSync: refuse,
    copy: async () => refuse(),
    copySync: refuse,
    fileExists: async (path) => fileExists(path),
    fileExistsSync: fileExists,
    directoryExists: async (path) => directoryExists(path),
    directoryExistsSync: directoryExists,
    realpathSync: (path) => fileSystem.realpath?.(path) ?? path,
    getCurrentDirectory: () => fileSystem.currentDirectory ?? "/",
    glob: async (patterns) => glob(patterns),
    globSync: glob,
  };
}
