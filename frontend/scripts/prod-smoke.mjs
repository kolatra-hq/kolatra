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

const MAINNET_ERR =
  "This wallet is on Mainnet. Switch it to Preprod and connect again.";

/**
 * CIP-30 mocks. mode: "preprod" (networkId 0 + addr_test) or "mainnet"
 * (networkId 1 + addr1). Lace immediate; Eternl after ~1s.
 */
function installMockCardano(mode) {
  const ICON =
    "data:image/svg+xml," +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect fill="%230033AD" width="32" height="32"/></svg>',
    );
  const isMain = mode === "mainnet";
  // Enterprise payment address bytes (CIP-30 hex = Address.toBytes()).
  const LACE_HEX = isMain
    ? "61aabbccddeeff00112233445566778899aabbccddeeff001122334455"
    : "60aabbccddeeff00112233445566778899aabbccddeeff001122334455";
  const ETERNL_HEX = isMain
    ? "6111223344556677889900aabbccddeeff11223344556677889900aabb"
    : "6011223344556677889900aabbccddeeff11223344556677889900aabb";
  const networkId = isMain ? 1 : 0;
  const BALANCE_HEX = "1a004c4b40";

  function makeApi(addrHex) {
    return {
      getNetworkId: async () => networkId,
      getChangeAddress: async () => addrHex,
      getUsedAddresses: async () => [addrHex],
      getUnusedAddresses: async () => [],
      getRewardAddresses: async () => [],
      getUtxos: async () => [],
      getBalance: async () => BALANCE_HEX,
      getCollateral: async () => [],
      signTx: async () => "",
      submitTx: async () => "",
    };
  }

  function install(id, name, addrHex) {
    window.cardano = window.cardano || {};
    window.cardano[id] = {
      name,
      icon: ICON,
      apiVersion: "1.0.0",
      enable: async () => makeApi(addrHex),
      isEnabled: async () => false,
    };
  }

  install("lace", "Lace", LACE_HEX);
  window.setTimeout(() => {
    install("eternl", "Eternl", ETERNL_HEX);
  }, 1000);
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
    await page.addInitScript(installMockCardano, "preprod");
    await page.goto(baseUrl, { waitUntil: "networkidle", timeout: 60_000 });
    await delay(settleMs);

    const rootText = await page.locator("#root").innerText({ timeout: 10_000 });
    const connectOpen = page.getByTestId("wallet-connect-open");
    const connectVisible = await connectOpen.isVisible().catch(() => false);
    const brandVisible = await page
      .getByRole("link", { name: "Kolatra" })
      .first()
      .isVisible()
      .catch(() => false);
    const marketTab = page.getByRole("button", { name: "Market" });
    const historyTab = page.getByRole("button", { name: "History" });
    const configErrorVisible = await page
      .getByTestId("config-error")
      .isVisible()
      .catch(() => false);
    const heroPresent = (await page.locator(".hero-connect").count()) > 0;
    const mainBox = await page.locator("main.main").boundingBox();
    const viewport = page.viewportSize();
    const topbarBox = await page.locator("header.topbar").boundingBox();

    if (!rootText || !rootText.trim()) {
      fail("empty #root after production preview load");
    }
    if (!brandVisible) {
      fail("brand mark not visible (expected link named Kolatra)");
    }
    if (!connectVisible) {
      fail('top-bar Connect wallet button not visible');
    }
    if (heroPresent) {
      fail("legacy .hero-connect still present (expected compact shell)");
    }
    // Tabs need VITE_SETTINGS_* (seeded in Pages builds; may be absent in bare CI).
    if (!configErrorVisible) {
      const marketVisible = await marketTab
        .waitFor({ state: "visible", timeout: 10_000 })
        .then(() => true)
        .catch(() => false);
      const historyVisible = await historyTab.isVisible().catch(() => false);
      if (!marketVisible || !historyVisible) {
        fail("Market/History tabs not visible on load (disconnected)");
      }
    }
    if (!mainBox || !viewport || !topbarBox) {
      fail("could not measure main/topbar bounding boxes");
    } else {
      const mainCenterX = mainBox.x + mainBox.width / 2;
      const viewportCenterX = viewport.width / 2;
      if (Math.abs(mainCenterX - viewportCenterX) > 24) {
        fail(
          `main column not horizontally centred (center=${mainCenterX.toFixed(1)}, viewport=${viewportCenterX})`,
        );
      }
      if (topbarBox.height > 120) {
        fail(
          `topbar stretched (height=${topbarBox.height.toFixed(1)}; expected ≤120)`,
        );
      }
      const mainGap = mainBox.y - (topbarBox.y + topbarBox.height);
      if (mainGap > 8) {
        fail(
          `excess gap between header and main (gap=${mainGap.toFixed(1)}px; expected ≤8)`,
        );
      }
    }

    async function ensureWalletModal(target) {
      const modal = target.getByTestId("wallet-modal");
      if (await modal.isVisible().catch(() => false)) return;
      await target.getByTestId("wallet-connect-open").click();
      await modal.waitFor({ state: "visible", timeout: 5_000 });
    }

    await ensureWalletModal(page);
    // Wait for delayed Eternl inject (~1s) + wallet poll (~3s window).
    await page
      .getByTestId("wallet-item-eternl")
      .waitFor({ state: "visible", timeout: 8_000 })
      .catch(() => {});
    const laceItem = page.getByTestId("wallet-item-lace");
    const eternlItem = page.getByTestId("wallet-item-eternl");
    if (!(await laceItem.isVisible().catch(() => false))) {
      fail("mock Lace wallet not listed");
    }
    if (!(await eternlItem.isVisible().catch(() => false))) {
      fail("mock Eternl wallet not listed (poll/retry should pick up delayed inject)");
    }
    const retryVisible = await page
      .getByTestId("wallet-retry")
      .isVisible()
      .catch(() => false);
    if (!retryVisible) {
      fail("Retry control missing in wallet modal");
    }

    async function assertConnect(walletTestId) {
      await ensureWalletModal(page);
      await page.getByTestId(walletTestId).click();
      const connected = page.getByTestId("wallet-connected");
      await connected.waitFor({ state: "visible", timeout: 10_000 });
      const addr = await page.getByTestId("wallet-address").innerText();
      if (!addr || !addr.includes("…")) {
        fail(`connected address not shown after ${walletTestId}`);
      }
      const balVisible = await page
        .getByTestId("wallet-balance")
        .isVisible()
        .catch(() => false);
      if (!balVisible) {
        fail(`connected balance not shown after ${walletTestId}`);
      }
      await page.getByRole("button", { name: /disconnect/i }).click();
      await page.getByTestId("wallet-connect").waitFor({ state: "visible", timeout: 5_000 });
      await page
        .getByTestId("wallet-modal")
        .waitFor({ state: "hidden", timeout: 5_000 })
        .catch(() => {});
    }

    await assertConnect("wallet-item-lace");
    await assertConnect("wallet-item-eternl");

    // Mainnet guard: Lace + Eternl both blocked (wallet-agnostic), stay disconnected.
    const mainPage = await browser.newPage();
    mainPage.on("pageerror", (err) => {
      pageErrors.push(String(err?.message || err));
    });
    await mainPage.setViewportSize({ width: 1280, height: 800 });
    await mainPage.addInitScript(installMockCardano, "mainnet");
    await mainPage.goto(baseUrl, { waitUntil: "networkidle", timeout: 60_000 });
    await delay(settleMs);
    await ensureWalletModal(mainPage);
    await mainPage
      .getByTestId("wallet-item-eternl")
      .waitFor({ state: "visible", timeout: 8_000 })
      .catch(() => {});

    async function assertBlocked(walletTestId) {
      await ensureWalletModal(mainPage);
      await mainPage.getByTestId(walletTestId).click();
      const err = mainPage.getByTestId("wallet-connect-error");
      await err.waitFor({ state: "visible", timeout: 10_000 });
      const text = (await err.innerText()).trim();
      if (text !== MAINNET_ERR) {
        fail(
          `${walletTestId} expected mainnet error; got: ${JSON.stringify(text)}`,
        );
      }
      const connected = await mainPage
        .getByTestId("wallet-connected")
        .isVisible()
        .catch(() => false);
      if (connected) {
        fail(`${walletTestId} connected despite mainnet guard`);
      }
    }

    await assertBlocked("wallet-item-lace");
    await assertBlocked("wallet-item-eternl");
    await mainPage.close();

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
