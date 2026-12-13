/**
 * Executable Dart acceptance gate for the `dart:js_interop` output (`--target js_interop`, D-06). Opt-in,
 * with the package:js gate:
 *
 *   pnpm test:dart              # both gates; needs a Dart SDK on PATH and pub.dev access
 *   pnpm test:dart:jsinterop    # this gate alone
 *
 * `dart analyze` does not check the static rules of `dart:js_interop` (what an external member may take
 * and return, conflicting members of implemented extension types, a getter and setter of different
 * types); dart2js does. So beside the analysis census, every generated library is compiled with dart2js,
 * and each runtime probe of the package:js gate is run again against the js_interop libraries, with the
 * same JavaScript and the same expected output wherever the Dart surface allows it.
 */
import { execFileSync } from "child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { homedir, tmpdir } from "os";
import { basename, join, resolve, sep } from "path";
import { pathToFileURL } from "url";
import fg from "fast-glob";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { WEB_PACKAGE_VERSION } from "../../src/engine/emitter/jsinterop/webTypes";
import { cachedWebPackage, checkWebTypes } from "../../tools/webTypes";
import { loadConformanceCases } from "../conformance/cases";
import { loadLedger } from "../conformance/run";
import { FILE_NAMES, hostileFiles } from "./hostile-text";
import { FIXTURE_SETS, JS_ROOTS } from "./fixtures";

const ENABLED = process.env.DARTIFY_DART === "1";
const SYNTHETIC = "def_files/synthetic";
const TEXT = `${SYNTHETIC}/text`;

/**
 * The text-legality inputs of the package:js gate that live in the main package here (the hostile
 * fixture has its own), and the js_interop-only real-package shapes.
 */
const TEXT_SETS: Record<string, { files: string[]; jsRoot?: string }> = {
  text_keys: { files: [`${TEXT}/runtime/probe.d.ts`] },
  text_jsutil: { files: [`${TEXT}/jsutil/probe.d.ts`] },
  text_jsutil_root: { files: [`${TEXT}/jsutil/probe.d.ts`], jsRoot: "Root" },
  text_jsroutes: { files: ["probe", "barrel", "cross"].map((file) => `${TEXT}/jsroutes/${file}.d.ts`) },
  text_jsroutes_root: { files: ["probe", "barrel", "cross"].map((file) => `${TEXT}/jsroutes/${file}.d.ts`), jsRoot: "Root" },
  // Shapes from real packages that dart:js_interop rejects unless the bindings account for them (D-34);
  // see def_files/synthetic/jsinterop/realworld/main.d.ts and docs/v2-real-packages.md.
  realworld: { files: ["main", "node", "static"].map((file) => `${SYNTHETIC}/jsinterop/realworld/${file}.d.ts`) },
};

/**
 * Programs run under Node against the probe JavaScript of the package:js gate. Each imports the
 * js_interop libraries (`package:dc/js_interop/<set>/...`); `expected` is the package:js gate's file
 * unless the Dart surface differs (the jsroutes list arrives as a `List<String>`).
 */
const PROBES: { name: string; main: string; probe: string; expected: string; env?: Record<string, string> }[] = [
  // Not UTC, so a JSDate converted to a local DateTime differs from the UTC one (HD-24).
  { name: "runtime", main: `${SYNTHETIC}/runtime/js_interop/main.dart`, probe: `${SYNTHETIC}/runtime/probe.js`, expected: `${SYNTHETIC}/runtime/main.expected`, env: { TZ: "Asia/Kolkata" } },
  { name: "names", main: `${SYNTHETIC}/names/js_interop/main.dart`, probe: `${SYNTHETIC}/names/probe.js`, expected: `${SYNTHETIC}/names/main.expected` },
  { name: "realworld", main: `${SYNTHETIC}/jsinterop/realworld/js_interop/main.dart`, probe: `${SYNTHETIC}/jsinterop/realworld/probe.js`, expected: `${SYNTHETIC}/jsinterop/realworld/main.expected` },
  { name: "shared", main: `${SYNTHETIC}/runtime/shared/js_interop/main.dart`, probe: `${SYNTHETIC}/runtime/shared/probe.js`, expected: `${SYNTHETIC}/runtime/shared/main.expected` },
  { name: "exports", main: `${SYNTHETIC}/exports/js_interop/main.dart`, probe: `${SYNTHETIC}/exports/probe.js`, expected: `${SYNTHETIC}/exports/main.expected` },
  { name: "globals", main: `${SYNTHETIC}/globals/js_interop/main.dart`, probe: `${SYNTHETIC}/globals/probe.js`, expected: `${SYNTHETIC}/globals/main.expected` },
  { name: "keys", main: `${TEXT}/runtime/js_interop/main.dart`, probe: `${TEXT}/runtime/probe.js`, expected: `${TEXT}/runtime/main.expected` },
  { name: "jsutil", main: `${TEXT}/jsutil/js_interop/main.dart`, probe: `${TEXT}/jsutil/probe.js`, expected: `${TEXT}/jsutil/main.expected` },
  { name: "jsutil_root", main: `${TEXT}/jsutil/js_interop/main_root.dart`, probe: `${TEXT}/jsutil/probe.js`, expected: `${TEXT}/jsutil/main_root.expected` },
  { name: "jsroutes", main: `${TEXT}/jsroutes/js_interop/main.dart`, probe: `${TEXT}/jsroutes/probe.js`, expected: `${TEXT}/jsroutes/js_interop/main.expected` },
  { name: "jsroutes_root", main: `${TEXT}/jsroutes/js_interop/main_root.dart`, probe: `${TEXT}/jsroutes/probe.js`, expected: `${TEXT}/jsroutes/main_root.expected` },
];

/** The generated libraries depend on package:web, at the version the platform-type registry was made from. */
const PUBSPEC = `name: dc\nenvironment:\n  sdk: ">=3.4.0 <4.0.0"\ndependencies:\n  web: ${WEB_PACKAGE_VERSION}\n`;

type Census = Record<string, Record<string, number>>;

function run(command: string, args: string[], cwd: string, env?: Record<string, string>): string {
  return execFileSync(command, args, {
    cwd,
    ...(env ? { env: { ...process.env, ...env } } : {}),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** `dart analyze --format=machine`, whose exit code is nonzero whenever it reports anything. */
function analyze(cwd: string, target: string, env?: Record<string, string>): string {
  try {
    return run("dart", ["analyze", "--format=machine", target], cwd, env);
  } catch (error) {
    const failure = error as { stdout?: string; stderr?: string };
    return `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`;
  }
}

/** Diagnostics other than INFO as `line SEVERITY CODE`, by file name. */
function codesByFile(output: string, withLines = false): Record<string, string[]> {
  const codes: Record<string, string[]> = {};
  for (const line of output.split("\n")) {
    const fields = line.split("|");
    if (fields.length < 8) continue;
    const [severity, , code, file, lineNumber] = fields;
    if (severity === "INFO") continue;
    (codes[file.split(sep).pop()!] ??= []).push(`${withLines ? `${lineNumber} ` : ""}${severity} ${code}`);
  }
  return codes;
}

/** A Dart URI segment for a file name, as a consumer would write it. */
const segment = (name: string) => encodeURIComponent(name).replace(/'/g, "%27");

/**
 * A program that imports every Dart file under `lib/<dir>` of the package, so dart2js loads, and checks,
 * every generated library; the interop checks run on what is loaded, not only on what is called.
 */
function importEverything(packageRoot: string, dirs: string[]): string {
  const files = fg.sync(dirs.map((dir) => `${dir}/**/*.dart`), { cwd: join(packageRoot, "lib") }).sort();
  return [
    "// Generated by the js_interop Dart gate: every generated library, imported by URI.",
    ...files.map((file, index) => `import 'package:dc/${file.split("/").map(segment).join("/")}' as l${index};`),
    "",
    "void main() {}",
    "",
  ].join("\n");
}

describe.skipIf(!ENABLED)("Dart acceptance gate, dart:js_interop output", () => {
  let root = "";
  /** The hostile-text package, analyzed under its own home directory (see the package:js gate's `runText`). */
  let text = "";
  let textHome = "";

  const pubCache = () =>
    process.env.PUB_CACHE ?? join(process.env.LOCALAPPDATA ?? homedir(), process.platform === "win32" ? "Pub/Cache" : ".pub-cache");
  const textEnv = (home = textHome) => ({ HOME: home, USERPROFILE: home, PUB_CACHE: pubCache() });

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "dartify-jsi-"));
    writeFileSync(join(root, "pubspec.yaml"), PUBSPEC);
    run("dart", ["pub", "get"], root);
    const sets: [string, string[], string | undefined][] = [
      ...Object.entries(FIXTURE_SETS).map(([set, files]) => [set, files, JS_ROOTS[set]] as [string, string[], string | undefined]),
      ...Object.entries(TEXT_SETS).map(([set, { files, jsRoot }]) => [set, files, jsRoot] as [string, string[], string | undefined]),
    ];
    for (const [set, files, jsRoot] of sets) {
      await new Transpiler({
        files: files.map((file) => resolve(file)),
        outDir: join(root, "lib", "js_interop", set),
        target: "js_interop",
        ...(jsRoot ? { jsRoot } : {}),
      }).transpile();
    }
    // Every js_facade_gen reference case, through transpileFromString (the single-file path).
    mkdirSync(join(root, "lib", "conformance"), { recursive: true });
    const ledger = loadLedger();
    for (const reference of loadConformanceCases()) {
      const entry = ledger[reference.id];
      const name = `case_${reference.id.replace(/[^0-9a-z]+/gi, "_")}`;
      const result = await Transpiler.transpileFromString(
        `${entry?.prelude ? `${entry.prelude}\n` : ""}${reference.typescript}`,
        { fileName: `/${name}.d.ts`, target: "js_interop" },
      );
      writeFileSync(join(root, "lib", "conformance", `${name}.dart`), result.content);
    }
    mkdirSync(join(root, "lib", "generic_consumers"), { recursive: true });
    for (const file of fg.sync(`${SYNTHETIC}/generics/consumers/js_interop/*.dart`)) {
      copyFileSync(resolve(file), join(root, "lib", "generic_consumers", basename(file)));
    }

    text = mkdtempSync(join(tmpdir(), "dartify-jsi-text-"));
    textHome = mkdtempSync(join(tmpdir(), "dartify-jsi-text-home-"));
    writeFileSync(join(text, "pubspec.yaml"), PUBSPEC);
    run("dart", ["pub", "get"], text);
    const sources = join(text, "src");
    mkdirSync(sources);
    const hostile = hostileFiles();
    for (const [name, content] of Object.entries(hostile)) writeFileSync(join(sources, name), content);
    for (const [dir, jsRoot] of [["hostile", undefined], ["hostile_root", "Root"]] as const) {
      await new Transpiler({
        files: Object.keys(hostile).map((name) => join(sources, name)),
        outDir: join(text, "lib", dir),
        target: "js_interop",
        ...(jsRoot ? { jsRoot } : {}),
      }).transpile();
    }
  }, 900_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    if (text) rmSync(text, { recursive: true, force: true });
    if (textHome) rmSync(textHome, { recursive: true, force: true });
  });

  test("generated libraries, reference cases and generic consumers analyze clean", () => {
    // No baseline: the package:js gate tolerates a few categorized diagnostics; this output has none.
    const output = analyze(root, "lib");
    expect(output).not.toMatch(/unexpected error|Internal error/i);
    const census: Census = {};
    for (const line of output.split("\n")) {
      const fields = line.split("|");
      if (fields.length < 8) continue;
      const [severity, , code, file] = fields;
      const relative = (file.split(`${sep}lib${sep}`)[1] ?? file).split(sep);
      const set = relative[0] === "js_interop" ? relative[1] : relative[0];
      census[set] ??= {};
      census[set][`${severity} ${code}`] = (census[set][`${severity} ${code}`] ?? 0) + 1;
    }
    expect(census).toEqual({});
  }, 900_000);

  test("dart2js accepts every generated library", () => {
    // What `dart analyze` leaves to the compiler: the static rules of dart:js_interop.
    mkdirSync(join(root, "web"), { recursive: true });
    writeFileSync(join(root, "web", "everything.dart"), importEverything(root, ["js_interop", "conformance", "generic_consumers"]));
    run("dart", ["compile", "js", "-o", "everything.js", "web/everything.dart"], root);
  }, 900_000);

  test("dart2wasm accepts every generated library", () => {
    mkdirSync(join(root, "web"), { recursive: true });
    writeFileSync(join(root, "web", "everything.dart"), importEverything(root, ["js_interop", "conformance", "generic_consumers"]));
    run("dart", ["compile", "wasm", "-o", "everything.wasm", "web/everything.dart"], root);
  }, 900_000);

  test("REL-001 & REL-002: hostile keys and all-omitted-key property bags run safely under dart2js and dart2wasm", async () => {
    const dir = join(root, "lib", "rel001_002");
    mkdirSync(dir, { recursive: true });
    const dts = [
      "export interface Tricky {",
      `  "don't": string;`,
      `  "a\\\\b": string;`,
      `  "line\\nbreak": string;`,
      `  "a'] + (globalThis['PWNED'] = 'YES') + x0['a": string;`,
      "}",
      "export declare const tricky: Tricky;",
      'export interface BadKeys { "a-b": string; default: number; }',
    ].join("\n");
    const generated = await Transpiler.transpileFromString(dts, { fileName: "/tricky.d.ts", target: "js_interop" });
    expect(generated.errors).toEqual([]);
    writeFileSync(join(dir, "tricky.dart"), generated.content);
    expect(codesByFile(analyze(root, "lib/rel001_002"))).toEqual({});

    mkdirSync(join(root, "web"), { recursive: true });
    writeFileSync(
      join(root, "web", "rel001_002_main.dart"),
      [
        "import 'package:dc/rel001_002/tricky.dart';",
        "void main() {",
        "  print('q=' + tricky.JS$don_t);",
        "  print('bs=' + tricky.JS$a_b);",
        "  print('nl=' + tricky.JS$line_nbreak);",
        "  print('inj=' + tricky.JS$a_globalThis_PWNED_YES_x0_a);",
        "  final bag = BadKeys();",
        "  bag.JS$a_b = 'hello';",
        "  bag.JS$default = 42;",
        "  print('bag=' + bag.JS$a_b + ':' + bag.JS$default.toInt().toString());",
        "}",
        "",
      ].join("\n"),
    );

    const setupJs = [
      `globalThis.self = globalThis;`,
      `globalThis.PWNED = "NO";`,
      `globalThis.tricky = {`,
      `  "don't": "OK_QUOTE",`,
      `  "a\\\\b": "OK_BS",`,
      `  "ab": "WRONG_UNESCAPED",`,
      `  "line\\nbreak": "OK_NL",`,
      `  "a'] + (globalThis['PWNED'] = 'YES') + x0['a": "OK_INJ",`,
      `  "a": "WRONG_INJ",`,
      `};`,
    ].join("\n");

    const expected = "q=OK_QUOTE\nbs=OK_BS\nnl=OK_NL\ninj=OK_INJ\nbag=hello:42\npwned=NO\n";

    // dart2js runtime check
    run("dart", ["compile", "js", "-o", "rel001_002_out.js", "web/rel001_002_main.dart"], root);
    writeFileSync(
      join(root, "rel001_002_js.cjs"),
      `${setupJs}\nrequire("./rel001_002_out.js");\nconsole.log("pwned=" + globalThis.PWNED);\n`,
    );
    expect(run("node", ["rel001_002_js.cjs"], root)).toBe(expected);

    // dart2wasm runtime check
    const wasmOut = join(root, "rel001_002_out.wasm");
    const mjsOut = join(root, "rel001_002_out.mjs");
    run("dart", ["compile", "wasm", "-o", wasmOut, "web/rel001_002_main.dart"], root);
    writeFileSync(
      join(root, "rel001_002_wasm.mjs"),
      [
        `import { readFileSync } from "fs";`,
        `import { compile } from ${JSON.stringify(pathToFileURL(mjsOut).href)};`,
        setupJs,
        `const app = await compile(readFileSync(${JSON.stringify(wasmOut)}));`,
        `const inst = await app.instantiate({});`,
        `inst.invokeMain();`,
        `console.log("pwned=" + globalThis.PWNED);`,
      ].join("\n"),
    );
    expect(run("node", ["rel001_002_wasm.mjs"], root)).toBe(expected);
  }, 900_000);

  for (const probe of PROBES) {
    test(`dart2js output matches the package:js probe at runtime: ${probe.name}`, () => {
      mkdirSync(join(root, "web"), { recursive: true });
      copyFileSync(resolve(probe.main), join(root, "web", `${probe.name}_main.dart`));
      copyFileSync(resolve(probe.probe), join(root, `${probe.name}_probe.js`));
      run("dart", ["compile", "js", "-o", `${probe.name}_out.js`, `web/${probe.name}_main.dart`], root);
      writeFileSync(join(root, `${probe.name}_run.cjs`), `require("./${probe.name}_probe.js");\nrequire("./${probe.name}_out.js");\n`);
      expect(run("node", [`${probe.name}_run.cjs`], root, probe.env)).toBe(readFileSync(resolve(probe.expected), "utf8"));
    }, 900_000);
  }

  test("misuse of the generated bindings fails analysis with the expected codes", () => {
    // CA-16: no constructor where TypeScript forbids `new`; CA-01: a JSDate is not a DateTime;
    // DAR-015: an assertion returns nothing. The control file uses the same API correctly.
    mkdirSync(join(root, "negative"), { recursive: true });
    for (const file of fg.sync(`${SYNTHETIC}/runtime/negative/js_interop/*.dart`)) {
      copyFileSync(resolve(file), join(root, "negative", basename(file)));
    }
    expect(codesByFile(analyze(root, "negative"))).toEqual({
      "assertion_as_bool.dart": ["ERROR USE_OF_VOID_RESULT", "ERROR USE_OF_VOID_RESULT"],
      "jsdate_as_datetime.dart": [
        "ERROR INVALID_ASSIGNMENT",
        "ERROR ARGUMENT_TYPE_NOT_ASSIGNABLE",
        "ERROR ARGUMENT_TYPE_NOT_ASSIGNABLE",
        "ERROR UNDEFINED_GETTER",
      ],
      "private_constructor.dart": ["ERROR NEW_WITH_UNDEFINED_CONSTRUCTOR_DEFAULT"],
      "protected_constructor.dart": ["ERROR NEW_WITH_UNDEFINED_CONSTRUCTOR_DEFAULT"],
    });
  }, 900_000);

  test("generic bindings reject what TypeScript rejects", () => {
    // The js_interop counterparts of the package:js gate's negative generics. A function alias is a
    // JSFunction here, so a callback of the wrong type is not an analysis error (D-34).
    mkdirSync(join(root, "negative_generics"), { recursive: true });
    for (const file of fg.sync(`${SYNTHETIC}/generics/negative/js_interop/*.dart`)) {
      copyFileSync(resolve(file), join(root, "negative_generics", basename(file)));
    }
    const argument = "ERROR ARGUMENT_TYPE_NOT_ASSIGNABLE";
    expect(codesByFile(analyze(root, "negative_generics"), true)).toEqual({
      "constructors.dart": [`8 ${argument}`, `9 ${argument}`, `9 ${argument}`, `10 ${argument}`, `11 ${argument}`, `12 ${argument}`, `13 ${argument}`],
      "function_alias.dart": [`9 ${argument}`, `10 ${argument}`],
      "trigger_default_pair.dart": [`7 ${argument}`],
      "trigger_hoisted_literal.dart": [`7 ${argument}`],
      "trigger_inherited_constructor.dart": [`7 ${argument}`],
      "trigger_nullable_alias.dart": [`7 ${argument}`],
      "trigger_this.dart": ["7 ERROR INVALID_ASSIGNMENT"],
      "variants.dart": [
        `15 ${argument}`,
        `20 ${argument}`,
        `22 ${argument}`,
        `23 ${argument}`,
        `25 ${argument}`,
        `27 ${argument}`,
        "29 ERROR INVALID_ASSIGNMENT",
        `31 ${argument}`,
        `32 ${argument}`,
        `34 ${argument}`,
        `35 ${argument}`,
      ],
    });
  }, 900_000);

  test("hostile text and special file names analyze clean and compile", () => {
    const output = analyze(text, "lib", textEnv());
    expect(output).not.toMatch(/unexpected error|Internal error/i);
    expect(codesByFile(output)).toEqual({});
    mkdirSync(join(text, "web"), { recursive: true });
    writeFileSync(join(text, "web", "everything.dart"), importEverything(text, ["hostile", "hostile_root"]));
    run("dart", ["compile", "js", "-o", "everything.js", "web/everything.dart"], text, textEnv());
  }, 900_000);

  test("what the hostile text tries to inject declares nothing", () => {
    // The package:js gate's negative consumers import `package:dc/hostile/main.dart`, which is the
    // js_interop library in this package; they must fail exactly as they do there.
    mkdirSync(join(text, "negative"), { recursive: true });
    for (const file of fg.sync(`${TEXT}/negative/*.dart`)) {
      copyFileSync(resolve(file), join(text, "negative", basename(file)));
    }
    const negativeHome = mkdtempSync(join(tmpdir(), "dartify-jsi-text-negative-home-"));
    let output = "";
    try {
      output = analyze(text, "negative", textEnv(negativeHome));
    } finally {
      rmSync(negativeHome, { recursive: true, force: true });
    }
    expect(output).not.toMatch(/unexpected error|Internal error/i);
    expect(codesByFile(output)).toEqual({
      "injected_docs.dart": Array(5).fill("ERROR UNDEFINED_FUNCTION"),
      "injected_markers.dart": [
        "ERROR UNDEFINED_FUNCTION",
        "ERROR UNDEFINED_CLASS",
        "ERROR UNDEFINED_FUNCTION",
        "WARNING UNUSED_LOCAL_VARIABLE",
      ],
      "injected_members.dart": [...Array(6).fill("ERROR UNDEFINED_GETTER"), "ERROR UNDEFINED_FUNCTION"],
    });
  }, 900_000);

  test("dart2js resolves every special file name", () => {
    // The file-name matrix: each library imported by URI, and its interface built with the object-literal
    // factory and read back.
    const program = [
      ...FILE_NAMES.map(({ name, type }) => `import 'package:dc/hostile/${segment(name)}.dart' show ${type};`),
      "",
      "void main() {",
      ...FILE_NAMES.map(({ type }) => `  print('${type}=' + ${type}(tag: '${type}', value: 1).tag);`),
      "}",
      "",
    ].join("\n");
    mkdirSync(join(text, "web"), { recursive: true });
    writeFileSync(join(text, "web", "matrix.dart"), program);
    run("dart", ["compile", "js", "-o", "matrix_out.js", "web/matrix.dart"], text, textEnv());
    writeFileSync(join(text, "matrix_run.cjs"), 'globalThis.self = globalThis;\nrequire("./matrix_out.js");\n');
    expect(run("node", ["matrix_run.cjs"], text)).toBe(FILE_NAMES.map(({ type }) => `${type}=${type}\n`).join(""));
  }, 900_000);

  test("every package:web type the backend may name is exported by package:web (D-06)", () => {
    const dir = cachedWebPackage();
    expect(dir, `package:web ${WEB_PACKAGE_VERSION} is in the pub cache after \`dart pub get\``).toBeDefined();
    const result = checkWebTypes(dir!);
    expect(result.missing).toEqual([]);
    expect(result.extra).toEqual([]);
  });
});
