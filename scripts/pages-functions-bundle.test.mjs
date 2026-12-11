#!/usr/bin/env node
/**
 * Prove Pages Functions bundle with nodejs_compat (Mesh → Node `stream`).
 * Mirrors the Cloudflare Pages Functions compile step that failed without the flag.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const frontend = join(root, "frontend");
const wranglerToml = join(frontend, "wrangler.toml");
const errors = [];

function fail(msg) {
  errors.push(msg);
}

if (!existsSync(wranglerToml)) {
  fail("missing frontend/wrangler.toml");
} else {
  const toml = readFileSync(wranglerToml, "utf8");
  if (!toml.includes("nodejs_compat")) {
    fail("frontend/wrangler.toml must set compatibility_flags nodejs_compat");
  }
  if (!/compatibility_date\s*=\s*"\d{4}-\d{2}-\d{2}"/.test(toml)) {
    fail("frontend/wrangler.toml must set compatibility_date");
  }
  if (!toml.includes('pages_build_output_dir = "dist"')) {
    fail('frontend/wrangler.toml must set pages_build_output_dir = "dist"');
  }
}

const functionsDir = join(frontend, "functions");
if (!existsSync(functionsDir)) fail("missing frontend/functions");

const outdir = mkdtempSync(join(tmpdir(), "kolatra-pages-fn-"));
try {
  const r = spawnSync(
    "npx",
    [
      "--yes",
      "wrangler",
      "pages",
      "functions",
      "build",
      "functions",
      "--project-directory",
      frontend,
      "--outdir",
      outdir,
      "--compatibility-date",
      "2026-12-11",
      "--compatibility-flags",
      "nodejs_compat",
    ],
    {
      encoding: "utf8",
      cwd: frontend,
      env: process.env,
      shell: process.platform === "win32",
    },
  );
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  if (r.status !== 0) {
    fail(
      `wrangler pages functions build failed status=${r.status}: ${out
        .split(/\r?\n/)
        .slice(-20)
        .join("\n")}`,
    );
  } else if (!/Compiled Worker successfully/i.test(out) && !existsSync(join(outdir, "index.js"))) {
    fail("functions build produced no Worker output");
  } else if (!existsSync(join(outdir, "index.js"))) {
    fail("missing bundled index.js in outdir");
  }
} finally {
  try {
    rmSync(outdir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}

if (errors.length) {
  console.error("pages-functions-bundle test failed:");
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

console.log("pages-functions-bundle test ok");
