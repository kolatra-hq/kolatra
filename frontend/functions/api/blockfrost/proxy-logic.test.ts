import { describe, expect, it, vi } from "vitest";

import {
  buildUpstreamHeaders,
  buildClientResponseHeaders,
  buildUpstreamUrl,
  cacheTtlSecondsForGetPath,
  clientIpFromRequest,
  consumeRateLimit,
  consumeUpstreamToken,
  demeterBaseUrl,
  isPathAllowed,
  isSameOriginRequest,
  normalizeProxyPath,
  parseProxyRateLimitPerMin,
  parseUpstreamRps,
  pruneExpiredRateLimitBuckets,
  proxyBlockfrostRequest,
  resetRateLimitStore,
  resetUpstreamTokenBucket,
  resolveBlockfrostNetwork,
  resolveUpstream,
  sanitizeErrorBody,
  CACHE_TTL_IMMUTABLE_SEC,
  CACHE_TTL_LIST_SEC,
  DEFAULT_PROXY_RATE_LIMIT_PER_MIN,
  DEFAULT_UPSTREAM_RPS,
  KOLATRA_LIMIT_HEADER,
  RATE_LIMIT_PRUNE_THRESHOLD,
  type CacheLike,
  type RateLimitBucket,
  type UpstreamTokenBucket,
} from "./proxy-logic";

describe("cacheTtlSecondsForGetPath", () => {
  it("uses long immutable TTL for txs/datum and short for address lists", () => {
    const tx =
      "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    expect(cacheTtlSecondsForGetPath(`txs/${tx}/utxos`)).toBe(
      CACHE_TTL_IMMUTABLE_SEC,
    );
    expect(cacheTtlSecondsForGetPath(`scripts/datum/${"ab".repeat(28)}`)).toBe(
      CACHE_TTL_IMMUTABLE_SEC,
    );
    expect(
      cacheTtlSecondsForGetPath("addresses/addr_test1/transactions"),
    ).toBe(CACHE_TTL_LIST_SEC);
    expect(cacheTtlSecondsForGetPath("blocks/latest")).toBe(CACHE_TTL_LIST_SEC);
  });
});

describe("blockfrost proxy allowlist", () => {
  it("allows Mesh GET prefixes and rejects others", () => {
    expect(isPathAllowed("GET", "addresses/addr1/utxos")).toBe(true);
    expect(isPathAllowed("GET", `txs/${"a".repeat(64)}/utxos`)).toBe(true);
    expect(isPathAllowed("GET", `txs/${"a".repeat(64)}`)).toBe(true);
    expect(isPathAllowed("GET", "blocks/latest")).toBe(true);
    expect(isPathAllowed("GET", "epochs/latest/parameters")).toBe(true);
    expect(isPathAllowed("GET", "scripts/abc")).toBe(true);
    expect(isPathAllowed("GET", "admin/keys")).toBe(false);
    expect(isPathAllowed("GET", "../secrets")).toBe(false);
  });

  it("allows Mesh POST evaluate/submit only", () => {
    expect(isPathAllowed("POST", "tx/submit")).toBe(true);
    expect(isPathAllowed("POST", "utils/txs/evaluate")).toBe(true);
    expect(isPathAllowed("POST", "utils/txs/evaluate/utxos")).toBe(true);
    expect(isPathAllowed("POST", "addresses/addr1/utxos")).toBe(false);
  });

  it("rejects POST paths that only share a prefix string", () => {
    expect(isPathAllowed("POST", "tx/submitfoo")).toBe(false);
    expect(isPathAllowed("POST", "utils/txs/evaluatex")).toBe(false);
  });
});

describe("blockfrost proxy headers", () => {
  it("injects project_id and strips client project_id", () => {
    const incoming = new Headers({
      "content-type": "application/json",
      project_id: "client-forged-key",
      authorization: "Bearer evil",
    });
    const out = buildUpstreamHeaders(incoming, {
      project_id: "preprodSecretKey",
    });
    expect(out.get("project_id")).toBe("preprodSecretKey");
    expect(out.get("authorization")).toBeNull();
    expect(out.get("content-type")).toBe("application/json");
  });

  it("never forwards project_id or secret-bearing headers to the browser", () => {
    const upstream = new Headers({
      "content-type": "application/json",
      project_id: "preprodSecretKey",
      "x-debug": "demeter-secret-key-xyz",
      "x-ratelimit-remaining": "10",
    });
    const out = buildClientResponseHeaders(upstream, "demeter-secret-key-xyz");
    expect(out.get("project_id")).toBeNull();
    expect(out.get("x-debug")).toBeNull();
    expect(out.get("x-ratelimit-remaining")).toBe("10");
  });
});

describe("upstream resolution", () => {
  it("prefers Demeter over Blockfrost project id", () => {
    const upstream = resolveUpstream({
      DEMETER_API_KEY: "demeter-secret-key",
      BLOCKFROST_PROJECT_ID: "preprodFallbackKey",
      BLOCKFROST_NETWORK: "preprod",
    });
    expect(upstream?.kind).toBe("demeter");
    expect(upstream?.baseUrl).toBe(
      demeterBaseUrl("preprod", "demeter-secret-key"),
    );
    expect(upstream?.headers).toEqual({});
    expect(upstream?.secret).toBe("demeter-secret-key");
  });

  it("falls back to Blockfrost project id", () => {
    const upstream = resolveUpstream({
      BLOCKFROST_PROJECT_ID: "preprodSecretKey",
    });
    expect(upstream?.kind).toBe("blockfrost");
    expect(upstream?.baseUrl).toBe(
      "https://cardano-preprod.blockfrost.io/api/v0",
    );
    expect(upstream?.headers).toEqual({ project_id: "preprodSecretKey" });
  });

  it("returns null when neither secret is set", () => {
    expect(resolveUpstream({})).toBeNull();
  });
});

describe("blockfrost proxy networking helpers", () => {
  it("builds upstream URLs and resolves network from project id", () => {
    expect(resolveBlockfrostNetwork("preprodABC")).toBe("preprod");
    expect(
      buildUpstreamUrl(
        "https://cardano-preprod.blockfrost.io/api/v0",
        "blocks/latest",
        "",
      ),
    ).toBe("https://cardano-preprod.blockfrost.io/api/v0/blocks/latest");
    expect(normalizeProxyPath(["addresses", "addr1", "utxos"])).toBe(
      "addresses/addr1/utxos",
    );
  });

  it("enforces same-origin", () => {
    const ok = new Request("https://app.example/api/blockfrost/blocks/latest", {
      headers: { Origin: "https://app.example" },
    });
    const bad = new Request("https://app.example/api/blockfrost/blocks/latest", {
      headers: { Origin: "https://evil.example" },
    });
    expect(isSameOriginRequest(ok)).toBe(true);
    expect(isSameOriginRequest(bad)).toBe(false);
  });

  it("redacts secrets from error bodies", () => {
    expect(
      sanitizeErrorBody('{"error":"bad preprodSecretKey"}', "preprodSecretKey"),
    ).toBe('{"error":"bad [redacted]"}');
    expect(
      sanitizeErrorBody('{"error":"host demeter-secret-key"}', "demeter-secret-key"),
    ).toBe('{"error":"host [redacted]"}');
  });
});

describe("proxy rate limit", () => {
  it("parses PROXY_RATE_LIMIT_PER_MIN (default 2000, 0=off)", () => {
    expect(DEFAULT_PROXY_RATE_LIMIT_PER_MIN).toBe(2_000);
    expect(parseProxyRateLimitPerMin(undefined)).toBe(2_000);
    expect(parseProxyRateLimitPerMin("")).toBe(2_000);
    expect(parseProxyRateLimitPerMin("120")).toBe(120);
    expect(parseProxyRateLimitPerMin("0")).toBe(0);
    expect(parseProxyRateLimitPerMin("-1")).toBe(2_000);
    expect(parseProxyRateLimitPerMin("nope")).toBe(2_000);
  });

  it("parses UPSTREAM_RPS (default 15, 0=off)", () => {
    expect(DEFAULT_UPSTREAM_RPS).toBe(15);
    expect(parseUpstreamRps(undefined)).toBe(15);
    expect(parseUpstreamRps("0")).toBe(0);
    expect(parseUpstreamRps("12.5")).toBe(12.5);
  });

  it("paces upstream with a token bucket", () => {
    const bucket: UpstreamTokenBucket = { tokens: 0, lastRefillMs: 0 };
    resetUpstreamTokenBucket(bucket, 15);
    const now = 10_000_000;
    for (let i = 0; i < 15; i += 1) {
      expect(consumeUpstreamToken(now, 15, bucket).allowed).toBe(true);
    }
    const denied = consumeUpstreamToken(now, 15, bucket);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterMs).toBeGreaterThan(0);
    const after = consumeUpstreamToken(now + 1_000, 15, bucket);
    expect(after.allowed).toBe(true);
  });

  it("reads CF-Connecting-IP", () => {
    const req = new Request("https://app.example/api/blockfrost/blocks/latest", {
      headers: { "CF-Connecting-IP": "203.0.113.9" },
    });
    expect(clientIpFromRequest(req)).toBe("203.0.113.9");
    expect(
      clientIpFromRequest(
        new Request("https://app.example/api/blockfrost/blocks/latest"),
      ),
    ).toBe("unknown");
  });

  it("enforces the per-IP limit then returns Retry-After", () => {
    const store = new Map<string, RateLimitBucket>();
    const now = 1_000_000;
    expect(consumeRateLimit("1.2.3.4", 2, now, store).allowed).toBe(true);
    expect(consumeRateLimit("1.2.3.4", 2, now + 1, store).allowed).toBe(true);
    const blocked = consumeRateLimit("1.2.3.4", 2, now + 2, store);
    expect(blocked.allowed).toBe(false);
    expect(blocked.remaining).toBe(0);
    expect(blocked.retryAfterSec).toBeGreaterThanOrEqual(1);
    // Other IPs are independent.
    expect(consumeRateLimit("9.9.9.9", 2, now + 2, store).allowed).toBe(true);
  });

  it("resets after the window elapses", () => {
    const store = new Map<string, RateLimitBucket>();
    const now = 5_000_000;
    expect(consumeRateLimit("5.5.5.5", 1, now, store).allowed).toBe(true);
    expect(consumeRateLimit("5.5.5.5", 1, now + 10, store).allowed).toBe(false);
    const afterReset = consumeRateLimit("5.5.5.5", 1, now + 60_000, store);
    expect(afterReset.allowed).toBe(true);
    expect(afterReset.remaining).toBe(0);
  });

  it("disables limiting when limit is 0", () => {
    const store = new Map<string, RateLimitBucket>();
    for (let i = 0; i < 100; i += 1) {
      expect(consumeRateLimit("off", 0, 10_000 + i, store).allowed).toBe(true);
    }
  });

  it("clearing the store unlocks previous keys", () => {
    const store = new Map<string, RateLimitBucket>();
    consumeRateLimit("locked", 1, 20_000, store);
    expect(consumeRateLimit("locked", 1, 20_001, store).allowed).toBe(false);
    resetRateLimitStore(store);
    expect(consumeRateLimit("locked", 1, 20_002, store).allowed).toBe(true);
  });

  it("prunes expired buckets once the map exceeds ~10k keys", () => {
    const store = new Map<string, RateLimitBucket>();
    const now = 100_000;
    const threshold = 50; // keep the test cheap; production uses RATE_LIMIT_PRUNE_THRESHOLD
    expect(RATE_LIMIT_PRUNE_THRESHOLD).toBe(10_000);

    for (let i = 0; i < threshold + 5; i += 1) {
      store.set(`ip-${i}`, {
        count: 1,
        resetAt: i < threshold ? now - 1 : now + 60_000,
      });
    }
    expect(store.size).toBe(threshold + 5);

    const removed = pruneExpiredRateLimitBuckets(store, now, threshold);
    expect(removed).toBe(threshold);
    expect(store.size).toBe(5);

    // Below threshold: no prune even if expired.
    const small = new Map<string, RateLimitBucket>([
      ["a", { count: 1, resetAt: now - 1 }],
    ]);
    expect(pruneExpiredRateLimitBuckets(small, now, threshold)).toBe(0);
    expect(small.size).toBe(1);

    // consumeRateLimit triggers prune via the production threshold path
    // when the store is oversized with expired windows.
    const oversized = new Map<string, RateLimitBucket>();
    for (let i = 0; i < RATE_LIMIT_PRUNE_THRESHOLD + 2; i += 1) {
      oversized.set(`x-${i}`, { count: 1, resetAt: now - 1 });
    }
    consumeRateLimit("fresh", 10, now, oversized);
    expect(oversized.size).toBeLessThanOrEqual(3);
    expect(oversized.has("fresh")).toBe(true);
  });
});

describe("proxyBlockfrostRequest", () => {
  it("uses Blockfrost project id upstream and never returns it", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("project_id")).toBe("preprodSecretKey");
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          project_id: "preprodSecretKey",
        },
      });
    });

    const request = new Request(
      "https://app.example/api/blockfrost/blocks/latest",
      { method: "GET", headers: { Origin: "https://app.example" } },
    );
    const response = await proxyBlockfrostRequest(
      request,
      ["blocks", "latest"],
      { BLOCKFROST_PROJECT_ID: "preprodSecretKey" },
      fetchImpl as unknown as typeof fetch,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("project_id")).toBeNull();
    const text = await response.text();
    expect(text).toContain('"ok":true');
    expect(text).not.toContain("preprodSecretKey");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://cardano-preprod.blockfrost.io/api/v0/blocks/latest",
      expect.any(Object),
    );
  });

  it("prefers Demeter host key, skips project_id header, and scrubs the key", async () => {
    const demeterKey = "demeter-secret-key-xyz";
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(
        `https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0/blocks/latest`,
      );
      const headers = new Headers(init?.headers);
      expect(headers.get("project_id")).toBeNull();
      return new Response(
        JSON.stringify({ ok: true, hint: `bad ${demeterKey}` }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    const response = await proxyBlockfrostRequest(
      new Request("https://app.example/api/blockfrost/blocks/latest", {
        method: "GET",
        headers: { Origin: "https://app.example" },
      }),
      ["blocks", "latest"],
      {
        DEMETER_API_KEY: demeterKey,
        BLOCKFROST_PROJECT_ID: "preprodShouldNotWin",
        BLOCKFROST_NETWORK: "preprod",
      },
      fetchImpl as unknown as typeof fetch,
    );

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('"ok":true');
    expect(text).not.toContain(demeterKey);
    expect(text).toContain("[redacted]");
  });

  it("rejects disallowed paths without calling upstream", async () => {
    const fetchImpl = vi.fn();
    const response = await proxyBlockfrostRequest(
      new Request("https://app.example/api/blockfrost/admin/keys", {
        method: "GET",
      }),
      ["admin", "keys"],
      { BLOCKFROST_PROJECT_ID: "preprodSecretKey" },
      fetchImpl as unknown as typeof fetch,
    );
    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns 429 with Retry-After when the per-IP limit is exceeded", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const store = new Map<string, RateLimitBucket>();
    const now = 70_000;
    const env = {
      BLOCKFROST_PROJECT_ID: "preprodSecretKey",
      PROXY_RATE_LIMIT_PER_MIN: "1",
    };
    const makeReq = () =>
      new Request("https://app.example/api/blockfrost/blocks/latest", {
        method: "GET",
        headers: {
          Origin: "https://app.example",
          "CF-Connecting-IP": "198.51.100.7",
        },
      });

    const first = await proxyBlockfrostRequest(makeReq(), ["blocks", "latest"], env, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      rateLimitStore: store,
      nowMs: now,
    });
    expect(first.status).toBe(200);

    const second = await proxyBlockfrostRequest(makeReq(), ["blocks", "latest"], env, {
      fetchImpl: fetchImpl as unknown as typeof fetch,
      rateLimitStore: store,
      nowMs: now + 1,
    });
    expect(second.status).toBe(429);
    expect(second.headers.get(KOLATRA_LIMIT_HEADER)).toBe("proxy");
    expect(await second.text()).toMatch(/proxy/i);
    expect(second.headers.get("Retry-After")).toMatch(/^\d+$/);
    expect(Number(second.headers.get("Retry-After"))).toBeGreaterThanOrEqual(1);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("tags Demeter/Blockfrost 429 as upstream", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("rate limited by provider", {
          status: 429,
          headers: { "content-type": "text/plain", "retry-after": "2" },
        }),
    );
    const response = await proxyBlockfrostRequest(
      new Request("https://app.example/api/blockfrost/blocks/latest", {
        method: "GET",
        headers: { Origin: "https://app.example" },
      }),
      ["blocks", "latest"],
      {
        BLOCKFROST_PROJECT_ID: "preprodSecretKey",
        PROXY_RATE_LIMIT_PER_MIN: "0",
        UPSTREAM_RPS: "0",
      },
      { fetchImpl: fetchImpl as unknown as typeof fetch },
    );
    expect(response.status).toBe(429);
    expect(response.headers.get(KOLATRA_LIMIT_HEADER)).toBe("upstream");
    expect(await response.text()).toMatch(/upstream/i);
  });

  it("serves Cache API hits without calling upstream", async () => {
    const fetchImpl = vi.fn();
    const store = new Map<string, Response>();
    const cache: CacheLike = {
      match: async (req) => store.get(new URL(req.url).toString()),
      put: async (req, res) => {
        store.set(new URL(req.url).toString(), res);
      },
    };
    const url = "https://app.example/api/blockfrost/blocks/latest";
    await cache.put(
      new Request(url),
      new Response(JSON.stringify({ cached: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const response = await proxyBlockfrostRequest(
      new Request(url, {
        method: "GET",
        headers: { Origin: "https://app.example" },
      }),
      ["blocks", "latest"],
      { BLOCKFROST_PROJECT_ID: "preprodSecretKey" },
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        cache,
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Kolatra-Cache")).toBe("HIT");
    expect(await response.json()).toEqual({ cached: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("bypasses Cache API HIT when ?fresh=1", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ live: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const store = new Map<string, Response>();
    const cache: CacheLike = {
      match: async (req) => store.get(new URL(req.url).toString()),
      put: async (req, res) => {
        store.set(new URL(req.url).toString(), res);
      },
    };
    const base = "https://app.example/api/blockfrost/blocks/latest";
    await cache.put(
      new Request(base),
      new Response(JSON.stringify({ cached: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );

    const response = await proxyBlockfrostRequest(
      new Request(`${base}?fresh=1`, {
        method: "GET",
        headers: { Origin: "https://app.example" },
      }),
      ["blocks", "latest"],
      { BLOCKFROST_PROJECT_ID: "preprodSecretKey" },
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        cache,
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Kolatra-Cache")).toBe("MISS");
    expect(await response.json()).toEqual({ live: true });
    expect(fetchImpl).toHaveBeenCalled();
  });

  it("stores successful GETs in Cache API with Cache-Control", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const store = new Map<string, Response>();
    const cache: CacheLike = {
      match: async (req) => store.get(new URL(req.url).toString()),
      put: async (req, res) => {
        store.set(new URL(req.url).toString(), res);
      },
    };
    const tx =
      "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const response = await proxyBlockfrostRequest(
      new Request(`https://app.example/api/blockfrost/txs/${tx}/utxos`, {
        method: "GET",
        headers: { Origin: "https://app.example" },
      }),
      ["txs", tx, "utxos"],
      { BLOCKFROST_PROJECT_ID: "preprodSecretKey" },
      {
        fetchImpl: fetchImpl as unknown as typeof fetch,
        cache,
      },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Kolatra-Cache")).toBe("MISS");
    expect(response.headers.get("Cache-Control")).toContain(
      `max-age=${CACHE_TTL_IMMUTABLE_SEC}`,
    );
    expect(response.headers.get("Cache-Control")).toContain("immutable");
    expect(store.size).toBe(1);
  });

  it("skips rate limiting when PROXY_RATE_LIMIT_PER_MIN=0", async () => {
    const fetchImpl = vi.fn(
      async () =>
        new Response("{}", {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    const store = new Map<string, RateLimitBucket>();
    const env = {
      BLOCKFROST_PROJECT_ID: "preprodSecretKey",
      PROXY_RATE_LIMIT_PER_MIN: "0",
    };
    for (let i = 0; i < 5; i += 1) {
      const response = await proxyBlockfrostRequest(
        new Request("https://app.example/api/blockfrost/blocks/latest", {
          method: "GET",
          headers: { "CF-Connecting-IP": "203.0.113.50" },
        }),
        ["blocks", "latest"],
        env,
        {
          fetchImpl: fetchImpl as unknown as typeof fetch,
          rateLimitStore: store,
          nowMs: 80_000 + i,
        },
      );
      expect(response.status).toBe(200);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(5);
  });
});
