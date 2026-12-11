/**
 * Client helpers for server-aggregated Market + History (one request each).
 */

import type { UTxO } from "@meshsdk/core";
import type { OfferDatum } from "kolatra-off-chain";

import type { HistoryEvent, HistoryEventType } from "./history";

export type HistoryAggregateResponse = {
  events: Array<{
    type: HistoryEventType;
    txHash: string;
    blockTime: number;
    principal: string | null;
    rateBps: string | null;
    durationMs: string | null;
    collateral: string | null;
  }>;
  exhausted: boolean;
  fetchedAt: number;
  stale: boolean;
  loanAddress: string;
};

export type MarketOfferRow = {
  txHash: string;
  outputIndex: number;
  principal: bigint;
  rateBps: bigint;
  durationMs: bigint;
  minCollateral: bigint;
  lovelace: bigint;
  inlineDatum: string | null;
};

export type MarketAggregateResponse = {
  offers: Array<{
    txHash: string;
    outputIndex: number;
    principal: string;
    rateBps: string;
    durationMs: string;
    minCollateral: string;
    lovelace: string;
    inlineDatum: string | null;
  }>;
  fetchedAt: number;
  stale: boolean;
  loanAddress: string;
};

function parseBig(v: string | null | undefined): bigint | null {
  if (v == null || v === "") return null;
  try {
    return BigInt(v);
  } catch {
    return null;
  }
}

export function historyEventsFromAggregate(
  body: HistoryAggregateResponse,
): HistoryEvent[] {
  return body.events.map((e) => ({
    type: e.type,
    txHash: e.txHash,
    blockTime: e.blockTime,
    principal: parseBig(e.principal),
    rateBps: parseBig(e.rateBps),
    durationMs: parseBig(e.durationMs),
    collateral: parseBig(e.collateral),
  }));
}

export function marketOffersFromAggregate(
  body: MarketAggregateResponse,
): MarketOfferRow[] {
  return body.offers.map((o) => ({
    txHash: o.txHash,
    outputIndex: o.outputIndex,
    principal: BigInt(o.principal),
    rateBps: BigInt(o.rateBps),
    durationMs: BigInt(o.durationMs),
    minCollateral: BigInt(o.minCollateral),
    lovelace: BigInt(o.lovelace),
    inlineDatum: o.inlineDatum,
  }));
}

/** Build a Mesh UTxO + OfferDatum for borrow from the aggregate row. */
export function offerRowToLoanUtxo(
  row: MarketOfferRow,
  loanAddress: string,
): { utxo: UTxO; datum: OfferDatum; lovelace: bigint } {
  const datum: OfferDatum = {
    kind: "Offer",
    lender: "",
    principal: row.principal,
    rateBps: row.rateBps,
    durationMs: row.durationMs,
    minCollateral: row.minCollateral,
  };
  const utxo: UTxO = {
    input: {
      txHash: row.txHash,
      outputIndex: row.outputIndex,
    },
    output: {
      address: loanAddress,
      amount: [{ unit: "lovelace", quantity: row.lovelace.toString() }],
      ...(row.inlineDatum ? { plutusData: row.inlineDatum } : {}),
    },
  };
  return { utxo, datum, lovelace: row.lovelace };
}

/**
 * Coalesce StrictMode double-mount / rapid remount into one GET.
 * Keeps the promise memo for a short window after settle.
 */
const CLIENT_MEMO_MS = 2_500;
type Memo<T> = { at: number; promise: Promise<T> };
const historyMemo = new Map<number, Memo<HistoryAggregateResponse>>();
let marketMemo: Memo<MarketAggregateResponse> | null = null;

/** Test helper — drop client-side coalesce memos. */
export function clearClientAggregateMemoForTests(): void {
  historyMemo.clear();
  marketMemo = null;
}

function alive<T>(memo: Memo<T> | null | undefined): memo is Memo<T> {
  return Boolean(memo && Date.now() - memo.at < CLIENT_MEMO_MS);
}

function throwFriendlyAggregateError(
  status: number,
  text: string,
  fallback: string,
): never {
  let message = fallback;
  let retry = status === 429 || status === 503;
  try {
    const parsed = JSON.parse(text) as {
      error?: string;
      retry?: boolean;
      code?: string;
    };
    if (parsed?.error && typeof parsed.error === "string") {
      message = parsed.error;
    }
    if (parsed?.retry === true) retry = true;
  } catch {
    // Never surface raw CF/platform bodies ("error code: 502").
    if (/error code:\s*\d+/i.test(text) || /<!doctype html/i.test(text)) {
      message = fallback;
      retry = true;
    }
  }
  throw Object.assign(new Error(message), {
    status,
    retry,
    code: "aggregate_unavailable",
  });
}

export async function fetchHistoryAggregate(
  limit = 12,
  opts?: { bust?: boolean },
): Promise<HistoryAggregateResponse> {
  if (!opts?.bust) {
    const existing = historyMemo.get(limit);
    if (alive(existing)) return existing.promise;
  }

  const promise = (async () => {
    const res = await fetch(`/api/history?limit=${limit}`, {
      method: "GET",
      headers: { accept: "application/json" },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throwFriendlyAggregateError(
        res.status,
        text,
        "History is briefly unavailable. Please retry in a moment.",
      );
    }
    return (await res.json()) as HistoryAggregateResponse;
  })();

  const memo: Memo<HistoryAggregateResponse> = { at: Date.now(), promise };
  historyMemo.set(limit, memo);
  try {
    const body = await promise;
    memo.at = Date.now();
    return body;
  } catch (err) {
    historyMemo.delete(limit);
    throw err;
  }
}

export async function fetchMarketAggregate(opts?: {
  bust?: boolean;
}): Promise<MarketAggregateResponse> {
  if (!opts?.bust && alive(marketMemo)) return marketMemo.promise;

  const promise = (async () => {
    const res = await fetch("/api/market", {
      method: "GET",
      headers: { accept: "application/json" },
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throwFriendlyAggregateError(
        res.status,
        text,
        "Market is briefly unavailable. Please retry in a moment.",
      );
    }
    return (await res.json()) as MarketAggregateResponse;
  })();

  marketMemo = { at: Date.now(), promise };
  try {
    const body = await promise;
    marketMemo = { at: Date.now(), promise: Promise.resolve(body) };
    return body;
  } catch (err) {
    marketMemo = null;
    throw err;
  }
}
