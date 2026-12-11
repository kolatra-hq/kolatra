#!/usr/bin/env node
/**
 * Read-only preprod status: Settings pause flag + loan script UTxOs (decoded).
 * Loads provider key from root `.env.local` / `off-chain/.env` (never prints it).
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { createProvider, loadProviderEnv } from "../dist/node.js";
import {
  decodeLoanStatusRow,
  decodePauseFlag,
  pickSettingsUtxo,
} from "../dist/preprod-status.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf-8"));
}

const providerEnv = loadProviderEnv();
if (!providerEnv.ok) {
  console.error(`Missing configuration: ${providerEnv.missing.join(", ")}`);
  console.error(
    "Set DEMETER_API_KEY or BLOCKFROST_PROJECT_ID in .env.local or off-chain/.env (never commit).",
  );
  process.exit(1);
}

if (!existsSync(deploymentJson)) {
  console.error(
    `Missing ${deploymentJson}. Run just deploy-preprod / just record-preprod-deployment first.`,
  );
  process.exit(1);
}

const publicDeployment = readJson(deploymentJson);
const settingsAddress = publicDeployment?.settings?.address;
const loanAddress = publicDeployment?.loan?.address;
if (!settingsAddress || !loanAddress) {
  console.error("deployments/preprod.json is missing settings.address or loan.address");
  process.exit(1);
}

const { env } = providerEnv;
const provider = createProvider(env.provider);

console.log(`network=${env.network}`);
console.log(`provider_key_source=${env.keySource}`);
console.log(`settings_address=${settingsAddress}`);
console.log(`loan_address=${loanAddress}`);

const tipBlock = await provider.get("blocks/latest");
const tipMs = Number(tipBlock.time) * 1000;
console.log(`tip_time=${new Date(tipMs).toISOString()}`);

const settingsUtxos = await provider.fetchAddressUTxOs(settingsAddress);
const settingsUtxo = pickSettingsUtxo(settingsUtxos);
if (!settingsUtxo?.output.plutusData) {
  console.log("settings_utxos=0");
  console.log("pause_protocol=unknown");
} else {
  const ref = `${settingsUtxo.input.txHash}#${settingsUtxo.input.outputIndex}`;
  console.log(`settings_utxo=${ref}`);
  console.log(`settings_utxo_count=${settingsUtxos.length}`);
  const state = decodePauseFlag(settingsUtxo.output.plutusData);
  console.log(`pause_protocol=${state.paused}`);
  if (state.pending) {
    console.log(
      `pause_pending=${state.pending.paused} apply_after=${new Date(state.pending.applyAfter).toISOString()}`,
    );
  }
}

const loanUtxos = await provider.fetchAddressUTxOs(loanAddress);
console.log(`loan_utxo_count=${loanUtxos.length}`);

const rows = [];
for (const utxo of loanUtxos) {
  if (!utxo.output.plutusData) continue;
  try {
    rows.push(decodeLoanStatusRow(utxo, tipMs));
  } catch (err) {
    const ref = `${utxo.input.txHash}#${utxo.input.outputIndex}`;
    console.log(
      `loan_decode_error ref=${ref} message=${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

const open = rows.filter((r) => r.state === "open").length;
const active = rows.filter((r) => r.state === "active").length;
const claimable = rows.filter((r) => r.state === "claimable").length;
console.log(`loan_open=${open}`);
console.log(`loan_active=${active}`);
console.log(`loan_claimable=${claimable}`);

for (const row of rows) {
  if (row.kind === "Offer") {
    console.log(
      `loan state=${row.state} kind=Offer ref=${row.ref} lovelace=${row.lovelace} principal=${row.principal} rate_bps=${row.rateBps} duration_ms=${row.durationMs} min_collateral=${row.minCollateral} lender=${row.lender}`,
    );
  } else {
    console.log(
      `loan state=${row.state} kind=Active ref=${row.ref} lovelace=${row.lovelace} principal=${row.principal} rate_bps=${row.rateBps} collateral=${row.collateral} deadline=${row.deadline} lender=${row.lender} borrower=${row.borrower}`,
    );
  }
}
