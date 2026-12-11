import { applyCborEncoding, resolveScriptHash } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint, findValidator, bundledBlueprint } from "./contract.js";
import { TEST_ASSETS_COMPILED } from "./test-assets.compiled.js";
import {
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsMintingCode,
  testAssetsPolicyId,
  testDemoNftAssetNameHex,
  testKolAssetNameHex,
} from "./test-assets.js";

describe("shared test-assets policy", () => {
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

  it("ships a stable 56-hex policy id + minting code", () => {
    expect(testAssetsPolicyId()).toMatch(/^[0-9a-f]{56}$/);
    expect(testAssetsMintingCode()).toBe(TEST_ASSETS_COMPILED.code);
    expect(testAssetsPolicyId()).toBe(TEST_ASSETS_COMPILED.policyId);
  });

  it.runIf(hasBundledBlueprint())(
    "compiled constants match the bundled Aiken mint validator",
    () => {
      const raw = findValidator(bundledBlueprint!, "test_assets.mint");
      const encoded = applyCborEncoding(raw);
      expect(encoded).toBe(TEST_ASSETS_COMPILED.code);
      expect(resolveScriptHash(encoded, "V3")).toBe(
        TEST_ASSETS_COMPILED.policyId,
      );
    },
  );
});
