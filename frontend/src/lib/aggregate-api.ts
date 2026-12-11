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

export async function fetchHistoryAggregate(
  limit = 50,
): Promise<HistoryAggregateResponse> {
  const res = await fetch(`/api/history?limit=${limit}`, {
    method: "GET",
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw Object.assign(
      new Error(text || `history ${res.status}`),
      { status: res.status },
    );
  }
  return (await res.json()) as HistoryAggregateResponse;
}

export async function fetchMarketAggregate(): Promise<MarketAggregateResponse> {
  const res = await fetch("/api/market", {
    method: "GET",
    headers: { accept: "application/json" },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw Object.assign(
      new Error(text || `market ${res.status}`),
      { status: res.status },
    );
  }
  return (await res.json()) as MarketAggregateResponse;
}
