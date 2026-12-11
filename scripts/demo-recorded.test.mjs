#!/usr/bin/env node
/**
 * Unit checks for scripts/demo-recorded.mjs (no network, no secrets).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildDemoSteps,
  formatDemoOutput,
  runDemoRecorded,
} from "./demo-recorded.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const deployment = JSON.parse(
  readFileSync(join(root, "deployments", "preprod.json"), "utf8"),
);

const steps = buildDemoSteps(deployment);
assert.equal(steps.length, 4);
assert.deepEqual(
  steps.map((s) => s.step),
  ["Settings", "Offer", "Borrow", "Repay"],
);
assert.equal(steps[0].txHash, deployment.txs.settingsLaunch);
assert.equal(steps[1].txHash, deployment.smoke.txs.offer);
assert.equal(steps[2].txHash, deployment.smoke.txs.borrow);
assert.equal(steps[3].txHash, deployment.smoke.txs.repay);
for (const s of steps) {
  assert.match(s.txHash, /^[0-9a-f]{64}$/i);
  assert.equal(
    s.cardanoscan,
    `https://preprod.cardanoscan.io/transaction/${s.txHash}`,
  );
}

const text = runDemoRecorded();
assert.match(text, /read-only/);
assert.match(text, /no keys \/ MNEMONIC required/);
assert.match(text, /step=Settings/);
assert.match(text, /step=Offer/);
assert.match(text, /step=Borrow/);
assert.match(text, /step=Repay/);
assert.doesNotMatch(text, /MNEMONIC=/);
assert.doesNotMatch(text, /DEMETER_API_KEY=/);
assert.doesNotMatch(text, /BLOCKFROST_PROJECT_ID=/);

const formatted = formatDemoOutput(steps, { network: "preprod" });
assert.match(formatted, /network: preprod/);

assert.throws(() => buildDemoSteps({}), /missing settings launch/);
assert.throws(
  () => buildDemoSteps({ txs: { settingsLaunch: "aa".repeat(32) } }),
  /missing smoke\.txs\.offer/,
);

console.log("demo-recorded.test.mjs ok");
