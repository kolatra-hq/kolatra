#!/usr/bin/env node
/**
 * Preprod-only: mint 1000 $KOL + one Kolatra test NFT via ForgeScript.withOneSignature.
 * Needs DEMETER_API_KEY (or BLOCKFROST_PROJECT_ID) + MNEMONIC. Never prints secrets.
 */
import {
  ForgeScript,
  MeshTxBuilder,
  resolveScriptHash,
  stringToHex,
} from "@meshsdk/core";

import { createWalletFromEnv, loadEnv } from "../dist/node.js";

const KOL_NAME = "KOL";
const KOL_QTY = "1000";
const NFT_PREFIX = "KolatraTestNft";

const env = loadEnv();
if (!env.ok) {
  console.error(`Missing configuration: ${env.missing.join(", ")}`);
  process.exit(1);
}

if (env.env.network !== "preprod" || env.env.networkId === 1) {
  console.error(
    `Get test assets is preprod-only. Refusing network=${env.env.network}.`,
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
const kolHex = stringToHex(KOL_NAME);
const nftName = `${NFT_PREFIX}${Math.floor(Date.now() / 1000)
  .toString()
  .slice(-8)}`;
const nftHex = stringToHex(nftName);
const kolUnit = `${policyId}${kolHex}`;
const nftUnit = `${policyId}${nftHex}`;

/** CIP-25: every metadata string ≤64 UTF-8 bytes (chunk longer text). */
function cip25Text(value) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length <= 64) return value;
  const chunks = [];
  for (let i = 0; i < bytes.length; ) {
    let end = Math.min(i + 64, bytes.length);
    while (end > i && end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end -= 1;
    }
    if (end === i) end = Math.min(i + 64, bytes.length);
    chunks.push(bytes.subarray(i, end).toString("utf8"));
    i = end;
  }
  return chunks;
}

const metadata = {
  [policyId]: {
    [KOL_NAME]: {
      name: cip25Text("$KOL"),
      description: cip25Text(
        "Preprod-only Kolatra $KOL test token for loan collateral.",
      ),
    },
    [nftName]: {
      name: cip25Text(nftName),
      description: cip25Text(
        "Preprod-only Kolatra test NFT for loan collateral QA.",
      ),
    },
  },
};

const unsignedTx = await new MeshTxBuilder({
  fetcher: provider,
  submitter: provider,
})
  .setNetwork("preprod")
  .mint(KOL_QTY, policyId, kolHex)
  .mintingScript(forgingScript)
  .mint("1", policyId, nftHex)
  .mintingScript(forgingScript)
  .metadataValue(721, metadata)
  .txOut(changeAddress, [
    { unit: "lovelace", quantity: "2000000" },
    { unit: kolUnit, quantity: KOL_QTY },
    { unit: nftUnit, quantity: "1" },
  ])
  .changeAddress(changeAddress)
  .selectUtxosFrom(utxos)
  .complete();

const signedTx = await wallet.signTx(unsignedTx);
const txHash = await wallet.submitTx(signedTx);

console.log(`kol_asset=${KOL_NAME}`);
console.log(`nft_asset=${nftName}`);
console.log(`policy_id=${policyId}`);
console.log(`tx_mint=${txHash}`);
console.log(
  `cardanoscan=https://preprod.cardanoscan.io/transaction/${txHash}`,
);
