/**
 * Executable Dart acceptance gate (task 4.15, `X-14`, S6.2). Opt-in:
 *
 *   pnpm test:dart        # needs a Dart SDK on PATH and pub.dev access
 *
 * 1. Generates every fixture set into one temporary Dart package and runs
 *    `dart analyze --format=machine`. Diagnostics are categorized per set as
 *    `SEVERITY CODE` and compared exactly with `baseline.json`: a new
 *    category, a changed count, or a missing expected category all fail.
 * 2. Compiles the runtime probe with dart2js and runs it under Node against a
 *    JavaScript implementation, because analyzer-clean output is not evidence
 *    of correct JavaScript dispatch (overloads, rest arguments, constructors,
 *    index operators, anonymous factories, promises).
 *
 * Kept out of the default suite so contributors without a Dart SDK can run
 * `pnpm test`.
 */
import { execFileSync } from "child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { homedir, tmpdir } from "os";
import { join, resolve, sep } from "path";
import fg from "fast-glob";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { runAllCases } from "../conformance/run";
import { FILE_NAMES, hostileFiles } from "./hostile-text";
import { checkRegistry } from "../../tools/browserTypes";

const ENABLED = process.env.DARTIFY_DART === "1";

export const FIXTURE_SETS: Record<string, string[]> = {
  h3: ["def_files/h3/h3.d.ts"],
  leaflet: ["def_files/leaflet/leaflet.d.ts", "def_files/leaflet/geojson.d.ts"],
  s5: fg.sync("def_files/synthetic/s5_emitter/*.d.ts").sort(),
  synthetic: ["def_files/synthetic/probe.d.ts", "def_files/synthetic/s3-complete.d.ts"],
  legacy: fg.sync("def_files/legacy_tests/*.d.ts").sort(),
  three: ["def_files/three/src/Three.Core.d.ts"],
  runtime: ["def_files/synthetic/runtime/probe.d.ts"],
  // Module and export identity (HD-17 to HD-20); see def_files/synthetic/exports/README.md.
  exports: [
    "def_files/synthetic/exports/rooted/entry.d.ts",
    "def_files/synthetic/exports/rooted/callable.d.ts",
  ],
  barrels: ["chain", "rename", "import", "namespace"].map(
    (name) => `def_files/synthetic/exports/barrels/${name}.d.ts`,
  ),
  ambient: ["def_files/synthetic/exports/ambient/ambient.d.ts"],
  ambient_rooted: ["def_files/synthetic/exports/ambient/ambient.d.ts"],
  // Global declarations merged across files (HD-06) and browser type augmentation (HD-22);
  // see def_files/synthetic/globals/README.md.
  globals_merge: ["part1", "part2", "part3"].map((name) => `def_files/synthetic/globals/merge/${name}.d.ts`),
  globals_augment: ["a_window", "b_more"].map((name) => `def_files/synthetic/globals/augment/${name}.d.ts`),
  // Augmentations of core-mapped lib types, a lib type's interface and value in one file, and
  // identical global redeclarations (HD-23, HD-06).
  globals_core: ["a_core", "b_use"].map((name) => `def_files/synthetic/globals/core/${name}.d.ts`),
  globals_companion: ["def_files/synthetic/globals/companion/window.d.ts"],
  globals_redeclared: ["one", "two"].map((name) => `def_files/synthetic/globals/redeclared/${name}.d.ts`),
  // An interface and its constructor-shaped value in different files, in both orders (HD-06).
  globals_split: ["a_counter", "b_counter", "c_window", "d_window"].map(
    (name) => `def_files/synthetic/globals/split/${name}.d.ts`,
  ),
  // The JavaScript Date as a generated JSDate (HD-24): two libraries sharing one (run under dart2js
  // below), a library whose own names are JSDate's, and Date augmentation across files; see
  // def_files/synthetic/dates/README.md.
  runtime_shared: ["first", "second"].map((name) => `def_files/synthetic/runtime/shared/${name}.d.ts`),
  dates_inline: ["def_files/synthetic/dates/inline/collide.d.ts"],
  dates_shared: ["a", "b", "c"].map((name) => `def_files/synthetic/dates/shared/${name}.d.ts`),
  dates_augment: ["one", "two"].map((name) => `def_files/synthetic/dates/augment/${name}.d.ts`),
  // Classes TypeScript cannot construct, and a subclass in another library (CA-16); see
  // def_files/synthetic/construction/README.md.
  construction: ["base", "sub"].map((name) => `def_files/synthetic/construction/${name}.d.ts`),
  // Generic type environments (DAR-009, DAR-010, DAR-011, DAR-021, CA-26): the findings' triggers and
  // the variants of the site classes, nullable function aliases and generic construct signatures (HD-25), with
  // consumer files; see def_files/synthetic/generics/README.md.
  generics: ["triggers", "defaults", "inherit", "nullable", "literals", "thisgeneric", "names", "constructors", "constructors_sub"].map(
    (name) => `def_files/synthetic/generics/${name}.d.ts`,
  ),
  generics_augment: ["def_files/synthetic/generics/augment/augment.d.ts"],
  // Name allocation (HG-6): every collision class, two libraries both named `index`, and a runtime probe;
  // see def_files/synthetic/names/README.md.
  names: [
    ...["members", "params", "heritage", "aliases", "anon"].map((name) => `def_files/synthetic/names/${name}.d.ts`),
    ...["one", "two"].map((name) => `def_files/synthetic/names/libname/${name}/index.d.ts`),
  ],
};

/** `--js-root` per set: three's typings are ES modules; its browser global is THREE. */
const JS_ROOTS: Record<string, string> = { three: "THREE", exports: "Root", ambient_rooted: "PKG" };

/** Hand-written Dart that imports generated libraries; analyzed with them. */
const CONSUMERS = "def_files/synthetic/exports/consumers";
/** Calls TypeScript accepts, written in Dart; analyzed with the `generics` sets and expected clean. */
const GENERIC_CONSUMERS = "def_files/synthetic/generics/consumers";
/** Text and URI legality (HG-5): hand-written consumers, negative consumers and the dart2js keys probe. */
const TEXT = "def_files/synthetic/text";
/** The census sets of the text package, which is analyzed on its own (see `runText`). */
const TEXT_SETS = {
  hostile: "text_hostile",
  hostile_root: "text_hostile_root",
  keys: "text_keys",
  jsutil: "text_jsutil",
  jsutil_root: "text_jsutil_root",
  jsroutes: "text_jsroutes",
  jsroutes_root: "text_jsroutes_root",
  consumers: "text_consumers",
} as const;

const PUBSPEC = 'name: dc\nenvironment:\n  sdk: ">=3.0.0 <4.0.0"\ndependencies:\n  js: ^0.6.7\n';

/**
 * A program that imports every library of the file-name matrix by its URI
 * (`package:dc/hostile/<percent-encoded name>.dart`) and reads a value from
 * each, so analysis and dart2js both have to resolve every special name.
 */
function matrixProgram(): string {
  const uri = (name: string) => `package:dc/hostile/${encodeURIComponent(name).replace(/'/g, "%27")}.dart`;
  return [
    "// Generated by the Dart gate: the file-name matrix of the hostile-text fixture, imported by URI.",
    ...FILE_NAMES.map(({ name, type }) => `import '${uri(name)}' show ${type};`),
    "",
    "void main() {",
    ...FILE_NAMES.map(({ type }) => `  print('${type}=' + ${type}(tag: '${type}', value: 1).tag);`),
    "}",
    "",
  ].join("\n");
}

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

describe.skipIf(!ENABLED)("Dart acceptance gate", () => {
  let root = "";
  /** The text-legality package and the home directory its analysis server uses. */
  let text = "";
  let textHome = "";

  /**
   * Runs a Dart command for the text package with its own `HOME` (so its own
   * analysis cache). The Dart 3.13 analysis server crashes (`Duplicate
   * reference key: loadLibrary`) on a package that holds two files named
   * `a b.dart` and `a%20b.dart`, and has crashed re-reading its cache for a
   * library file named `a#b.dart`; the file-name matrix must not depend on
   * what every other analysis left behind.
   */
  const runText = (command: string, args: string[]): string =>
    run(command, args, text, {
      HOME: textHome,
      USERPROFILE: textHome,
      PUB_CACHE: process.env.PUB_CACHE ?? join(process.env.LOCALAPPDATA ?? homedir(), process.platform === "win32" ? "Pub/Cache" : ".pub-cache"),
    });
  const analyzeText = (target: string, home = textHome): string => {
    try {
      return run("dart", ["analyze", "--format=machine", target], text, {
        HOME: home,
        USERPROFILE: home,
        PUB_CACHE: process.env.PUB_CACHE ?? join(process.env.LOCALAPPDATA ?? homedir(), process.platform === "win32" ? "Pub/Cache" : ".pub-cache"),
      });
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string };
      return `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`;
    }
  };

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "dartify-dart-"));
    writeFileSync(join(root, "pubspec.yaml"), PUBSPEC);
    run("dart", ["pub", "get"], root);
    for (const [set, files] of Object.entries(FIXTURE_SETS)) {
      await new Transpiler({
        files: files.map((file) => resolve(file)),
        outDir: join(root, "lib", set),
        ...(JS_ROOTS[set] ? { jsRoot: JS_ROOTS[set] } : {}),
      }).transpile();
    }
    mkdirSync(join(root, "lib", "consumers"), { recursive: true });
    for (const file of fg.sync(`${CONSUMERS}/*.dart`)) {
      copyFileSync(resolve(file), join(root, "lib", "consumers", file.split("/").pop()!));
    }
    mkdirSync(join(root, "lib", "generic_consumers"), { recursive: true });
    for (const file of fg.sync(`${GENERIC_CONSUMERS}/*.dart`)) {
      copyFileSync(resolve(file), join(root, "lib", "generic_consumers", file.split("/").pop()!));
    }
    // Every js_facade_gen reference case must also analyze (S6.1).
    mkdirSync(join(root, "lib", "conformance"), { recursive: true });
    for (const result of await runAllCases()) {
      const name = `case_${result.case.id.replace(/[^0-9a-z]+/gi, "_")}.dart`;
      writeFileSync(join(root, "lib", "conformance", name), result.dart);
    }

    // The text and URI legality package (HG-5): the hostile-text fixture with its file-name matrix, the
    // property-key probe, and the consumers of both.
    text = mkdtempSync(join(tmpdir(), "dartify-text-"));
    textHome = mkdtempSync(join(tmpdir(), "dartify-text-home-"));
    writeFileSync(join(text, "pubspec.yaml"), PUBSPEC);
    run("dart", ["pub", "get"], text);
    const sources = join(text, "src");
    mkdirSync(sources);
    const hostile = hostileFiles();
    for (const [name, content] of Object.entries(hostile)) writeFileSync(join(sources, name), content);
    await new Transpiler({
      files: Object.keys(hostile).map((name) => join(sources, name)),
      outDir: join(text, "lib", "hostile"),
    }).transpile();
    // The same fixture under a root: its hostile export aliases are routes `package:js` cannot express (HD-27),
    // so they are bound through js_util with the alias as a Dart string.
    await new Transpiler({
      files: Object.keys(hostile).map((name) => join(sources, name)),
      outDir: join(text, "lib", "hostile_root"),
      jsRoot: "Root",
    }).transpile();
    await new Transpiler({
      files: [resolve(`${TEXT}/runtime/probe.d.ts`)],
      outDir: join(text, "lib", "keys"),
    }).transpile();
    // Keys package:js cannot express (HD-26): the same input bare and under a root, and a program for each.
    for (const [dir, jsRoot] of [["jsutil", undefined], ["jsutil_root", "Root"]] as const) {
      await new Transpiler({
        files: [resolve(`${TEXT}/jsutil/probe.d.ts`)],
        outDir: join(text, "lib", dir),
        ...(jsRoot ? { jsRoot } : {}),
      }).transpile();
    }
    // Export routes package:js cannot express (HD-27): three libraries, bare and under a root, and a program for each.
    for (const [dir, jsRoot] of [["jsroutes", undefined], ["jsroutes_root", "Root"]] as const) {
      await new Transpiler({
        files: ["probe", "barrel", "cross"].map((file) => resolve(`${TEXT}/jsroutes/${file}.d.ts`)),
        outDir: join(text, "lib", dir),
        ...(jsRoot ? { jsRoot } : {}),
      }).transpile();
    }
    mkdirSync(join(text, "lib", "consumers"), { recursive: true });
    for (const file of fg.sync(`${TEXT}/consumers/*.dart`)) {
      copyFileSync(resolve(file), join(text, "lib", "consumers", file.split("/").pop()!));
    }
    for (const [file, copy] of [["main.dart", "jsutil_main.dart"], ["main_root.dart", "jsutil_main_root.dart"]]) {
      copyFileSync(resolve(`${TEXT}/jsutil/${file}`), join(text, "lib", "consumers", copy));
    }
    for (const [file, copy] of [["main.dart", "jsroutes_main.dart"], ["main_root.dart", "jsroutes_main_root.dart"]]) {
      copyFileSync(resolve(`${TEXT}/jsroutes/${file}`), join(text, "lib", "consumers", copy));
    }
    writeFileSync(join(text, "lib", "consumers", "matrix_consumer.dart"), matrixProgram());
  }, 600_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
    if (text) rmSync(text, { recursive: true, force: true });
    if (textHome) rmSync(textHome, { recursive: true, force: true });
  });

  test("generated libraries match the categorized analyzer baseline", () => {
    let output = "";
    try {
      output = run("dart", ["analyze", "--format=machine", "lib"], root);
    } catch (error) {
      // `dart analyze` exits nonzero when it reports anything; the machine
      // output is still on stdout/stderr.
      const failure = error as { stdout?: string; stderr?: string };
      output = `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`;
    }
    const census: Census = Object.fromEntries(
      [...Object.keys(FIXTURE_SETS), "conformance", "consumers", "generic_consumers"].map((set) => [set, {}]),
    );
    for (const line of output.split("\n")) {
      const fields = line.split("|");
      if (fields.length < 8) continue;
      const [severity, , code, file] = fields;
      const relative = file.split(`${sep}lib${sep}`)[1] ?? file;
      const set = relative.split(sep)[0];
      const key = `${severity} ${code}`;
      census[set] ??= {};
      census[set][key] = (census[set][key] ?? 0) + 1;
    }
    const baseline = JSON.parse(readFileSync(resolve("test/dart/baseline.json"), "utf8")) as {
      sets: Census;
    };
    // The text package has its own census (below), under its own analysis cache.
    const main = Object.fromEntries(
      Object.entries(baseline.sets).filter(([set]) => !(Object.values(TEXT_SETS) as string[]).includes(set)),
    );
    expect(census).toEqual(main);
  }, 600_000);

  test("hostile text, special file names and their consumers analyze clean", () => {
    // `lib/hostile` is the hostile-text fixture (every text position carries every character that ends a
    // comment or a string, plus the backend's markers) and the file-name matrix, whose libraries import
    // one another; `lib/keys` is the key probe; `lib/consumers` imports all of them by URI. The census
    // must be empty, and a crashed analysis server must not pass for an empty one.
    const output = analyzeText("lib");
    expect(output).not.toMatch(/unexpected error|Internal error/i);
    const census: Census = Object.fromEntries(Object.values(TEXT_SETS).map((set) => [set, {}]));
    for (const line of output.split("\n")) {
      const fields = line.split("|");
      if (fields.length < 8) continue;
      const [severity, , code, file] = fields;
      const set = (file.split(`${sep}lib${sep}`)[1] ?? file).split(sep)[0] as keyof typeof TEXT_SETS;
      const key = `${severity} ${code}`;
      const name = TEXT_SETS[set] ?? set;
      census[name] ??= {};
      census[name][key] = (census[name][key] ?? 0) + 1;
    }
    const baseline = JSON.parse(readFileSync(resolve("test/dart/baseline.json"), "utf8")) as { sets: Census };
    expect(census).toEqual(Object.fromEntries(Object.values(TEXT_SETS).map((set) => [set, baseline.sets[set]])));
  }, 600_000);

  test("what the hostile text tries to inject declares nothing", () => {
    // The consumers call names that only a comment or a string of the fixture mentions
    // (`injectedDocLF`, `injectedKey`, `injectedPua`, ...). The positive consumer in the census above uses
    // the same import, so a broken import cannot pass for a failure.
    mkdirSync(join(text, "negative"), { recursive: true });
    for (const file of fg.sync(`${TEXT}/negative/*.dart`)) {
      copyFileSync(resolve(file), join(text, "negative", file.split("/").pop()!));
    }
    // Its own analysis cache too: the Linux 3.13.7 analysis server crashes (a null check in the summary
    // reader's directive URIs) re-reading the cache the census above left for `a#b.dart` (PLN-011).
    const negativeHome = mkdtempSync(join(tmpdir(), "dartify-text-negative-home-"));
    let output = "";
    try {
      output = analyzeText("negative", negativeHome);
    } finally {
      rmSync(negativeHome, { recursive: true, force: true });
    }
    expect(output).not.toMatch(/unexpected error|Internal error/i);
    const codes: Record<string, string[]> = {};
    for (const line of output.split("\n")) {
      const fields = line.split("|");
      if (fields.length < 8) continue;
      const [severity, , code, file] = fields;
      if (severity === "INFO") continue;
      (codes[file.split(sep).pop()!] ??= []).push(`${severity} ${code}`);
    }
    expect(codes).toEqual({
      "injected_docs.dart": Array(5).fill("ERROR UNDEFINED_FUNCTION"),
      "injected_markers.dart": [
        "ERROR UNDEFINED_FUNCTION",
        "ERROR UNDEFINED_CLASS",
        "ERROR UNDEFINED_FUNCTION",
        "WARNING UNUSED_LOCAL_VARIABLE",
      ],
      "injected_members.dart": [...Array(6).fill("ERROR UNDEFINED_GETTER"), "ERROR UNDEFINED_FUNCTION"],
    });
  }, 600_000);

  test("dart2js binds the property keys JavaScript uses", () => {
    // A JS object with the keys `ab`, `q"t`, `A`, `16`, `1000` and one with a newline, read through the
    // generated getters for `"a\u0062"`, `"q\"t"`, `"\x41"`, `0x10`, `1e3` and `"nl\nx"`; each wrong
    // spelling of a key holds a decoy, so a mis-binding reads WRONG.
    mkdirSync(join(text, "web"), { recursive: true });
    copyFileSync(resolve(`${TEXT}/runtime/main.dart`), join(text, "web", "keys_main.dart"));
    copyFileSync(resolve(`${TEXT}/runtime/probe.js`), join(text, "keys_probe.js"));
    runText("dart", ["compile", "js", "-o", "keys_out.js", "web/keys_main.dart"]);
    writeFileSync(join(text, "keys_run.cjs"), 'require("./keys_probe.js");\nrequire("./keys_out.js");\n');
    expect(runText("node", ["keys_run.cjs"])).toBe(readFileSync(resolve(`${TEXT}/runtime/main.expected`), "utf8"));
  }, 600_000);

  test("dart2js binds the keys package:js cannot express through js_util", () => {
    // HD-26: instance members whose key has a dot, a comma or is empty, and static and enum members whose key is
    // not an identifier, are read, written and called against JavaScript with a decoy at the nested or misread
    // path, bare and under `--js-root Root`; each program also shows that its writes landed on the exact keys.
    copyFileSync(resolve(`${TEXT}/jsutil/probe.js`), join(text, "jsutil_probe.js"));
    for (const [program, expected] of [
      ["jsutil_main", "main.expected"],
      ["jsutil_main_root", "main_root.expected"],
    ]) {
      runText("dart", ["compile", "js", "-o", `${program}_out.js`, `lib/consumers/${program}.dart`]);
      writeFileSync(join(text, `${program}_run.cjs`), `require("./jsutil_probe.js");\nrequire("./${program}_out.js");\n`);
      expect(runText("node", [`${program}_run.cjs`]), program).toBe(readFileSync(resolve(`${TEXT}/jsutil/${expected}`), "utf8"));
    }
  }, 600_000);

  test("dart2js reaches the export routes package:js cannot express through js_util", () => {
    // HD-27: a function, variable, class, enum, interface and namespace exported under a name that is not an
    // identifier (`Root.simple-alias`), a dotted export name (`"sum.dot"`, one key, not a nested path), a
    // subclass of such a class in the same and in another library, and an alias of an alias through a barrel,
    // called against JavaScript with a decoy at every misreading of the route; bare and under `--js-root Root`.
    copyFileSync(resolve(`${TEXT}/jsroutes/probe.js`), join(text, "jsroutes_probe.js"));
    for (const [program, expected] of [
      ["jsroutes_main", "main.expected"],
      ["jsroutes_main_root", "main_root.expected"],
    ]) {
      runText("dart", ["compile", "js", "-o", `${program}_out.js`, `lib/consumers/${program}.dart`]);
      writeFileSync(join(text, `${program}_run.cjs`), `require("./jsroutes_probe.js");\nrequire("./${program}_out.js");\n`);
      expect(runText("node", [`${program}_run.cjs`]), program).toBe(readFileSync(resolve(`${TEXT}/jsroutes/${expected}`), "utf8"));
    }
  }, 600_000);

  test("dart2js resolves every special file name", () => {
    // Imports `it's`, `cost$x`, `a#b`, `a%41b`, `a b`, `ü`, `a{b}`, a mix of them and, where the file system
    // allows, `a?b`, by URI, and calls into each; the generated libraries import one another the same way.
    runText("dart", ["compile", "js", "-o", "names_out.js", "lib/consumers/matrix_consumer.dart"]);
    writeFileSync(join(text, "names_run.cjs"), 'globalThis.self = globalThis;\nrequire("./names_out.js");\n');
    expect(runText("node", ["names_run.cjs"])).toBe(FILE_NAMES.map(({ type }) => `${type}=${type}\n`).join(""));
  }, 600_000);

  test("dart2js output dispatches correctly at runtime", () => {
    mkdirSync(join(root, "web"), { recursive: true });
    copyFileSync(resolve("def_files/synthetic/runtime/main.dart"), join(root, "web", "main.dart"));
    copyFileSync(resolve("def_files/synthetic/runtime/probe.js"), join(root, "probe.js"));
    run("dart", ["compile", "js", "-o", "out.js", "web/main.dart"], root);
    writeFileSync(join(root, "run.cjs"), 'require("./probe.js");\nrequire("./out.js");\n');
    // Not UTC, so a JSDate converted to a local DateTime differs from the UTC one (HD-24).
    const stdout = run("node", ["run.cjs"], root, { TZ: "Asia/Kolkata" });
    expect(stdout).toBe(readFileSync(resolve("def_files/synthetic/runtime/main.expected"), "utf8"));
  }, 600_000);

  test("dart2js binds every name HG-6 allocates to the key JavaScript uses", () => {
    // Object member names (CA-04), members named like their owner (CA-05), one property per key (PLN-008),
    // a method named `call` (PLN-012), parameters after expansion (DAR-005), override arity through two
    // levels (DAR-006), a non-generic override of a generic method (PLN-005), a hoisted static beside a
    // free function of its Dart name (DAR-007), a renamed minted alias (DAR-008), two hoisted literals
    // whose readable names collide (CA-25), and two libraries named `index`. Decoys sit at wrong keys.
    mkdirSync(join(root, "web"), { recursive: true });
    copyFileSync(resolve("def_files/synthetic/names/main.dart"), join(root, "web", "names_main.dart"));
    copyFileSync(resolve("def_files/synthetic/names/probe.js"), join(root, "names_probe.js"));
    run("dart", ["compile", "js", "-o", "names_out.js", "web/names_main.dart"], root);
    writeFileSync(join(root, "names_run.cjs"), 'require("./names_probe.js");\nrequire("./names_out.js");\n');
    expect(run("node", ["names_run.cjs"], root)).toBe(readFileSync(resolve("def_files/synthetic/names/main.expected"), "utf8"));
  }, 600_000);

  test("dart2js output shares one JSDate across libraries at runtime", () => {
    // A JSDate made by one generated library is the type the other accepts: the class lives once, in
    // the shared support library, and each library re-exports it with its conversion (HD-24).
    mkdirSync(join(root, "web"), { recursive: true });
    copyFileSync(resolve("def_files/synthetic/runtime/shared/main.dart"), join(root, "web", "shared_main.dart"));
    copyFileSync(resolve("def_files/synthetic/runtime/shared/probe.js"), join(root, "shared_probe.js"));
    run("dart", ["compile", "js", "-o", "shared_out.js", "web/shared_main.dart"], root);
    writeFileSync(join(root, "shared_run.cjs"), 'require("./shared_probe.js");\nrequire("./shared_out.js");\n');
    const stdout = run("node", ["shared_run.cjs"], root);
    expect(stdout).toBe(readFileSync(resolve("def_files/synthetic/runtime/shared/main.expected"), "utf8"));
  }, 600_000);

  test("misuse of the generated bindings fails analysis with the expected codes", () => {
    // Consumer files that must NOT compile: constructing a class TypeScript forbids constructing
    // (CA-16), reading a JSDate as a DateTime (CA-01), using an assertion's result (DAR-015). The
    // control file uses the same API correctly, so a broken import cannot pass for a failure.
    mkdirSync(join(root, "negative"), { recursive: true });
    for (const file of fg.sync("def_files/synthetic/runtime/negative/*.dart")) {
      copyFileSync(resolve(file), join(root, "negative", file.split("/").pop()!));
    }
    let output = "";
    try {
      output = run("dart", ["analyze", "--format=machine", "negative"], root);
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string };
      output = `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`;
    }
    const codes: Record<string, string[]> = {};
    for (const line of output.split("\n")) {
      const fields = line.split("|");
      if (fields.length < 8) continue;
      const [severity, , code, file] = fields;
      if (severity === "INFO") continue;
      (codes[file.split(sep).pop()!] ??= []).push(`${severity} ${code}`);
    }
    expect(codes).toEqual({
      "assertion_as_bool.dart": ["ERROR USE_OF_VOID_RESULT", "ERROR USE_OF_VOID_RESULT"],
      "jsdate_as_datetime.dart": [
        "ERROR INVALID_ASSIGNMENT",
        "ERROR ARGUMENT_TYPE_NOT_ASSIGNABLE",
        "ERROR ARGUMENT_TYPE_NOT_ASSIGNABLE",
        "ERROR UNDEFINED_GETTER",
      ],
      "private_constructor.dart": ["ERROR INSTANTIATE_ABSTRACT_CLASS"],
      "protected_constructor.dart": ["ERROR INSTANTIATE_ABSTRACT_CLASS", "ERROR EXTRA_POSITIONAL_ARGUMENTS"],
    });
  }, 600_000);

  test("generic bindings reject what TypeScript rejects", () => {
    // The calls TypeScript refuses for the generic findings' triggers and their variants (DAR-009,
    // DAR-010, DAR-011, DAR-021, CA-26), nullable function aliases and generic construct
    // signatures (HD-25) must fail analysis too; each file marks the lines in its
    // comments. The calls TypeScript accepts are `generic_consumers` in the census above, so a
    // broken import cannot pass for a failure.
    mkdirSync(join(root, "negative_generics"), { recursive: true });
    for (const file of fg.sync("def_files/synthetic/generics/negative/*.dart")) {
      copyFileSync(resolve(file), join(root, "negative_generics", file.split("/").pop()!));
    }
    let output = "";
    try {
      output = run("dart", ["analyze", "--format=machine", "negative_generics"], root);
    } catch (error) {
      const failure = error as { stdout?: string; stderr?: string };
      output = `${failure.stdout ?? ""}\n${failure.stderr ?? ""}`;
    }
    const codes: Record<string, string[]> = {};
    for (const line of output.split("\n")) {
      const fields = line.split("|");
      if (fields.length < 8) continue;
      const [severity, , code, file, lineNumber] = fields;
      if (severity === "INFO") continue;
      (codes[file.split(sep).pop()!] ??= []).push(`${lineNumber} ${severity} ${code}`);
    }
    const argument = "ERROR ARGUMENT_TYPE_NOT_ASSIGNABLE";
    expect(codes).toEqual({
      // Generic construct signatures (HD-25): `Pair(String a, int b)` is wrong twice.
      "constructors.dart": [
        `7 ${argument}`,
        `8 ${argument}`,
        `8 ${argument}`,
        `9 ${argument}`,
        `10 ${argument}`,
        `11 ${argument}`,
        "12 ERROR LIST_ELEMENT_TYPE_NOT_ASSIGNABLE",
      ],
      // A callback of the wrong type, and null for the alias that is not nullable.
      "function_alias.dart": [`6 ${argument}`, `7 ${argument}`],
      "trigger_default_pair.dart": [`6 ${argument}`],
      "trigger_hoisted_literal.dart": [`6 ${argument}`],
      "trigger_inherited_constructor.dart": [`6 ${argument}`],
      "trigger_nullable_alias.dart": [`6 ${argument}`],
      "trigger_this.dart": ["6 ERROR INVALID_ASSIGNMENT"],
      "variants.dart": [
        `12 ${argument}`,
        `17 ${argument}`,
        "19 ERROR LIST_ELEMENT_TYPE_NOT_ASSIGNABLE",
        `20 ${argument}`,
        `22 ${argument}`,
        "24 ERROR RETURN_OF_INVALID_TYPE_FROM_CLOSURE",
        "26 ERROR INVALID_ASSIGNMENT",
        `28 ${argument}`,
        `29 ${argument}`,
        `31 ${argument}`,
        `32 ${argument}`,
      ],
    });
  }, 600_000);

  test("dart2js output follows the exports at runtime", () => {
    // Every case compiles a program that imports the generated libraries the
    // way a consumer would, and runs it against JavaScript shaped like what
    // TypeScript and bundlers emit (default and `export =` modules, renamed
    // and re-exported names, namespace re-exports, ambient modules).
    mkdirSync(join(root, "web"), { recursive: true });
    copyFileSync(resolve("def_files/synthetic/exports/main.dart"), join(root, "web", "exports_main.dart"));
    copyFileSync(resolve("def_files/synthetic/exports/probe.js"), join(root, "exports_probe.js"));
    run("dart", ["compile", "js", "-o", "exports_out.js", "web/exports_main.dart"], root);
    writeFileSync(join(root, "exports_run.cjs"), 'require("./exports_probe.js");\nrequire("./exports_out.js");\n');
    const stdout = run("node", ["exports_run.cjs"], root);
    expect(stdout).toBe(readFileSync(resolve("def_files/synthetic/exports/main.expected"), "utf8"));
  }, 600_000);

  test("every platform-type registry entry names a class this Dart SDK declares (HD-10)", () => {
    const home = mkdtempSync(join(tmpdir(), "dartify-browser-types-home-"));
    try {
      const result = checkRegistry(home);
      expect(result.entries).toBeGreaterThan(400);
      expect(result.missing).toEqual([]);
      expect(result.other).toEqual([]);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  }, 300_000);

  test("dart2js output merges globals across files and augments browser types at runtime", () => {
    // Settings declared in three files is one class; the extension on
    // dart:html's Window reads, writes and calls members of the page's global;
    // extensions on List, String, num and bool reach the JavaScript prototypes,
    // collection-typed members arrive as typed lists, and identical global
    // redeclarations are one binding.
    mkdirSync(join(root, "web"), { recursive: true });
    copyFileSync(resolve("def_files/synthetic/globals/main.dart"), join(root, "web", "globals_main.dart"));
    copyFileSync(resolve("def_files/synthetic/globals/probe.js"), join(root, "globals_probe.js"));
    run("dart", ["compile", "js", "-o", "globals_out.js", "web/globals_main.dart"], root);
    writeFileSync(join(root, "globals_run.cjs"), 'require("./globals_probe.js");\nrequire("./globals_out.js");\n');
    const stdout = run("node", ["globals_run.cjs"], root);
    expect(stdout).toBe(readFileSync(resolve("def_files/synthetic/globals/main.expected"), "utf8"));
  }, 600_000);
});
