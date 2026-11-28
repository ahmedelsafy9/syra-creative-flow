import { defineConfig } from "vitest/config";

// Live integration tests against the real SYRA Studio on this PC (and, when asked, paid providers).
// They are never part of `npm test`. See test/live/*.live.test.ts for what each one does.
export default defineConfig({
  test: {
    include: ["test/live/**/*.live.test.ts"],
    testTimeout: 15 * 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
