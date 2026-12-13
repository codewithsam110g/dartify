import { Backend } from "./backend";
import { createJsInteropBackend } from "./jsinterop/index";
import { createPackageJsBackend } from "./packagejs/index";

/**
 * The output formats dartify renders (D-06): `package:js`, byte-identical to
 * v1 and to the js_facade_gen reference, and `js_interop`, bindings over
 * `dart:js_interop` and `package:web`.
 */
export const OUTPUT_TARGETS = ["package:js", "js_interop"] as const;
export type OutputTarget = (typeof OUTPUT_TARGETS)[number];
export const DEFAULT_TARGET: OutputTarget = "package:js";

export function isOutputTarget(value: string): value is OutputTarget {
  return (OUTPUT_TARGETS as readonly string[]).includes(value);
}

export interface BackendOptions {
  target?: OutputTarget;
  /** The global that module libraries are reached through (`--js-root`). */
  jsRoot?: string;
}

export function createBackend(options: BackendOptions = {}): Backend {
  const shared = options.jsRoot ? { jsRoot: options.jsRoot } : {};
  return (options.target ?? DEFAULT_TARGET) === "js_interop" ? createJsInteropBackend(shared) : createPackageJsBackend(shared);
}
