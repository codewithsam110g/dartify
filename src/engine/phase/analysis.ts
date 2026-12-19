/**
 * Phases 1 and 2 over one resolution run: symbol generation, then the semantic
 * and linking passes. Core-safe (D-40): it prints only through the `LogSink`
 * it is handed, which is what the CLI's `-l` shows.
 */
import { SymbolTable } from "@/symbol/table";
import { ModuleExportTable } from "@/symbol/exports";
import type { LogSink } from "@/api/types";
import { generationFailureBlock, linkSummary } from "@/reporting/format";
import { ResolutionRun } from "@/resolution/run";
import type { ResolutionReport } from "@/resolution/types";
import {
  generateSymbols,
  GenerationDiagnostic,
  NamespaceExports,
  syntacticDiagnosticsOf,
} from "./symbolGeneration";
import { LinkedProgram, LinkReport, runLinker } from "./linkerPhase";

export interface AnalysisReport {
  resolution: ResolutionReport;
  /** Statements symbol generation could not process (`R-13`). */
  generation: GenerationDiagnostic[];
  link: LinkReport;
}

export interface ProgramReport {
  analysis: AnalysisReport;
  program: LinkedProgram;
}

/**
 * Resolves the run's inputs, builds the symbol table and links it. The
 * program is deeply detached from the run that produced it.
 */
export async function analyzeRun(run: ResolutionRun, log?: LogSink): Promise<ProgramReport> {
  run.resolveAndCategorize();
  const resolution = run.buildResolutionReport();

  if (log) {
    run.printResolutionSummary(log);
    run.printResolutionDetails(resolution, log);
  }

  // Phase 1: Symbol generation into run-owned state.
  const symbolTable = new SymbolTable();
  const namespaceExports: NamespaceExports = new Map();
  const moduleExports: ModuleExportTable = new Map();
  const generation: GenerationDiagnostic[] = [];
  for (const [filePath, sourceFile] of [...run.inputFiles, ...run.packageDepFiles]) {
    generation.push(
      ...syntacticDiagnosticsOf(sourceFile),
      ...(await generateSymbols(
        filePath,
        sourceFile,
        symbolTable,
        namespaceExports,
        moduleExports,
      )),
    );
  }

  // Phase 2: semantic normalization followed by reference linking.
  const program = await runLinker(
    symbolTable,
    namespaceExports,
    moduleExports,
    [...run.inputFiles.keys()].sort(),
    [...run.inputFiles.keys(), ...run.packageDepFiles.keys()],
  );
  if (log) {
    logGenerationDiagnostics(generation, log);
    logLinkSummary(program.report, log);
  }
  return {
    analysis: { resolution, generation, link: program.report },
    program,
  };
}

function logGenerationDiagnostics(
  diagnostics: readonly GenerationDiagnostic[],
  log: LogSink,
): void {
  for (const line of generationFailureBlock(diagnostics)) log(line, "error");
}

function logLinkSummary(report: LinkReport, log: LogSink): void {
  for (const line of linkSummary(report)) log(line, "info");
}
