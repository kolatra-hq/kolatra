#!/usr/bin/env node
/**
 * Preprod-only: mint 1000 $KOL + KolatraDemoNft1–3 under the faucet-gated
 * native policy (FAUCET_MNEMONIC co-sign). Never prints secrets.
 */
import {
  MeshTxBuilder,
  MeshWallet,
  resolvePaymentKeyHash,
  stringToHex,
} from "@meshsdk/core";

import { createWalletFromEnv, loadEnv } from "../dist/node.js";
import {
  TEST_ASSETS_COMPILED,
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsForgeScript,
  testAssetsPolicyId,
} from "../dist/test-assets.js";

const KOL_QTY = "1000";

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

const faucetRaw = (process.env.FAUCET_MNEMONIC ?? "").trim();
if (!faucetRaw) {
  console.error("FAUCET_MNEMONIC is required");
  process.exit(1);
}

const { wallet, provider } = await createWalletFromEnv(env.env);
const faucetWallet = new MeshWallet({
  networkId: env.env.networkId,
  fetcher: provider,
  submitter: provider,
  key: { type: "mnemonic", words: faucetRaw.split(/\s+/).filter(Boolean) },
});
await faucetWallet.init();
const faucetAddr = await faucetWallet.getChangeAddress();
if (
  resolvePaymentKeyHash(faucetAddr).toLowerCase() !==
  TEST_ASSETS_COMPILED.faucetKeyHash
) {
  console.error("FAUCET_MNEMONIC does not match published faucetKeyHash");
  process.exit(1);
}

const changeAddress = await wallet.getChangeAddress();
const utxos = await wallet.getUtxos();
if (!utxos.length) {
  console.error("No UTxOs — fund the preprod wallet with tADA first.");
  process.exit(1);
}

console.log(`mint_wallet=${changeAddress}`);
console.log("network=preprod");

const forgeScript = testAssetsForgeScript();
const policyId = testAssetsPolicyId();
const kolHex = stringToHex(TEST_KOL_ASSET_NAME);
const nftNames = [...TEST_DEMO_NFT_NAMES];
const kolUnit = `${policyId}${kolHex}`;
const nftUnits = nftNames.map((n) => `${policyId}${stringToHex(n)}`);

const assets = {
  [TEST_KOL_ASSET_NAME]: {
    name: cip25Text("$KOL"),
    description: cip25Text(
      "Preprod-only Kolatra $KOL test token for loan collateral.",
    ),
  },
};
for (const nftName of nftNames) {
  assets[nftName] = {
    name: cip25Text(nftName),
    description: cip25Text(
      "Preprod-only Kolatra demo NFT for seeded market offers.",
    ),
  };
}
const metadata = { [policyId]: assets };

let builder = new MeshTxBuilder({
  fetcher: provider,
  submitter: provider,
})
  .setNetwork("preprod")
  .mint(KOL_QTY, policyId, kolHex)
  .mintingScript(forgeScript);

for (const name of nftNames) {
  builder = builder
    .mint("1", policyId, stringToHex(name))
    .mintingScript(forgeScript);
}

const unsignedTx = await builder
  .metadataValue(721, metadata)
  .txOut(changeAddress, [
    { unit: "lovelace", quantity: "2000000" },
    { unit: kolUnit, quantity: KOL_QTY },
    ...nftUnits.map((unit) => ({ unit, quantity: "1" })),
  ])
  .changeAddress(changeAddress)
  .selectUtxosFrom(utxos)
  .complete();

const faucetSigned = await faucetWallet.signTx(unsignedTx, true);
const signedTx = await wallet.signTx(faucetSigned, true);
const txHash = await wallet.submitTx(signedTx);

console.log(`kol_asset=${TEST_KOL_ASSET_NAME}`);
console.log(`nft_assets=${nftNames.join(",")}`);
console.log(`policy_id=${policyId}`);
console.log(`tx_mint=${txHash}`);
console.log(
  `cardanoscan=https://preprod.cardanoscan.io/transaction/${txHash}`,
);
