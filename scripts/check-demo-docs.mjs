#!/usr/bin/env node
/**
 * Assert every 64-hex tx hash in docs/demo.md appears in deployments/preprod.json.
 * Also require Cardanoscan preprod links for those hashes. No network calls.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const demoPath = join(root, "docs", "demo.md");
const deploymentPath = join(root, "deployments", "preprod.json");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

if (!existsSync(demoPath)) fail("missing docs/demo.md");
if (!existsSync(deploymentPath)) fail("missing deployments/preprod.json");

if (errors.length) {
  console.error("demo docs check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const demo = readFileSync(demoPath, "utf8");
const deploymentRaw = readFileSync(deploymentPath, "utf8");
const deployment = JSON.parse(deploymentRaw);

const hashRe = /\b[0-9a-f]{64}\b/gi;
const demoHashes = [...new Set((demo.match(hashRe) ?? []).map((h) => h.toLowerCase()))];

if (demoHashes.length === 0) {
  fail("docs/demo.md contains no 64-hex transaction hashes");
}

function collectStrings(value, out = []) {
  if (typeof value === "string") {
    out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return out;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
  return out;
}

const known = new Set();
for (const s of collectStrings(deployment)) {
  for (const m of s.match(hashRe) ?? []) known.add(m.toLowerCase());
}

for (const hash of demoHashes) {
  if (!known.has(hash)) {
    fail(`docs/demo.md hash not in deployments/preprod.json: ${hash}`);
  }
  const cardanoscan = `https://preprod.cardanoscan.io/transaction/${hash}`;
  if (!demo.includes(cardanoscan)) {
    fail(`docs/demo.md missing Cardanoscan link for ${hash}`);
  }
}

const requiredSteps = ["Settings", "Offer", "Borrow", "Repay"];
for (const step of requiredSteps) {
  if (!demo.includes(step)) fail(`docs/demo.md missing step label: ${step}`);
}

// Claim/Cancel only when recorded — refuse invented hashes for absent keys.
const smokeTxs = deployment?.smoke?.txs ?? {};
for (const key of ["claim", "cancel"]) {
  if (smokeTxs[key]) {
    const hash = String(smokeTxs[key]).toLowerCase();
    if (!demoHashes.includes(hash)) {
      fail(`deployments/preprod.json records smoke.${key} but docs/demo.md omits it`);
    }
  }
}

if (errors.length) {
  console.error("demo docs check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `demo docs check ok (${demoHashes.length} tx hash(es) ⊆ deployments/preprod.json)`,
);
