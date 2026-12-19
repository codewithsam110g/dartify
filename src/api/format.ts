/**
 * `formatReport()`: what the CLI's `-l` and `-lv` print, as lines. The core
 * never prints; this is the one place that text is built from a result, and the
 * CLI prints exactly these lines, so a page showing a run and the terminal
 * cannot say different things.
 */
import {
  generationFailureBlock,
  linkSummary,
  resolutionDetails,
  resolutionSummary,
  summaryLines,
  type Line,
  type RunData,
} from "../reporting/format";
import type { FormatReportOptions, GenerateResult, ReportLine, ReportStage } from "./types";

/** A result as the one report the formatters read. */
export function runDataOf(result: GenerateResult): RunData {
  return {
    analysis: {
      generation: result.diagnostics.flatMap((diagnostic) =>
        diagnostic.severity === "error" && diagnostic.file !== undefined
          ? [
              {
                code: diagnostic.code,
                message: diagnostic.message,
                file: diagnostic.file,
                ...(diagnostic.line !== undefined ? { line: diagnostic.line } : {}),
                ...(diagnostic.column !== undefined ? { column: diagnostic.column } : {}),
              },
            ]
          : [],
      ),
      link: result.reports.link,
      resolution: result.reports.resolution,
    },
    files: new Map(result.files.map((file) => [file.path, file])),
  };
}

/**
 * The text a run prints, line by line, in the order the CLI prints it, each
 * line with the stream it belongs to and the `stage` it belongs to:
 *
 * - `analysis` (with `logs`): the module resolution summary and details, the
 *   statements symbol generation could not process, and the link summary. These
 *   are the lines the `log` option of `generate()` delivers while the run is
 *   under way.
 * - `emission` (with `logs`, for a run that produced files): one line per
 *   library with backend notes, naming it as `outputPath` says.
 * - `summary`: for a failed run, each failure (`file:line:column CODE message`);
 *   otherwise the link, semantic, emission and module-resolution lines, and with
 *   `verbose` the detailed linker report.
 *
 * A caller that writes the files puts its own lines between `emission` and
 * `summary`, as the CLI does. Joining `text` with newlines gives the whole
 * report; lines at level `warn` or `error` go to standard error.
 */
export function formatReport(result: GenerateResult, options: FormatReportOptions = {}): ReportLine[] {
  const verbose = options.verbose === true;
  const logs = verbose || options.logs === true;
  const lines: ReportLine[] = [];
  const add = (stage: ReportStage, entries: readonly Line[]) => {
    for (const entry of entries) lines.push({ text: entry.text, level: entry.level, stage });
  };
  const info = (text: string): Line => ({ text, level: "info" });
  const error = (text: string): Line => ({ text, level: "error" });

  const data = runDataOf(result);
  if (logs) {
    const { resolution, link } = result.reports;
    add("analysis", [
      ...resolutionSummary(resolution, resolution.inputFiles.length).map(info),
      ...resolutionDetails(resolution).map(info),
      ...generationFailureBlock(data.analysis.generation).map(error),
      ...linkSummary(link).map(info),
    ]);
    // A failed run is not rendered, so there is nothing to say about libraries.
    if (result.ok) {
      const shown = options.outputPath ?? ((file) => file.path);
      add(
        "emission",
        result.files.flatMap((file) =>
          file.diagnostics.length > 0
            ? [info(`  ⚠️  ${shown(file)}: ${file.diagnostics.length} backend diagnostic(s)`)]
            : [],
        ),
      );
    }
  }
  add("summary", summaryLines(data, { verbose, ...(options.displayPath ? { displayPath: options.displayPath } : {}) }));
  return lines;
}
