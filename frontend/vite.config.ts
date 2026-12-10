/// <reference types="vitest/config" />
import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  define: {
    global: "globalThis",
  },
  resolve: {
    alias: {
      buffer: "buffer",
      crypto: "crypto-browserify",
      stream: "stream-browserify",
      process: "process/browser",
    },
    // Prefer the frontend's Mesh install over nested off-chain copies.
    dedupe: [
      "@meshsdk/core",
      "@meshsdk/core-cst",
      "@meshsdk/provider",
      "@meshsdk/common",
      "@meshsdk/wallet",
    ],
  },
  optimizeDeps: {
    include: [
      "@meshsdk/core",
      "kolatra-off-chain",
      "buffer",
      "crypto-browserify",
      "stream-browserify",
      "process",
    ],
    esbuildOptions: {
      define: {
        global: "globalThis",
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: true,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
    rollupOptions: {
      // Keep Mesh browser entry resolution stable under the file: off-chain link.
      plugins: [],
    },
  },
  test: {
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
    css: true,
    alias: {
      // Tests import library helpers; resolve to built dist when present.
      "kolatra-off-chain": path.resolve(rootDir, "../off-chain/dist/index.js"),
    },
  },
});
