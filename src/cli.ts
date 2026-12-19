#!/usr/bin/env node
/**
 * Copyright 2025 Samba Siva Rao Kovvuru <codewithsam110g>
 * Licensed under the Apache License, Version 2.0
 * https://www.apache.org/licenses/LICENSE-2.0
 */

import yargs from "yargs/yargs";
import { hideBin } from "yargs/helpers";
import path from "path";
// The one-shot mode uses the two public entries only, like any outside user
// (D-40); `-w` keeps its internal path (`cliWatch`) until the 1.3.0 session API.
import { formatReport, generate } from "./api/index";
import type { LogSink, ReportLine, ReportStage } from "./api/index";
import {
  collectInputs,
  createNodeFileSystem,
  fromCorePath,
  toCorePath,
  writeFiles,
} from "./api/node";
import {
  CliOptions,
  CliUsageError,
  ParsedArgs,
  resolveCliOptions,
} from "./cliOptions";
import { displayPath, isInside } from "./reporting/path";
// Named import so the bundler keeps only `version`, not scripts/devDependencies.
import { version } from "../package.json";

const DEFAULT_OUTPUT = "./dart_out";

const MAIN_OPTIONS = "Options:";
const COMPATIBILITY = "js_facade_gen compatibility:";

const argv = yargs(hideBin(process.argv))
  .usage("Usage: dart_bindgen [options] [inputs...]")
  .command("$0 [inputs..]", "Generate Dart bindings from declaration files", (command) =>
    command.positional("inputs", {
      type: "string",
      array: true,
      describe:
        "Declaration files or glob patterns, like -d. Without -o/--destination, a single resulting library is printed to stdout",
    }),
  )
  .option("def-files", {
    alias: "d",
    type: "array",
    describe: "TypeScript declaration files (.d.ts, .d.mts, .d.cts) or glob patterns",
    coerce: (arg: string[] | string) => (Array.isArray(arg) ? arg : [arg]),
    group: MAIN_OPTIONS,
  })
  .option("output", {
    alias: ["o", "destination"],
    type: "string",
    describe: `Output directory (default ${DEFAULT_OUTPUT})`,
    group: MAIN_OPTIONS,
  })
  .option("base-path", {
    type: "string",
    describe: "Directory output paths are relative to; every input must lie under it",
    group: MAIN_OPTIONS,
  })
  .option("enable-logs", {
    alias: "l",
    type: "boolean",
    describe: "Enable phase and module-resolution logging",
    default: false,
    group: MAIN_OPTIONS,
  })
  .option("verbose", {
    alias: "v",
    type: "boolean",
    describe: "Show detailed structured linker diagnostics (implies -l)",
    default: false,
    group: MAIN_OPTIONS,
  })
  .option("dry-run", {
    type: "boolean",
    describe: "Show what would be processed without doing it",
    default: false,
    group: MAIN_OPTIONS,
  })
  .option("watch", {
    alias: "w",
    type: "boolean",
    describe: "Rebuild incrementally whenever an input changes",
    default: false,
    group: MAIN_OPTIONS,
  })
  .option("js-root", {
    type: "string",
    describe: "Global that module libraries are reached through (e.g. THREE)",
    group: MAIN_OPTIONS,
  })
  .option("target", {
    type: "string",
    choices: ["package:js", "js_interop"],
    describe: "Output format: package:js (the default, js_facade_gen-compatible) or js_interop (dart:js_interop with package:web)",
    default: "package:js",
    group: MAIN_OPTIONS,
  })
  .option("tsconfig", {
    alias: "p",
    type: "string",
    describe: "Path to tsconfig.json for module resolution (handles pnpm, node_modules, etc.)",
    group: MAIN_OPTIONS,
  })
  .option("skip-formatting", {
    type: "boolean",
    describe: "Accepted and ignored: dart_bindgen never runs a formatter",
    group: COMPATIBILITY,
  })
  .option("generate-html", {
    type: "boolean",
    describe: "Not supported (exits with an explanation)",
    group: COMPATIBILITY,
  })
  .option("rename-conflicting-types", {
    type: "boolean",
    describe: "Not supported (exits with an explanation)",
    group: COMPATIBILITY,
  })
  .option("explicit-static", {
    type: "boolean",
    describe: "Not supported (exits with an explanation)",
    group: COMPATIBILITY,
  })
  .option("trust-js-types", {
    type: "boolean",
    describe: "Not supported (exits with an explanation)",
    group: COMPATIBILITY,
  })
  .example("dart_bindgen types/lib.d.ts", "Print the Dart library for one declaration file to stdout")
  .example('dart_bindgen -d "**/*.d.ts"', "Process all declaration files recursively")
  .example(
    'dart_bindgen -d "src/*.d.ts" -d "lib/*.d.ts" -o ./output',
    "Multiple patterns with custom output",
  )
  .example(
    "dart_bindgen --destination=out --base-path=types types/a.d.ts types/b.d.ts",
    "js_facade_gen's invocation shape",
  )
  .example(
    'dart_bindgen --def-files "types/**/*.d.ts" -lv',
    "Enable logs and print the detailed linker report",
  )
  .example('dart_bindgen -d "types/**/*.d.ts" -o ./generated -w', "Watch and rebuild on change")
  // Unknown flags are errors: a flag that silently did nothing would change
  // what the user thinks was generated.
  .strict()
  .showHelpOnFail(false, "Run dart_bindgen --help for usage.")
  .help()
  .alias("help", "h")
  .version(version)
  .group(["help", "version"], MAIN_OPTIONS)
  .parseSync() as ParsedArgs;

/**
 * In stdout mode the Dart library is the only thing on stdout, so every
 * other line of output, including the pipeline's own logging, goes to stderr.
 */
function routeLogsToStderr(): void {
  console.log = (...args: unknown[]) => console.error(...args);
}

async function main(args: ParsedArgs): Promise<number> {
  const startTime = Date.now();

  let options: CliOptions;
  try {
    options = resolveCliOptions(args);
  } catch (error) {
    if (!(error instanceof CliUsageError)) throw error;
    for (const message of error.messages) console.error(`Error: ${message}`);
    return 1;
  }
  if (options.toStdout) routeLogsToStderr();
  const logsEnabled = options.enableLogs || options.verbose;

  try {
    const selection = await collectInputs(options.inputs);
    // Every bad explicit input is reported before any generation, so a typo
    // never yields a successful run that quietly lacks a file (HD-04).
    for (const message of selection.errors) console.error(`Error: ${message}`);
    if (selection.errors.length > 0) return 1;
    for (const message of selection.notices) console.log(message);
    for (const message of selection.warnings) console.warn(`Warning: ${message}`);
    const files = selection.files;

    if (logsEnabled) {
      console.log(`Patterns: ${options.inputs.join(", ")}`);
      console.log(`Found ${files.length} declaration files`);
    }

    if (files.length === 0) {
      console.error(`Error: no declaration files found matching: ${options.inputs.join(", ")}`);
      return 1;
    }

    if (options.basePath) {
      const root = path.resolve(options.basePath);
      const outside = files.filter((file) => !isInside(root, fromCorePath(file)));
      for (const file of outside) {
        console.error(`Error: input ${displayPath(fromCorePath(file))} lies outside --base-path ${options.basePath}`);
      }
      if (outside.length > 0) return 1;
    }

    if (logsEnabled || options.dryRun) {
      console.log("\nFiles to process:");
      files.forEach((file, i) => {
        console.log(`  ${i + 1}. ${displayPath(fromCorePath(file))}`);
      });
    }

    if (options.dryRun) {
      console.log(`\nDry run complete. Would process ${files.length} files.`);
      return 0;
    }

    if (options.watch) {
      const { runWatch } = await import("./cliWatch");
      await runWatch(files.map((file) => fromCorePath(file)), options);
      return 0;
    }

    console.log("\nProcessing files...");
    const code = await processFiles(files, options);
    if (code === 0) console.log(`Completed in ${Date.now() - startTime}ms`);
    return code;
  } catch (error) {
    console.error("Error:", error instanceof Error ? error.message : error);
    return 1;
  }
}

/** Prints report lines on the stream each belongs to. */
function print(lines: readonly ReportLine[], ...stages: ReportStage[]): void {
  for (const { text, level, stage } of lines) {
    if (!stages.includes(stage)) continue;
    if (level === "info") console.log(text);
    else if (level === "warn") console.warn(text);
    else console.error(text);
  }
}

/** `-l`: what the pipeline logs goes to the console, errors to standard error. */
const logToConsole: LogSink = (line, level) => (level === "error" ? console.error(line) : console.log(line));

async function processFiles(files: string[], options: CliOptions): Promise<number> {
  console.log(
    `Processing ${files.length} files to ${options.toStdout ? "stdout" : (options.output ?? DEFAULT_OUTPUT)}`,
  );
  const logsEnabled = options.enableLogs || options.verbose;
  const outDir = options.output || DEFAULT_OUTPUT;

  const result = await generate({
    fileSystem: createNodeFileSystem(),
    inputs: files,
    ...(options.jsRoot ? { jsRoot: options.jsRoot } : {}),
    target: options.target,
    ...(options.basePath ? { basePath: toCorePath(path.resolve(options.basePath)) } : {}),
    ...(options.tsconfig ? { tsconfig: toCorePath(path.resolve(process.cwd(), options.tsconfig)) } : {}),
    // The `analysis` lines of the report, as the run goes: with `-l` on a large
    // corpus they are the progress. `formatReport` words them too (the same
    // functions), and a test pins that the two are the same lines.
    ...(logsEnabled ? { log: logToConsole } : {}),
  });

  // The rest of what -l and -lv print, from the one formatter the library exports.
  const report = formatReport(result, {
    logs: logsEnabled,
    verbose: options.verbose,
    // Libraries are named under the directory they would be written to.
    outputPath: (file) => path.join(outDir, ...file.path.split("/")),
    displayPath: (file) => displayPath(fromCorePath(file)),
  });

  if (!result.ok) {
    print(report, "summary");
    const failures = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error").length;
    console.error(
      `Error: generation failed with ${failures} error(s); ${options.toStdout ? "no output was produced" : "nothing was written"}`,
    );
    return 1;
  }

  print(report, "emission");

  if (!options.toStdout) {
    const byPath = new Map(result.files.map((file) => [file.path, file]));
    await writeFiles(result.files, outDir, {
      onWrite: logsEnabled
        ? (file, target) => {
            const written = byPath.get(file.path)!;
            console.log(`  📝 ${fromCorePath(written.source ?? written.path)} → ${target} (${written.symbolCount} symbols)`);
          }
        : undefined,
    });
    if (logsEnabled) console.log(`\n✅ Emitted ${result.files.length} Dart file(s) to ${outDir}`);
  }

  print(report, "summary");

  if (options.toStdout) {
    const libraries = result.files;
    if (libraries.length > 1) {
      console.error(
        `Error: the input produced ${libraries.length} Dart libraries; printing to stdout needs exactly one. Pass --destination <dir> (or -o) to write them.`,
      );
      return 1;
    }
    if (libraries.length === 0) {
      console.error("Note: the input declares nothing to bind, so there is no output.");
    } else {
      process.stdout.write(libraries[0].content);
    }
  }
  return 0;
}

main(argv).then(
  (code) => {
    // Exit code rather than `process.exit`, so output already written to a
    // pipe (the library on stdout) is flushed.
    process.exitCode = code;
  },
  (error) => {
    console.error("Error:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);
