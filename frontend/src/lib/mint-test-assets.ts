import {
  ForgeScript,
  MeshTxBuilder,
  resolveScriptHash,
  stringToHex,
  type BlockfrostProvider,
  type BrowserWallet,
} from "@meshsdk/core";

import type { CardanoNetwork } from "../config";

/** Fungible preprod test token for loan collateral. */
export const TEST_KOL_ASSET_NAME = "KOL";

/** CIP-25 NFT name prefix for the small Kolatra test collection. */
export const TEST_NFT_PREFIX = "KolatraTestNft";

export const TEST_KOL_QTY = 1000n;

export const ERR_MINT_MAINNET =
  "Get test assets is preprod-only. Refusing to mint on mainnet.";

/** UI + CLI: only when the app/network is preprod. */
export function isTestAssetsAvailable(network: CardanoNetwork): boolean {
  return network === "preprod";
}

export function assertPreprodOnly(network: CardanoNetwork): void {
  if (!isTestAssetsAvailable(network)) {
    throw new Error(ERR_MINT_MAINNET);
  }
}

/** Deterministic one-signature policy id for a payment address. */
export function testAssetsPolicyId(changeAddress: string): string {
  return resolveScriptHash(ForgeScript.withOneSignature(changeAddress));
}

export type MintTestAssetsResult = {
  txHash: string;
  policyId: string;
  kolAssetName: string;
  nftAssetName: string;
  kolQty: bigint;
};

type MintDeps = {
  wallet: Pick<
    BrowserWallet,
    "getChangeAddress" | "getUtxos" | "signTx" | "submitTx"
  >;
  provider: BlockfrostProvider;
  network: CardanoNetwork;
  /** Optional NFT serial suffix (default: unix seconds). */
  nftSerial?: string;
};

/**
 * Mint 1000 $KOL + one Kolatra test NFT with a one-signature ForgeScript.
 * Preprod only — throws {@link ERR_MINT_MAINNET} otherwise.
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

  const forgingScript = ForgeScript.withOneSignature(changeAddress);
  const policyId = resolveScriptHash(forgingScript);
  const kolName = TEST_KOL_ASSET_NAME;
  const kolHex = stringToHex(kolName);
  const serial =
    deps.nftSerial ??
    Math.floor(Date.now() / 1000)
      .toString()
      .slice(-8);
  const nftName = `${TEST_NFT_PREFIX}${serial}`;
  const nftHex = stringToHex(nftName);
  const kolUnit = `${policyId}${kolHex}`;
  const nftUnit = `${policyId}${nftHex}`;

  const metadata = {
    [policyId]: {
      [kolName]: {
        name: "$KOL",
        description:
          "Preprod-only Kolatra test fungible token for loan collateral QA.",
      },
      [nftName]: {
        name: nftName,
        description:
          "Preprod-only Kolatra test NFT for loan collateral QA. Not mainnet.",
      },
    },
  };

  const unsignedTx = await new MeshTxBuilder({
    fetcher: deps.provider,
    submitter: deps.provider,
  })
    .setNetwork(deps.network)
    .mint(TEST_KOL_QTY.toString(), policyId, kolHex)
    .mintingScript(forgingScript)
    .mint("1", policyId, nftHex)
    .mintingScript(forgingScript)
    .metadataValue(721, metadata)
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit: kolUnit, quantity: TEST_KOL_QTY.toString() },
      { unit: nftUnit, quantity: "1" },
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
    nftAssetName: nftName,
    kolQty: TEST_KOL_QTY,
  };
}
