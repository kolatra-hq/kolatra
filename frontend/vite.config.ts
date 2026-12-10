/// <reference types="vitest/config" />
import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, "");
  const projectId = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  const network = (env.BLOCKFROST_NETWORK ?? env.VITE_CARDANO_NETWORK ?? "preprod")
    .trim()
    .toLowerCase();
  const bfNetwork =
    network === "preview" || network === "preprod" || network === "mainnet"
      ? network
      : "preprod";

  return {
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
    // Local `npm run dev`: same-origin /api/blockfrost without Pages Functions.
    // Uses server-side BLOCKFROST_PROJECT_ID from .env.local (not VITE_).
    server: projectId
      ? {
          proxy: {
            "/api/blockfrost": {
              target: `https://cardano-${bfNetwork}.blockfrost.io/api/v0`,
              changeOrigin: true,
              rewrite: (p: string) => p.replace(/^\/api\/blockfrost/, ""),
              headers: { project_id: projectId },
            },
          },
        }
      : undefined,
    build: {
      outDir: "dist",
      sourcemap: true,
      commonjsOptions: {
        transformMixedEsModules: true,
      },
    },
    test: {
      environment: "jsdom",
      setupFiles: ["./src/test/setup.ts"],
      css: true,
      include: ["src/**/*.test.{ts,tsx}", "functions/**/*.test.ts"],
      alias: {
        "kolatra-off-chain": path.resolve(rootDir, "../off-chain/dist/index.js"),
      },
    },
  };
});
