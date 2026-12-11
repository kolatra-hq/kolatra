/**
 * Shared preprod-only faucet-gated test-assets minting policy.
 *
 * Native script `sig(faucetKeyHash)`: mint/burn requires the server-held faucet
 * key. Get test assets is co-signed by the API; market seeds use the same
 * policy. **Never deploy or mint with this policy on mainnet.**
 */
import {
  resolveNativeScriptHash,
  resolveScriptHash,
  serializeNativeScript,
  stringToHex,
  type NativeScript,
} from "@meshsdk/core";

import { TEST_ASSETS_COMPILED } from "./test-assets.compiled.js";

export { TEST_ASSETS_COMPILED };

/** Fungible demo token asset name (UTF-8). */
export const TEST_KOL_ASSET_NAME = "KOL";

/**
 * Fixed demo NFT asset names. Get test assets mints one of each missing;
 * seeded NFT offers require these exact names under the shared policy id.
 */
export const TEST_DEMO_NFT_NAMES = [
  "KolatraDemoNft1",
  "KolatraDemoNft2",
  "KolatraDemoNft3",
] as const;

export type TestDemoNftName = (typeof TEST_DEMO_NFT_NAMES)[number];

/** Public faucet payment key hash (not secret). */
export function testAssetsFaucetKeyHash(): string {
  return TEST_ASSETS_COMPILED.faucetKeyHash;
}

/** Native script object for the faucet-gated policy. */
export function testAssetsNativeScript(): NativeScript {
  return {
    type: "sig",
    keyHash: TEST_ASSETS_COMPILED.faucetKeyHash,
  };
}

/** CBOR hex for Mesh `mintingScript()`. */
export function testAssetsMintingCode(): string {
  const cbor = serializeNativeScript(testAssetsNativeScript()).scriptCbor;
  if (!cbor) {
    throw new Error("Failed to serialize faucet native script");
  }
  return cbor;
}

/** Alias used by mint builders (native script CBOR). */
export function testAssetsForgeScript(): string {
  return testAssetsMintingCode();
}

/**
 * @deprecated Plutus path removed — faucet gate is native-sig.
 * Returns `{ code, version }` shaped like the old helper for call-site churn.
 */
export function testAssetsPlutusScript(): {
  code: string;
  version: "V3";
} {
  return {
    code: testAssetsMintingCode(),
    version: "V3",
  };
}

/** Policy id (= native script hash) of the shared test-assets minting policy. */
export function testAssetsPolicyId(): string {
  return TEST_ASSETS_COMPILED.policyId;
}

/** Assert compiled policy id matches the native script hash. */
export function assertTestAssetsPolicyId(): void {
  const fromNative = resolveNativeScriptHash(testAssetsNativeScript());
  const fromCbor = resolveScriptHash(testAssetsMintingCode());
  if (
    fromNative !== TEST_ASSETS_COMPILED.policyId ||
    fromCbor !== TEST_ASSETS_COMPILED.policyId
  ) {
    throw new Error(
      "test-assets policy id drift vs faucetKeyHash native script",
    );
  }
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
