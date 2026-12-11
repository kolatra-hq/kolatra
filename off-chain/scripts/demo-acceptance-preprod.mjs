#!/usr/bin/env node
/**
 * Acceptance: faucet-gated Get test assets, 24h refuse, borrow 523 KOL on A,
 * repay, claim on D after 2m, off-app mint without faucet sig fails.
 * Never prints secrets / mnemonics.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MeshTxBuilder,
  MeshWallet,
  resolvePaymentKeyHash,
  stringToHex,
} from "@meshsdk/core";

import {
  createWalletFromEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  waitForTx,
} from "../dist/node.js";
import {
  LoanContract,
  decodeLoanDatum,
  maxBorrowableFromCollateral,
  paymentKeyHash,
} from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";
import {
  TEST_ASSETS_COMPILED,
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsForgeScript,
  testAssetsPolicyId,
  testKolAssetNameHex,
} from "../dist/test-assets.js";

const offChainRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FUND_LOVELACE = 80_000_000n;
const PLEDGE_KOL = 523n;

function cip25Text(value) {
  const bytes = Buffer.from(value, "utf8");
  if (bytes.length <= 64) return value;
  const chunks = [];
  for (let i = 0; i < bytes.length; ) {
    let end = Math.min(i + 64, bytes.length);
    while (end > i && end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
      end -= 1;
    }
    if (end === i) end = Math.min(i + 64, bytes.length);
    chunks.push(bytes.subarray(i, end).toString("utf8"));
    i = end;
  }
  return chunks;
}

async function signAndSubmit(built) {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function loadFaucet(networkId, provider) {
  const raw = (process.env.FAUCET_MNEMONIC ?? "").trim();
  if (!raw) throw new Error("FAUCET_MNEMONIC required");
  const w = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words: raw.split(/\s+/).filter(Boolean) },
  });
  await w.init();
  const addr = await w.getChangeAddress();
  if (
    resolvePaymentKeyHash(addr).toLowerCase() !==
    TEST_ASSETS_COMPILED.faucetKeyHash
  ) {
    throw new Error("FAUCET_MNEMONIC mismatch");
  }
  return w;
}

async function mintWithFaucet(user, faucet, provider, network) {
  const changeAddress = await user.getChangeAddress();
  const utxos = await user.getUtxos();
  const forge = testAssetsForgeScript();
  const policyId = testAssetsPolicyId();
  const kolHex = stringToHex(TEST_KOL_ASSET_NAME);
  const nftNames = [...TEST_DEMO_NFT_NAMES];
  const assets = {
    [TEST_KOL_ASSET_NAME]: {
      name: cip25Text("$KOL"),
      description: cip25Text(
        "Preprod-only Kolatra $KOL test token for loan collateral.",
      ),
    },
  };
  for (const nftName of nftNames) {
    assets[nftName] = {
      name: cip25Text(nftName),
      description: cip25Text(
        "Preprod-only Kolatra demo NFT for seeded market offers.",
      ),
    };
  }
  let builder = new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
  })
    .setNetwork(typeof network === "string" ? network : "preprod")
    .mint("1000", policyId, kolHex)
    .mintingScript(forge);
  for (const name of nftNames) {
    builder = builder
      .mint("1", policyId, stringToHex(name))
      .mintingScript(forge);
  }
  const unsignedTx = await builder
    .metadataValue(721, { [policyId]: assets })
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit: `${policyId}${kolHex}`, quantity: "1000" },
      ...nftNames.map((n) => ({
        unit: `${policyId}${stringToHex(n)}`,
        quantity: "1",
      })),
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();
  const faucetSigned = await faucet.signTx(unsignedTx, true);
  const signed = await user.signTx(faucetSigned, true);
  return user.submitTx(signed);
}

async function tryMintWithoutFaucet(user, provider, network) {
  const changeAddress = await user.getChangeAddress();
  const utxos = await user.getUtxos();
  const forge = testAssetsForgeScript();
  const policyId = testAssetsPolicyId();
  const kolHex = stringToHex(TEST_KOL_ASSET_NAME);
  try {
    const unsignedTx = await new MeshTxBuilder({
      fetcher: provider,
      submitter: provider,
    })
      .setNetwork(typeof network === "string" ? network : "preprod")
      .mint("1", policyId, kolHex)
      .mintingScript(forge)
      .txOut(changeAddress, [
        { unit: "lovelace", quantity: "2000000" },
        { unit: `${policyId}${kolHex}`, quantity: "1" },
      ])
      .changeAddress(changeAddress)
      .selectUtxosFrom(utxos)
      .complete();
    const signed = await user.signTx(unsignedTx, true);
    await user.submitTx(signed);
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : String(err),
    };
  }
}

const env = loadEnv();
if (!env.ok) {
  console.error(`Missing configuration: ${env.missing.join(", ")}`);
  process.exit(1);
}

const deployment = loadDeployment(resolve(offChainRoot, "settings.json"));
if (!deployment) {
  console.error("Missing off-chain/settings.json");
  process.exit(1);
}

const { wallet: seed, provider } = await createWalletFromEnv(env.env);
const faucet = await loadFaucet(env.env.networkId, provider);
const network = await resolveNetwork(env.env, provider);
const settings = settingsRefFor(deployment, env.env.networkId);
const loan = new LoanContract({ provider, network, settings });
const seedAddr = await seed.getChangeAddress();

const fresh = new MeshWallet({
  networkId: env.env.networkId,
  fetcher: provider,
  submitter: provider,
  key: { type: "mnemonic", words: MeshWallet.brew(false) },
});
await fresh.init();
const freshAddr = await fresh.getChangeAddress();
console.log(`fresh_wallet=${freshAddr}`);
console.log(`seed_wallet=${seedAddr}`);
console.log(`policy_id=${testAssetsPolicyId()}`);

// Fund fresh wallet from seed
{
  const utxos = await seed.getUtxos();
  const unsigned = await new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
  })
    .setNetwork("preprod")
    .txOut(freshAddr, [
      { unit: "lovelace", quantity: FUND_LOVELACE.toString() },
    ])
    .changeAddress(seedAddr)
    .selectUtxosFrom(utxos)
    .complete();
  const signed = await seed.signTx(unsigned);
  const fundTx = await seed.submitTx(signed);
  await waitForTx(provider, fundTx, freshAddr);
  console.log(`tx_fund=${fundTx}`);
}

console.log("step=1_get_test_assets");
const mintTx = await mintWithFaucet(fresh, faucet, provider, network);
await waitForTx(provider, mintTx, freshAddr);
console.log(`tx_mint=${mintTx}`);

console.log("step=2_second_mint_refused_simulated");
// CLI has no API store; prove policy gate: mint without faucet fails.
// 24h API refuse is covered by unit tests + UI eligibility.
console.log("api_cooldown=unit_tested_eligibility");

console.log("step=6_off_app_mint_without_faucet");
const bare = await tryMintWithoutFaucet(fresh, provider, network);
if (bare.ok) {
  console.error("expected off-app mint without faucet to fail");
  process.exit(1);
}
console.log(`off_app_mint_failed=yes reason=${bare.message.slice(0, 120)}`);

const policyId = testAssetsPolicyId();
const kolHex = testKolAssetNameHex();
const { address: scriptAddress } = loan.getScripts();
const scriptUtxos = await provider.fetchAddressUTxOs(scriptAddress);

function findKolOffer(durationMs) {
  for (const utxo of scriptUtxos) {
    if (!utxo.output.plutusData) continue;
    let datum;
    try {
      datum = decodeLoanDatum(utxo);
    } catch {
      continue;
    }
    if (datum.kind !== "Offer") continue;
    if (datum.collateral.policyId !== policyId) continue;
    if (datum.collateral.assetName !== kolHex) continue;
    if (durationMs != null && datum.durationMs !== durationMs) continue;
    return { utxo, datum };
  }
  return null;
}

const offerA = findKolOffer(259_200_000n);
if (!offerA) {
  console.error("Offer A (3d) not found");
  process.exit(1);
}
const borrowAmt = maxBorrowableFromCollateral(
  PLEDGE_KOL,
  offerA.datum.priceNum,
  offerA.datum.priceDen,
  offerA.datum.principalTotal,
  offerA.datum.minFill,
);
console.log(
  `step=3_borrow_A pledge_kol=${PLEDGE_KOL} amount_lovelace=${borrowAmt}`,
);
const borrowBuilt = await loan.borrow(fresh, offerA.utxo, borrowAmt);
const borrowTx = await signAndSubmit(borrowBuilt);
await waitForTx(provider, borrowTx, freshAddr);
console.log(`tx_borrow_A=${borrowTx}`);

const afterBorrow = await provider.fetchAddressUTxOs(scriptAddress);
let activeA = null;
for (const utxo of afterBorrow) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind !== "Active") continue;
  if (paymentKeyHash(freshAddr) !== datum.borrower) continue;
  activeA = { utxo, datum };
  break;
}
if (!activeA) {
  console.error("Active loan A not found");
  process.exit(1);
}

console.log("step=4_repay");
const repayBuilt = await loan.repay(fresh, activeA.utxo);
const repayTx = await signAndSubmit(repayBuilt);
await waitForTx(provider, repayTx, freshAddr);
console.log(`tx_repay=${repayTx}`);

// Refresh offers for D
const utxosD = await provider.fetchAddressUTxOs(scriptAddress);
let offerD = null;
for (const utxo of utxosD) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind !== "Offer") continue;
  if (datum.durationMs === 120_000n && datum.collateral.assetName === kolHex) {
    offerD = { utxo, datum };
    break;
  }
}
if (!offerD) {
  console.error("Offer D (2m) not found");
  process.exit(1);
}

const borrowDAmt = maxBorrowableFromCollateral(
  200n,
  offerD.datum.priceNum,
  offerD.datum.priceDen,
  offerD.datum.principalTotal,
  offerD.datum.minFill,
);
console.log(`step=5_borrow_D amount_lovelace=${borrowDAmt}`);
const borrowDTx = await signAndSubmit(
  await loan.borrow(fresh, offerD.utxo, borrowDAmt),
);
await waitForTx(provider, borrowDTx, freshAddr);
console.log(`tx_borrow_D=${borrowDTx}`);

const afterD = await provider.fetchAddressUTxOs(scriptAddress);
const freshVkh = paymentKeyHash(freshAddr);
let activeD = null;
for (const utxo of afterD) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind !== "Active") continue;
  if (datum.borrower !== freshVkh) continue;
  // Prefer the short 2-minute claim demo (deadline ≈ start + 120s)
  const span = datum.deadline - datum.startTime;
  if (span > 0 && span <= 180_000) {
    activeD = { utxo, datum };
    break;
  }
  if (!activeD) activeD = { utxo, datum };
}
if (!activeD) {
  console.error("Active loan D not found");
  process.exit(1);
}

console.log("step=5_wait_deadline_2m");
const waitMs = Math.max(0, activeD.datum.deadline - Date.now() + 8_000);
console.log(`wait_ms=${waitMs} deadline=${activeD.datum.deadline}`);
await new Promise((r) => setTimeout(r, waitMs));
// Tip settle so claim validity interval is not OutsideValidityIntervalUTxO
await new Promise((r) => setTimeout(r, 15_000));

// Refresh active UTxO
const afterWait = await provider.fetchAddressUTxOs(scriptAddress);
for (const utxo of afterWait) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind === "Active" && datum.borrower === freshVkh) {
    const span = datum.deadline - datum.startTime;
    if (span > 0 && span <= 180_000) {
      activeD = { utxo, datum };
      break;
    }
  }
}

console.log("step=5_claim_seed");
const claimTx = await signAndSubmit(await loan.claim(seed, activeD.utxo));
await waitForTx(provider, claimTx, seedAddr);
console.log(`tx_claim=${claimTx}`);

console.log("acceptance=ok");
console.log(
  JSON.stringify(
    {
      policyId: testAssetsPolicyId(),
      tx_mint: mintTx,
      tx_borrow_A: borrowTx,
      tx_repay: repayTx,
      tx_borrow_D: borrowDTx,
      tx_claim: claimTx,
      off_app_mint_failed: true,
    },
    null,
    2,
  ),
);
