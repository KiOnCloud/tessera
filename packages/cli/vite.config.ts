import { defineConfig } from "vite";

export default defineConfig({
  build: {
    ssr: "src/index.ts",
    outDir: "dist",
    target: "node24",
    minify: false,
    rollupOptions: {
      output: { entryFileNames: "tessera.mjs", banner: "#!/usr/bin/env node" },
    },
  },
  ssr: { noExternal: ["@tessera/core"] },
});
