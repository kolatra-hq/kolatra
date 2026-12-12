#!/usr/bin/env node
/**
 * Cancel remaining v2 Offer UTxOs at the legacyLoanV2 address using the
 * pre-v3 blueprint hex (v2-loan.compiled.txt). Never prints secrets.
 *
 * Address: LEGACY_LOAN_V2_ADDRESS env, else deployments/preprod.json
 * legacyLoanV2.address, else current loan.address (before v3 record).
 */
import { writeFileSync, readFileSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  applyParamsToScript,
  deserializeDatum,
  guard,
  mConStr3,
  output,
  resolveScriptHash,
  serializePlutusScript,
  spend,
  TxBuilder,
} from "@meshsdk/core";

import {
  createWalletFromEnv,
  loadDeployment,
  loadEnv,
  resolveNetwork,
  waitForTx,
} from "../dist/node.js";
import { paymentKeyHash } from "../dist/contract.js";
import { settingsRefFor } from "../dist/settings.js";

const here = dirname(fileURLToPath(import.meta.url));
const offChainRoot = resolve(here, "..");
const repoRoot = resolve(offChainRoot, "..");
const deploymentJson = resolve(repoRoot, "deployments/preprod.json");

/** Default v2 loan address from the last pre-v3 preprod record. */
const DEFAULT_LEGACY_LOAN_V2 =
  "addr_test1wpz6rtt9d8m8mfnf6ydtc9xdwjvmwn006s7khz6rk3wv7lsw33fcy";

function loadV2LoanCompiled() {
  const path = resolve(here, "v2-loan.compiled.txt");
  if (!existsSync(path)) {
    throw new Error(
      `Missing ${path}. Rebuild from the pre-v3 loan.ak and write the loan.spend compiledCode here.`,
    );
  }
  const code = readFileSync(path, "utf8").trim();
  if (!/^[0-9a-fA-F]+$/.test(code)) {
    throw new Error("v2-loan.compiled.txt is not hex");
  }
  return code;
}

function parseV2Offer(plutusDataHex) {
  // Constr 0 Offer: lender, principal_total, rate_bps, duration_ms,
  // collateral, price_num, price_den, min_fill (8 fields).
  if (!plutusDataHex || typeof plutusDataHex !== "string") return null;
  let root;
  try {
    root = deserializeDatum(plutusDataHex);
  } catch {
    return null;
  }
  const index = root?.constructor ?? root?.alternative;
  if (Number(index) !== 0 || !Array.isArray(root.fields) || root.fields.length !== 8) {
    return null;
  }
  const lender = root.fields[0]?.bytes;
  const principal = root.fields[1]?.int;
  if (typeof lender !== "string" || principal === undefined) return null;
  return { lender, principal: BigInt(principal) };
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
const network = await resolveNetwork(env.env, provider);
const settings = settingsRefFor(deployment, env.env.networkId);
const changeAddress = await wallet.getChangeAddress();
const lenderHash = paymentKeyHash(changeAddress);

const record = existsSync(deploymentJson)
  ? JSON.parse(readFileSync(deploymentJson, "utf8"))
  : {};
const legacyAddress =
  (process.env.LEGACY_LOAN_V2_ADDRESS ?? "").trim() ||
  record.legacyLoanV2?.address ||
  record.loan?.address ||
  DEFAULT_LEGACY_LOAN_V2;

console.log(`legacy_loan_v2_address=${legacyAddress}`);
console.log(`lender_key_hash=${lenderHash}`);

const v2Compiled = loadV2LoanCompiled();
const parameterized = applyParamsToScript(v2Compiled, [
  settings.policyId,
  settings.tokenName,
]);
const scriptHash = resolveScriptHash(parameterized, "V3");
const expectedAddress = serializePlutusScript(
  { code: parameterized, version: "V3" },
  undefined,
  0,
  false,
).address;
console.log(`v2_script_hash=${scriptHash}`);
console.log(`v2_expected_address=${expectedAddress}`);
if (expectedAddress !== legacyAddress) {
  console.warn(
    "warn=legacy_v2_address_mismatch (continuing with override / recorded value)",
  );
}

const utxos = await provider.fetchAddressUTxOs(legacyAddress);
const cancelRedeemer = mConStr3([]);
const cancelled = [];
let skippedActive = 0;

for (const utxo of utxos) {
  const parsed = parseV2Offer(utxo.output.plutusData);
  if (!parsed) {
    console.log(
      `skip=${utxo.input.txHash}#${utxo.input.outputIndex} reason=not_v2_offer`,
    );
    skippedActive += 1;
    continue;
  }
  if (parsed.lender !== lenderHash) {
    console.log(
      `skip=${utxo.input.txHash}#${utxo.input.outputIndex} reason=other_lender`,
    );
    continue;
  }
  const principal = parsed.principal;
  if (principal <= 0n) {
    console.log(
      `skip=${utxo.input.txHash}#${utxo.input.outputIndex} reason=bad_principal`,
    );
    continue;
  }

  console.log(
    `cancel_candidate=${utxo.input.txHash}#${utxo.input.outputIndex} principal=${principal}`,
  );

  const builder = new TxBuilder({ network, provider });
  const built = await builder.build(
    [
      guard.pubKey({ keyHash: lenderHash }),
      spend.plutus({
        utxo,
        script: { code: parameterized, version: "V3" },
        redeemer: { data: cancelRedeemer },
        label: "loanOfferV2",
      }),
      output({
        address: changeAddress,
        value: { lovelace: principal },
        label: "lenderCancelV2",
      }),
    ],
    { payer: wallet },
  );
  await built.sign();
  await built.submit();
  const txHash = built.txHash;
  await waitForTx(provider, txHash, changeAddress);
  console.log(`tx_cancel_v2=${txHash}`);
  cancelled.push(txHash);
}

if (existsSync(deploymentJson)) {
  record.legacyLoanV2 = {
    address: legacyAddress,
    scriptHash,
    cancelledAt: new Date().toISOString(),
    cancelTxs: [
      ...(Array.isArray(record.legacyLoanV2?.cancelTxs)
        ? record.legacyLoanV2.cancelTxs
        : []),
      ...cancelled,
    ],
    note:
      skippedActive > 0
        ? `${skippedActive} non-Offer UTxO(s) left (Active/other); repay/claim separately`
        : undefined,
  };
  writeFileSync(deploymentJson, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`updated=${deploymentJson}`);
}

console.log(`cancelled_count=${cancelled.length}`);
console.log(`skipped_non_offer=${skippedActive}`);
console.log("cancel_v2=ok");
