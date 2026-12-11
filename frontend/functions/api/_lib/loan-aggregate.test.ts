import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AGGREGATE_FRESH_MS,
  AGGREGATE_STALE_MS,
  clearAggregateListCacheForTests,
  clearAggregateUpstreamMemoryForTests,
  handleHistoryAggregate,
  handleMarketAggregate,
  PREPROD_LOAN_DEFAULTS,
  resolveLoanScripts,
} from "./loan-aggregate";

const LOAN_ADDR = PREPROD_LOAN_DEFAULTS.address;
const LOAN_HASH = PREPROD_LOAN_DEFAULTS.scriptHash;

const OFFER_DATUM = {
  json_value: {
    constructor: 0,
    fields: [
      { bytes: "aa".repeat(28) },
      { int: 5_000_000 },
      { int: 1_000 },
      { int: 3_600_000 },
      { int: 8_000_000 },
    ],
  },
};

const ACTIVE_DATUM = {
  json_value: {
    constructor: 1,
    fields: [
      { bytes: "aa".repeat(28) },
      { bytes: "bb".repeat(28) },
      { int: 5_000_000 },
      { int: 1_000 },
      { int: 1_700_000_000_000 },
      { int: 1_700_003_600_000 },
      { int: 8_000_000 },
    ],
  },
};

const REDEEMER_BORROW = {
  json_value: { constructor: 0, fields: [] },
};

function baseEnv() {
  return {
    BLOCKFROST_PROJECT_ID: "preprodTestKey",
    BLOCKFROST_NETWORK: "preprod",
    LOAN_SCRIPT_ADDRESS: LOAN_ADDR,
    LOAN_SCRIPT_HASH: LOAN_HASH,
  };
}

describe("resolveLoanScripts", () => {
  it("uses env overrides", () => {
    expect(
      resolveLoanScripts({
        LOAN_SCRIPT_ADDRESS: "addr_a",
        LOAN_SCRIPT_HASH: "hash_a",
      }),
    ).toEqual({ loanAddress: "addr_a", loanScriptHash: "hash_a" });
  });

  it("falls back to preprod defaults", () => {
    expect(resolveLoanScripts({ BLOCKFROST_NETWORK: "preprod" })).toEqual({
      loanAddress: LOAN_ADDR,
      loanScriptHash: LOAN_HASH,
    });
  });
});

describe("handleHistoryAggregate + cache/stale", () => {
  beforeEach(() => {
    clearAggregateListCacheForTests();
  });
  afterEach(() => {
    clearAggregateListCacheForTests();
  });

  it("aggregates Offer + Borrowed from paced upstream into one JSON", async () => {
    const offerTx = "11".repeat(32);
    const borrowTx = "22".repeat(32);
    const datumOfferHash = "d0".repeat(32);
    const datumActiveHash = "d1".repeat(32);
    const redeemerHash = "r0".repeat(32);

    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        return new Response(
          JSON.stringify([
            { tx_hash: borrowTx, block_time: 200 },
            { tx_hash: offerTx, block_time: 100 },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/utxos`) {
        return new Response(
          JSON.stringify({
            inputs: [],
            outputs: [
              {
                address: LOAN_ADDR,
                amount: [{ unit: "lovelace", quantity: "5000000" }],
                data_hash: datumOfferHash,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/redeemers`) {
        return new Response("[]", {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (path === `txs/${borrowTx}/utxos`) {
        return new Response(
          JSON.stringify({
            inputs: [
              {
                address: LOAN_ADDR,
                data_hash: datumOfferHash,
              },
            ],
            outputs: [
              {
                address: LOAN_ADDR,
                amount: [{ unit: "lovelace", quantity: "13000000" }],
                data_hash: datumActiveHash,
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${borrowTx}/redeemers`) {
        return new Response(
          JSON.stringify([
            {
              tx_index: 0,
              purpose: "spend",
              script_hash: LOAN_HASH,
              redeemer_data_hash: redeemerHash,
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `scripts/datum/${datumOfferHash}`) {
        return new Response(JSON.stringify(OFFER_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (path === `scripts/datum/${datumActiveHash}`) {
        return new Response(JSON.stringify(ACTIVE_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (path === `scripts/datum/${redeemerHash}`) {
        return new Response(JSON.stringify(REDEEMER_BORROW), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("not found", { status: 404 });
    });

    const res = await handleHistoryAggregate(
      new Request("https://app.example/api/history?limit=50"),
      baseEnv(),
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        upstreamBucket: { tokens: 100, lastRefillMs: 0 },
        sleep: async () => {},
        nowMs: () => 1_000_000,
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Kolatra-Aggregate")).toBe("MISS");
    const body = (await res.json()) as {
      events: { type: string; txHash: string }[];
      stale: boolean;
    };
    expect(body.stale).toBe(false);
    expect(body.events.map((e) => e.type)).toEqual(["Borrowed", "Offer"]);
    expect(body.events[0]?.txHash).toBe(borrowTx);
  });

  it("serves HIT within fresh window without re-fetching upstream", async () => {
    let upstreamCalls = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      upstreamCalls += 1;
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("[]", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    let now = 5_000_000;
    const opts = {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      upstreamBucket: { tokens: 100, lastRefillMs: 0 },
      sleep: async () => {},
      nowMs: () => now,
    };

    const first = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(first.headers.get("X-Kolatra-Aggregate")).toBe("MISS");
    const callsAfterMiss = upstreamCalls;

    now += AGGREGATE_FRESH_MS - 1_000;
    const second = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(second.headers.get("X-Kolatra-Aggregate")).toBe("HIT");
    expect(upstreamCalls).toBe(callsAfterMiss);
  });

  it("serves STALE on upstream error and never caches error bodies", async () => {
    let phase: "ok" | "fail" = "ok";
    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        if (phase === "fail") {
          return new Response("rate limited", { status: 429 });
        }
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("[]", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    let now = 10_000_000;
    const opts = {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      upstreamBucket: { tokens: 100, lastRefillMs: 0 },
      sleep: async () => {},
      nowMs: () => now,
    };

    const warm = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(warm.status).toBe(200);

    now += AGGREGATE_FRESH_MS + 1;
    phase = "fail";
    // Drop short-TTL upstream list hits so rebuild must call fetch (and 429).
    clearAggregateUpstreamMemoryForTests();
    const stale = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(stale.status).toBe(200);
    expect(stale.headers.get("X-Kolatra-Aggregate")).toBe("STALE");
    expect(stale.headers.get("X-Kolatra-Stale")).toBe("1");
    const body = (await stale.json()) as { stale: boolean; events: unknown[] };
    expect(body.stale).toBe(true);

    // Past stale window → error response, not cached as success.
    clearAggregateListCacheForTests();
    now += AGGREGATE_STALE_MS + 1;
    const err = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(err.status).toBe(429);
    expect(err.headers.get("Cache-Control") ?? "").not.toMatch(/max-age=[1-9]/);
  });
});

describe("handleMarketAggregate", () => {
  beforeEach(() => {
    clearAggregateListCacheForTests();
  });
  afterEach(() => {
    clearAggregateListCacheForTests();
  });

  it("does not treat upstream 429 as empty redeemers (aborts build)", async () => {
    const offerTx = "55".repeat(32);
    const borrowTx = "66".repeat(32);
    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        return new Response(
          JSON.stringify([
            { tx_hash: borrowTx, block_time: 2 },
            { tx_hash: offerTx, block_time: 1 },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${borrowTx}/utxos`) {
        return new Response(
          JSON.stringify({
            inputs: [{ address: LOAN_ADDR, data_hash: "d0".repeat(32) }],
            outputs: [
              {
                address: LOAN_ADDR,
                data_hash: "d1".repeat(32),
                amount: [{ unit: "lovelace", quantity: "1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${borrowTx}/redeemers`) {
        return new Response("rate limited", { status: 429 });
      }
      if (path === `txs/${offerTx}/utxos`) {
        return new Response(
          JSON.stringify({
            inputs: [],
            outputs: [
              {
                address: LOAN_ADDR,
                data_hash: "d0".repeat(32),
                amount: [{ unit: "lovelace", quantity: "1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/redeemers`) {
        return new Response("[]", {
          status: 404,
          headers: { "content-type": "application/json" },
        });
      }
      if (path.startsWith("scripts/datum/")) {
        return new Response(JSON.stringify(OFFER_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("no", { status: 404 });
    });

    const res = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        upstreamBucket: { tokens: 100, lastRefillMs: 0 },
        sleep: async () => {},
        nowMs: () => 30_000_000,
      },
    );
    // Must not cache a partial misclassified list.
    expect(res.status).toBe(429);
  });

  it("returns open Offer rows from address utxos + datum JSON", async () => {
    const txHash = "33".repeat(32);
    const datumHash = "dd".repeat(32);
    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path === `addresses/${LOAN_ADDR}/utxos`) {
        return new Response(
          JSON.stringify([
            {
              tx_hash: txHash,
              output_index: 0,
              amount: [{ unit: "lovelace", quantity: "5000000" }],
              data_hash: datumHash,
              inline_datum: "aabb",
            },
            {
              tx_hash: "44".repeat(32),
              output_index: 1,
              amount: [{ unit: "lovelace", quantity: "13000000" }],
              data_hash: "ae".repeat(32),
            },
          ]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `scripts/datum/${datumHash}`) {
        return new Response(JSON.stringify(OFFER_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (path.startsWith("scripts/datum/")) {
        return new Response(JSON.stringify(ACTIVE_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("no", { status: 404 });
    });

    const res = await handleMarketAggregate(
      new Request("https://app.example/api/market"),
      baseEnv(),
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        upstreamBucket: { tokens: 100, lastRefillMs: 0 },
        sleep: async () => {},
        nowMs: () => 20_000_000,
      },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      offers: { txHash: string; principal: string; minCollateral: string }[];
    };
    expect(body.offers).toHaveLength(1);
    expect(body.offers[0]?.txHash).toBe(txHash);
    expect(body.offers[0]?.principal).toBe("5000000");
    expect(body.offers[0]?.minCollateral).toBe("8000000");
  });
});
