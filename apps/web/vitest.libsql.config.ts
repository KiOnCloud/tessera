import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromHere = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "~": fromHere("./src"),
      "tessera:test-db": fromHere("./test/libsql-db.ts"),
    },
  },
  test: {
    name: "integration-libsql",
    include: ["src/**/*.integration.test.ts"],
  },
});
