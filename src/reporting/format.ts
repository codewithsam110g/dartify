/**
 * The text a run prints, as data: the one place it is worded. Pure and
 * core-safe (D-40): it returns lines and prints nothing, so the CLI, the watch
 * session and the library's own `formatReport` cannot drift apart. Each entry
 * is one `console.log`/`warn`/`error` call's argument, and its level says
 * which: `info` to standard output, `warn` and `error` to standard error.
 */
import type { LogLevel } from "../api/types";
import {
  formatLinkWarning,
  formatSemanticWarning,
  formatVerboseLinkReport,
  LinkReportData,
} from "./linker";

export interface Line {
  text: string;
  level: LogLevel;
}

/** A generation failure: a syntax error or a statement that could not be processed. */
export interface GenerationFailure {
  code: string;
  message: string;
  file: string;
  line?: number;
  column?: number;
}

/**
 * The parts of a run that are reported. A one-shot run supplies them from its
 * `GenerateResult`; a watch rebuild and the tests supply the pipeline's own,
 * which has the same fields.
 */
export interface RunData {
  analysis: {
    generation: readonly GenerationFailure[];
    link: LinkReportData;
    resolution: { unresolved: readonly unknown[] };
  };
  files: ReadonlyMap<string, { diagnostics: readonly { code: string; message: string }[] }>;
}

const byName = (a: string, b: string) => a.localeCompare(b);

/** `-l`: the module resolution summary, in the order the compiler loaded the files. */
export function resolutionSummary(
  report: { inputFiles: readonly string[]; packageDependencies: readonly string[]; stdlibFiles: readonly string[] },
  inputCount: number,
): string[] {
  // The compiler loads files in this order; the report keeps them sorted by code unit.
  const inputs = [...report.inputFiles].sort(byName);
  const packages = [...report.packageDependencies].sort(byName);
  const stdlib = [...report.stdlibFiles].sort(byName);
  const total = inputs.length + packages.length + stdlib.length;
  const lines = [
    `\n========================================`,
    `  Source Path Resolution Summary`,
    `========================================`,
    `  Input files (from CLI):     ${inputCount}`,
    `  Total resolved files:       ${total}`,
    `  ── Categorized ──`,
    `  📥 Input files:             ${inputs.length}`,
    `  📦 Package dependencies:    ${packages.length}`,
    `  📚 Stdlib / Node builtins:  ${stdlib.length}`,
    `========================================\n`,
    `📥 Input file paths (${inputs.length}):`,
    ...inputs.map((file, index) => `  ${index + 1}. ${file}`),
  ];
  if (packages.length > 0) {
    lines.push(`\n📦 Package Dependencies (${packages.length}):`, ...packages.map((file, index) => `  ${index + 1}. ${file}`));
  }
  if (stdlib.length > 0) {
    lines.push(`\n📚 Stdlib / Node.js Builtins (${stdlib.length}):`, ...stdlib.map((file, index) => `  ${index + 1}. ${file}`));
  }
  lines.push(`\nDelta: ${total - inputCount} additional files resolved via dependencies`);
  return lines;
}

/** `-l`: module fallbacks and unresolved references. */
export function resolutionDetails(report: {
  fallbacks: readonly { strategy: string; specifier: string; resolvedFile: string }[];
  unresolved: readonly { file: string; specifier: string; kind: string; candidates?: readonly string[] }[];
}): string[] {
  const lines: string[] = [];
  if (report.fallbacks.length > 0) {
    lines.push(`\n🔁 Module fallbacks (${report.fallbacks.length}):`);
    for (const fallback of report.fallbacks) {
      lines.push(`  [${fallback.strategy}] ${fallback.specifier} → ${fallback.resolvedFile}`);
    }
  }
  if (report.unresolved.length > 0) {
    lines.push(`\n⚠️  Unresolved Dependencies (${report.unresolved.length}):`, `----------------------------------------`);
    for (const { file, specifier, kind, candidates } of report.unresolved) {
      lines.push(`  [${kind}] ${specifier}`, `    ↳ from: ${file}`);
      if (candidates) lines.push(`    ↳ candidates: ${candidates.join(", ")}`);
    }
    lines.push(`----------------------------------------`);
  } else {
    lines.push(`\n✅ All dependencies resolved successfully.`);
  }
  return lines;
}

/** `-l`: the statements symbol generation could not process (standard error). */
export function generationFailureBlock(
  failures: readonly { code: string; file: string; line?: number; message: string }[],
): string[] {
  if (failures.length === 0) return [];
  return [
    `\n⚠️  Symbol generation: ${failures.length} statement(s) failed`,
    ...failures.map((failure) => {
      const at = failure.line !== undefined ? `:${failure.line}` : "";
      return `  [${failure.code}] ${failure.file}${at} — ${failure.message}`;
    }),
  ];
}

/** `-l`: the link summary. */
export function linkSummary(link: { valid: number; broken: number; diagnostics: { length: number } }): string[] {
  const lines = [`\n  ✅ Graph Verification Complete: ${link.valid} valid, ${link.broken} broken.`];
  if (link.diagnostics.length > 0) lines.push(`  ⚠️  ${link.diagnostics.length} checker fallback diagnostic(s).`);
  return lines;
}

/** `path:line:column TSnnnn message`, one line per failure (HD-13). `display` names a file as the user reads it. */
export function formatGenerationFailure(
  failure: GenerationFailure,
  display: (file: string) => string = (file) => file,
): string {
  const file = display(failure.file);
  const where =
    failure.line === undefined
      ? file
      : `${file}:${failure.line}${failure.column === undefined ? "" : `:${failure.column}`}`;
  return `${where} ${failure.code} ${failure.message}`;
}

export interface SummaryOptions {
  /** `-v`: itemize the linker, semantic and emission records. */
  verbose: boolean;
  /** How a file is shown in a failure line. Default: as the core names it. */
  displayPath?: (file: string) => string;
}

/**
 * What every run prints once it has finished: the failures of one that failed,
 * otherwise the link, semantic, emission and module-resolution lines (with
 * `-lv`, the detailed linker report). One-shot runs and every watch rebuild go
 * through here, so a diagnostic cannot be visible in one mode and silent in
 * the other.
 */
export function summaryLines({ analysis, files }: RunData, options: SummaryOptions): Line[] {
  // A build with failures writes nothing and its analysis describes a
  // recovered, partial program, so its link and emission counts would mislead.
  if (analysis.generation.length > 0) {
    return analysis.generation.map((failure) => ({
      text: formatGenerationFailure(failure, options.displayPath),
      level: "error",
    }));
  }

  const lines: Line[] = [];
  const link = analysis.link;
  const semanticWarning = formatSemanticWarning(link);
  if (semanticWarning) lines.push({ text: semanticWarning, level: "warn" });
  const linkWarning = formatLinkWarning(link, options.verbose);
  if (linkWarning) lines.push({ text: linkWarning, level: "warn" });
  if (options.verbose) lines.push({ text: formatVerboseLinkReport(link), level: "info" });

  // Backend facts (anonymous defaults not bound, dropped heritage, const-enum
  // members without values) and unresolved re-export targets: counted
  // always, itemized with -lv (S6.4).
  const backendDiagnostics = [...files.values()].flatMap((file) => file.diagnostics);
  const exportDiagnostics = link.moduleExportDiagnostics;
  const emitted = backendDiagnostics.length + exportDiagnostics.length;
  if (emitted > 0) {
    lines.push({
      text: `⚠️  Emission: ${emitted} diagnostic(s)${options.verbose ? "" : "; rerun with -lv for complete records"}`,
      level: "warn",
    });
    if (options.verbose) {
      for (const diagnostic of backendDiagnostics) {
        lines.push({ text: `  [${diagnostic.code}] ${diagnostic.message}`, level: "warn" });
      }
      for (const diagnostic of exportDiagnostics) {
        lines.push({
          text: `  [${diagnostic.code}] ${diagnostic.file}:${diagnostic.line} ${diagnostic.message}`,
          level: "warn",
        });
      }
    }
  }

  const unresolved = analysis.resolution.unresolved.length;
  lines.push(
    unresolved === 0
      ? { text: "Module resolution: 0 unresolved references", level: "info" }
      : {
          text: `⚠️  Module resolution: ${unresolved} unresolved reference(s); rerun with -l for resolution details or -lv for the full linker report`,
          level: "warn",
        },
  );
  return lines;
}
