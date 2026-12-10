#!/usr/bin/env node
/**
 * Prepare frontend/.env.local for `just frontend` against preprod.
 * - Copies public Settings fields from deployments/preprod.json when present.
 * - Ensures VITE_BLOCKFROST_API_URL=/api/blockfrost (server-side proxy).
 * - Never writes or prints DEMETER_API_KEY / BLOCKFROST_PROJECT_ID / MNEMONIC.
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const examplePath = resolve(repoRoot, "frontend/.env.example");
const localPath = resolve(repoRoot, "frontend/.env.local");
const deploymentPath = resolve(repoRoot, "deployments/preprod.json");

function parseEnv(text) {
  /** @type {Map<string, string>} */
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#") || !s.includes("=")) continue;
    const eq = s.indexOf("=");
    map.set(s.slice(0, eq).trim(), s.slice(eq + 1));
  }
  return map;
}

function hasSecret(map, key) {
  const v = (map.get(key) ?? "").trim();
  return v.length > 0;
}

if (!existsSync(localPath)) {
  if (!existsSync(examplePath)) {
    console.error(`Missing ${examplePath}`);
    process.exit(1);
  }
  copyFileSync(examplePath, localPath);
  console.log(`Created ${localPath} from .env.example`);
}

const existing = parseEnv(readFileSync(localPath, "utf8"));
/** @type {Record<string, string>} */
const updates = {
  VITE_CARDANO_NETWORK: (existing.get("VITE_CARDANO_NETWORK") ?? "preprod").trim() || "preprod",
  VITE_BLOCKFROST_API_URL: "/api/blockfrost",
  VITE_SETTINGS_TOKEN_NAME:
    (existing.get("VITE_SETTINGS_TOKEN_NAME") ?? "73657474696e6773").trim() ||
    "73657474696e6773",
};

if (existsSync(deploymentPath)) {
  const record = JSON.parse(readFileSync(deploymentPath, "utf8"));
  const settings = record.settings ?? {};
  if (settings.policyId) updates.VITE_SETTINGS_POLICY_ID = String(settings.policyId);
  if (settings.tokenName) updates.VITE_SETTINGS_TOKEN_NAME = String(settings.tokenName);
  if (settings.address) updates.VITE_SETTINGS_ADDRESS = String(settings.address);
  console.log(`Applied public Settings from ${deploymentPath}`);
} else {
  console.log(
    `No ${deploymentPath} yet — set VITE_SETTINGS_* in frontend/.env.local after deploy.`,
  );
}

const lines = existsSync(localPath)
  ? readFileSync(localPath, "utf8").split(/\r?\n/)
  : [];
const pending = new Set(Object.keys(updates));
const out = [];
for (const line of lines) {
  const match = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(line);
  const key = match?.[1];
  if (key && pending.has(key)) {
    out.push(`${key}=${updates[key]}`);
    pending.delete(key);
  } else {
    out.push(line);
  }
}
for (const key of pending) out.push(`${key}=${updates[key]}`);

// Ensure secret key placeholders exist (empty) so judges know where to paste.
const secretKeys = ["BLOCKFROST_PROJECT_ID", "DEMETER_API_KEY", "BLOCKFROST_NETWORK"];
for (const key of secretKeys) {
  if (![...out].some((l) => l.startsWith(`${key}=`))) {
    if (key === "BLOCKFROST_PROJECT_ID") {
      out.push("");
      out.push("# Server-side only (Vite /api/blockfrost proxy). Never VITE_.");
      out.push("# Prefer one of: BLOCKFROST_PROJECT_ID (blockfrost.io) or DEMETER_API_KEY.");
    }
    out.push(`${key}=`);
  }
}

let text = out.join("\n").replace(/\n+$/, "");
if (text.length > 0) text += "\n";
writeFileSync(localPath, text);

const secrets = parseEnv(text);
const hasBf = hasSecret(secrets, "BLOCKFROST_PROJECT_ID");
const hasDemeter = hasSecret(secrets, "DEMETER_API_KEY");
const hasSettings =
  hasSecret(secrets, "VITE_SETTINGS_POLICY_ID") &&
  hasSecret(secrets, "VITE_SETTINGS_ADDRESS");

console.log(`frontend_env=${localPath}`);
console.log(`blockfrost_project_id_set=${hasBf}`);
console.log(`demeter_api_key_set=${hasDemeter}`);
console.log(`settings_public_set=${hasSettings}`);
if (!hasBf && !hasDemeter) {
  console.log(
    "Paste BLOCKFROST_PROJECT_ID or DEMETER_API_KEY into frontend/.env.local (server-side; not VITE_).",
  );
}
if (!hasSettings) {
  console.log(
    "Settings policy/address missing until preprod deploy records deployments/preprod.json.",
  );
}
