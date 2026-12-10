#!/usr/bin/env node
/**
 * Preprod smoke: offer → borrow → repay using Demeter + MNEMONIC from env files.
 * Never prints secrets. Prints step labels + tx hashes only.
 */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  createWalletFromEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  waitForTx,
} from "../dist/node.js";
import {
  decodeLoanDatum,
  LoanContract,
} from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

const PRINCIPAL = 5_000_000n;
const RATE_BPS = 1_000n;
const DURATION_MS = 3_600_000n; // 1h — repay before claim window
const MIN_COLLATERAL = 8_000_000n;
const COLLATERAL = 8_000_000n;
const VALIDITY_WIDTH_MS = 30 * 60 * 1000;

async function signAndSubmit(built) {
  await built.sign();
  await built.submit();
  return built.txHash;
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

const { wallet, provider } = await createWalletFromEnv(env.env);
const network = await resolveNetwork(env.env, provider);
const settings = settingsRefFor(deployment, env.env.networkId);
const loan = new LoanContract({ provider, network, settings });

const address = await wallet.getChangeAddress();
console.log(`smoke_wallet=${address}`);

console.log("step=offer");
const offerTx = await loan.offer(wallet, {
  principal: PRINCIPAL,
  rateBps: RATE_BPS,
  durationMs: DURATION_MS,
  minCollateral: MIN_COLLATERAL,
});
const offerHash = await signAndSubmit(offerTx);
await waitForTx(provider, offerHash, address);
console.log(`tx_offer=${offerHash}`);

const offerUtxo = await loan.getLoanUtxo(offerHash);
if (!offerUtxo) throw new Error("Offer UTxO not found");
const offerDatum = decodeLoanDatum(offerUtxo);
if (offerDatum.kind !== "Offer") throw new Error("Expected Offer datum");

console.log("step=borrow");
const borrowTx = await loan.borrow(wallet, offerUtxo, COLLATERAL, {
  widthMs: VALIDITY_WIDTH_MS,
});
const borrowHash = await signAndSubmit(borrowTx);
await waitForTx(provider, borrowHash, address);
console.log(`tx_borrow=${borrowHash}`);

const activeUtxo = await loan.getLoanUtxo(borrowHash);
if (!activeUtxo) throw new Error("Active UTxO not found");
const activeDatum = decodeLoanDatum(activeUtxo);
if (activeDatum.kind !== "Active") throw new Error("Expected Active datum");

console.log("step=repay");
const repayTx = await loan.repay(wallet, activeUtxo, {
  widthMs: VALIDITY_WIDTH_MS,
});
const repayHash = await signAndSubmit(repayTx);
await waitForTx(provider, repayHash, address);
console.log(`tx_repay=${repayHash}`);

const smoke = {
  network: "preprod",
  at: new Date().toISOString(),
  txs: {
    offer: offerHash,
    borrow: borrowHash,
    repay: repayHash,
  },
  explorers: {
    offer: {
      cardanoscan: `https://preprod.cardanoscan.io/transaction/${offerHash}`,
      cexplorer: `https://preprod.cexplorer.io/tx/${offerHash}`,
    },
    borrow: {
      cardanoscan: `https://preprod.cardanoscan.io/transaction/${borrowHash}`,
      cexplorer: `https://preprod.cexplorer.io/tx/${borrowHash}`,
    },
    repay: {
      cardanoscan: `https://preprod.cardanoscan.io/transaction/${repayHash}`,
      cexplorer: `https://preprod.cexplorer.io/tx/${repayHash}`,
    },
  },
};

if (existsSync(deploymentJson)) {
  const record = JSON.parse(readFileSync(deploymentJson, "utf8"));
  record.smoke = smoke;
  writeFileSync(deploymentJson, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`updated=${deploymentJson}`);
}

console.log("smoke=ok");
