/**
 * Public loan History derivation (read-only via Blockfrost-compatible proxy).
 *
 * For each tx touching the loan script address (newest first):
 * - No spend redeemer + script output with Offer datum → **Offer**
 * - Spend redeemer Constr 0 + Active output → **Borrowed**
 * - Spend redeemer Constr 1 → **Repaid**
 * - Spend redeemer Constr 2 → **Claimed**
 * - Spend redeemer Constr 3 → **Cancelled**
 *
 * Terms (principal, APR, duration/collateral) come from the inline datum on the
 * script output when present (Offer / Borrowed), else from the spent input’s
 * resolved datum hash via `/scripts/datum/{hash}` when available.
 */

import { deserializeDatum } from "@meshsdk/core";

import { mapWithConcurrency } from "./limited-get";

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
  /** Offer min_collateral, or Active collateral when known. */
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

/**
 * Parse Offer (constr 0) or Active (constr 1) Mesh/Blockfrost datum JSON or
 * CBOR hex into principal / rate / duration / collateral.
 */
export function termsFromLoanDatum(data: unknown): {
  kind: "Offer" | "Active" | null;
  principal: bigint | null;
  rateBps: bigint | null;
  durationMs: bigint | null;
  collateral: bigint | null;
} {
  let root = data;
  if (typeof data === "string") {
    try {
      root = deserializeDatum(data);
    } catch {
      return {
        kind: null,
        principal: null,
        rateBps: null,
        durationMs: null,
        collateral: null,
      };
    }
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
  if (index === 0 && fields.length >= 5) {
    return {
      kind: "Offer",
      principal: fieldInt(fields, 1),
      rateBps: fieldInt(fields, 2),
      durationMs: fieldInt(fields, 3),
      collateral: fieldInt(fields, 4),
    };
  }
  if (index === 1 && fields.length >= 7) {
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
    };
  }
  return {
    kind: null,
    principal: null,
    rateBps: null,
    durationMs: null,
    collateral: null,
  };
}

/** Parse redeemer Constr index from Blockfrost datum JSON or CBOR. */
export function redeemerIndexFromDatum(data: unknown): number | null {
  let root = data;
  if (typeof data === "string") {
    try {
      root = deserializeDatum(data);
    } catch {
      return null;
    }
  }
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

export type HistoryFetcher = {
  get: (path: string) => Promise<unknown>;
};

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
  /** Optional pre-fetched datum JSON/CBOR by hash. */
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

  const resolveTerms = (): ReturnType<typeof termsFromLoanDatum> => {
    for (const o of scriptOuts) {
      if (o.inline_datum) {
        const t = termsFromLoanDatum(o.inline_datum);
        if (t.kind) return t;
      }
      if (o.data_hash && datumByHash[o.data_hash]) {
        const t = termsFromLoanDatum(datumByHash[o.data_hash]);
        if (t.kind) return t;
      }
    }
    for (const i of utxos.inputs) {
      if (!isLoanScriptOutput(i, loanAddress)) continue;
      if (i.inline_datum) {
        const t = termsFromLoanDatum(i.inline_datum);
        if (t.kind) return t;
      }
      if (i.data_hash && datumByHash[i.data_hash]) {
        const t = termsFromLoanDatum(datumByHash[i.data_hash]);
        if (t.kind) return t;
      }
    }
    return {
      kind: null,
      principal: null,
      rateBps: null,
      durationMs: null,
      collateral: null,
    };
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

export type FetchLoanHistoryResult = {
  events: HistoryEvent[];
  /** True when the address page returned fewer txs than requested. */
  exhausted: boolean;
};

/**
 * Fetch public History for a loan script address (newest first).
 * Scans one address-tx page; enriches each tx with bounded concurrency.
 */
export async function fetchLoanHistory(
  fetcher: HistoryFetcher,
  opts: {
    loanAddress: string;
    loanScriptHash: string;
    /** Max address txs to scan this page (default 20). */
    limit?: number;
    /** Blockfrost page (1-based). */
    page?: number;
    /** Max parallel tx enrichments (default 3). */
    concurrency?: number;
  },
): Promise<HistoryEvent[]> {
  const result = await fetchLoanHistoryPage(fetcher, opts);
  return result.events;
}

export async function fetchLoanHistoryPage(
  fetcher: HistoryFetcher,
  opts: {
    loanAddress: string;
    loanScriptHash: string;
    limit?: number;
    page?: number;
    concurrency?: number;
  },
): Promise<FetchLoanHistoryResult> {
  const limit = opts.limit ?? 20;
  const page = Math.max(1, opts.page ?? 1);
  const concurrency = opts.concurrency ?? 3;
  const pageSize = Math.min(100, Math.max(1, limit));
  const addrTxs = (await fetcher.get(
    `addresses/${opts.loanAddress}/transactions?count=${pageSize}&page=${page}&order=desc`,
  )) as BlockfrostAddressTx[];

  const rows = Array.isArray(addrTxs) ? addrTxs : [];
  const exhausted = rows.length < pageSize;

  const classified = await mapWithConcurrency(
    rows.slice(0, pageSize),
    concurrency,
    async (row) => {
      const txHash = row.tx_hash;
      const [utxos, redeemersRaw] = await Promise.all([
        fetcher.get(`txs/${txHash}/utxos`) as Promise<BlockfrostTxUtxos>,
        fetcher
          .get(`txs/${txHash}/redeemers`)
          .catch(() => []) as Promise<
          BlockfrostRedeemer[] | BlockfrostRedeemer
        >,
      ]);
      const redeemers = Array.isArray(redeemersRaw)
        ? redeemersRaw
        : redeemersRaw
          ? [redeemersRaw]
          : [];

      const hashes = new Set<string>();
      for (const r of redeemers) {
        const h = r.redeemer_data_hash ?? r.datum_hash;
        if (h) hashes.add(h);
      }
      for (const o of [...utxos.inputs, ...utxos.outputs]) {
        if (o.data_hash && !o.inline_datum) hashes.add(o.data_hash);
      }

      const datumByHash: Record<string, unknown> = {};
      await mapWithConcurrency([...hashes], concurrency, async (h) => {
        try {
          datumByHash[h] = await fetcher.get(`scripts/datum/${h}`);
        } catch {
          // Optional enrichment; classification may still succeed via inline CBOR.
        }
        return h;
      });

      return classifyLoanTx({
        txHash,
        blockTime: row.block_time,
        loanAddress: opts.loanAddress,
        loanScriptHash: opts.loanScriptHash,
        utxos,
        redeemers,
        datumByHash,
      });
    },
  );

  const events = classified.filter((e): e is HistoryEvent => e != null);
  return { events, exhausted };
}
