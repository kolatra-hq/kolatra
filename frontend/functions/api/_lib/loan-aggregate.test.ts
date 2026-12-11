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
  PREPROD_LEGACY_LOAN_DEFAULTS,
  PREPROD_LOAN_DEFAULTS,
  resolveLoanScripts,
} from "./loan-aggregate";

const LOAN_ADDR = PREPROD_LOAN_DEFAULTS.address;
const LOAN_HASH = PREPROD_LOAN_DEFAULTS.scriptHash;
const LEGACY_ADDR = PREPROD_LEGACY_LOAN_DEFAULTS.address;
const LEGACY_HASH = PREPROD_LEGACY_LOAN_DEFAULTS.scriptHash;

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
        LEGACY_LOAN_SCRIPT_ADDRESS: "addr_legacy",
        LEGACY_LOAN_SCRIPT_HASH: "hash_legacy",
        BLOCKFROST_NETWORK: "preview",
      }),
    ).toEqual({
      loanAddress: "addr_a",
      loanScriptHash: "hash_a",
      legacyLoanAddress: "addr_legacy",
      legacyLoanScriptHash: "hash_legacy",
    });
  });

  it("falls back to preprod defaults (v2 + legacy)", () => {
    expect(resolveLoanScripts({ BLOCKFROST_NETWORK: "preprod" })).toEqual({
      loanAddress: LOAN_ADDR,
      loanScriptHash: LOAN_HASH,
      legacyLoanAddress: LEGACY_ADDR,
      legacyLoanScriptHash: LEGACY_HASH,
    });
  });

  it("defaults match deployments/preprod.json (fails on drift)", async () => {
    const record = (
      await import("../../../../deployments/preprod.json")
    ).default as {
      loan: { address: string; scriptHash: string };
      legacyLoan: { address: string; scriptHash: string };
    };
    expect(PREPROD_LOAN_DEFAULTS.address).toBe(record.loan.address);
    expect(PREPROD_LOAN_DEFAULTS.scriptHash).toBe(record.loan.scriptHash);
    const resolved = resolveLoanScripts({ BLOCKFROST_NETWORK: "preprod" });
    expect(resolved?.loanAddress).toBe(record.loan.address);
    expect(resolved?.legacyLoanAddress).toBe(record.legacyLoan.address);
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

function emptyJson() {
  return new Response("[]", {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

/** Legacy address list — empty unless a test opts in. */
function legacyAddrEmpty(path: string): Response | null {
  if (path.startsWith(`addresses/${LEGACY_ADDR}/`)) return emptyJson();
  return null;
}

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
      const legacyHit = legacyAddrEmpty(path);
      if (legacyHit) return legacyHit;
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
      const legacyHit = legacyAddrEmpty(path);
      if (legacyHit) return legacyHit;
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
      const legacyHit = legacyAddrEmpty(path);
      if (legacyHit) return legacyHit;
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
    let upstreamCalls = 0;
    const fetchImpl = vi.fn(async (url: string) => {
      upstreamCalls += 1;
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      const legacyHit = legacyAddrEmpty(path);
      if (legacyHit) return legacyHit;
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

    // ?fresh=1 bypasses aggregate HIT (may still use per-path upstream cache).
    const third = await handleHistoryAggregate(
      new Request("https://app.example/api/history?fresh=1"),
      baseEnv(),
      opts,
    );
    expect(third.headers.get("X-Kolatra-Aggregate")).toBe("MISS");
  });

  it("serves STALE / LAST_GOOD on upstream error; friendly 503 with no last-good", async () => {
    let phase: "ok" | "fail" = "ok";
    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      const legacyHit = legacyAddrEmpty(path);
      if (legacyHit) return legacyHit;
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
    const err = await handleHistoryAggregate(
      new Request("https://app.example/api/history"),
      baseEnv(),
      opts,
    );
    expect(err.status).toBe(503);
    const errBody = (await err.json()) as {
      retry: boolean;
      code: string;
      error: string;
    };
    expect(errBody.retry).toBe(true);
    expect(errBody.code).toBe("aggregate_unavailable");
    expect(errBody.error).not.toMatch(/rate limited|error code/i);
  });

  it("does not treat upstream 429 as empty redeemers (aborts to last-good/friendly)", async () => {
    const offerTx = "55".repeat(32);
    const borrowTx = "66".repeat(32);
    const fetchImpl = vi.fn(async (url: string) => {
      const path = url.replace(/^https?:\/\/[^/]+\/api\/v0\//, "");
      const legacyHit = legacyAddrEmpty(path);
      if (legacyHit) return legacyHit;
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
    // No successful list cached → friendly 503 (not a misclassified Offer list).
    expect(res.status).toBe(503);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("aggregate_unavailable");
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
      const legacyHit = legacyAddrEmpty(path);
      if (legacyHit) return legacyHit;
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
      offers: { txHash: string; principal: string; minFill: string }[];
    };
    expect(body.offers).toHaveLength(1);
    expect(body.offers[0]?.txHash).toBe(txHash);
    expect(body.offers[0]?.principal).toBe("5000000");
    expect(body.offers[0]?.minFill).toBe("5000000");
  });
});
