import { BlockfrostProvider } from "@meshsdk/core";

import type { AppConfig } from "../config";

/** Blockfrost (or Blockfrost-compatible) provider from public Vite env. */
export function createProvider(config: AppConfig): BlockfrostProvider {
  if (config.blockfrostApiUrl) {
    return new BlockfrostProvider(config.blockfrostApiUrl);
  }
  return new BlockfrostProvider(config.blockfrostProjectId);
}
