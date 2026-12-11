/**
 * v1 loan script helpers — repay/claim only for Active UTxOs locked under the
 * pre-v2 (ADA collateral) validator. New offers/borrows always use LoanContract.
 */
import {
  applyParamsToScript,
  BuiltTx,
  deserializeDatum,
  guard,
  IFetcher,
  ISubmitter,
  mConStr1,
  mConStr2,
  NetworkInput,
  networkConfig,
  output,
  resolveScriptHash,
  spend,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
  type Data,
} from "@meshsdk/core";

import {
  addressFromPaymentKeyHash,
  interest,
  LOAN_VALIDITY_FROM_SKEW_MS,
  lovelaceOf,
  MAX_VALIDITY_WIDTH_MS,
  paymentKeyHash,
  type GiftCardProvider,
  type SettingsRef,
} from "./contract.js";
import { V1_LOAN_COMPILED } from "./legacy-loan.compiled.js";
import { chainTime } from "./settings.js";

const LANGUAGE_VERSION = "V3" as const;

export type LegacyActiveDatum = {
  kind: "LegacyActive";
  lender: string;
  borrower: string;
  principal: bigint;
  rateBps: bigint;
  startTime: number;
  deadline: number;
  /** Lovelace locked as collateral (v1). */
  collateralLovelace: bigint;
};

type DatumJson = {
  constructor?: number | bigint;
  alternative?: number | bigint;
  fields?: unknown[];
  bytes?: string;
  int?: number | bigint;
};

function constrIndex(value: DatumJson | undefined): number | null {
  const index = value?.constructor ?? value?.alternative;
  return typeof index === "number" || typeof index === "bigint"
    ? Number(index)
    : null;
}

function asConstr(
  data: unknown,
  what: string,
): { index: number; fields: DatumJson[] } {
  const d = data as DatumJson;
  const index = constrIndex(d);
  if (index === null || !Array.isArray(d.fields)) {
    throw new Error(`Malformed ${what}: expected a Plutus constructor`);
  }
  return { index, fields: d.fields as DatumJson[] };
}

function asBytes(data: unknown, what: string): string {
  const d = data as DatumJson;
  if (typeof d?.bytes !== "string") {
    throw new Error(`Malformed ${what}: expected bytes`);
  }
  return d.bytes;
}

function asBigInt(data: unknown, what: string): bigint {
  const d = data as DatumJson;
  if (d?.int === undefined) {
    throw new Error(`Malformed ${what}: expected int`);
  }
  return BigInt(d.int);
}

function asNumber(data: unknown, what: string): number {
  return Number(asBigInt(data, what));
}

/** Decode a v1 Active datum (7 fields, ADA collateral). */
export function decodeLegacyActiveDatum(utxo: UTxO): LegacyActiveDatum {
  if (!utxo.output.plutusData) {
    throw new Error(
      `Legacy loan UTxO ${utxo.input.txHash}#${utxo.input.outputIndex} has no inline datum`,
    );
  }
  const root = asConstr(
    deserializeDatum(utxo.output.plutusData),
    "legacy loan datum",
  );
  if (root.index !== 1 || root.fields.length !== 7) {
    throw new Error("Not a v1 Active datum");
  }
  return {
    kind: "LegacyActive",
    lender: asBytes(root.fields[0], "lender"),
    borrower: asBytes(root.fields[1], "borrower"),
    principal: asBigInt(root.fields[2], "principal"),
    rateBps: asBigInt(root.fields[3], "rate_bps"),
    startTime: asNumber(root.fields[4], "start_time"),
    deadline: asNumber(root.fields[5], "deadline"),
    collateralLovelace: asBigInt(root.fields[6], "collateral"),
  };
}

/** True when the UTxO looks like a v1 Active (not v2). */
export function isLegacyActiveUtxo(utxo: UTxO): boolean {
  try {
    decodeLegacyActiveDatum(utxo);
    return true;
  } catch {
    return false;
  }
}

function boundedValidityWindow(
  tipMs: number,
  opts?: { widthMs?: number; from?: number; until?: number },
): { from: number; until: number } {
  const width = opts?.widthMs ?? Math.min(60_000, MAX_VALIDITY_WIDTH_MS);
  if (!(width > 0) || width > MAX_VALIDITY_WIDTH_MS) {
    throw new Error(
      `Validity width must be in (0, ${MAX_VALIDITY_WIDTH_MS}]; got ${width}`,
    );
  }
  const from = opts?.from ?? tipMs - LOAN_VALIDITY_FROM_SKEW_MS;
  const until = opts?.until ?? from + width;
  if (!(until > from) || until - from > MAX_VALIDITY_WIDTH_MS) {
    throw new Error(
      `Invalid Finite validity window [${from}, ${until}) — need 0 < width <= ${MAX_VALIDITY_WIDTH_MS}`,
    );
  }
  return { from, until };
}

export type LegacyLoanContractInput = {
  provider: IFetcher & ISubmitter;
  network: NetworkInput;
  settings: SettingsRef;
};

/**
 * Mesh builders for the v1 loan script (same Settings params as v2).
 * Only repay / claim — no offer / borrow.
 */
export class LegacyLoanContract {
  private readonly provider: GiftCardProvider;
  private readonly builder: TxBuilder;
  private readonly networkId: number;
  private readonly parameterizedScript: string;
  readonly scriptHash: string;
  readonly address: string;

  constructor(input: LegacyLoanContractInput) {
    this.provider = input.provider;
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
    this.networkId = networkConfig(input.network).networkId === 1 ? 1 : 0;
    this.parameterizedScript = applyParamsToScript(V1_LOAN_COMPILED, [
      input.settings.policyId,
      input.settings.tokenName,
    ]);
    this.scriptHash = resolveScriptHash(
      this.parameterizedScript,
      LANGUAGE_VERSION,
    );
    this.address = this.builder.scriptAddress({
      code: this.parameterizedScript,
      version: LANGUAGE_VERSION,
    });
  }

  private plutusScript() {
    return { code: this.parameterizedScript, version: LANGUAGE_VERSION };
  }

  repay = async (
    wallet: TxWallet,
    activeUtxo: UTxO,
    opts?: { now?: number; widthMs?: number; from?: number; until?: number },
  ): Promise<BuiltTx> => {
    const active = decodeLegacyActiveDatum(activeUtxo);
    const tip = opts?.now ?? (await chainTime(this.provider));
    const window = boundedValidityWindow(tip, {
      widthMs: opts?.widthMs,
      from: opts?.from,
      until: opts?.until,
    });
    const owed =
      active.principal +
      interest(
        active.principal,
        active.rateBps,
        BigInt(window.until - active.startTime),
      );
    const lenderAddress = addressFromPaymentKeyHash(
      active.lender,
      this.networkId,
    );
    const { changeAddress } = await this.builder.readPayer(wallet);
    const borrower = paymentKeyHash(changeAddress);
    if (borrower !== active.borrower) {
      throw new Error("repay wallet is not the Active borrower");
    }

    return this.builder.build(
      [
        guard.pubKey({ keyHash: borrower }),
        spend.plutus({
          utxo: activeUtxo,
          script: this.plutusScript(),
          redeemer: { data: mConStr1([]) as Data },
          label: "loanActiveV1",
        }),
        output({
          address: lenderAddress,
          value: { lovelace: owed },
          label: "lenderRepayment",
        }),
        output({
          address: changeAddress,
          value: { lovelace: active.collateralLovelace },
          label: "borrowerCollateral",
        }),
        validity({ from: window.from, until: window.until }),
      ],
      { payer: wallet },
    );
  };

  claim = async (
    wallet: TxWallet,
    activeUtxo: UTxO,
    opts?: { now?: number },
  ): Promise<BuiltTx> => {
    const active = decodeLegacyActiveDatum(activeUtxo);
    const tip = opts?.now ?? (await chainTime(this.provider));
    const from = Math.max(tip - LOAN_VALIDITY_FROM_SKEW_MS, active.deadline + 1);
    if (from <= active.deadline) {
      throw new Error(
        `Cannot claim before deadline ${active.deadline}; validFrom would be ${from}`,
      );
    }
    const { changeAddress } = await this.builder.readPayer(wallet);
    const lender = paymentKeyHash(changeAddress);
    if (lender !== active.lender) {
      throw new Error("claim wallet is not the Active lender");
    }

    return this.builder.build(
      [
        guard.pubKey({ keyHash: lender }),
        spend.plutus({
          utxo: activeUtxo,
          script: this.plutusScript(),
          redeemer: { data: mConStr2([]) as Data },
          label: "loanActiveV1",
        }),
        output({
          address: changeAddress,
          value: { lovelace: active.collateralLovelace },
          label: "lenderClaim",
        }),
        validity({ from }),
      ],
      { payer: wallet },
    );
  };
}

/** Map a v1 Active into the v2 ActiveDatum shape for shared UI helpers. */
export function legacyActiveAsV2Shape(active: LegacyActiveDatum): {
  kind: "Active";
  lender: string;
  borrower: string;
  principal: bigint;
  rateBps: bigint;
  startTime: number;
  deadline: number;
  collateral: { policyId: string; assetName: string };
  collateralQty: bigint;
} {
  return {
    kind: "Active",
    lender: active.lender,
    borrower: active.borrower,
    principal: active.principal,
    rateBps: active.rateBps,
    startTime: active.startTime,
    deadline: active.deadline,
    // Empty policy marks ADA collateral for UI (never used in v2 builders).
    collateral: { policyId: "", assetName: "" },
    collateralQty: active.collateralLovelace,
  };
}
