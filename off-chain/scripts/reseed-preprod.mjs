#!/usr/bin/env node
/**
 * Reseed preprod market with several $KOL offers (partial-fill sized) + one NFT
 * offer. Mints assets if needed. Never prints secrets.
 */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ForgeScript,
  MeshTxBuilder,
  resolveScriptHash,
  stringToHex,
} from "@meshsdk/core";

import {
  createWalletFromEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  waitForTx,
} from "../dist/node.js";
import { LoanContract } from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

const PRICE_NUM = 2n;
const PRICE_DEN = 1_000_000n;
const KOL_NAME = "KOL";
const KOL_MINT = 5_000n;
const NFT_PREFIX = "KolatraTestNft";

async function signAndSubmit(built) {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function mintAssets(provider, wallet, network) {
  const changeAddress = await wallet.getChangeAddress();
  const utxos = await wallet.getUtxos();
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
          "Preprod-only Kolatra $KOL test token for market seeds.",
        ),
      },
      [nftName]: {
        name: cip25Text(nftName),
        description: cip25Text(
          "Preprod-only Kolatra test NFT seed offer collateral.",
        ),
      },
    },
  };

  const unsignedTx = await new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
  })
    .setNetwork(typeof network === "string" ? network : "preprod")
    .mint(KOL_MINT.toString(), policyId, kolHex)
    .mintingScript(forgingScript)
    .mint("1", policyId, nftHex)
    .mintingScript(forgingScript)
    .metadataValue(721, metadata)
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit: kolUnit, quantity: KOL_MINT.toString() },
      { unit: nftUnit, quantity: "1" },
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();

  const signedTx = await wallet.signTx(unsignedTx);
  const txHash = await wallet.submitTx(signedTx);
  await waitForTx(provider, txHash, changeAddress);
  return {
    txHash,
    kol: { policyId, assetName: kolHex, label: KOL_NAME },
    nft: { policyId, assetName: nftHex, label: nftName },
  };
}

const env = loadEnv();
if (!env.ok) {
  console.error(`Missing configuration: ${env.missing.join(", ")}`);
  process.exit(1);
}

const deployment = loadDeployment(resolve(offChainRoot, "settings.json"));
if (!deployment) {
  console.error("Missing off-chain/settings.json");
  process.exit(1);
}

const { wallet, provider } = await createWalletFromEnv(env.env);
const network = await resolveNetwork(env.env, provider);
const settings = settingsRefFor(deployment, env.env.networkId);
const loan = new LoanContract({ provider, network, settings });
const address = await wallet.getChangeAddress();
console.log(`reseed_wallet=${address}`);

console.log("step=mint_seed_assets");
const minted = await mintAssets(provider, wallet, network);
console.log(`tx_mint_seed=${minted.txHash}`);
console.log(`kol_policy_id=${minted.kol.policyId}`);
console.log(`nft_asset=${minted.nft.label}`);

const seeds = [
  {
    id: "kol_fast_low",
    principalTotal: 15_000_000n,
    rateBps: 500n,
    durationMs: 3_600_000n,
    minFill: 5_000_000n,
    collateral: minted.kol,
  },
  {
    id: "kol_mid",
    principalTotal: 25_000_000n,
    rateBps: 1_000n,
    durationMs: 7_200_000n,
    minFill: 5_000_000n,
    collateral: minted.kol,
  },
  {
    id: "kol_high_rate",
    principalTotal: 20_000_000n,
    rateBps: 2_000n,
    durationMs: 3_600_000n,
    minFill: 5_000_000n,
    collateral: minted.kol,
  },
  {
    id: "nft_single",
    principalTotal: 10_000_000n,
    rateBps: 1_000n,
    durationMs: 3_600_000n,
    // NFT qty 1: single fill; min_fill = principal
    minFill: 10_000_000n,
    collateral: minted.nft,
    // 1 NFT unit for the full 10 ADA principal
    priceNum: 1n,
    priceDen: 10_000_000n,
  },
];

const offers = [];
for (const seed of seeds) {
  console.log(`step=offer_${seed.id}`);
  const built = await loan.offer(wallet, {
    principalTotal: seed.principalTotal,
    rateBps: seed.rateBps,
    durationMs: seed.durationMs,
    collateral: {
      policyId: seed.collateral.policyId,
      assetName: seed.collateral.assetName,
    },
    priceNum: seed.priceNum ?? PRICE_NUM,
    priceDen: seed.priceDen ?? PRICE_DEN,
    minFill: seed.minFill,
  });
  const txHash = await signAndSubmit(built);
  await waitForTx(provider, txHash, address);
  console.log(`tx_offer_${seed.id}=${txHash}`);
  offers.push({
    id: seed.id,
    txHash,
    principalTotal: seed.principalTotal.toString(),
    rateBps: seed.rateBps.toString(),
    durationMs: seed.durationMs.toString(),
    minFill: seed.minFill.toString(),
    collateralLabel: seed.collateral.label,
    collateralPolicyId: seed.collateral.policyId,
    collateralAssetName: seed.collateral.assetName,
    priceNum: (seed.priceNum ?? PRICE_NUM).toString(),
    priceDen: (seed.priceDen ?? PRICE_DEN).toString(),
    cardanoscan: `https://preprod.cardanoscan.io/transaction/${txHash}`,
  });
}

const reseed = {
  network: "preprod",
  protocol: "v2",
  at: new Date().toISOString(),
  mintTx: minted.txHash,
  offers,
};

if (existsSync(deploymentJson)) {
  const record = JSON.parse(readFileSync(deploymentJson, "utf8"));
  record.reseed = reseed;
  writeFileSync(deploymentJson, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`updated=${deploymentJson}`);
}

console.log(`seeded_offers=${offers.length}`);
console.log("reseed=ok");
