/// <reference types="vitest/config" />
import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Local `/api/blockfrost` proxy target.
 * Prefer Demeter (cardano-init) when DEMETER_API_KEY is set; otherwise Blockfrost
 * project id. Keys stay server-side (never VITE_).
 */
function resolveProxy(env: Record<string, string>) {
  const networkRaw = (
    env.BLOCKFROST_NETWORK ??
    env.VITE_CARDANO_NETWORK ??
    "preprod"
  )
    .trim()
    .toLowerCase();
  const network =
    networkRaw === "preview" || networkRaw === "preprod" || networkRaw === "mainnet"
      ? networkRaw
      : "preprod";

  const demeterKey = (env.DEMETER_API_KEY ?? "").trim();
  if (demeterKey) {
    return {
      target: `https://${demeterKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`,
      headers: {} as Record<string, string>,
      kind: "demeter" as const,
    };
  }

  const projectId = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (projectId) {
    return {
      target: `https://cardano-${network}.blockfrost.io/api/v0`,
      headers: { project_id: projectId },
      kind: "blockfrost" as const,
    };
  }

  return null;
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, rootDir, "");
  const proxy = resolveProxy(env);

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
