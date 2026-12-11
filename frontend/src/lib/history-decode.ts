/**
 * Pure loan History / Market datum decode (no Mesh).
 * Safe for Cloudflare Pages Functions and Vite middleware.
 */

export type HistoryEventType =
  | "Offer"
  | "Borrowed"
  | "Repaid"
  | "Claimed"
  | "Cancelled";

export type HistoryEvent = {
  type: HistoryEventType;
  txHash: string;
  blockTime: number;
  principal: bigint | null;
  rateBps: bigint | null;
  /** Offer duration_ms, or Active (deadline - startTime) when known. */
  durationMs: bigint | null;
  /** Offer min_fill, or Active collateral_qty when known. */
  collateral: bigint | null;
};

export type BlockfrostAddressTx = {
  tx_hash: string;
  tx_index?: number;
  block_height?: number;
  block_time: number;
};

export type BlockfrostTxUtxo = {
  address: string;
  amount?: { unit: string; quantity: string }[];
  inline_datum?: string | null;
  data_hash?: string | null;
};

export type BlockfrostTxUtxos = {
  inputs: BlockfrostTxUtxo[];
  outputs: BlockfrostTxUtxo[];
};

export type BlockfrostRedeemer = {
  tx_index: number;
  purpose: string;
  script_hash: string;
  redeemer_data_hash?: string;
  datum_hash?: string;
};

export type BlockfrostDatumJson = {
  json_value?: unknown;
  cbor?: string;
};

/** Redeemer Constr index → History event type (Borrow/Repay/Claim/Cancel). */
export function historyTypeFromRedeemerIndex(
  index: number,
): HistoryEventType | null {
  if (index === 0) return "Borrowed";
  if (index === 1) return "Repaid";
  if (index === 2) return "Claimed";
  if (index === 3) return "Cancelled";
  return null;
}

type ConstrLike = {
  index?: number | bigint;
  constructor?: number | bigint;
  fields?: unknown[];
};

function asIndex(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return null;
}

function constrIndex(data: unknown): number | null {
  if (!data || typeof data !== "object") return null;
  const c = data as ConstrLike;
  return asIndex(c.index) ?? asIndex(c.constructor);
}

function constrFields(data: unknown): unknown[] {
  if (!data || typeof data !== "object") return [];
  const c = data as ConstrLike;
  return Array.isArray(c.fields) ? c.fields : [];
}

function fieldInt(fields: unknown[], i: number): bigint | null {
  const f = fields[i];
  if (f == null) return null;
  if (typeof f === "bigint") return f;
  if (typeof f === "number") return BigInt(Math.trunc(f));
  if (typeof f === "string" && /^-?\d+$/.test(f)) return BigInt(f);
  if (typeof f === "object" && f !== null && "int" in f) {
    return BigInt(String((f as { int: string | number }).int));
  }
  return null;
}

function fieldBytes(fields: unknown[], i: number): string | null {
  const f = fields[i];
  if (f == null) return null;
  if (typeof f === "string") return f;
  if (typeof f === "object" && f !== null && "bytes" in f) {
    const b = (f as { bytes: unknown }).bytes;
    return typeof b === "string" ? b : null;
  }
  return null;
}

function fieldCollateralAsset(
  fields: unknown[],
  i: number,
): { policy: string | null; name: string | null } {
  const f = fields[i];
  if (!f || typeof f !== "object") return { policy: null, name: null };
  const inner = constrFields(f);
  return {
    policy: fieldBytes(inner, 0),
    name: fieldBytes(inner, 1),
  };
}

export type LoanTerms = {
  kind: "Offer" | "Active" | null;
  principal: bigint | null;
  rateBps: bigint | null;
  durationMs: bigint | null;
  /** Offer: min_fill; Active: collateral_qty (native units, not ADA). */
  collateral: bigint | null;
  priceNum: bigint | null;
  priceDen: bigint | null;
  collateralPolicy: string | null;
  collateralName: string | null;
};

const EMPTY_TERMS: LoanTerms = {
  kind: null,
  principal: null,
  rateBps: null,
  durationMs: null,
  collateral: null,
  priceNum: null,
  priceDen: null,
  collateralPolicy: null,
  collateralName: null,
};

/**
 * Parse Offer (constr 0) or Active (constr 1) from Blockfrost/Mesh JSON
 * (objects only — CBOR hex is handled by the client wrapper in history.ts).
 */
export function termsFromLoanDatum(data: unknown): LoanTerms {
  let root = data;
  if (typeof data === "string") {
    // CBOR hex requires Mesh; Functions should pass json_value instead.
    return EMPTY_TERMS;
  }
  if (
    root &&
    typeof root === "object" &&
    "json_value" in (root as object) &&
    (root as BlockfrostDatumJson).json_value !== undefined
  ) {
    root = (root as BlockfrostDatumJson).json_value;
  }

  const index = constrIndex(root);
  const fields = constrFields(root);
  // v2 Offer: lender, principal_total, rate, duration, collateral asset,
  // price_num, price_den, min_fill
  if (index === 0 && fields.length >= 8) {
    const asset = fieldCollateralAsset(fields, 4);
    return {
      kind: "Offer",
      principal: fieldInt(fields, 1),
      rateBps: fieldInt(fields, 2),
      durationMs: fieldInt(fields, 3),
      collateral: fieldInt(fields, 7),
      priceNum: fieldInt(fields, 5),
      priceDen: fieldInt(fields, 6),
      collateralPolicy: asset.policy,
      collateralName: asset.name,
    };
  }
  // v1 Offer: lender, principal, rate, duration, min_collateral (ADA)
  if (index === 0 && fields.length === 5) {
    return {
      kind: "Offer",
      principal: fieldInt(fields, 1),
      rateBps: fieldInt(fields, 2),
      durationMs: fieldInt(fields, 3),
      collateral: fieldInt(fields, 4),
      priceNum: null,
      priceDen: null,
      collateralPolicy: null,
      collateralName: null,
    };
  }
  // v2 Active: …, collateral asset, collateral_qty
  if (index === 1 && fields.length >= 8) {
    const start = fieldInt(fields, 4);
    const deadline = fieldInt(fields, 5);
    const durationMs =
      start != null && deadline != null && deadline >= start
        ? deadline - start
        : null;
    const asset = fieldCollateralAsset(fields, 6);
    return {
      kind: "Active",
      principal: fieldInt(fields, 2),
      rateBps: fieldInt(fields, 3),
      durationMs,
      collateral: fieldInt(fields, 7),
      priceNum: null,
      priceDen: null,
      collateralPolicy: asset.policy,
      collateralName: asset.name,
    };
  }
  // v1 Active: …, collateral lovelace
  if (index === 1 && fields.length === 7) {
    const start = fieldInt(fields, 4);
    const deadline = fieldInt(fields, 5);
    const durationMs =
      start != null && deadline != null && deadline >= start
        ? deadline - start
        : null;
    return {
      kind: "Active",
      principal: fieldInt(fields, 2),
      rateBps: fieldInt(fields, 3),
      durationMs,
      collateral: fieldInt(fields, 6),
      priceNum: null,
      priceDen: null,
      collateralPolicy: null,
      collateralName: null,
    };
  }
  return EMPTY_TERMS;
}

/** Parse redeemer Constr index from Blockfrost datum JSON. */
export function redeemerIndexFromDatum(data: unknown): number | null {
  let root = data;
  if (typeof data === "string") return null;
  if (
    root &&
    typeof root === "object" &&
    "json_value" in (root as object) &&
    (root as BlockfrostDatumJson).json_value !== undefined
  ) {
    root = (root as BlockfrostDatumJson).json_value;
  }
  return constrIndex(root);
}

function isLoanScriptOutput(
  out: BlockfrostTxUtxo,
  loanAddress: string,
): boolean {
  return out.address === loanAddress;
}

/**
 * Classify one tx into a HistoryEvent (or null if unrelated / undecodable).
 */
export function classifyLoanTx(input: {
  txHash: string;
  blockTime: number;
  loanAddress: string;
  loanScriptHash: string;
  utxos: BlockfrostTxUtxos;
  redeemers: BlockfrostRedeemer[];
  /** Optional pre-fetched datum JSON by hash. */
  datumByHash?: Record<string, unknown>;
}): HistoryEvent | null {
  const { txHash, blockTime, loanAddress, loanScriptHash, utxos, redeemers } =
    input;
  const datumByHash = input.datumByHash ?? {};

  const spend = redeemers.find(
    (r) =>
      r.purpose === "spend" &&
      r.script_hash.toLowerCase() === loanScriptHash.toLowerCase(),
  );

  const scriptOuts = utxos.outputs.filter((o) =>
    isLoanScriptOutput(o, loanAddress),
  );

  const resolveTerms = (): LoanTerms => {
    for (const o of scriptOuts) {
      if (o.data_hash && datumByHash[o.data_hash]) {
        const t = termsFromLoanDatum(datumByHash[o.data_hash]);
        if (t.kind) return t;
      }
      if (o.inline_datum) {
        const t = termsFromLoanDatum(o.inline_datum);
        if (t.kind) return t;
      }
    }
    for (const i of utxos.inputs) {
      if (!isLoanScriptOutput(i, loanAddress)) continue;
      if (i.data_hash && datumByHash[i.data_hash]) {
        const t = termsFromLoanDatum(datumByHash[i.data_hash]);
        if (t.kind) return t;
      }
      if (i.inline_datum) {
        const t = termsFromLoanDatum(i.inline_datum);
        if (t.kind) return t;
      }
    }
    return EMPTY_TERMS;
  };

  if (!spend) {
    const offerOut = scriptOuts.find((o) => o.inline_datum || o.data_hash);
    if (!offerOut) return null;
    const terms = resolveTerms();
    return {
      type: "Offer",
      txHash,
      blockTime,
      principal: terms.principal,
      rateBps: terms.rateBps,
      durationMs: terms.durationMs,
      collateral: terms.collateral,
    };
  }

  const redeemerHash = spend.redeemer_data_hash ?? spend.datum_hash;
  let rIndex: number | null = null;
  if (redeemerHash && datumByHash[redeemerHash] !== undefined) {
    rIndex = redeemerIndexFromDatum(datumByHash[redeemerHash]);
  }
  const type = rIndex != null ? historyTypeFromRedeemerIndex(rIndex) : null;
  if (!type) return null;

  const terms = resolveTerms();
  return {
    type,
    txHash,
    blockTime,
    principal: terms.principal,
    rateBps: terms.rateBps,
    durationMs: terms.durationMs,
    collateral: terms.collateral,
  };
}
