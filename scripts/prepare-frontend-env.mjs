#!/usr/bin/env node
/**
 * Prepare root `.env.local` (preferred) for `just frontend` against preprod.
 * - Ensures root `.env.local` exists (from `.env.example`).
 * - Copies public Settings fields from deployments/preprod.json when present.
 * - Ensures VITE_BLOCKFROST_API_URL=/api/blockfrost (server-side proxy).
 * - Never writes or prints DEMETER_API_KEY / BLOCKFROST_PROJECT_ID / MNEMONIC.
 * - Still compatible with frontend/.env.local (Vite merges both; frontend wins).
 */
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, "..");
const examplePath = resolve(repoRoot, ".env.example");
const rootLocalPath = resolve(repoRoot, ".env.local");
const frontendLocalPath = resolve(repoRoot, "frontend/.env.local");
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
  return (map.get(key) ?? "").trim().length > 0;
}

function upsertKeys(path, updates) {
  const lines = existsSync(path) ? readFileSync(path, "utf8").split(/\r?\n/) : [];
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
  let text = out.join("\n").replace(/\n+$/, "");
  if (text.length > 0) text += "\n";
  writeFileSync(path, text);
}

if (!existsSync(rootLocalPath)) {
  if (!existsSync(examplePath)) {
    console.error(`Missing ${examplePath}`);
    process.exit(1);
  }
  copyFileSync(examplePath, rootLocalPath);
  console.log(`Created ${rootLocalPath} from .env.example`);
}

const existing = parseEnv(readFileSync(rootLocalPath, "utf8"));
/** @type {Record<string, string>} */
const updates = {
  VITE_CARDANO_NETWORK:
    (existing.get("VITE_CARDANO_NETWORK") ??
      existing.get("CARDANO_NETWORK") ??
      "preprod")
      .trim() || "preprod",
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
  const loan = record.loan ?? {};
  if (loan.address) {
    updates.LOAN_SCRIPT_ADDRESS = String(loan.address);
    updates.VITE_LOAN_SCRIPT_ADDRESS = String(loan.address);
  }
  if (loan.scriptHash) {
    updates.LOAN_SCRIPT_HASH = String(loan.scriptHash);
    updates.VITE_LOAN_SCRIPT_HASH = String(loan.scriptHash);
  }
  const legacy = record.legacyLoan ?? {};
  if (legacy.address) {
    updates.LEGACY_LOAN_SCRIPT_ADDRESS = String(legacy.address);
    updates.VITE_LEGACY_LOAN_SCRIPT_ADDRESS = String(legacy.address);
  }
  if (legacy.scriptHash) {
    updates.LEGACY_LOAN_SCRIPT_HASH = String(legacy.scriptHash);
    updates.VITE_LEGACY_LOAN_SCRIPT_HASH = String(legacy.scriptHash);
  }
  console.log(`Applied public Settings + loan scripts from ${deploymentPath}`);
} else {
  console.log(
    `No ${deploymentPath} yet — set VITE_SETTINGS_* in .env.local after deploy.`,
  );
}

upsertKeys(rootLocalPath, updates);

const secrets = parseEnv(readFileSync(rootLocalPath, "utf8"));
const frontendSecrets = existsSync(frontendLocalPath)
  ? parseEnv(readFileSync(frontendLocalPath, "utf8"))
  : new Map();
const offChainEnvPath = resolve(repoRoot, "off-chain/.env");
const offChainSecrets = existsSync(offChainEnvPath)
  ? parseEnv(readFileSync(offChainEnvPath, "utf8"))
  : new Map();

const hasBf =
  hasSecret(secrets, "BLOCKFROST_PROJECT_ID") ||
  hasSecret(frontendSecrets, "BLOCKFROST_PROJECT_ID") ||
  hasSecret(offChainSecrets, "BLOCKFROST_PROJECT_ID");
const hasDemeter =
  hasSecret(secrets, "DEMETER_API_KEY") ||
  hasSecret(frontendSecrets, "DEMETER_API_KEY") ||
  hasSecret(offChainSecrets, "DEMETER_API_KEY");
const hasSettings =
  (hasSecret(secrets, "VITE_SETTINGS_POLICY_ID") ||
    hasSecret(frontendSecrets, "VITE_SETTINGS_POLICY_ID")) &&
  (hasSecret(secrets, "VITE_SETTINGS_ADDRESS") ||
    hasSecret(frontendSecrets, "VITE_SETTINGS_ADDRESS"));

console.log(`root_env_local=${rootLocalPath}`);
console.log(`frontend_env_local_present=${existsSync(frontendLocalPath)}`);
console.log(`blockfrost_project_id_set=${hasBf}`);
console.log(`demeter_api_key_set=${hasDemeter}`);
console.log(`settings_public_set=${hasSettings}`);
if (!hasBf && !hasDemeter) {
  console.log(
    "Paste DEMETER_API_KEY (preferred) or BLOCKFROST_PROJECT_ID into .env.local (never VITE_).",
  );
}
if (!hasSettings) {
  console.log(
    "Settings policy/address missing until preprod deploy records deployments/preprod.json.",
  );
}
