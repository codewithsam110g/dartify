import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { afterAll, describe, expect, test } from "vitest";
import { Transpiler } from "../src/transpiler";
import { WatchBuild, WatchSession } from "../src/watch";
import { LinkReport } from "../src/engine/phase/linkerPhase";
import { OutputTarget } from "../src/engine/emitter/targets";

/**
 * Differential test for watch mode: after every simulated edit the
 * incremental build must equal a fresh cold compilation of the same files —
 * every Dart output byte for byte, the linked IR, and the link report.
 */

/**
 * These tests run whole compilations many times over, so their timeouts are generous; `pnpm test:coverage`
 * instruments every compilation and runs them several times slower, so it scales the timeouts with
 * DARTIFY_TIMEOUT_SCALE (CI's Node 24 coverage step timed out the scripted edit sequence at 120 s unscaled).
 */
const TIMEOUT_SCALE = Number(process.env.DARTIFY_TIMEOUT_SCALE ?? "1") || 1;
const timeout = (ms: number) => ms * TIMEOUT_SCALE;

const FIXTURE = resolve("def_files/synthetic/watch");
const GLOBALS_FIXTURE = resolve("def_files/synthetic/watch_globals");
const INPUTS = ["base.d.ts", "derived.d.ts", "grand.d.ts", "other.d.ts", "barrel.d.ts", "script.d.ts"];

function canonical(value: unknown): string {
  return JSON.stringify(value, (_, inner) => {
    if (inner instanceof Map) return Object.fromEntries([...inner].sort(([a], [b]) => String(a).localeCompare(String(b))));
    if (inner instanceof Set) return [...inner].sort();
    if (typeof inner === "bigint") return `${inner}n`;
    return inner;
  });
}

function reportView(report: LinkReport): unknown {
  return {
    edges: report.edges,
    results: report.results,
    diagnostics: report.diagnostics,
    moduleExportDiagnostics: report.moduleExportDiagnostics,
    valid: report.valid,
    broken: report.broken,
    aliasesMinted: report.aliasesMinted,
    aliasUseSites: report.aliasUseSites,
    semantic: report.semantic,
  };
}

interface Edit {
  name: string;
  file: string;
  apply: (text: string) => string;
  /** Files the edit creates (they become part of the program via imports). */
  creates?: Record<string, string>;
  /**
   * What the Dart output (every library, joined) must now say, besides equalling a cold build; the root the
   * run generated under is given where there is one.
   */
  check?: (dart: string, jsRoot?: string) => void;
}

const replace = (from: string | RegExp, to: string) => (text: string) => {
  const next = text.replace(from, to);
  if (next === text) throw new Error(`edit did not apply: ${String(from)}`);
  return next;
};

const EDITS: Edit[] = [
  { name: "inheritance: add a member to the root class", file: "base.d.ts", apply: replace("  name: string;\n", "  name: string;\n  age: number;\n") },
  { name: "generics: change a default type argument", file: "base.d.ts", apply: replace("Animal<T = string>", "Animal<T = number>") },
  { name: "inheritance: widen an overridden method", file: "base.d.ts", apply: replace("feed(food: T): void;", "feed(food: T, extra?: string): void;") },
  { name: "typeof: change a const's literal type", file: "base.d.ts", apply: replace("LIMIT: 10;", 'LIMIT: "ten";') },
  { name: "typeof: change an enum member value", file: "base.d.ts", apply: replace("High = 4,", "High = 7,") },
  { name: "merging: add a reopened interface", file: "base.d.ts", apply: (text) => `${text}\nexport interface Config {\n  c: boolean;\n}\n` },
  { name: "merging: remove a reopened interface", file: "base.d.ts", apply: replace("export interface Config {\n  b: number;\n}\n", "") },
  {
    name: "merging: remove the constructor companion",
    file: "base.d.ts",
    apply: replace(/export declare var Widget: \{[\s\S]*?\};\n/, ""),
  },
  {
    name: "merging: restore the constructor companion",
    file: "base.d.ts",
    apply: (text) => `${text}\nexport declare var Widget: {\n  new (label: string): WidgetType;\n  prototype: WidgetType;\n};\n`,
  },
  { name: "generics: tighten a bound and default", file: "derived.d.ts", apply: replace("Box<T extends Shape = Shape>", "Box<T extends Bone = Bone>") },
  { name: "inheritance: change a heritage clause", file: "derived.d.ts", apply: replace("extends Animal<Bone>", "extends Animal<Shape>") },
  { name: "binding: rename a root interface", file: "base.d.ts", apply: replace("export interface Shape {", "export interface Shape2 {") },
  { name: "binding: rename it back", file: "base.d.ts", apply: replace("export interface Shape2 {", "export interface Shape {") },
  { name: "re-exports: a second source supplies Bone", file: "other.d.ts", apply: (text) => `${text}\nexport interface Bone {\n  other: true;\n}\n` },
  { name: "re-exports: drop a star re-export", file: "barrel.d.ts", apply: replace('export * from "./other";\n', "") },
  { name: "re-exports: restore it", file: "barrel.d.ts", apply: replace('export * from "./derived";\n', 'export * from "./derived";\nexport * from "./other";\n') },
  { name: "globals: edit the script file", file: "script.d.ts", apply: replace("  x: number;\n", "  x: number;\n  y: string;\n") },
  { name: "locations: shift every line of a file", file: "derived.d.ts", apply: (text) => `\n\n// moved\n\n${text}` },
  { name: "inheritance: edit the grandchild", file: "grand.d.ts", apply: replace("play(): void;", "play(speed: number): void;") },
  // Generic type environments: what a subclass inherits is written through its heritage.
  {
    name: "generics: this and a hoisted literal over the class parameter reach the subclasses",
    file: "base.d.ts",
    apply: replace("  feed(food: T, extra?: string): void;\n", "  feed(food: T, extra?: string): void;\n  self(): this;\n  wrap(x: { held: T }): { held: T };\n"),
  },
  { name: "generics: an inherited constructor follows the superclass's parameters", file: "base.d.ts", apply: replace("  constructor(name: string);\n", "  constructor(name: string, seed?: T);\n") },
  { name: "generics: a raw heritage takes the default for the inherited constructor", file: "derived.d.ts", apply: replace("extends Animal<Shape>", "extends Animal") },
  { name: "generics: the heritage argument is back", file: "derived.d.ts", apply: replace("extends Animal {", "extends Animal<Shape> {") },
  {
    name: "generics: a nullable alias and a function using it",
    file: "base.d.ts",
    apply: (text) => `${text}\nexport type Maybe<T> = T | null;\nexport declare function maybe(x: Maybe<string>): Maybe<number>;\n`,
  },
  { name: "generics: the alias becomes dynamic and drops its arguments", file: "base.d.ts", apply: replace("export type Maybe<T> = T | null;", "export type Maybe<T> = any;") },
  { name: "generics: a default now names an earlier parameter", file: "base.d.ts", apply: replace("export type Pair<A, B = A> =", "export type Pair<A, B = A[]> =") },
  // A function alias gains `| null`, and a generic construct signature maps to its class (or stops doing so).
  {
    name: "generics: a function alias and a use of it",
    file: "base.d.ts",
    apply: (text) => `${text}\nexport type Handler<T> = (x: T) => void;\nexport declare function handle(h: Handler<string>): void;\n`,
  },
  {
    name: "generics: the function alias becomes nullable",
    file: "base.d.ts",
    apply: replace("export type Handler<T> = (x: T) => void;", "export type Handler<T> = ((x: T) => void) | null;"),
  },
  {
    name: "generics: a generic construct signature on a class",
    file: "base.d.ts",
    apply: (text) =>
      `${text}\nexport interface Holder<T> {\n  v: T;\n}\nexport declare var Holder: {\n  new <U>(x: U): Holder<U>;\n};\n`,
  },
  {
    name: "generics: a subclass inherits it through its heritage",
    file: "derived.d.ts",
    apply: (text) =>
      `${text.replace("import { Animal,", "import { Animal, Holder,")}\nexport declare class HolderKid extends Holder<string> {}\n`,
  },
  { name: "generics: its return type no longer ties the parameter", file: "base.d.ts", apply: replace("new <U>(x: U): Holder<U>;", "new <U>(x: U): Holder<U[]>;") },
  {
    name: "files: import a new file",
    file: "derived.d.ts",
    creates: { "extra.d.ts": "export interface Extra {\n  e: number;\n}\n" },
    apply: (text) => `import { Extra } from "./extra";\n${text}\nexport declare function extra(): Extra;\n`,
  },
  { name: "files: edit the new file", file: "extra.d.ts", apply: replace("  e: number;\n", "  e: number;\n  f?: string;\n") },
  // Syntax errors are generation failures in both modes (HD-13): the same
  // failures, in the same order, and no writes.
  { name: "syntax: break an imported dependency", file: "extra.d.ts", apply: (text) => `${text}export declare function broken(x: number: string;\n` },
  { name: "syntax: break an input as well", file: "other.d.ts", apply: (text) => `${text}export interface Open { a: string\n` },
  { name: "syntax: repair the dependency", file: "extra.d.ts", apply: replace("export declare function broken(x: number: string;\n", "") },
  { name: "syntax: repair the input", file: "other.d.ts", apply: replace("export interface Open { a: string\n", "") },
  {
    name: "files: stop importing it",
    file: "derived.d.ts",
    apply: (text) => text.replace('import { Extra } from "./extra";\n', "").replace("export declare function extra(): Extra;\n", ""),
  },
  { name: "kinds: an interface becomes a class", file: "base.d.ts", apply: replace("export interface Shape {\n  id: string;\n}", "export declare class Shape {\n  id: string;\n}") },
  { name: "typeof: a const becomes a variable", file: "base.d.ts", apply: replace('export declare const LIMIT: "ten";', "export declare let LIMIT: number;") },
  {
    name: "structural: add a shape a class satisfies",
    file: "other.d.ts",
    apply: (text) => `${text}\nexport interface Named {\n  readonly name: string;\n  readonly id?: string;\n}\n`,
  },
  { name: "structural: the shape grows past the class", file: "other.d.ts", apply: replace("  readonly id?: string;\n", "  readonly id?: string;\n  readonly extra: number;\n") },
  { name: "structural: the class grows to fit again", file: "base.d.ts", apply: replace("  name: string;\n", "  name: string;\n  extra: number;\n  id?: string;\n") },
  { name: "no-op: identical rewrite", file: "base.d.ts", apply: (text) => text },
  // Keys package:js cannot express (HD-26): a key is edited into one, and back. Statics and enum members become
  // top-level accessors of their library and read their owner's object; an instance member moves into the class's
  // extension, which every subclass's output depends on.
  {
    name: "keys: an instance key becomes a dotted one",
    file: "base.d.ts",
    apply: replace("  name: string;\n", '  "na.me": string;\n'),
    check: (dart) => expect(dart).toContain('getProperty<String>(this, "na.me")'),
  },
  {
    name: "keys: a static becomes a hyphenated one",
    file: "base.d.ts",
    apply: replace("  static count: number;\n", '  static "co-unt": number;\n'),
    check: (dart) => expect(dart).toContain('getProperty<num>(_Animal$object, "co-unt")'),
  },
  {
    name: "keys: an enum member becomes a hyphenated one",
    file: "base.d.ts",
    apply: replace("  Low,\n", '  "lo-w",\n'),
    check: (dart) => expect(dart).toContain('getProperty<num>(_Level$object, "lo-w")'),
  },
  {
    name: "keys: the instance key is an identifier again",
    file: "base.d.ts",
    apply: replace('  "na.me": string;\n', "  name: string;\n"),
    check: (dart) => expect(dart).not.toContain('"na.me"'),
  },
  {
    name: "keys: the static and the enum member are identifiers again",
    file: "base.d.ts",
    apply: (text) => text.replace('  static "co-unt": number;\n', "  static count: number;\n").replace('  "lo-w",\n', "  Low,\n"),
    check: (dart) => expect(dart).not.toContain("$object"),
  },
];

/**
 * Edits to export lists. They change other files' output without touching
 * those files (a name's runtime path comes from whoever exports it, a public
 * name is declared from the declaration it points at), which is what a cache
 * keyed on the edited file alone would get wrong (HD-17, HD-18, D-16).
 */
const EXPORT_EDITS: Edit[] = [
  // The barrel already star-exports `unbox`; a name that sorts before it takes over as the path.
  { name: "exports: a re-export under a second name is added", file: "barrel.d.ts", apply: (text) => `${text}export { unbox as aaUnbox } from "./derived";\n` },
  { name: "exports: the public name is renamed", file: "barrel.d.ts", apply: replace("unbox as aaUnbox", "unbox as aaUnboxed") },
  {
    name: "exports: a new file re-exports that name, two hops from the declaration",
    file: "grand.d.ts",
    creates: { "chain.d.ts": 'export { aaUnboxed as viaChain } from "./barrel";\n' },
    apply: (text) => `${text}export * from "./chain";\n`,
  },
  { name: "exports: the signature behind a second binding changes", file: "derived.d.ts", apply: replace("export declare function unbox<T extends Shape>(box: Box<T>): T;", "export declare function unbox<T extends Shape>(box: Box<T>, strict?: boolean): T;") },
  { name: "exports: a type gets a second public name", file: "barrel.d.ts", apply: (text) => `${text}export { Shape as Form } from "./base";\n` },
  { name: "exports: that name is renamed", file: "barrel.d.ts", apply: replace("Shape as Form", "Shape as Figure") },
  { name: "exports: the declaration changes under it", file: "base.d.ts", apply: replace("export interface Shape {\n  id: string;\n}", "export interface Shape {\n  id: string;\n  tag?: number;\n}") },
  { name: "exports: an import is exported (import, then export)", file: "barrel.d.ts", apply: (text) => `import { Level } from "./base";\n${text}export { Level as Tier };\n` },
  { name: "exports: a declaration is exported only under an alias", file: "other.d.ts", apply: (text) => `${text}declare function secret(): void;\nexport { secret as revealed };\n` },
  { name: "exports: that alias is renamed", file: "other.d.ts", apply: replace("secret as revealed", "secret as shown") },
  // A name `package:js` cannot express as a path (HD-27): a route a root makes into `Root.se-cret`. The function
  // and its second binding both move to js_util under a root, and back; bare, nothing changes.
  {
    name: "exports: the alias becomes a quoted name that is not an identifier",
    file: "other.d.ts",
    apply: replace("secret as shown", 'secret as "se-cret"'),
    check: (dart, jsRoot) => {
      if (!jsRoot) return;
      expect(dart).toContain('callMethod<void>(_secret$object, "se-cret", [])');
      expect(dart).toContain('callMethod<void>(_JS$se_cret$object, "se-cret", [])');
      expect(dart).not.toContain(`@JS("${jsRoot}.se-cret")`);
    },
  },
  {
    name: "exports: the quoted name is an identifier again",
    file: "other.d.ts",
    apply: replace('secret as "se-cret"', "secret as shown"),
    check: (dart, jsRoot) => {
      expect(dart).not.toContain("se-cret");
      if (jsRoot) expect(dart).toContain(`@JS("${jsRoot}.shown")`);
    },
  },
  { name: "exports: a namespace re-export is added", file: "barrel.d.ts", apply: (text) => `${text}export * as inner from "./other";\n` },
  { name: "exports: the namespace re-export is removed", file: "barrel.d.ts", apply: replace('export * as inner from "./other";\n', "") },
  { name: "exports: the renamed re-export is removed", file: "barrel.d.ts", apply: replace('export { unbox as aaUnboxed } from "./derived";\n', "") },
  { name: "exports: the import-then-export is removed", file: "barrel.d.ts", apply: (text) => text.replace('import { Level } from "./base";\n', "").replace("export { Level as Tier };\n", "") },
  { name: "exports: a default export is added to an input", file: "other.d.ts", apply: (text) => `${text}export default function entry(): void;\n` },
  { name: "exports: the alias-only declaration is removed", file: "other.d.ts", apply: (text) => text.replace("declare function secret(): void;\n", "").replace("export { secret as shown };\n", "") },
];

describe("watch mode equals a cold compilation after every edit", () => {
  const roots: string[] = [];
  afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

  async function expectEquivalent(
    build: WatchBuild,
    files: string[],
    outDir: string,
    label: string,
    jsRoot?: string,
    target?: OutputTarget,
  ) {
    const options = { files, outDir, ...(jsRoot ? { jsRoot } : {}), ...(target ? { target } : {}) };
    const fresh = await new Transpiler(options).render();
    const freshProgram = (await new Transpiler(options).analyzeProgram()).program;
    const dart = (map: Map<string, { content: string }>) =>
      Object.fromEntries([...map].map(([path, file]) => [path, file.content]).sort());
    expect(dart(build.files), `${label}: Dart output`).toEqual(dart(fresh.files));
    expect(canonical(build.program.symbols), `${label}: linked IR`).toBe(canonical(freshProgram.symbols));
    expect(canonical(reportView(build.analysis.link)), `${label}: link report`).toBe(
      canonical(reportView(fresh.analysis.link)),
    );
    // The export graph's product: the same routes and public names either way.
    expect(canonical(build.program.moduleExports), `${label}: export graph`).toBe(
      canonical(freshProgram.moduleExports),
    );
    const diagnostics = (map: Map<string, { diagnostics: unknown[] }>) =>
      Object.fromEntries([...map].map(([path, file]) => [path, file.diagnostics]).sort());
    expect(diagnostics(build.files), `${label}: backend diagnostics`).toEqual(diagnostics(fresh.files));
    expect(build.analysis.generation, `${label}: generation diagnostics`).toEqual(fresh.analysis.generation);
  }

  /**
   * The scripted edit sequence for an output target. The `check`s spell package:js output, so they run
   * for it alone; the js_interop backend is held to equality with its own cold build (D-06).
   */
  async function runScriptedEdits(target?: OutputTarget) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-"));
    roots.push(root);
    cpSync(FIXTURE, root, { recursive: true });
    const files = INPUTS.map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, ...(target ? { target } : {}) });

    await expectEquivalent(await session.build(), files, outDir, "initial build", undefined, target);
    for (const edit of EDITS) {
      for (const [name, content] of Object.entries(edit.creates ?? {})) {
        writeFileSync(join(root, name), content);
      }
      const path = join(root, edit.file);
      expect(existsSync(path), edit.name).toBe(true);
      writeFileSync(path, edit.apply(readFileSync(path, "utf8")));
      const build = await session.build([path, ...Object.keys(edit.creates ?? {}).map((name) => join(root, name))]);
      await expectEquivalent(build, files, outDir, edit.name, undefined, target);
      if (target !== "js_interop") edit.check?.([...build.files.values()].map((file) => file.content).join("\n"));
    }
  }

  test("the scripted edit sequence", () => runScriptedEdits(), timeout(120_000));

  test("the scripted edit sequence, dart:js_interop output", () => runScriptedEdits("js_interop"), timeout(120_000));

  async function runExportEdits(jsRoot: string | undefined, target?: OutputTarget) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-exports-"));
    roots.push(root);
    cpSync(FIXTURE, root, { recursive: true });
    const files = INPUTS.map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, ...(jsRoot ? { jsRoot } : {}), ...(target ? { target } : {}) });
    await expectEquivalent(await session.build(), files, outDir, "initial build", jsRoot, target);
    for (const edit of EXPORT_EDITS) {
      for (const [name, content] of Object.entries(edit.creates ?? {})) writeFileSync(join(root, name), content);
      const path = join(root, edit.file);
      writeFileSync(path, edit.apply(readFileSync(path, "utf8")));
      const changed = [path, ...Object.keys(edit.creates ?? {}).map((name) => join(root, name))];
      const build = await session.build(changed);
      await expectEquivalent(build, files, outDir, edit.name, jsRoot, target);
      if (target !== "js_interop") edit.check?.([...build.files.values()].map((file) => file.content).join("\n"), jsRoot);
    }
  }

  /**
   * Libraries named with characters a URI or a Dart string treats specially (HG-5, `CA-11`, `DAR-014`): the
   * imports one library writes for another are spelled from its file name, so an edit to that file must
   * re-render, and re-spell, exactly what a cold build does.
   */
  test("edits to files named with a quote, a dollar, a hash, a percent, a space and a non-ASCII letter", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-names-"));
    roots.push(root);
    const names = [
      { file: "it's.d.ts", type: "Quote" },
      { file: "cost$x.d.ts", type: "Cost" },
      { file: "a#b.d.ts", type: "Hash" },
      { file: "a%41b.d.ts", type: "Percent" },
      { file: "a b.d.ts", type: "Space" },
      { file: "\u00fc.d.ts", type: "Umlaut" },
    ];
    for (const { file, type } of names) writeFileSync(join(root, file), `export interface ${type} {\n  value: number;\n}\n`);
    writeFileSync(
      join(root, "main.d.ts"),
      [
        ...names.map(({ file, type }) => `import { ${type} } from "./${file.replace(/\.d\.ts$/, "")}";`),
        ...names.map(({ type }) => `export declare function use${type}(x: ${type}): ${type};`),
        "",
      ].join("\n"),
    );
    const files = [...names.map(({ file }) => file), "main.d.ts"].map((file) => join(root, file));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir });
    const edit = async (label: string, file: string, apply: (text: string) => string) => {
      const path = join(root, file);
      writeFileSync(path, apply(readFileSync(path, "utf8")));
      const build = await session.build([path]);
      await expectEquivalent(build, files, outDir, label);
      return build;
    };

    const initial = await session.build();
    await expectEquivalent(initial, files, outDir, "initial build");
    const mainOf = (build: WatchBuild) => [...build.files].find(([path]) => path.endsWith("main.dart"))![1].content;
    expect(mainOf(initial)).toContain("import 'a%23b.dart' show Hash;");
    expect(mainOf(initial)).toContain("import 'it\\'s.dart' show Quote;");
    expect(mainOf(initial)).toContain("import 'cost\\$x.dart' show Cost;");
    expect(mainOf(initial)).toContain("import 'a%2541b.dart' show Percent;");
    expect(mainOf(initial)).toContain("import 'a%20b.dart' show Space;");
    expect(mainOf(initial)).toContain("import '%C3%BC.dart' show Umlaut;");

    const grown = await edit("a member is added to the file named with a hash", "a#b.d.ts", replace("  value: number;\n", "  value: number;\n  extra: string;\n"));
    expect([...grown.files].find(([path]) => path.endsWith("a#b.dart"))![1].content).toContain("String get extra");
    await edit("the file named with a quote is rewritten", "it's.d.ts", (text) => `${text}export declare function more(): Quote;\n`);
    await edit("the file named with a dollar gains an import of the file named with a space", "cost$x.d.ts", (text) => `import { Space } from "./a b";\n${text}export declare function link(x: Space): Cost;\n`);
    const linked = await edit("main imports a name the hash file now exports", "main.d.ts", (text) => `${text}export declare function twice(x: Hash, y: Hash): void;\n`);
    expect(mainOf(linked)).toContain("external void twice(Hash x, Hash y);");
    await edit("the file named with a percent loses its member", "a%41b.d.ts", replace("  value: number;\n", ""));
  }, timeout(120_000));

  test("export-list edits, with a root", async () => {
    await runExportEdits("Root");
  }, timeout(120_000));

  test("export-list edits, without a root", async () => {
    await runExportEdits(undefined);
  }, timeout(120_000));

  test("export-list edits, dart:js_interop output, with a root", async () => {
    await runExportEdits("Root", "js_interop");
  }, timeout(120_000));

  test("export-list edits, dart:js_interop output, without a root", async () => {
    await runExportEdits(undefined, "js_interop");
  }, timeout(120_000));

  /**
   * Global declarations merged across files (HD-06): the owner is the first
   * declaring file in the run's file order, so a part added, a member changed
   * or an owner removed moves what every other file emits. The session names
   * its inputs by glob so the edits can add and delete whole files.
   */
  test("global merge edits: parts added, owners removed, members changed", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-globals-"));
    roots.push(root);
    cpSync(GLOBALS_FIXTURE, root, { recursive: true });
    const files = [join(root, "*.d.ts")];
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir });

    const write = (name: string, text: string) => writeFileSync(join(root, name), text);
    const edit = (name: string, apply: (text: string) => string) =>
      write(name, apply(readFileSync(join(root, name), "utf8")));
    const remove = (name: string) => unlinkSync(join(root, name));
    const settingsOf = (member: string) => replace("interface Settings {\n", `interface Settings {\n  ${member}\n`);

    const edits: { name: string; run: () => void; touched: string[] }[] = [
      {
        name: "a third part is added (sorts last)",
        run: () => write("z_extra.d.ts", "interface Settings {\n  extra: boolean;\n}\ndeclare function useExtra(s: Settings): void;\n"),
        touched: ["z_extra.d.ts"],
      },
      { name: "a member is added to a non-owner part", run: () => edit("b.d.ts", settingsOf("y: string;")), touched: ["b.d.ts"] },
      { name: "a member is added to the owner part", run: () => edit("a.d.ts", settingsOf("age: number;")), touched: ["a.d.ts"] },
      {
        name: "a part is added that sorts first (ownership moves to it)",
        run: () => write("0_first.d.ts", "interface Settings {\n  first: number;\n}\ndeclare var marker: number;\n"),
        touched: ["0_first.d.ts"],
      },
      {
        name: "the owner's part is removed (ownership moves on)",
        run: () => edit("0_first.d.ts", replace("interface Settings {\n  first: number;\n}\n", "")),
        touched: ["0_first.d.ts"],
      },
      { name: "the owner file is deleted", run: () => remove("a.d.ts"), touched: ["a.d.ts"] },
      {
        name: "the owner file is restored",
        run: () =>
          write(
            "a.d.ts",
            "interface Settings {\n  theme: string;\n}\ndeclare function configure(s: Settings): void;\ndeclare namespace NS {\n  interface Opt {\n    a: number;\n  }\n}\n",
          ),
        touched: ["a.d.ts"],
      },
      {
        name: "the declare global part changes",
        run: () => edit("m.d.ts", replace("    locale: string;\n", "    locale: string;\n    region?: string;\n")),
        touched: ["m.d.ts"],
      },
      {
        name: "the module stops declaring a global",
        run: () => edit("m.d.ts", replace(/declare global \{[\s\S]*?\n\}\n/, "")),
        touched: ["m.d.ts"],
      },
      {
        name: "the module declares it again",
        run: () => edit("m.d.ts", (text) => `${text}declare global {\n  interface Settings {\n    locale: string;\n  }\n}\n`),
        touched: ["m.d.ts"],
      },
      {
        name: "a same-named value in another file joins the symbol",
        run: () => write("v.d.ts", "declare var Settings: { defaults(): Settings; LEVEL: number };\n"),
        touched: ["v.d.ts"],
      },
      { name: "that value is deleted", run: () => remove("v.d.ts"), touched: ["v.d.ts"] },
      {
        name: "an overload is added in a third file",
        run: () => edit("z_extra.d.ts", (text) => `${text}declare function configure(s: Settings, n: number, m: number): void;\n`),
        touched: ["z_extra.d.ts"],
      },
      {
        name: "an ordinary module changes",
        run: () => edit("plain.d.ts", replace("export declare function plain", "export declare function other(): void;\nexport declare function plain")),
        touched: ["plain.d.ts"],
      },
      { name: "identical rewrite of the owner", run: () => edit("a.d.ts", (text) => text), touched: ["a.d.ts"] },
    ];

    await expectEquivalent(await session.build(), files, outDir, "initial build");
    for (const step of edits) {
      step.run();
      const build = await session.build(step.touched.map((name) => join(root, name)));
      await expectEquivalent(build, files, outDir, step.name);
    }
  }, timeout(120_000));

  /**
   * Augmentations of lib types the backend lowers to Dart SDK types (HD-23) and
   * identical redeclarations of one global (HD-06). Both change what *other*
   * files emit: a module's `Array<string>` is the lib's reference until a script
   * file augments `Array`, then the project's, and the owner of a repeated
   * `declare var` is whichever file sorts first.
   */
  test("lib-type augmentation, identical redeclaration and cross-file companion edits", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-augment-"));
    roots.push(root);
    cpSync(GLOBALS_FIXTURE, root, { recursive: true });
    const files = [join(root, "*.d.ts")];
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir });

    const write = (name: string, text: string) => writeFileSync(join(root, name), text);
    const edit = (name: string, apply: (text: string) => string) =>
      write(name, apply(readFileSync(join(root, name), "utf8")));
    const remove = (name: string) => unlinkSync(join(root, name));

    const edits: { name: string; run: () => void; touched: string[] }[] = [
      {
        name: "a module starts using Array<string> (no augmentation yet)",
        run: () => edit("plain.d.ts", replace("  settings: Settings;\n", "  settings: Settings;\n  items: Array<string>;\n")),
        touched: ["plain.d.ts"],
      },
      {
        name: "a script file augments Array: an extension on List, the module's type stays List<String>",
        run: () => write("arr.d.ts", "interface Array<T> {\n  second(): T;\n}\ndeclare function useArr(a: Array<string>): string[];\n"),
        touched: ["arr.d.ts"],
      },
      {
        name: "a collection-typed member is added to the augmentation",
        run: () => edit("arr.d.ts", replace("  second(): T;\n", "  second(): T;\n  words(): string[];\n  grid: number[][];\n")),
        touched: ["arr.d.ts"],
      },
      {
        name: "a declare global block in a module augments Array too",
        run: () => edit("m.d.ts", (text) => `${text}declare global {\n  interface Array<T> {\n    third(): T;\n  }\n}\n`),
        touched: ["m.d.ts"],
      },
      {
        name: "a String augmentation is added",
        run: () => write("str.d.ts", "interface String {\n  shout(): string;\n}\ndeclare function describe(s: String): string;\n"),
        touched: ["str.d.ts"],
      },
      {
        name: "a Window interface and its value companion arrive in one file",
        run: () =>
          write(
            "win.d.ts",
            "interface Window {\n  prop: string;\n}\ndeclare var Window: {\n  prototype: Window;\n  new (): Window;\n  extra: number;\n};\n",
          ),
        touched: ["win.d.ts"],
      },
      {
        name: "the companion is removed: the interface alone is the extension",
        run: () => edit("win.d.ts", replace(/declare var Window: \{[\s\S]*?\};\n/, "")),
        touched: ["win.d.ts"],
      },
      {
        name: "the Array augmentation file is removed: Array<string> is the lib's reference again",
        run: () => remove("arr.d.ts"),
        touched: ["arr.d.ts"],
      },
      {
        name: "the declare global part is dropped too",
        run: () => edit("m.d.ts", replace(/declare global \{\n  interface Array<T> \{[\s\S]*?\n  \}\n\}\n/, "")),
        touched: ["m.d.ts"],
      },
      {
        name: "a declare var is written in one file",
        run: () => write("d1.d.ts", "declare var shared: number;\ndeclare function same(x: number): string;\n"),
        touched: ["d1.d.ts"],
      },
      {
        name: "the identical declarations appear in a second file: one binding, owned by the first",
        run: () => write("d2.d.ts", "declare var shared: number;\ndeclare function same(x: number): string;\ndeclare function user(): number;\n"),
        touched: ["d2.d.ts"],
      },
      {
        name: "a third file repeats only the function",
        run: () => write("d3.d.ts", "declare function same(x: number): string;\n"),
        touched: ["d3.d.ts"],
      },
      {
        name: "the second file's variable stops being identical (a conflict stays visible)",
        run: () => edit("d2.d.ts", replace("declare var shared: number;", "declare var shared: string;")),
        touched: ["d2.d.ts"],
      },
      {
        name: "it is identical again",
        run: () => edit("d2.d.ts", replace("declare var shared: string;", "declare var shared: number;")),
        touched: ["d2.d.ts"],
      },
      {
        name: "the owner of the repeated declarations is deleted: the next file owns them",
        run: () => remove("d1.d.ts"),
        touched: ["d1.d.ts"],
      },
      {
        name: "an overload is added in the third file",
        run: () => edit("d3.d.ts", (text) => `${text}declare function same(x: string): string;\n`),
        touched: ["d3.d.ts"],
      },
      // An interface and its constructor-shaped value in different files are one
      // declaration; the companion file arriving or leaving changes the class the
      // other file emits, and whichever sorts first owns it.
      {
        name: "an interface is declared in a script file",
        run: () => write("ctr_a.d.ts", "interface Counter {\n  value: number;\n}\ndeclare function useCounter(c: Counter): void;\n"),
        touched: ["ctr_a.d.ts"],
      },
      {
        name: "its constructor-shaped value arrives in another file: one class, with the constructor and statics",
        run: () =>
          write(
            "ctr_b.d.ts",
            "declare var Counter: {\n  prototype: Counter;\n  new (start: number): Counter;\n  zero(): Counter;\n};\n",
          ),
        touched: ["ctr_b.d.ts"],
      },
      {
        name: "a static is added to the companion file",
        run: () => edit("ctr_b.d.ts", replace("  zero(): Counter;\n", "  zero(): Counter;\n  DEFAULT: number;\n")),
        touched: ["ctr_b.d.ts"],
      },
      { name: "the companion file is removed", run: () => remove("ctr_b.d.ts"), touched: ["ctr_b.d.ts"] },
      {
        name: "the companion comes back in a file that sorts first (ownership moves)",
        run: () =>
          write("0_ctr.d.ts", "declare var Counter: {\n  prototype: Counter;\n  new (start: number): Counter;\n  zero(): Counter;\n};\n"),
        touched: ["0_ctr.d.ts"],
      },
      { name: "that file is removed again", run: () => remove("0_ctr.d.ts"), touched: ["0_ctr.d.ts"] },
      {
        name: "the Window interface's value arrives in another file: still the one extension",
        run: () => write("win_value.d.ts", "declare var Window: {\n  prototype: Window;\n  new (): Window;\n  extra: number;\n};\n"),
        touched: ["win_value.d.ts"],
      },
      { name: "the Window value file is removed", run: () => remove("win_value.d.ts"), touched: ["win_value.d.ts"] },
      { name: "identical rewrite of the owner", run: () => edit("d2.d.ts", (text) => text), touched: ["d2.d.ts"] },
    ];

    await expectEquivalent(await session.build(), files, outDir, "initial build");
    for (const step of edits) {
      step.run();
      const build = await session.build(step.touched.map((name) => join(root, name)));
      await expectEquivalent(build, files, outDir, step.name);
    }
  }, timeout(120_000));

  /**
   * The JavaScript Date is a `JSDate` in the shared support library (HD-24). A
   * library that starts or stops using it changes its own imports and exports
   * and nothing else, but whether the support file exists at all depends on
   * every library: it stays while any library uses a support name, and goes with
   * the last one. Edits add a Date use to a program that already uses support,
   * remove uses one by one, and remove the last (the single-library to
   * shared-support transition, which the file count decides, is not exercised).
   */
  test("support library edits: a Date use added to a program that already uses support, and the last one removed", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-date-"));
    roots.push(root);
    const files = [join(root, "*.d.ts")];
    const outDir = join(root, "out");
    const write = (name: string, text: string) => writeFileSync(join(root, name), text);
    const edit = (name: string, apply: (text: string) => string) =>
      write(name, apply(readFileSync(join(root, name), "utf8")));
    write("a.d.ts", "export declare function load(): Promise<string>;\n");
    write("b.d.ts", "export declare function plain(): number;\n");
    const session = new WatchSession({ files, outDir });

    // `support`: whether the shared support library exists after the edit.
    const edits: { name: string; run: () => void; touched: string[]; support: boolean }[] = [
      {
        name: "a Date use is added to a library of a program that already uses support (Promise)",
        run: () => edit("b.d.ts", (text) => `${text}export declare function when(): Date;\n`),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "the Promise use is removed: the support library stays for the Date use",
        run: () => write("a.d.ts", "export declare function load(): string;\n"),
        touched: ["a.d.ts"],
        support: true,
      },
      {
        name: "a second library uses Date, nullable",
        run: () => edit("a.d.ts", (text) => `${text}export declare function maybe(): Date | null;\n`),
        touched: ["a.d.ts"],
        support: true,
      },
      {
        name: "the first library stops using Date: the second still does",
        run: () => write("b.d.ts", "export declare function plain(): number;\n"),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "the last Date use is removed: no library uses support, the support file goes",
        run: () => write("a.d.ts", "export declare function load(): string;\n"),
        touched: ["a.d.ts"],
        support: false,
      },
      {
        name: "a Date use comes back: the support file is back",
        run: () => edit("b.d.ts", (text) => `${text}export declare function when(): Date[];\n`),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "a script file augments Date: one extension on JSDate, imported from the support library",
        run: () => write("c.d.ts", "interface Date {\n  shifted(): Date;\n}\ndeclare function nextDay(d: Date): Date;\n"),
        touched: ["c.d.ts"],
        support: true,
      },
      {
        name: "a member is added to the augmentation",
        run: () => edit("c.d.ts", replace("  shifted(): Date;\n", "  shifted(): Date;\n  readonly epochDays: number;\n")),
        touched: ["c.d.ts"],
        support: true,
      },
      {
        name: "the Date use in the module is removed: the augmentation alone keeps the support file",
        run: () => write("b.d.ts", "export declare function plain(): number;\n"),
        touched: ["b.d.ts"],
        support: true,
      },
      {
        name: "the augmentation is removed: nothing uses support",
        run: () => write("c.d.ts", "declare function nextDay(d: number): number;\n"),
        touched: ["c.d.ts"],
        support: false,
      },
      {
        name: "a library declares its own JSDate while another uses Date",
        run: () => {
          write("c.d.ts", "export declare class JSDate { label: string }\nexport declare function mine(d: Date): JSDate;\n");
          edit("a.d.ts", (text) => `${text}export declare function stamp(): Date;\n`);
        },
        touched: ["c.d.ts", "a.d.ts"],
        support: true,
      },
      { name: "identical rewrite", run: () => edit("c.d.ts", (text) => text), touched: ["c.d.ts"], support: true },
    ];

    await expectEquivalent(await session.build(), files, outDir, "initial build");
    for (const step of edits) {
      step.run();
      const build = await session.build(step.touched.map((name) => join(root, name)));
      await expectEquivalent(build, files, outDir, step.name);
      const hasSupport = [...build.files.keys()].some((path) => path.endsWith("dart_bindgen_support.dart"));
      expect(hasSupport, `${step.name}: support library present`).toBe(step.support);
    }
  }, timeout(120_000));

  /** Edits real corpora, comparing every incremental build with a cold one. */
  async function runCorpus(source: string, inputs: string[], edits: Edit[]) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-corpus-"));
    roots.push(root);
    cpSync(resolve(source), root, { recursive: true });
    const files = inputs.map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, write: false });
    await session.build();
    for (const edit of edits) {
      const path = join(root, edit.file);
      writeFileSync(path, edit.apply(readFileSync(path, "utf8")));
      await expectEquivalent(await session.build([path]), files, outDir, edit.name);
    }
  }

  /**
   * HG-7: state a watch session keeps beyond one file. A global declared in a module file reaches files that never
   * import it (`CA-02`); a file an import could not find is created, then deleted (`DAR-016`); a program goes from
   * one emitted library to two and back, which moves shared support (`DAR-017`). Each step equals a cold build,
   * with a tsconfig and without.
   */
  interface StateStep {
    name: string;
    write?: Record<string, string>;
    remove?: string[];
    check?: (dart: string) => void;
  }
  async function runStateSteps(label: string, initial: Record<string, string>, inputs: string[], steps: StateStep[], tsconfig: boolean) {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-state-"));
    roots.push(root);
    for (const [name, content] of Object.entries(initial)) writeFileSync(join(root, name), content);
    const files = inputs.map((name) => join(root, name));
    const outDir = join(root, "out");
    let tsConfigFilePath: string | undefined;
    if (tsconfig) {
      tsConfigFilePath = join(root, "tsconfig.json");
      writeFileSync(tsConfigFilePath, JSON.stringify({ compilerOptions: { module: "esnext", moduleResolution: "bundler" } }));
    }
    const options = { files, outDir, ...(tsConfigFilePath ? { tsConfigFilePath } : {}) };
    const session = new WatchSession(options);
    const equivalent = async (build: WatchBuild, step: string) => {
      const fresh = await new Transpiler(options).render();
      const freshProgram = (await new Transpiler(options).analyzeProgram()).program;
      const dart = (map: Map<string, { content: string }>) =>
        Object.fromEntries([...map].map(([path, file]) => [path, file.content]).sort());
      const where = `${label}${tsconfig ? " (tsconfig)" : ""}: ${step}`;
      expect(dart(build.files), `${where}: Dart output`).toEqual(dart(fresh.files));
      expect(canonical(build.program.symbols), `${where}: linked IR`).toBe(canonical(freshProgram.symbols));
      expect(canonical(reportView(build.analysis.link)), `${where}: link report`).toBe(
        canonical(reportView(fresh.analysis.link)),
      );
      expect(build.analysis.generation, `${where}: generation diagnostics`).toEqual(fresh.analysis.generation);
    };
    await equivalent(await session.build(), "initial build");
    for (const step of steps) {
      for (const [name, content] of Object.entries(step.write ?? {})) writeFileSync(join(root, name), content);
      for (const name of step.remove ?? []) unlinkSync(join(root, name));
      const changed = [...Object.keys(step.write ?? {}), ...(step.remove ?? [])].map((name) => join(root, name));
      const build = await session.build(changed);
      await equivalent(build, step.name);
      step.check?.([...build.files.values()].map((file) => file.content).join("\n"));
    }
  }

  const GLOBAL = (body: string) => `export {};\ndeclare global {\n  interface Gfoo {\n${body}\n  }\n}\n`;
  const STATE_SCENARIOS: [string, Record<string, string>, string[], StateStep[]][] = [
    [
      "a module's global moves, is removed and comes back (CA-02)",
      { "a.d.ts": GLOBAL("    x: number;"), "b.d.ts": "export declare const g: Gfoo;\n", "c.d.ts": "export {};\n" },
      ["a.d.ts", "b.d.ts", "c.d.ts"],
      [
        { name: "moved to c", write: { "a.d.ts": "export {};\n", "c.d.ts": GLOBAL("    x: number;") } },
        { name: "removed", write: { "c.d.ts": "export {};\n" }, check: (dart) => expect(dart).toContain("typedef Gfoo = dynamic;") },
        { name: "back with another member", write: { "c.d.ts": GLOBAL("    y: string;") }, check: (dart) => expect(dart).toContain("import 'c.dart' show Gfoo;") },
        { name: "augmented from a second module", write: { "a.d.ts": GLOBAL("    z: boolean;") } },
      ],
    ],
    [
      "a missing import is created, used, and deleted (DAR-016)",
      { "a.d.ts": 'import { B } from "./b";\nexport declare const b: B;\n' },
      ["a.d.ts"],
      [
        { name: "b created", write: { "b.d.ts": "export interface B {\n  x: number;\n}\n" }, check: (dart) => expect(dart).toContain("import 'b.dart' show B;") },
        { name: "a edited", write: { "a.d.ts": 'import { B } from "./b";\nexport declare const b: B;\nexport declare const c: number;\n' } },
        { name: "b edited", write: { "b.d.ts": "export interface B {\n  x: string;\n}\n" } },
        { name: "b deleted", remove: ["b.d.ts"], check: (dart) => expect(dart).not.toContain("b.dart") },
        { name: "a edited after the deletion", write: { "a.d.ts": 'import { B } from "./b";\nexport declare const b: B;\n' } },
        { name: "b created again", write: { "b.d.ts": "export interface B {\n  y: number;\n}\n" } },
      ],
    ],
    [
      "one emitted library becomes two and back (DAR-017)",
      { "a.d.ts": "export declare const a: Promise<number>;\n", "b.d.ts": "export {};\n" },
      ["a.d.ts", "b.d.ts"],
      [
        {
          name: "b gets its first declaration",
          write: { "b.d.ts": "export declare function save(p: Promise<number>): void;\n" },
          check: (dart) => expect(dart).toContain("import 'dart_bindgen_support.dart' show Promise;"),
        },
        { name: "b is empty again", write: { "b.d.ts": "export {};\n" }, check: (dart) => expect(dart).not.toContain("dart_bindgen_support") },
      ],
    ],
    [
      "barrel and star re-exports propagate upstream surface edits (D-16)",
      {
        "leaf.d.ts": "export enum Mode { A = 1 }\n",
        "barrel.d.ts": 'export { Mode } from "./leaf";\n',
        "aliased.d.ts": 'import { Mode as Shade } from "./leaf";\nexport { Shade };\n',
        "star.d.ts": 'export * from "./leaf";\n',
        "use_barrel.d.ts": 'import { Mode } from "./barrel";\nexport declare function f(m: Mode): void;\n',
        "use_aliased.d.ts": 'import { Shade } from "./aliased";\nexport declare function h(s: Shade): void;\n',
        "use_star.d.ts": 'import { Mode } from "./star";\nexport declare function g(m: Mode): void;\n',
      },
      ["leaf.d.ts", "barrel.d.ts", "aliased.d.ts", "star.d.ts", "use_barrel.d.ts", "use_aliased.d.ts", "use_star.d.ts"],
      [
        {
          name: "enum switches from numeric to string through named, aliased and star barrels",
          write: { "leaf.d.ts": 'export enum Mode { A = "a" }\n' },
          check: (dart) => {
            expect(dart).toContain("external void f(String m);");
            expect(dart).toContain("external void g(String m);");
            expect(dart).toContain("external void h(String s);");
          },
        },
        {
          name: "enum switches back to numeric",
          write: { "leaf.d.ts": "export enum Mode { A = 1 }\n" },
          check: (dart) => {
            expect(dart).toContain("external void f(num m);");
            expect(dart).toContain("external void g(num m);");
            expect(dart).toContain("external void h(num s);");
          },
        },
      ],
    ],
  ];

  test.each(
    STATE_SCENARIOS.flatMap(([label, ...rest]) => [false, true].map((tsconfig) => [label, tsconfig, ...rest] as const)),
  )(
    "watch state: %s (tsconfig: %s)",
    async (label, tsconfig, initial, inputs, steps) => {
      await runStateSteps(label, initial, inputs, steps, tsconfig);
    },
    timeout(60_000),
  );

  test("Leaflet edit sequence", async () => {
    await runCorpus("def_files/leaflet", ["leaflet.d.ts", "geojson.d.ts"], [
      { name: "inheritance: member on the Layer base class", file: "leaflet.d.ts", apply: replace("export class Layer extends Evented {", "export class Layer extends Evented {\n    benchmarkMember?: number;") },
      { name: "merging: reopen LatLngLiteral", file: "leaflet.d.ts", apply: (text) => `${text}\nexport interface LatLngLiteral {\n    extra?: number;\n}\n` },
      { name: "overloads: delete the first latLng overload", file: "leaflet.d.ts", apply: replace("export function latLng(latitude: number, longitude: number, altitude?: number): LatLng;\n", "") },
      { name: "typeof: add a const and a typeof use", file: "leaflet.d.ts", apply: (text) => `${text}\nexport const ZOOM: 3;\nexport function zoom(): typeof ZOOM;\n` },
      { name: "typeof: change the const", file: "leaflet.d.ts", apply: replace("export const ZOOM: 3;", 'export const ZOOM: "far";') },
      { name: "inheritance across files: GeoJsonObject member", file: "geojson.d.ts", apply: replace("export interface GeoJsonObject {", "export interface GeoJsonObject {\n    extra?: string;") },
    ]);
  }, timeout(180_000));

  test("dart:js_interop 2-hop alias and barrel re-export edits (D-16, D-34)", async () => {
    const root = mkdtempSync(join(tmpdir(), "dartify-differential-jsi-alias-"));
    roots.push(root);
    const write = (name: string, content: string) => writeFileSync(join(root, name), content);
    write("a.d.ts", "export interface Foo { x: number; }\nexport type Id = string;\n");
    write("mid.d.ts", 'import { Id } from "./a";\nexport type Alias = Id;\n');
    write("barrel.d.ts", 'export { Id } from "./a";\n');
    write(
      "use.d.ts",
      'import { Alias } from "./mid";\nimport { Id } from "./barrel";\nexport declare function list(x?: Alias): Array<Alias>;\nexport declare function fromBarrel(y?: Id): Array<Id>;\n',
    );
    const files = ["a.d.ts", "mid.d.ts", "barrel.d.ts", "use.d.ts"].map((name) => join(root, name));
    const outDir = join(root, "out");
    const session = new WatchSession({ files, outDir, target: "js_interop" });

    await expectEquivalent(await session.build(), files, outDir, "initial build", undefined, "js_interop");
    write("a.d.ts", "export interface Foo { x: number; }\nexport type Id = Foo;\n");
    await expectEquivalent(await session.build([join(root, "a.d.ts")]), files, outDir, "primitive alias -> object", undefined, "js_interop");
    write("a.d.ts", "export interface Foo { x: number; }\nexport type Id = string | null;\n");
    await expectEquivalent(await session.build([join(root, "a.d.ts")]), files, outDir, "object alias -> nullable primitive", undefined, "js_interop");
  }, timeout(60_000));

  // ~15 s of cold three.js compilations: `pnpm test:incremental` and CI.
  test.skipIf(process.env.DARTIFY_INCREMENTAL !== "1")("three.js edit sequence", async () => {
    await runCorpus("def_files/three", ["src/Three.Core.d.ts"], [
      { name: "members: Vector3", file: "src/math/Vector3.d.ts", apply: replace("export class Vector3 {", "export class Vector3 {\n    benchmarkMember: number;") },
      { name: "inheritance: the Object3D root", file: "src/core/Object3D.d.ts", apply: replace("    name: string;\n", "    name: string;\n    benchmarkRootMember?: boolean;\n") },
      { name: "typeof: NearestFilter's literal", file: "src/constants.d.ts", apply: replace("export const NearestFilter: 1003;", "export const NearestFilter: 1004;") },
      { name: "re-exports: drop one from the barrel", file: "src/Three.Core.d.ts", apply: replace('export * from "./animation/AnimationAction.js";\n', "") },
    ]);
  }, timeout(300_000));
});

