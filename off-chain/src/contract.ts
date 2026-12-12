import { blake2b } from "@noble/hashes/blake2b";
import { bytesToHex, hexToBytes } from "@noble/hashes/utils";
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
  mint,
  mOutputReference,
  NetworkInput,
  networkConfig,
  output,
  pubKeyAddress,
  referenceInput,
  resolveScriptHash,
  serializeAddressObj,
  serializeData,
  spend,
  toMeshUtxo,
  TxBuilder,
  TxWallet,
  UTxO,
  validity,
  type Data,
} from "@meshsdk/core";

import { bundledBlueprint } from "./blueprint.generated.js";

/** ASCII 'O' — Offer thread token name prefix (hex). */
export const OFFER_TOKEN_PREFIX = "4f";

/** ASCII 'L' — Loan thread token name prefix (hex). */
export const LOAN_TOKEN_PREFIX = "4c";

/** Blake2b-224 digest as lowercase hex (28 bytes). */
export function blake2b224Hex(bytes: Uint8Array): string {
  return bytesToHex(blake2b(bytes, { dkLen: 28 }));
}

/** Plutus Data CBOR hex for an output reference (matches Aiken serialise_data). */
export function outputRefCborHex(txHash: string, outputIndex: number): string {
  return serializeData(mOutputReference(txHash, outputIndex));
}

/** Offer thread token asset name (hex) from the MintOffer seed ref. */
export function offerTokenName(seedTxHash: string, seedIndex: number): string {
  return (
    OFFER_TOKEN_PREFIX +
    blake2b224Hex(hexToBytes(outputRefCborHex(seedTxHash, seedIndex)))
  );
}

/**
 * Loan thread token asset name (hex) from the spent Offer ref alone (each
 * Offer UTxO is spent at most once).
 */
export function loanTokenName(offerTxHash: string, offerIndex: number): string {
  return (
    LOAN_TOKEN_PREFIX +
    blake2b224Hex(hexToBytes(outputRefCborHex(offerTxHash, offerIndex)))
  );
}

/** Mesh mint assets map uses hex asset names (no policy id). */
export type ThreadMintAssets = Record<string, bigint>;

/** Find the Offer thread token name on a UTxO under the loan policy. */
export function findOfferTokenName(
  utxo: UTxO,
  policyId: string,
): string | undefined {
  const amount = utxo.output.amount as unknown;
  if (!Array.isArray(amount)) return undefined;
  const prefix = `${policyId}${OFFER_TOKEN_PREFIX}`;
  for (const row of amount as { unit?: string; quantity?: string }[]) {
    if (
      typeof row.unit === "string" &&
      row.unit.startsWith(prefix) &&
      row.quantity === "1"
    ) {
      return row.unit.slice(policyId.length);
    }
  }
  return undefined;
}

/** Find the Loan thread token name on a UTxO under the loan policy. */
export function findLoanTokenName(
  utxo: UTxO,
  policyId: string,
): string | undefined {
  const amount = utxo.output.amount as unknown;
  if (!Array.isArray(amount)) return undefined;
  const prefix = `${policyId}${LOAN_TOKEN_PREFIX}`;
  for (const row of amount as { unit?: string; quantity?: string }[]) {
    if (
      typeof row.unit === "string" &&
      row.unit.startsWith(prefix) &&
      row.quantity === "1"
    ) {
      return row.unit.slice(policyId.length);
    }
  }
  return undefined;
}

/** True if the UTxO carries an Offer or Loan thread NFT under `policyId`. */
export function hasThreadToken(utxo: UTxO, policyId: string): boolean {
  return (
    findOfferTokenName(utxo, policyId) !== undefined ||
    findLoanTokenName(utxo, policyId) !== undefined
  );
}

// Framework-agnostic Mesh bindings for the Kolatra loan validator. No Node-only
// imports — safe for browser and backend. The on-chain blueprint is bundled at
// build time from ../blueprint/plutus.json.

/**
 * Backdate Borrow/Repay/Claim `validFrom` so Mesh's time→slot conversion stays
 * at or behind the tip. Keep in sync with `VALIDITY_FROM_SKEW_MS` in settings.ts.
 */
export const LOAN_VALIDITY_FROM_SKEW_MS = 2_000;

/** Companion lovelace that travels with native-asset collateral (not collateral). */
export const MIN_TOKEN_LOVELACE = 2_000_000n;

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

/** Native asset accepted as collateral (never ADA). */
export type CollateralAsset = {
  /** Hex policy id (56 chars). */
  policyId: string;
  /** Hex asset name (may be empty for some tokens; not ADA). */
  assetName: string;
};

/** Terms locked into an Offer datum. */
export type OfferTerms = {
  /** Lovelace still available to borrow. */
  principalTotal: bigint;
  rateBps: bigint;
  durationMs: bigint;
  collateral: CollateralAsset;
  /** Collateral units per lovelace as exact ratio num/den. */
  priceNum: bigint;
  priceDen: bigint;
  /** Minimum fill size (except when taking the whole remainder). */
  minFill: bigint;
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
  collateral: CollateralAsset;
  collateralQty: bigint;
};

export type LoanDatum = OfferDatum | ActiveDatum;

/** Mesh unit for a collateral asset (`policyId || assetName` hex). */
export function assetUnit(asset: CollateralAsset): string {
  return `${asset.policyId}${asset.assetName}`;
}

/**
 * Required collateral units for a fill — mirrors `loan.ak`:
 * `ceil(amount * price_num / price_den)`.
 */
export function requiredCollateral(
  amount: bigint,
  priceNum: bigint,
  priceDen: bigint,
): bigint {
  if (amount <= 0n) throw new Error("amount must be positive");
  if (priceNum <= 0n) throw new Error("priceNum must be positive");
  if (priceDen <= 0n) throw new Error("priceDen must be positive");
  return (amount * priceNum + priceDen - 1n) / priceDen;
}

/** Whether `amount` is an allowed fill against remaining principal / minFill. */
export function allowedFill(
  amount: bigint,
  principalTotal: bigint,
  minFill: bigint,
): boolean {
  return (
    amount > 0n &&
    amount <= principalTotal &&
    (amount >= minFill || amount === principalTotal)
  );
}

/**
 * Max lovelace fill such that `requiredCollateral(amount) <= collateralQty`
 * and `allowedFill` holds (or 0n if none).
 *
 * Inverse of ceil pricing: `floor(collateralQty * priceDen / priceNum)`,
 * capped by remaining principal.
 */
export function maxBorrowableFromCollateral(
  collateralQty: bigint,
  priceNum: bigint,
  priceDen: bigint,
  principalTotal: bigint,
  minFill: bigint,
): bigint {
  if (collateralQty <= 0n || principalTotal <= 0n) return 0n;
  if (priceNum <= 0n || priceDen <= 0n) {
    throw new Error("priceNum and priceDen must be positive");
  }
  let amount = (collateralQty * priceDen) / priceNum;
  if (amount > principalTotal) amount = principalTotal;
  while (amount > 0n) {
    if (
      allowedFill(amount, principalTotal, minFill) &&
      requiredCollateral(amount, priceNum, priceDen) <= collateralQty
    ) {
      return amount;
    }
    amount -= 1n;
  }
  return 0n;
}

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

/** Quantity of a native asset in a UTxO. */
export function quantityOf(utxo: UTxO, asset: CollateralAsset): bigint {
  const unit = assetUnit(asset);
  const amount = utxo.output.amount as unknown;
  if (Array.isArray(amount)) {
    const row = amount.find(
      (a: { unit?: string; quantity?: string | number | bigint }) =>
        a.unit === unit,
    );
    return BigInt(row?.quantity ?? 0);
  }
  if (amount && typeof amount === "object" && unit in amount) {
    return BigInt((amount as Record<string, string | number | bigint>)[unit] ?? 0);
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

function decodeCollateralAsset(data: unknown, what: string): CollateralAsset {
  const c = asConstr(data, what);
  if (c.index !== 0 || c.fields.length !== 2) {
    throw new Error(`Malformed ${what}: expected Constr 0 with 2 fields`);
  }
  return {
    policyId: asBytes(c.fields[0], `${what}.policy`),
    assetName: asBytes(c.fields[1], `${what}.name`),
  };
}

function collateralAssetToData(asset: CollateralAsset): Data {
  return mConStr0([asset.policyId, asset.assetName]);
}

function tokenValue(
  lovelace: bigint,
  asset: CollateralAsset,
  qty: bigint,
): Record<string, bigint> {
  return {
    lovelace,
    [assetUnit(asset)]: qty,
  };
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
    if (root.fields.length !== 8) {
      throw new Error("Malformed Offer datum: expected 8 fields");
    }
    return {
      kind: "Offer",
      lender: asBytes(root.fields[0], "lender"),
      principalTotal: asBigInt(root.fields[1], "principal_total"),
      rateBps: asBigInt(root.fields[2], "rate_bps"),
      durationMs: asBigInt(root.fields[3], "duration_ms"),
      collateral: decodeCollateralAsset(root.fields[4], "collateral"),
      priceNum: asBigInt(root.fields[5], "price_num"),
      priceDen: asBigInt(root.fields[6], "price_den"),
      minFill: asBigInt(root.fields[7], "min_fill"),
    };
  }
  if (root.index === 1) {
    if (root.fields.length !== 8) {
      throw new Error("Malformed Active datum: expected 8 fields");
    }
    return {
      kind: "Active",
      lender: asBytes(root.fields[0], "lender"),
      borrower: asBytes(root.fields[1], "borrower"),
      principal: asBigInt(root.fields[2], "principal"),
      rateBps: asBigInt(root.fields[3], "rate_bps"),
      startTime: asNumber(root.fields[4], "start_time"),
      deadline: asNumber(root.fields[5], "deadline"),
      collateral: decodeCollateralAsset(root.fields[6], "collateral"),
      collateralQty: asBigInt(root.fields[7], "collateral_qty"),
    };
  }
  throw new Error(`Unknown LoanDatum constructor ${root.index}`);
}

/** Encode an Offer datum as Mesh Plutus Data (Constr 0). */
export function offerDatumToData(d: Omit<OfferDatum, "kind">): Data {
  return mConStr0([
    d.lender,
    d.principalTotal,
    d.rateBps,
    d.durationMs,
    collateralAssetToData(d.collateral),
    d.priceNum,
    d.priceDen,
    d.minFill,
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
    collateralAssetToData(d.collateral),
    d.collateralQty,
  ]);
}

export const Redeemer = {
  Borrow: (amount: bigint): Data => mConStr0([amount]),
  Repay: (): Data => mConStr1([]),
  Claim: (): Data => mConStr2([]),
  Cancel: (): Data => mConStr3([]),
} as const;

/** Mint redeemers for Offer/Loan thread NFTs (loan.loan.mint). */
export const MintRedeemer = {
  MintOffer: (seedTxHash: string, seedIndex: number, outIx: number): Data =>
    mConStr0([mOutputReference(seedTxHash, seedIndex), outIx]),
  BorrowMint: (loanOutIx: number): Data => mConStr1([loanOutIx]),
  Burn: (): Data => mConStr2([]),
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
   * Lock an Offer at the loan script and mint its Offer thread NFT: lender
   * signs; a wallet UTxO is the one-shot seed for the token name.
   */
  offer = async (
    wallet: TxWallet,
    terms: OfferTerms,
  ): Promise<BuiltTx> => {
    if (terms.principalTotal <= 0n) {
      throw new Error("principalTotal must be positive");
    }
    if (terms.minFill <= 0n) throw new Error("minFill must be positive");
    if (terms.durationMs <= 0n) throw new Error("durationMs must be positive");
    if (terms.rateBps < 0n) throw new Error("rateBps must be non-negative");
    if (terms.priceNum <= 0n) throw new Error("priceNum must be positive");
    if (terms.priceDen <= 0n) throw new Error("priceDen must be positive");
    if (!terms.collateral.policyId) {
      throw new Error("collateral must be a native asset (not ADA)");
    }

    const { changeAddress, utxos } = await this.builder.readPayer(wallet);
    const seed = utxos[0];
    if (seed === undefined) throw new Error("No UTxOs found in wallet");
    const lender = paymentKeyHash(changeAddress);
    const tokenName = offerTokenName(seed.txHash, seed.outputIndex);
    const unit = `${this.scripts.scriptHash}${tokenName}`;

    return this.builder.build(
      [
        guard.pubKey({ keyHash: lender }),
        spend.pubKey({ utxo: toMeshUtxo(seed) }),
        mint.plutus({
          script: this.plutusScript(),
          redeemer: {
            data: (tx: { output: (label: string) => number }) =>
              MintRedeemer.MintOffer(
                seed.txHash,
                seed.outputIndex,
                tx.output("loanOffer"),
              ),
          },
          assets: { [tokenName]: 1n },
        }),
        output({
          address: this.scripts.address,
          value: {
            lovelace: terms.principalTotal,
            [unit]: 1n,
          },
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
   * Partial or full fill of an Offer: borrower signs; Settings as reference;
   * locks exact required collateral asset qty; optionally continues the Offer
   * with reduced principal_total.
   */
  borrow = async (
    wallet: TxWallet,
    offerUtxo: UTxO,
    amount: bigint,
    opts?: { now?: number; widthMs?: number },
  ): Promise<BuiltTx> => {
    const offer = decodeLoanDatum(offerUtxo);
    if (offer.kind !== "Offer") {
      throw new Error("borrow requires an Offer UTxO");
    }
    if (!allowedFill(amount, offer.principalTotal, offer.minFill)) {
      throw new Error(
        `fill amount ${amount} not allowed for principalTotal ${offer.principalTotal} minFill ${offer.minFill}`,
      );
    }

    const settingsUtxo = await findSettingsUtxo(this.provider, this.settings);
    if (settingsUtxo === undefined) {
      throw new Error(
        `Settings UTxO not found at ${this.settings.address}. ` +
          "Launch the Settings instance first (`just settings-init`).",
      );
    }

    const qty = requiredCollateral(amount, offer.priceNum, offer.priceDen);
    if (qty <= 0n) throw new Error("required collateral quantity must be positive");

    const tip = opts?.now ?? (await chainTime(this.provider));
    const window = boundedValidityWindow(tip, { widthMs: opts?.widthMs });
    const { changeAddress } = await this.builder.readPayer(wallet);
    const borrower = paymentKeyHash(changeAddress);
    const remaining = offer.principalTotal - amount;
    const offerToken = findOfferTokenName(
      offerUtxo,
      this.scripts.scriptHash,
    );
    if (offerToken === undefined) {
      throw new Error(
        "Offer UTxO is missing its Offer thread NFT (not a v3 Offer)",
      );
    }
    const active = {
      lender: offer.lender,
      borrower,
      principal: amount,
      rateBps: offer.rateBps,
      startTime: window.from,
      deadline: window.from + Number(offer.durationMs),
      collateral: offer.collateral,
      collateralQty: qty,
    };

    const policy = this.scripts.scriptHash;
    const loanName = loanTokenName(
      offerUtxo.input.txHash,
      offerUtxo.input.outputIndex,
    );
    const mintAssets: ThreadMintAssets = { [loanName]: 1n };
    if (remaining === 0n) mintAssets[offerToken] = -1n;

    const inputLovelace = lovelaceOf(offerUtxo);
    const leftover =
      remaining === 0n && inputLovelace > amount ? inputLovelace - amount : 0n;

    const parts = [
      guard.pubKey({ keyHash: borrower }),
      spend.plutus({
        utxo: offerUtxo,
        script: this.plutusScript(),
        redeemer: { data: Redeemer.Borrow(amount) },
        label: "loanOffer",
      }),
      referenceInput({ utxo: settingsUtxo, label: "settings" }),
      mint.plutus({
        script: this.plutusScript(),
        redeemer: {
          data: (tx: { output: (label: string) => number }) =>
            MintRedeemer.BorrowMint(tx.output("loanActive")),
        },
        assets: mintAssets,
      }),
      output({
        address: offerUtxo.output.address,
        value: {
          ...tokenValue(MIN_TOKEN_LOVELACE, offer.collateral, qty),
          [`${policy}${loanName}`]: 1n,
        },
        datum: { type: "inline", data: activeDatumToData(active) },
        label: "loanActive",
      }),
      output({
        address: changeAddress,
        value: { lovelace: amount },
        label: "borrowerPrincipal",
      }),
      validity({ from: window.from, until: window.until }),
    ];

    if (remaining > 0n) {
      parts.splice(
        5,
        0,
        output({
          address: offerUtxo.output.address,
          value: {
            lovelace: remaining,
            [`${policy}${offerToken}`]: 1n,
          },
          datum: {
            type: "inline",
            data: offerDatumToData({
              lender: offer.lender,
              principalTotal: remaining,
              rateBps: offer.rateBps,
              durationMs: offer.durationMs,
              collateral: offer.collateral,
              priceNum: offer.priceNum,
              priceDen: offer.priceDen,
              minFill: offer.minFill,
            }),
          },
          label: "loanOfferContinue",
        }),
      );
    } else if (leftover > 0n) {
      parts.splice(
        5,
        0,
        output({
          address: addressFromPaymentKeyHash(offer.lender, this.networkId),
          value: { lovelace: leftover },
          label: "lenderLeftover",
        }),
      );
    }

    return this.builder.build(parts, { payer: wallet });
  };

  /**
   * Repay an Active loan: borrower signs; pays lender principal + interest
   * accrued to the Finite upper bound; returns collateral asset to borrower.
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

    const companion = lovelaceOf(activeUtxo);
    const loanToken = findLoanTokenName(activeUtxo, this.scripts.scriptHash);
    if (loanToken === undefined) {
      throw new Error(
        "Active UTxO is missing its Loan thread NFT (not a v3 Active)",
      );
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
        mint.plutus({
          script: this.plutusScript(),
          redeemer: { data: MintRedeemer.Burn() },
          assets: { [loanToken]: -1n },
        }),
        output({
          address: lenderAddress,
          value: { lovelace: owed },
          label: "lenderRepayment",
        }),
        output({
          address: changeAddress,
          value: tokenValue(companion, active.collateral, active.collateralQty),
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

    const companion = lovelaceOf(activeUtxo);
    const loanToken = findLoanTokenName(activeUtxo, this.scripts.scriptHash);
    if (loanToken === undefined) {
      throw new Error(
        "Active UTxO is missing its Loan thread NFT (not a v3 Active)",
      );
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
        mint.plutus({
          script: this.plutusScript(),
          redeemer: { data: MintRedeemer.Burn() },
          assets: { [loanToken]: -1n },
        }),
        output({
          address: changeAddress,
          value: tokenValue(companion, active.collateral, active.collateralQty),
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

    const offerToken = findOfferTokenName(offerUtxo, this.scripts.scriptHash);
    if (offerToken === undefined) {
      throw new Error(
        "Offer UTxO is missing its Offer thread NFT (not a v3 Offer)",
      );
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
        mint.plutus({
          script: this.plutusScript(),
          redeemer: { data: MintRedeemer.Burn() },
          assets: { [offerToken]: -1n },
        }),
        output({
          address: changeAddress,
          value: { lovelace: offer.principalTotal },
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
    amount: bigint,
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
    const qty = requiredCollateral(amount, a.priceNum, a.priceDen);
    const active = {
      lender: a.lender,
      borrower,
      principal: amount,
      rateBps: a.rateBps,
      startTime: window.from,
      deadline: window.from + Number(a.durationMs),
      collateral: a.collateral,
      collateralQty: qty,
    };

    return this.builder.build(
      [
        guard.pubKey({ keyHash: borrower }),
        spend.plutus({
          utxo: offerA,
          script: this.plutusScript(),
          redeemer: { data: Redeemer.Borrow(amount) },
          label: "loanOfferA",
        }),
        spend.plutus({
          utxo: offerB,
          script: this.plutusScript(),
          redeemer: { data: Redeemer.Borrow(amount) },
          label: "loanOfferB",
        }),
        referenceInput({ utxo: settingsUtxo, label: "settings" }),
        output({
          address: offerA.output.address,
          value: tokenValue(MIN_TOKEN_LOVELACE, a.collateral, qty),
          datum: { type: "inline", data: activeDatumToData(active) },
          label: "loanActive",
        }),
        output({
          address: changeAddress,
          value: { lovelace: amount },
          label: "borrowerPrincipal",
        }),
        validity({ from: window.from, until: window.until }),
      ],
      { payer: wallet },
    );
  };

  /** Find all loan UTxOs (inline datum) produced by a transaction. */
  getLoanUtxos = async (txHash: string): Promise<UTxO[]> => {
    const utxos = await this.provider.fetchUTxOs(txHash);
    return utxos.filter((u) => u.output.plutusData !== undefined);
  };

  /** Find the first loan UTxO of the given kind produced by a transaction. */
  getLoanUtxo = async (
    txHash: string,
    kind?: "Offer" | "Active",
  ): Promise<UTxO | undefined> => {
    const utxos = await this.getLoanUtxos(txHash);
    if (kind === undefined) return utxos[0];
    return utxos.find((u) => decodeLoanDatum(u).kind === kind);
  };
}
