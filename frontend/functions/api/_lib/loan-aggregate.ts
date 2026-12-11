/**
 * Server-side Market + History aggregators: paced Blockfrost reads, decode once,
 * return a single JSON payload. Used by Pages Functions and local Vite.
 */
import {
  classifyLoanTx,
  termsFromLoanDatum,
  type BlockfrostAddressTx,
  type BlockfrostRedeemer,
  type BlockfrostTxUtxos,
  type HistoryEvent,
} from "../../../src/lib/history-decode";
import {
  InMemoryLruTtlCache,
  cacheControlForGetPath,
  cacheTtlSecondsForGetPath,
} from "../blockfrost/blockfrost-cache";
import {
  DEFAULT_UPSTREAM_RPS,
  consumeUpstreamToken,
  resolveUpstream,
  type ProxyEnv,
  type UpstreamConfig,
  type UpstreamTokenBucket,
} from "../blockfrost/proxy-logic";

/** Aggregated list TTL (~60s SWR). */
export const AGGREGATE_FRESH_MS = 60_000;
/** Serve stale up to this long when upstream fails. */
export const AGGREGATE_STALE_MS = 5 * 60_000;

export type AggregateEnv = ProxyEnv & {
  LOAN_SCRIPT_ADDRESS?: string;
  LOAN_SCRIPT_HASH?: string;
  /** Optional public fallbacks mirrored from Vite build. */
  VITE_LOAN_SCRIPT_ADDRESS?: string;
  VITE_LOAN_SCRIPT_HASH?: string;
};

export type AggregateCacheLike = {
  match: (request: Request) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
};

export type AggregateOptions = {
  fetchImpl?: typeof fetch;
  cache?: AggregateCacheLike | null;
  /** In-memory fallback when Cache API absent (Vite / tests). */
  memory?: InMemoryLruTtlCache;
  upstreamBucket?: UpstreamTokenBucket;
  sleep?: (ms: number) => Promise<void>;
  nowMs?: () => number;
  waitUntil?: (p: Promise<unknown>) => void;
};

const defaultBucket: UpstreamTokenBucket = {
  tokens: DEFAULT_UPSTREAM_RPS,
  lastRefillMs: 0,
};
const defaultMemory = new InMemoryLruTtlCache({ maxEntries: 1_000 });

type ListCacheEntry = { body: string; storedAt: number };
const defaultListCache = new Map<string, ListCacheEntry>();

/** Test helper. */
export function clearAggregateListCacheForTests(): void {
  defaultListCache.clear();
  defaultMemory.clear();
}

/** Clear only upstream GET memory (keep aggregate list SWR entries). */
export function clearAggregateUpstreamMemoryForTests(): void {
  defaultMemory.clear();
}

/** Public preprod loan script (deployments/preprod.json) — safe to embed. */
export const PREPROD_LOAN_DEFAULTS = {
  address: "addr_test1wz6azngsc9ph0l05ht0jmaca5h0dav7w70xhn9r8c7ssjdsrjk5w0",
  scriptHash: "b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936",
} as const;

export function resolveLoanScripts(env: AggregateEnv): {
  loanAddress: string;
  loanScriptHash: string;
} | null {
  let loanAddress = (
    env.LOAN_SCRIPT_ADDRESS ??
    env.VITE_LOAN_SCRIPT_ADDRESS ??
    ""
  ).trim();
  let loanScriptHash = (
    env.LOAN_SCRIPT_HASH ??
    env.VITE_LOAN_SCRIPT_HASH ??
    ""
  ).trim();
  const network = (
    env.BLOCKFROST_NETWORK ??
    env.VITE_CARDANO_NETWORK ??
    "preprod"
  )
    .trim()
    .toLowerCase();
  // Public preprod defaults so Pages works without extra CF vars.
  if ((!loanAddress || !loanScriptHash) && network === "preprod") {
    loanAddress = loanAddress || PREPROD_LOAN_DEFAULTS.address;
    loanScriptHash = loanScriptHash || PREPROD_LOAN_DEFAULTS.scriptHash;
  }
  if (!loanAddress || !loanScriptHash) return null;
  return { loanAddress, loanScriptHash };
}

function bigintToJson(v: bigint | null): string | null {
  return v == null ? null : v.toString();
}

export type HistoryJsonEvent = {
  type: HistoryEvent["type"];
  txHash: string;
  blockTime: number;
  principal: string | null;
  rateBps: string | null;
  durationMs: string | null;
  collateral: string | null;
};

export type HistoryAggregateBody = {
  events: HistoryJsonEvent[];
  exhausted: boolean;
  fetchedAt: number;
  stale: boolean;
  loanAddress: string;
};

export type MarketOfferJson = {
  txHash: string;
  outputIndex: number;
  principal: string;
  rateBps: string;
  durationMs: string;
  minCollateral: string;
  lovelace: string;
  inlineDatum: string | null;
};

export type MarketAggregateBody = {
  offers: MarketOfferJson[];
  fetchedAt: number;
  stale: boolean;
  loanAddress: string;
};

function historyToJson(e: HistoryEvent): HistoryJsonEvent {
  return {
    type: e.type,
    txHash: e.txHash,
    blockTime: e.blockTime,
    principal: bigintToJson(e.principal),
    rateBps: bigintToJson(e.rateBps),
    durationMs: bigintToJson(e.durationMs),
    collateral: bigintToJson(e.collateral),
  };
}

async function acquireUpstreamSlot(
  bucket: UpstreamTokenBucket,
  sleep: (ms: number) => Promise<void>,
  nowMs: () => number,
): Promise<boolean> {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const paced = consumeUpstreamToken(nowMs(), DEFAULT_UPSTREAM_RPS, bucket);
    if (paced.allowed) return true;
    await sleep(Math.min(200, Math.max(20, paced.retryAfterMs)));
  }
  return false;
}

type UpstreamGet = (path: string) => Promise<{
  status: number;
  json: unknown;
  fromCache: boolean;
}>;

function createUpstreamGetter(
  upstream: UpstreamConfig,
  opts: AggregateOptions,
): UpstreamGet {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const cache = opts.cache ?? null;
  const memory = opts.memory ?? defaultMemory;
  const bucket = opts.upstreamBucket ?? defaultBucket;
  const sleep =
    opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const nowMs = opts.nowMs ?? (() => Date.now());

  return async (path: string) => {
    const cleaned = path.replace(/^\/+/, "");
    const url = `${upstream.baseUrl.replace(/\/+$/, "")}/${cleaned}`;
    const cacheKey = new Request(`https://aggregate.local/bf/${cleaned}`, {
      method: "GET",
    });

    if (cache) {
      const hit = await cache.match(cacheKey);
      if (hit && hit.status >= 200 && hit.status < 300) {
        return { status: hit.status, json: await hit.json(), fromCache: true };
      }
    }
    const memHit = await memory.match(cacheKey);
    if (memHit && memHit.status >= 200 && memHit.status < 300) {
      return {
        status: memHit.status,
        json: await memHit.json(),
        fromCache: true,
      };
    }

    const gotSlot = await acquireUpstreamSlot(bucket, sleep, nowMs);
    if (!gotSlot) {
      throw Object.assign(new Error("upstream-pace"), { status: 429 });
    }

    const headers = new Headers(upstream.headers);
    headers.set("accept", "application/json");
    const res = await fetchImpl(url, { method: "GET", headers, redirect: "manual" });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }

    if (res.status >= 200 && res.status < 300) {
      const ttl = cacheTtlSecondsForGetPath(cleaned);
      const cached = new Response(text, {
        status: res.status,
        headers: {
          "content-type": "application/json",
          "Cache-Control": cacheControlForGetPath(cleaned),
          "X-Kolatra-Cache-TTL": String(ttl),
        },
      });
      // Never cache errors; immutable long for txs/datum.
      const put = memory.put(cacheKey, cached.clone());
      if (cache) {
        const edgePut = cache.put(cacheKey, cached.clone());
        if (opts.waitUntil) opts.waitUntil(edgePut);
        else await edgePut;
      }
      await put;
    }

    if (res.status === 429) {
      throw Object.assign(new Error("upstream 429"), { status: 429 });
    }
    if (res.status < 200 || res.status >= 300) {
      throw Object.assign(new Error(`upstream ${res.status}`), {
        status: res.status,
      });
    }
    return { status: res.status, json, fromCache: false };
  };
}

async function buildHistory(
  get: UpstreamGet,
  loanAddress: string,
  loanScriptHash: string,
  limit: number,
): Promise<Omit<HistoryAggregateBody, "fetchedAt" | "stale">> {
  const pageSize = Math.min(100, Math.max(1, limit));
  const list = await get(
    `addresses/${loanAddress}/transactions?count=${pageSize}&page=1&order=desc`,
  );
  const rows = Array.isArray(list.json)
    ? (list.json as BlockfrostAddressTx[])
    : [];
  const exhausted = rows.length < pageSize;
  const events: HistoryEvent[] = [];

  const isNotFound = (err: unknown): boolean => {
    const status =
      err && typeof err === "object" && "status" in err
        ? Number((err as { status: number }).status)
        : 0;
    return status === 404;
  };
  const rethrowUnlessNotFound = (err: unknown): void => {
    if (isNotFound(err)) return;
    throw err;
  };

  for (const row of rows.slice(0, pageSize)) {
    const txHash = row.tx_hash;
    let utxos: BlockfrostTxUtxos;
    let redeemers: BlockfrostRedeemer[] = [];
    try {
      const u = await get(`txs/${txHash}/utxos`);
      utxos = u.json as BlockfrostTxUtxos;
    } catch (err) {
      // Skip missing txs only; never swallow 429/5xx into a cached partial list.
      rethrowUnlessNotFound(err);
      continue;
    }
    try {
      const r = await get(`txs/${txHash}/redeemers`);
      const raw = r.json;
      redeemers = Array.isArray(raw)
        ? (raw as BlockfrostRedeemer[])
        : raw
          ? [raw as BlockfrostRedeemer]
          : [];
    } catch (err) {
      // No redeemers → 404. Rate limits / upstream errors must abort the build.
      rethrowUnlessNotFound(err);
      redeemers = [];
    }

    const hashes = new Set<string>();
    for (const red of redeemers) {
      const h = red.redeemer_data_hash ?? red.datum_hash;
      if (h) hashes.add(h);
    }
    // Always resolve datum hashes to JSON (no Mesh CBOR on the server).
    for (const o of [...utxos.inputs, ...utxos.outputs]) {
      if (o.data_hash) hashes.add(o.data_hash);
    }
    const datumByHash: Record<string, unknown> = {};
    for (const h of hashes) {
      try {
        const d = await get(`scripts/datum/${h}`);
        datumByHash[h] = d.json;
      } catch (err) {
        rethrowUnlessNotFound(err);
        // optional datum enrichment
      }
    }

    const event = classifyLoanTx({
      txHash,
      blockTime: row.block_time,
      loanAddress,
      loanScriptHash,
      utxos,
      redeemers,
      datumByHash,
    });
    if (event) events.push(event);
  }

  return {
    events: events.map(historyToJson),
    exhausted,
    loanAddress,
  };
}

type BlockfrostAddrUtxo = {
  tx_hash: string;
  output_index: number;
  amount?: { unit: string; quantity: string }[];
  inline_datum?: string | null;
  data_hash?: string | null;
};

async function buildMarket(
  get: UpstreamGet,
  loanAddress: string,
): Promise<Omit<MarketAggregateBody, "fetchedAt" | "stale">> {
  const res = await get(`addresses/${loanAddress}/utxos`);
  const rows = Array.isArray(res.json)
    ? (res.json as BlockfrostAddrUtxo[])
    : [];
  const offers: MarketOfferJson[] = [];
  for (const row of rows) {
    if (!row.inline_datum && !row.data_hash) continue;
    let terms = termsFromLoanDatum(null);
    if (row.data_hash) {
      try {
        const d = await get(`scripts/datum/${row.data_hash}`);
        terms = termsFromLoanDatum(d.json);
      } catch {
        // fall through
      }
    }
    if (terms.kind !== "Offer" && row.inline_datum) {
      // CBOR hex needs Mesh — skipped on server; rely on data_hash JSON.
      terms = termsFromLoanDatum(row.inline_datum);
    }
    if (terms.kind !== "Offer") continue;
    if (
      terms.principal == null ||
      terms.rateBps == null ||
      terms.durationMs == null ||
      terms.collateral == null
    ) {
      continue;
    }
    const lovelace =
      row.amount?.find((a) => a.unit === "lovelace")?.quantity ?? "0";
    offers.push({
      txHash: row.tx_hash,
      outputIndex: row.output_index,
      principal: terms.principal.toString(),
      rateBps: terms.rateBps.toString(),
      durationMs: terms.durationMs.toString(),
      minCollateral: terms.collateral.toString(),
      lovelace,
      inlineDatum: row.inline_datum ?? null,
    });
  }
  return { offers, loanAddress };
}

function aggregateCacheControl(stale: boolean): string {
  if (stale) {
    return `public, max-age=0, stale-while-revalidate=${Math.floor(AGGREGATE_STALE_MS / 1000)}`;
  }
  return `public, max-age=${Math.floor(AGGREGATE_FRESH_MS / 1000)}, stale-while-revalidate=${Math.floor(AGGREGATE_STALE_MS / 1000)}`;
}

function jsonResponse(
  body: unknown,
  init: { status?: number; stale?: boolean; cacheStatus?: string },
): Response {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "Cache-Control": aggregateCacheControl(Boolean(init.stale)),
    "X-Kolatra-Aggregate": init.cacheStatus ?? "MISS",
  });
  if (init.stale) headers.set("X-Kolatra-Stale", "1");
  return new Response(JSON.stringify(body), {
    status: init.status ?? 200,
    headers,
  });
}

async function readCachedAggregate(
  cache: AggregateCacheLike | null | undefined,
  listCache: Map<string, ListCacheEntry>,
  keyUrl: string,
  nowMs: number,
): Promise<{ body: string; ageMs: number } | null> {
  const key = new Request(keyUrl, { method: "GET" });
  if (cache) {
    const res = await cache.match(key);
    if (res && res.status === 200) {
      const storedAt = Number(res.headers.get("X-Kolatra-Stored-At") ?? "0");
      const ageMs = storedAt > 0 ? nowMs - storedAt : AGGREGATE_FRESH_MS;
      if (ageMs <= AGGREGATE_STALE_MS) {
        return { body: await res.text(), ageMs };
      }
    }
  }
  const mem = listCache.get(keyUrl);
  if (!mem) return null;
  const ageMs = nowMs - mem.storedAt;
  if (ageMs > AGGREGATE_STALE_MS) {
    listCache.delete(keyUrl);
    return null;
  }
  return { body: mem.body, ageMs };
}

async function storeAggregate(
  cache: AggregateCacheLike | null | undefined,
  listCache: Map<string, ListCacheEntry>,
  keyUrl: string,
  body: string,
  nowMs: number,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<void> {
  listCache.set(keyUrl, { body, storedAt: nowMs });
  if (cache) {
    const key = new Request(keyUrl, { method: "GET" });
    const res = new Response(body, {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Cache-Control": aggregateCacheControl(false),
        "X-Kolatra-Stored-At": String(nowMs),
      },
    });
    const p = cache.put(key, res);
    if (waitUntil) waitUntil(p);
    else await p;
  }
}

/**
 * Handle GET /api/history — one JSON payload for the dApp History tab.
 */
export async function handleHistoryAggregate(
  request: Request,
  env: AggregateEnv,
  options: AggregateOptions = {},
): Promise<Response> {
  if (request.method.toUpperCase() !== "GET") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  const scripts = resolveLoanScripts(env);
  if (!scripts) {
    return new Response(
      JSON.stringify({
        error:
          "Loan scripts not configured (set LOAN_SCRIPT_ADDRESS and LOAN_SCRIPT_HASH)",
      }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }
  const upstream = resolveUpstream(env);
  if (!upstream) {
    return new Response(
      JSON.stringify({ error: "Blockfrost upstream not configured" }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }

  const url = new URL(request.url);
  const limit = Math.min(
    100,
    Math.max(1, Number.parseInt(url.searchParams.get("limit") ?? "50", 10) || 50),
  );
  const keyUrl = `https://aggregate.local/api/history?limit=${limit}&addr=${scripts.loanAddress}`;
  const now = options.nowMs?.() ?? Date.now();
  const cached = await readCachedAggregate(
    options.cache,
    defaultListCache,
    keyUrl,
    now,
  );
  if (cached && cached.ageMs < AGGREGATE_FRESH_MS) {
    const parsed = JSON.parse(cached.body) as HistoryAggregateBody;
    parsed.stale = false;
    return jsonResponse(parsed, { cacheStatus: "HIT" });
  }

  try {
    const get = createUpstreamGetter(upstream, options);
    const built = await buildHistory(
      get,
      scripts.loanAddress,
      scripts.loanScriptHash,
      limit,
    );
    const body: HistoryAggregateBody = {
      ...built,
      fetchedAt: now,
      stale: false,
    };
    const text = JSON.stringify(body);
    await storeAggregate(
      options.cache,
      defaultListCache,
      keyUrl,
      text,
      now,
      options.waitUntil,
    );
    return jsonResponse(body, { cacheStatus: "MISS" });
  } catch (err) {
    if (cached && cached.ageMs <= AGGREGATE_STALE_MS) {
      const parsed = JSON.parse(cached.body) as HistoryAggregateBody;
      parsed.stale = true;
      return jsonResponse(parsed, { stale: true, cacheStatus: "STALE" });
    }
    const status =
      err && typeof err === "object" && "status" in err
        ? Number((err as { status: number }).status) || 502
        : 502;
    // Never cache errors.
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : String(err),
      }),
      {
        status: status === 429 ? 429 : 502,
        headers: { "content-type": "application/json" },
      },
    );
  }
}

/**
 * Handle GET /api/market — open Offer UTXOs as one JSON payload.
 */
export async function handleMarketAggregate(
  request: Request,
  env: AggregateEnv,
  options: AggregateOptions = {},
): Promise<Response> {
  if (request.method.toUpperCase() !== "GET") {
    return new Response("Method Not Allowed", { status: 405 });
  }
  const scripts = resolveLoanScripts(env);
  if (!scripts) {
    return new Response(
      JSON.stringify({
        error:
          "Loan scripts not configured (set LOAN_SCRIPT_ADDRESS and LOAN_SCRIPT_HASH)",
      }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }
  const upstream = resolveUpstream(env);
  if (!upstream) {
    return new Response(
      JSON.stringify({ error: "Blockfrost upstream not configured" }),
      { status: 500, headers: { "content-type": "application/json" } },
    );
  }

  const keyUrl = `https://aggregate.local/api/market?addr=${scripts.loanAddress}`;
  const now = options.nowMs?.() ?? Date.now();
  const cached = await readCachedAggregate(
    options.cache,
    defaultListCache,
    keyUrl,
    now,
  );
  if (cached && cached.ageMs < AGGREGATE_FRESH_MS) {
    const parsed = JSON.parse(cached.body) as MarketAggregateBody;
    parsed.stale = false;
    return jsonResponse(parsed, { cacheStatus: "HIT" });
  }

  try {
    const get = createUpstreamGetter(upstream, options);
    const built = await buildMarket(get, scripts.loanAddress);
    const body: MarketAggregateBody = {
      ...built,
      fetchedAt: now,
      stale: false,
    };
    const text = JSON.stringify(body);
    await storeAggregate(
      options.cache,
      defaultListCache,
      keyUrl,
      text,
      now,
      options.waitUntil,
    );
    return jsonResponse(body, { cacheStatus: "MISS" });
  } catch (err) {
    if (cached && cached.ageMs <= AGGREGATE_STALE_MS) {
      const parsed = JSON.parse(cached.body) as MarketAggregateBody;
      parsed.stale = true;
      return jsonResponse(parsed, { stale: true, cacheStatus: "STALE" });
    }
    const status =
      err && typeof err === "object" && "status" in err
        ? Number((err as { status: number }).status) || 502
        : 502;
    return new Response(
      JSON.stringify({
        error: err instanceof Error ? err.message : String(err),
      }),
      {
        status: status === 429 ? 429 : 502,
        headers: { "content-type": "application/json" },
      },
    );
  }
}
