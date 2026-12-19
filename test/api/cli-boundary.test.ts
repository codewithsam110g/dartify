import { readdirSync, readFileSync } from "fs";
import { dirname, relative, resolve } from "path";
import ts from "typescript";
import { describe, expect, test } from "vitest";

/**
 * API1-8: the CLI's one-shot mode is an outside user of the library. Starting
 * from `src/cli.ts`, following every static import, the only files from `src/`
 * it may reach are the two public entries and its own CLI-only modules; the
 * pipeline is reachable only through them. Watch mode (`-w`) keeps its
 * internal path, behind one dynamic import, until the 1.3.0 session API.
 */

const ENTRIES = ["src/api/index.ts", "src/api/node.ts"];
/** The one-shot path's own modules: they may import each other and the entries, nothing else from src/. */
const CLI_ONLY = ["src/cli.ts", "src/cliOptions.ts", "src/reporting/path.ts"];
/**
 * The report text is worded by modules the library itself uses (`formatReport`),
 * so the CLI gets it through the entry; `reporting/run.ts` prints a watch
 * rebuild's report and is reached through `cliWatch` only.
 */
const REPORT_TEXT = ["src/reporting/format.ts", "src/reporting/linker.ts"];
const WATCH_ONLY = ["src/cliWatch.ts", "src/reporting/run.ts"];
const WATCH_EXCEPTION = "src/cliWatch.ts";
/** Data, not code: the version the CLI prints. */
const DATA = ["package.json"];

function importsOf(file: string): { specifier: string; dynamic: boolean }[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf-8"), ts.ScriptTarget.ES2022, true);
  const found: { specifier: string; dynamic: boolean }[] = [];
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      found.push({ specifier: node.moduleSpecifier.text, dynamic: false });
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument && ts.isStringLiteral(argument)) found.push({ specifier: argument.text, dynamic: true });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Resolves a relative specifier to a repository-relative `src/` file, or `undefined` for a package or built-in. */
function localTarget(from: string, specifier: string): string | undefined {
  if (!specifier.startsWith(".") && !specifier.startsWith("@/") && !specifier.startsWith("@")) return undefined;
  if (specifier.startsWith("@") && !specifier.startsWith("@/") && !/^@(ir|engine|emitter|parser|typeParser)\//.test(specifier)) {
    return undefined; // a scoped package such as @types/...
  }
  const base = specifier.startsWith("@/") ? resolve("src", specifier.slice(2)) : resolve(dirname(from), specifier);
  for (const candidate of [`${base}.ts`, `${base}/index.ts`, base]) {
    try {
      readFileSync(candidate);
      return relative(resolve("."), candidate);
    } catch {
      /* try the next form */
    }
  }
  return undefined;
}

describe("the CLI's one-shot mode runs on the public entries", () => {
  test("it reaches src/ only through the two entries and its own modules", () => {
    const violations: string[] = [];
    for (const module of CLI_ONLY) {
      for (const { specifier, dynamic } of importsOf(resolve(module))) {
        const target = localTarget(resolve(module), specifier);
        if (target === undefined) continue; // a package, a built-in or package.json
        if (ENTRIES.includes(target) || CLI_ONLY.includes(target) || DATA.includes(target)) continue;
        if (dynamic && module === "src/cli.ts" && target === WATCH_EXCEPTION) continue;
        violations.push(`${module} imports ${target} (${specifier})`);
      }
    }
    expect(violations).toEqual([]);
  });

  test("watch mode is the one documented exception: a single dynamic import from cli.ts", () => {
    const toWatch = importsOf(resolve("src/cli.ts")).filter(({ specifier }) => specifier.includes("cliWatch"));
    expect(toWatch).toEqual([{ specifier: "./cliWatch", dynamic: true }]);
    // Nothing else in the CLI mentions the session or the facade.
    for (const module of CLI_ONLY) {
      for (const { specifier } of importsOf(resolve(module))) {
        expect(specifier, module).not.toMatch(/\/(watch|transpiler)$/);
      }
    }
  });

  test("the lists of modules are the whole of them", () => {
    expect(readdirSync("src/reporting").map((name) => `src/reporting/${name}`).sort()).toEqual(
      [...CLI_ONLY.filter((module) => module.startsWith("src/reporting/")), ...REPORT_TEXT, "src/reporting/run.ts"].sort(),
    );
    const staticTargets = importsOf(resolve("src/cli.ts"))
      .filter(({ dynamic }) => !dynamic)
      .flatMap(({ specifier }) => localTarget(resolve("src/cli.ts"), specifier) ?? []);
    expect(new Set(staticTargets)).toEqual(new Set([...ENTRIES, ...DATA, "src/cliOptions.ts", "src/reporting/path.ts"]));
  });

  test("the report text is core-safe: the library's formatter and the CLI's printer share it", () => {
    for (const module of REPORT_TEXT) {
      for (const { specifier } of importsOf(resolve(module))) {
        // The public types and each other: no Node built-in, no package, nothing else from src/.
        const target = localTarget(resolve(module), specifier);
        expect([...REPORT_TEXT, "src/api/types.ts"], `${module} imports ${specifier}`).toContain(target);
      }
    }
    // reporting/run.ts is reached from the watch exception only.
    const importers = ["src/cli.ts", ...CLI_ONLY].flatMap((module) =>
      importsOf(resolve(module)).flatMap(({ specifier }) => localTarget(resolve(module), specifier) ?? []),
    );
    expect(importers).not.toContain("src/reporting/run.ts");
    expect(importsOf(resolve("src/cliWatch.ts")).map(({ specifier }) => specifier)).toContain("./reporting/run");
  });
});
