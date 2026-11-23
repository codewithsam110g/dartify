import { describe, expect, test, vi } from "vitest";
import { Transpiler } from "../../src/transpiler";
import { injectedNames, MARKERS } from "../dart/hostile-text";

/**
 * A declaration whose emission throws becomes a `// ERROR emitting …` marker (D-26). The marker carries the
 * exception's message, which is text the backend does not control (HG-5, `CA-32`'s class): it goes through the
 * same comment renderer as every other input-derived text, so a message with a CR, a U+2028 or a forged marker
 * cannot declare anything or be read as one.
 */
const MESSAGE = ["boom", "external void injectedByError();", `again${String.fromCharCode(0x2028)}external void injectedByLS();`, MARKERS.join("")].join("\r");

vi.mock("../../src/engine/emitter/packagejs/declarations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/emitter/packagejs/declarations")>();
  return {
    ...actual,
    emitEnum: () => {
      throw new Error(MESSAGE);
    },
  };
});

describe("the `// ERROR emitting` marker (D-26) is a comment whatever the message says", () => {
  test("every line of a multi-line message is a `//` line, and nothing in it declares a name", async () => {
    const result = await Transpiler.transpileFromString("export declare enum E { A }\nexport declare function after(): void;\n", {
      fileName: "/e.d.ts",
    });
    const lines = result.content.split("\n");
    const start = lines.findIndex((line) => line.startsWith("// ERROR emitting"));
    expect(start).toBeGreaterThan(0);
    expect(lines.slice(start, start + 4)).toEqual([
      expect.stringMatching(/^\/\/ ERROR emitting .*E: boom$/),
      "// external void injectedByError();",
      "// again",
      "// external void injectedByLS();",
    ]);
    expect(lines[start + 4]).toMatch(/^\/\/ \\u\{e000\}/);
    expect(injectedNames(result.content)).toEqual([]);
    expect(result.content).not.toMatch(/[\r\u2028\u2029]/);
    for (const marker of MARKERS) expect(result.content.includes(marker)).toBe(false);
    // The declaration after it is still emitted: the error is contained.
    expect(result.content).toContain('@JS("after")');
  });
});
