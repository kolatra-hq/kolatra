import {
  MeshTxBuilder,
  mConStr0,
  stringToHex,
  type BlockfrostProvider,
  type BrowserWallet,
} from "@meshsdk/core";
import {
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsPlutusScript,
  type TestDemoNftName,
} from "kolatra-off-chain";

import type { CardanoNetwork } from "../config";
import {
  assertCip25MetadataStrings,
  cip25Text,
} from "./cip25-metadata";
import { PREPROD_DEPLOYMENT } from "./preprod-deployment";

export { TEST_KOL_ASSET_NAME, TEST_DEMO_NFT_NAMES };
export type { TestDemoNftName };

/** @deprecated Prefer TEST_DEMO_NFT_NAMES — kept for older call sites. */
export const TEST_NFT_PREFIX = "KolatraDemoNft";

export const TEST_KOL_QTY = 1000n;

export const ERR_MINT_MAINNET =
  "Get test assets is preprod-only. Refusing to mint on mainnet.";

/** Short CIP-25 copy (each field ≤64 UTF-8 bytes after {@link cip25Text}). */
export const TEST_KOL_DESCRIPTION =
  "Preprod-only Kolatra $KOL test token for loan collateral.";
export const TEST_NFT_DESCRIPTION =
  "Preprod-only Kolatra demo NFT for seeded market offers.";

/** UI + CLI: only when the app/network is preprod. */
export function isTestAssetsAvailable(network: CardanoNetwork): boolean {
  return network === "preprod";
}

export function assertPreprodOnly(network: CardanoNetwork): void {
  if (!isTestAssetsAvailable(network)) {
    throw new Error(ERR_MINT_MAINNET);
  }
}

/** Shared public preprod test-assets policy id (always-true Aiken mint). */
export function sharedTestAssetsPolicyId(): string {
  return PREPROD_DEPLOYMENT.testAssets.policyId;
}

/** Deterministic policy — alias for curated Create offer / Get test assets. */
export function testAssetsPolicyIdForNetwork(network: CardanoNetwork): string {
  assertPreprodOnly(network);
  return sharedTestAssetsPolicyId();
}

/** Build label-721 metadata with CIP-25 ≤64-byte string guard. */
export function buildTestAssetsMetadata(
  policyId: string,
  kolAssetName: string,
  nftAssetNames: readonly string[],
): Record<
  string,
  Record<string, { name: string | string[]; description: string | string[] }>
> {
  const assets: Record<
    string,
    { name: string | string[]; description: string | string[] }
  > = {
    [kolAssetName]: {
      name: cip25Text("$KOL"),
      description: cip25Text(TEST_KOL_DESCRIPTION),
    },
  };
  for (const nftName of nftAssetNames) {
    assets[nftName] = {
      name: cip25Text(nftName),
      description: cip25Text(TEST_NFT_DESCRIPTION),
    };
  }
  const metadata = { [policyId]: assets };
  assertCip25MetadataStrings(metadata);
  return metadata;
}

export type MintTestAssetsResult = {
  txHash: string;
  policyId: string;
  kolAssetName: string;
  nftAssetNames: string[];
  kolQty: bigint;
};

type MintDeps = {
  wallet: Pick<
    BrowserWallet,
    "getChangeAddress" | "getUtxos" | "signTx" | "submitTx"
  >;
  provider: BlockfrostProvider;
  network: CardanoNetwork;
};

/**
 * Mint 1000 `$KOL` + the three fixed demo NFTs under the **shared** preprod
 * minting policy (any wallet). Preprod only.
 */
export async function mintTestAssets(
  deps: MintDeps,
): Promise<MintTestAssetsResult> {
  assertPreprodOnly(deps.network);

  const changeAddress = await deps.wallet.getChangeAddress();
  const utxos = await deps.wallet.getUtxos();
  if (!utxos.length) {
    throw new Error("No UTxOs in wallet — fund preprod tADA first.");
  }

  const script = testAssetsPlutusScript();
  const policyId = sharedTestAssetsPolicyId();
  if (script.code.length === 0) {
    throw new Error("Shared test-assets minting script missing from blueprint.");
  }
  const kolName = TEST_KOL_ASSET_NAME;
  const kolHex = stringToHex(kolName);
  const nftNames = [...TEST_DEMO_NFT_NAMES];
  const kolUnit = `${policyId}${kolHex}`;
  const nftUnits = nftNames.map(
    (name) => `${policyId}${stringToHex(name)}`,
  );

  const metadata = buildTestAssetsMetadata(policyId, kolName, nftNames);
  const redeemer = mConStr0([]);

  let builder = new MeshTxBuilder({
    fetcher: deps.provider,
    submitter: deps.provider,
  })
    .setNetwork(deps.network)
    .mintPlutusScriptV3()
    .mint(TEST_KOL_QTY.toString(), policyId, kolHex)
    .mintingScript(script.code)
    .mintRedeemerValue(redeemer);

  for (const name of nftNames) {
    const nftHex = stringToHex(name);
    builder = builder
      .mintPlutusScriptV3()
      .mint("1", policyId, nftHex)
      .mintingScript(script.code)
      .mintRedeemerValue(redeemer);
  }

  const unsignedTx = await builder
    .metadataValue(721, metadata)
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit: kolUnit, quantity: TEST_KOL_QTY.toString() },
      ...nftUnits.map((unit) => ({ unit, quantity: "1" })),
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();

  const signedTx = await deps.wallet.signTx(unsignedTx);
  const txHash = await deps.wallet.submitTx(signedTx);
  return {
    txHash,
    policyId,
    kolAssetName: kolName,
    nftAssetNames: nftNames,
    kolQty: TEST_KOL_QTY,
  };
}
