import {
  BrowserWallet,
  type BrowserWallet as BrowserWalletType,
} from "@meshsdk/core";

import type { CardanoNetwork } from "../config";

export type InstalledWallet = {
  id: string;
  name: string;
  icon: string;
  /** Lace and Eternl are recommended for preprod support. */
  recommended: boolean;
};

/** Recommended CIP-30 wallets (preprod support). Lace is listed first in the picker. */
export const RECOMMENDED_WALLET_IDS = ["lace", "eternl"] as const;

/** Poll window.cardano after load — extensions inject asynchronously. */
export const WALLET_POLL_INTERVAL_MS = 300;
export const WALLET_POLL_DURATION_MS = 3_000;

export function isRecommendedWallet(walletId: string): boolean {
  return (RECOMMENDED_WALLET_IDS as readonly string[]).includes(walletId);
}

/** CIP-30 `getNetworkId`: 0 = testnet (preview/preprod), 1 = mainnet. */
export function expectedWalletNetworkId(network: CardanoNetwork): 0 | 1 {
  return network === "mainnet" ? 1 : 0;
}

export function isWalletNetworkCompatible(
  walletNetworkId: number,
  network: CardanoNetwork,
): boolean {
  return walletNetworkId === expectedWalletNetworkId(network);
}

/** Banner copy when the connected wallet is on the wrong network. */
export function walletNetworkMismatchMessage(network: CardanoNetwork): string {
  if (network === "preprod") return "Switch your wallet to Preprod";
  if (network === "preview") return "Switch your wallet to Preview";
  return "Switch your wallet to Mainnet";
}

/** Lace first, then Eternl, then other CIP-30 wallets alphabetically. */
export function sortWalletsForPicker(
  wallets: InstalledWallet[],
): InstalledWallet[] {
  const rank = (id: string): number => {
    const index = (RECOMMENDED_WALLET_IDS as readonly string[]).indexOf(id);
    return index === -1 ? RECOMMENDED_WALLET_IDS.length : index;
  };
  return [...wallets].sort((a, b) => {
    const byRank = rank(a.id) - rank(b.id);
    if (byRank !== 0) return byRank;
    return a.name.localeCompare(b.name);
  });
}

/** Keep first occurrence of each wallet id. */
export function dedupeWalletsById(
  wallets: InstalledWallet[],
): InstalledWallet[] {
  const seen = new Map<string, InstalledWallet>();
  for (const w of wallets) {
    if (!seen.has(w.id)) seen.set(w.id, w);
  }
  return [...seen.values()];
}

/** CIP-30 wallets detected in the browser (any Mesh-supported wallet). */
export async function listInstalledWallets(): Promise<InstalledWallet[]> {
  const wallets = await BrowserWallet.getAvailableWallets();
  return sortWalletsForPicker(
    dedupeWalletsById(
      wallets.map((w) => ({
        id: w.id,
        name: w.name,
        icon: w.icon,
        recommended: isRecommendedWallet(w.id),
      })),
    ),
  );
}

/**
 * Unwrap Mesh's enable() wrapper. Mesh does
 * `JSON.stringify(error)` which becomes "{}" for Error instances, hiding
 * CIP-30 rejection text — recover a readable message when needed.
 */
export function unwrapEnableError(err: unknown, walletId: string): Error {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const emptyMesh = /during enable:\s*\{\}\s*\.?/i.test(raw);
  if (emptyMesh) {
    return new Error(
      `Could not connect to ${walletId}. Approve the request in the wallet, or unlock it and try again.`,
    );
  }
  // Mesh often embeds CIP-30 `{code, info}` via JSON.stringify
  const jsonMatch = raw.match(/during enable:\s*(\{.*\})\s*\.?$/i);
  if (jsonMatch?.[1]) {
    try {
      const parsed = JSON.parse(jsonMatch[1]) as {
        info?: string;
        message?: string;
        code?: number;
      };
      const info = (parsed.info || parsed.message || "").trim();
      if (info) return new Error(info);
      if (parsed.code !== undefined) {
        return new Error(`Wallet enable failed (code ${parsed.code}).`);
      }
    } catch {
      // fall through
    }
  }
  return err instanceof Error ? err : new Error(raw || `Could not connect to ${walletId}.`);
}

/** Enable a CIP-30 wallet by Mesh id (e.g. `lace`, `eternl`). */
export async function connectWallet(
  walletId: string,
): Promise<BrowserWalletType> {
  const cardano = (
    globalThis as unknown as {
      cardano?: Record<string, { enable?: () => Promise<unknown> }>;
    }
  ).cardano;
  if (!cardano?.[walletId]?.enable) {
    throw new Error(
      `Wallet "${walletId}" is not available. Unlock it and click Retry.`,
    );
  }
  try {
    return await BrowserWallet.enable(walletId);
  } catch (err) {
    throw unwrapEnableError(err, walletId);
  }
}
