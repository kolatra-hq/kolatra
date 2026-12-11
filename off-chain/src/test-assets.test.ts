import { resolveNativeScriptHash, resolveScriptHash } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { TEST_ASSETS_COMPILED } from "./test-assets.compiled.js";
import {
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  assertTestAssetsPolicyId,
  testAssetsFaucetKeyHash,
  testAssetsMintingCode,
  testAssetsNativeScript,
  testAssetsPolicyId,
  testDemoNftAssetNameHex,
  testKolAssetNameHex,
} from "./test-assets.js";

describe("faucet-gated test-assets policy", () => {
  it("exposes fixed KOL + demo NFT asset names", () => {
    expect(TEST_KOL_ASSET_NAME).toBe("KOL");
    expect(TEST_DEMO_NFT_NAMES).toEqual([
      "KolatraDemoNft1",
      "KolatraDemoNft2",
      "KolatraDemoNft3",
    ]);
    expect(testKolAssetNameHex()).toMatch(/^[0-9a-f]+$/);
    for (const name of TEST_DEMO_NFT_NAMES) {
      expect(testDemoNftAssetNameHex(name).length).toBeGreaterThan(0);
    }
  });

  it("ships a stable 56-hex policy id tied to the public faucet key hash", () => {
    expect(testAssetsPolicyId()).toMatch(/^[0-9a-f]{56}$/);
    expect(testAssetsFaucetKeyHash()).toBe(TEST_ASSETS_COMPILED.faucetKeyHash);
    expect(testAssetsPolicyId()).toBe(TEST_ASSETS_COMPILED.policyId);
    expect(TEST_ASSETS_COMPILED.kind).toBe("native-sig");
    expect(resolveNativeScriptHash(testAssetsNativeScript())).toBe(
      TEST_ASSETS_COMPILED.policyId,
    );
    expect(resolveScriptHash(testAssetsMintingCode())).toBe(
      TEST_ASSETS_COMPILED.policyId,
    );
    expect(() => assertTestAssetsPolicyId()).not.toThrow();
  });
});
