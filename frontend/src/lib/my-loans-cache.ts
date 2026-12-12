/**
 * Client-side My loans list cache + in-flight dedupe / refresh throttle.
 * Avoids rapid Refresh hammering `/api/blockfrost/*` (CF 1015 / proxy 429).
 */

import type { ActiveDatum, OfferDatum } from "kolatra-off-chain";

import type { LoanUtxo } from "./loans";

export type MyLoansSnapshot = {
  myOffers: LoanUtxo<OfferDatum>[];
  asBorrower: LoanUtxo<ActiveDatum>[];
  asLender: LoanUtxo<ActiveDatum>[];
  tipMs: number;
  fetchedAt: number;
};

const MEMORY = new Map<string, MyLoansSnapshot>();
const INFLIGHT = new Map<string, Promise<MyLoansSnapshot>>();

/** Min gap between user Refresh / bust reloads (ms). */
export const MY_LOANS_REFRESH_MIN_MS = 3_000;

let lastBustAt = 0;

export function myLoansCacheKey(scriptAddress: string, keyHash: string): string {
  return `${scriptAddress.toLowerCase()}::${keyHash.toLowerCase()}`;
}

export function loadMyLoansCache(key: string): MyLoansSnapshot | null {
  return MEMORY.get(key) ?? null;
}

export function saveMyLoansCache(key: string, snap: MyLoansSnapshot): void {
  MEMORY.set(key, snap);
}

export function clearMyLoansCacheForTests(): void {
  MEMORY.clear();
  INFLIGHT.clear();
  lastBustAt = 0;
}

/**
 * Coalesce concurrent reloads and optionally wait out the Refresh throttle.
 * `loader` must perform the network work and return a snapshot.
 */
export async function runMyLoansReload(
  key: string,
  bust: boolean,
  loader: () => Promise<Omit<MyLoansSnapshot, "fetchedAt">>,
): Promise<MyLoansSnapshot> {
  const existing = INFLIGHT.get(key);
  if (existing) return existing;

  const promise = (async () => {
    if (bust) {
      const wait = MY_LOANS_REFRESH_MIN_MS - (Date.now() - lastBustAt);
      if (wait > 0) {
        await new Promise<void>((r) => setTimeout(r, wait));
      }
      lastBustAt = Date.now();
    }
    const body = await loader();
    const snap: MyLoansSnapshot = { ...body, fetchedAt: Date.now() };
    saveMyLoansCache(key, snap);
    return snap;
  })();

  INFLIGHT.set(key, promise);
  try {
    return await promise;
  } finally {
    INFLIGHT.delete(key);
  }
}
