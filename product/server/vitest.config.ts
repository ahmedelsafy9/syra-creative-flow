import { defineConfig } from "vitest/config";

// `npm test`: everything that runs without SYRA Studio, Claude or a voice provider. Live tests: vitest.live.config.ts.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: ["test/live/**"],
    testTimeout: 30_000,
  },
});
