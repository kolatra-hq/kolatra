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
    collateralName?: string | null;
    collateralPolicy?: string | null;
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
  minFill: bigint;
  priceNum: bigint;
  priceDen: bigint;
  collateralPolicy: string;
  collateralName: string;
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
    minFill: string;
    priceNum: string;
    priceDen: string;
    collateralPolicy: string;
    collateralName: string;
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
    collateralName: e.collateralName ?? null,
    collateralPolicy: e.collateralPolicy ?? null,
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
    minFill: BigInt(o.minFill),
    priceNum: BigInt(o.priceNum),
    priceDen: BigInt(o.priceDen),
    collateralPolicy: o.collateralPolicy,
    collateralName: o.collateralName,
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
    principalTotal: row.principal,
    rateBps: row.rateBps,
    durationMs: row.durationMs,
    collateral: {
      policyId: row.collateralPolicy,
      assetName: row.collateralName,
    },
    priceNum: row.priceNum,
    priceDen: row.priceDen,
    minFill: row.minFill,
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
 * Empty History responses are never memoized (stale-empty after claim).
 */
const CLIENT_MEMO_MS = 2_500;
/** Min gap between Market `?fresh=1` rebuilds (rate-limit post-submit bursts). */
const FRESH_MIN_INTERVAL_MS = 5_000;
type Memo<T> = { at: number; promise: Promise<T> };
const historyMemo = new Map<number, Memo<HistoryAggregateResponse>>();
/** In-flight History `?fresh=1` only — Refresh must not wait on a throttle. */
const historyFreshInflight = new Map<
  number,
  Promise<HistoryAggregateResponse>
>();
let marketMemo: Memo<MarketAggregateResponse> | null = null;
let lastFreshMarketAt = 0;

/** Test helper — drop client-side coalesce memos. */
export function clearClientAggregateMemoForTests(): void {
  historyMemo.clear();
  historyFreshInflight.clear();
  marketMemo = null;
  lastFreshMarketAt = 0;
}

async function waitForFreshSlot(lastAt: number): Promise<void> {
  const wait = FRESH_MIN_INTERVAL_MS - (Date.now() - lastAt);
  if (wait > 0) {
    await new Promise<void>((r) => setTimeout(r, wait));
  }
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
  opts?: { bust?: boolean; fresh?: boolean },
): Promise<HistoryAggregateResponse> {
  const wantFresh = Boolean(opts?.bust || opts?.fresh);
  if (!wantFresh) {
    const existing = historyMemo.get(limit);
    if (alive(existing)) return existing.promise;
  } else {
    // Refresh / post-submit: bypass memo + throttle immediately (no 5s wait).
    historyMemo.delete(limit);
    const inflight = historyFreshInflight.get(limit);
    if (inflight) return inflight;
  }

  const promise = (async () => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (wantFresh) qs.set("fresh", "1");
    const headers: Record<string, string> = { accept: "application/json" };
    if (wantFresh) {
      headers["Cache-Control"] = "no-cache";
      headers.Pragma = "no-cache";
    }
    const url = `/api/history?${qs.toString()}`;
    let lastStatus = 0;
    let lastText = "";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const res = await fetch(url, {
        method: "GET",
        headers,
        // Always no-store for History — empty HTTP caches poison Refresh.
        cache: "no-store",
      });
      if (res.ok) {
        return (await res.json()) as HistoryAggregateResponse;
      }
      lastStatus = res.status;
      lastText = await res.text().catch(() => "");
      const retryable = res.status === 429 || res.status === 503 || res.status >= 500;
      if (!retryable || attempt === 2) break;
      await new Promise<void>((r) => setTimeout(r, 200 * (attempt + 1)));
    }
    throwFriendlyAggregateError(
      lastStatus || 503,
      lastText,
      "History is briefly unavailable. Please retry in a moment.",
    );
  })();

  if (wantFresh) {
    historyFreshInflight.set(limit, promise);
  }

  const memo: Memo<HistoryAggregateResponse> = { at: Date.now(), promise };
  // Tentatively memoize non-fresh only; empty bodies are dropped below.
  if (!wantFresh) {
    historyMemo.set(limit, memo);
  }
  try {
    const body = await promise;
    if (body.events.length === 0) {
      historyMemo.delete(limit);
    } else if (!wantFresh) {
      memo.at = Date.now();
    } else {
      // Fresh non-empty: short coalesce window for StrictMode double-bust.
      historyMemo.set(limit, { at: Date.now(), promise: Promise.resolve(body) });
    }
    return body;
  } catch (err) {
    historyMemo.delete(limit);
    throw err;
  } finally {
    if (wantFresh) {
      historyFreshInflight.delete(limit);
    }
  }
}

export async function fetchMarketAggregate(opts?: {
  bust?: boolean;
  fresh?: boolean;
}): Promise<MarketAggregateResponse> {
  const wantFresh = Boolean(opts?.bust || opts?.fresh);
  if (!wantFresh && alive(marketMemo)) return marketMemo.promise;
  if (wantFresh) {
    await waitForFreshSlot(lastFreshMarketAt);
    lastFreshMarketAt = Date.now();
    marketMemo = null;
  }

  const promise = (async () => {
    const url = wantFresh ? "/api/market?fresh=1" : "/api/market";
    const headers: Record<string, string> = { accept: "application/json" };
    if (wantFresh) {
      headers["Cache-Control"] = "no-cache";
      headers.Pragma = "no-cache";
    }
    const res = await fetch(url, {
      method: "GET",
      headers,
      cache: wantFresh ? "no-store" : "default",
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
