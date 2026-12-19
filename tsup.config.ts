import { defineConfig } from "tsup";

// Three ESM entries (D-40): the CLI, the environment-agnostic library
// (`dart_bindgen`) and its Node companion (`dart_bindgen/node`). Declarations
// are emitted for the two library entries only.
export default defineConfig({
  entry: {
    cli: "src/cli.ts",
    index: "src/api/index.ts",
    node: "src/api/node.ts",
  },
  format: ["esm"],
  target: "node22",
  outDir: "dist",
  clean: true,
  splitting: true,
  dts: { entry: { index: "src/api/index.ts", node: "src/api/node.ts" } },
});
