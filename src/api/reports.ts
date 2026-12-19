/**
 * Turns the pipeline's internal reports into the public ones: plain data with
 * no Maps or enums, and one list of diagnostics across every stage (D-09: a
 * degraded construct is always visible).
 */
import type { BackendDiagnostic } from "@emitter/backend";
import type { AnalysisReport } from "@engine/phase/analysis";
import type { LinkReport as InternalLinkReport } from "@engine/phase/linkerPhase";
import type { RenderedFile } from "@engine/phase/emitterPhase";
import { sourceFileOfFQN } from "@/symbol/fqn";
import type {
  Diagnostic,
  LinkReport,
  LinkStateName,
  LinkSymbolResult,
} from "./types";

export function toPublicLinkReport(report: InternalLinkReport): LinkReport {
  const symbols: LinkSymbolResult[] = [...report.results].map(([fqn, result]) => ({
    fqn,
    state: result.state as LinkStateName,
    ...("failure" in result ? { failure: result.failure } : {}),
    ...("viaChain" in result ? { viaChain: result.viaChain } : {}),
  }));
  return {
    valid: report.valid,
    broken: report.broken,
    aliasesMinted: report.aliasesMinted,
    aliasUseSites: report.aliasUseSites,
    semantic: report.semantic,
    symbols,
    edges: report.edges,
    diagnostics: report.diagnostics,
    moduleExportDiagnostics: report.moduleExportDiagnostics,
  };
}

/** `TS1005`: a TypeScript parse error, as opposed to a statement the generator could not process. */
const SYNTAX_CODE = /^TS\d+$/;

export function emitDiagnostic(diagnostic: BackendDiagnostic): Diagnostic {
  return {
    severity: "warning",
    phase: "emit",
    code: diagnostic.code,
    message: diagnostic.message,
    file: diagnostic.file,
  };
}

/**
 * Every diagnostic of a run, in pipeline order. Generation failures are
 * errors (HD-13); everything else is a warning about output that was produced.
 * A failed run's link and semantic findings describe a recovered program and
 * are left out, as the CLI leaves them out (HD-16).
 */
export function collectDiagnostics(
  analysis: AnalysisReport,
  files: readonly RenderedFile[],
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const failure of analysis.generation) {
    diagnostics.push({
      severity: "error",
      phase: SYNTAX_CODE.test(failure.code) ? "syntax" : "symbols",
      code: failure.code,
      message: failure.message,
      file: failure.file,
      ...(failure.line !== undefined ? { line: failure.line } : {}),
      ...(failure.column !== undefined ? { column: failure.column } : {}),
    });
  }

  for (const issue of analysis.resolution.unresolved) {
    const what = issue.kind === "types" ? "type reference" : issue.kind === "path" ? "path reference" : issue.kind;
    diagnostics.push({
      severity: "warning",
      phase: "resolution",
      code: issue.reason === "notFound" ? "MODULE_NOT_FOUND" : "MODULE_AMBIGUOUS",
      message:
        issue.reason === "notFound"
          ? `Cannot resolve the ${what} "${issue.specifier}"`
          : `The ${what} "${issue.specifier}" matches several input files: ${(issue.candidates ?? []).join(", ")}`,
      file: issue.file,
    });
  }
  if (analysis.generation.length > 0) return diagnostics;

  const link = analysis.link;
  for (const edge of link.edges) {
    if (edge.resolution.kind === "resolved") continue;
    diagnostics.push({
      severity: "warning",
      phase: "link",
      code: edge.resolution.kind === "missing" ? "REFERENCE_UNRESOLVED" : "REFERENCE_AMBIGUOUS",
      message:
        edge.resolution.kind === "missing"
          ? `"${edge.writtenName}" in ${edge.from} resolves to nothing (looked for ${edge.resolution.lookupFQN})`
          : `"${edge.writtenName}" in ${edge.from} is ambiguous (${edge.resolution.candidates.join(", ")})`,
      file: sourceFileOfFQN(edge.from),
    });
  }
  for (const diagnostic of link.diagnostics) {
    diagnostics.push({
      severity: "warning",
      phase: "link",
      code: diagnostic.code,
      message: `${diagnostic.ownerFQN} --${diagnostic.writtenName}: ${diagnostic.message}`,
      file: sourceFileOfFQN(diagnostic.ownerFQN),
    });
  }
  for (const diagnostic of link.semantic.diagnostics) {
    diagnostics.push({
      severity: "warning",
      phase: "semantic",
      code: diagnostic.code,
      message: diagnostic.message,
      file: sourceFileOfFQN(diagnostic.ownerFQN),
    });
  }
  for (const diagnostic of link.moduleExportDiagnostics) {
    diagnostics.push({
      severity: "warning",
      phase: "exports",
      code: diagnostic.code,
      message: diagnostic.message,
      file: diagnostic.file,
      line: diagnostic.line,
    });
  }
  for (const file of files) {
    for (const diagnostic of file.diagnostics) diagnostics.push(emitDiagnostic(diagnostic));
  }
  return diagnostics;
}
