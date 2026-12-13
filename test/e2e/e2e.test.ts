/**
 * End-to-end gate: generated bindings used by real Dart programs against the
 * real JavaScript libraries. Opt-in (needs a Dart SDK and pub.dev):
 *
 *   pnpm test:e2e
 *
 * For each library: generate its bindings with dartify, compile
 * `test/e2e/<lib>/main.dart` with dart2js, run it under Node after
 * `setup.cjs` installs the library the way a browser page would (a global),
 * and compare stdout with `main.expected` — which `expected.cjs` computes by
 * calling the same JavaScript API directly, so the oracle never depends on
 * dartify. The suite runs `expected.cjs` too and requires it to print
 * `main.expected` exactly (`CA-28`), so a stale committed file, or a library
 * upgrade that changes the answers, fails here and not silently.
 *
 * The same programs run against the `dart:js_interop` output (`--target js_interop`, D-34):
 * `test/e2e/<lib>/js_interop/main.dart` makes the same calls in that form and must print the same
 * `main.expected`.
 */
import { execFileSync } from "child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { OutputTarget } from "../../src/engine/emitter/targets";
import { WEB_PACKAGE_VERSION } from "../../src/engine/emitter/jsinterop/webTypes";

const ENABLED = process.env.DARTIFY_E2E === "1";

const LIBRARIES: Record<string, { files: string[]; jsRoot?: string }> = {
  h3: { files: ["def_files/h3/h3.d.ts"] },
  // three's typings are ES modules without `export as namespace`; its classic
  // build is the global `THREE`.
  three: { files: ["def_files/three/src/Three.Core.d.ts"], jsRoot: "THREE" },
  leaflet: { files: ["def_files/leaflet/leaflet.d.ts", "def_files/leaflet/geojson.d.ts"] },
};

function run(command: string, args: string[], cwd: string): string {
  return execFileSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

/** Each target's package: its dependency and where its programs live under `test/e2e/<lib>/`. */
const TARGETS: { target: OutputTarget; label: string; sdk: string; dependency: string; program: string }[] = [
  { target: "package:js", label: "package:js", sdk: ">=3.0.0 <4.0.0", dependency: "js: ^0.6.7", program: "main.dart" },
  // Extension types need Dart 3.3; package:web 1.1 needs 3.4.
  { target: "js_interop", label: "dart:js_interop", sdk: ">=3.4.0 <4.0.0", dependency: `web: ${WEB_PACKAGE_VERSION}`, program: "js_interop/main.dart" },
];

describe.skipIf(!ENABLED).each(TARGETS)("end to end against the real libraries, $label output", ({ target, sdk, dependency, program }) => {
  let root = "";

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "dartify-e2e-"));
    writeFileSync(
      join(root, "pubspec.yaml"),
      `name: e2e\nenvironment:\n  sdk: "${sdk}"\ndependencies:\n  ${dependency}\n`,
    );
    run("dart", ["pub", "get"], root);
    for (const [name, library] of Object.entries(LIBRARIES)) {
      await new Transpiler({
        files: library.files.map((file) => resolve(file)),
        outDir: join(root, "lib", name),
        target,
        ...(library.jsRoot ? { jsRoot: library.jsRoot } : {}),
      }).transpile();
    }
  }, 600_000);

  afterAll(() => {
    if (root) rmSync(root, { recursive: true, force: true });
  });

  for (const name of Object.keys(LIBRARIES)) {
    test(`${name}: dart2js program output equals the library's own answers`, () => {
      const dir = join(root, "e2e", name);
      mkdirSync(dir, { recursive: true });
      copyFileSync(resolve(`test/e2e/${name}/${program}`), join(dir, "main.dart"));
      run("dart", ["compile", "js", "-O1", "-o", join(dir, "out.js"), join(dir, "main.dart")], root);
      // dart2js output reads `self`; Node scripts resolve packages from the repo.
      writeFileSync(
        join(dir, "run.cjs"),
        [
          "globalThis.self = globalThis;",
          `require(${JSON.stringify(resolve(`test/e2e/${name}/setup.cjs`))});`,
          `require(${JSON.stringify(join(dir, "out.js"))});`,
        ].join("\n"),
      );
      const expected = readFileSync(resolve(`test/e2e/${name}/main.expected`), "utf8");
      // The oracle itself, against the installed library: it must still print the committed answers.
      const oracle = run("node", [resolve(`test/e2e/${name}/expected.cjs`)], resolve("."));
      expect(oracle, `${name}: expected.cjs against main.expected`).toBe(expected);
      const stdout = run("node", [join(dir, "run.cjs")], resolve("."));
      expect(stdout, `${name}: the Dart program against main.expected`).toBe(expected);
    }, 300_000);
  }
});
