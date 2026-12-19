/**
 * `generate()`: the one-shot pipeline over a caller-supplied file system.
 *
 * Core-safe (D-40): no Node built-in, no `process`, no printing, no current
 * directory. Every path is an absolute POSIX path; `dart_bindgen/node`
 * converts native ones at the edge.
 */
import { DartBindgenError, TranspileException } from "@/errors";
import { isAbsolute, isInside, resolve } from "@/paths";
import { isDeclarationFileName } from "@/resolution/declarationFile";
import { ResolutionRun, resolvedInputRoot } from "@/resolution/run";
import { AnalysisReport, analyzeRun } from "@engine/phase/analysis";
import { LinkedProgram } from "@engine/phase/linkerPhase";
import { renderAllFiles, RenderedFile } from "@engine/phase/emitterPhase";
import { createBackend, isOutputTarget, OUTPUT_TARGETS } from "@emitter/targets";
import { SUPPORT_FILE_NAME } from "@emitter/packagejs/support";
import { collectDiagnostics, emitDiagnostic, toPublicLinkReport } from "./reports";
import type { FileSystem, GenerateOptions, GenerateResult, GeneratedFile } from "./types";

/** What a run produced, with the internal objects the public result leaves out. */
export interface Generation {
  result: GenerateResult;
  analysis: AnalysisReport;
  program: LinkedProgram;
  /** Rendered libraries; also for a failed run when `renderOnFailure` asked for them. */
  rendered: Map<string, RenderedFile> | undefined;
}

export interface InternalOptions {
  /** Render the recovered program of a failed run too (for `transpileFromString`). */
  renderOnFailure?: boolean;
  /** Accept inputs that are not `.d.ts`, `.d.mts` or `.d.cts` files. */
  anyInputExtension?: boolean;
}

function invalid(message: string, code = "INVALID_INPUT"): never {
  throw new DartBindgenError(message, code);
}

function isFileSystem(value: unknown): value is FileSystem {
  const candidate = value as Partial<Record<keyof FileSystem, unknown>> | null;
  return (
    typeof candidate === "object" &&
    candidate !== null &&
    typeof candidate.readFile === "function" &&
    typeof candidate.fileExists === "function" &&
    typeof candidate.directoryExists === "function" &&
    typeof candidate.readDirectory === "function"
  );
}

function validate(options: GenerateOptions, internal: InternalOptions): { inputs: string[]; basePath?: string } {
  if (typeof options !== "object" || options === null) invalid("generate() needs an options object");
  if (!isFileSystem(options.fileSystem)) {
    invalid("fileSystem must provide readFile, fileExists, directoryExists and readDirectory (see createMemoryFileSystem)");
  }
  if (!Array.isArray(options.inputs) || options.inputs.length === 0) {
    invalid("At least one input file is required", "INVALID_FILES");
  }
  if (options.target !== undefined && !isOutputTarget(options.target)) {
    invalid(`target must be one of ${OUTPUT_TARGETS.join(", ")} (got ${JSON.stringify(options.target)})`);
  }
  const inputs: string[] = [];
  for (const input of options.inputs) {
    if (typeof input !== "string" || input.trim() === "") {
      invalid(`Invalid file path: ${String(input)}`, "INVALID_FILE_PATH");
    }
    if (!isAbsolute(input)) {
      invalid(`Input paths are absolute POSIX paths (got ${JSON.stringify(input)})`);
    }
    if (!internal.anyInputExtension && !isDeclarationFileName(input)) {
      invalid(`Input is not a declaration file (expected .d.ts, .d.mts or .d.cts): ${input}`);
    }
    const path = resolve(input);
    if (!options.fileSystem.fileExists(path)) invalid(`Input not found: ${input}`, "INPUT_NOT_FOUND");
    inputs.push(path);
  }
  let basePath: string | undefined;
  if (options.basePath !== undefined) {
    if (!isAbsolute(options.basePath)) {
      invalid(`basePath is an absolute POSIX path (got ${JSON.stringify(options.basePath)})`);
    }
    basePath = resolve(options.basePath);
    const outside = inputs.filter((input) => !isInside(basePath!, input));
    if (outside.length > 0) {
      invalid(`Input ${outside.join(", ")} lies outside the base path ${basePath}`, "INPUT_OUTSIDE_BASE_PATH");
    }
  }
  const { currentDirectory } = options.fileSystem;
  if (currentDirectory !== undefined && (typeof currentDirectory !== "string" || !isAbsolute(currentDirectory))) {
    invalid(`fileSystem.currentDirectory is an absolute POSIX path (got ${JSON.stringify(currentDirectory)})`);
  }
  if (options.tsconfig !== undefined && !isAbsolute(options.tsconfig)) {
    invalid(`tsconfig is an absolute POSIX path (got ${JSON.stringify(options.tsconfig)})`);
  }
  return { inputs: [...new Set(inputs)].sort(), ...(basePath !== undefined ? { basePath } : {}) };
}

/** Runs the pipeline; `generate()` is its public face. */
export async function runGeneration(
  options: GenerateOptions,
  internal: InternalOptions = {},
): Promise<Generation> {
  const { inputs, basePath } = validate(options, internal);
  try {
    const run = new ResolutionRun(inputs, {
      fileSystem: options.fileSystem,
      ...(options.tsconfig !== undefined ? { tsConfigFilePath: resolve(options.tsconfig) } : {}),
    });
    const { analysis, program } = await analyzeRun(run, options.log);

    // A generation failure blocks every file: output that silently omits a
    // declaration is worse than no output (HD-13).
    const failed = analysis.generation.length > 0;
    let rendered: Map<string, RenderedFile> | undefined;
    if (!failed || internal.renderOnFailure) {
      const inputRoot = basePath ?? resolvedInputRoot(analysis.resolution.inputFiles);
      rendered = renderAllFiles(
        program,
        "",
        inputRoot,
        createBackend({ jsRoot: options.jsRoot, target: options.target }),
      );
    }

    const renderedFiles = rendered ? [...rendered.values()] : [];
    const files: GeneratedFile[] = failed
      ? []
      : renderedFiles.map((file) => ({
          path: file.outputPath,
          content: file.content,
          ...(file.sourceFile === SUPPORT_FILE_NAME ? {} : { source: file.sourceFile }),
          symbolCount: file.symbolCount,
          diagnostics: file.diagnostics.map(emitDiagnostic),
        }));
    return {
      result: {
        ok: !failed,
        files,
        diagnostics: collectDiagnostics(analysis, failed ? [] : renderedFiles),
        reports: {
          resolution: analysis.resolution,
          link: toPublicLinkReport(analysis.link),
        },
      },
      analysis,
      program,
      rendered,
    };
  } catch (error) {
    if (error instanceof DartBindgenError) throw error;
    throw new TranspileException(
      `Unexpected error during transpilation: ${error instanceof Error ? error.message : String(error)}`,
      "UNEXPECTED_ERROR",
    );
  }
}

/**
 * Generates Dart bindings for declaration files, in one shot, over the file
 * system the caller supplies. Syntax errors and other generation failures come
 * back as `diagnostics` with `ok: false` and no files (HD-13); every other
 * finding is a warning beside the files. It rejects only for a bad argument
 * (`DartBindgenError`, see its `code`) or an unexpected failure.
 */
export async function generate(options: GenerateOptions): Promise<GenerateResult> {
  return (await runGeneration(options)).result;
}
