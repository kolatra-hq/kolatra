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
  },
};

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
