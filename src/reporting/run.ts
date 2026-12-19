/**
 * What the watch session prints about a finished build, and what the tests
 * read: every watch rebuild goes through `reportRun`, and so does the output of
 * a one-shot run, whose text `formatReport` (the library's) builds from the
 * same lines (`reporting/format.ts`), so a diagnostic cannot be visible in one
 * mode and silent in the other.
 */
import { fromCorePath } from "../api/node";
import {
  formatGenerationFailure as formatFailure,
  summaryLines,
  type GenerationFailure,
  type RunData,
} from "./format";
import { displayPath } from "./path";

export type { GenerationFailure };

/** The parts of a render or watch result that are reported. */
export type RunReport = RunData;

export interface ReportOptions {
  /** `-v`: itemize the linker, semantic and emission records. */
  verbose: boolean;
  /** Working directory paths are shown relative to. */
  cwd?: string;
}

/** The core's paths are POSIX; the user reads native ones, relative to the working directory. */
const shown = (cwd: string) => (file: string) => displayPath(fromCorePath(file), cwd);

/** `path:line:column TSnnnn message`, one line per failure (HD-13). */
export function formatGenerationFailure(
  failure: GenerationFailure,
  cwd: string = process.cwd(),
): string {
  return formatFailure(failure, shown(cwd));
}

export function reportGenerationFailures(
  failures: readonly GenerationFailure[],
  cwd: string = process.cwd(),
): void {
  for (const failure of failures) console.error(formatGenerationFailure(failure, cwd));
}

export function reportRun(report: RunReport, options: ReportOptions): void {
  for (const { text, level } of summaryLines(report, {
    verbose: options.verbose,
    displayPath: shown(options.cwd ?? process.cwd()),
  })) {
    if (level === "info") console.log(text);
    else if (level === "warn") console.warn(text);
    else console.error(text);
  }
}
