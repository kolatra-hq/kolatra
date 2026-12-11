import { describe, expect, it } from "vitest";

import { collectCip25Strings } from "./cip25-metadata";
import {
  assertPreprodOnly,
  buildTestAssetsMetadata,
  ERR_MINT_MAINNET,
  isTestAssetsAvailable,
  sharedTestAssetsPolicyId,
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  TEST_KOL_DESCRIPTION,
  TEST_KOL_QTY,
  TEST_NFT_DESCRIPTION,
} from "./mint-test-assets";
import { PREPROD_DEPLOYMENT } from "./preprod-deployment";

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

  it("exposes faucet-gated shared policy + fixed demo assets", () => {
    expect(TEST_KOL_ASSET_NAME).toBe("KOL");
    expect(TEST_KOL_QTY).toBe(1000n);
    expect(TEST_DEMO_NFT_NAMES).toEqual([
      "KolatraDemoNft1",
      "KolatraDemoNft2",
      "KolatraDemoNft3",
    ]);
    expect(sharedTestAssetsPolicyId()).toBe(
      PREPROD_DEPLOYMENT.testAssets.policyId,
    );
    expect(PREPROD_DEPLOYMENT.testAssets.kind).toBe("native-sig");
    expect(PREPROD_DEPLOYMENT.testAssets.faucetKeyHash).toMatch(
      /^[0-9a-f]{56}$/,
    );
  });

  it("CIP-25 metadata strings stay ≤64 bytes for shared policy mint", () => {
    const metadata = buildTestAssetsMetadata(
      PREPROD_DEPLOYMENT.testAssets.policyId,
      TEST_KOL_ASSET_NAME,
      TEST_DEMO_NFT_NAMES,
    );
    for (const s of collectCip25Strings(metadata)) {
      expect(new TextEncoder().encode(s).length).toBeLessThanOrEqual(64);
    }
    expect(
      new TextEncoder().encode(TEST_KOL_DESCRIPTION).length,
    ).toBeLessThanOrEqual(64);
    expect(
      new TextEncoder().encode(TEST_NFT_DESCRIPTION).length,
    ).toBeLessThanOrEqual(64);
  });
});
