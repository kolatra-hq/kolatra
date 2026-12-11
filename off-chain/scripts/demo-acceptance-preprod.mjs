#!/usr/bin/env node
/**
 * Acceptance: fresh preprod wallet ≠ seed → Get test assets, Borrow KOL, Repay.
 * Funds the fresh wallet from MNEMONIC, then prints the three tx hashes.
 * Never prints secrets / mnemonics.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MeshTxBuilder,
  MeshWallet,
  mConStr0,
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
  paymentKeyHash,
} from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";
import {
  TEST_DEMO_NFT_NAMES,
  TEST_KOL_ASSET_NAME,
  testAssetsPlutusScript,
  testAssetsPolicyId,
  testKolAssetNameHex,
} from "../dist/test-assets.js";

const offChainRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const FUND_LOVELACE = 80_000_000n;
const BORROW_AMOUNT = 5_000_000n;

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

async function mintShared(wallet, provider, network) {
  const changeAddress = await wallet.getChangeAddress();
  const utxos = await wallet.getUtxos();
  const script = testAssetsPlutusScript();
  const policyId = testAssetsPolicyId();
  const kolHex = stringToHex(TEST_KOL_ASSET_NAME);
  const nftNames = [...TEST_DEMO_NFT_NAMES];
  const redeemer = mConStr0([]);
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
    .mintPlutusScriptV3()
    .mint("1000", policyId, kolHex)
    .mintingScript(script.code)
    .mintRedeemerValue(redeemer);
  for (const name of nftNames) {
    builder = builder
      .mintPlutusScriptV3()
      .mint("1", policyId, stringToHex(name))
      .mintingScript(script.code)
      .mintRedeemerValue(redeemer);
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
  const signedTx = await wallet.signTx(unsignedTx);
  return wallet.submitTx(signedTx);
}

const env = loadEnv();
if (!env.ok) {
  console.error(`Missing configuration: ${env.missing.join(", ")}`);
  process.exit(1);
}
if (env.env.network !== "preprod" || env.env.networkId === 1) {
  console.error("Acceptance is preprod-only.");
  process.exit(1);
}

const dep = loadDeployment(resolve(offChainRoot, "settings.json"));
if (!dep) {
  console.error("Missing off-chain/settings.json");
  process.exit(1);
}

const { wallet: funder, provider } = await createWalletFromEnv(env.env);
const network = await resolveNetwork(env.env, provider);
const settings = settingsRefFor(dep, env.env.networkId);
const loan = new LoanContract({ provider, network, settings });
const funderAddress = await funder.getChangeAddress();

const words = MeshWallet.brew(false);
const fresh = new MeshWallet({
  networkId: 0,
  fetcher: provider,
  submitter: provider,
  key: { type: "mnemonic", words },
});
await fresh.init();
const freshAddress = await fresh.getChangeAddress();
console.log(`fresh_wallet=${freshAddress}`);
console.log(`funder_wallet=${funderAddress}`);
if (freshAddress === funderAddress) {
  console.error("Fresh wallet collided with funder — abort.");
  process.exit(1);
}

console.log("step=fund_fresh");
const fundUtxos = await funder.getUtxos();
const fundUnsigned = await new MeshTxBuilder({
  fetcher: provider,
  submitter: provider,
})
  .setNetwork("preprod")
  .txOut(freshAddress, [
    { unit: "lovelace", quantity: FUND_LOVELACE.toString() },
  ])
  .changeAddress(funderAddress)
  .selectUtxosFrom(fundUtxos)
  .complete();
const fundHash = await funder.submitTx(await funder.signTx(fundUnsigned));
await waitForTx(provider, fundHash, freshAddress);
console.log(`tx_fund=${fundHash}`);

console.log("step=mint_test_assets");
const mintHash = await mintShared(fresh, provider, network);
await waitForTx(provider, mintHash, freshAddress);
console.log(`tx_mint=${mintHash}`);
console.log(`shared_policy_id=${testAssetsPolicyId()}`);

console.log("step=find_kol_offer");
const { address: scriptAddress } = loan.getScripts();
const scriptUtxos = await provider.fetchAddressUTxOs(scriptAddress);
const kolHex = testKolAssetNameHex();
const policyId = testAssetsPolicyId();
let offerUtxo = null;
let offerDatum = null;
for (const utxo of scriptUtxos) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind !== "Offer") continue;
  if (
    datum.collateral.policyId === policyId &&
    datum.collateral.assetName === kolHex &&
    datum.principalTotal >= BORROW_AMOUNT &&
    datum.minFill <= BORROW_AMOUNT
  ) {
    offerUtxo = utxo;
    offerDatum = datum;
    break;
  }
}
if (!offerUtxo || !offerDatum) {
  console.error("No fillable shared-policy $KOL offer on market.");
  process.exit(1);
}
console.log(
  `offer=${offerUtxo.input.txHash}#${offerUtxo.input.outputIndex} principal=${offerDatum.principalTotal}`,
);

console.log("step=borrow");
const borrowBuilt = await loan.borrow(fresh, offerUtxo, BORROW_AMOUNT);
await borrowBuilt.sign();
await borrowBuilt.submit();
const borrowHash = borrowBuilt.txHash;
await waitForTx(provider, borrowHash, freshAddress);
console.log(`tx_borrow=${borrowHash}`);

console.log("step=find_active");
const afterBorrow = await provider.fetchAddressUTxOs(scriptAddress);
const borrowerHash = paymentKeyHash(await fresh.getChangeAddress());
let activeUtxo = null;
for (const utxo of afterBorrow) {
  if (!utxo.output.plutusData) continue;
  let datum;
  try {
    datum = decodeLoanDatum(utxo);
  } catch {
    continue;
  }
  if (datum.kind !== "Active") continue;
  if (datum.borrower === borrowerHash) {
    activeUtxo = utxo;
    break;
  }
}
if (!activeUtxo) {
  console.error("Active loan not found after borrow.");
  process.exit(1);
}

console.log("step=repay");
const repayBuilt = await loan.repay(fresh, activeUtxo);
await repayBuilt.sign();
await repayBuilt.submit();
const repayHash = repayBuilt.txHash;
await waitForTx(provider, repayHash, freshAddress);
console.log(`tx_repay=${repayHash}`);

console.log("acceptance=ok");
console.log(`ACCEPT_MINT=${mintHash}`);
console.log(`ACCEPT_BORROW=${borrowHash}`);
console.log(`ACCEPT_REPAY=${repayHash}`);
