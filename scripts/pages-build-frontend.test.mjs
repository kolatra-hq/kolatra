#!/usr/bin/env node
/**
 * Offline checks for scripts/pages-build-frontend.sh pin/contract.
 * Does not run the Linux build (that is the CI `pages-build` job).
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const scriptPath = join(root, "scripts", "pages-build-frontend.sh");
const wranglerToml = join(root, "frontend", "wrangler.toml");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

if (!existsSync(scriptPath)) fail("missing scripts/pages-build-frontend.sh");
if (!existsSync(wranglerToml)) {
  fail("missing frontend/wrangler.toml (Pages Functions nodejs_compat)");
} else {
  const toml = readFileSync(wranglerToml, "utf8");
  if (!toml.includes("nodejs_compat")) {
    fail("frontend/wrangler.toml must enable nodejs_compat");
  }
}

const script = existsSync(scriptPath) ? readFileSync(scriptPath, "utf8") : "";

const must = [
  ['AIKEN_VERSION="1.1.24"', "AIKEN_VERSION pin"],
  ["aiken-x86_64-unknown-linux-musl", "linux musl asset"],
  [
    "c378acccdaf9533f3375ea623c948d3dcb21f7e8c5ecbb741162c53653470b13",
    "official sha256",
  ],
  ["sha256sum -c", "checksum verify"],
  ["github.com/aiken-lang/aiken/releases/download/v", "official release URL"],
  ["aiken build", "on-chain build without just"],
  ["npm ci", "npm ci"],
  ["npm run build", "npm build"],
  ["frontend/dist", "dist check"],
  ["frontend/functions", "Pages Functions check"],
  ['Node.js 22 required', "Node 22 gate"],
  ["Linux only", "Linux gate"],
];

for (const [needle, label] of must) {
  if (!script.includes(needle)) fail(`script missing ${label}: ${needle}`);
}

if (/\bjust\b/.test(script) && !script.includes("no `just`")) {
  // Allow the comment that says no just; fail if recipe invokes just.
  const withoutComments = script
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("#"))
    .join("\n");
  if (/\bjust\b/.test(withoutComments)) {
    fail("script must not invoke just");
  }
}

// On non-Linux, the script must fail fast when bash can execute it.
if (process.platform === "win32" || process.platform === "darwin") {
  const r = spawnSync("bash", [scriptPath], {
    encoding: "utf8",
    env: process.env,
  });
  const out = `${r.stderr ?? ""}${r.stdout ?? ""}`;
  if (r.error?.code === "ENOENT" || r.status === 127) {
    // bash missing or cannot resolve the Windows path — skip runtime gate.
  } else if (r.status === 0) {
    fail("expected non-Linux run to fail");
  } else if (!out.includes("Linux only")) {
    fail(`expected Linux-only error, got status=${r.status} out=${out}`);
  }
}

if (errors.length) {
  console.error("pages-build-frontend test failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log("pages-build-frontend test ok");
