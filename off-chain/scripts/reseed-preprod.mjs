#!/usr/bin/env node
/**
 * Cancel open v2 Offer UTxOs owned by the seed wallet, mint faucet-gated
 * $KOL + KolatraDemoNft1–3, then reseed market offers (KOL A–D + 3 NFT).
 * Needs MNEMONIC (seed) + FAUCET_MNEMONIC. Never prints secrets.
 */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MeshTxBuilder,
  MeshWallet,
  ForgeScript,
  resolvePaymentKeyHash,
  resolveScriptHash,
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
} from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";
import {
  TEST_ASSETS_COMPILED,
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsForgeScript,
  testAssetsPolicyId,
} from "../dist/test-assets.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

/** Seed inventory: enough for 500+500+500+100 ADA offers + NFT + fees. */
const KOL_MINT = 50_000n;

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

/** ADA per 1000 KOL → price_num=1, price_den = lovelace_per_1000 / 1000 */
function priceFromAdaPerThousandKol(adaPerThousand) {
  // requiredCollateral(lovelace) = ceil(lovelace / priceDen) when priceNum=1
  // 1000 KOL for adaPerThousand ADA ⇒ priceDen = (adaPerThousand * 1e6) / 1000
  const lovelace = BigInt(Math.round(adaPerThousand * 1_000_000));
  return { priceNum: 1n, priceDen: lovelace / 1000n };
}

async function signAndSubmit(built) {
  await built.sign();
  await built.submit();
  return built.txHash;
}

async function loadFaucetWallet(networkId, provider) {
  const raw = (process.env.FAUCET_MNEMONIC ?? "").trim();
  if (!raw) {
    throw new Error("FAUCET_MNEMONIC is required for faucet-gated mint");
  }
  const words = raw.split(/\s+/).filter(Boolean);
  const wallet = new MeshWallet({
    networkId,
    fetcher: provider,
    submitter: provider,
    key: { type: "mnemonic", words },
  });
  await wallet.init();
  const addr = await wallet.getChangeAddress();
  const vkh = resolvePaymentKeyHash(addr).toLowerCase();
  if (vkh !== TEST_ASSETS_COMPILED.faucetKeyHash) {
    throw new Error(
      "FAUCET_MNEMONIC does not match published faucetKeyHash / policy id",
    );
  }
  const forge = ForgeScript.withOneSignature(addr);
  if (resolveScriptHash(forge) !== testAssetsPolicyId()) {
    throw new Error("Faucet forge script hash drift vs testAssetsPolicyId");
  }
  return wallet;
}

async function cancelOwnOffers(loan, wallet, provider, address) {
  const { address: scriptAddress } = loan.getScripts();
  const utxos = await provider.fetchAddressUTxOs(scriptAddress);
  const cancelled = [];
  for (const utxo of utxos) {
    if (!utxo.output.plutusData) continue;
    let datum;
    try {
      datum = decodeLoanDatum(utxo);
    } catch {
      continue;
    }
    if (datum.kind !== "Offer") continue;
    try {
      console.log(
        `cancel_candidate=${utxo.input.txHash}#${utxo.input.outputIndex} principal=${datum.principalTotal}`,
      );
      const built = await loan.cancel(wallet, utxo);
      const txHash = await signAndSubmit(built);
      await waitForTx(provider, txHash, address);
      console.log(`tx_cancel=${txHash}`);
      cancelled.push(txHash);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.log(`cancel_skip=${utxo.input.txHash.slice(0, 16)} reason=${msg}`);
    }
  }
  return cancelled;
}

async function mintFaucetAssets(provider, seedWallet, faucetWallet, network) {
  const changeAddress = await seedWallet.getChangeAddress();
  const utxos = await seedWallet.getUtxos();
  const forgeScript = testAssetsForgeScript();
  const policyId = testAssetsPolicyId();
  const kolHex = stringToHex(TEST_KOL_ASSET_NAME);
  const nftNames = [...TEST_DEMO_NFT_NAMES];
  const kolUnit = `${policyId}${kolHex}`;
  const nftUnits = nftNames.map((n) => `${policyId}${stringToHex(n)}`);

  const assets = {
    [TEST_KOL_ASSET_NAME]: {
      name: cip25Text("$KOL"),
      description: cip25Text(
        "Preprod-only Kolatra $KOL test token for market seeds.",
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
  const metadata = { [policyId]: assets };

  let builder = new MeshTxBuilder({
    fetcher: provider,
    submitter: provider,
  })
    .setNetwork(typeof network === "string" ? network : "preprod")
    .mint(KOL_MINT.toString(), policyId, kolHex)
    .mintingScript(forgeScript);

  for (const name of nftNames) {
    builder = builder
      .mint("1", policyId, stringToHex(name))
      .mintingScript(forgeScript);
  }

  const unsignedTx = await builder
    .metadataValue(721, metadata)
    .txOut(changeAddress, [
      { unit: "lovelace", quantity: "2000000" },
      { unit: kolUnit, quantity: KOL_MINT.toString() },
      ...nftUnits.map((unit) => ({ unit, quantity: "1" })),
    ])
    .changeAddress(changeAddress)
    .selectUtxosFrom(utxos)
    .complete();

  const faucetSigned = await faucetWallet.signTx(unsignedTx, true);
  // partialSign=true: tx already carries the faucet witness
  const signedTx = await seedWallet.signTx(faucetSigned, true);
  const txHash = await seedWallet.submitTx(signedTx);
  await waitForTx(provider, txHash, changeAddress);
  return {
    txHash,
    policyId,
    kol: {
      policyId,
      assetName: kolHex,
      label: TEST_KOL_ASSET_NAME,
    },
    nfts: nftNames.map((label) => ({
      policyId,
      assetName: stringToHex(label),
      label,
    })),
  };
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

const { wallet, provider } = await createWalletFromEnv(env.env);
const faucetWallet = await loadFaucetWallet(env.env.networkId, provider);
const network = await resolveNetwork(env.env, provider);
const settings = settingsRefFor(deployment, env.env.networkId);
const loan = new LoanContract({ provider, network, settings });
const address = await wallet.getChangeAddress();
console.log(`reseed_wallet=${address}`);

const balUtxos = await wallet.getUtxos();
let lovelace = 0n;
for (const u of balUtxos) {
  for (const a of u.output.amount) {
    if (a.unit === "lovelace") lovelace += BigInt(a.quantity);
  }
}
console.log(`seed_balance_lovelace=${lovelace.toString()}`);
console.log(`seed_balance_ada=${(Number(lovelace) / 1e6).toFixed(2)}`);

console.log("step=cancel_open_offers");
const cancelTxs = await cancelOwnOffers(loan, wallet, provider, address);
console.log(`cancelled_count=${cancelTxs.length}`);

console.log("step=mint_faucet_assets");
const minted = await mintFaucetAssets(provider, wallet, faucetWallet, network);
console.log(`tx_mint_seed=${minted.txHash}`);
console.log(`shared_policy_id=${minted.policyId}`);

const priceA = priceFromAdaPerThousandKol(7.5);
const priceB = priceFromAdaPerThousandKol(8);
const priceC = priceFromAdaPerThousandKol(8.5);

// Sanity: 523 KOL → ~3.9225 ADA on offer A pricing
const sample = maxBorrowableFromCollateral(
  523n,
  priceA.priceNum,
  priceA.priceDen,
  500_000_000n,
  1_000_000n,
);
console.log(`sample_borrow_523_kol_lovelace=${sample.toString()}`);

const seeds = [
  {
    id: "kol_A",
    principalTotal: 500_000_000n,
    rateBps: 1_000n,
    durationMs: 259_200_000n, // 3 days
    minFill: 1_000_000n,
    collateral: minted.kol,
    ...priceA,
  },
  {
    id: "kol_B",
    principalTotal: 500_000_000n,
    rateBps: 1_200n,
    durationMs: 86_400_000n, // 1 day
    minFill: 1_000_000n,
    collateral: minted.kol,
    ...priceB,
  },
  {
    id: "kol_C",
    principalTotal: 500_000_000n,
    rateBps: 1_500n,
    durationMs: 604_800_000n, // 7 days
    minFill: 1_000_000n,
    collateral: minted.kol,
    ...priceC,
  },
  {
    id: "kol_D_claim",
    principalTotal: 100_000_000n,
    rateBps: 1_000n,
    durationMs: 120_000n, // 2 minutes
    minFill: 1_000_000n,
    collateral: minted.kol,
    ...priceA,
  },
  ...minted.nfts.map((nft, i) => ({
    id: `nft_${nft.label}`,
    principalTotal: 10_000_000n + BigInt(i) * 1_000_000n,
    rateBps: 1_000n,
    durationMs: 86_400_000n,
    minFill: 10_000_000n + BigInt(i) * 1_000_000n,
    collateral: nft,
    priceNum: 1n,
    priceDen: 10_000_000n + BigInt(i) * 1_000_000n,
  })),
];

const offers = [];
for (const seed of seeds) {
  console.log(`step=offer_${seed.id}`);
  const built = await loan.offer(wallet, {
    principalTotal: seed.principalTotal,
    rateBps: seed.rateBps,
    durationMs: seed.durationMs,
    collateral: {
      policyId: seed.collateral.policyId,
      assetName: seed.collateral.assetName,
    },
    priceNum: seed.priceNum,
    priceDen: seed.priceDen,
    minFill: seed.minFill,
  });
  const txHash = await signAndSubmit(built);
  await waitForTx(provider, txHash, address);
  console.log(`tx_offer_${seed.id}=${txHash}`);
  offers.push({
    id: seed.id,
    txHash,
    principalTotal: seed.principalTotal.toString(),
    rateBps: seed.rateBps.toString(),
    durationMs: seed.durationMs.toString(),
    minFill: seed.minFill.toString(),
    collateralLabel: seed.collateral.label,
    collateralPolicyId: seed.collateral.policyId,
    collateralAssetName: seed.collateral.assetName,
    priceNum: seed.priceNum.toString(),
    priceDen: seed.priceDen.toString(),
    cardanoscan: `https://preprod.cardanoscan.io/transaction/${txHash}`,
  });
}

const reseed = {
  network: "preprod",
  protocol: "v2",
  at: new Date().toISOString(),
  sharedPolicyId: minted.policyId,
  mintTx: minted.txHash,
  cancelTxs,
  offers,
};

if (existsSync(deploymentJson)) {
  const record = JSON.parse(readFileSync(deploymentJson, "utf8"));
  record.reseed = reseed;
  record.testAssets = {
    policyId: minted.policyId,
    faucetKeyHash: TEST_ASSETS_COMPILED.faucetKeyHash,
    kind: "native-sig",
    kolAssetName: TEST_KOL_ASSET_NAME,
    demoNftNames: [...TEST_DEMO_NFT_NAMES],
    note: "Preprod-only faucet-gated native sig(faucetKeyHash) policy. API co-signs Get test assets.",
  };
  writeFileSync(deploymentJson, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`updated=${deploymentJson}`);
}

console.log(`seeded_offers=${offers.length}`);
console.log("reseed=ok");
