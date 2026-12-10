#!/usr/bin/env node
/**
 * Ensure off-chain/.env has MNEMONIC for preprod deploy.
 * If missing, brew a throwaway Mesh wallet and append MNEMONIC only.
 * Never prints the mnemonic. Reports funding address + whether DEMETER_API_KEY is set.
 */
import { existsSync, readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { MeshWallet } from "@meshsdk/core";
import { config as loadDotenv } from "dotenv";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const rootEnv = resolve(offChainRoot, "../.env");
const offChainEnv = resolve(offChainRoot, ".env");

for (const path of [rootEnv, resolve(offChainRoot, ".env.local"), offChainEnv]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

function envFileHasKey(path, key) {
  if (!existsSync(path)) return false;
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .some((line) => {
      const s = line.trim();
      if (!s || s.startsWith("#")) return false;
      return s.startsWith(`${key}=`) && s.slice(key.length + 1).trim().length > 0;
    });
}

function upsertEnvKey(path, key, value) {
  const text = existsSync(path) ? readFileSync(path, "utf8") : "";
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
    out.push(`# Throwaway preprod deploy wallet (gitignored). Never commit.`);
    out.push(`${key}=${value}`);
  }
  let body = out.join("\n").replace(/\n+$/, "");
  if (body.length > 0) body += "\n";
  writeFileSync(path, body, { mode: 0o600 });
}

const demeterSet = Boolean((process.env.DEMETER_API_KEY ?? "").trim()) ||
  envFileHasKey(offChainEnv, "DEMETER_API_KEY") ||
  envFileHasKey(resolve(offChainRoot, ".env.local"), "DEMETER_API_KEY");

let mnemonic = (process.env.MNEMONIC ?? "").trim();
const mnemonicInFile =
  envFileHasKey(offChainEnv, "MNEMONIC") ||
  envFileHasKey(resolve(offChainRoot, ".env.local"), "MNEMONIC");

if (!mnemonic && !mnemonicInFile) {
  const brewed = MeshWallet.brew();
  const words = Array.isArray(brewed) ? brewed : String(brewed).split(/\s+/);
  mnemonic = words.join(" ");
  upsertEnvKey(offChainEnv, "MNEMONIC", mnemonic);
  console.log(`Wrote throwaway MNEMONIC to ${offChainEnv} (gitignored; value not printed).`);
} else if (!mnemonic && mnemonicInFile) {
  // Reload after detecting file presence
  loadDotenv({ path: offChainEnv, override: true });
  loadDotenv({ path: resolve(offChainRoot, ".env.local"), override: false });
  mnemonic = (process.env.MNEMONIC ?? "").trim();
}

if (!mnemonic) {
  console.error("MNEMONIC is missing and could not be loaded.");
  process.exit(1);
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
console.log(`off_chain_env=${offChainEnv}`);
console.log(`suggested_tada=50`);
