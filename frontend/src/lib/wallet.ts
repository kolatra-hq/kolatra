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

/** CIP-30 wallets detected in the browser (any Mesh-supported wallet). */
export async function listInstalledWallets(): Promise<InstalledWallet[]> {
  const wallets = await BrowserWallet.getAvailableWallets();
  return sortWalletsForPicker(
    wallets.map((w) => ({
      id: w.id,
      name: w.name,
      icon: w.icon,
      recommended: isRecommendedWallet(w.id),
    })),
  );
}

/** Enable a CIP-30 wallet by Mesh id (e.g. `lace`, `eternl`). */
export async function connectWallet(
  walletId: string,
): Promise<BrowserWalletType> {
  return BrowserWallet.enable(walletId);
}
