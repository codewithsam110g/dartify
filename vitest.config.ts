// vitest.config.ts
import { defineConfig } from "vitest/config";
import tsconfigPaths from 'vite-tsconfig-paths';

export default defineConfig({
  plugins:[tsconfigPaths()],
  test: {
    // Enable snapshot testing
    resolveSnapshotPath: (testPath, snapExtension) => {
      // Organize snapshots in a dedicated folder.
      // Normalise separators first: on Windows testPath uses "\", so a literal
      // "/test/" replace silently no-ops and snapshots land beside the tests
      // instead of under __snapshots__ (X-05).
      const posixPath = testPath.split("\\").join("/");
      return (
        posixPath.replace("/test/", "/test/__snapshots__/") + snapExtension
      );
    },

    // Update snapshots with --update flag
    // Run: npm test -- --update or vitest --update

    // Parallel execution for faster testing. Vitest 4 removed `poolOptions`;
    // workers are parallel by default, so only the pool kind stays.
    pool: "threads",

    // Test timeout for large files (scaled under `pnpm test:coverage`, where v8
    // instrumentation runs several times slower on CI runners).
    testTimeout: 30000 * (Number(process.env.DARTIFY_TIMEOUT_SCALE ?? "1") || 1),

    // Coverage settings (optional)
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      include: ["src/**/*.ts"],
      exclude: ["**/*.d.ts"],
      reportsDirectory: "output/coverage",
    },

    // Global test setup
    globals: true,

    // File patterns
    include: ["test/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}"],
    exclude: ["node_modules", "dist", ".git", "def_files"],
  },
});
