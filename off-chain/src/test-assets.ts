/**
 * Shared preprod-only test-assets minting policy (Aiken `test_assets`).
 *
 * Always-true mint/burn so every demo wallet can mint `$KOL` and the fixed
 * `KolatraDemoNft*` assets under **one** policy id. Seed offers and
 * Get test assets must use this policy — never a per-wallet ForgeScript.
 *
 * **Never deploy or mint with this policy on mainnet.**
 */
import { stringToHex, type LanguageVersion } from "@meshsdk/core";

import { TEST_ASSETS_COMPILED } from "./test-assets.compiled.js";

export const TEST_ASSETS_LANGUAGE: LanguageVersion =
  TEST_ASSETS_COMPILED.version;

/** Fungible demo token asset name (UTF-8). */
export const TEST_KOL_ASSET_NAME = "KOL";

/**
 * Fixed demo NFT asset names. Get test assets mints one of each; seeded NFT
 * offers require these exact names under the shared policy id.
 */
export const TEST_DEMO_NFT_NAMES = [
  "KolatraDemoNft1",
  "KolatraDemoNft2",
  "KolatraDemoNft3",
] as const;

export type TestDemoNftName = (typeof TEST_DEMO_NFT_NAMES)[number];

/** Double-CBOR-encoded script hex for Mesh `mintingScript()`. */
export function testAssetsMintingCode(): string {
  return TEST_ASSETS_COMPILED.code;
}

/** Plutus script object for Mesh (`code` + `version`). */
export function testAssetsPlutusScript(): {
  code: string;
  version: LanguageVersion;
} {
  return {
    code: TEST_ASSETS_COMPILED.code,
    version: TEST_ASSETS_COMPILED.version,
  };
}

/** Policy id (= script hash) of the shared test-assets minting policy. */
export function testAssetsPolicyId(): string {
  return TEST_ASSETS_COMPILED.policyId;
}

/** Hex asset name for `$KOL`. */
export function testKolAssetNameHex(): string {
  return stringToHex(TEST_KOL_ASSET_NAME);
}

/** Hex asset name for a fixed demo NFT. */
export function testDemoNftAssetNameHex(name: TestDemoNftName): string {
  return stringToHex(name);
}

/** Mesh unit (`policyId || assetNameHex`) for `$KOL`. */
export function testKolUnit(): string {
  return `${testAssetsPolicyId()}${testKolAssetNameHex()}`;
}

/** Mesh unit for a fixed demo NFT. */
export function testDemoNftUnit(name: TestDemoNftName): string {
  return `${testAssetsPolicyId()}${testDemoNftAssetNameHex(name)}`;
}
