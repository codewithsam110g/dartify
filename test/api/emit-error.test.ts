import { describe, expect, test, vi } from "vitest";
import { createMemoryFileSystem, generate } from "../../src/api/index";

/**
 * I-02: a declaration the backend fails on is contained as a `// ERROR
 * emitting` marker (D-26) and used to leave `errors` empty. The failure is
 * forced here by making one declaration's emission throw.
 */
vi.mock("../../src/engine/emitter/packagejs/declarations", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../../src/engine/emitter/packagejs/declarations")>();
  return {
    ...actual,
    emitVariable: (...args: Parameters<typeof actual.emitVariable>) => {
      if (args[0].ir.name === "boom") throw new Error("forced emit failure");
      return actual.emitVariable(...args);
    },
  };
});

describe("a forced emit error reaches diagnostics (I-02)", () => {
  test("EMIT_ERROR is a diagnostic beside the marker, and the rest of the file is intact", async () => {
    const result = await generate({
      fileSystem: createMemoryFileSystem({
        "/p/lib.d.ts": "export declare const boom: number;\nexport declare const fine: number;\n",
      }),
      inputs: ["/p/lib.d.ts"],
    });
    expect(result.ok).toBe(true);
    const [file] = result.files;
    expect(file.content).toContain("// ERROR emitting /p/lib.d.ts::boom: forced emit failure");
    expect(file.content).toContain("external num get fine;");
    expect(result.diagnostics).toEqual([
      {
        severity: "warning",
        phase: "emit",
        code: "EMIT_ERROR",
        message: "forced emit failure",
        file: "/p/lib.d.ts",
      },
    ]);
    expect(file.diagnostics).toEqual(result.diagnostics);
  });
});
