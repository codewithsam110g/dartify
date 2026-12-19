import { resolve } from "path";
import { afterEach, describe, expect, test, vi } from "vitest";
import {
  createMemoryFileSystem,
  formatReport,
  generate,
  type GenerateResult,
  type ReportLine,
} from "../../src/api/index";
import { createNodeFileSystem, toCorePath } from "../../src/api/node";
import { reportRun } from "../../src/reporting/run";
import { formatVerboseLinkReport } from "../../src/reporting/linker";
import { Transpiler } from "../../src/transpiler";

/**
 * `formatReport` turns a result into exactly the text `-l` and `-lv` print
 * (F2). The CLI prints these lines; the live `log` callback delivers the first
 * stage while the run is under way; the watch session prints the same summary
 * from the pipeline's own report. Each is checked against the others.
 */

afterEach(() => vi.restoreAllMocks());

const CORPORA = {
  h3: ["def_files/h3/h3.d.ts"],
  "the S5 fixture": [
    "def_files/synthetic/s5_emitter/ambient.d.ts",
    "def_files/synthetic/s5_emitter/augmentation.d.ts",
    "def_files/synthetic/s5_emitter/consumer.d.ts",
    "def_files/synthetic/s5_emitter/foundation.d.ts",
  ],
  "Leaflet with geojson": ["def_files/leaflet/leaflet.d.ts", "def_files/leaflet/geojson.d.ts"],
} as const;

async function run(files: readonly string[], logged?: ReportLine[]): Promise<GenerateResult> {
  return generate({
    fileSystem: createNodeFileSystem(),
    inputs: files.map((file) => toCorePath(resolve(file))),
    ...(logged ? { log: (text, level) => void logged.push({ text, level, stage: "analysis" }) } : {}),
  });
}

/** What the watch/test path prints for the pipeline's own report, tagged by stream like a ReportLine's level. */
async function printedByReportRun(files: readonly string[], verbose: boolean): Promise<string[]> {
  const lines: string[] = [];
  vi.spyOn(console, "log").mockImplementation((...args) => void lines.push(`info: ${args.join(" ")}`));
  vi.spyOn(console, "warn").mockImplementation((...args) => void lines.push(`warn: ${args.join(" ")}`));
  vi.spyOn(console, "error").mockImplementation((...args) => void lines.push(`error: ${args.join(" ")}`));
  reportRun(await new Transpiler({ files: [...files], outDir: "out" }).render(), { verbose, cwd: resolve(".") });
  vi.restoreAllMocks();
  return lines;
}

describe.each(Object.entries(CORPORA))("%s", (_name, files) => {
  test.each([["-l", { logs: true }], ["-lv", { verbose: true }]] as const)("%s: the stages come in order and the text is whole", async (_flag, options) => {
    const result = await run(files);
    const report = formatReport(result, options);
    const stages = report.map((line) => line.stage);
    expect(stages).toEqual([...stages].sort((a, b) => ["analysis", "emission", "summary"].indexOf(a) - ["analysis", "emission", "summary"].indexOf(b)));
    expect(new Set(stages)).toEqual(new Set(["analysis", "summary", ...(stages.includes("emission") ? ["emission"] : [])]));

    const text = report.map((line) => line.text).join("\n");
    expect(text).toContain("Source Path Resolution Summary");
    expect(text).toContain(`Input files (from CLI):     ${files.length}`);
    expect(text).toContain("Graph Verification Complete:");
    expect(text).toContain("Module resolution:");
    expect(text.includes("Verbose linker report")).toBe("verbose" in options);
  });

  test("without -l nothing but the summary is printed, and -v alone implies -l", async () => {
    const result = await run(files);
    expect(new Set(formatReport(result).map((line) => line.stage))).toEqual(new Set(["summary"]));
    expect(formatReport(result, { verbose: true })).toEqual(formatReport(result, { verbose: true, logs: true }));
  });

  test("the analysis lines are the lines the log callback delivers while the run is under way", async () => {
    const logged: ReportLine[] = [];
    const result = await run(files, logged);
    const analysis = formatReport(result, { logs: true }).filter((line) => line.stage === "analysis");
    expect(logged.length).toBeGreaterThan(15);
    expect(analysis).toEqual(logged);
  });

  test.each([false, true])("the summary is what the watch session prints for the same build (verbose: %s)", async (verbose) => {
    const result = await run(files);
    const fromResult = formatReport(result, { verbose })
      .filter((line) => line.stage === "summary")
      .map((line) => `${line.level}: ${line.text}`);
    expect(fromResult.length).toBeGreaterThan(0);
    expect(fromResult).toEqual(await printedByReportRun(files, verbose));
  });
});

describe("-lv on the S5 fixture and on h3", () => {
  test("the verbose linker report is the formatter's own text for the pipeline's report", async () => {
    for (const files of [CORPORA["the S5 fixture"], CORPORA.h3]) {
      const result = await run(files);
      const { analysis } = await new Transpiler({ files: [...files] }).render();
      const verbose = formatReport(result, { verbose: true }).find((line) => line.text.includes("Verbose linker report"))!;
      expect(verbose.stage).toBe("summary");
      expect(verbose.level).toBe("info");
      expect(verbose.text).toBe(formatVerboseLinkReport(analysis.link));
      // Everything the report counts: symbols, edges, the S5 fixture's semantic changes.
      expect(verbose.text).toContain(`Symbols: ${result.reports.link.symbols.length} total`);
      expect(verbose.text).toContain(`Edges: ${result.reports.link.edges.length} total`);
    }
    const s5 = formatReport(await run(CORPORA["the S5 fixture"]), { verbose: true }).map((line) => line.text).join("\n");
    expect(s5).toMatch(/Semantic changes: merges=\d+, anonymous redirects=\d+, overloads=\d+/);
    expect(s5).toContain("Semantic redirects:");
  });
});

describe("the options and the failure case", () => {
  const files = { "/p/lib.d.ts": "export declare class Host extends Error {}\n" };
  const generateOf = (extra: Record<string, string> = {}) =>
    generate({ fileSystem: createMemoryFileSystem({ ...files, ...extra }), inputs: Object.keys({ ...files, ...extra }), target: "js_interop" });

  test("a library with backend notes is named as outputPath says, with its count", async () => {
    const result = await generateOf();
    const plain = formatReport(result, { logs: true }).filter((line) => line.stage === "emission");
    expect(plain.map((line) => line.text)).toEqual(["  ⚠️  lib.dart: 1 backend diagnostic(s)"]);
    const placed = formatReport(result, { logs: true, outputPath: (file) => `dart_out/${file.path}` }).filter((line) => line.stage === "emission");
    expect(placed.map((line) => line.text)).toEqual(["  ⚠️  dart_out/lib.dart: 1 backend diagnostic(s)"]);
    // Counted without -l, itemised with -lv.
    expect(formatReport(result).map((line) => `${line.level} ${line.text}`)).toContain(
      "warn ⚠️  Emission: 1 diagnostic(s); rerun with -lv for complete records",
    );
    expect(formatReport(result, { verbose: true }).map((line) => line.text)).toContain(
      "  [HERITAGE_DROPPED] Host: Error has no Dart extension type to implement",
    );
  });

  test("a failed run is its failures, in the reader's file names, on standard error", async () => {
    const result = await generate({
      fileSystem: createMemoryFileSystem({ "/p/bad.d.ts": "export declare const a: ;\n" }),
      inputs: ["/p/bad.d.ts"],
    });
    expect(result.ok).toBe(false);
    expect(formatReport(result).map(({ text, level, stage }) => ({ text, level, stage }))).toEqual([
      { text: "/p/bad.d.ts:1:25 TS1110 Type expected.", level: "error", stage: "summary" },
    ]);
    const logged = formatReport(result, { logs: true, displayPath: (file) => file.replace("/p/", "") });
    expect(logged.filter((line) => line.stage === "summary").map((line) => line.text)).toEqual(["bad.d.ts:1:25 TS1110 Type expected."]);
    // -l keeps the symbol-generation block, on standard error, and no libraries.
    expect(logged.filter((line) => line.level === "error" && line.stage === "analysis").map((line) => line.text)).toEqual([
      "\n⚠️  Symbol generation: 1 statement(s) failed",
      "  [TS1110] /p/bad.d.ts:1 — Type expected.",
    ]);
    expect(logged.some((line) => line.stage === "emission")).toBe(false);
  });

  test("it is data in, data out: the result is untouched and the lines are plain", async () => {
    const result = await generateOf();
    const before = JSON.stringify(result);
    const report = formatReport(result, { verbose: true });
    expect(JSON.stringify(result)).toBe(before);
    expect(JSON.parse(JSON.stringify(report))).toEqual(report);
    expect(report.every((line) => ["info", "warn", "error"].includes(line.level))).toBe(true);
  });
});
