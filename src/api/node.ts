/**
 * `dart_bindgen/node`: what Node adds to the environment-agnostic core (D-40):
 * the disk as a file system, input globbing and output writing, plus the
 * conversion between native paths and the core's absolute POSIX paths.
 *
 * ```ts
 * import { generate } from "dart_bindgen";
 * import { createNodeFileSystem, writeFiles } from "dart_bindgen/node";
 *
 * const result = await generate({ fileSystem: createNodeFileSystem(), inputs: ["/proj/types/lib.d.ts"] });
 * if (result.ok) await writeFiles(result.files, "./dart_out");
 * ```
 */
import {
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
  type Dirent,
} from "fs";
import { mkdir, writeFile } from "fs/promises";
import path from "path";
import type { DirectoryEntry, FileSystem } from "./types";
import { currentPathFlavor, fromCorePath, toCorePath, type PathFlavor } from "./paths";

export { collectInputs, isGlobPattern } from "./inputs";
export type { InputSelection } from "./inputs";
export { currentPathFlavor, fromCorePath, toCorePath } from "./paths";
export type { PathFlavor } from "./paths";

function isMissing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | undefined)?.code;
  return code === "ENOENT" || code === "ENOTDIR";
}

/**
 * The disk, read as the compiler expects: a file is a regular file after
 * following links, and a directory is one after following links. Paths are
 * the core's (`/dir/a.d.ts`); on Windows they are converted on the way in and
 * out. `currentDirectory` (a core path) defaults to the process's working
 * directory when the file system is created.
 */
export function createNodeFileSystem(
  options: { flavor?: PathFlavor; currentDirectory?: string } = {},
): FileSystem {
  const flavor = options.flavor ?? currentPathFlavor();
  // The one place the process's working directory enters: handed to the core
  // as a plain value (the core never reads `process`), so type roots are found
  // where TypeScript, and every earlier release, looks for them.
  const currentDirectory = options.currentDirectory ?? toCorePath(process.cwd(), flavor);
  const native = (corePath: string) => fromCorePath(corePath, flavor);
  const caseSensitive = process.platform !== "win32" && process.platform !== "darwin";

  const kindOf = (parent: string, entry: Dirent): DirectoryEntry["kind"] | undefined => {
    if (entry.isFile()) return "file";
    if (entry.isDirectory()) return "directory";
    // A link or a special file: what it points at decides.
    const stats = statSync(path.join(parent, entry.name), { throwIfNoEntry: false });
    return stats?.isFile() ? "file" : stats?.isDirectory() ? "directory" : undefined;
  };

  return {
    caseSensitive,
    currentDirectory,
    readFile(corePath) {
      try {
        return readFileSync(native(corePath), "utf-8");
      } catch (error) {
        // EISDIR: a directory is not a file. Anything else (EACCES, EIO) is a
        // fault the caller must see, not a file that is not there.
        if (isMissing(error) || (error as NodeJS.ErrnoException).code === "EISDIR") return undefined;
        throw error;
      }
    },
    fileExists(corePath) {
      return statSync(native(corePath), { throwIfNoEntry: false })?.isFile() ?? false;
    },
    directoryExists(corePath) {
      return statSync(native(corePath), { throwIfNoEntry: false })?.isDirectory() ?? false;
    },
    readDirectory(corePath) {
      const directory = native(corePath);
      let entries: Dirent[];
      try {
        entries = readdirSync(directory, { withFileTypes: true });
      } catch (error) {
        if (isMissing(error)) return [];
        throw error;
      }
      return entries.flatMap((entry) => {
        const kind = kindOf(directory, entry);
        return kind ? [{ name: entry.name, kind }] : [];
      });
    },
    realpath(corePath) {
      try {
        return toCorePath(realpathSync(native(corePath)), flavor);
      } catch {
        return corePath;
      }
    },
  };
}

/** A file to write: what `generate()` returns in `files`. */
export interface OutputFile {
  /** Path relative to the output directory, with `/` separators. */
  readonly path: string;
  readonly content: string;
}

export interface WriteOptions {
  /** Called after each file is written, with its native path. */
  onWrite?(file: OutputFile, nativePath: string): void;
}

/**
 * Writes generated files under `directory` (relative to the current
 * directory when it is relative), creating directories as needed, in order.
 * Returns the native paths written. Call it only for a result with
 * `ok: true`: a failed run has no files.
 */
export async function writeFiles(
  files: readonly OutputFile[],
  directory: string,
  options: WriteOptions = {},
): Promise<string[]> {
  const written: string[] = [];
  for (const file of files) {
    const target = path.join(directory, ...file.path.split("/"));
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, file.content, "utf-8");
    written.push(target);
    options.onWrite?.(file, target);
  }
  return written;
}
