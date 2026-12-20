import { defineConfig } from "vitest/config";

export default defineConfig({
  // Shared formatting and theme modules must load before Nuxt has generated its project references.
  tsconfig: "./tsconfig.json",
  test: {
    include: ["test/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // Each test file gets its own data dir (see test/helpers/env.ts), so files can run in parallel.
    pool: "forks",
  },
});
