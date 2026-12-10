#!/usr/bin/env node
/**
 * Read off-chain/settings.json and write public preprod deployment refs.
 * Never touches MNEMONIC / skeys.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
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

const record = {
  network: "preprod",
  recordedAt: new Date().toISOString(),
  settings: {
    policyId: ref.policyId,
    tokenName: ref.tokenName,
    address: ref.address,
  },
  deployment: {
    seedUtxo: deployment.seedUtxo,
    authKeyHash: deployment.authKeyHash,
    applyDelay: deployment.applyDelay,
    // Settings NFT / script UTxO lives at `settings.address` after launch.
    settingsScriptAddress: ref.address,
  },
  txs: {
    // Prefer explicit launch tx when provided by the deploy recipe.
    settingsLaunch: launchTx || null,
  },
  explorers: launchTx
    ? {
        settingsLaunch: {
          cardanoscan: `https://preprod.cardanoscan.io/transaction/${launchTx}`,
          cexplorer: `https://preprod.cexplorer.io/tx/${launchTx}`,
        },
        settingsAddress: {
          cardanoscan: `https://preprod.cardanoscan.io/address/${ref.address}`,
          cexplorer: `https://preprod.cexplorer.io/address/${ref.address}`,
        },
      }
    : undefined,
};

// Preserve smoke results from a prior `just smoke-preprod` run.
if (existsSync(outJson)) {
  try {
    const prev = JSON.parse(readFileSync(outJson, "utf8"));
    if (prev.smoke) record.smoke = prev.smoke;
  } catch {
    // ignore corrupt previous file
  }
}

mkdirSync(outDir, { recursive: true });
writeFileSync(outJson, `${JSON.stringify(record, null, 2)}\n`);

const md = `# Preprod deployment

Public Settings identifiers for Cardano **preprod**. Safe to commit.

| Field | Value |
|-------|-------|
| Network | \`preprod\` |
| Settings policy id | \`${ref.policyId}\` |
| Settings token name | \`${ref.tokenName}\` |
| Settings address | \`${ref.address}\` |
| Auth payment key hash | \`${deployment.authKeyHash}\` |
| Apply delay (ms) | \`${deployment.applyDelay}\` |
| Seed UTxO | \`${deployment.seedUtxo.txHash}#${deployment.seedUtxo.outputIndex}\` |
| Recorded at (UTC) | ${record.recordedAt} |

Machine-readable copy: [\`preprod.json\`](./preprod.json).
Off-chain persistence used by the CLI: [\`../off-chain/settings.json\`](../off-chain/settings.json).

Frontend public env (build-time):

\`\`\`bash
VITE_CARDANO_NETWORK=preprod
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
