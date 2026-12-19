/**
 * The path rules of the environment-agnostic core (D-40).
 *
 * Inside the core every path is an absolute POSIX path: `/` separators and a
 * root of `/`, a drive (`C:/`) or a UNC share (`//server/share/`). Native
 * paths are converted at the edge, in `dart_bindgen/node`. These helpers
 * follow `path.posix` for everything the pipeline needs, but never read a
 * current directory: a relative path is taken relative to the root `/`, so the
 * result cannot depend on where the process runs.
 */

/** Length of the root a path starts with: 0 for a relative path. */
export function rootLength(path: string): number {
  if (path.startsWith("//")) {
    // //server/share/ is one root; a lone `//x` is the root of that host.
    const server = path.indexOf("/", 2);
    if (server < 0) return path.length;
    const share = path.indexOf("/", server + 1);
    return share < 0 ? path.length : share + 1;
  }
  if (path.startsWith("/")) return 1;
  if (/^[A-Za-z]:\//.test(path)) return 3;
  return 0;
}

export function isAbsolute(path: string): boolean {
  return rootLength(path) > 0;
}

/** The root of an absolute path (`/`, `C:/`, `//server/share/`), `""` for a relative one. */
export function rootOf(path: string): string {
  return path.slice(0, rootLength(path));
}

/** Collapses `.`, `..` and repeated separators; keeps the root and a relative path relative. */
export function normalize(path: string): string {
  if (path === "") return ".";
  const rootLen = rootLength(path);
  const root = path.slice(0, rootLen);
  const out: string[] = [];
  for (const segment of path.slice(rootLen).split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (out.length > 0 && out[out.length - 1] !== "..") out.pop();
      // `..` above an absolute root stays at the root, as in a real file system.
      else if (rootLen === 0) out.push("..");
    } else out.push(segment);
  }
  const body = out.join("/");
  if (rootLen === 0) return body === "" ? "." : body;
  return root + body;
}

export function join(...parts: string[]): string {
  const present = parts.filter((part) => part !== "");
  if (present.length === 0) return ".";
  // Only the first part may carry the root: a later `/x` is relative to it, and
  // `/` + `/x` must not read as a `//` share root.
  const rootLen = rootLength(present[0]);
  const rest = [present[0].slice(rootLen), ...present.slice(1)].join("/");
  return normalize(present[0].slice(0, rootLen) + rest.replace(/^\/+/, ""));
}

/**
 * Absolute path of `parts` taken right to left until one is absolute. When
 * none is, the result is anchored at `/`: there is no current directory.
 */
export function resolve(...parts: string[]): string {
  let resolved = "";
  for (let index = parts.length - 1; index >= 0; index--) {
    const part = parts[index];
    if (part === "") continue;
    resolved = resolved === "" ? part : `${part}/${resolved}`;
    if (isAbsolute(part)) break;
  }
  if (!isAbsolute(resolved)) resolved = `/${resolved}`;
  const normalized = normalize(resolved);
  const root = rootOf(normalized);
  // Without a trailing slash except for a bare root.
  return normalized.length > root.length ? normalized.replace(/\/+$/, "") : normalized;
}

export function dirname(path: string): string {
  const rootLen = rootLength(path);
  const trimmed = path.length > rootLen ? path.replace(/\/+$/, "") : path;
  const end = trimmed.length > rootLen ? trimmed.lastIndexOf("/") : -1;
  if (end < 0) return rootLen > 0 ? path.slice(0, rootLen) : ".";
  if (end < rootLen) return path.slice(0, rootLen);
  return trimmed.slice(0, end).replace(/\/+$/, "") || (rootLen > 0 ? path.slice(0, rootLen) : ".");
}

export function basename(path: string, extension?: string): string {
  const rootLen = rootLength(path);
  const trimmed = path.length > rootLen ? path.replace(/\/+$/, "") : path;
  const name = trimmed.slice(Math.max(rootLen, trimmed.lastIndexOf("/") + 1));
  return extension && name.endsWith(extension) && name !== extension
    ? name.slice(0, -extension.length)
    : name;
}

export function extname(path: string): string {
  const name = basename(path);
  const dot = name.lastIndexOf(".");
  return dot <= 0 || name === ".." ? "" : name.slice(dot);
}

/** Relative path from `from` to `to`, as `path.posix.relative` gives for absolute paths. */
export function relative(from: string, to: string): string {
  const a = resolve(from);
  const b = resolve(to);
  if (a === b) return "";
  // Different drives or shares have no relative path.
  if (rootOf(a) !== rootOf(b)) return b;
  const fromParts = a.slice(rootOf(a).length).split("/").filter(Boolean);
  const toParts = b.slice(rootOf(b).length).split("/").filter(Boolean);
  let common = 0;
  while (common < fromParts.length && common < toParts.length && fromParts[common] === toParts[common]) common++;
  return [...fromParts.slice(common).map(() => ".."), ...toParts.slice(common)].join("/");
}

/** Whether `file` is `root` itself or lies under it (a `..x` sibling does not). */
export function isInside(root: string, file: string): boolean {
  const path = relative(root, file);
  return path !== ".." && !path.startsWith("../") && !isAbsolute(path);
}
