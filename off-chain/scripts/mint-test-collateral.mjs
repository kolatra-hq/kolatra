#!/usr/bin/env node
/**
 * Preprod-only: mint one KolatraTestCollateral NFT via ForgeScript.withOneSignature.
 * Needs DEMETER_API_KEY (or BLOCKFROST_PROJECT_ID) + MNEMONIC. Never prints secrets.
 */
import {
  ForgeScript,
  MeshTxBuilder,
  resolveScriptHash,
  stringToHex,
} from "@meshsdk/core";

import { createWalletFromEnv, loadEnv } from "../dist/node.js";

const ASSET_NAME = "KolatraTestCollateral";

const env = loadEnv();
if (!env.ok) {
  console.error(`Missing configuration: ${env.missing.join(", ")}`);
  process.exit(1);
}

if (env.env.network !== "preprod" || env.env.networkId === 1) {
  console.error(
    `Get test collateral is preprod-only. Refusing network=${env.env.network}.`,
  );
  process.exit(1);
}

const { wallet, provider } = await createWalletFromEnv(env.env);
const changeAddress = await wallet.getChangeAddress();
const utxos = await wallet.getUtxos();
if (!utxos.length) {
  console.error("No UTxOs — fund the preprod wallet with tADA first.");
  process.exit(1);
}

console.log(`mint_wallet=${changeAddress}`);
console.log("network=preprod");

const forgingScript = ForgeScript.withOneSignature(changeAddress);
const policyId = resolveScriptHash(forgingScript);
const tokenNameHex = stringToHex(ASSET_NAME);
const assetUnit = `${policyId}${tokenNameHex}`;

const metadata = {
  [policyId]: {
    [ASSET_NAME]: {
      name: "Kolatra test collateral",
      description:
        "Preprod-only test NFT for Kolatra QA. Not mainnet; not loan ADA.",
    },
  },
};

const unsignedTx = await new MeshTxBuilder({
  fetcher: provider,
  submitter: provider,
})
  .setNetwork("preprod")
  .mint("1", policyId, tokenNameHex)
  .mintingScript(forgingScript)
  .metadataValue(721, metadata)
  .txOut(changeAddress, [{ unit: assetUnit, quantity: "1" }])
  .changeAddress(changeAddress)
  .selectUtxosFrom(utxos)
  .complete();

const signedTx = await wallet.signTx(unsignedTx);
const txHash = await wallet.submitTx(signedTx);

console.log(`asset=${ASSET_NAME}`);
console.log(`policy_id=${policyId}`);
console.log(`tx_mint=${txHash}`);
console.log(
  `cardanoscan=https://preprod.cardanoscan.io/transaction/${txHash}`,
);
