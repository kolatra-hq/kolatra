#!/usr/bin/env node
/**
 * Cancel open v2 Offer UTxOs owned by the seed wallet, mint shared-policy
 * $KOL + KolatraDemoNft1–3, then reseed market offers (KOL mix + 3 NFT offers).
 * Never prints secrets.
 */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MeshTxBuilder,
  mConStr0,
  stringToHex,
} from "@meshsdk/core";

import {
  createWalletFromEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  waitForTx,
} from "../dist/node.js";
import { LoanContract, decodeLoanDatum } from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";
import {
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsPlutusScript,
  testAssetsPolicyId,
} from "../dist/test-assets.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

const PRICE_NUM = 2n;
const PRICE_DEN = 1_000_000n;
const KOL_MINT = 50_000n;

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

async function signAndSubmit(built) {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function cancelOwnOffers(loan, wallet, provider, address) {
  const { address: scriptAddress } = loan.getScripts();
  const utxos = await provider.fetchAddressUTxOs(scriptAddress);
  const cancelled = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    let datum;
    try {
      datum = decodeLoanDatum(utxo);
    } catch {
      continue;
    }
    if (datum.kind !== "Offer") continue;
    // Only cancel offers this wallet can cancel (lender key).
    try {
      console.log(
        `cancel_candidate=${utxo.input.txHash}#${utxo.input.outputIndex} principal=${datum.principalTotal}`,
      );
      const built = await loan.cancel(wallet, utxo);
      const txHash = await signAndSubmit(built);
      await waitForTx(provider, txHash, address);
      console.log(`tx_cancel=${txHash}`);
      cancelled.push(txHash);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`cancel_skip=${utxo.input.txHash.slice(0, 16)} reason=${msg}`);
    }
  }
  return cancelled;
}

async function mintSharedAssets(provider, wallet, network) {
  const changeAddress = await wallet.getChangeAddress();
  const utxos = await wallet.getUtxos();
  const script = testAssetsPlutusScript();
  const policyId = testAssetsPolicyId();
  const kolHex = stringToHex(TEST_KOL_ASSET_NAME);
  const nftNames = [...TEST_DEMO_NFT_NAMES];
  const kolUnit = `${policyId}${kolHex}`;
  const nftUnits = nftNames.map((n) => `${policyId}${stringToHex(n)}`);
  const redeemer = mConStr0([]);

  const assets = {
    [TEST_KOL_ASSET_NAME]: {
      name: cip25Text("$KOL"),
      description: cip25Text(
        "Preprod-only Kolatra $KOL test token for market seeds.",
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
    .setNetwork(typeof network === "string" ? network : "preprod")
    .mintPlutusScriptV3()
    .mint(KOL_MINT.toString(), policyId, kolHex)
    .mintingScript(script.code)
    .mintRedeemerValue(redeemer);

  for (const name of nftNames) {
    builder = builder
      .mintPlutusScriptV3()
      .mint("1", policyId, stringToHex(name))
      .mintingScript(script.code)
      .mintRedeemerValue(redeemer);
  }

  const unsignedTx = await builder
    .metadataValue(721, metadata)
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit: kolUnit, quantity: KOL_MINT.toString() },
      ...nftUnits.map((unit) => ({ unit, quantity: "1" })),
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();

  const signedTx = await wallet.signTx(unsignedTx);
  const txHash = await wallet.submitTx(signedTx);
  await waitForTx(provider, txHash, changeAddress);
  return {
    txHash,
    policyId,
    kol: {
      policyId,
      assetName: kolHex,
      label: TEST_KOL_ASSET_NAME,
    },
    nfts: nftNames.map((label) => ({
      policyId,
      assetName: stringToHex(label),
      label,
    })),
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

console.log("step=cancel_open_offers");
const cancelTxs = await cancelOwnOffers(loan, wallet, provider, address);
console.log(`cancelled_count=${cancelTxs.length}`);

console.log("step=mint_shared_assets");
const minted = await mintSharedAssets(provider, wallet, network);
console.log(`tx_mint_seed=${minted.txHash}`);
console.log(`shared_policy_id=${minted.policyId}`);

const seeds = [
  {
    id: "kol_1h_low",
    principalTotal: 15_000_000n,
    rateBps: 500n,
    durationMs: 3_600_000n, // 1h
    minFill: 5_000_000n,
    collateral: minted.kol,
  },
  {
    id: "kol_1d_mid",
    principalTotal: 25_000_000n,
    rateBps: 1_000n,
    durationMs: 86_400_000n, // 1 day
    minFill: 5_000_000n,
    collateral: minted.kol,
  },
  {
    id: "kol_3d_high",
    principalTotal: 20_000_000n,
    rateBps: 2_000n,
    durationMs: 259_200_000n, // 3 days
    minFill: 5_000_000n,
    collateral: minted.kol,
  },
  {
    id: "kol_2h_mid",
    principalTotal: 30_000_000n,
    rateBps: 750n,
    durationMs: 7_200_000n, // 2h
    minFill: 5_000_000n,
    collateral: minted.kol,
  },
  ...minted.nfts.map((nft, i) => ({
    id: `nft_${nft.label}`,
    principalTotal: 10_000_000n + BigInt(i) * 1_000_000n,
    rateBps: 1_000n,
    durationMs: 86_400_000n, // 1 day
    minFill: 10_000_000n + BigInt(i) * 1_000_000n,
    collateral: nft,
    priceNum: 1n,
    priceDen: 10_000_000n + BigInt(i) * 1_000_000n,
  })),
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
  sharedPolicyId: minted.policyId,
  mintTx: minted.txHash,
  cancelTxs,
  offers,
};

if (existsSync(deploymentJson)) {
  const record = JSON.parse(readFileSync(deploymentJson, "utf8"));
  record.reseed = reseed;
  record.testAssets = {
    policyId: minted.policyId,
    kolAssetName: TEST_KOL_ASSET_NAME,
    demoNftNames: [...TEST_DEMO_NFT_NAMES],
    note: "Preprod-only always-true minting policy (Aiken test_assets). Anyone may mint.",
  };
  writeFileSync(deploymentJson, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`updated=${deploymentJson}`);
}

console.log(`seeded_offers=${offers.length}`);
console.log("reseed=ok");
