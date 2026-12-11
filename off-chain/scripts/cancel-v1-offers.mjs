#!/usr/bin/env node
/**
 * Cancel remaining v1 Offer UTxOs at the legacy loan script address using the
 * pre-v2 blueprint (git). Never prints secrets. Prints cancel tx hashes only.
 *
 * Legacy address is read from deployments/preprod.json.legacyLoan (if set) or
 * the previous recorded loan.address before this run overwrote it — pass
 * LEGACY_LOAN_ADDRESS env to override.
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

/** Default legacy (v1) loan address from the last pre-v2 preprod record. */
const DEFAULT_LEGACY_LOAN =
  "addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0";

function loadV1LoanCompiled() {
  // Pre-extracted from the last v1 `loan.ak` blueprint (matches legacy preprod
  // script hash b5d14d10…0936). plutus.json is gitignored, so we ship the hex.
  const path = resolve(here, "v1-loan.compiled.txt");
  if (!existsSync(path)) {
    throw new Error(
      `Missing ${path}. Rebuild from the pre-v2 loan.ak and write the loan.spend compiledCode here.`,
    );
  }
  const code = readFileSync(path, "utf8").trim();
  if (!/^[0-9a-fA-F]+$/.test(code)) {
    throw new Error("v1-loan.compiled.txt is not hex");
  }
  return code;
}

function parseV1Offer(plutusDataHex) {
  // Constr 0 Offer: lender, principal, rate_bps, duration_ms, min_collateral
  if (!plutusDataHex || typeof plutusDataHex !== "string") return null;
  let root;
  try {
    root = deserializeDatum(plutusDataHex);
  } catch {
    return null;
  }
  const index = root?.constructor ?? root?.alternative;
  if (Number(index) !== 0 || !Array.isArray(root.fields) || root.fields.length < 5) {
    return null;
  }
  // v2 Offer has 8 fields — skip those (belong on the new address).
  if (root.fields.length !== 5) return null;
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
  (process.env.LEGACY_LOAN_ADDRESS ?? "").trim() ||
  record.legacyLoan?.address ||
  DEFAULT_LEGACY_LOAN;

console.log(`legacy_loan_address=${legacyAddress}`);
console.log(`lender_key_hash=${lenderHash}`);

const v1Compiled = loadV1LoanCompiled();
const parameterized = applyParamsToScript(v1Compiled, [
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
console.log(`v1_script_hash=${scriptHash}`);
console.log(`v1_expected_address=${expectedAddress}`);
if (expectedAddress !== legacyAddress) {
  console.warn(
    "warn=legacy_address_mismatch (continuing with LEGACY_LOAN_ADDRESS / recorded value)",
  );
}

const utxos = await provider.fetchAddressUTxOs(legacyAddress);
const cancelRedeemer = mConStr3([]);
const cancelled = [];

for (const utxo of utxos) {
  const parsed = parseV1Offer(utxo.output.plutusData);
  if (!parsed) {
    console.log(`skip=${utxo.input.txHash}#${utxo.input.outputIndex} reason=not_v1_offer`);
    continue;
  }
  if (parsed.lender !== lenderHash) {
    console.log(`skip=${utxo.input.txHash}#${utxo.input.outputIndex} reason=other_lender`);
    continue;
  }
  const principal = parsed.principal;
  if (principal <= 0n) {
    console.log(`skip=${utxo.input.txHash}#${utxo.input.outputIndex} reason=bad_principal`);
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
        label: "loanOfferV1",
      }),
      output({
        address: changeAddress,
        value: { lovelace: principal },
        label: "lenderCancelV1",
      }),
    ],
    { payer: wallet },
  );
  await built.sign();
  await built.submit();
  const txHash = built.txHash;
  await waitForTx(provider, txHash, changeAddress);
  console.log(`tx_cancel_v1=${txHash}`);
  cancelled.push(txHash);
}

if (existsSync(deploymentJson)) {
  record.legacyLoan = {
    address: legacyAddress,
    scriptHash,
    cancelledAt: new Date().toISOString(),
    cancelTxs: cancelled,
  };
  writeFileSync(deploymentJson, `${JSON.stringify(record, null, 2)}\n`);
  console.log(`updated=${deploymentJson}`);
}

console.log(`cancelled_count=${cancelled.length}`);
console.log("cancel_v1=ok");
