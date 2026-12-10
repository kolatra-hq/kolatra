#!/usr/bin/env node
/**
 * Smoke-check the static landing/ site: required files, critical links,
 * and absence of common tracking snippets. No network calls.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "landing");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

const required = ["index.html", "styles.css", "favicon.svg", "og.svg", "README.md"];
for (const name of required) {
  if (!existsSync(join(root, name))) fail(`missing ${name}`);
}

const htmlPath = join(root, "index.html");
if (!existsSync(htmlPath)) {
  console.error("landing check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const html = readFileSync(htmlPath, "utf8");

const mustContain = [
  ["canonical", 'href="https://kolatra.com/"'],
  ["favicon", 'href="./favicon.svg"'],
  ["stylesheet", 'href="./styles.css"'],
  ["og:image", 'content="https://kolatra.com/og.svg"'],
  ["CTA app", 'href="https://app.kolatra.com"'],
  ["GitHub", 'href="https://github.com/kolatra-hq/kolatra"'],
  ["faucet", "https://docs.cardano.org/cardano-testnets/tools/faucet"],
  ["contracts-library", "https://github.com/input-output-hk/contracts-library"],
  ["Cardanoscan settings policy", "preprod.cardanoscan.io/tokenPolicy?policyId=7c9c9d3f"],
  ["Cardanoscan settings addr", "preprod.cardanoscan.io/address/addr_test1wp7fe"],
  ["Cardanoscan loan addr", "preprod.cardanoscan.io/address/addr_test1wz6az"],
  ["Cardanoscan launch tx", "preprod.cardanoscan.io/transaction/3e320bbb"],
  ["Cardanoscan offer tx", "preprod.cardanoscan.io/transaction/330faa26"],
  ["Cardanoscan borrow tx", "preprod.cardanoscan.io/transaction/6655666b"],
  ["Cardanoscan repay tx", "preprod.cardanoscan.io/transaction/b9320fc6"],
  ["how it works", "How it works"],
  ["why fixed-rate", "Why fixed-rate"],
  ["safety", "Safety notes"],
  ["pause Borrow", "Borrow"],
];

for (const [label, needle] of mustContain) {
  if (!html.includes(needle)) fail(`index.html missing ${label}: ${needle}`);
}

const tracking = [
  "googletagmanager",
  "google-analytics",
  "gtag(",
  "analytics.js",
  "plausible.io",
  "segment.com",
  "hotjar",
  "facebook.net",
  "doubleclick",
];
const lower = html.toLowerCase();
for (const t of tracking) {
  if (lower.includes(t)) fail(`tracking snippet detected: ${t}`);
}

if (errors.length) {
  console.error("landing check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log("landing check ok");
