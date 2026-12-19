import { spawnSync } from "child_process";
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import * as esbuild from "esbuild";
import { describe, expect, test } from "vitest";
import { createMemoryFileSystem, generate, linkPackage, type FileMap, type GenerateResult, type OutputTarget } from "../../src/api/index";
import { scratchDirectory } from "./fixtures";

/**
 * The core in a real browser (API1-9 c): the bundle of the `dart_bindgen`
 * entry, with no alias, shim or polyfill, runs in headless Chrome and gives
 * the output Node gives. Opt-in: `pnpm test:browser` (skipped where Chrome is
 * absent; CI runs it on GitHub's Ubuntu runners, where Chrome is installed).
 *
 * Chrome runs headless, with a throwaway profile directory, and exits by
 * itself after `--dump-dom`: the user's own browser and profile are never
 * touched.
 */

function findChrome(): string | undefined {
  const candidates = [
    process.env.DARTIFY_CHROME,
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  return candidates.find((path): path is string => Boolean(path) && existsSync(path!));
}

const chrome = process.env.DARTIFY_BROWSER === "1" ? findChrome() : undefined;

type BrowserCase = { name: string; files: FileMap; inputs: string[]; target: OutputTarget; link?: { name: string; files: FileMap }[] };

const read = (path: string) => readFileSync(resolve(path), "utf-8");
const GEOJSON = { "index.d.ts": read("node_modules/geojson-typings/index.d.ts"), "package.json": read("node_modules/geojson-typings/package.json") };

const CASES: BrowserCase[] = (["package:js", "js_interop"] as const).flatMap((target): BrowserCase[] => [
  { name: `h3 ${target}`, files: { "/h3.d.ts": read("def_files/h3/h3.d.ts") }, inputs: ["/h3.d.ts"], target },
  { name: `Leaflet ${target}`, files: { "/leaflet.d.ts": read("def_files/leaflet/leaflet.d.ts") }, inputs: ["/leaflet.d.ts"], target },
  {
    name: `Leaflet with linked geojson ${target}`,
    files: { "/leaflet.d.ts": read("def_files/leaflet/leaflet.d.ts") },
    inputs: ["/leaflet.d.ts"],
    target,
    link: [{ name: "@types/geojson", files: GEOJSON }],
  },
]);

async function inNode(item: BrowserCase): Promise<GenerateResult> {
  const fileSystem = createMemoryFileSystem(item.files);
  for (const link of item.link ?? []) linkPackage(fileSystem, link.name, link.files);
  return generate({ fileSystem, inputs: item.inputs, target: item.target });
}

describe.skipIf(!chrome)("headless Chrome", () => {
  test("generates what Node generates, prints nothing, and needs no shim", async () => {
    // No alias, inject, define or external: a Node built-in is a build error here.
    const bundle = await esbuild.build({
      entryPoints: [resolve("src/api/index.ts")],
      bundle: true,
      format: "iife",
      globalName: "DartBindgen",
      platform: "browser",
      target: "es2022",
      write: false,
      logLevel: "silent",
      tsconfig: resolve("tsconfig.json"),
    });
    const library = bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script");
    const page = [
      "<!doctype html><meta charset=utf-8><div id=out></div>",
      `<script>${library}</script>`,
      `<script>
        const CASES = ${JSON.stringify(CASES).replace(/</g, "\\u003c")};
        let printed = 0;
        for (const method of ["log", "info", "warn", "error", "debug"]) console[method] = () => { printed++; };
        (async () => {
          const results = [];
          for (const item of CASES) {
            const fileSystem = DartBindgen.createMemoryFileSystem(item.files);
            for (const link of item.link || []) DartBindgen.linkPackage(fileSystem, link.name, link.files);
            const started = performance.now();
            const result = await DartBindgen.generate({ fileSystem, inputs: item.inputs, target: item.target });
            results.push({ name: item.name, ms: Math.round(performance.now() - started), result });
          }
          const text = JSON.stringify({ printed, node: typeof process + typeof require, results });
          document.getElementById("out").setAttribute("data-result", btoa(unescape(encodeURIComponent(text))));
        })().catch((error) => document.getElementById("out").setAttribute("data-error", btoa(unescape(encodeURIComponent(String(error && error.stack || error))))));
      </script>`,
    ].join("\n");

    const directory = scratchDirectory("dart-bindgen-browser-");
    writeFileSync(join(directory, "page.html"), page);
    const run = spawnSync(
      chrome!,
      [
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        `--user-data-dir=${join(directory, "profile")}`,
        "--virtual-time-budget=240000",
        "--dump-dom",
        `file://${join(directory, "page.html")}`,
      ],
      { encoding: "utf-8", timeout: 280_000, maxBuffer: 512 * 1024 * 1024 },
    );
    const decode = (attribute: string) => {
      const match = run.stdout.match(new RegExp(`${attribute}="([^"]+)"`));
      return match ? Buffer.from(match[1], "base64").toString("utf-8") : undefined;
    };
    expect(decode("data-error"), run.stderr.slice(0, 2000)).toBeUndefined();
    const text = decode("data-result");
    expect(text, run.stdout.slice(0, 2000) + run.stderr.slice(0, 2000)).toBeDefined();

    const browser = JSON.parse(text!) as { printed: number; node: string; results: { name: string; ms: number; result: GenerateResult }[] };
    expect(browser.node, "Node globals in the page").toBe("undefinedundefined");
    expect(browser.printed).toBe(0);
    expect(browser.results.map((entry) => entry.name)).toEqual(CASES.map((item) => item.name));
    for (const [index, item] of CASES.entries()) {
      const expected = await inNode(item);
      expect(browser.results[index].result.files.length, item.name).toBeGreaterThan(0);
      expect(browser.results[index].result, item.name).toEqual(JSON.parse(JSON.stringify(expected)));
    }
    // Recorded for the report: how long each generation took in the browser.
    process.stdout.write(`\nbrowser timings (ms): ${browser.results.map((entry) => `${entry.name}=${entry.ms}`).join(", ")}\n`);
  }, 300_000);
});

// A run that asked for the browser tier in CI must not pass by skipping it.
test.runIf(process.env.DARTIFY_BROWSER === "1" && Boolean(process.env.CI))("Chrome is installed on the CI runner", () => {
  expect(chrome, "no Chrome found; set DARTIFY_CHROME").toBeDefined();
});
