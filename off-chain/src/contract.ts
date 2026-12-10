import {
  applyParamsToScript,
  BuiltTx,
  deserializeAddress,
  deserializeDatum,
  guard,
  IFetcher,
  ISubmitter,
  mConStr0,
  mConStr1,
  mConStr2,
  mConStr3,
  NetworkInput,
  networkConfig,
  output,
  pubKeyAddress,
  referenceInput,
  resolveScriptHash,
  serializeAddressObj,
  spend,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
  type Data,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";

// Framework-agnostic Mesh bindings for the Kolatra loan validator. No Node-only
// imports — safe for browser and backend. The on-chain blueprint is bundled at
// build time from ../blueprint/plutus.json.

/**
 * Backdate Borrow/Repay/Claim `validFrom` so Mesh's time→slot conversion stays
 * at or behind the tip. Keep in sync with `VALIDITY_FROM_SKEW_MS` in settings.ts.
 */
export const LOAN_VALIDITY_FROM_SKEW_MS = 2_000;

/** The chain's "now": latest block time as POSIX ms. */
async function chainTime(fetcher: IFetcher): Promise<number> {
  const block = await fetcher.get("blocks/latest");
  return Number(block.time) * 1000;
}

/** Plutus language version the on-chain validators are compiled to. */
export const LANGUAGE_VERSION = "V3" as const;

/** Milliseconds in a 365-day year (matches `loan.ak`). */
export const MS_PER_YEAR = 31_536_000_000n;

/** Basis-points denominator (matches `loan.ak`). */
export const BPS_DENOMINATOR = 10_000n;

/** Max Borrow/Repay validity width in ms (matches `loan.ak`). */
export const MAX_VALIDITY_WIDTH_MS = 3_600_000;

/**
 * Shape of the CIP-57 blueprint produced by the on-chain `aiken build`. Only
 * the fields this library reads are named; the index signatures tolerate the
 * many other fields a real plutus.json carries (preamble, redeemer, datum, …).
 */
export type Blueprint = {
  validators: { title: string; compiledCode: string; [key: string]: unknown }[];
  [key: string]: unknown;
};

/** Compiled loan spending validator from the blueprint. */
export type LoanValidators = {
  /** Compiled code of the `loan` spend validator. */
  loan: string;
};

/**
 * The Settings instance loans are gated by: the settings NFT (policy id + hex
 * token name) and the address of the UTxO holding it. See `settingsRefFor` in
 * ./settings.ts.
 */
export type SettingsRef = {
  policyId: string;
  tokenName: string;
  address: string;
};

/** Terms locked into an Offer datum. */
export type OfferTerms = {
  principal: bigint;
  rateBps: bigint;
  durationMs: bigint;
  minCollateral: bigint;
};

export type OfferDatum = OfferTerms & {
  kind: "Offer";
  lender: string;
};

export type ActiveDatum = {
  kind: "Active";
  lender: string;
  borrower: string;
  principal: bigint;
  rateBps: bigint;
  startTime: number;
  deadline: number;
  collateral: bigint;
};

export type LoanDatum = OfferDatum | ActiveDatum;

// Aiken prefixes validator titles with their module name, e.g.
// "loan.loan.spend". We match on the "<validator>.<purpose>" suffix so the
// lookup is independent of the module (file) name.
export function findValidator(blueprint: Blueprint, suffix: string): string {
  const validator = blueprint.validators.find(
    (v) => v.title === suffix || v.title.endsWith(`.${suffix}`),
  );
  if (!validator) {
    const known = blueprint.validators.map((v) => v.title).join(", ");
    throw new Error(
      `Validator "${suffix}" not found in blueprint. Available: ${known}`,
    );
  }
  return validator.compiledCode;
}

/** Pull the loan spend validator out of a blueprint. */
export function getLoanValidators(blueprint: Blueprint): LoanValidators {
  return {
    loan: findValidator(blueprint, "loan.spend"),
  };
}

/** The blueprint inlined at build time, or null if none was bundled. */
export { bundledBlueprint };

/** Whether a blueprint was bundled into this build. */
export function hasBundledBlueprint(): boolean {
  return bundledBlueprint !== null;
}

/**
 * The loan validators bundled at build time. Throws if none was bundled —
 * build the on-chain component and run the off-chain `just build`.
 */
export function getBundledValidators(): LoanValidators {
  if (bundledBlueprint === null) {
    throw new Error(
      "No blueprint was bundled into this build. Build the on-chain component " +
        "(its `just build` writes ../blueprint/plutus.json), then run the " +
        "off-chain `just build`.",
    );
  }
  return getLoanValidators(bundledBlueprint);
}

/**
 * Where the contracts read the chain and send transactions. Every Mesh
 * provider (BlockfrostProvider, YaciProvider, ...) is both.
 */
export type GiftCardProvider = IFetcher & ISubmitter;

/** The UTxO holding the settings NFT, or undefined if it isn't on chain. */
export async function findSettingsUtxo(
  fetcher: IFetcher,
  settings: SettingsRef,
): Promise<UTxO | undefined> {
  const utxos = await fetcher.fetchAddressUTxOs(
    settings.address,
    settings.policyId + settings.tokenName,
  );
  return utxos.find((u) => u.output.plutusData !== undefined);
}

/**
 * Simple interest in lovelace, rounded up — mirrors `loan.ak`:
 * `ceil(principal * rate_bps * elapsed_ms / (10_000 * ms_per_year))`.
 */
export function interest(
  principal: bigint,
  rateBps: bigint,
  elapsedMs: bigint,
): bigint {
  if (principal <= 0n || rateBps <= 0n || elapsedMs <= 0n) return 0n;
  const numerator = principal * rateBps * elapsedMs;
  const denominator = BPS_DENOMINATOR * MS_PER_YEAR;
  return (numerator + denominator - 1n) / denominator;
}

/** Payment key hash of a bech32 address. */
export function paymentKeyHash(address: string): string {
  const { pubKeyHash } = deserializeAddress(address);
  if (!pubKeyHash) {
    throw new Error(`Address has no payment key hash: ${address}`);
  }
  return pubKeyHash;
}

/** Enterprise address for a payment key hash on the given network id. */
export function addressFromPaymentKeyHash(
  keyHash: string,
  networkId: number,
): string {
  return serializeAddressObj(pubKeyAddress(keyHash), networkId === 1 ? 1 : 0);
}

/** Lovelace locked in a UTxO (Mesh amount is `{unit,quantity}[]` or `{lovelace}`). */
export function lovelaceOf(utxo: UTxO): bigint {
  const amount = utxo.output.amount as unknown;
  if (Array.isArray(amount)) {
    const row = amount.find(
      (a: { unit?: string; quantity?: string | number | bigint }) =>
        a.unit === "lovelace",
    );
    return BigInt(row?.quantity ?? 0);
  }
  if (amount && typeof amount === "object" && "lovelace" in amount) {
    return BigInt(
      (amount as { lovelace: string | number | bigint }).lovelace ?? 0,
    );
  }
  return 0n;
}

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

function asConstr(data: unknown, what: string): { index: number; fields: DatumJson[] } {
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

/** Decode an inline loan datum from a UTxO. */
export function decodeLoanDatum(utxo: UTxO): LoanDatum {
  if (!utxo.output.plutusData) {
    throw new Error(
      `Loan UTxO ${utxo.input.txHash}#${utxo.input.outputIndex} has no inline datum`,
    );
  }
  const root = asConstr(
    deserializeDatum(utxo.output.plutusData),
    "loan datum",
  );
  if (root.index === 0) {
    if (root.fields.length !== 5) {
      throw new Error("Malformed Offer datum: expected 5 fields");
    }
    return {
      kind: "Offer",
      lender: asBytes(root.fields[0], "lender"),
      principal: asBigInt(root.fields[1], "principal"),
      rateBps: asBigInt(root.fields[2], "rate_bps"),
      durationMs: asBigInt(root.fields[3], "duration_ms"),
      minCollateral: asBigInt(root.fields[4], "min_collateral"),
    };
  }
  if (root.index === 1) {
    if (root.fields.length !== 7) {
      throw new Error("Malformed Active datum: expected 7 fields");
    }
    return {
      kind: "Active",
      lender: asBytes(root.fields[0], "lender"),
      borrower: asBytes(root.fields[1], "borrower"),
      principal: asBigInt(root.fields[2], "principal"),
      rateBps: asBigInt(root.fields[3], "rate_bps"),
      startTime: asNumber(root.fields[4], "start_time"),
      deadline: asNumber(root.fields[5], "deadline"),
      collateral: asBigInt(root.fields[6], "collateral"),
    };
  }
  throw new Error(`Unknown LoanDatum constructor ${root.index}`);
}

/** Encode an Offer datum as Mesh Plutus Data (Constr 0). */
export function offerDatumToData(d: Omit<OfferDatum, "kind">): Data {
  return mConStr0([
    d.lender,
    d.principal,
    d.rateBps,
    d.durationMs,
    d.minCollateral,
  ]);
}

/** Encode an Active datum as Mesh Plutus Data (Constr 1). */
export function activeDatumToData(d: Omit<ActiveDatum, "kind">): Data {
  return mConStr1([
    d.lender,
    d.borrower,
    d.principal,
    d.rateBps,
    d.startTime,
    d.deadline,
    d.collateral,
  ]);
}

export const Redeemer = {
  Borrow: (): Data => mConStr0([]),
  Repay: (): Data => mConStr1([]),
  Claim: (): Data => mConStr2([]),
  Cancel: (): Data => mConStr3([]),
} as const;

export type LoanContractInput = {
  /** Reads chain state and submits transactions. */
  provider: GiftCardProvider;
  /**
   * "preview", "preprod", "mainnet", or a Yaci `customNetwork(...)`. Addresses
   * and slot clocks are checked against it.
   */
  network: NetworkInput;
  /** Settings NFT the loan validator is parameterised by. */
  settings: SettingsRef;
};

export type LoanScripts = {
  script: string;
  scriptHash: string;
  address: string;
};

export type ValidityWindow = {
  /** POSIX ms lower bound (Finite). */
  from: number;
  /** POSIX ms upper bound (Finite, exclusive in Cardano). */
  until: number;
};

/**
 * Build a Finite `[from, until)` window with `0 < until - from <= maxWidth`.
 * Defaults backdate `from` by `VALIDITY_FROM_SKEW_MS` against the tip.
 */
export function boundedValidityWindow(
  tipMs: number,
  opts?: { from?: number; until?: number; widthMs?: number },
): ValidityWindow {
  const width = opts?.widthMs ?? MAX_VALIDITY_WIDTH_MS;
  if (width <= 0 || width > MAX_VALIDITY_WIDTH_MS) {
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

/**
 * Mesh loan builders that respect on-chain rules: single script-payment-credential
 * input, Finite upper bound with width ≤ 1 h, interest accrued to the upper bound.
 */
export class LoanContract {
  private readonly provider: GiftCardProvider;
  private readonly settings: SettingsRef;
  private readonly builder: TxBuilder;
  private readonly networkId: number;
  private readonly loanCompiledCode: string;
  private readonly parameterizedScript: string;
  private readonly scripts: LoanScripts;

  constructor(input: LoanContractInput) {
    this.provider = input.provider;
    this.settings = input.settings;
    this.builder = new TxBuilder({
      network: input.network,
      provider: input.provider,
    });
    this.networkId = networkConfig(input.network).networkId === 1 ? 1 : 0;
    this.loanCompiledCode = getBundledValidators().loan;
    this.parameterizedScript = applyParamsToScript(this.loanCompiledCode, [
      this.settings.policyId,
      this.settings.tokenName,
    ]);
    const scriptHash = resolveScriptHash(
      this.parameterizedScript,
      LANGUAGE_VERSION,
    );
    this.scripts = {
      script: this.parameterizedScript,
      scriptHash,
      address: this.builder.scriptAddress({
        code: this.parameterizedScript,
        version: LANGUAGE_VERSION,
      }),
    };
  }

  /** Parameterised loan script, hash, and address for this Settings instance. */
  getScripts(): LoanScripts {
    return { ...this.scripts };
  }

  private plutusScript() {
    return { code: this.parameterizedScript, version: LANGUAGE_VERSION };
  }

  /**
   * Lock an Offer at the loan script: lender signs as payer; principal lovelace
   * sit at the script with an Offer datum.
   */
  offer = async (
    wallet: TxWallet,
    terms: OfferTerms,
  ): Promise<BuiltTx> => {
    if (terms.principal <= 0n) throw new Error("principal must be positive");
    if (terms.minCollateral <= 0n) {
      throw new Error("minCollateral must be positive");
    }
    if (terms.durationMs <= 0n) throw new Error("durationMs must be positive");
    if (terms.rateBps < 0n) throw new Error("rateBps must be non-negative");

    const { changeAddress } = await this.builder.readPayer(wallet);
    const lender = paymentKeyHash(changeAddress);
    return this.builder.build(
      [
        output({
          address: this.scripts.address,
          value: { lovelace: terms.principal },
          datum: {
            type: "inline",
            data: offerDatumToData({ lender, ...terms }),
          },
          label: "loanOffer",
        }),
      ],
      { payer: wallet },
    );
  };

  /**
   * Accept an Offer: borrower signs; Settings attached as reference input;
   * Finite validity width ≤ 1 h; continuing Active keeps the Offer's address;
   * borrower receives ≥ principal; collateral locked.
   */
  borrow = async (
    wallet: TxWallet,
    offerUtxo: UTxO,
    collateral: bigint,
    opts?: { now?: number; widthMs?: number },
  ): Promise<BuiltTx> => {
    const offer = decodeLoanDatum(offerUtxo);
    if (offer.kind !== "Offer") {
      throw new Error("borrow requires an Offer UTxO");
    }
    if (collateral < offer.minCollateral) {
      throw new Error(
        `collateral ${collateral} is below minCollateral ${offer.minCollateral}`,
      );
    }

    const settingsUtxo = await findSettingsUtxo(this.provider, this.settings);
    if (settingsUtxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.settings.address}. ` +
          "Launch the Settings instance first (`just settings-init`).",
      );
    }

    const tip = opts?.now ?? (await chainTime(this.provider));
    const window = boundedValidityWindow(tip, { widthMs: opts?.widthMs });
    const { changeAddress } = await this.builder.readPayer(wallet);
    const borrower = paymentKeyHash(changeAddress);
    const active = {
      lender: offer.lender,
      borrower,
      principal: offer.principal,
      rateBps: offer.rateBps,
      startTime: window.from,
      deadline: window.from + Number(offer.durationMs),
      collateral,
    };

    return this.builder.build(
      [
        guard.pubKey({ keyHash: borrower }),
        spend.plutus({
          utxo: offerUtxo,
          script: this.plutusScript(),
          redeemer: { data: Redeemer.Borrow() },
          label: "loanOffer",
        }),
        referenceInput({ utxo: settingsUtxo, label: "settings" }),
        // Continuing output must keep the spent Offer's full address.
        output({
          address: offerUtxo.output.address,
          value: { lovelace: collateral },
          datum: { type: "inline", data: activeDatumToData(active) },
          label: "loanActive",
        }),
        output({
          address: changeAddress,
          value: { lovelace: offer.principal },
          label: "borrowerPrincipal",
        }),
        validity({ from: window.from, until: window.until }),
      ],
      { payer: wallet },
    );
  };

  /**
   * Repay an Active loan: borrower signs; pays lender principal + interest
   * accrued to the Finite upper bound; returns collateral to the borrower;
   * no continuing script output; single script input.
   */
  repay = async (
    wallet: TxWallet,
    activeUtxo: UTxO,
    opts?: { now?: number; widthMs?: number; from?: number; until?: number },
  ): Promise<BuiltTx> => {
    const active = decodeLoanDatum(activeUtxo);
    if (active.kind !== "Active") {
      throw new Error("repay requires an Active UTxO");
    }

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
          redeemer: { data: Redeemer.Repay() },
          label: "loanActive",
        }),
        output({
          address: lenderAddress,
          value: { lovelace: owed },
          label: "lenderRepayment",
        }),
        output({
          address: changeAddress,
          value: { lovelace: active.collateral },
          label: "borrowerCollateral",
        }),
        validity({ from: window.from, until: window.until }),
      ],
      { payer: wallet },
    );
  };

  /**
   * Claim collateral after the deadline: lender signs; validity entirely after
   * deadline; no continuing script output.
   */
  claim = async (
    wallet: TxWallet,
    activeUtxo: UTxO,
    opts?: { now?: number },
  ): Promise<BuiltTx> => {
    const active = decodeLoanDatum(activeUtxo);
    if (active.kind !== "Active") {
      throw new Error("claim requires an Active UTxO");
    }

    const tip = opts?.now ?? (await chainTime(this.provider));
    // is_entirely_after requires lower bound strictly after deadline.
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
          redeemer: { data: Redeemer.Claim() },
          label: "loanActive",
        }),
        output({
          address: changeAddress,
          value: { lovelace: active.collateral },
          label: "lenderClaim",
        }),
        validity({ from }),
      ],
      { payer: wallet },
    );
  };

  /**
   * Cancel an unborrowed Offer: lender signs; principal returned; no continuing
   * script output.
   */
  cancel = async (wallet: TxWallet, offerUtxo: UTxO): Promise<BuiltTx> => {
    const offer = decodeLoanDatum(offerUtxo);
    if (offer.kind !== "Offer") {
      throw new Error("cancel requires an Offer UTxO");
    }

    const { changeAddress } = await this.builder.readPayer(wallet);
    const lender = paymentKeyHash(changeAddress);
    if (lender !== offer.lender) {
      throw new Error("cancel wallet is not the Offer lender");
    }

    return this.builder.build(
      [
        guard.pubKey({ keyHash: lender }),
        spend.plutus({
          utxo: offerUtxo,
          script: this.plutusScript(),
          redeemer: { data: Redeemer.Cancel() },
          label: "loanOffer",
        }),
        output({
          address: changeAddress,
          value: { lovelace: offer.principal },
          label: "lenderCancel",
        }),
      ],
      { payer: wallet },
    );
  };

  /**
   * Intentionally invalid double-script-input borrow attempt (for e2e). Spends
   * two Offer UTxOs in one transaction; on-chain sole_script_input rejects it.
   */
  buildDoubleScriptInputBorrow = async (
    wallet: TxWallet,
    offerA: UTxO,
    offerB: UTxO,
    collateral: bigint,
    opts?: { now?: number; widthMs?: number },
  ): Promise<BuiltTx> => {
    const a = decodeLoanDatum(offerA);
    const b = decodeLoanDatum(offerB);
    if (a.kind !== "Offer" || b.kind !== "Offer") {
      throw new Error("double-input attempt requires two Offer UTxOs");
    }

    const settingsUtxo = await findSettingsUtxo(this.provider, this.settings);
    if (settingsUtxo === undefined) {
      throw new Error(`Settings UTxO not found at ${this.settings.address}`);
    }

    const tip = opts?.now ?? (await chainTime(this.provider));
    const window = boundedValidityWindow(tip, { widthMs: opts?.widthMs });
    const { changeAddress } = await this.builder.readPayer(wallet);
    const borrower = paymentKeyHash(changeAddress);
    const active = {
      lender: a.lender,
      borrower,
      principal: a.principal,
      rateBps: a.rateBps,
      startTime: window.from,
      deadline: window.from + Number(a.durationMs),
      collateral,
    };

    return this.builder.build(
      [
        guard.pubKey({ keyHash: borrower }),
        spend.plutus({
          utxo: offerA,
          script: this.plutusScript(),
          redeemer: { data: Redeemer.Borrow() },
          label: "loanOfferA",
        }),
        spend.plutus({
          utxo: offerB,
          script: this.plutusScript(),
          redeemer: { data: Redeemer.Borrow() },
          label: "loanOfferB",
        }),
        referenceInput({ utxo: settingsUtxo, label: "settings" }),
        output({
          address: offerA.output.address,
          value: { lovelace: collateral },
          datum: { type: "inline", data: activeDatumToData(active) },
          label: "loanActive",
        }),
        output({
          address: changeAddress,
          value: { lovelace: a.principal },
          label: "borrowerPrincipal",
        }),
        validity({ from: window.from, until: window.until }),
      ],
      { payer: wallet },
    );
  };

  /** Find the loan UTxO (inline datum) produced by a loan transaction. */
  getLoanUtxo = async (txHash: string): Promise<UTxO | undefined> => {
    const utxos = await this.provider.fetchUTxOs(txHash);
    return utxos.find((u) => u.output.plutusData !== undefined);
  };
}
