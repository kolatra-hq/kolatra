import { BlockfrostProvider } from "@meshsdk/core";

import type { AppConfig } from "../config";
import {
  normalizeFetchUtxosArgs,
  rewriteMalformedTxsOutRefGet,
} from "./resolve-loan-utxo";

/**
 * Patch Mesh BlockfrostProvider so malformed outref lookups never hit
 * `GET /txs/{hash}:{index}` (not a Blockfrost route; 400/404). Rewrite to
 * `txs/{hash}/utxos`, and split `fetchUTxOs("hash:index")` into hash + index.
 */
export function hardenBlockfrostProvider(
  provider: BlockfrostProvider,
): BlockfrostProvider {
  const originalGet = provider.get.bind(provider);
  const originalFetchUTxOs = provider.fetchUTxOs.bind(provider);

  provider.get = (async (url: string) => {
    const rewritten = rewriteMalformedTxsOutRefGet(url);
    return originalGet(rewritten ?? url);
  }) as BlockfrostProvider["get"];

  provider.fetchUTxOs = (async (hash: string, index?: number) => {
    const normalized = normalizeFetchUtxosArgs(hash, index);
    return originalFetchUTxOs(normalized.hash, normalized.index);
  }) as BlockfrostProvider["fetchUTxOs"];

  return provider;
}

/** Blockfrost (or Blockfrost-compatible) provider from public Vite env. */
export function createProvider(config: AppConfig): BlockfrostProvider {
  const provider = config.blockfrostApiUrl
    ? new BlockfrostProvider(config.blockfrostApiUrl)
    : new BlockfrostProvider(config.blockfrostProjectId);
  return hardenBlockfrostProvider(provider);
}
