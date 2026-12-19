/**
 * Errors of the environment-agnostic core (D-40). Anything reachable from the
 * `dart_bindgen` entry throws these, never a bare `Error`, so a caller can
 * tell a bad argument from a defect by `code`.
 */
import type { GenerationDiagnostic } from "./engine/phase/symbolGeneration";

/**
 * A call the generator refused or could not finish: a bad argument (`code`
 * `INVALID_INPUT`, `INPUT_NOT_FOUND`, ...) or an unexpected failure
 * (`UNEXPECTED_ERROR`). Generation *findings* (syntax errors, unresolved
 * references, backend notes) are never thrown: they come back as diagnostics.
 */
export class DartBindgenError extends Error {
  public readonly code: string;

  constructor(message: string, code: string = "DART_BINDGEN_ERROR") {
    super(message);
    this.name = "DartBindgenError";
    this.code = code;
    // V8 only: omit the constructor frame where the engine supports it.
    const capture = (Error as { captureStackTrace?: (target: object, constructor: unknown) => void })
      .captureStackTrace;
    capture?.(this, new.target);
  }
}

/** The internal form of `DartBindgenError`: also names the file and position. */
export class TranspileException extends DartBindgenError {
  public readonly file?: string;
  public readonly line?: number;
  public readonly column?: number;
  /** Every failure behind a `GENERATION_FAILED`, not only the first the message names. */
  public readonly diagnostics?: readonly GenerationDiagnostic[];

  constructor(
    message: string,
    code: string = "TRANSPILE_ERROR",
    file?: string,
    line?: number,
    column?: number,
    diagnostics?: readonly GenerationDiagnostic[],
  ) {
    super(message, code);
    this.name = "TranspileException";
    this.file = file;
    this.line = line;
    this.column = column;
    this.diagnostics = diagnostics;
  }

  public toString(): string {
    let result = `${this.name}: ${this.message}`;
    if (this.file) {
      result += ` (${this.file}`;
      if (this.line !== undefined) {
        result += `:${this.line}`;
        if (this.column !== undefined) {
          result += `:${this.column}`;
        }
      }
      result += ")";
    }
    return result;
  }
}
