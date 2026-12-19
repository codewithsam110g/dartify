/**
 * The public types of `dart_bindgen` (D-40). Everything here is plain data:
 * no IR, ts-morph or TypeScript object appears in a public type, so the
 * compiler behind the generator can change without breaking users.
 */
import type { OutputTarget } from "../engine/emitter/targets";
import type { LinkDiagnostic, LinkEdge, LinkFailure } from "../engine/phase/linkerPhase";
import type { SemanticReport } from "../engine/semantic/types";
import type { ModuleExportDiagnostic } from "../symbol/exports";
import type { ResolutionReport } from "../resolution/types";

export type { OutputTarget, ResolutionReport };
export type {
  LinkDiagnostic,
  LinkEdge,
  LinkFailure,
  ModuleExportDiagnostic,
  SemanticReport,
};
export type {
  ModuleFallbackResolution,
  ModuleReferenceKind,
  ModuleResolutionIssue,
} from "../resolution/types";
export type {
  SemanticDiagnostic,
  SemanticRedirect,
  SuppressedAugmentation,
} from "../engine/semantic/types";

// -- File systems ----------------------------------------------------------

/** One entry of a directory listing. */
export interface DirectoryEntry {
  /** The entry's name, without its directory. */
  readonly name: string;
  readonly kind: "file" | "directory";
}

/**
 * The files the generator reads. Every path is absolute and POSIX (`/dir/a.d.ts`;
 * `C:/dir/a.d.ts` for a drive): the core knows no other form and no current
 * directory. The generator never writes through it.
 *
 * Reads are synchronous because the TypeScript compiler's module resolution
 * is. `dart_bindgen/node` supplies the disk; `createMemoryFileSystem` supplies
 * memory.
 */
export interface FileSystem {
  /** The file's text, or `undefined` when there is no such file. */
  readFile(path: string): string | undefined;
  fileExists(path: string): boolean;
  directoryExists(path: string): boolean;
  /** The entries directly inside a directory; empty when it does not exist. */
  readDirectory(path: string): readonly DirectoryEntry[];
  /** The canonical path after resolving symbolic links. Default: the path itself. */
  realpath?(path: string): string;
  /** Whether names differ by case. Default `true`. */
  readonly caseSensitive?: boolean;
  /**
   * The directory the compiler treats as the current one: an absolute path in
   * this file system. It decides one thing, where TypeScript looks for the
   * default type roots (`node_modules/@types` from this directory upward, for
   * `/// <reference types="…" />`). The core never reads the process's own
   * working directory, so it is the file system that supplies one:
   * `createNodeFileSystem` supplies the process's, as the CLI has always
   * behaved. Default `/`.
   */
  readonly currentDirectory?: string;
}

/** A file system held in memory. */
export interface MemoryFileSystem extends FileSystem {
  /** Adds or replaces a file; its directories appear with it. */
  writeFile(path: string, content: string): void;
  /** Every file by absolute path, in path order. */
  files(): ReadonlyMap<string, string>;
}

/** Files by path. A path without a leading `/` is taken relative to the root `/`. */
export type FileMap = Readonly<Record<string, string>>;

/** The standard library TypeScript brings with it, as the generator sees it. */
export interface StandardLibrary {
  /** The version of the TypeScript the library files belong to. */
  readonly typescriptVersion: string;
  /** Lib file name (`lib.es5.d.ts`) to its text. */
  readonly files: Readonly<Record<string, string>>;
  /** Directory the generator reads them from (the same in memory and on disk). */
  readonly directory: string;
}

// -- Diagnostics -----------------------------------------------------------

/**
 * The stage a diagnostic comes from: `syntax` (TypeScript parse errors),
 * `symbols` (a statement symbol generation could not process), `resolution`
 * (a module that was not found), `link` (a reference that resolves to nothing
 * or to several declarations, or a compiler fallback), `semantic` (a
 * declaration merge or rename the generator had to decide), `exports` (a
 * re-export that does not resolve) and `emit` (a note from the backend).
 */
export type DiagnosticPhase =
  | "syntax"
  | "symbols"
  | "resolution"
  | "link"
  | "semantic"
  | "exports"
  | "emit";

export interface Diagnostic {
  /**
   * `error`: generation failed, so no file was produced (syntax errors and
   * statements that could not be processed). `warning`: output was produced,
   * but something was degraded, dropped or left unresolved: nothing is ever
   * degraded silently (D-09).
   */
  readonly severity: "error" | "warning";
  readonly phase: DiagnosticPhase;
  /** A TypeScript code (`TS1005`) or a dart_bindgen code (`EMIT_ERROR`, `HERITAGE_DROPPED`, ...). */
  readonly code: string;
  readonly message: string;
  /** Absolute path of the declaration file the diagnostic is about. */
  readonly file?: string;
  /** 1-based. */
  readonly line?: number;
  /** 1-based. */
  readonly column?: number;
}

// -- Reports ---------------------------------------------------------------

export type LinkStateName =
  | "LinkedIndependent"
  | "LinkedResolved"
  | "NotLinkedDirect"
  | "NotLinkedIndirect";

/** Whether one symbol's references all resolved, and if not, why. */
export interface LinkSymbolResult {
  /** The symbol's fully qualified name (the declaring file and its path inside it). */
  readonly fqn: string;
  readonly state: LinkStateName;
  readonly failure?: LinkFailure;
  /** For `NotLinkedIndirect`: the chain of symbols the failure comes through. */
  readonly viaChain?: readonly string[];
}

/** What linking and semantic analysis found, as data. */
export interface LinkReport {
  readonly valid: number;
  readonly broken: number;
  readonly aliasesMinted: number;
  readonly aliasUseSites: number;
  readonly semantic: SemanticReport;
  readonly symbols: readonly LinkSymbolResult[];
  readonly edges: readonly LinkEdge[];
  /** References the type checker had to resolve where the generator could not. */
  readonly diagnostics: readonly LinkDiagnostic[];
  readonly moduleExportDiagnostics: readonly ModuleExportDiagnostic[];
}

/** The structured reports the CLI's `-l` and `-lv` draw on. */
export interface GenerateReports {
  readonly resolution: ResolutionReport;
  readonly link: LinkReport;
}

// -- Generation ------------------------------------------------------------

/**
 * `info` lines belong on standard output, `warn` and `error` lines on
 * standard error (`warn` is a finding about output that was produced, `error`
 * a failure or a log of one).
 */
export type LogLevel = "info" | "warn" | "error";

/** Receives the lines the CLI's `-l` prints. The generator never prints itself. */
export type LogSink = (line: string, level: LogLevel) => void;

/** Where in a run a report line belongs: see `formatReport`. */
export type ReportStage = "analysis" | "emission" | "summary";

/** One line of text a run prints, and where it goes. */
export interface ReportLine {
  /** One `console.log`/`warn`/`error` argument; it may hold line breaks (a blank line before a heading). */
  readonly text: string;
  readonly level: LogLevel;
  readonly stage: ReportStage;
}

export interface FormatReportOptions {
  /** The CLI's `-l`: also the module resolution, symbol generation and link logs, and the per-library backend notes. */
  logs?: boolean;
  /** The CLI's `-v`: also the detailed linker, semantic and emission report. Implies `logs`. */
  verbose?: boolean;
  /** How a library's path is shown in the per-library notes (the CLI shows it under its output directory). Default: `file.path`. */
  outputPath?: (file: GeneratedFile) => string;
  /** How a source file is shown in a failure line (the CLI shows it relative to the working directory). Default: as the core names it. */
  displayPath?: (file: string) => string;
}

export interface GenerateOptions {
  /** Where declaration files are read from. */
  fileSystem: FileSystem;
  /**
   * The declaration files to generate bindings for (`.d.ts`, `.d.mts`,
   * `.d.cts`), as absolute paths in `fileSystem`. Everything they import is
   * read for its types. A file that is not an input (another package's typings
   * under `node_modules`, a linked package) is generated and emitted too when
   * the inputs use its declarations, as the CLI has always done; the standard
   * library is not.
   */
  inputs: readonly string[];
  /** Output format. Default `package:js`. */
  target?: OutputTarget;
  /** A global that module libraries are reached through (the CLI's `--js-root`). */
  jsRoot?: string;
  /**
   * Directory that output paths are relative to; every input must lie under
   * it. Default: the deepest directory that contains all inputs.
   */
  basePath?: string;
  /** Absolute path of a `tsconfig.json` to read module resolution settings from, through `fileSystem`. */
  tsconfig?: string;
  /** Receives what the CLI's `-l` prints, line by line. */
  log?: LogSink;
}

export interface GeneratedFile {
  /** Path relative to the base path, with `/` separators, ending in `.dart`. */
  readonly path: string;
  /** The Dart source. */
  readonly content: string;
  /** The declaration file it was generated from; absent for the shared support library. */
  readonly source?: string;
  /** How many declarations contributed to it. */
  readonly symbolCount: number;
  /** The backend notes about this file (also listed in `GenerateResult.diagnostics`). */
  readonly diagnostics: readonly Diagnostic[];
}

export interface GenerateResult {
  /**
   * `false` when generation failed (a `severity: "error"` diagnostic, HD-13):
   * `files` is then empty, because output that silently omits a declaration is
   * worse than none.
   */
  readonly ok: boolean;
  /** In a fixed order: sources by path, the shared support library last. */
  readonly files: readonly GeneratedFile[];
  /** Every diagnostic of the run, errors first, then in pipeline order. */
  readonly diagnostics: readonly Diagnostic[];
  readonly reports: GenerateReports;
}
