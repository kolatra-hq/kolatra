#!/usr/bin/env node
/**
 * Smoke-check the static landing/ site: required files, critical links,
 * consent-gated analytics wiring, and absence of hardcoded GA ids / Google Fonts.
 * No network calls.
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
  "robots.txt",
  "sitemap.xml",
  "analytics.js",
  "analytics-config.js",
  "assets/fonts/fonts.css",
  "assets/tokens.css",
  "assets/how/step-mint.webp",
  "assets/how/step-review.webp",
  "assets/how/step-my-loans.webp",
  "assets/how/step-history.webp",
];
for (const name of required) {
  if (!existsSync(join(root, name))) fail(`missing ${name}`);
}

const htmlPath = join(root, "index.html");
const cssPath = join(root, "styles.css");
const analyticsPath = join(root, "analytics.js");
const configPath = join(root, "analytics-config.js");
const robotsPath = join(root, "robots.txt");
const sitemapPath = join(root, "sitemap.xml");

if (!existsSync(htmlPath)) {
  console.error("landing check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const html = readFileSync(htmlPath, "utf8");
const css = existsSync(cssPath) ? readFileSync(cssPath, "utf8") : "";
const analytics = existsSync(analyticsPath)
  ? readFileSync(analyticsPath, "utf8")
  : "";
const config = existsSync(configPath) ? readFileSync(configPath, "utf8") : "";
const robots = existsSync(robotsPath) ? readFileSync(robotsPath, "utf8") : "";
const sitemap = existsSync(sitemapPath)
  ? readFileSync(sitemapPath, "utf8")
  : "";
const scanned = `${html}\n${css}\n${analytics}\n${config}\n${robots}\n${sitemap}`;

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
  ["History CTA", ">History<"],
  ["BUSL footer", "BUSL-1.1"],
  ["Lace recommended", "Lace is recommended and tested"],
  ["Cardano only", "Cardano only"],
  ["Preprod live", "Preprod live"],
  ["Mainnet Coming soon", "Mainnet Coming soon"],
  ["hero collateralised", "Fixed-rate collateralised lending on Cardano"],
  ["mint step", "<strong>Get demo tokens</strong>"],
  ["review step", "<strong>Review before signing</strong>"],
  ["my loans step", "<strong>My loans</strong>"],
  ["Repay or Claim", "<strong>Repay or Claim</strong>"],
  ["how mint webp", 'src="./assets/how/step-mint.webp"'],
  ["how review webp", 'src="./assets/how/step-review.webp"'],
  ["how my-loans webp", 'src="./assets/how/step-my-loans.webp"'],
  ["how history webp", 'src="./assets/how/step-history.webp"'],
  ["faucet", "https://docs.cardano.org/cardano-testnets/tools/faucet"],
  ["contracts-library", "https://github.com/input-output-hk/contracts-library"],
  ["Cardanoscan settings policy", "preprod.cardanoscan.io/tokenPolicy?policyId=7c9c9d3f"],
  ["Cardanoscan settings addr", "preprod.cardanoscan.io/address/addr_test1wp7fe"],
  ["Cardanoscan loan addr", "preprod.cardanoscan.io/address/addr_test1wpz6rt"],
  ["Cardanoscan loan hash", "45a1ad65"],
  ["Cardanoscan launch tx", "preprod.cardanoscan.io/transaction/3e320bbb"],
  ["Cardanoscan offer tx", "preprod.cardanoscan.io/transaction/a0a290df"],
  ["Cardanoscan borrow tx", "preprod.cardanoscan.io/transaction/6e38bba9"],
  ["Cardanoscan repay tx", "preprod.cardanoscan.io/transaction/4c7b76f1"],
  ["Cardanoscan claim tx", "preprod.cardanoscan.io/transaction/78f96c87"],
  ["Cardanoscan cancel tx", "preprod.cardanoscan.io/transaction/a70b83f8"],
  ["how it works", "How it works"],
  ["why fixed-rate", "Why fixed-rate"],
  ["safety", "Safety notes"],
  ["analytics config script", 'src="./analytics-config.js"'],
  ["analytics script", 'src="./analytics.js"'],
];

for (const [label, needle] of mustContain) {
  if (!html.includes(needle)) fail(`index.html missing ${label}: ${needle}`);
}

if (/\bMesh\b/.test(html)) fail("index.html must not mention Mesh");

if (!robots.includes("Sitemap: https://kolatra.com/sitemap.xml")) {
  fail("robots.txt missing sitemap line");
}
if (!sitemap.includes("<loc>https://kolatra.com/</loc>")) {
  fail("sitemap.xml missing kolatra.com loc");
}

if (!analytics.includes("kolatra.analytics.consent")) {
  fail("analytics.js missing shared consent storage key");
}
if (!analytics.includes("analytics_storage")) {
  fail("analytics.js missing Consent Mode v2 defaults");
}
if (!analytics.includes("data-kolatra-gtag")) {
  fail("analytics.js must inject gtag only after Accept");
}
if (!/KOLATRA_GA_MEASUREMENT_ID\s*=\s*""/.test(config)) {
  fail('analytics-config.js must ship with empty measurement id ("")');
}

const hardcodedGa = scanned.match(/\bG-[A-Z0-9]{6,}\b/gi) || [];
for (const hit of hardcodedGa) {
  fail(`hardcoded GA measurement id in landing sources: ${hit}`);
}

const bannedStatic = [
  "fonts.googleapis",
  "fonts.gstatic",
  "plausible.io",
  "segment.com",
  "hotjar",
  "facebook.net",
  "doubleclick",
];
const lower = scanned.toLowerCase();
for (const t of bannedStatic) {
  if (lower.includes(t)) fail(`banned third-party snippet: ${t}`);
}

// Static HTML/CSS must not embed gtag; analytics.js may name the host for dynamic inject.
const staticSurface = `${html}\n${css}\n${config}`.toLowerCase();
for (const t of ["googletagmanager", "google-analytics", "gtag("]) {
  if (staticSurface.includes(t)) {
    fail(`static landing surface must not embed ${t} (consent gate owns load)`);
  }
}

if (errors.length) {
  console.error("landing check failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log("landing check ok");
