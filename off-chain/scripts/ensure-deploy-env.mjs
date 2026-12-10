#!/usr/bin/env node
/**
 * Ensure a MNEMONIC exists for preprod deploy (off-chain/.env or root .env.local).
 * If missing, brew a throwaway Mesh wallet into off-chain/.env only.
 * Never prints the mnemonic. Reports funding address + whether DEMETER_API_KEY is set.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MeshWallet } from "@meshsdk/core";
import { parse as parseDotenv } from "dotenv";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");

const ENV_FILES = [
  resolve(repoRoot, ".env"),
  resolve(repoRoot, ".env.local"),
  resolve(offChainRoot, ".env.local"),
  resolve(offChainRoot, ".env"),
];

function loadNonEmpty() {
  const preset = new Set(
    Object.keys(process.env).filter((k) => (process.env[k] ?? "").trim().length > 0),
  );
  const touched = new Set();
  for (const path of ENV_FILES) {
    if (!existsSync(path)) continue;
    const parsed = parseDotenv(readFileSync(path));
    for (const [key, raw] of Object.entries(parsed)) {
      const value = String(raw ?? "").trim();
      if (!value) continue;
      if (preset.has(key) && !touched.has(key)) continue;
      process.env[key] = value;
      touched.add(key);
    }
  }
}

function envFileHasNonEmpty(path, key) {
  if (!existsSync(path)) return false;
  const parsed = parseDotenv(readFileSync(path));
  return String(parsed[key] ?? "").trim().length > 0;
}

function upsertEnvKey(path, key, value) {
  const text = existsSync(path) ? readFileSync(path, "utf-8") : "";
  const lines = text.length > 0 ? text.split(/\r?\n/) : [];
  let found = false;
  const out = lines.map((line) => {
    if (/^\s*#/.test(line) || !line.includes("=")) return line;
    const eq = line.indexOf("=");
    const k = line.slice(0, eq).trim();
    if (k !== key) return line;
    found = true;
    return `${key}=${value}`;
  });
  if (!found) {
    if (out.length > 0 && out[out.length - 1] !== "") out.push("");
    out.push("# Throwaway preprod deploy wallet (gitignored). Never commit.");
    out.push(`${key}=${value}`);
  }
  let body = out.join("\n").replace(/\n+$/, "");
  if (body.length > 0) body += "\n";
  writeFileSync(path, body, { mode: 0o600 });
}

loadNonEmpty();

const offChainEnv = resolve(offChainRoot, ".env");
const demeterSet = Boolean((process.env.DEMETER_API_KEY ?? "").trim());
let mnemonic = (process.env.MNEMONIC ?? "").trim();

if (!mnemonic) {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(/\s+/);
  mnemonic = words.join(" ");
  upsertEnvKey(offChainEnv, "MNEMONIC", mnemonic);
  console.log(`Wrote throwaway MNEMONIC to ${offChainEnv} (gitignored; value not printed).`);
  process.env.MNEMONIC = mnemonic;
}

const words = mnemonic.split(/\s+/).filter(Boolean);
const wallet = new MeshWallet({
  networkId: 0,
  key: { type: "mnemonic", words },
});
await wallet.init();
const address = await wallet.getChangeAddress();

console.log(`funding_address=${address}`);
console.log(`demeter_api_key_set=${demeterSet}`);
console.log(`mnemonic_in_off_chain_env=${envFileHasNonEmpty(offChainEnv, "MNEMONIC")}`);
console.log(`suggested_tada=50`);
