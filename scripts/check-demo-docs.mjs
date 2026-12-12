#!/usr/bin/env node
/**
 * Docs integrity (no network):
 * 1) Every 64-hex tx hash in docs/demo.md appears in deployments/preprod.json
 *    and has a Cardanoscan preprod link.
 * 2) Relative markdown links in docs/judges.md resolve to existing paths.
 * 3) Root README Team + Preprod deployment values match deployments/preprod.json
 *    (addresses/policies linked to Cardanoscan preprod).
 */
import { readFileSync, existsSync, statSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const demoPath = join(root, "docs", "demo.md");
const judgesPath = join(root, "docs", "judges.md");
const readmePath = join(root, "README.md");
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

/** Markdown links: [label](target) — ignore http(s), mailto, pure anchors. */
function extractRelativeMarkdownTargets(markdown) {
  const re = /\[[^\]]*\]\(([^)]+)\)/g;
  const out = [];
  let m;
  while ((m = re.exec(markdown)) !== null) {
    let target = m[1].trim();
    // Strip optional title: (path "title")
    const space = target.search(/\s+/);
    if (space >= 0) target = target.slice(0, space);
    if (!target || target.startsWith("#")) continue;
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) continue; // absolute URI
    out.push(target);
  }
  return out;
}

function resolveDocLink(fromFile, target) {
  const hashIdx = target.indexOf("#");
  const pathPart = hashIdx >= 0 ? target.slice(0, hashIdx) : target;
  if (!pathPart) return null; // same-file anchor only
  const abs = normalize(join(dirname(fromFile), pathPart));
  const rootNorm = normalize(root);
  if (!abs.startsWith(rootNorm)) {
    return { abs, ok: false, reason: "escapes repo root" };
  }
  if (!existsSync(abs)) {
    return { abs, ok: false, reason: "missing" };
  }
  return { abs, ok: true, reason: "" };
}

if (!existsSync(judgesPath)) {
  fail("missing docs/judges.md");
} else {
  const judges = readFileSync(judgesPath, "utf8");
  const requiredCriteria = [
    "Technical execution",
    "Innovation",
    "Completion",
    "Security",
    "cardano-init",
  ];
  for (const label of requiredCriteria) {
    if (!judges.includes(label)) {
      fail(`docs/judges.md missing criterion label: ${label}`);
    }
  }

  const targets = extractRelativeMarkdownTargets(judges);
  if (targets.length === 0) {
    fail("docs/judges.md has no relative markdown links");
  }
  for (const target of targets) {
    const resolved = resolveDocLink(judgesPath, target);
    if (!resolved) continue;
    if (!resolved.ok) {
      fail(`docs/judges.md broken link (${resolved.reason}): ${target}`);
      continue;
    }
    // Directories and files both OK (e.g. ../on-chain/).
    try {
      statSync(resolved.abs);
    } catch {
      fail(`docs/judges.md unreadable link target: ${target}`);
    }
  }
}

// Root README must stay aligned with deployments/preprod.json (hackathon judges).
if (!existsSync(readmePath)) {
  fail("missing README.md");
} else {
  const readme = readFileSync(readmePath, "utf8");
  if (!readme.includes("## Team")) fail("README.md missing ## Team");
  if (
    !readme.includes(
      "Joel Domenech, founder, solo builder (on-chain, off-chain, dApp, infra).",
    )
  ) {
    fail("README.md Team line missing expected founder wording");
  }
  if (!readme.includes("## Preprod deployment")) {
    fail("README.md missing ## Preprod deployment");
  }
  if (!readme.includes("deployments/preprod.json")) {
    fail("README.md must link deployments/preprod.json");
  }
  if (!readme.includes("brand/logo/lockup-horizontal-light.svg")) {
    fail("README.md missing light brand lockup image");
  }
  if (!readme.includes("brand/logo/lockup-horizontal-dark.svg")) {
    fail("README.md missing dark brand lockup image");
  }
  if (!readme.includes("<picture>")) {
    fail("README.md missing theme-aware <picture> lockup");
  }
  if (/QA:\s*4 runs passed/i.test(readme)) {
    fail(
      "README.md must not claim 'QA: 4 runs passed' (runs 1–2 failed; see qa/README.md)",
    );
  }
  for (const heading of [
    "## Overview",
    "### Components / documents",
    "## Preprod deployment",
    "## Quickstart",
    "## Tests",
    "## QA",
    "## Security",
    "## Team",
    "## Roadmap",
    "## Licence",
  ]) {
    if (!readme.includes(heading)) {
      fail(`README.md missing section ${heading}`);
    }
  }

  // Governance docs linked from README / contribution path.
  for (const [label, rel] of [
    ["SECURITY.md", "SECURITY.md"],
    ["CONTRIBUTING.md", "CONTRIBUTING.md"],
    ["CODE_OF_CONDUCT.md", "CODE_OF_CONDUCT.md"],
  ]) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      fail(`missing ${label}`);
      continue;
    }
  }
  if (!readme.includes("SECURITY.md")) {
    fail("README.md must link SECURITY.md");
  }

  // Components table: only real paths (cheap existence checks).
  for (const rel of [
    "spec/loan.md",
    "spec/threat-model.md",
    "on-chain/validators/loan.ak",
    "off-chain/src/contract.ts",
    "off-chain/src/settings.ts",
    "off-chain/src/contract.test.ts",
    "off-chain/src/contract.integration.test.ts",
    "devnet/README.md",
    "frontend/README.md",
    "workers/kolatra-keeper",
    "docs/keeper.md",
    "docs/demo.md",
    "docs/local-dev.md",
    "qa/README.md",
  ]) {
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      fail(`components/docs path missing: ${rel}`);
    }
    if (!readme.includes(rel.replace(/\\/g, "/"))) {
      fail(`README.md components table must reference ${rel}`);
    }
  }

  const loanHash = deployment?.loan?.scriptHash;
  const loanAddr = deployment?.loan?.address;
  const settingsPolicy = deployment?.settings?.policyId;
  const settingsAddr = deployment?.settings?.address;
  const demoPolicy = deployment?.testAssets?.policyId;
  const collateralPolicy = deployment?.lifecycle?.collateral?.policyId;
  const retiredAddr = deployment?.legacyLoan?.address;

  const required = [
    ["loan.scriptHash", loanHash],
    ["loan.address", loanAddr],
    ["settings.policyId", settingsPolicy],
    ["settings.address", settingsAddr],
    ["testAssets.policyId", demoPolicy],
    ["lifecycle.collateral.policyId", collateralPolicy],
    ["legacyLoan.address", retiredAddr],
  ];
  for (const [label, value] of required) {
    if (!value || typeof value !== "string") {
      fail(`deployments/preprod.json missing ${label}`);
      continue;
    }
    if (!readme.includes(value)) {
      fail(`README.md missing ${label} value from deployments/preprod.json`);
    }
  }

  if (loanAddr) {
    const href = `https://preprod.cardanoscan.io/address/${loanAddr}`;
    if (!readme.includes(href)) {
      fail(`README.md missing Cardanoscan link for loan.address`);
    }
  }
  if (settingsAddr) {
    const href = `https://preprod.cardanoscan.io/address/${settingsAddr}`;
    if (!readme.includes(href)) {
      fail(`README.md missing Cardanoscan link for settings.address`);
    }
  }
  if (retiredAddr) {
    const href = `https://preprod.cardanoscan.io/address/${retiredAddr}`;
    if (!readme.includes(href)) {
      fail(`README.md missing Cardanoscan link for legacyLoan.address`);
    }
    const retiredIdx = readme.indexOf(retiredAddr);
    const retiredWindow = readme.slice(
      Math.max(0, retiredIdx - 40),
      retiredIdx + retiredAddr.length + 40,
    );
    if (!/retired/i.test(retiredWindow)) {
      fail("README.md must mark legacyLoan.address as retired");
    }
  }
  const retiredV2 = deployment?.legacyLoanV2?.address;
  if (retiredV2) {
    if (!readme.includes(retiredV2)) {
      fail(`README.md missing legacyLoanV2.address from deployments/preprod.json`);
    }
    const href = `https://preprod.cardanoscan.io/address/${retiredV2}`;
    if (!readme.includes(href)) {
      fail(`README.md missing Cardanoscan link for legacyLoanV2.address`);
    }
    const retiredIdx = readme.indexOf(retiredV2);
    const retiredWindow = readme.slice(
      Math.max(0, retiredIdx - 40),
      retiredIdx + retiredV2.length + 40,
    );
    if (!/retired/i.test(retiredWindow)) {
      fail("README.md must mark legacyLoanV2.address as retired");
    }
  }
  for (const [label, policyId] of [
    ["settings.policyId", settingsPolicy],
    ["testAssets.policyId", demoPolicy],
    ["lifecycle.collateral.policyId", collateralPolicy],
  ]) {
    if (!policyId) continue;
    const href = `https://preprod.cardanoscan.io/tokenPolicy?policyId=${policyId}`;
    if (!readme.includes(href)) {
      fail(`README.md missing Cardanoscan policy link for ${label}`);
    }
  }
}

if (errors.length) {
  console.error("demo docs check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log(
  `demo docs check ok (${demoHashes.length} tx hash(es) ⊆ deployments/preprod.json; judges.md links ok; README preprod aligned)`,
);
