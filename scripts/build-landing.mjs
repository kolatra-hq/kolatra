#!/usr/bin/env node
/**
 * Prepare a deployable landing/ bundle for Cloudflare Pages Direct Upload.
 * Copies static assets into landing/.deploy and injects GA_MEASUREMENT_ID /
 * LANDING_GA_MEASUREMENT_ID into analytics-config.js (never commit a real id).
 *
 * Usage:
 *   GA_MEASUREMENT_ID=G-XXXX node scripts/build-landing.mjs
 *   node scripts/build-landing.mjs   # empty id → no gtag / no consent banner
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "landing");
const out = join(src, ".deploy");

const id = String(
  process.env.GA_MEASUREMENT_ID ||
    process.env.LANDING_GA_MEASUREMENT_ID ||
    "",
).trim();

if (id && !/^G-[A-Z0-9]+$/i.test(id)) {
  console.error(
    `build-landing: refusing measurement id (expected G-… form, got length ${id.length})`,
  );
  process.exit(1);
}

if (!existsSync(join(src, "index.html"))) {
  console.error("build-landing: missing landing/index.html");
  process.exit(1);
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const skip = new Set([".deploy", "Justfile", "README.md"]);
for (const name of [
  "index.html",
  "styles.css",
  "analytics.js",
  "analytics-config.js",
  "robots.txt",
  "sitemap.xml",
  "site.webmanifest",
  "favicon.ico",
  "favicon.svg",
  "favicon-16.png",
  "favicon-32.png",
  "apple-touch-icon.png",
  "icon-192.png",
  "icon-512.png",
  "maskable-512.png",
  "og.png",
  "og-light.png",
  "assets",
]) {
  if (skip.has(name)) continue;
  const from = join(src, name);
  if (!existsSync(from)) {
    if (name === "analytics-config.js" || name === "analytics.js") {
      console.error(`build-landing: missing ${name}`);
      process.exit(1);
    }
    continue;
  }
  cpSync(from, join(out, name), { recursive: true });
}

const config = `/**
 * Injected by scripts/build-landing.mjs — do not commit production ids.
 */
window.KOLATRA_GA_MEASUREMENT_ID = ${JSON.stringify(id)};
`;
writeFileSync(join(out, "analytics-config.js"), config, "utf8");

// Guard: committed sources must stay id-free; only analytics-config.js in
 // .deploy may carry the env-injected measurement id.
const html = readFileSync(join(out, "index.html"), "utf8");
const analyticsOut = readFileSync(join(out, "analytics.js"), "utf8");
if (/\bG-[A-Z0-9]{6,}\b/i.test(html) || /\bG-[A-Z0-9]{6,}\b/i.test(analyticsOut)) {
  console.error(
    "build-landing: measurement id must not appear in index.html or analytics.js",
  );
  process.exit(1);
}

console.log(
  `landing build ok → landing/.deploy (GA ${id ? "configured" : "empty"})`,
);
