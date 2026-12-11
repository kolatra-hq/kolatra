#!/usr/bin/env node
/**
 * Auto top-up keeper (preprod): when a seed-owned KOL offer remaining principal
 * is below 100 ₳, cancel + recreate at target; recreate consumed demo NFT offers.
 * Needs MNEMONIC (+ FAUCET_MNEMONIC only if minting missing NFTs). Never prints secrets.
 *
 * Schedule: every 10 minutes (see docs/keeper.md).
 */
import { readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { stringToHex } from "@meshsdk/core";

import {
  createWalletFromEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  waitForTx,
} from "../dist/node.js";
import { LoanContract, decodeLoanDatum, paymentKeyHash } from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";
import {
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsPolicyId,
  testKolAssetNameHex,
} from "../dist/test-assets.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

const TOPUP_THRESHOLD = 100_000_000n; // 100 ADA
const KOL_TARGET_PRINCIPAL = 500_000_000n;
const NFT_BASE_PRINCIPAL = 10_000_000n;

async function signAndSubmit(built) {
  await built.sign();
  await built.submit();
  return built.txHash;
}

function loadSeedTemplates() {
  if (!existsSync(deploymentJson)) return null;
  const record = JSON.parse(readFileSync(deploymentJson, "utf8"));
  return record.reseed?.offers ?? null;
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
const lenderVkh = paymentKeyHash(address);
const policyId = testAssetsPolicyId();
const kolHex = testKolAssetNameHex();

console.log(`keeper_wallet=${address}`);
console.log(`keeper_schedule=every_10_min`);
console.log(`topup_threshold_ada=100`);

const templates = loadSeedTemplates();
const { address: scriptAddress } = loan.getScripts();
const utxos = await provider.fetchAddressUTxOs(scriptAddress);

const ownOffers = [];
for (const utxo of utxos) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind !== "Offer") continue;
  if (datum.lender !== lenderVkh) continue;
  ownOffers.push({ utxo, datum });
}

const actions = [];

// Claim expired Active loans owned by the seed lender (e.g. 2-min demo offer)
const tipMs = Date.now();
for (const utxo of utxos) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind !== "Active") continue;
  if (datum.lender !== lenderVkh) continue;
  if (tipMs <= Number(datum.deadline)) continue;

  console.log(
    `claim_expired=${utxo.input.txHash.slice(0, 16)} deadline=${datum.deadline}`,
  );
  try {
    const claimTx = await signAndSubmit(await loan.claim(wallet, utxo));
    await waitForTx(provider, claimTx, address);
    actions.push({ kind: "claim_expired", claimTx });
    console.log(`tx_claim=${claimTx}`);
  } catch (err) {
    console.error(
      `claim_skip=${utxo.input.txHash.slice(0, 16)} err=${String(err?.message || err).slice(0, 160)}`,
    );
  }
}

// Top up KOL offers under threshold
for (const { utxo, datum } of ownOffers) {
  const isKol =
    datum.collateral.policyId === policyId &&
    datum.collateral.assetName === kolHex;
  if (!isKol) continue;
  if (datum.principalTotal >= TOPUP_THRESHOLD) continue;

  const template =
    templates?.find(
      (o) =>
        o.collateralLabel === TEST_KOL_ASSET_NAME &&
        o.priceNum === datum.priceNum.toString() &&
        o.priceDen === datum.priceDen.toString() &&
        o.rateBps === datum.rateBps.toString() &&
        o.durationMs === datum.durationMs.toString(),
    ) ?? null;

  const target = template
    ? BigInt(template.principalTotal)
    : KOL_TARGET_PRINCIPAL;
  const rateBps = template ? BigInt(template.rateBps) : datum.rateBps;
  const durationMs = template ? BigInt(template.durationMs) : datum.durationMs;
  const minFill = template ? BigInt(template.minFill) : datum.minFill;
  const priceNum = template ? BigInt(template.priceNum) : datum.priceNum;
  const priceDen = template ? BigInt(template.priceDen) : datum.priceDen;

  console.log(
    `topup_kol=${utxo.input.txHash.slice(0, 16)} remaining=${datum.principalTotal} → ${target}`,
  );
  const cancelTx = await signAndSubmit(await loan.cancel(wallet, utxo));
  await waitForTx(provider, cancelTx, address);
  const offerTx = await signAndSubmit(
    await loan.offer(wallet, {
      principalTotal: target,
      rateBps,
      durationMs,
      collateral: {
        policyId: datum.collateral.policyId,
        assetName: datum.collateral.assetName,
      },
      priceNum,
      priceDen,
      minFill,
    }),
  );
  await waitForTx(provider, offerTx, address);
  actions.push({ kind: "kol_topup", cancelTx, offerTx });
  console.log(`tx_topup_cancel=${cancelTx}`);
  console.log(`tx_topup_offer=${offerTx}`);
}

// Recreate missing demo NFT offers
const liveNftNames = new Set();
for (const { datum } of ownOffers) {
  if (datum.collateral.policyId !== policyId) continue;
  if (datum.collateral.assetName === kolHex) continue;
  try {
    const name = Buffer.from(datum.collateral.assetName, "hex").toString("utf8");
    liveNftNames.add(name);
  } catch {
    // ignore
  }
}

for (let i = 0; i < TEST_DEMO_NFT_NAMES.length; i++) {
  const label = TEST_DEMO_NFT_NAMES[i];
  if (liveNftNames.has(label)) continue;

  const template =
    templates?.find((o) => o.collateralLabel === label) ?? null;
  const principalTotal = template
    ? BigInt(template.principalTotal)
    : NFT_BASE_PRINCIPAL + BigInt(i) * 1_000_000n;
  const rateBps = template ? BigInt(template.rateBps) : 1_000n;
  const durationMs = template ? BigInt(template.durationMs) : 86_400_000n;
  const minFill = template ? BigInt(template.minFill) : principalTotal;
  const priceNum = template ? BigInt(template.priceNum) : 1n;
  const priceDen = template
    ? BigInt(template.priceDen)
    : principalTotal;

  console.log(`recreate_nft=${label}`);
  const offerTx = await signAndSubmit(
    await loan.offer(wallet, {
      principalTotal,
      rateBps,
      durationMs,
      collateral: {
        policyId,
        assetName: stringToHex(label),
      },
      priceNum,
      priceDen,
      minFill,
    }),
  );
  await waitForTx(provider, offerTx, address);
  actions.push({ kind: "nft_recreate", label, offerTx });
  console.log(`tx_nft_offer=${offerTx}`);
}

console.log(`keeper_actions=${actions.length}`);
console.log("keeper=ok");
