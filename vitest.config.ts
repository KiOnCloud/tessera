import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "scripts",
          include: ["scripts/**/*.test.mjs"],
          exclude: ["scripts/lint-fixtures/**"],
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: "core",
          include: ["packages/core/src/**/*.test.ts"],
          testTimeout: 30_000,
        },
      },
      {
        test: {
          name: "cli",
          include: ["packages/cli/src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "react",
          include: ["packages/react/src/**/*.test.ts"],
        },
      },
      "apps/web/vitest.unit.config.ts",
      "apps/web/vitest.libsql.config.ts",
      "apps/web/vitest.d1.config.ts",
      "apps/status/vitest.config.ts",
    ],
  },
});
