import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import { MeshWallet, YaciProvider } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import { hasBundledBlueprint } from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import type { BuiltTx } from "@meshsdk/core";

import {
  launchSettings,
  ProtocolSettings,
  VALIDITY_FROM_SKEW_MS,
} from "./settings.js";

// Settings e2e against a Yaci devnet. Loan Mesh lifecycle lands in a follow-up
// PR; this suite keeps the pause/apply path covered after giftcard removal.
//
// Gated by INDEXER_URL + a bundled blueprint. Set CARDANO_INIT_REQUIRE_DEVNET=1
// so a skip under a live devnet is a hard failure.

for (const path of ["../.env", ".env.local", ".env"]) {
  if (existsSync(path)) loadDotenv({ path, override: false });
}

const indexerUrl = (process.env.INDEXER_URL ?? "").trim();
const adminUrl = (process.env.YACI_ADMIN_URL ?? "http://localhost:10000").trim();
const canRun = indexerUrl !== "" && hasBundledBlueprint();

const requireDevnet = (process.env.CARDANO_INIT_REQUIRE_DEVNET ?? "").trim() !== "";

/**
 * Short propose window on Yaci (200 ms slots). Must exceed VALIDITY_FROM_SKEW_MS
 * so the validity upper bound stays after "now" (skew backdates validFrom).
 */
const E2E_PROPOSE_TTL_MS = Number(process.env.SETTINGS_PROPOSE_TTL_MS ?? 5_000);

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Settings on a Yaci devnet", () => {
    it("must run under CARDANO_INIT_REQUIRE_DEVNET (devnet is live)", () => {
      throw new Error(
        "Devnet is live but no bundled blueprint — build the on-chain component first.",
      );
    });
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function signAndSubmit(built: BuiltTx): Promise<string> {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function poll<T>(
  fn: () => Promise<T>,
  ok: (v: T) => boolean,
  tries = 60,
  ms = 1000,
): Promise<T> {
  let last!: T;
  for (let i = 0; i < tries; i++) {
    last = await fn();
    if (ok(last)) return last;
    await wait(ms);
  }
  throw new Error("timed out waiting for the devnet to reach the expected state");
}

async function topupWithRetry(
  provider: YaciProvider,
  address: string,
  ada: string,
  tries = 8,
): Promise<void> {
  let lastError: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      await provider.addressTopup(address, ada);
      return;
    } catch (err) {
      lastError = err;
      await wait(1000 * (i + 1));
    }
  }
  throw lastError instanceof Error
    ? lastError
    : new Error(`Yaci faucet topup failed after ${tries} tries: ${String(lastError)}`);
}

(canRun ? describe : describe.skip)("Settings on a Yaci devnet", () => {
  it("launches Settings and can pause then unpause", async () => {
    const provider = new YaciProvider(indexerUrl, adminUrl);

    const brewed = MeshWallet.brew();
    const words = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
    const wallet = new MeshWallet({
      networkId: 0,
      fetcher: provider,
      submitter: provider,
      key: { type: "mnemonic", words },
    });
    await wallet.init();
    const address = await wallet.getChangeAddress();

    await topupWithRetry(provider, address, "10");
    await topupWithRetry(provider, address, "10000");
    await topupWithRetry(provider, address, "10000");
    await poll(
      () => provider.fetchAddressUTxOs(address),
      (utxos) => utxos.length >= 3,
    );

    const network = await resolveNetwork(
      {
        network: "preprod",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: words,
      },
      provider,
    );
    const settingsInput = { provider, wallet, network };

    const launch = await launchSettings({ ...settingsInput, applyDelay: 0 });
    await waitForTx(provider, await signAndSubmit(launch.built));
    const settings = new ProtocolSettings({
      ...settingsInput,
      deployment: launch.deployment,
    });
    expect(await settings.read()).toEqual({ paused: false, pending: null });

    const setPaused = async (paused: boolean) => {
      const proposal = await settings.proposePaused(paused, {
        ttlMs: E2E_PROPOSE_TTL_MS,
      });
      await waitForTx(provider, await signAndSubmit(proposal.built));
      await waitUntil(provider, proposal.applyAfter + VALIDITY_FROM_SKEW_MS);
      await waitForTx(provider, await signAndSubmit(await settings.apply()));
      expect(await settings.read()).toEqual({ paused, pending: null });
    };

    await setPaused(true);
    await setPaused(false);
  }, 600_000);
});
