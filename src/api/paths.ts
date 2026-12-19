/**
 * Native paths to the core's absolute POSIX paths and back. This is the only
 * place a path changes form (D-40): on POSIX hosts both directions are the
 * identity; on Windows `C:\dir\a.d.ts` is `C:/dir/a.d.ts` inside the core.
 *
 * Node only: part of `dart_bindgen/node`.
 */
import path from "path";

/** Which platform's path syntax a native path follows. */
export type PathFlavor = "posix" | "win32";

export function currentPathFlavor(): PathFlavor {
  return process.platform === "win32" ? "win32" : "posix";
}

/**
 * The core's form of an absolute native path: separators are `/`, `.` and `..`
 * are collapsed, a drive keeps its letter (`C:/dir`) and a UNC share becomes
 * `//server/share/dir`. A Windows extended-length prefix is dropped. A POSIX
 * path is returned as it is.
 */
export function toCorePath(nativePath: string, flavor: PathFlavor = currentPathFlavor()): string {
  if (flavor === "posix") return nativePath;
  let value = nativePath;
  if (value.startsWith("\\\\?\\UNC\\")) value = `\\\\${value.slice(8)}`;
  else if (value.startsWith("\\\\?\\") || value.startsWith("\\\\.\\")) value = value.slice(4);
  // `win32.normalize` also folds mixed `/` and `\` separators.
  return path.win32.normalize(value).replace(/\\/g, "/");
}

/** The native form of a core path; the inverse of `toCorePath`. */
export function fromCorePath(corePath: string, flavor: PathFlavor = currentPathFlavor()): string {
  return flavor === "posix" ? corePath : corePath.replace(/\//g, "\\");
}
