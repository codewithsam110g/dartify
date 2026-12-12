import { describe, expect, test } from "vitest";
import { BROWSER_TYPES } from "../../src/engine/emitter/packagejs/browserTypes";
import { registryProgram } from "../../tools/browserTypes";

/** HD-10: the validator's program names every registry entry once, on the line it reports. */
describe("platform-type registry validator", () => {
  test("names every entry through its library prefix", () => {
    const { text, entries } = registryProgram();
    const lines = text.split("\n");
    const total = Object.values(BROWSER_TYPES).reduce((count, names) => count + Object.keys(names).length, 0);
    expect(entries).toHaveLength(total);
    for (const entry of entries) {
      expect(lines[entry.line - 1]).toMatch(new RegExp(`^l\\d+\\.${entry.dart}\\? _l\\d+_${entry.typescript};$`));
    }
    for (const library of Object.keys(BROWSER_TYPES)) expect(text).toContain(`import '${library}' as `);
    expect(text).not.toContain("dart:web_sql");
  });
});
