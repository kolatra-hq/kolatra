import { describe, expect, it } from "vitest";

import {
  assertPreprodOnly,
  ERR_MINT_MAINNET,
  isTestAssetsAvailable,
  TEST_KOL_ASSET_NAME,
  TEST_KOL_QTY,
  TEST_NFT_PREFIX,
} from "./mint-test-assets";

describe("mint-test-assets guards", () => {
  it("is available only on preprod", () => {
    expect(isTestAssetsAvailable("preprod")).toBe(true);
    expect(isTestAssetsAvailable("mainnet")).toBe(false);
    expect(isTestAssetsAvailable("preview")).toBe(false);
  });

  it("assertPreprodOnly throws on mainnet", () => {
    expect(() => assertPreprodOnly("mainnet")).toThrow(ERR_MINT_MAINNET);
    expect(() => assertPreprodOnly("preprod")).not.toThrow();
  });

  it("exposes KOL mint constants", () => {
    expect(TEST_KOL_ASSET_NAME).toBe("KOL");
    expect(TEST_KOL_QTY).toBe(1000n);
    expect(TEST_NFT_PREFIX).toBe("KolatraTestNft");
  });
});
