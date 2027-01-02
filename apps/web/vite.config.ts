import { fileURLToPath } from "node:url";
import { cloudflare } from "@cloudflare/vite-plugin";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig } from "vite";

const target = process.env.TARGET;
if (target !== "workers" && target !== "node") {
  throw new Error('Set TARGET to "workers" or "node", for example: TARGET=node pnpm build');
}

const platformRuntime = fileURLToPath(
  new URL(`./src/server/platform/${target}.ts`, import.meta.url),
);

export default defineConfig({
  server: { port: 3000 },
  resolve: {
    tsconfigPaths: true,
    alias: { "tessera:platform-runtime": platformRuntime },
  },
  plugins:
    target === "workers"
      ? [cloudflare({ viteEnvironment: { name: "ssr" } }), tanstackStart(), viteReact()]
      : [tanstackStart(), nitro({ plugins: ["./src/server/platform/node-start.ts"] }), viteReact()],
});
