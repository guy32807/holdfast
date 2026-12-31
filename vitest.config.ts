import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    env: { LOG: "off", APP_SECRET: "a-secret-that-only-the-tests-use-0123456789" },
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: { include: ["src/modules/**", "src/platform/**"], thresholds: { lines: 90, branches: 80 } },
  },
});
