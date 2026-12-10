/// <reference types="vitest/config" />
import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

import { mergeEnvRecords, resolveProxy } from "./src/lib/dev-proxy-env";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(rootDir, "..");

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Root `.env.local` (judges) → frontend/.env.local → off-chain/.env (Jowy-LP).
  // loadEnv only reads a directory's `.env*`; merge so later layers win.
  const env = mergeEnvRecords(
    mergeEnvRecords(
      loadEnv(mode, repoRoot, ""),
      loadEnv(mode, rootDir, ""),
    ),
    loadEnv(mode, path.resolve(repoRoot, "off-chain"), ""),
  );
  const proxy = resolveProxy(env);

  // Ensure import.meta.env sees merged VITE_* (root .env.local + frontend/.env.local).
  const viteDefines = Object.fromEntries(
    Object.entries(env)
      .filter(([key, value]) => key.startsWith("VITE_") && value !== undefined)
      .map(([key, value]) => [`import.meta.env.${key}`, JSON.stringify(value)]),
  );

  return {
    // Prefer root `.env.local` for judges; frontend/.env* still merged above.
    envDir: repoRoot,
    plugins: [react()],
    define: {
      global: "globalThis",
      ...viteDefines,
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
    server: proxy
      ? {
          proxy: {
            "/api/blockfrost": {
              target: proxy.target,
              changeOrigin: true,
              rewrite: (p: string) => p.replace(/^\/api\/blockfrost/, ""),
              ...(Object.keys(proxy.headers).length > 0
                ? { headers: proxy.headers }
                : {}),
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
