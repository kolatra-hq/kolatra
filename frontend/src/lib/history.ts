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
import {
  classifyLoanTx as classifyLoanTxJson,
  historyTypeFromRedeemerIndex,
  redeemerIndexFromDatum as redeemerIndexFromJson,
  termsFromLoanDatum as termsFromLoanDatumJson,
  type BlockfrostAddressTx,
  type BlockfrostDatumJson,
  type BlockfrostRedeemer,
  type BlockfrostTxUtxo,
  type BlockfrostTxUtxos,
  type HistoryEvent,
  type HistoryEventType,
  type LoanTerms,
} from "./history-decode";

export type {
  BlockfrostAddressTx,
  BlockfrostDatumJson,
  BlockfrostRedeemer,
  BlockfrostTxUtxo,
  BlockfrostTxUtxos,
  HistoryEvent,
  HistoryEventType,
  LoanTerms,
};

export { historyTypeFromRedeemerIndex };

/**
 * Client-side classify: decode inline CBOR via Mesh into datumByHash, then
 * run the pure JSON classifier (also used by Pages Functions).
 */
export function classifyLoanTx(input: {
  txHash: string;
  blockTime: number;
  loanAddress: string;
  loanScriptHash: string;
  utxos: BlockfrostTxUtxos;
  redeemers: BlockfrostRedeemer[];
  datumByHash?: Record<string, unknown>;
}): HistoryEvent | null {
  const datumByHash: Record<string, unknown> = {
    ...(input.datumByHash ?? {}),
  };

  const hydrate = (o: BlockfrostTxUtxo): BlockfrostTxUtxo => {
    if (!o.inline_datum || typeof o.inline_datum !== "string") return o;
    try {
      const decoded = deserializeDatum(o.inline_datum);
      const key =
        o.data_hash ??
        `inline:${o.inline_datum.slice(0, 24)}:${o.inline_datum.length}`;
      datumByHash[key] = decoded;
      return { ...o, data_hash: key };
    } catch {
      return o;
    }
  };

  return classifyLoanTxJson({
    ...input,
    utxos: {
      inputs: input.utxos.inputs.map(hydrate),
      outputs: input.utxos.outputs.map(hydrate),
    },
    datumByHash,
  });
}

/**
 * Parse Offer (constr 0) or Active (constr 1) Mesh/Blockfrost datum JSON or
 * CBOR hex into principal / rate / duration / collateral.
 */
export function termsFromLoanDatum(data: unknown): LoanTerms {
  if (typeof data === "string") {
    try {
      return termsFromLoanDatumJson(deserializeDatum(data));
    } catch {
      return {
        kind: null,
        principal: null,
        rateBps: null,
        durationMs: null,
        collateral: null,
        priceNum: null,
        priceDen: null,
        collateralPolicy: null,
        collateralName: null,
      } as const;
    }
  }
  return termsFromLoanDatumJson(data);
}

/** Parse redeemer Constr index from Blockfrost datum JSON or CBOR. */
export function redeemerIndexFromDatum(data: unknown): number | null {
  if (typeof data === "string") {
    try {
      return redeemerIndexFromJson(deserializeDatum(data));
    } catch {
      return null;
    }
  }
  return redeemerIndexFromJson(data);
}

export type HistoryFetcher = {
  get: (path: string) => Promise<unknown>;
};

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
        if (o.data_hash) hashes.add(o.data_hash);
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
