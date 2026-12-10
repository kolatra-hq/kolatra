import { describe, expect, it } from "vitest";

import {
  expectedWalletNetworkId,
  isWalletNetworkCompatible,
  sortWalletsForPicker,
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
});
