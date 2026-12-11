import { describe, expect, it } from "vitest";

import {
  dedupeWalletsById,
  expectedWalletNetworkId,
  isWalletNetworkCompatible,
  sortWalletsForPicker,
  unwrapEnableError,
  walletNetworkMismatchMessage,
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
      "Switch your wallet to Preprod",
    );
  });

  it("accepts a testnet wallet on preprod", () => {
    expect(isWalletNetworkCompatible(0, "preprod")).toBe(true);
  });
});

describe("wallet picker ordering", () => {
  it("lists Lace first, then Eternl, then others", () => {
    const input: InstalledWallet[] = [
      { id: "nami", name: "Nami", icon: "", recommended: false },
      { id: "eternl", name: "Eternl", icon: "", recommended: true },
      { id: "lace", name: "Lace", icon: "", recommended: true },
    ];
    expect(sortWalletsForPicker(input).map((w) => w.id)).toEqual([
      "lace",
      "eternl",
      "nami",
    ]);
  });

  it("dedupes wallet ids keeping the first entry", () => {
    const input: InstalledWallet[] = [
      { id: "lace", name: "Lace", icon: "a", recommended: true },
      { id: "lace", name: "Lace Dup", icon: "b", recommended: true },
      { id: "eternl", name: "Eternl", icon: "", recommended: true },
    ];
    expect(dedupeWalletsById(input).map((w) => w.name)).toEqual([
      "Lace",
      "Eternl",
    ]);
  });
});

describe("unwrapEnableError", () => {
  it("replaces Mesh empty JSON stringify with actionable copy", () => {
    const err = new Error(
      '[BrowserWallet] An error occurred during enable: {}.',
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
