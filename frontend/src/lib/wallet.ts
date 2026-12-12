import {
  BrowserWallet,
  type BrowserWallet as BrowserWalletType,
} from "@meshsdk/core";

import type { CardanoNetwork } from "../config";

export type InstalledWallet = {
  id: string;
  name: string;
  icon: string;
  /** Lace only — recommended and tested for preprod. */
  recommended: boolean;
};

/** Recommended CIP-30 wallets (hackathon organisers). Lace only. */
export const RECOMMENDED_WALLET_IDS = ["lace"] as const;

/** Poll window.cardano after load — extensions inject asynchronously. */
export const WALLET_POLL_INTERVAL_MS = 300;
export const WALLET_POLL_DURATION_MS = 3_000;

/** Exact copy when a mainnet wallet tries to join a preprod dApp. */
export const ERR_WALLET_ON_MAINNET_FOR_PREPROD =
  "This wallet is on Mainnet. Switch it to Preprod and connect again.";

export function isRecommendedWallet(walletId: string): boolean {
  return (RECOMMENDED_WALLET_IDS as readonly string[]).includes(walletId);
}

/** CIP-30 `getNetworkId`: 0 = testnet (preview/preprod), 1 = mainnet. */
export function expectedWalletNetworkId(network: CardanoNetwork): 0 | 1 {
  return network === "mainnet" ? 1 : 0;
}

/**
 * Infer network from a bech32 payment address prefix.
 * `addr1…` = mainnet; `addr_test1…` = testnet (preview/preprod).
 */
export function addressNetworkKind(
  address: string,
): "mainnet" | "testnet" | null {
  const a = address.trim().toLowerCase();
  if (a.startsWith("addr_test1")) return "testnet";
  if (a.startsWith("addr1")) return "mainnet";
  return null;
}

export function isWalletNetworkCompatible(
  walletNetworkId: number,
  network: CardanoNetwork,
): boolean {
  return walletNetworkId === expectedWalletNetworkId(network);
}

/**
 * Wallet-agnostic guard: CIP-30 network id AND bech32 prefix must match the
 * app network (identical for Lace, Eternl, or any CIP-30 wallet).
 */
export function assertWalletMatchesAppNetwork(
  appNetwork: CardanoNetwork,
  walletNetworkId: number,
  bech32Address: string,
): void {
  const prefix = addressNetworkKind(bech32Address);
  const expectId = expectedWalletNetworkId(appNetwork);
  const idOk = walletNetworkId === expectId;
  const prefixOk =
    prefix === null
      ? true
      : appNetwork === "mainnet"
        ? prefix === "mainnet"
        : prefix === "testnet";

  if (idOk && prefixOk) return;

  if (
    (appNetwork === "preprod" || appNetwork === "preview") &&
    (walletNetworkId === 1 || prefix === "mainnet")
  ) {
    if (appNetwork === "preprod") {
      throw new Error(ERR_WALLET_ON_MAINNET_FOR_PREPROD);
    }
    throw new Error(
      "This wallet is on Mainnet. Switch it to Preview and connect again.",
    );
  }

  if (
    appNetwork === "mainnet" &&
    (walletNetworkId === 0 || prefix === "testnet")
  ) {
    throw new Error(
      "This wallet is on a testnet. Switch it to Mainnet and connect again.",
    );
  }

  throw new Error(walletNetworkMismatchMessage(appNetwork));
}

/** Banner / reconnect copy when the wallet is on the wrong network. */
export function walletNetworkMismatchMessage(network: CardanoNetwork): string {
  if (network === "preprod") return ERR_WALLET_ON_MAINNET_FOR_PREPROD;
  if (network === "preview") {
    return "This wallet is on Mainnet. Switch it to Preview and connect again.";
  }
  return "This wallet is on a testnet. Switch it to Mainnet and connect again.";
}

/** Lace (recommended) first; all others alphabetical. */
export function sortWalletsForPicker(
  wallets: InstalledWallet[],
): InstalledWallet[] {
  return [...wallets].sort((a, b) => {
    const aRec = isRecommendedWallet(a.id) ? 0 : 1;
    const bRec = isRecommendedWallet(b.id) ? 0 : 1;
    if (aRec !== bRec) return aRec - bRec;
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
  return err instanceof Error
    ? err
    : new Error(raw || `Could not connect to ${walletId}.`);
}

/** localStorage key for the last successfully connected CIP-30 wallet id. */
export const REMEMBERED_WALLET_KEY = "kolatra.walletId";

type CardanoWalletApi = {
  enable?: () => Promise<unknown>;
  isEnabled?: () => Promise<boolean>;
};

function cardanoNamespace(): Record<string, CardanoWalletApi> | undefined {
  return (
    globalThis as unknown as {
      cardano?: Record<string, CardanoWalletApi>;
    }
  ).cardano;
}

export function readRememberedWalletId(
  storage: Pick<Storage, "getItem"> | null | undefined = typeof localStorage !==
  "undefined"
    ? localStorage
    : null,
): string | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(REMEMBERED_WALLET_KEY);
    const id = (raw ?? "").trim();
    return id || null;
  } catch {
    return null;
  }
}

export function writeRememberedWalletId(
  walletId: string,
  storage: Pick<Storage, "setItem"> | null | undefined = typeof localStorage !==
  "undefined"
    ? localStorage
    : null,
): void {
  if (!storage) return;
  const id = walletId.trim();
  if (!id) return;
  try {
    storage.setItem(REMEMBERED_WALLET_KEY, id);
  } catch {
    // Private mode / quota — silent reconnect simply will not run.
  }
}

export function clearRememberedWalletId(
  storage: Pick<Storage, "removeItem"> | null | undefined = typeof localStorage !==
  "undefined"
    ? localStorage
    : null,
): void {
  if (!storage) return;
  try {
    storage.removeItem(REMEMBERED_WALLET_KEY);
  } catch {
    // ignore
  }
}

/**
 * CIP-30 `isEnabled()` — true only when this origin was previously authorized.
 * Never prompts; false on missing wallet / errors.
 */
export async function isWalletAuthorized(walletId: string): Promise<boolean> {
  const api = cardanoNamespace()?.[walletId];
  if (!api?.isEnabled) return false;
  try {
    return Boolean(await api.isEnabled());
  } catch {
    return false;
  }
}

/** Enable a CIP-30 wallet by Mesh id (e.g. `lace`, `eternl`). */
export async function connectWallet(
  walletId: string,
): Promise<BrowserWalletType> {
  const cardano = cardanoNamespace();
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

/**
 * Silent reconnect: only when CIP-30 reports prior authorization (`isEnabled`).
 * Returns null without calling `enable` when not authorized (no popup).
 */
export async function trySilentReconnect(
  walletId: string,
): Promise<BrowserWalletType | null> {
  if (!(await isWalletAuthorized(walletId))) return null;
  return connectWallet(walletId);
}

type AccountChangeApi = {
  on?: (event: string, cb: (...args: unknown[]) => void) => void;
  experimental?: {
    on?: (event: string, cb: (...args: unknown[]) => void) => void;
  };
};

/**
 * Subscribe to CIP-30 account/network change hooks when a wallet exposes them.
 * Returns an unsubscribe function (no-op when unsupported).
 */
export function subscribeWalletAccountChanges(
  wallet: BrowserWalletType,
  onChange: () => void,
): () => void {
  const instance = (
    wallet as unknown as { _walletInstance?: AccountChangeApi }
  )._walletInstance;
  if (!instance) return () => {};

  const handlers: Array<{ off: () => void }> = [];
  const tryOn = (
    target: AccountChangeApi | undefined,
    event: string,
  ): void => {
    if (!target?.on) return;
    try {
      target.on(event, onChange);
      handlers.push({
        off: () => {
          const maybe = target as AccountChangeApi & {
            off?: (e: string, cb: () => void) => void;
            removeListener?: (e: string, cb: () => void) => void;
          };
          maybe.off?.(event, onChange);
          maybe.removeListener?.(event, onChange);
        },
      });
    } catch {
      // Wallet-specific event APIs vary; ignore unsupported events.
    }
  };

  for (const event of [
    "accountChange",
    "networkChange",
    "accountsChanged",
  ]) {
    tryOn(instance, event);
    tryOn(instance.experimental, event);
  }

  return () => {
    for (const h of handlers) h.off();
  };
}
