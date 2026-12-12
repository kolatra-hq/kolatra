/**
 * Server-side Market + History aggregators: paced Blockfrost reads, decode once,
 * return a single JSON payload. Used by Pages Functions and local Vite.
 *
 * CF Pages free tier: ≤50 subrequests / invocation. Cold History must stay under
 * MAX_UPSTREAM_CALLS_PER_BUILD (regression <45) via tx cap + per-tx event cache.
 */
import {
  classifyLoanTx,
  termsFromLoanDatum,
  type BlockfrostAddressTx,
  type BlockfrostRedeemer,
  type BlockfrostTxUtxo,
  type BlockfrostTxUtxos,
  type HistoryEvent,
} from "../../../src/lib/history-decode";
import {
  PREPROD_DEPLOYMENT,
  PREPROD_LOAN_DEFAULTS,
} from "../../../src/lib/preprod-deployment";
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

/** Aggregated list TTL (~3 min SWR — fewer cold rebuilds under judge load). */
export const AGGREGATE_FRESH_MS = 180_000;
/** Serve stale up to this long when upstream fails. */
export const AGGREGATE_STALE_MS = 30 * 60_000;
/**
 * Durable last-good snapshot TTL in Cache API (survives SWR expiry + isolate
 * cold starts). Browsers must never see 503 when a snapshot exists.
 */
export const LAST_GOOD_TTL_SEC = 7 * 24 * 60 * 60;
/** Max address txs enriched per cold History build (CF subrequest budget). */
export const HISTORY_TX_CAP = 12;
/** Hard ceiling on real upstream fetches per aggregate build (excl. cache hits). */
export const MAX_UPSTREAM_CALLS_PER_BUILD = 44;
/** Bump to invalidate edge/list cache after History field / TTL changes. */
export const AGGREGATE_CACHE_VERSION = 8;

export type AggregateEnv = ProxyEnv & {
  LOAN_SCRIPT_ADDRESS?: string;
  LOAN_SCRIPT_HASH?: string;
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
  memory?: InMemoryLruTtlCache;
  upstreamBucket?: UpstreamTokenBucket;
  sleep?: (ms: number) => Promise<void>;
  nowMs?: () => number;
  waitUntil?: (p: Promise<unknown>) => void;
  /** Shared mutable counter for regression tests. */
  upstreamCallCounter?: { count: number };
};

const defaultBucket: UpstreamTokenBucket = {
  tokens: DEFAULT_UPSTREAM_RPS,
  lastRefillMs: 0,
};
const defaultMemory = new InMemoryLruTtlCache({ maxEntries: 1_000 });

type ListCacheEntry = { body: string; storedAt: number };
const defaultListCache = new Map<string, ListCacheEntry>();
/** Last successful aggregate bodies (survives stale window). */
const defaultLastGood = new Map<string, string>();
/** In-memory classified History events by tx (immutable once known). */
const defaultTxEventCache = new Map<
  string,
  { event: HistoryJsonEvent | null }
>();

/** Test helper — wipe list SWR, last-good, bf memory, and per-tx events. */
export function clearAggregateListCacheForTests(): void {
  defaultListCache.clear();
  defaultMemory.clear();
  defaultLastGood.clear();
  defaultTxEventCache.clear();
}

export function clearAggregateUpstreamMemoryForTests(): void {
  defaultMemory.clear();
}

/** Drop list SWR only (keep immutable per-tx event cache). */
export function clearAggregateListOnlyForTests(): void {
  defaultListCache.clear();
  defaultLastGood.clear();
}

/** Re-export so callers/tests share the same defaults as `preprod-deployment`. */
export { PREPROD_LOAN_DEFAULTS, PREPROD_DEPLOYMENT };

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
  if (network === "preprod") {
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
  collateralName: string | null;
  collateralPolicy: string | null;
};

export type HistoryAggregateBody = {
  events: HistoryJsonEvent[];
  exhausted: boolean;
  fetchedAt: number;
  stale: boolean;
  /** Loan script address (v3). */
  loanAddress: string;
  upstreamCalls?: number;
};

export type MarketOfferJson = {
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
};

export type MarketAggregateBody = {
  offers: MarketOfferJson[];
  fetchedAt: number;
  stale: boolean;
  loanAddress: string;
  upstreamCalls?: number;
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
    collateralName: e.collateralName,
    collateralPolicy: e.collateralPolicy,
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
  budget: { count: number; max: number },
): UpstreamGet {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const cache = opts.cache ?? null;
  const memory = opts.memory ?? defaultMemory;
  const bucket = opts.upstreamBucket ?? defaultBucket;
  const sleep =
    opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const nowMs = opts.nowMs ?? (() => Date.now());
  const counter = opts.upstreamCallCounter;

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

    if (budget.count >= budget.max) {
      throw Object.assign(new Error("upstream-budget"), { status: 503 });
    }

    const gotSlot = await acquireUpstreamSlot(bucket, sleep, nowMs);
    if (!gotSlot) {
      throw Object.assign(new Error("upstream-pace"), { status: 429 });
    }

    budget.count += 1;
    if (counter) counter.count = budget.count;

    const headers = new Headers(upstream.headers);
    headers.set("accept", "application/json");
    const res = await fetchImpl(url, {
      method: "GET",
      headers,
      redirect: "manual",
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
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

function isNotFound(err: unknown): boolean {
  const status =
    err && typeof err === "object" && "status" in err
      ? Number((err as { status: number }).status)
      : 0;
  return status === 404;
}

function rethrowUnlessNotFound(err: unknown): void {
  if (isNotFound(err)) return;
  throw err;
}

function txEventCacheKey(txHash: string): string {
  return `https://aggregate.local/tx-event/v${AGGREGATE_CACHE_VERSION}/${txHash}`;
}

async function readTxEvent(
  cache: AggregateCacheLike | null | undefined,
  txHash: string,
): Promise<{ hit: true; event: HistoryJsonEvent | null } | { hit: false }> {
  const mem = defaultTxEventCache.get(txHash);
  if (mem) return { hit: true, event: mem.event };
  if (cache) {
    const res = await cache.match(new Request(txEventCacheKey(txHash)));
    if (res && res.status === 200) {
      try {
        const parsed = (await res.json()) as { event: HistoryJsonEvent | null };
        defaultTxEventCache.set(txHash, { event: parsed.event });
        return { hit: true, event: parsed.event };
      } catch {
        // fall through
      }
    }
  }
  return { hit: false };
}

async function storeTxEvent(
  cache: AggregateCacheLike | null | undefined,
  txHash: string,
  event: HistoryJsonEvent | null,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<void> {
  defaultTxEventCache.set(txHash, { event });
  if (!cache) return;
  const res = new Response(JSON.stringify({ event }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "Cache-Control": "public, max-age=86400, immutable",
    },
  });
  const p = cache.put(new Request(txEventCacheKey(txHash)), res);
  if (waitUntil) waitUntil(p);
  else await p;
}

/** Collect only loan-relevant datum hashes (keeps cold builds lean). */
function relevantDatumHashes(
  loanAddress: string,
  utxos: BlockfrostTxUtxos,
  redeemers: BlockfrostRedeemer[],
): string[] {
  const hashes = new Set<string>();
  for (const red of redeemers) {
    const h = red.redeemer_data_hash ?? red.datum_hash;
    if (h) hashes.add(h);
  }
  const consider = (o: BlockfrostTxUtxo) => {
    if (o.address === loanAddress && o.data_hash) hashes.add(o.data_hash);
  };
  for (const o of utxos.outputs) consider(o);
  for (const o of utxos.inputs) consider(o);
  return [...hashes];
}

async function enrichOneTx(
  get: UpstreamGet,
  row: BlockfrostAddressTx,
  loanAddress: string,
  loanScriptHash: string,
): Promise<HistoryJsonEvent | null> {
  let utxos: BlockfrostTxUtxos;
  try {
    const u = await get(`txs/${row.tx_hash}/utxos`);
    utxos = u.json as BlockfrostTxUtxos;
  } catch (err) {
    rethrowUnlessNotFound(err);
    return null;
  }

  let redeemers: BlockfrostRedeemer[] = [];
  try {
    const r = await get(`txs/${row.tx_hash}/redeemers`);
    const raw = r.json;
    redeemers = Array.isArray(raw)
      ? (raw as BlockfrostRedeemer[])
      : raw
        ? [raw as BlockfrostRedeemer]
        : [];
  } catch (err) {
    rethrowUnlessNotFound(err);
    redeemers = [];
  }

  const datumByHash: Record<string, unknown> = {};
  for (const h of relevantDatumHashes(loanAddress, utxos, redeemers)) {
    try {
      const d = await get(`scripts/datum/${h}`);
      datumByHash[h] = d.json;
    } catch (err) {
      rethrowUnlessNotFound(err);
    }
  }

  const event = classifyLoanTx({
    txHash: row.tx_hash,
    blockTime: row.block_time,
    loanAddress,
    loanScriptHash,
    utxos,
    redeemers,
    datumByHash,
  });
  return event ? historyToJson(event) : null;
}

async function buildHistory(
  get: UpstreamGet,
  loanAddress: string,
  loanScriptHash: string,
  limit: number,
  opts: AggregateOptions,
  budget: { count: number; max: number },
): Promise<Omit<HistoryAggregateBody, "fetchedAt" | "stale">> {
  const pageSize = Math.min(HISTORY_TX_CAP, Math.max(1, limit));
  const list = await get(
    `addresses/${loanAddress}/transactions?count=${pageSize}&page=1&order=desc`,
  );
  const rows = Array.isArray(list.json)
    ? (list.json as BlockfrostAddressTx[])
    : [];
  const exhausted = rows.length < pageSize;
  const events: HistoryJsonEvent[] = [];

  for (const row of rows.slice(0, pageSize)) {
    // Leave headroom: need ≥2 slots for utxos+redeemers on a miss.
    if (budget.count >= budget.max - 1) break;

    const cached = await readTxEvent(opts.cache, row.tx_hash);
    if (cached.hit) {
      if (cached.event) events.push(cached.event);
      continue;
    }

    const event = await enrichOneTx(get, row, loanAddress, loanScriptHash);
    await storeTxEvent(opts.cache, row.tx_hash, event, opts.waitUntil);
    if (event) events.push(event);
  }

  return {
    events,
    exhausted,
    loanAddress,
    upstreamCalls: budget.count,
  };
}

type BlockfrostAddrUtxo = {
  tx_hash: string;
  output_index: number;
  amount?: { unit: string; quantity: string }[];
  inline_datum?: string | null;
  data_hash?: string | null;
};

/** Offer thread NFT under the loan policy (policy id == script hash). */
function hasOfferThreadToken(
  amount: { unit: string; quantity: string }[] | undefined,
  loanScriptHash: string,
): boolean {
  if (!amount || !loanScriptHash) return false;
  const prefix = `${loanScriptHash}4f`;
  return amount.some(
    (a) => a.unit.startsWith(prefix) && a.quantity === "1",
  );
}

async function buildMarket(
  get: UpstreamGet,
  loanAddress: string,
  budget: { count: number; max: number },
  loanScriptHash?: string,
): Promise<Omit<MarketAggregateBody, "fetchedAt" | "stale">> {
  const res = await get(`addresses/${loanAddress}/utxos`);
  const rows = Array.isArray(res.json)
    ? (res.json as BlockfrostAddrUtxo[])
    : [];
  const offers: MarketOfferJson[] = [];
  for (const row of rows) {
    if (!row.inline_datum && !row.data_hash) continue;
    if (
      loanScriptHash &&
      !hasOfferThreadToken(row.amount, loanScriptHash)
    ) {
      continue;
    }
    if (budget.count >= budget.max) break;
    let terms = termsFromLoanDatum(null);
    if (row.data_hash) {
      try {
        const d = await get(`scripts/datum/${row.data_hash}`);
        terms = termsFromLoanDatum(d.json);
      } catch {
        // fall through
      }
    }
    if (terms.kind !== "Offer") continue;
    if (
      terms.principal == null ||
      terms.rateBps == null ||
      terms.durationMs == null ||
      terms.collateral == null ||
      terms.priceNum == null ||
      terms.priceDen == null ||
      terms.collateralPolicy == null ||
      terms.collateralName == null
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
      minFill: terms.collateral.toString(),
      priceNum: terms.priceNum.toString(),
      priceDen: terms.priceDen.toString(),
      collateralPolicy: terms.collateralPolicy,
      collateralName: terms.collateralName,
      lovelace,
      inlineDatum: row.inline_datum ?? null,
    });
  }
  return { offers, loanAddress, upstreamCalls: budget.count };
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

/** Friendly client-safe error — never raw provider / CF platform bodies. */
export function friendlyAggregateError(kind: "history" | "market"): Response {
  const label = kind === "history" ? "History" : "Market";
  return new Response(
    JSON.stringify({
      error: `${label} is briefly unavailable. Please retry in a moment.`,
      retry: true,
      code: "aggregate_unavailable",
    }),
    {
      status: 503,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Kolatra-Aggregate": "ERROR",
      },
    },
  );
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

function lastGoodCacheUrl(keyUrl: string): string {
  return `${keyUrl}&snap=last-good`;
}

async function readLastGood(
  cache: AggregateCacheLike | null | undefined,
  keyUrl: string,
): Promise<string | null> {
  const mem = defaultLastGood.get(keyUrl);
  if (mem) return mem;
  if (!cache) return null;
  try {
    const res = await cache.match(new Request(lastGoodCacheUrl(keyUrl), { method: "GET" }));
    if (res && res.status === 200) {
      const text = await res.text();
      if (text) {
        defaultLastGood.set(keyUrl, text);
        return text;
      }
    }
  } catch {
    // Cache API unavailable — memory-only.
  }
  return null;
}

async function storeLastGood(
  cache: AggregateCacheLike | null | undefined,
  keyUrl: string,
  body: string,
  nowMs: number,
  waitUntil?: (p: Promise<unknown>) => void,
): Promise<void> {
  defaultLastGood.set(keyUrl, body);
  if (!cache) return;
  const res = new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "Cache-Control": `public, max-age=${LAST_GOOD_TTL_SEC}`,
      "X-Kolatra-Stored-At": String(nowMs),
      "X-Kolatra-Snapshot": "last-good",
    },
  });
  const p = cache.put(new Request(lastGoodCacheUrl(keyUrl), { method: "GET" }), res);
  if (waitUntil) waitUntil(p);
  else await p;
}

/** Empty degraded body — cold miss with no snapshot still returns 200. */
function emptyHistoryBody(
  loanAddress: string,
  nowMs: number,
): HistoryAggregateBody {
  return {
    events: [],
    exhausted: true,
    fetchedAt: nowMs,
    stale: true,
    loanAddress,
  };
}

function emptyMarketBody(
  loanAddress: string,
  nowMs: number,
): MarketAggregateBody {
  return {
    offers: [],
    fetchedAt: nowMs,
    stale: true,
    loanAddress,
  };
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
  const storeGood = storeLastGood(cache, keyUrl, body, nowMs, waitUntil);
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
    const p = Promise.all([cache.put(key, res), storeGood]);
    if (waitUntil) waitUntil(p);
    else await p;
  } else {
    await storeGood;
  }
}

function historyKeyUrl(loanAddress: string, limit: number): string {
  const capped = Math.min(HISTORY_TX_CAP, limit);
  return `https://aggregate.local/api/history?v=${AGGREGATE_CACHE_VERSION}&limit=${capped}&addr=${loanAddress}`;
}

function marketKeyUrl(loanAddress: string): string {
  return `https://aggregate.local/api/market?v=${AGGREGATE_CACHE_VERSION}&addr=${loanAddress}`;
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
    return friendlyAggregateError("history");
  }
  const upstream = resolveUpstream(env);
  if (!upstream) {
    return friendlyAggregateError("history");
  }

  const url = new URL(request.url);
  const fresh =
    url.searchParams.get("fresh") === "1" ||
    request.headers.get("cache-control")?.toLowerCase().includes("no-cache") ===
      true;
  const limit = Math.min(
    HISTORY_TX_CAP,
    Math.max(
      1,
      Number.parseInt(url.searchParams.get("limit") ?? String(HISTORY_TX_CAP), 10) ||
        HISTORY_TX_CAP,
    ),
  );
  const keyUrl = historyKeyUrl(scripts.loanAddress, limit);
  const now = options.nowMs?.() ?? Date.now();
  const cached = await readCachedAggregate(
    options.cache,
    defaultListCache,
    keyUrl,
    now,
  );
  // `?fresh=1` / Cache-Control: no-cache bypasses edge HIT (post-submit refresh).
  // Never treat an empty snapshot as a HIT (stale-empty after first claim).
  if (!fresh && cached && cached.ageMs < AGGREGATE_FRESH_MS) {
    const parsed = JSON.parse(cached.body) as HistoryAggregateBody;
    if (Array.isArray(parsed.events) && parsed.events.length > 0) {
      parsed.stale = false;
      return jsonResponse(parsed, { cacheStatus: "HIT" });
    }
  }

  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const budget = { count: 0, max: MAX_UPSTREAM_CALLS_PER_BUILD };
    try {
      const get = createUpstreamGetter(upstream, options, budget);
      const built = await buildHistory(
        get,
        scripts.loanAddress,
        scripts.loanScriptHash,
        limit,
        options,
        budget,
      );
      const body: HistoryAggregateBody = {
        ...built,
        fetchedAt: now,
        stale: false,
        upstreamCalls: budget.count,
      };
      // Never cache an empty History snapshot — it sticks after the first claim.
      if (body.events.length > 0) {
        const text = JSON.stringify(body);
        await storeAggregate(
          options.cache,
          defaultListCache,
          keyUrl,
          text,
          now,
          options.waitUntil,
        );
      }
      return jsonResponse(body, {
        cacheStatus: attempt === 0 ? "MISS" : "RETRY",
        // Empty bodies must not land in browser/CDN HTTP caches.
        stale: body.events.length === 0 ? true : undefined,
      });
    } catch (err) {
      lastErr = err;
      if (attempt < 2) {
        await sleep(150 * (attempt + 1));
      }
    }
  }

  if (cached) {
    const parsed = JSON.parse(cached.body) as HistoryAggregateBody;
    parsed.stale = true;
    return jsonResponse(parsed, { stale: true, cacheStatus: "STALE" });
  }
  const last = await readLastGood(options.cache, keyUrl);
  if (last) {
    const parsed = JSON.parse(last) as HistoryAggregateBody;
    parsed.stale = true;
    return jsonResponse(parsed, { stale: true, cacheStatus: "LAST_GOOD" });
  }
  void lastErr;
  // Cold / uncached: never 503 to browsers — empty degraded snapshot.
  return jsonResponse(emptyHistoryBody(scripts.loanAddress, now), {
    stale: true,
    cacheStatus: "EMPTY",
  });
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
    return friendlyAggregateError("market");
  }
  const upstream = resolveUpstream(env);
  if (!upstream) {
    return friendlyAggregateError("market");
  }

  const url = new URL(request.url);
  const fresh =
    url.searchParams.get("fresh") === "1" ||
    request.headers.get("cache-control")?.toLowerCase().includes("no-cache") ===
      true;
  const keyUrl = marketKeyUrl(scripts.loanAddress);
  const now = options.nowMs?.() ?? Date.now();
  const cached = await readCachedAggregate(
    options.cache,
    defaultListCache,
    keyUrl,
    now,
  );
  // `?fresh=1` / Cache-Control: no-cache bypasses edge HIT (post-submit refresh).
  if (!fresh && cached && cached.ageMs < AGGREGATE_FRESH_MS) {
    const parsed = JSON.parse(cached.body) as MarketAggregateBody;
    parsed.stale = false;
    return jsonResponse(parsed, { cacheStatus: "HIT" });
  }

  const budget = { count: 0, max: MAX_UPSTREAM_CALLS_PER_BUILD };
  try {
    const get = createUpstreamGetter(upstream, options, budget);
    const built = await buildMarket(
      get,
      scripts.loanAddress,
      budget,
      scripts.loanScriptHash,
    );
    const body: MarketAggregateBody = {
      ...built,
      fetchedAt: now,
      stale: false,
      upstreamCalls: budget.count,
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
  } catch {
    if (cached) {
      const parsed = JSON.parse(cached.body) as MarketAggregateBody;
      parsed.stale = true;
      return jsonResponse(parsed, { stale: true, cacheStatus: "STALE" });
    }
    const last = await readLastGood(options.cache, keyUrl);
    if (last) {
      const parsed = JSON.parse(last) as MarketAggregateBody;
      parsed.stale = true;
      return jsonResponse(parsed, { stale: true, cacheStatus: "LAST_GOOD" });
    }
    return jsonResponse(emptyMarketBody(scripts.loanAddress, now), {
      stale: true,
      cacheStatus: "EMPTY",
    });
  }
}
