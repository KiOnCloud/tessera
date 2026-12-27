import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "~": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: {
    name: "smoke",
    root: fileURLToPath(new URL(".", import.meta.url)),
    include: ["src/**/*.smoke.test.ts"],
    testTimeout: 180_000,
    provide: {
      claudeKey: process.env.ANTHROPIC_API_KEY ?? "",
      claudeModel: process.env.AI_MODEL ?? "claude-sonnet-5-6",
    },
  },
});
