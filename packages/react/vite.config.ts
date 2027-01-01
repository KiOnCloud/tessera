import { defineConfig } from "vite";

export default defineConfig({
  build: {
    target: "es2022",
    minify: false,
    lib: {
      entry: {
        index: "src/index.ts",
        server: "src/server.ts",
        "server-components": "src/server-components.ts",
      },
      formats: ["es"],
    },
    rollupOptions: {
      external: ["react"],
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "[name].js",
        banner: (chunk) => (chunk.name === "index" ? '"use client";' : ""),
      },
    },
  },
});
