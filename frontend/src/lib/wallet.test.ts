import { describe, expect, it } from "vitest";

import {
  addressNetworkKind,
  assertWalletMatchesAppNetwork,
  clearRememberedWalletId,
  dedupeWalletsById,
  ERR_WALLET_ON_MAINNET_FOR_PREPROD,
  expectedWalletNetworkId,
  isRecommendedWallet,
  isWalletAuthorized,
  isWalletNetworkCompatible,
  readRememberedWalletId,
  REMEMBERED_WALLET_KEY,
  sortWalletsForPicker,
  unwrapEnableError,
  walletNetworkMismatchMessage,
  writeRememberedWalletId,
  type InstalledWallet,
} from "./wallet";

describe("wallet network matching", () => {
  it("expects network id 0 for preprod/preview and 1 for mainnet", () => {
    expect(expectedWalletNetworkId("preprod")).toBe(0);
    expect(expectedWalletNetworkId("preview")).toBe(0);
    expect(expectedWalletNetworkId("mainnet")).toBe(1);
  });

  it("detects a preprod mismatch when the wallet is on mainnet", () => {
    expect(isWalletNetworkCompatible(1, "preprod")).toBe(false);
    expect(walletNetworkMismatchMessage("preprod")).toBe(
      ERR_WALLET_ON_MAINNET_FOR_PREPROD,
    );
  });

  it("accepts a testnet wallet on preprod", () => {
    expect(isWalletNetworkCompatible(0, "preprod")).toBe(true);
  });

  it("classifies bech32 address prefixes", () => {
    expect(addressNetworkKind("addr1vx4thnxaamlsq")).toBe("mainnet");
    expect(addressNetworkKind("addr_test1vz4thnxaamlsq")).toBe("testnet");
    expect(addressNetworkKind("stake1...")).toBeNull();
  });

  it("blocks mainnet networkId or addr1 on preprod with exact copy", () => {
    expect(() =>
      assertWalletMatchesAppNetwork(
        "preprod",
        1,
        "addr1vx4thnxaamlsqyfzxdz92enh3zv64w7vmhh07qq3yge5g4gxeh53f",
      ),
    ).toThrow(ERR_WALLET_ON_MAINNET_FOR_PREPROD);

    expect(() =>
      assertWalletMatchesAppNetwork(
        "preprod",
        0,
        "addr1vx4thnxaamlsqyfzxdz92enh3zv64w7vmhh07qq3yge5g4gxeh53f",
      ),
    ).toThrow(ERR_WALLET_ON_MAINNET_FOR_PREPROD);
  });

  it("allows matching preprod testnet id + addr_test1", () => {
    expect(() =>
      assertWalletMatchesAppNetwork(
        "preprod",
        0,
        "addr_test1vz4thnxaamlsqyfzxdz92enh3zv64w7vmhh07qq3yge5g4ga3rg7v",
      ),
    ).not.toThrow();
  });
});

describe("wallet picker ordering and recommended badge", () => {
  it("lists Lace first as recommended; others alphabetical without badge", () => {
    const input: InstalledWallet[] = [
      { id: "nami", name: "Nami", icon: "", recommended: false },
      { id: "eternl", name: "Eternl", icon: "", recommended: false },
      { id: "lace", name: "Lace", icon: "", recommended: true },
    ];
    expect(sortWalletsForPicker(input).map((w) => w.id)).toEqual([
      "lace",
      "eternl",
      "nami",
    ]);
    expect(isRecommendedWallet("lace")).toBe(true);
    expect(isRecommendedWallet("eternl")).toBe(false);
  });

  it("dedupes wallet ids keeping the first entry", () => {
    const input: InstalledWallet[] = [
      { id: "lace", name: "Lace", icon: "a", recommended: true },
      { id: "lace", name: "Lace Dup", icon: "b", recommended: true },
      { id: "eternl", name: "Eternl", icon: "", recommended: false },
    ];
    expect(dedupeWalletsById(input).map((w) => w.name)).toEqual([
      "Lace",
      "Eternl",
    ]);
  });
});

describe("remembered wallet + silent isEnabled", () => {
  it("reads and clears the remembered wallet id", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    expect(readRememberedWalletId(storage)).toBeNull();
    writeRememberedWalletId("lace", storage);
    expect(store.get(REMEMBERED_WALLET_KEY)).toBe("lace");
    expect(readRememberedWalletId(storage)).toBe("lace");
    clearRememberedWalletId(storage);
    expect(readRememberedWalletId(storage)).toBeNull();
  });

  it("isWalletAuthorized is false when CIP-30 isEnabled is false", async () => {
    const prev = (globalThis as { cardano?: unknown }).cardano;
    (globalThis as { cardano?: unknown }).cardano = {
      lace: { isEnabled: async () => false },
    };
    try {
      expect(await isWalletAuthorized("lace")).toBe(false);
    } finally {
      (globalThis as { cardano?: unknown }).cardano = prev;
    }
  });

  it("isWalletAuthorized is true when CIP-30 isEnabled is true", async () => {
    const prev = (globalThis as { cardano?: unknown }).cardano;
    (globalThis as { cardano?: unknown }).cardano = {
      lace: { isEnabled: async () => true },
    };
    try {
      expect(await isWalletAuthorized("lace")).toBe(true);
    } finally {
      (globalThis as { cardano?: unknown }).cardano = prev;
    }
  });
});

describe("unwrapEnableError", () => {
  it("replaces Mesh empty JSON stringify with actionable copy", () => {
    const err = new Error(
      "[BrowserWallet] An error occurred during enable: {}.",
    );
    expect(unwrapEnableError(err, "lace").message).toMatch(/approve|unlock/i);
  });

  it("extracts CIP-30 info from Mesh JSON payload", () => {
    const err = new Error(
      '[BrowserWallet] An error occurred during enable: {"code":2,"info":"User declined"}.',
    );
    expect(unwrapEnableError(err, "eternl").message).toBe("User declined");
  });
});
