#!/usr/bin/env node
/**
 * Read-only recorded preprod demo printer.
 * Reads deployments/preprod.json only — no API keys, no MNEMONIC, no network.
 *
 * Usage: node scripts/demo-recorded.mjs
 *        just demo
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const deploymentPath = join(root, "deployments", "preprod.json");

/** @typedef {{ step: string; txHash: string; cardanoscan: string }} DemoStep */

/**
 * Build ordered demo steps from a preprod deployment record.
 * @param {unknown} deployment
 * @returns {DemoStep[]}
 */
export function buildDemoSteps(deployment) {
  if (!deployment || typeof deployment !== "object") {
    throw new Error("deployment must be an object");
  }
  const d = /** @type {Record<string, any>} */ (deployment);
  const steps = [];

  const settingsHash =
    d.txs?.settingsLaunch ?? d.referenceScriptUtxos?.settingsNft?.txHash;
  if (!settingsHash || typeof settingsHash !== "string") {
    throw new Error("missing settings launch tx in deployments/preprod.json");
  }
  steps.push({
    step: "Settings",
    txHash: settingsHash,
    cardanoscan:
      d.explorers?.settingsLaunch?.cardanoscan ??
      `https://preprod.cardanoscan.io/transaction/${settingsHash}`,
  });

  const smokeTxs = d.smoke?.txs ?? {};
  const smokeExplorers = d.smoke?.explorers ?? {};
  for (const key of ["offer", "borrow", "repay"]) {
    const hash = smokeTxs[key];
    if (!hash || typeof hash !== "string") {
      throw new Error(`missing smoke.txs.${key} in deployments/preprod.json`);
    }
    const label = key.charAt(0).toUpperCase() + key.slice(1);
    steps.push({
      step: label,
      txHash: hash,
      cardanoscan:
        smokeExplorers[key]?.cardanoscan ??
        `https://preprod.cardanoscan.io/transaction/${hash}`,
    });
  }

  for (const key of ["claim", "cancel"]) {
    const hash = smokeTxs[key];
    if (!hash || typeof hash !== "string") continue;
    const label = key.charAt(0).toUpperCase() + key.slice(1);
    steps.push({
      step: label,
      txHash: hash,
      cardanoscan:
        smokeExplorers[key]?.cardanoscan ??
        `https://preprod.cardanoscan.io/transaction/${hash}`,
    });
  }

  return steps;
}

/**
 * Format steps as plain text for the terminal.
 * @param {DemoStep[]} steps
 * @param {{ network?: string; recordedAt?: string }} meta
 */
export function formatDemoOutput(steps, meta = {}) {
  const lines = [
    "Kolatra recorded preprod demo (read-only)",
    meta.network ? `network: ${meta.network}` : null,
    meta.recordedAt ? `recordedAt: ${meta.recordedAt}` : null,
    "source: deployments/preprod.json",
    "no keys / MNEMONIC required",
    "",
  ].filter((x) => x !== null);

  for (const s of steps) {
    lines.push(`step=${s.step}`);
    lines.push(`  tx=${s.txHash}`);
    lines.push(`  cardanoscan=${s.cardanoscan}`);
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function runDemoRecorded(path = deploymentPath) {
  if (!existsSync(path)) {
    throw new Error(`Missing ${path}`);
  }
  const deployment = JSON.parse(readFileSync(path, "utf8"));
  const steps = buildDemoSteps(deployment);
  return formatDemoOutput(steps, {
    network: deployment.network,
    recordedAt: deployment.recordedAt,
  });
}

const invokedDirectly = process.argv[1]
  ? fileURLToPath(import.meta.url) === join(process.argv[1])
  : false;

// Windows may resolve argv[1] with different casing / separators.
const invoked =
  invokedDirectly ||
  (process.argv[1] &&
    normalizePath(process.argv[1]).endsWith("/scripts/demo-recorded.mjs"));

function normalizePath(p) {
  return p.replaceAll("\\", "/").toLowerCase();
}

if (invoked) {
  try {
    process.stdout.write(runDemoRecorded());
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}
