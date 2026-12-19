/**
 * Copyright 2025 Samba Siva Rao Kovvuru <codewithsam110g>
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

/**
 * The internal, Node-bound facade over the pipeline (D-40, refining D-19): the
 * seams the tests, the watch session and the instruments (`tools/`) use, over
 * native paths and the disk. The public API is `src/api/`; this class is not
 * part of it, and the CLI's one-shot mode no longer uses it.
 */
import fg from "fast-glob";
import { mkdir, writeFile } from "fs/promises";
import { dirname, join, resolve } from "path";
import { dirname as coreDirname, resolve as coreResolve } from "./paths";
import { createMemoryFileSystem } from "./api/memory";
import { createNodeFileSystem, toCorePath } from "./api/node";
import { runGeneration } from "./api/generate";
import { DartBindgenError, TranspileException } from "./errors";
import { AnalysisReport, analyzeRun, ProgramReport } from "./engine/phase/analysis";
import { LinkedProgram } from "./engine/phase/linkerPhase";
import { createBackend, OutputTarget } from "./engine/emitter/targets";
import { renderAllFiles, RenderedFile } from "./engine/phase/emitterPhase";
import { ResolutionRun, resolvedInputRoot } from "./resolution/run";
import type { Diagnostic, LogSink } from "./api/types";

export { TranspileException };
export { ResolutionRun, resolvedInputRoot };
export type { AnalysisReport, ProgramReport };

export interface TranspilerOptions {
  files: string[];
  outDir?: string;
  debug?: boolean;
  tsConfigFilePath?: string;
  /** See `PackageJsOptions.jsRoot`. */
  jsRoot?: string;
  /** Output format: `package:js` (the default, v1's) or `js_interop` (D-06). */
  target?: OutputTarget;
  /**
   * Directory output paths are made relative to. Default: the common
   * ancestor of the input files (`resolvedInputRoot`). The CLI's `--base-path`
   * (HD-14); the caller guarantees every input lies under it.
   */
  inputRoot?: string;
}

export interface TranspileFromStringOptions {
  /** Virtual file name the source is treated as. Determines the Dart library name. */
  fileName?: string;
  debug?: boolean;
  /** Output format, as for `TranspilerOptions.target`. */
  target?: OutputTarget;
}

export interface TranspileFromStringResult {
  /** The generated Dart source */
  content: string;
  /**
   * Syntax errors in the input, statement-generation diagnostics and every
   * backend diagnostic (`I-02`), plus anything thrown during emission.
   */
  errors: TranspileException[];
  /** Every diagnostic of the run, as `generate()` returns them (`errors` is the subset above). */
  diagnostics: Diagnostic[];
  /** The owned linked program the content was rendered from, when linking ran. */
  program?: LinkedProgram;
}

export interface RenderReport {
  analysis: AnalysisReport;
  files: Map<string, RenderedFile>;
}

export interface TranspileReport extends RenderReport {
  writtenFiles: string[];
}

/**
 * The files named by `entries`: paths or glob patterns, relative to the
 * current directory. Test and watch inputs are written as patterns; the CLI
 * expands its own with `collectInputs` and passes files.
 */
export function expandInputs(entries: readonly string[]): string[] {
  return fg
    .sync([...entries], { absolute: true, onlyFiles: true, followSymbolicLinks: true })
    .map((file) => toCorePath(resolve(file)))
    .sort();
}

/** What `-l` prints, to the console: the only place the pipeline's log lines reach it. */
const consoleSink: LogSink = (line, level) => (level === "error" ? console.error(line) : console.log(line));

/**
 * Immutable options plus entry points. Holds no compiler state: every call to
 * `analyze`, `analyzeProgram`, `render`, `transpile` or `transpileFromString`
 * constructs an independent run that owns its `ts.Project`, resolution maps,
 * fallback records, symbol table, namespace aliases and diagnostics (task
 * 4.11, `R-14`). Overlapping calls — including two on one instance — cannot
 * observe each other.
 */
export class Transpiler {
  private readonly files: string[];
  private readonly outDir: string | undefined;
  private readonly debug: boolean;
  private readonly tsConfigFilePath: string | undefined;
  private readonly jsRoot: string | undefined;
  private readonly target: OutputTarget | undefined;
  private readonly inputRoot: string | undefined;

  constructor(options: TranspilerOptions) {
    if (!Array.isArray(options.files) || options.files.length === 0) {
      throw new TranspileException(
        "Files array cannot be empty",
        "INVALID_FILES",
      );
    }
    this.files = [...new Set(options.files)].sort();
    this.outDir = options.outDir;
    this.debug = options.debug ?? false;
    this.tsConfigFilePath = options.tsConfigFilePath;
    this.jsRoot = options.jsRoot;
    this.target = options.target;
    this.inputRoot = options.inputRoot ? resolve(options.inputRoot) : undefined;
  }

  /**
   * Phases 1 and 2 only: resolve inputs, build the symbol table, run the
   * linker. Returns explicit resolution, generation and link phase reports
   * without emitting anything.
   *
   * This is the seam consumers other than the emitter hang off — `tools/graph.ts`
   * uses it to render the dependency graph without producing Dart (`L-07`).
   */
  public async analyze(): Promise<AnalysisReport> {
    return (await this.analyzeProgram()).analysis;
  }

  /**
   * Phases 1 and 2, also returning the owned `LinkedProgram` that backends
   * consume. The program is deeply detached from the run that produced it.
   */
  public async analyzeProgram(): Promise<ProgramReport> {
    return this.guard(async () => {
      this.validateFiles();
      const run = new ResolutionRun(
        this.files.map((file) => toCorePath(resolve(file))),
        {
          fileSystem: createNodeFileSystem(),
          expandInputs,
          ...(this.tsConfigFilePath ? { tsConfigFilePath: toCorePath(resolve(this.tsConfigFilePath)) } : {}),
        },
      );
      return analyzeRun(run, this.debug ? consoleSink : undefined);
    });
  }

  /**
   * Phases 1-3, stopping short of the filesystem. Returns the analysis report
   * and rendered Dart source keyed by the path it would be written to (`E-11`).
   *
   * Generation diagnostics do not block rendering; callers that need partial
   * output inspect `analysis.generation`.
   */
  public async render(): Promise<RenderReport> {
    const { analysis, program } = await this.analyzeProgram();
    const inputRoot = this.inputRoot
      ? toCorePath(this.inputRoot)
      : resolvedInputRoot(analysis.resolution.inputFiles);
    const rendered = await this.guard(() =>
      renderAllFiles(program, "", inputRoot, createBackend({ jsRoot: this.jsRoot, target: this.target })),
    );
    // The pipeline names outputs relative to the output directory; this
    // facade names them under it, as the CLI always did.
    const files = new Map<string, RenderedFile>();
    for (const [relativePath, file] of rendered) {
      const outputPath = join(this.resolvedOutDir(), ...relativePath.split("/"));
      files.set(outputPath, { ...file, outputPath });
      if (this.debug && file.diagnostics.length > 0) {
        console.log(`  ⚠️  ${outputPath}: ${file.diagnostics.length} backend diagnostic(s)`);
      }
    }
    return { analysis, files };
  }

  /**
   * The full pipeline: render, then write to disk.
   *
   * A generation failure blocks every write: output that silently omits a
   * declaration is worse than no output (design principle 1). Use `render()`
   * for partial results.
   */
  public async transpile(): Promise<TranspileReport> {
    const rendered = await this.render();
    const failures = rendered.analysis.generation;
    if (failures.length > 0) {
      const first = failures[0];
      throw new TranspileException(
        `Generation failed with ${failures.length} error(s); no files were written. First: ${first.message}`,
        "GENERATION_FAILED",
        first.file,
        first.line,
        first.column,
        failures,
      );
    }
    await this.guard(() => writeAllFiles(rendered.files, this.debug));

    if (this.debug) {
      console.log(
        `\n✅ Emitted ${rendered.files.size} Dart file(s) to ${this.resolvedOutDir()}`,
      );
    }
    return { ...rendered, writtenFiles: [...rendered.files.keys()].sort() };
  }

  private resolvedOutDir(): string {
    return this.outDir || "./dart_out";
  }

  /**
   * Wraps a pipeline step so anything that escapes it surfaces as a
   * TranspileException rather than a raw error.
   */
  private async guard<T>(fn: () => Promise<T> | T): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof DartBindgenError) {
        throw error;
      }
      throw new TranspileException(
        `Unexpected error during transpilation: ${error instanceof Error ? error.message : String(error)}`,
        "UNEXPECTED_ERROR",
      );
    }
  }

  /**
   * Transpiles a single in-memory `.d.ts` source to Dart, touching no
   * filesystem in either direction.
   *
   * A wrapper over the public `generate()`: the same pipeline over a memory
   * file system holding one file, so it is configured and resolves exactly as
   * a run on disk. Intended for tests and for embedding; multi-file features
   * (cross-file imports, augmentation across files) are by definition out of
   * scope here, since there is only one file. The recovered program of a file
   * with syntax errors is still rendered, and its errors are listed.
   */
  public static async transpileFromString(
    source: string,
    options: TranspileFromStringOptions = {},
  ): Promise<TranspileFromStringResult> {
    const fileName = options.fileName ?? "virtual.d.ts";
    const errors: TranspileException[] = [];
    let diagnostics: Diagnostic[] = [];
    let content = "";
    let program: LinkedProgram | undefined;
    try {
      const fileSystem = createMemoryFileSystem({ [fileName]: source });
      const path = coreResolve(fileName);
      const generation = await runGeneration(
        {
          fileSystem,
          inputs: [path],
          basePath: coreDirname(path),
          ...(options.target ? { target: options.target } : {}),
        },
        { renderOnFailure: true, anyInputExtension: true },
      );
      diagnostics = [...generation.result.diagnostics];
      for (const diagnostic of generation.result.diagnostics) {
        // Syntax and statement failures, then what the backend left out or
        // could not emit (`I-02`); link and resolution findings are reports.
        if (diagnostic.phase !== "syntax" && diagnostic.phase !== "symbols" && diagnostic.phase !== "emit") continue;
        errors.push(
          new TranspileException(diagnostic.message, diagnostic.code, fileName, diagnostic.line, diagnostic.column),
        );
      }
      program = generation.program;
      // Exactly one input file, so at most one rendered output.
      content = generation.rendered?.values().next().value?.content ?? "";
    } catch (error) {
      errors.push(
        error instanceof TranspileException
          ? error
          : new TranspileException(
              `Unexpected error during transpilation: ${error instanceof Error ? error.message : String(error)}`,
              "UNEXPECTED_ERROR",
              fileName,
            ),
      );
    }

    return { content, errors, diagnostics, ...(program ? { program } : {}) };
  }

  private validateFiles(): void {
    for (const file of this.files) {
      if (typeof file !== "string" || file.trim() === "") {
        throw new TranspileException(
          `Invalid file path: ${file}`,
          "INVALID_FILE_PATH",
          file,
        );
      }
    }
  }
}

/**
 * Writes rendered files to disk. The impure half of the emission phase.
 */
export async function writeAllFiles(
  files: Map<string, RenderedFile>,
  debug: boolean,
): Promise<void> {
  for (const [outputPath, file] of files) {
    await mkdir(dirname(outputPath), { recursive: true });
    await writeFile(outputPath, file.content, "utf-8");

    if (debug) {
      console.log(
        `  📝 ${file.sourceFile} → ${outputPath} (${file.symbolCount} symbols)`,
      );
    }
  }
}
