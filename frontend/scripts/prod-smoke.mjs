#!/usr/bin/env node
/**
 * Serve frontend/dist with Vite preview and open headless Chromium.
 * Fails on any pageerror or empty #root (blank production shell).
 *
 * Expects a production build in dist/ (run `npm run build` first).
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

import { chromium } from "playwright";

const rootDir = dirname(fileURLToPath(import.meta.url));
const frontendDir = join(rootDir, "..");
const distDir = join(frontendDir, "dist");
const host = "127.0.0.1";
const port = Number(process.env.FRONTEND_SMOKE_PORT || 4173);
const baseUrl = `http://${host}:${port}/`;
const readyTimeoutMs = Number(process.env.FRONTEND_SMOKE_READY_MS || 60_000);
const settleMs = Number(process.env.FRONTEND_SMOKE_SETTLE_MS || 2_000);

function fail(message) {
  console.error(`frontend-prod-smoke: ${message}`);
  process.exitCode = 1;
}

if (!existsSync(join(distDir, "index.html"))) {
  fail("missing frontend/dist/index.html — run npm run build first");
  process.exit(1);
}

const viteBin = join(
  frontendDir,
  "node_modules",
  "vite",
  "bin",
  "vite.js",
);
const preview = spawn(
  process.execPath,
  [viteBin, "preview", "--host", host, "--port", String(port), "--strictPort"],
  {
    cwd: frontendDir,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env },
  },
);

let previewLog = "";
preview.stdout?.on("data", (chunk) => {
  previewLog += chunk.toString();
});
preview.stderr?.on("data", (chunk) => {
  previewLog += chunk.toString();
});

async function waitForPreview() {
  const started = Date.now();
  while (Date.now() - started < readyTimeoutMs) {
    if (preview.exitCode !== null) {
      throw new Error(
        `vite preview exited early (code ${preview.exitCode})\n${previewLog}`,
      );
    }
    try {
      const res = await fetch(baseUrl, { redirect: "manual" });
      if (res.status >= 200 && res.status < 500) return;
    } catch {
      // not ready yet
    }
    await delay(250);
  }
  throw new Error(`vite preview not ready within ${readyTimeoutMs}ms\n${previewLog}`);
}

async function stopPreview() {
  if (preview.exitCode !== null) return;
  preview.kill("SIGTERM");
  const deadline = Date.now() + 5_000;
  while (preview.exitCode === null && Date.now() < deadline) {
    await delay(100);
  }
  if (preview.exitCode === null) {
    preview.kill("SIGKILL");
  }
}

async function main() {
  const pageErrors = [];
  let browser;
  try {
    await waitForPreview();
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();
    page.on("pageerror", (err) => {
      pageErrors.push(String(err?.message || err));
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 60_000 });
    await delay(settleMs);

    const rootText = await page.locator("#root").innerText({ timeout: 10_000 });
    const connectVisible = await page
      .getByText("Connect wallet", { exact: true })
      .first()
      .isVisible()
      .catch(() => false);
    const brandVisible = await page
      .getByRole("link", { name: "Kolatra" })
      .first()
      .isVisible()
      .catch(() => false);
    const headline = page.getByRole("heading", {
      level: 1,
      name: "Fixed-rate loans on Cardano",
    });
    const headlineVisible = await headline.isVisible().catch(() => false);
    const heroBox = await page.locator(".hero-connect").boundingBox();
    const mainBox = await page.locator("main.main").boundingBox();
    const viewport = page.viewportSize();

    if (!rootText || !rootText.trim()) {
      fail("empty #root after production preview load");
    }
    if (!brandVisible) {
      fail("brand mark not visible (expected link named Kolatra)");
    }
    if (!headlineVisible) {
      fail('hero headline not visible (expected "Fixed-rate loans on Cardano")');
    }
    if (!connectVisible) {
      fail('connect-wallet UI not visible (expected text "Connect wallet")');
    }
    const topbarBox = await page.locator("header.topbar").boundingBox();
    if (!heroBox || !mainBox || !viewport || !topbarBox) {
      fail("could not measure hero/main/topbar bounding boxes");
    } else {
      const mainCenterX = mainBox.x + mainBox.width / 2;
      const viewportCenterX = viewport.width / 2;
      if (Math.abs(mainCenterX - viewportCenterX) > 24) {
        fail(
          `main column not horizontally centred (center=${mainCenterX.toFixed(1)}, viewport=${viewportCenterX})`,
        );
      }
      if (heroBox.width < 640) {
        fail(
          `hero too narrow for desktop (width=${heroBox.width.toFixed(1)}; expected full --k-max column)`,
        );
      }
      if (topbarBox.height > 120) {
        fail(
          `topbar stretched (height=${topbarBox.height.toFixed(1)}; expected ≤120 — empty hero gap)`,
        );
      }
      // Main must start immediately under the header (flex shell). Hero may sit
      // below optional banners (config error / network mismatch) inside main.
      const mainGap = mainBox.y - (topbarBox.y + topbarBox.height);
      if (mainGap > 8) {
        fail(
          `excess gap between header and main (gap=${mainGap.toFixed(1)}px; expected ≤8)`,
        );
      }
    }
    if (pageErrors.length > 0) {
      fail(`pageerror(s):\n- ${pageErrors.join("\n- ")}`);
    }

    if (process.exitCode) {
      throw new Error("smoke checks failed");
    }
    console.log("frontend-prod-smoke: ok");
  } finally {
    if (browser) await browser.close().catch(() => {});
    await stopPreview();
  }
}

main().catch((err) => {
  fail(err instanceof Error ? err.message : String(err));
  process.exit(process.exitCode || 1);
});
