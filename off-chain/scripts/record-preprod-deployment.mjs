#!/usr/bin/env node
/**
 * Read off-chain/settings.json and write public preprod deployment refs,
 * including the parameterised loan script hash/address and Settings NFT UTxO.
 * Never touches MNEMONIC / skeys.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  applyParamsToScript,
  resolveScriptHash,
  serializePlutusScript,
} from "@meshsdk/core";

import { getBundledValidators } from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentPath = resolve(offChainRoot, "settings.json");
const outDir = resolve(repoRoot, "deployments");
const outJson = resolve(outDir, "preprod.json");
const outMd = resolve(outDir, "preprod.md");

if (!existsSync(deploymentPath)) {
  console.error(`Missing ${deploymentPath}. Run settings-init first.`);
  process.exit(1);
}

const deployment = JSON.parse(readFileSync(deploymentPath, "utf8"));
const ref = settingsRefFor(deployment, 0);

function readLaunchTx() {
  const fromEnv = (process.env.SETTINGS_LAUNCH_TX ?? "").trim();
  if (fromEnv) return fromEnv;
  const launchFile = resolve(offChainRoot, "settings-launch.tx");
  if (existsSync(launchFile)) {
    return readFileSync(launchFile, "utf8").trim();
  }
  return "";
}

const launchTx = readLaunchTx();

const { loan } = getBundledValidators();
const parameterized = applyParamsToScript(loan, [ref.policyId, ref.tokenName]);
const loanScriptHash = resolveScriptHash(parameterized, "V3");
const loanAddress = serializePlutusScript(
  { code: parameterized, version: "V3" },
  undefined,
  0,
  false,
).address;

/** Settings NFT UTxO after launch (loan Borrow reads pause from this). */
const settingsNftUtxo = launchTx
  ? { txHash: launchTx, outputIndex: 0, address: ref.address }
  : null;

const record = {
  network: "preprod",
  recordedAt: new Date().toISOString(),
  settings: {
    policyId: ref.policyId,
    tokenName: ref.tokenName,
    address: ref.address,
  },
  loan: {
    scriptHash: loanScriptHash,
    address: loanAddress,
  },
  deployment: {
    seedUtxo: deployment.seedUtxo,
    authKeyHash: deployment.authKeyHash,
    applyDelay: deployment.applyDelay,
    settingsScriptAddress: ref.address,
  },
  referenceScriptUtxos: {
    // Not a Plutus reference-script input; the Settings NFT UTxO the loan
    // validator reads on Borrow for pause_protocol.
    settingsNft: settingsNftUtxo,
  },
  txs: {
    settingsLaunch: launchTx || null,
  },
  explorers: {
    settingsLaunch: launchTx
      ? {
          cardanoscan: `https://preprod.cardanoscan.io/transaction/${launchTx}`,
          cexplorer: `https://preprod.cexplorer.io/tx/${launchTx}`,
        }
      : undefined,
    settingsAddress: {
      cardanoscan: `https://preprod.cardanoscan.io/address/${ref.address}`,
      cexplorer: `https://preprod.cexplorer.io/address/${ref.address}`,
    },
    loanAddress: {
      cardanoscan: `https://preprod.cardanoscan.io/address/${loanAddress}`,
      cexplorer: `https://preprod.cexplorer.io/address/${loanAddress}`,
    },
  },
};

// Preserve prior smoke / lifecycle / reseed / legacy cancel results.
if (existsSync(outJson)) {
  try {
    const prev = JSON.parse(readFileSync(outJson, "utf8"));
    if (prev.smoke) record.smoke = prev.smoke;
    if (prev.lifecycle) record.lifecycle = prev.lifecycle;
    if (prev.reseed) record.reseed = prev.reseed;
    if (prev.legacyLoan) record.legacyLoan = prev.legacyLoan;
    if (prev.legacyLoanV2) record.legacyLoanV2 = prev.legacyLoanV2;
    // When the loan script hash changes (v2→v3), keep prior address as legacyLoanV2.
    if (
      prev.loan?.address &&
      prev.loan.address !== loanAddress &&
      prev.loan.scriptHash !== loanScriptHash
    ) {
      record.legacyLoanV2 = {
        ...(prev.legacyLoanV2 ?? {}),
        address: prev.loan.address,
        scriptHash: prev.loan.scriptHash ?? null,
        supersededAt: record.recordedAt,
      };
    }
  } catch {
    // ignore corrupt previous file
  }
}

mkdirSync(outDir, { recursive: true });
writeFileSync(outJson, `${JSON.stringify(record, null, 2)}\n`);

const smokeRows = record.smoke?.txs
  ? `| Offer | [\`${record.smoke.txs.offer}\`](https://preprod.cardanoscan.io/transaction/${record.smoke.txs.offer}) |
| Borrow | [\`${record.smoke.txs.borrow}\`](https://preprod.cardanoscan.io/transaction/${record.smoke.txs.borrow}) |
| Repay | [\`${record.smoke.txs.repay}\`](https://preprod.cardanoscan.io/transaction/${record.smoke.txs.repay}) |`
  : "| _(run `just smoke-preprod` or `just lifecycle-preprod`)_ | |";

const life = record.lifecycle?.txs;
const lifecycleRows = life
  ? `| Offer (partial) | [\`${life.offerPartial}\`](https://preprod.cardanoscan.io/transaction/${life.offerPartial}) |
| Borrow fill 1 | [\`${life.borrowFill1}\`](https://preprod.cardanoscan.io/transaction/${life.borrowFill1}) |
| Borrow fill 2 | [\`${life.borrowFill2}\`](https://preprod.cardanoscan.io/transaction/${life.borrowFill2}) |
| Repay | [\`${life.repay}\`](https://preprod.cardanoscan.io/transaction/${life.repay}) |
| Claim | [\`${life.claim}\`](https://preprod.cardanoscan.io/transaction/${life.claim}) |
| Cancel remainder | [\`${life.cancel}\`](https://preprod.cardanoscan.io/transaction/${life.cancel}) |`
  : "| _(run `just lifecycle-preprod`)_ | |";

const md = `# Preprod deployment

Public identifiers for Cardano **preprod**. Safe to commit.

| Field | Value |
|-------|-------|
| Network | \`preprod\` |
| Protocol | v3 (Offer/Loan thread NFTs, native-asset collateral, partial fills) |
| Settings policy id | \`${ref.policyId}\` |
| Settings token name | \`${ref.tokenName}\` |
| Settings script address | \`${ref.address}\` |
| Loan script hash | \`${loanScriptHash}\` |
| Loan script address | \`${loanAddress}\` |
| Settings NFT UTxO | \`${settingsNftUtxo ? `${settingsNftUtxo.txHash}#${settingsNftUtxo.outputIndex}` : "(pending launch)"}\` |
| Auth payment key hash | \`${deployment.authKeyHash}\` |
| Apply delay (ms) | \`${deployment.applyDelay}\` |
| Seed UTxO | \`${deployment.seedUtxo.txHash}#${deployment.seedUtxo.outputIndex}\` |
| Settings launch tx | ${launchTx ? `[\`${launchTx}\`](https://preprod.cardanoscan.io/transaction/${launchTx})` : "_(pending)_"} |
| Recorded at (UTC) | ${record.recordedAt} |

## Smoke

| Step | Tx |
|------|-----|
${smokeRows}

## Lifecycle (v3)

| Step | Tx |
|------|-----|
${lifecycleRows}

Machine-readable copy: [\`preprod.json\`](./preprod.json).  
Off-chain persistence: [\`../off-chain/settings.json\`](../off-chain/settings.json).  
Summary + Pages settings: [\`README.md\`](./README.md).

Frontend public env (build-time):

\`\`\`bash
VITE_CARDANO_NETWORK=preprod
VITE_BLOCKFROST_API_URL=/api/blockfrost
VITE_SETTINGS_POLICY_ID=${ref.policyId}
VITE_SETTINGS_TOKEN_NAME=${ref.tokenName}
VITE_SETTINGS_ADDRESS=${ref.address}
\`\`\`
`;

writeFileSync(outMd, md);
console.log(`Wrote ${outJson}`);
console.log(`Wrote ${outMd}`);
console.log(`settings_policy_id=${ref.policyId}`);
console.log(`settings_token_name=${ref.tokenName}`);
console.log(`settings_address=${ref.address}`);
console.log(`loan_script_hash=${loanScriptHash}`);
console.log(`loan_address=${loanAddress}`);
