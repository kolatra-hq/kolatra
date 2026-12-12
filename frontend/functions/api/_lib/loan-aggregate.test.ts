import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  AGGREGATE_FRESH_MS,
  AGGREGATE_STALE_MS,
  HISTORY_TX_CAP,
  MAX_UPSTREAM_CALLS_PER_BUILD,
  clearAggregateListCacheForTests,
  clearAggregateListOnlyForTests,
  clearAggregateUpstreamMemoryForTests,
  friendlyAggregateError,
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
      {
        constructor: 0,
        fields: [{ bytes: "dd".repeat(28) }, { bytes: "4b4f4c" }],
      },
      { int: 2 },
      { int: 1_000_000 },
      { int: 5_000_000 },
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
      {
        constructor: 0,
        fields: [{ bytes: "dd".repeat(28) }, { bytes: "4b4f4c" }],
      },
      { int: 10 },
    ],
  },
};

const REDEEMER_BORROW = {
  json_value: { constructor: 0, fields: [{ int: 5_000_000 }] },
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

  it("falls back to preprod v2 defaults", () => {
    expect(resolveLoanScripts({ BLOCKFROST_NETWORK: "preprod" })).toEqual({
      loanAddress: LOAN_ADDR,
      loanScriptHash: LOAN_HASH,
    });
  });

  it("defaults match deployments/preprod.json (fails on drift)", async () => {
    const record = (
      await import("../../../../deployments/preprod.json")
    ).default as {
      loan: { address: string; scriptHash: string };
    };
    expect(PREPROD_LOAN_DEFAULTS.address).toBe(record.loan.address);
    expect(PREPROD_LOAN_DEFAULTS.scriptHash).toBe(record.loan.scriptHash);
    const resolved = resolveLoanScripts({ BLOCKFROST_NETWORK: "preprod" });
    expect(resolved?.loanAddress).toBe(record.loan.address);
  });
});

describe("friendlyAggregateError", () => {
  it("returns 503 JSON with retry — never raw provider text", async () => {
    const res = friendlyAggregateError("history");
    expect(res.status).toBe(503);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const body = (await res.json()) as {
      error: string;
      retry: boolean;
      code: string;
    };
    expect(body.retry).toBe(true);
    expect(body.code).toBe("aggregate_unavailable");
    expect(body.error).toMatch(/retry/i);
    expect(body.error).not.toMatch(/blockfrost|demeter|error code/i);
  });
});

describe("handleHistoryAggregate + cache/stale/budget", () => {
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

    const counter = { count: 0 };
    const res = await handleHistoryAggregate(
      new Request("https://app.example/api/history?limit=50"),
      baseEnv(),
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        upstreamBucket: { tokens: 100, lastRefillMs: 0 },
        sleep: async () => {},
        nowMs: () => 1_000_000,
        upstreamCallCounter: counter,
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Kolatra-Aggregate")).toBe("MISS");
    const body = (await res.json()) as {
      events: { type: string; txHash: string }[];
      stale: boolean;
      upstreamCalls?: number;
    };
    expect(body.stale).toBe(false);
    expect(body.events.map((e) => e.type)).toEqual(["Borrowed", "Offer"]);
    expect(body.events[0]?.txHash).toBe(borrowTx);
    expect(counter.count).toBeLessThan(45);
    expect(counter.count).toBeLessThanOrEqual(MAX_UPSTREAM_CALLS_PER_BUILD);
  });

  it("cold build with many address txs stays under 45 upstream calls", async () => {
    const txs = Array.from({ length: 40 }, (_, i) => ({
      tx_hash: i.toString(16).padStart(64, "0"),
      block_time: 1_000 - i,
    }));
    const datumHash = "ab".repeat(32);

    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        // Cap applied server-side — only HISTORY_TX_CAP requested.
        const countMatch = /count=(\d+)/.exec(path);
        const count = Number(countMatch?.[1] ?? "100");
        expect(count).toBeLessThanOrEqual(HISTORY_TX_CAP);
        return new Response(JSON.stringify(txs.slice(0, count)), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (/^txs\/[0-9a-f]{64}\/utxos$/.test(path)) {
        return new Response(
          JSON.stringify({
            inputs: [],
            outputs: [
              {
                address: LOAN_ADDR,
                data_hash: datumHash,
                amount: [{ unit: "lovelace", quantity: "1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (/^txs\/[0-9a-f]{64}\/redeemers$/.test(path)) {
        return new Response("[]", { status: 404 });
      }
      if (path === `scripts/datum/${datumHash}`) {
        return new Response(JSON.stringify(OFFER_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("no", { status: 404 });
    });

    const counter = { count: 0 };
    let now = 2_000_000;
    const res = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        upstreamBucket: { tokens: 15, lastRefillMs: 0 },
        // Advance clock so the 15 r/s token bucket can refill under CF budget.
        sleep: async (ms) => {
          now += Math.max(ms, 80);
        },
        nowMs: () => now,
        upstreamCallCounter: counter,
      },
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      events: unknown[];
      upstreamCalls?: number;
    };
    expect(body.events.length).toBeGreaterThan(0);
    expect(counter.count).toBeLessThan(45);
    // 1 list + ≤12*(utxos+redeemers+datum) but redeemers 404 still counts
    expect(counter.count).toBeLessThanOrEqual(1 + HISTORY_TX_CAP * 3);
  });

  it("reuses per-tx event cache across list rebuilds", async () => {
    const offerTx = "44".repeat(32);
    const datumHash = "ee".repeat(32);
    let utxoFetches = 0;

    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        return new Response(
          JSON.stringify([{ tx_hash: offerTx, block_time: 1 }]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/utxos`) {
        utxoFetches += 1;
        return new Response(
          JSON.stringify({
            inputs: [],
            outputs: [
              {
                address: LOAN_ADDR,
                data_hash: datumHash,
                amount: [{ unit: "lovelace", quantity: "1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/redeemers`) {
        return new Response("[]", { status: 404 });
      }
      if (path === `scripts/datum/${datumHash}`) {
        return new Response(JSON.stringify(OFFER_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("no", { status: 404 });
    });

    let now = 4_000_000;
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
    expect(first.status).toBe(200);
    expect(utxoFetches).toBe(1);

    now += AGGREGATE_FRESH_MS + 1;
    clearAggregateListOnlyForTests();
    clearAggregateUpstreamMemoryForTests();

    const second = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(second.status).toBe(200);
    // List refetch only — no second utxos enrichment.
    expect(utxoFetches).toBe(1);
    const body = (await second.json()) as { events: { type: string }[] };
    expect(body.events[0]?.type).toBe("Offer");
  });

  it("serves HIT within fresh window without re-fetching upstream", async () => {
    const offerTx = "77".repeat(32);
    const datumHash = "ab".repeat(32);
    let upstreamCalls = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      upstreamCalls += 1;
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        return new Response(
          JSON.stringify([{ tx_hash: offerTx, block_time: 1 }]),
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
                data_hash: datumHash,
                amount: [{ unit: "lovelace", quantity: "1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/redeemers`) {
        return new Response("[]", { status: 404 });
      }
      if (path === `scripts/datum/${datumHash}`) {
        return new Response(JSON.stringify(OFFER_DATUM), {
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
    const firstBody = (await first.json()) as { events: unknown[] };
    expect(firstBody.events.length).toBeGreaterThan(0);
    const callsAfterMiss = upstreamCalls;

    now += AGGREGATE_FRESH_MS - 1_000;
    const second = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(second.headers.get("X-Kolatra-Aggregate")).toBe("HIT");
    expect(upstreamCalls).toBe(callsAfterMiss);

    // ?fresh=1 bypasses aggregate HIT (may still use per-path upstream cache).
    const third = await handleHistoryAggregate(
      new Request("https://app.example/api/history?fresh=1"),
      baseEnv(),
      opts,
    );
    expect(third.headers.get("X-Kolatra-Aggregate")).toBe("MISS");
  });

  it("does not cache empty History as HIT", async () => {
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

    let now = 5_500_000;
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

    now += 1_000;
    const second = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    // Empty snapshots are never stored — second call must rebuild (MISS), not HIT.
    expect(second.headers.get("X-Kolatra-Aggregate")).toBe("MISS");
    expect(upstreamCalls).toBeGreaterThan(0);
  });

  it("serves STALE / LAST_GOOD on upstream error; EMPTY 200 with no last-good", async () => {
    const offerTx = "88".repeat(32);
    const datumHash = "cd".repeat(32);
    let phase: "ok" | "fail" = "ok";
    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        if (phase === "fail") {
          return new Response("rate limited", { status: 429 });
        }
        return new Response(
          JSON.stringify([{ tx_hash: offerTx, block_time: 1 }]),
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
                data_hash: datumHash,
                amount: [{ unit: "lovelace", quantity: "1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/redeemers`) {
        return new Response("[]", { status: 404 });
      }
      if (path === `scripts/datum/${datumHash}`) {
        return new Response(JSON.stringify(OFFER_DATUM), {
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
    const warmBody = (await warm.json()) as { events: unknown[] };
    expect(warmBody.events.length).toBeGreaterThan(0);

    now += AGGREGATE_FRESH_MS + 1;
    phase = "fail";
    clearAggregateUpstreamMemoryForTests();
    const stale = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(stale.status).toBe(200);
    expect(["STALE", "LAST_GOOD"]).toContain(
      stale.headers.get("X-Kolatra-Aggregate"),
    );
    const body = (await stale.json()) as { stale: boolean };
    expect(body.stale).toBe(true);

    clearAggregateListCacheForTests();
    now += AGGREGATE_STALE_MS + 1;
    const empty = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(empty.status).toBe(200);
    expect(empty.headers.get("X-Kolatra-Aggregate")).toBe("EMPTY");
    const emptyBody = (await empty.json()) as {
      events: unknown[];
      stale: boolean;
      loanAddress: string;
    };
    expect(emptyBody.stale).toBe(true);
    expect(emptyBody.events).toEqual([]);
    expect(emptyBody.loanAddress).toBe(LOAN_ADDR);
  });

  it("restores LAST_GOOD from Cache API after memory wipe (cold isolate)", async () => {
    const store = new Map<string, Response>();
    const cache = {
      match: async (req: Request) => store.get(new URL(req.url).href),
      put: async (req: Request, res: Response) => {
        store.set(new URL(req.url).href, res.clone());
      },
    };
    const offerTx = "aa".repeat(32);
    const datumHash = "ef".repeat(32);
    let phase: "ok" | "fail" = "ok";
    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      if (path.startsWith(`addresses/${LOAN_ADDR}/transactions`)) {
        if (phase === "fail") {
          return new Response("upstream down", { status: 503 });
        }
        return new Response(
          JSON.stringify([{ tx_hash: offerTx, block_time: 1 }]),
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
                data_hash: datumHash,
                amount: [{ unit: "lovelace", quantity: "1" }],
              },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (path === `txs/${offerTx}/redeemers`) {
        return new Response("[]", { status: 404 });
      }
      if (path === `scripts/datum/${datumHash}`) {
        return new Response(JSON.stringify(OFFER_DATUM), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("[]", {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    });

    let now = 20_000_000;
    const opts = {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      cache,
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
    const warmBody = (await warm.json()) as { events: unknown[] };
    expect(warmBody.events.length).toBeGreaterThan(0);

    // Cold isolate + SWR purge: wipe process memory and non-durable Cache API
    // entries; keep only `snap=last-good` (BF path hits must not resurrect).
    clearAggregateListCacheForTests();
    for (const key of [...store.keys()]) {
      if (!key.includes("snap=last-good")) store.delete(key);
    }
    now += AGGREGATE_STALE_MS + 1;
    phase = "fail";
    const restored = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(restored.status).toBe(200);
    expect(restored.headers.get("X-Kolatra-Aggregate")).toBe("LAST_GOOD");
    const restoredBody = (await restored.json()) as { stale: boolean };
    expect(restoredBody.stale).toBe(true);
  });

  it("does not treat upstream 429 as empty redeemers (aborts to last-good/friendly)", async () => {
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
    // No successful list cached → EMPTY 200 (never 503 to browsers).
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Kolatra-Aggregate")).toBe("EMPTY");
    const body = (await res.json()) as { events: unknown[]; stale: boolean };
    expect(body.stale).toBe(true);
    expect(body.events).toEqual([]);
  });
});

describe("handleMarketAggregate", () => {
  beforeEach(() => {
    clearAggregateListCacheForTests();
  });
  afterEach(() => {
    clearAggregateListCacheForTests();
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
              amount: [
                { unit: "lovelace", quantity: "5000000" },
                {
                  unit: `${LOAN_HASH}4f${"ab".repeat(28)}`,
                  quantity: "1",
                },
              ],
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
      offers: { txHash: string; principal: string; minFill: string }[];
    };
    expect(body.offers).toHaveLength(1);
    expect(body.offers[0]?.txHash).toBe(txHash);
    expect(body.offers[0]?.principal).toBe("5000000");
    expect(body.offers[0]?.minFill).toBe("5000000");
  });
});
