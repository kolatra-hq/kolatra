import {
  ForgeScript,
  MeshTxBuilder,
  resolveScriptHash,
  stringToHex,
  type BlockfrostProvider,
  type BrowserWallet,
} from "@meshsdk/core";

import type { CardanoNetwork } from "../config";

/** Preprod-only CIP-25 test NFT for QA (not loan ADA collateral). */
export const TEST_COLLATERAL_ASSET_NAME = "KolatraTestCollateral";

export const ERR_MINT_MAINNET =
  "Get test collateral is preprod-only. Refusing to mint on mainnet.";

/** UI + CLI: only when the app/network is preprod. */
export function isTestCollateralAvailable(network: CardanoNetwork): boolean {
  return network === "preprod";
}

export function assertPreprodOnly(network: CardanoNetwork): void {
  if (!isTestCollateralAvailable(network)) {
    throw new Error(ERR_MINT_MAINNET);
  }
}

export type MintTestCollateralResult = {
  txHash: string;
  policyId: string;
  assetName: string;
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
 * Mint one KolatraTestCollateral NFT with a one-signature ForgeScript.
 * Preprod only — throws {@link ERR_MINT_MAINNET} otherwise.
 */
export async function mintTestCollateral(
  deps: MintDeps,
): Promise<MintTestCollateralResult> {
  assertPreprodOnly(deps.network);

  const changeAddress = await deps.wallet.getChangeAddress();
  const utxos = await deps.wallet.getUtxos();
  if (!utxos.length) {
    throw new Error("No UTxOs in wallet — fund preprod tADA first.");
  }

  const forgingScript = ForgeScript.withOneSignature(changeAddress);
  const policyId = resolveScriptHash(forgingScript);
  const assetName = TEST_COLLATERAL_ASSET_NAME;
  const tokenNameHex = stringToHex(assetName);
  const assetUnit = `${policyId}${tokenNameHex}`;

  const metadata = {
    [policyId]: {
      [assetName]: {
        name: "Kolatra test collateral",
        description:
          "Preprod-only test NFT for Kolatra QA. Not mainnet; not loan ADA.",
      },
    },
  };

  const unsignedTx = await new MeshTxBuilder({
    fetcher: deps.provider,
    submitter: deps.provider,
  })
    .setNetwork(deps.network)
    .mint("1", policyId, tokenNameHex)
    .mintingScript(forgingScript)
    .metadataValue(721, metadata)
    .txOut(changeAddress, [{ unit: assetUnit, quantity: "1" }])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();

  const signedTx = await deps.wallet.signTx(unsignedTx);
  const txHash = await deps.wallet.submitTx(signedTx);
  return { txHash, policyId, assetName };
}
