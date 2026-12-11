/// <reference types="vitest/config" />
import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { loadEnv, type Plugin } from "vite";
import { nodePolyfills } from "vite-plugin-node-polyfills";
import { defineConfig } from "vitest/config";

import { mergeEnvRecords, resolveProxy } from "./src/lib/dev-proxy-env";

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(rootDir, "..");
// Absolute shim paths so Rollup resolves injects from linked ../off-chain deps.
const polyfillShims = path.resolve(
  rootDir,
  "node_modules/vite-plugin-node-polyfills/shims",
);

/**
 * Make @harmoniclabs/cbor SubCborRef lazy: full globals inject from
 * vite-plugin-node-polyfills can reorder circular CJS init and otherwise throw
 * `Class extends value undefined` when SubCborRef extends CborString mid-load.
 */
function lazyHarmoniclabsSubCborRef(): Plugin {
  return {
    name: "kolatra-lazy-harmoniclabs-subcborref",
    enforce: "pre",
    transform(_code, id) {
      const normalized = id.replace(/\\/g, "/");
      if (!normalized.endsWith("@harmoniclabs/cbor/dist/SubCborRef.js")) {
        return null;
      }
      return {
        code: `"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.SubCborRef = void 0;
var uint8array_utils_1 = require("@harmoniclabs/uint8array-utils");
var __extends = (this && this.__extends) || (function () {
  var extendStatics = function (d, b) {
    extendStatics = Object.setPrototypeOf ||
      ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
      function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
    return extendStatics(d, b);
  };
  return function (d, b) {
    if (typeof b !== "function" && b !== null)
      throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
    extendStatics(d, b);
    function __() { this.constructor = d; }
    d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
  };
})();
var cached = null;
function build() {
  var CborString_1 = require("./CborString/index.js");
  if (typeof CborString_1.CborString !== "function") {
    throw new TypeError("CborString is not ready (circular init)");
  }
  return (function (_super) {
    __extends(SubCborRef, _super);
    function SubCborRef(_a) {
      var _bytes = _a._bytes, start = _a.start, end = _a.end;
      var _this = _super.call(this, _bytes) || this;
      _this._bytes = _bytes;
      _this.start = start;
      _this.end = end;
      return _this;
    }
    SubCborRef.prototype.toString = function () {
      return (0, uint8array_utils_1.toHex)(this.toBuffer());
    };
    SubCborRef.prototype.toBuffer = function () {
      return Uint8Array.prototype.slice.call(this._bytes, this.start, this.end);
    };
    SubCborRef.prototype.clone = function () {
      return new SubCborRef({ _bytes: this._bytes, start: this.start, end: this.end });
    };
    return SubCborRef;
  })(CborString_1.CborString);
}
Object.defineProperty(exports, "SubCborRef", {
  enumerable: true,
  configurable: true,
  get: function () {
    if (!cached) cached = build();
    return cached;
  },
});
`,
        map: null,
      };
    },
  };
}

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
    plugins: [
      react(),
      lazyHarmoniclabsSubCborRef(),
      // Full Node browser polyfills for Mesh / CSL / readable-stream / cardano-sdk.
      nodePolyfills({
        globals: {
          Buffer: true,
          global: true,
          process: true,
        },
        protocolImports: true,
      }),
    ],
    define: {
      ...viteDefines,
    },
    resolve: {
      alias: {
        "vite-plugin-node-polyfills/shims/buffer": path.join(
          polyfillShims,
          "buffer/dist/index.js",
        ),
        "vite-plugin-node-polyfills/shims/global": path.join(
          polyfillShims,
          "global/dist/index.js",
        ),
        "vite-plugin-node-polyfills/shims/process": path.join(
          polyfillShims,
          "process/dist/index.js",
        ),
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
      include: ["@meshsdk/core", "kolatra-off-chain"],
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
