import { writeFileSync } from "node:fs";

import { getBundledValidators, hasBundledBlueprint } from "./contract.js";
import {
  createSettingsFromEnv,
  createWalletFromEnv,
  DEPLOYMENT_FILE,
  type GiftCardEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  saveDeployment,
  topupOnDevnet,
  waitForTx,
  waitUntil,
} from "./node.js";
import { launchSettings, VALIDITY_FROM_SKEW_MS } from "./settings.js";

// Runnable entry point for `just dev` / `npm start` and Settings commands.
// Loan Mesh builders live in ./contract.ts (`LoanContract`).
//
//   npm start                                  # status: blueprint + env + settings
//   npx tsx src/cli.ts settings-init [delayMs] # launch the Settings instance
//   npx tsx src/cli.ts pause | unpause         # propose + apply the pause flag

async function printStatus(): Promise<void> {
  if (!hasBundledBlueprint()) {
    console.log("No blueprint bundled.");
    console.log(
      "Build the on-chain component first:  just -f ../on-chain/Justfile build",
    );
    return;
  }

  const { loan } = getBundledValidators();
  console.log("Bundled on-chain blueprint:");
  console.log(`  loan (spend): ${loan.length} hex chars`);
  console.log("");

  const env = loadEnv();
  if (!env.ok) {
    console.log("To submit transactions, set the following (see .env.example):");
    for (const key of env.missing) console.log(`  - ${key}`);
    return;
  }

  const deployment = loadDeployment();
  if (deployment === null) {
    console.log("Environment ready. No Settings instance yet; launch one with:");
    console.log("  npx tsx src/cli.ts settings-init");
    return;
  }
  const { settings } = await createSettingsFromEnv({ env: env.env, deployment });
  try {
    const state = await settings.read();
    console.log(`Settings: pause_protocol = ${state.paused}`);
    if (state.pending) {
      const at = new Date(state.pending.applyAfter).toISOString();
      console.log(`  pending: pause_protocol = ${state.pending.paused} (apply after ${at})`);
    }
  } catch (err) {
    console.log(err instanceof Error ? err.message : String(err));
  }
}

function requireEnv(): GiftCardEnv {
  if (!hasBundledBlueprint()) {
    throw new Error(
      "No blueprint bundled. Build on-chain first: " +
        "just -f ../on-chain/Justfile build",
    );
  }
  const env = loadEnv();
  if (!env.ok) {
    throw new Error(
      `Missing required configuration: ${env.missing.join(", ")}. ` +
        "See .env.example.",
    );
  }
  return env.env;
}

async function connect() {
  const env = requireEnv();
  const deployment = loadDeployment();
  if (deployment === null) {
    throw new Error(
      `No Settings instance (${DEPLOYMENT_FILE} missing). Launch one first: ` +
        "npx tsx src/cli.ts settings-init",
    );
  }
  return createSettingsFromEnv({ env, deployment });
}

async function settingsInit(applyDelay: number): Promise<void> {
  const env = requireEnv();
  const { wallet, provider } = await createWalletFromEnv(env);

  const address = await wallet.getChangeAddress();
  if (await topupOnDevnet(provider, address, "10000")) {
    console.log(`Funded ${address.slice(0, 20)}… from the devnet faucet.`);
  }

  const { built, deployment } = await launchSettings({
    provider,
    wallet,
    network: await resolveNetwork(env, provider),
    applyDelay,
  });
  await built.sign();
  await built.submit();
  const { txHash } = built;
  await waitForTx(provider, txHash, address);
  saveDeployment(deployment);
  // Public launch tx for deployments/preprod.* (no secrets).
  writeFileSync("settings-launch.tx", `${txHash}\n`);

  console.log("Settings launched with pause_protocol = false.");
  console.log(`  tx: ${txHash}`);
  console.log(`  saved to ${DEPLOYMENT_FILE}; loans will bind to it.`);
}

async function setPaused(paused: boolean): Promise<void> {
  const { settings, provider, wallet } = await connect();
  const address = await wallet.getChangeAddress();

  const state = await settings.read();
  if (state.paused === paused && state.pending === null) {
    console.log(`Already pause_protocol = ${paused}; nothing to do.`);
    return;
  }

  let applyAfter: number;
  if (state.pending?.paused === paused) {
    applyAfter = state.pending.applyAfter;
    console.log(`pause_protocol = ${paused} is already proposed; applying it.`);
  } else {
    const proposal = await settings.proposePaused(paused);
    await proposal.built.sign();
    await proposal.built.submit();
    const proposeTx = proposal.built.txHash;
    console.log(`Proposed pause_protocol = ${paused}.`);
    console.log(`  tx: ${proposeTx}`);
    await waitForTx(provider, proposeTx, address);
    applyAfter = proposal.applyAfter;
  }

  const applyAt = applyAfter + VALIDITY_FROM_SKEW_MS;
  console.log(`Waiting until ${new Date(applyAt).toISOString()} to apply it…`);
  await waitUntil(provider, applyAt);

  const apply = await settings.apply();
  await apply.sign();
  await apply.submit();
  const applyTx = apply.txHash;
  await waitForTx(provider, applyTx, address);
  console.log(`Applied: pause_protocol = ${paused}.`);
  console.log(`  tx: ${applyTx}`);
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);

  switch (command) {
    case undefined:
    case "status":
      await printStatus();
      break;
    case "settings-init": {
      const delay = Number(args[0] ?? "0");
      if (!Number.isSafeInteger(delay) || delay < 0) {
        throw new Error("usage: settings-init [applyDelayMs]");
      }
      await settingsInit(delay);
      break;
    }
    case "pause":
      await setPaused(true);
      break;
    case "unpause":
      await setPaused(false);
      break;
    default:
      throw new Error(
        `Unknown command "${command}". ` +
          "Use: status | settings-init | pause | unpause",
      );
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
