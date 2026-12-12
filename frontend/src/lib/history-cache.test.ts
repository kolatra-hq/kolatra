import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  HISTORY_CACHE_SCRIPT_HASH,
  clearHistoryCacheForTests,
  loadHistoryCache,
  purgeStaleHistoryCacheKeys,
  saveHistoryCache,
} from "./history-cache";

const SAMPLE = {
  events: [
    {
      type: "Claimed" as const,
      txHash: "aa".repeat(32),
      blockTime: 1_700_000_000,
      principal: 5_000_000n,
      rateBps: 1_000n,
      durationMs: 3_600_000n,
      collateral: 1n,
      collateralName: "4b4f4c",
      collateralPolicy: "dd".repeat(28),
    },
  ],
  fetchedAt: Date.now(),
  exhausted: true,
};

describe("history-cache", () => {
  beforeEach(() => {
    clearHistoryCacheForTests();
  });

  afterEach(() => {
    clearHistoryCacheForTests();
  });

  it("persists only under the current loan script hash", () => {
    saveHistoryCache(HISTORY_CACHE_SCRIPT_HASH, SAMPLE);
    expect(loadHistoryCache(HISTORY_CACHE_SCRIPT_HASH)?.events).toHaveLength(1);

    saveHistoryCache("deadbeef".repeat(7), SAMPLE);
    expect(loadHistoryCache("deadbeef".repeat(7))).toBeNull();
    expect(loadHistoryCache(HISTORY_CACHE_SCRIPT_HASH)?.events).toHaveLength(1);
  });

  it("never returns or keeps an empty snapshot", () => {
    saveHistoryCache(HISTORY_CACHE_SCRIPT_HASH, {
      events: [],
      fetchedAt: Date.now(),
      exhausted: true,
    });
    expect(loadHistoryCache(HISTORY_CACHE_SCRIPT_HASH)).toBeNull();
  });

  it("drops legacy v1 keys and mismatched v2 keys on purge", () => {
    sessionStorage.setItem(
      `kolatra.history.v1:${HISTORY_CACHE_SCRIPT_HASH}`,
      JSON.stringify({
        events: [
          {
            type: "Offer",
            txHash: "bb".repeat(32),
            blockTime: 1,
            principal: "1",
            rateBps: "1",
            durationMs: "1",
            collateral: "1",
          },
        ],
        fetchedAt: Date.now(),
        exhausted: true,
      }),
    );
    sessionStorage.setItem(
      `kolatra.history.v2:${"00".repeat(28)}`,
      JSON.stringify({
        events: [],
        fetchedAt: Date.now(),
        exhausted: true,
      }),
    );
    saveHistoryCache(HISTORY_CACHE_SCRIPT_HASH, SAMPLE);
    purgeStaleHistoryCacheKeys();
    expect(
      sessionStorage.getItem(`kolatra.history.v1:${HISTORY_CACHE_SCRIPT_HASH}`),
    ).toBeNull();
    expect(sessionStorage.getItem(`kolatra.history.v2:${"00".repeat(28)}`)).toBeNull();
    expect(loadHistoryCache(HISTORY_CACHE_SCRIPT_HASH)?.events).toHaveLength(1);
  });
});
