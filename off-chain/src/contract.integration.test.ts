import { existsSync } from "node:fs";

import { config as loadDotenv } from "dotenv";
import {
  MeshWallet,
  YaciProvider,
  type BuiltTx,
  type NetworkInput,
} from "@meshsdk/core";
import { beforeAll, describe, expect, it } from "vitest";

import {
  decodeLoanDatum,
  hasBundledBlueprint,
  LoanContract,
  lovelaceOf,
} from "./contract.js";
import { resolveNetwork, waitForTx, waitUntil } from "./node.js";
import {
  launchSettings,
  ProtocolSettings,
  VALIDITY_FROM_SKEW_MS,
  type SettingsDeployment,
} from "./settings.js";

// Full loan lifecycle e2e against a Yaci devnet, plus pause and double-input
// rejection. Gated by INDEXER_URL + a bundled blueprint. Set
// CARDANO_INIT_REQUIRE_DEVNET=1 so a skip under a live devnet is a hard failure.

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

/** Short loan term so Claim can run without a long wait. */
const E2E_DURATION_MS = 5_000n;

/** Narrow Borrow/Repay window (still Finite, ≤ 1 h) to keep interest tiny. */
const E2E_VALIDITY_WIDTH_MS = 10_000;

const PRINCIPAL = 5_000_000n;
const RATE_BPS = 1_000n;
const MIN_COLLATERAL = 8_000_000n;
const COLLATERAL = 8_000_000n;

if (requireDevnet && indexerUrl !== "" && !hasBundledBlueprint()) {
  describe("Loan on a Yaci devnet", () => {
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

async function brewWallet(provider: YaciProvider): Promise<{
  wallet: MeshWallet;
  words: string[];
  address: string;
}> {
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
  return { wallet, words, address };
}

async function fundWallet(
  provider: YaciProvider,
  address: string,
  minUtxos = 3,
): Promise<void> {
  await topupWithRetry(provider, address, "10");
  await topupWithRetry(provider, address, "10000");
  await topupWithRetry(provider, address, "10000");
  await poll(
    () => provider.fetchAddressUTxOs(address),
    (utxos) => utxos.length >= minUtxos,
  );
}

(canRun ? describe : describe.skip)("Loan on a Yaci devnet", () => {
  let provider: YaciProvider;
  let network: NetworkInput;
  let deployment: SettingsDeployment;
  let settings: ProtocolSettings;
  let admin: MeshWallet;
  let lender: MeshWallet;
  let borrower: MeshWallet;
  let loan: LoanContract;

  beforeAll(async () => {
    provider = new YaciProvider(indexerUrl, adminUrl);

    const adminW = await brewWallet(provider);
    const lenderW = await brewWallet(provider);
    const borrowerW = await brewWallet(provider);
    admin = adminW.wallet;
    lender = lenderW.wallet;
    borrower = borrowerW.wallet;

    await fundWallet(provider, adminW.address);
    await fundWallet(provider, lenderW.address);
    await fundWallet(provider, borrowerW.address);

    network = await resolveNetwork(
      {
        network: "preprod",
        networkId: 0,
        provider: { kind: "yaci", url: indexerUrl, adminUrl },
        mnemonic: adminW.words,
      },
      provider,
    );

    const launch = await launchSettings({
      provider,
      wallet: admin,
      network,
      applyDelay: 0,
    });
    await waitForTx(provider, await signAndSubmit(launch.built));
    deployment = launch.deployment;
    settings = new ProtocolSettings({
      provider,
      wallet: admin,
      network,
      deployment,
    });
    expect(await settings.read()).toEqual({ paused: false, pending: null });

    loan = new LoanContract({
      provider,
      network,
      settings: settings.ref,
    });
  }, 600_000);

  async function setPaused(paused: boolean): Promise<void> {
    const proposal = await settings.proposePaused(paused, {
      ttlMs: E2E_PROPOSE_TTL_MS,
    });
    await waitForTx(provider, await signAndSubmit(proposal.built));
    await waitUntil(provider, proposal.applyAfter + VALIDITY_FROM_SKEW_MS);
    await waitForTx(provider, await signAndSubmit(await settings.apply()));
    expect(await settings.read()).toEqual({ paused, pending: null });
  }

  async function makeOffer(
    terms: {
      principal?: bigint;
      rateBps?: bigint;
      durationMs?: bigint;
      minCollateral?: bigint;
    } = {},
  ) {
    const built = await loan.offer(lender, {
      principal: terms.principal ?? PRINCIPAL,
      rateBps: terms.rateBps ?? RATE_BPS,
      durationMs: terms.durationMs ?? E2E_DURATION_MS,
      minCollateral: terms.minCollateral ?? MIN_COLLATERAL,
    });
    const txHash = await signAndSubmit(built);
    await waitForTx(provider, txHash);
    const utxo = await loan.getLoanUtxo(txHash);
    expect(utxo).toBeDefined();
    const datum = decodeLoanDatum(utxo!);
    expect(datum.kind).toBe("Offer");
    return utxo!;
  }

  it("offer → borrow → repay", async () => {
    const offerUtxo = await makeOffer();
    const borrowTx = await loan.borrow(borrower, offerUtxo, COLLATERAL, {
      widthMs: E2E_VALIDITY_WIDTH_MS,
    });
    const borrowHash = await signAndSubmit(borrowTx);
    await waitForTx(provider, borrowHash);
    const activeUtxo = await loan.getLoanUtxo(borrowHash);
    expect(activeUtxo).toBeDefined();
    const active = decodeLoanDatum(activeUtxo!);
    expect(active.kind).toBe("Active");
    if (active.kind !== "Active") throw new Error("unreachable");
    expect(active.principal).toBe(PRINCIPAL);
    expect(lovelaceOf(activeUtxo!)).toBe(COLLATERAL);

    const repayTx = await loan.repay(borrower, activeUtxo!, {
      widthMs: E2E_VALIDITY_WIDTH_MS,
    });
    await waitForTx(provider, await signAndSubmit(repayTx));
  }, 600_000);

  it("offer → cancel", async () => {
    const offerUtxo = await makeOffer();
    const cancelTx = await loan.cancel(lender, offerUtxo);
    await waitForTx(provider, await signAndSubmit(cancelTx));
  }, 600_000);

  it("offer → borrow → claim after deadline", async () => {
    const offerUtxo = await makeOffer({ durationMs: E2E_DURATION_MS });
    const borrowTx = await loan.borrow(borrower, offerUtxo, COLLATERAL, {
      widthMs: E2E_VALIDITY_WIDTH_MS,
    });
    const borrowHash = await signAndSubmit(borrowTx);
    await waitForTx(provider, borrowHash);
    const activeUtxo = await loan.getLoanUtxo(borrowHash);
    expect(activeUtxo).toBeDefined();
    const active = decodeLoanDatum(activeUtxo!);
    expect(active.kind).toBe("Active");
    if (active.kind !== "Active") throw new Error("unreachable");

    await waitUntil(provider, active.deadline + 1 + VALIDITY_FROM_SKEW_MS);
    const claimTx = await loan.claim(lender, activeUtxo!);
    await waitForTx(provider, await signAndSubmit(claimTx));
  }, 600_000);

  it("paused borrow is rejected", async () => {
    const offerUtxo = await makeOffer();
    await setPaused(true);
    await expect(
      loan.borrow(borrower, offerUtxo, COLLATERAL, {
        widthMs: E2E_VALIDITY_WIDTH_MS,
      }),
    ).rejects.toThrow();
    await setPaused(false);
  }, 600_000);

  it("double script-input borrow is rejected", async () => {
    const offerA = await makeOffer();
    const offerB = await makeOffer();
    await expect(
      loan.buildDoubleScriptInputBorrow(borrower, offerA, offerB, COLLATERAL, {
        widthMs: E2E_VALIDITY_WIDTH_MS,
      }),
    ).rejects.toThrow();
  }, 600_000);

  it("Settings pause/unpause still works", async () => {
    await setPaused(true);
    await setPaused(false);
  }, 600_000);
});
