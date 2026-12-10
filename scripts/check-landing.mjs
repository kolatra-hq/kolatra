#!/usr/bin/env node
/**
 * Smoke-check the static landing/ site: required files, critical links,
 * and absence of tracking / Google Fonts CDNs. No network calls.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "landing");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

const required = [
  "index.html",
  "styles.css",
  "favicon.svg",
  "og.png",
  "README.md",
  "assets/fonts/fonts.css",
  "assets/tokens.css",
];
for (const name of required) {
  if (!existsSync(join(root, name))) fail(`missing ${name}`);
}

const htmlPath = join(root, "index.html");
const cssPath = join(root, "styles.css");
if (!existsSync(htmlPath)) {
  console.error("landing check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const html = readFileSync(htmlPath, "utf8");
const css = existsSync(cssPath) ? readFileSync(cssPath, "utf8") : "";
const scanned = `${html}\n${css}`;

const mustContain = [
  ["canonical", 'href="https://kolatra.com/"'],
  ["favicon", 'href="./favicon.svg"'],
  ["stylesheet", 'href="./styles.css"'],
  ["self-hosted fonts", 'href="./assets/fonts/fonts.css"'],
  ["tokens", 'href="./assets/tokens.css"'],
  ["og:image", 'content="https://kolatra.com/og.png"'],
  ["og:image:width", 'content="1200"'],
  ["og:image:height", 'content="630"'],
  ["twitter:image", 'content="https://kolatra.com/og.png"'],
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

const banned = [
  "googletagmanager",
  "google-analytics",
  "gtag(",
  "analytics.js",
  "plausible.io",
  "segment.com",
  "hotjar",
  "facebook.net",
  "doubleclick",
  "fonts.googleapis",
  "fonts.gstatic",
];
const lower = scanned.toLowerCase();
for (const t of banned) {
  if (lower.includes(t)) fail(`banned third-party / tracking snippet: ${t}`);
}

if (errors.length) {
  console.error("landing check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log("landing check ok");
