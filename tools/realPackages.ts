#!/usr/bin/env node
/**
 * Real-package corpus run — an instrument, not shipped and not a pipeline stage (D-13).
 *
 *   pnpm tsx tools/realPackages.ts --modules <node_modules> --out <dir> [--only a,b] [--target package:js|js_interop]
 *
 * Generates bindings for widely used npm packages that ship (or have) TypeScript declarations, in both output
 * formats, then for each package and format: the generator's own result (libraries, diagnostics by code, a
 * thrown error), `dart analyze` (errors, warnings and infos by code) and a dart2js compilation of a program that
 * imports every generated library, which checks what `dart analyze` does not (the static rules of
 * `dart:js_interop`). Prints one JSON line per package and format and writes `<out>/results.json`.
 *
 * The packages are installed by the caller (`npm install --ignore-scripts <names>` in a scratch directory); their
 * declaration entry points and the global each one's script build defines are listed below. The results of a run
 * are recorded in docs/v2-real-packages.md.
 */
import { execFileSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { homedir } from "os";
import { join, resolve } from "path";
import fg from "fast-glob";
import { Transpiler } from "../src/transpiler";
import { OutputTarget, OUTPUT_TARGETS } from "../src/engine/emitter/targets";
import { WEB_PACKAGE_VERSION } from "../src/engine/emitter/jsinterop/webTypes";

interface RealPackage {
  /** The npm package. */
  name: string;
  /** Declaration entry points, relative to the package directory. */
  entries: string[];
  /** The global its script build defines, when its declarations are modules without `export as namespace`. */
  jsRoot?: string;
}

export const PACKAGES: RealPackage[] = [
  { name: "h3-js", entries: ["dist/types.d.ts"], jsRoot: "h3" },
  { name: "@types/leaflet", entries: ["index.d.ts"] },
  { name: "@types/three", entries: ["index.d.ts"], jsRoot: "THREE" },
  { name: "chart.js", entries: ["dist/types.d.ts"], jsRoot: "Chart" },
  { name: "@types/d3", entries: ["index.d.ts"], jsRoot: "d3" },
  { name: "maplibre-gl", entries: ["dist/maplibre-gl.d.ts"], jsRoot: "maplibregl" },
  { name: "pixi.js", entries: ["lib/index.d.ts"], jsRoot: "PIXI" },
  { name: "@types/google.maps", entries: ["index.d.ts"] },
  { name: "monaco-editor", entries: ["monaco.d.ts"] },
  { name: "konva", entries: ["lib/index.d.ts"], jsRoot: "Konva" },
  { name: "phaser", entries: ["types/phaser.d.ts"] },
  { name: "pdfjs-dist", entries: ["types/src/pdf.d.ts"], jsRoot: "pdfjsLib" },
  { name: "@types/lodash", entries: ["index.d.ts"] },
  { name: "rxjs", entries: ["dist/types/index.d.ts"], jsRoot: "rxjs" },
  { name: "dayjs", entries: ["index.d.ts"] },
  { name: "socket.io-client", entries: ["build/esm/index.d.ts"], jsRoot: "io" },
  { name: "hls.js", entries: ["dist/hls.d.ts"], jsRoot: "Hls" },
  { name: "marked", entries: ["lib/marked.d.ts"], jsRoot: "marked" },
  { name: "highlight.js", entries: ["types/index.d.ts"], jsRoot: "hljs" },
  { name: "@types/jquery", entries: ["index.d.ts"] },
  { name: "ol", entries: ["index.d.ts", "Map.d.ts", "View.d.ts", "layer/Tile.d.ts", "source/OSM.d.ts"], jsRoot: "ol" },
  { name: "@types/howler", entries: ["index.d.ts"] },
  { name: "@types/matter-js", entries: ["index.d.ts"] },
  { name: "@codemirror/view", entries: ["dist/index.d.ts"], jsRoot: "CM" },
  { name: "tone", entries: ["build/esm/index.d.ts"], jsRoot: "Tone" },
  { name: "cesium", entries: ["Source/Cesium.d.ts"], jsRoot: "Cesium" },
];

export interface PackageResult {
  name: string;
  version: string;
  target: OutputTarget;
  libraries: number;
  seconds: number;
  /** Backend and generation diagnostics, by code. */
  diagnostics: Record<string, number>;
  thrown?: string;
  /** `dart analyze` diagnostics, `SEVERITY CODE` → count. */
  analysis: Record<string, number>;
  dart2js: "ok" | "failed" | "skipped";
  dart2jsErrors?: string[];
}

const slug = (name: string) => name.replace(/^@/, "").replace(/[^a-z0-9]+/gi, "_");

/**
 * The analyzer keeps a cache under `$HOME/.dartServer` that can outlive
 * regenerated files of the same name and report errors they no longer have;
 * every run gets an empty one (the pub cache stays shared).
 */
let analyzerHome: string | undefined;

function run(command: string, args: string[], cwd: string): { status: number; output: string } {
  const env = analyzerHome
    ? { ...process.env, HOME: analyzerHome, PUB_CACHE: process.env.PUB_CACHE ?? join(homedir(), ".pub-cache") }
    : process.env;
  try {
    const output = execFileSync(command, args, { cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 256 * 1024 * 1024 });
    return { status: 0, output };
  } catch (error) {
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    return { status: failure.status ?? 1, output: `${failure.stdout ?? ""}\n${failure.stderr ?? ""}` };
  }
}

function pubspec(target: OutputTarget): string {
  const dependency = target === "js_interop" ? `web: ${WEB_PACKAGE_VERSION}` : "js: ^0.6.7";
  return `name: real\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\ndependencies:\n  ${dependency}\n`;
}

async function generate(modules: string, root: string, entry: RealPackage, target: OutputTarget): Promise<PackageResult> {
  const dir = join(modules, entry.name);
  const version = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).version as string;
  const outDir = join(root, "lib", slug(entry.name));
  rmSync(outDir, { recursive: true, force: true });
  const result: PackageResult = { name: entry.name, version, target, libraries: 0, seconds: 0, diagnostics: {}, analysis: {}, dart2js: "skipped" };
  const started = Date.now();
  try {
    const report = await new Transpiler({
      files: entry.entries.map((file) => resolve(dir, file)),
      outDir,
      target,
      ...(entry.jsRoot ? { jsRoot: entry.jsRoot } : {}),
    }).transpile();
    result.libraries = report.files.size;
    for (const file of report.files.values()) {
      for (const diagnostic of file.diagnostics) result.diagnostics[diagnostic.code] = (result.diagnostics[diagnostic.code] ?? 0) + 1;
    }
    for (const diagnostic of report.analysis.generation) {
      result.diagnostics["GENERATION"] = (result.diagnostics["GENERATION"] ?? 0) + 1;
      void diagnostic;
    }
  } catch (error) {
    result.thrown = (error as Error).message.split("\n")[0];
  }
  result.seconds = Math.round((Date.now() - started) / 100) / 10;
  return result;
}

function analyzeAll(root: string, results: PackageResult[]): void {
  const { output } = run("dart", ["analyze", "--format=machine", "lib"], root);
  const bySlug = new Map(results.map((result) => [slug(result.name), result]));
  for (const line of output.split("\n")) {
    const fields = line.split("|");
    if (fields.length < 8) continue;
    const [severity, , code, file] = fields;
    const relative = file.split("/lib/")[1] ?? "";
    const result = bySlug.get(relative.split("/")[0]);
    if (!result) continue;
    const key = `${severity} ${code}`;
    result.analysis[key] = (result.analysis[key] ?? 0) + 1;
  }
}

function compile(root: string, result: PackageResult): void {
  const files = fg.sync(`${slug(result.name)}/**/*.dart`, { cwd: join(root, "lib") }).sort();
  if (files.length === 0) return;
  const segment = (name: string) => encodeURIComponent(name).replace(/'/g, "%27");
  const program = [
    ...files.map((file, index) => `import 'package:real/${file.split("/").map(segment).join("/")}' as l${index};`),
    "",
    "void main() {}",
    "",
  ].join("\n");
  mkdirSync(join(root, "web"), { recursive: true });
  const main = join(root, "web", `${slug(result.name)}.dart`);
  writeFileSync(main, program);
  const { status, output } = run("dart", ["compile", "js", "-o", join(root, "web", `${slug(result.name)}.js`), main], root);
  result.dart2js = status === 0 ? "ok" : "failed";
  if (status !== 0) {
    result.dart2jsErrors = output
      .split("\n")
      .filter((line) => /Error:/.test(line))
      .slice(0, 8);
  }
}

async function main(argv: readonly string[]): Promise<number> {
  const flag = (name: string) => {
    const index = argv.indexOf(name);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const modules = resolve(flag("--modules") ?? "node_modules");
  const out = resolve(flag("--out") ?? "output/real-packages");
  const only = flag("--only")?.split(",");
  const targets = (flag("--target") ? [flag("--target")] : OUTPUT_TARGETS) as OutputTarget[];
  analyzerHome = join(out, ".analyzer-home");
  rmSync(analyzerHome, { recursive: true, force: true });
  mkdirSync(analyzerHome, { recursive: true });
  const all: PackageResult[] = [];
  for (const target of targets) {
    const root = join(out, slug(target));
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, "pubspec.yaml"), pubspec(target));
    if (!existsSync(join(root, ".dart_tool"))) run("dart", ["pub", "get"], root);
    const results: PackageResult[] = [];
    for (const entry of PACKAGES) {
      if (only && !only.includes(entry.name)) continue;
      if (!existsSync(join(modules, entry.name, "package.json"))) {
        console.error(`skipped ${entry.name}: not installed`);
        continue;
      }
      results.push(await generate(modules, root, entry, target));
    }
    analyzeAll(root, results);
    for (const result of results) {
      if (result.libraries > 0) compile(root, result);
      console.log(JSON.stringify(result));
    }
    all.push(...results);
  }
  writeFileSync(join(out, "results.json"), `${JSON.stringify(all, null, 2)}\n`);
  return 0;
}

const invokedDirectly = process.argv[1]?.replace(/\\/g, "/").endsWith("tools/realPackages.ts");
if (invokedDirectly) main(process.argv.slice(2)).then((code) => (process.exitCode = code));
