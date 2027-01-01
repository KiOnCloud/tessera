import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    outDir: "../../apps/web/public/sdk",
    emptyOutDir: true,
    rollupOptions: {
      output: { banner: "/*! Tessera for web pages | MIT | github.com/KiOnCloud/tessera */" },
    },
    lib: {
      entry: "src/page.ts",
      formats: ["iife"],
      name: "Tessera",
      fileName: () => "tessera.js",
    },
  },
});
