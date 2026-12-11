#!/usr/bin/env node
/**
 * Preprod v2 lifecycle: mint KOL, two partial fills from two wallets, repay,
 * claim after short deadline, cancel remainder. Writes hashes into
 * deployments/preprod.json. Never prints secrets / mnemonics.
 */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  ForgeScript,
  MeshTxBuilder,
  MeshWallet,
  resolveScriptHash,
  stringToHex,
} from "@meshsdk/core";

import {
  createWalletFromEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  waitForTx,
  waitUntil,
} from "../dist/node.js";
import {
  decodeLoanDatum,
  LoanContract,
  requiredCollateral,
} from "../dist/contract.js";
import { settingsRefFor, VALIDITY_FROM_SKEW_MS } from "../dist/settings.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

const RATE_BPS = 1_000n;
/** 2 KOL units per ADA. */
const PRICE_NUM = 2n;
const PRICE_DEN = 1_000_000n;
const MIN_FILL = 5_000_000n;
const PARTIAL_PRINCIPAL = 20_000_000n;
const FILL = 5_000_000n;
const CLAIM_DURATION_MS = 90_000n;
const REPAY_DURATION_MS = 3_600_000n;
const VALIDITY_WIDTH_MS = 30 * 60 * 1000;
const ASSET_NAME = "KOL";
const MINT_QTY = 10_000n;
const FUND_LOVELACE = 30_000_000n;

async function signAndSubmit(built) {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function brewWallet(provider, networkId) {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const address = await wallet.getChangeAddress();
  return { wallet, address };
}

async function mintKol(provider, wallet, network) {
  const changeAddress = await wallet.getChangeAddress();
  const utxos = await wallet.getUtxos();
  const forgingScript = ForgeScript.withOneSignature(changeAddress);
  const policyId = resolveScriptHash(forgingScript);
  const assetName = stringToHex(ASSET_NAME);
  const unit = `${policyId}${assetName}`;

  const unsignedTx = await new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
  })
    .setNetwork(typeof network === "string" ? network : "preprod")
    .mint(MINT_QTY.toString(), policyId, assetName)
    .mintingScript(forgingScript)
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit, quantity: MINT_QTY.toString() },
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();

  const signedTx = await wallet.signTx(unsignedTx);
  const txHash = await wallet.submitTx(signedTx);
  await waitForTx(provider, txHash, changeAddress);
  return { policyId, assetName, unit, txHash };
}

async function fundBorrower(
  provider,
  network,
  fromWallet,
  toAddress,
  kolUnit,
  kolQty,
) {
  const changeAddress = await fromWallet.getChangeAddress();
  const utxos = await fromWallet.getUtxos();
  const unsignedTx = await new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
  })
    .setNetwork(typeof network === "string" ? network : "preprod")
    .txOut(toAddress, [
      { unit: "lovelace", quantity: FUND_LOVELACE.toString() },
      { unit: kolUnit, quantity: kolQty.toString() },
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();
  const signedTx = await fromWallet.signTx(unsignedTx);
  const txHash = await fromWallet.submitTx(signedTx);
  await waitForTx(provider, txHash, changeAddress);
  await waitForTx(provider, txHash, toAddress);
  return txHash;
}

function explorer(txHash) {
  return {
    cardanoscan: `https://preprod.cardanoscan.io/transaction/${txHash}`,
    cexplorer: `https://preprod.cexplorer.io/tx/${txHash}`,
  };
}

const env = loadEnv();
if (!env.ok) {
  console.error(`Missing configuration: ${env.missing.join(", ")}`);
  process.exit(1);
}

const deployment = loadDeployment(resolve(offChainRoot, "settings.json"));
if (!deployment) {
  console.error("Missing off-chain/settings.json — run just deploy-preprod first.");
  process.exit(1);
}

const { wallet: lender, provider } = await createWalletFromEnv(env.env);
const network = await resolveNetwork(env.env, provider);
const settings = settingsRefFor(deployment, env.env.networkId);
const loan = new LoanContract({ provider, network, settings });
const scripts = loan.getScripts();

const lenderAddress = await lender.getChangeAddress();
console.log(`lender=${lenderAddress}`);
console.log(`loan_address=${scripts.address}`);
console.log(`loan_script_hash=${scripts.scriptHash}`);

console.log("step=mint_kol");
const minted = await mintKol(provider, lender, network);
const collateral = { policyId: minted.policyId, assetName: minted.assetName };
console.log(`tx_mint_kol=${minted.txHash}`);
console.log(`kol_policy_id=${minted.policyId}`);

const needPerFill = requiredCollateral(FILL, PRICE_NUM, PRICE_DEN);
const kolPerBorrower = needPerFill * 4n;

console.log("step=brew_borrowers");
const b1 = await brewWallet(provider, env.env.networkId);
const b2 = await brewWallet(provider, env.env.networkId);
console.log(`borrower1=${b1.address}`);
console.log(`borrower2=${b2.address}`);

console.log("step=fund_borrower1");
const fund1 = await fundBorrower(
  provider,
  network,
  lender,
  b1.address,
  minted.unit,
  kolPerBorrower,
);
console.log(`tx_fund_borrower1=${fund1}`);

console.log("step=fund_borrower2");
const fund2 = await fundBorrower(
  provider,
  network,
  lender,
  b2.address,
  minted.unit,
  kolPerBorrower,
);
console.log(`tx_fund_borrower2=${fund2}`);

console.log("step=offer_partial");
const offerPartialTx = await loan.offer(lender, {
  principalTotal: PARTIAL_PRINCIPAL,
  rateBps: RATE_BPS,
  durationMs: REPAY_DURATION_MS,
  collateral,
  priceNum: PRICE_NUM,
  priceDen: PRICE_DEN,
  minFill: MIN_FILL,
});
const offerPartialHash = await signAndSubmit(offerPartialTx);
await waitForTx(provider, offerPartialHash, lenderAddress);
console.log(`tx_offer_partial=${offerPartialHash}`);

let offerUtxo = await loan.getLoanUtxo(offerPartialHash, "Offer");
if (!offerUtxo) throw new Error("partial offer UTxO missing");

console.log("step=borrow_fill1");
const borrow1Tx = await loan.borrow(b1.wallet, offerUtxo, FILL, {
  widthMs: VALIDITY_WIDTH_MS,
});
const borrow1Hash = await signAndSubmit(borrow1Tx);
await waitForTx(provider, borrow1Hash, b1.address);
console.log(`tx_borrow_fill1=${borrow1Hash}`);

const active1 = await loan.getLoanUtxo(borrow1Hash, "Active");
offerUtxo = await loan.getLoanUtxo(borrow1Hash, "Offer");
if (!active1) throw new Error("active1 missing");
if (!offerUtxo) throw new Error("continuing offer after fill1 missing");

console.log("step=borrow_fill2");
const borrow2Tx = await loan.borrow(b2.wallet, offerUtxo, FILL, {
  widthMs: VALIDITY_WIDTH_MS,
});
const borrow2Hash = await signAndSubmit(borrow2Tx);
await waitForTx(provider, borrow2Hash, b2.address);
console.log(`tx_borrow_fill2=${borrow2Hash}`);

const active2 = await loan.getLoanUtxo(borrow2Hash, "Active");
offerUtxo = await loan.getLoanUtxo(borrow2Hash, "Offer");
if (!active2) throw new Error("active2 missing");
if (!offerUtxo) throw new Error("continuing offer after fill2 missing");

console.log("step=repay_fill1");
const repayTx = await loan.repay(b1.wallet, active1, {
  widthMs: VALIDITY_WIDTH_MS,
});
const repayHash = await signAndSubmit(repayTx);
await waitForTx(provider, repayHash, b1.address);
console.log(`tx_repay=${repayHash}`);

console.log("step=offer_claim");
const offerClaimTx = await loan.offer(lender, {
  principalTotal: FILL,
  rateBps: RATE_BPS,
  durationMs: CLAIM_DURATION_MS,
  collateral,
  priceNum: PRICE_NUM,
  priceDen: PRICE_DEN,
  minFill: FILL,
});
const offerClaimHash = await signAndSubmit(offerClaimTx);
await waitForTx(provider, offerClaimHash, lenderAddress);
console.log(`tx_offer_claim=${offerClaimHash}`);

const claimOffer = await loan.getLoanUtxo(offerClaimHash, "Offer");
if (!claimOffer) throw new Error("claim offer missing");

console.log("step=borrow_claim");
const borrowClaimTx = await loan.borrow(b2.wallet, claimOffer, FILL, {
  widthMs: VALIDITY_WIDTH_MS,
});
const borrowClaimHash = await signAndSubmit(borrowClaimTx);
await waitForTx(provider, borrowClaimHash, b2.address);
console.log(`tx_borrow_claim=${borrowClaimHash}`);

const claimActive = await loan.getLoanUtxo(borrowClaimHash, "Active");
if (!claimActive) throw new Error("claim active missing");
const claimDatum = decodeLoanDatum(claimActive);
if (claimDatum.kind !== "Active") throw new Error("expected Active for claim");

console.log(`step=wait_deadline deadline_ms=${claimDatum.deadline}`);
await waitUntil(provider, claimDatum.deadline + 1 + VALIDITY_FROM_SKEW_MS);

console.log("step=claim");
const claimTx = await loan.claim(lender, claimActive);
const claimHash = await signAndSubmit(claimTx);
await waitForTx(provider, claimHash, lenderAddress);
console.log(`tx_claim=${claimHash}`);

console.log("step=cancel_remainder");
const cancelTx = await loan.cancel(lender, offerUtxo);
const cancelHash = await signAndSubmit(cancelTx);
await waitForTx(provider, cancelHash, lenderAddress);
console.log(`tx_cancel=${cancelHash}`);

const lifecycle = {
  network: "preprod",
  protocol: "v2",
  at: new Date().toISOString(),
  loan: {
    scriptHash: scripts.scriptHash,
    address: scripts.address,
  },
  collateral: {
    policyId: collateral.policyId,
    assetName: collateral.assetName,
    assetLabel: ASSET_NAME,
    priceNum: PRICE_NUM.toString(),
    priceDen: PRICE_DEN.toString(),
  },
  wallets: {
    lender: lenderAddress,
    borrower1: b1.address,
    borrower2: b2.address,
  },
  txs: {
    mintKol: minted.txHash,
    fundBorrower1: fund1,
    fundBorrower2: fund2,
    offerPartial: offerPartialHash,
    borrowFill1: borrow1Hash,
    borrowFill2: borrow2Hash,
    repay: repayHash,
    offerClaim: offerClaimHash,
    borrowClaim: borrowClaimHash,
    claim: claimHash,
    cancel: cancelHash,
  },
  explorers: {
    offerPartial: explorer(offerPartialHash),
    borrowFill1: explorer(borrow1Hash),
    borrowFill2: explorer(borrow2Hash),
    repay: explorer(repayHash),
    claim: explorer(claimHash),
    cancel: explorer(cancelHash),
  },
};

if (existsSync(deploymentJson)) {
  const record = JSON.parse(readFileSync(deploymentJson, "utf8"));
  record.lifecycle = lifecycle;
  // Keep smoke aligned with core repay path from this run.
  record.smoke = {
    network: "preprod",
    protocol: "v2",
    at: lifecycle.at,
    txs: {
      offer: offerPartialHash,
      borrow: borrow1Hash,
      repay: repayHash,
    },
    explorers: {
      offer: explorer(offerPartialHash),
      borrow: explorer(borrow1Hash),
      repay: explorer(repayHash),
    },
  };
  writeFileSync(deploymentJson, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`updated=${deploymentJson}`);
} else {
  console.error(`Missing ${deploymentJson} — run record-preprod-deployment first.`);
  process.exit(1);
}

console.log("lifecycle=ok");
