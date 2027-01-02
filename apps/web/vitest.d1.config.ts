import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      miniflare: {
        compatibilityDate: "2026-12-01",
        d1Databases: ["DB"],
        r2Buckets: ["FILES"],
        bindings: { TEST_MIGRATIONS: await readD1Migrations(fromHere("./drizzle")) },
      },
    })),
  ],
  resolve: {
    alias: {
      "~": fromHere("./src"),
      "tessera:test-db": fromHere("./test/d1-db.ts"),
    },
  },
  test: {
    name: "integration-d1",
    include: ["src/**/*.integration.test.ts"],
  },
});
