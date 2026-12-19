/**
 * Module resolution for one run: the ts-morph project over the supplied file
 * system, the categorized file maps and the fallback records the resolution
 * host emits. Core-safe (D-40): it reads files only through a `FileSystem`,
 * prints only through a `LogSink` and knows no current directory.
 */
import * as ts from "ts-morph";
import type { FileSystem, LogSink } from "@/api/types";
import { toTsHost } from "@/api/tsHost";
import { TranspileException } from "@/errors";
import { dirname, join, resolve, rootOf } from "@/paths";
import { resolutionDetails, resolutionSummary } from "@/reporting/format";
import { isStdlibFile } from "./stdlib";
import { ModuleFallbackResolution, ModuleResolutionIssue, ResolutionReport } from "./types";
import {
  createDeclarationResolutionHost,
  DeclarationResolutionHost,
  ModuleFallbackAmbiguity,
} from "./moduleHost";

/**
 * Root that output paths are made relative to.
 *
 * Uses the longest common ancestor of all resolved input files so sibling
 * source trees remain distinct under the output directory (`R-03`).
 */
export function resolvedInputRoot(inputFiles: readonly string[]): string {
  const directories = inputFiles.map((file) => resolve(dirname(file)));
  if (directories.length === 0) return ".";

  const roots = new Set(directories.map((directory) => rootOf(directory)));
  if (roots.size !== 1) {
    throw new TranspileException(
      "Input files do not share a filesystem root",
      "NO_COMMON_INPUT_ROOT",
    );
  }

  const root = [...roots][0];
  const parts = directories.map((directory) => directory.substring(root.length).split("/").filter(Boolean));
  const common: string[] = [];
  for (let index = 0; index < Math.min(...parts.map((value) => value.length)); index++) {
    const segment = parts[0][index];
    if (parts.every((value) => value[index] === segment)) common.push(segment);
    else break;
  }
  return join(root, ...common);
}

/**
 * Normalize a file path to use forward slashes (POSIX style): ts-morph always
 * does, and a path from outside the core may not.
 */
function toForwardSlash(p: string): string {
  return p.split("\\").join("/");
}

/**
 * Module resolution state for exactly one analysis run: the project, the
 * categorized file maps and the fallback records the resolution host emits.
 * Constructed per call and discarded with it.
 */
export class ResolutionRun {
  public readonly project: ts.Project;
  public readonly inputFiles = new Map<string, ts.SourceFile>();
  public readonly packageDepFiles = new Map<string, ts.SourceFile>();
  /**
   * Host library files are recorded by name only: dartify never parses them,
   * so materializing ts-morph wrappers for ~50 lib files was waste (`R-05`).
   */
  public readonly stdlibFiles = new Set<string>();
  private readonly moduleFallbacks: ModuleFallbackResolution[] = [];
  private resolutionHost: DeclarationResolutionHost | undefined;
  private readonly expandInputs: ((entries: readonly string[]) => string[]) | undefined;
  private readonly moduleFallbackAmbiguities: ModuleFallbackAmbiguity[] = [];

  constructor(
    private readonly files: readonly string[],
    options: {
      fileSystem: FileSystem;
      tsConfigFilePath?: string;
      /**
       * Turns the entries of `files` into the files to load, on every build.
       * Only the Node-bound watch session and test facade pass one (their
       * entries may be glob patterns); the public pipeline names files.
       */
      expandInputs?: (entries: readonly string[]) => string[];
    },
  ) {
    this.expandInputs = options.expandInputs;
    // One host for every file system: memory and disk share the project
    // configuration and the module resolution below.
    const fileSystem = toTsHost(options.fileSystem);
    if (options.tsConfigFilePath) {
      this.project = new ts.Project({
        tsConfigFilePath: options.tsConfigFilePath,
        skipAddingFilesFromTsConfig: true,
        fileSystem,
        compilerOptions: {
          types: [],
        },
      });
    } else {
      this.project = new ts.Project({
        fileSystem,
        compilerOptions: {
          target: ts.ts.ScriptTarget.ES2020,
          module: ts.ts.ModuleKind.ESNext,
          moduleResolution: ts.ts.ModuleResolutionKind.Bundler,
          types: [],
          skipLibCheck: true,
          noEmit: true,
        },
        resolutionHost: (this.resolutionHost = createDeclarationResolutionHost(
          files.map((file) => toForwardSlash(resolve(file))),
          {
            resolved: (fallback) => this.moduleFallbacks.push(fallback),
            ambiguous: (ambiguity) =>
              this.moduleFallbackAmbiguities.push(ambiguity),
          },
        )),
      });
    }
  }

  /**
   * Forgets every module lookup, found or not, so the next resolution looks
   * at the file system again: a watch session calls it when files were
   * created or deleted (DAR-016).
   */
  public invalidateResolutions(): void {
    this.resolutionHost?.invalidate();
  }

  /**
   * Add input files to the project, resolve all transitive dependencies,
   * and categorize every resolved file into input / packageDep / stdlib.
   */
  /**
   * Removes project files no input reaches through imports, re-exports,
   * module augmentations or reference directives, using the compiler's own
   * resolution. Returns whether anything was removed.
   */
  private pruneUnreachable(inputs: readonly ts.SourceFile[]): boolean {
    // Resolution lookups the compiler exposes at runtime but omits from its
    // public typings; they answer with the program's own resolution results.
    const program = this.project.getProgram().compilerObject as ts.ts.Program & {
      getResolvedModuleFromModuleSpecifier(
        specifier: ts.ts.StringLiteralLike,
        sourceFile: ts.ts.SourceFile,
      ): { resolvedModule?: { resolvedFileName: string } } | undefined;
      getSourceFileFromReference(
        sourceFile: ts.ts.SourceFile,
        reference: ts.ts.FileReference,
      ): ts.ts.SourceFile | undefined;
      getResolvedTypeReferenceDirectiveFromTypeReferenceDirective(
        reference: ts.ts.FileReference,
        sourceFile: ts.ts.SourceFile,
      ): { resolvedTypeReferenceDirective?: { resolvedFileName?: string } } | undefined;
    };
    const reachable = new Set<string>();
    const queue = inputs.map((input) => String(input.getFilePath()));
    while (queue.length > 0) {
      const fileName = queue.pop()!;
      if (reachable.has(fileName)) continue;
      reachable.add(fileName);
      const sourceFile = program.getSourceFile(fileName);
      if (!sourceFile) continue;
      const compiled = sourceFile as ts.ts.SourceFile & {
        imports?: readonly ts.ts.Node[];
        moduleAugmentations?: readonly ts.ts.Node[];
      };
      for (const specifier of [...(compiled.imports ?? []), ...(compiled.moduleAugmentations ?? [])]) {
        if (!ts.ts.isStringLiteralLike(specifier)) continue;
        const target = program.getResolvedModuleFromModuleSpecifier(specifier, sourceFile)
          ?.resolvedModule?.resolvedFileName;
        if (target) queue.push(target);
      }
      for (const reference of sourceFile.referencedFiles) {
        const target = program.getSourceFileFromReference(sourceFile, reference)?.fileName;
        if (target) queue.push(target);
      }
      for (const reference of sourceFile.typeReferenceDirectives) {
        const target = program.getResolvedTypeReferenceDirectiveFromTypeReferenceDirective(
          reference,
          sourceFile,
        )?.resolvedTypeReferenceDirective?.resolvedFileName;
        if (target) queue.push(target);
      }
    }
    let removed = false;
    for (const sourceFile of this.project.getSourceFiles()) {
      if (reachable.has(String(sourceFile.getFilePath()))) continue;
      this.project.removeSourceFile(sourceFile);
      removed = true;
    }
    return removed;
  }

  /**
   * Re-entrant: a watch session calls it again after refreshing changed files,
   * and the project's program is rebuilt incrementally.
   */
  public resolveAndCategorize(): void {
    this.inputFiles.clear();
    this.packageDepFiles.clear();
    this.stdlibFiles.clear();
    // Named files, never patterns: a path with glob characters in it is a
    // path. One that has vanished (a watch session) is skipped, as a pattern
    // that matches nothing is.
    const addedSourceFiles = (this.expandInputs ? this.expandInputs(this.files) : this.files).flatMap((file) => {
      const sourceFile = this.project.addSourceFileAtPathIfExists(file);
      return sourceFile ? [sourceFile] : [];
    });
    this.project.resolveSourceFileDependencies();
    // A long-lived project (watch mode) keeps every file it ever loaded as a
    // root; drop the ones the inputs no longer reach, so the program is the
    // one a cold compilation would build. A no-op on a fresh project.
    if (this.pruneUnreachable(addedSourceFiles)) this.project.resolveSourceFileDependencies();

    // project.getSourceFiles() only returns explicitly added files.
    // The TS program's getSourceFiles() returns ALL resolved files including
    // @types/ packages resolved via /// <reference types> and import statements.
    const allProgramFiles = this.project
      .getProgram()
      .compilerObject.getSourceFiles()
      .slice()
      .sort((a, b) => a.fileName.localeCompare(b.fileName));
    const inputSet = new Set(
      addedSourceFiles.map((sourceFile) =>
        toForwardSlash(sourceFile.getFilePath()),
      ),
    );

    for (const sf of allProgramFiles) {
      const fileName = toForwardSlash(sf.fileName);
      if (!inputSet.has(fileName) && isStdlibFile(fileName)) {
        this.stdlibFiles.add(fileName);
        continue;
      }
      const morphSf =
        this.project.getSourceFile(sf.fileName) ??
        this.project.addSourceFileAtPath(sf.fileName);
      if (inputSet.has(fileName)) {
        this.inputFiles.set(fileName, morphSf);
      } else {
        this.packageDepFiles.set(fileName, morphSf);
      }
    }
  }

  /**
   * Print a categorized summary of all resolved source files.
   */
  public printResolutionSummary(log: LogSink): void {
    for (const line of resolutionSummary(
      {
        inputFiles: [...this.inputFiles.keys()],
        packageDependencies: [...this.packageDepFiles.keys()],
        stdlibFiles: [...this.stdlibFiles.keys()],
      },
      this.files.length,
    )) {
      log(line, "info");
    }
  }

  private readonly issueCache = new Map<string, ModuleResolutionIssue[]>();

  /**
   * Scan source files for unresolved references. Files in `reuse` (unchanged
   * since the last scan, in a watch session) keep their cached issues.
   */
  private detectUnresolvedDeps(reuse?: ReadonlySet<string>): ModuleResolutionIssue[] {
    const allResolvedPaths = new Set([
      ...this.inputFiles.keys(),
      ...this.packageDepFiles.keys(),
      ...this.stdlibFiles.keys(),
    ]);

    // Only package paths can satisfy a `/// <reference types>`; computed once
    // and only when a file has such a directive (it was an O(files × refs)
    // scan over every resolved path, 270 ms on three.js).
    let packagePaths: string[] | undefined;
    const resolvedPackagePaths = () =>
      (packagePaths ??= [...allResolvedPaths].filter((path) => path.includes("node_modules/")));
    const unresolvedRefs: ModuleResolutionIssue[] = [];
    const ambiguities = new Map(
      this.moduleFallbackAmbiguities.map((item) => [
        `${item.file}\u0000${item.specifier}`,
        item.candidates,
      ]),
    );

    for (const sf of this.project.getSourceFiles()) {
      const cacheKey = toForwardSlash(sf.getFilePath());
      const cached = reuse?.has(cacheKey) ? this.issueCache.get(cacheKey) : undefined;
      if (cached) {
        unresolvedRefs.push(...cached);
        continue;
      }
      const firstIssue = unresolvedRefs.length;
      for (const ref of sf.getPathReferenceDirectives()) {
        const refText = ref.getFileName();
        const resolvedPath = toForwardSlash(
          resolve(dirname(String(sf.getFilePath())), refText),
        );
        if (
          !allResolvedPaths.has(resolvedPath) &&
          !allResolvedPaths.has(resolvedPath.replace(/\.ts$/, ".d.ts"))
        ) {
          unresolvedRefs.push({
            file: sf.getFilePath(),
            specifier: refText,
            kind: "path",
            reason: "notFound",
          });
        }
      }

      for (const ref of sf.getTypeReferenceDirectives()) {
        const refText = ref.getFileName();
        const isResolved = resolvedPackagePaths().some(
          (p) =>
            p.includes(`@types/${refText}`) ||
            p.includes(`node_modules/${refText}`),
        );
        if (!isResolved) {
          unresolvedRefs.push({
            file: sf.getFilePath(),
            specifier: refText,
            kind: "types",
            reason: "notFound",
          });
        }
      }

      for (const importDecl of sf.getImportDeclarations()) {
        const moduleSpecifier = importDecl.getModuleSpecifierValue();
        if (!importDecl.getModuleSpecifierSourceFile()) {
          const file = toForwardSlash(sf.getFilePath());
          const candidates = ambiguities.get(`${file}\u0000${moduleSpecifier}`);
          unresolvedRefs.push({
            file,
            specifier: moduleSpecifier,
            kind: "import",
            reason: candidates ? "ambiguousExplicitInput" : "notFound",
            candidates,
          });
        }
      }

      for (const exportDecl of sf.getExportDeclarations()) {
        const moduleSpecifier = exportDecl.getModuleSpecifierValue();
        if (moduleSpecifier && !exportDecl.getModuleSpecifierSourceFile()) {
          const file = toForwardSlash(sf.getFilePath());
          const candidates = ambiguities.get(`${file}\u0000${moduleSpecifier}`);
          unresolvedRefs.push({
            file,
            specifier: moduleSpecifier,
            kind: "export",
            reason: candidates ? "ambiguousExplicitInput" : "notFound",
            candidates,
          });
        }
      }
      this.issueCache.set(cacheKey, unresolvedRefs.slice(firstIssue));
    }

    return unresolvedRefs.sort((a, b) =>
      `${a.file}\u0000${a.kind}\u0000${a.specifier}`.localeCompare(
        `${b.file}\u0000${b.kind}\u0000${b.specifier}`,
      ),
    );
  }

  public buildResolutionReport(reuse?: ReadonlySet<string>): ResolutionReport {
    const fallbacks = [
      ...new Map(
        this.moduleFallbacks.map((fallback) => [
          `${fallback.file}\u0000${fallback.specifier}\u0000${fallback.resolvedFile}`,
          fallback,
        ]),
      ).values(),
    ].sort((a, b) =>
      `${a.file}\u0000${a.specifier}`.localeCompare(
        `${b.file}\u0000${b.specifier}`,
      ),
    );

    return {
      inputFiles: [...this.inputFiles.keys()].sort(),
      packageDependencies: [...this.packageDepFiles.keys()].sort(),
      stdlibFiles: [...this.stdlibFiles.keys()].sort(),
      unresolved: this.detectUnresolvedDeps(reuse),
      fallbacks,
    };
  }

  public printResolutionDetails(report: ResolutionReport, log: LogSink): void {
    for (const line of resolutionDetails(report)) log(line, "info");
  }
}
