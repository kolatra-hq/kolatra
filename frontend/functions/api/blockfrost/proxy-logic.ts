/**
 * Pure Blockfrost-compatible proxy helpers for the Cloudflare Pages Function.
 * Kept free of CF runtime types so Vitest can cover allowlisting and headers.
 *
 * Upstream preference:
 *   1. DEMETER_API_KEY → https://<key>.cardano-<network>.blockfrost-m1.demeter.run/api/v0
 *   2. BLOCKFROST_PROJECT_ID → https://cardano-<network>.blockfrost.io/api/v0 (+ project_id header)
 *
 * GET cache TTLs are shared with local Vite via `./blockfrost-cache`.
 */

export {
  CACHE_TTL_IMMUTABLE_SEC,
  CACHE_TTL_LIST_SEC,
  cacheControlForGetPath,
  cacheTtlSecondsForGetPath,
  type CacheLike,
} from "./blockfrost-cache";

import { cacheControlForGetPath, type CacheLike } from "./blockfrost-cache";

export type CardanoNetwork = "preview" | "preprod" | "mainnet";

/** Mesh BlockfrostProvider paths used by the Kolatra dApp (GET). */
export const ALLOWED_GET_PREFIXES = [
  "addresses/",
  "accounts/",
  "assets/",
  "blocks/",
  "epochs/",
  "txs/",
  "transactions/",
  "scripts/",
  "genesis/",
  "network/",
  "pools/",
  "metadata/",
] as const;

/** Mesh BlockfrostProvider paths used by the Kolatra dApp (POST). */
export const ALLOWED_POST_PREFIXES = [
  "tx/submit",
  "utils/txs/evaluate",
] as const;

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

/** Headers that must never leave the proxy (request or response). */
const SENSITIVE_HEADER_NAMES = new Set([
  "project_id",
  "project-id",
  "authorization",
]);

export type UpstreamKind = "demeter" | "blockfrost";

export type UpstreamConfig = {
  kind: UpstreamKind;
  network: CardanoNetwork;
  /** Secret to scrub from responses (Demeter key or Blockfrost project id). */
  secret: string;
  baseUrl: string;
  /** Extra upstream request headers (Blockfrost project_id). */
  headers: Record<string, string>;
};

export function normalizeProxyPath(pathSegments: string | string[] | undefined): string {
  const parts = Array.isArray(pathSegments)
    ? pathSegments
    : pathSegments
      ? [pathSegments]
      : [];
  return parts
    .map((p) => p.replace(/^\/+|\/+$/g, ""))
    .filter(Boolean)
    .join("/");
}

export function isPathAllowed(
  method: string,
  path: string,
): boolean {
  const cleaned = path.replace(/^\/+/, "");
  if (!cleaned || cleaned.includes("..")) return false;
  const upper = method.toUpperCase();
  if (upper === "GET" || upper === "HEAD") {
    return ALLOWED_GET_PREFIXES.some(
      (prefix) => cleaned === prefix.slice(0, -1) || cleaned.startsWith(prefix),
    );
  }
  if (upper === "POST") {
    // Exact match or a true subpath (`prefix/…`). Do not use bare
    // startsWith(prefix): that would allow `tx/submitfoo`.
    return ALLOWED_POST_PREFIXES.some(
      (prefix) => cleaned === prefix || cleaned.startsWith(`${prefix}/`),
    );
  }
  return false;
}

/**
 * Resolve network from explicit env, else from a Blockfrost project id prefix
 * (Mesh convention: first 7 chars for preview/preprod/mainnet).
 */
export function resolveBlockfrostNetwork(
  projectId: string,
  explicit?: string | null,
): CardanoNetwork {
  const fromEnv = (explicit ?? "").trim().toLowerCase();
  if (fromEnv === "preview" || fromEnv === "preprod" || fromEnv === "mainnet") {
    return fromEnv;
  }
  const prefix = projectId.slice(0, 7).toLowerCase();
  if (prefix === "preview" || prefix === "preprod" || prefix === "mainnet") {
    return prefix;
  }
  throw new Error(
    "Cannot resolve Cardano network; set BLOCKFROST_NETWORK or VITE_CARDANO_NETWORK (or use a Blockfrost project id prefixed with preview|preprod|mainnet).",
  );
}

/** Demeter Blockfrost-compatible base URL (key in hostname). */
export function demeterBaseUrl(network: CardanoNetwork, apiKey: string): string {
  return `https://${apiKey}.cardano-${network}.blockfrost-m1.demeter.run/api/v0`;
}

/** Public blockfrost.io base URL (auth via project_id header). */
export function blockfrostBaseUrl(network: CardanoNetwork): string {
  return `https://cardano-${network}.blockfrost.io/api/v0`;
}

/**
 * Prefer DEMETER_API_KEY; fall back to BLOCKFROST_PROJECT_ID.
 * Returns null when neither secret is configured.
 */
export function resolveUpstream(env: ProxyEnv): UpstreamConfig | null {
  const explicit = env.BLOCKFROST_NETWORK ?? env.VITE_CARDANO_NETWORK;
  const demeterKey = (env.DEMETER_API_KEY ?? "").trim();
  if (demeterKey) {
    // Demeter keys have no network prefix; default preprod when unset.
    const network = resolveBlockfrostNetwork(
      "",
      (explicit ?? "").trim() || "preprod",
    );
    return {
      kind: "demeter",
      network,
      secret: demeterKey,
      baseUrl: demeterBaseUrl(network, demeterKey),
      headers: {},
    };
  }

  const projectId = (env.BLOCKFROST_PROJECT_ID ?? "").trim();
  if (projectId) {
    const network = resolveBlockfrostNetwork(projectId, explicit);
    return {
      kind: "blockfrost",
      network,
      secret: projectId,
      baseUrl: blockfrostBaseUrl(network),
      headers: { project_id: projectId },
    };
  }

  return null;
}

export function buildUpstreamUrl(
  baseUrl: string,
  path: string,
  search: string,
): string {
  const cleaned = path.replace(/^\/+/, "");
  const base = `${baseUrl.replace(/\/+$/, "")}/${cleaned}`;
  return search ? `${base}${search}` : base;
}

/** Forward safe headers; inject upstream auth headers; drop client secrets. */
export function buildUpstreamHeaders(
  requestHeaders: Headers,
  extra: Record<string, string> = {},
): Headers {
  const out = new Headers();
  requestHeaders.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || SENSITIVE_HEADER_NAMES.has(lower)) return;
    out.set(key, value);
  });
  for (const [key, value] of Object.entries(extra)) {
    out.set(key, value);
  }
  if (!out.has("accept")) out.set("accept", "application/json");
  return out;
}

/** Copy upstream response headers, never leaking secrets. */
export function buildClientResponseHeaders(
  upstream: Headers,
  secret = "",
): Headers {
  const out = new Headers();
  upstream.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (HOP_BY_HOP.has(lower) || SENSITIVE_HEADER_NAMES.has(lower)) return;
    if (value.toLowerCase().includes("project_id")) return;
    if (secret && value.includes(secret)) return;
    out.set(key, value);
  });
  return out;
}

/**
 * Same-origin CORS: allow only when Origin matches this deployment's origin.
 * Requests with no Origin (same-origin navigations / non-CORS) are allowed.
 */
export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try {
    return new URL(origin).origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export function sameOriginCorsHeaders(request: Request): Headers {
  const headers = new Headers();
  const origin = request.headers.get("Origin");
  if (origin && isSameOriginRequest(request)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    headers.set(
      "Access-Control-Allow-Headers",
      "Content-Type, Accept",
    );
  }
  return headers;
}

/** Ensure error bodies never echo secrets (Demeter key or Blockfrost project id). */
export function sanitizeErrorBody(body: string, secret: string): string {
  if (!secret) return body;
  return body.split(secret).join("[redacted]");
}

export type ProxyEnv = {
  DEMETER_API_KEY?: string;
  BLOCKFROST_PROJECT_ID?: string;
  BLOCKFROST_NETWORK?: string;
  VITE_CARDANO_NETWORK?: string;
  /**
   * Soft per-IP ceiling (anti-abuse). Default 2000 so normal Market/History
   * reloads (shared judge IP) never trip this — pacing is the upstream
   * token-bucket. `0` disables. Isolate-local only.
   */
  PROXY_RATE_LIMIT_PER_MIN?: string;
  /**
   * Outbound pace to Demeter/Blockfrost (req/s per isolate). Default 15
   * (leave headroom under a ~20 r/s upstream key). `0` disables.
   */
  UPSTREAM_RPS?: string;
};

const RATE_LIMIT_WINDOW_MS = 60_000;

/** Prune expired buckets once the map grows past this size. */
export const RATE_LIMIT_PRUNE_THRESHOLD = 10_000;

/**
 * Soft per-IP default — high enough for History (~20 txs × enrichment) plus
 * Market refreshes from a shared judge IP without proxy 429s.
 */
export const DEFAULT_PROXY_RATE_LIMIT_PER_MIN = 2_000;

/** Default outbound pace (req/s) toward Demeter/Blockfrost per isolate. */
export const DEFAULT_UPSTREAM_RPS = 15;

/** Header distinguishing our gates from Demeter/Blockfrost 429s. */
export const KOLATRA_LIMIT_HEADER = "X-Kolatra-Limit";

export type KolatraLimitSource = "proxy" | "upstream";

export type RateLimitBucket = {
  count: number;
  /** Epoch ms when this fixed window ends. */
  resetAt: number;
};

/** Best-effort isolate-local counters — not shared across Pages isolates/regions. */
const defaultRateLimitStore = new Map<string, RateLimitBucket>();

export function resetRateLimitStore(
  store: Map<string, RateLimitBucket> = defaultRateLimitStore,
): void {
  store.clear();
}

/**
 * Drop expired windows when the store exceeds `threshold` keys.
 * Returns how many entries were removed.
 */
export function pruneExpiredRateLimitBuckets(
  store: Map<string, RateLimitBucket>,
  nowMs = Date.now(),
  threshold = RATE_LIMIT_PRUNE_THRESHOLD,
): number {
  if (store.size <= threshold) return 0;
  let removed = 0;
  for (const [key, bucket] of store) {
    if (nowMs >= bucket.resetAt) {
      store.delete(key);
      removed += 1;
    }
  }
  return removed;
}

/** Prefer Cloudflare's connecting IP; fall back to a shared bucket key. */
export function clientIpFromRequest(request: Request): string {
  const cf = request.headers.get("CF-Connecting-IP")?.trim();
  return cf && cf.length > 0 ? cf : "unknown";
}

/**
 * Parse `PROXY_RATE_LIMIT_PER_MIN`. Empty/invalid → default. `0` means off.
 */
export function parseProxyRateLimitPerMin(
  value: string | undefined | null,
  defaultLimit = DEFAULT_PROXY_RATE_LIMIT_PER_MIN,
): number {
  if (value === undefined || value === null || String(value).trim() === "") {
    return defaultLimit;
  }
  const n = Number.parseInt(String(value).trim(), 10);
  if (!Number.isFinite(n) || n < 0) return defaultLimit;
  return n;
}

/** Parse `UPSTREAM_RPS`. Empty/invalid → default 15. `0` means off. */
export function parseUpstreamRps(
  value: string | undefined | null,
  defaultRps = DEFAULT_UPSTREAM_RPS,
): number {
  if (value === undefined || value === null || String(value).trim() === "") {
    return defaultRps;
  }
  const n = Number.parseFloat(String(value).trim());
  if (!Number.isFinite(n) || n < 0) return defaultRps;
  return n;
}

export type UpstreamTokenBucket = {
  tokens: number;
  lastRefillMs: number;
};

const defaultUpstreamBucket: UpstreamTokenBucket = {
  tokens: DEFAULT_UPSTREAM_RPS,
  lastRefillMs: 0,
};

export function resetUpstreamTokenBucket(
  bucket: UpstreamTokenBucket = defaultUpstreamBucket,
  rps = DEFAULT_UPSTREAM_RPS,
): void {
  bucket.tokens = rps;
  bucket.lastRefillMs = 0;
}

export type UpstreamTokenDecision = {
  allowed: boolean;
  /** Suggested wait before retrying when denied (ms). */
  retryAfterMs: number;
  tokens: number;
};

/**
 * Token-bucket pace for outbound upstream calls (isolate-local).
 * `rps === 0` disables. Burst equals `rps` (one second of tokens).
 */
export function consumeUpstreamToken(
  nowMs = Date.now(),
  rps = DEFAULT_UPSTREAM_RPS,
  bucket: UpstreamTokenBucket = defaultUpstreamBucket,
): UpstreamTokenDecision {
  if (rps === 0) {
    return { allowed: true, retryAfterMs: 0, tokens: Number.MAX_SAFE_INTEGER };
  }
  if (bucket.lastRefillMs === 0) {
    bucket.tokens = rps;
    bucket.lastRefillMs = nowMs;
  } else {
    const elapsedSec = Math.max(0, (nowMs - bucket.lastRefillMs) / 1000);
    bucket.tokens = Math.min(rps, bucket.tokens + elapsedSec * rps);
    bucket.lastRefillMs = nowMs;
  }
  if (bucket.tokens >= 1) {
    bucket.tokens -= 1;
    return { allowed: true, retryAfterMs: 0, tokens: bucket.tokens };
  }
  const need = 1 - bucket.tokens;
  const retryAfterMs = Math.max(1, Math.ceil((need / rps) * 1000));
  return { allowed: false, retryAfterMs, tokens: bucket.tokens };
}

/** Build a 429 response tagged as proxy or upstream. */
export function rateLimitResponse(
  source: KolatraLimitSource,
  retryAfterSec: number,
  cors: Headers = new Headers(),
  detail = "",
): Response {
  const headers = new Headers(cors);
  headers.set(KOLATRA_LIMIT_HEADER, source);
  headers.set("Retry-After", String(Math.max(1, retryAfterSec)));
  headers.set("Content-Type", "text/plain; charset=utf-8");
  const body =
    source === "proxy"
      ? `Too Many Requests (proxy)${detail ? `: ${detail}` : ""}`
      : `Too Many Requests (upstream)${detail ? `: ${detail}` : ""}`;
  return new Response(body, { status: 429, headers });
}

export type RateLimitDecision = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: number;
  retryAfterSec: number;
};

/**
 * Fixed-window per-key limiter. `limitPerMin === 0` disables limiting.
 * Store is intentionally in-memory (best-effort; not global across CF).
 */
export function consumeRateLimit(
  key: string,
  limitPerMin: number,
  nowMs = Date.now(),
  store: Map<string, RateLimitBucket> = defaultRateLimitStore,
  windowMs = RATE_LIMIT_WINDOW_MS,
): RateLimitDecision {
  pruneExpiredRateLimitBuckets(store, nowMs);

  if (limitPerMin === 0) {
    return {
      allowed: true,
      limit: 0,
      remaining: Number.MAX_SAFE_INTEGER,
      resetAt: nowMs + windowMs,
      retryAfterSec: 0,
    };
  }

  let bucket = store.get(key);
  if (!bucket || nowMs >= bucket.resetAt) {
    bucket = { count: 0, resetAt: nowMs + windowMs };
    store.set(key, bucket);
  }

  if (bucket.count >= limitPerMin) {
    const retryAfterSec = Math.max(
      1,
      Math.ceil((bucket.resetAt - nowMs) / 1000),
    );
    return {
      allowed: false,
      limit: limitPerMin,
      remaining: 0,
      resetAt: bucket.resetAt,
      retryAfterSec,
    };
  }

  bucket.count += 1;
  return {
    allowed: true,
    limit: limitPerMin,
    remaining: Math.max(0, limitPerMin - bucket.count),
    resetAt: bucket.resetAt,
    retryAfterSec: 0,
  };
}

export type ProxyRequestOptions = {
  fetchImpl?: typeof fetch;
  rateLimitStore?: Map<string, RateLimitBucket>;
  nowMs?: number;
  /** Cloudflare Cache API (`caches.default`) — optional for Vitest. */
  cache?: CacheLike | null;
  /** Schedule background cache.put without blocking the response. */
  waitUntil?: (promise: Promise<unknown>) => void;
  /** Isolate-local upstream pace bucket (injectable for tests). */
  upstreamBucket?: UpstreamTokenBucket;
  /** Sleep helper for brief token waits (injectable for tests). */
  sleep?: (ms: number) => Promise<void>;
};

export async function proxyBlockfrostRequest(
  request: Request,
  pathSegments: string | string[] | undefined,
  env: ProxyEnv,
  fetchImplOrOptions: typeof fetch | ProxyRequestOptions = fetch,
): Promise<Response> {
  const options: ProxyRequestOptions =
    typeof fetchImplOrOptions === "function"
      ? { fetchImpl: fetchImplOrOptions }
      : fetchImplOrOptions;
  const fetchImpl = options.fetchImpl ?? fetch;
  const rateLimitStore = options.rateLimitStore ?? defaultRateLimitStore;
  const nowMs = options.nowMs ?? Date.now();
  const cache = options.cache ?? null;
  const waitUntil = options.waitUntil;
  const upstreamBucket = options.upstreamBucket ?? defaultUpstreamBucket;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));

  if (!isSameOriginRequest(request)) {
    return new Response("Cross-origin requests are not allowed", { status: 403 });
  }

  let upstreamConfig: UpstreamConfig;
  try {
    const resolved = resolveUpstream(env);
    if (!resolved) {
      return new Response(
        "Blockfrost proxy is not configured (set DEMETER_API_KEY or BLOCKFROST_PROJECT_ID)",
        { status: 500 },
      );
    }
    upstreamConfig = resolved;
  } catch (err) {
    return new Response(
      err instanceof Error ? err.message : "Invalid Cardano network",
      { status: 500 },
    );
  }

  const method = request.method.toUpperCase();
  if (method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: sameOriginCorsHeaders(request),
    });
  }

  const path = normalizeProxyPath(pathSegments);
  if (!isPathAllowed(method, path)) {
    return new Response("Path not allowed", { status: 403 });
  }

  const incoming = new URL(request.url);
  const fresh =
    incoming.searchParams.get("fresh") === "1" ||
    request.headers.get("cache-control")?.toLowerCase().includes("no-cache") ===
      true;
  // Normalize cache key without `fresh` so ?fresh=1 still refreshes the shared entry.
  const cacheUrl = new URL(incoming.toString());
  cacheUrl.searchParams.delete("fresh");
  const cacheableGet = method === "GET" || method === "HEAD";
  const cacheKey = cacheableGet
    ? new Request(cacheUrl.toString(), { method: "GET" })
    : null;

  if (cache && cacheKey && !fresh) {
    const hit = await cache.match(cacheKey);
    if (hit) {
      const headers = new Headers(hit.headers);
      sameOriginCorsHeaders(request).forEach((value, key) => {
        headers.set(key, value);
      });
      headers.set("X-Kolatra-Cache", "HIT");
      return new Response(hit.body, {
        status: hit.status,
        statusText: hit.statusText,
        headers,
      });
    }
  }

  const limitPerMin = parseProxyRateLimitPerMin(env.PROXY_RATE_LIMIT_PER_MIN);
  const decision = consumeRateLimit(
    clientIpFromRequest(request),
    limitPerMin,
    nowMs,
    rateLimitStore,
  );
  if (!decision.allowed) {
    return rateLimitResponse(
      "proxy",
      decision.retryAfterSec,
      sameOriginCorsHeaders(request),
      "per-IP",
    );
  }

  // Pace outbound calls (~15 r/s) under a ~20 r/s Demeter key; brief wait then
  // 429 (proxy) if still starved — client History keeps 429 backoff+jitter.
  const upstreamRps = parseUpstreamRps(env.UPSTREAM_RPS);
  let paceNow = nowMs;
  let paced = consumeUpstreamToken(paceNow, upstreamRps, upstreamBucket);
  if (!paced.allowed) {
    const waitMs = Math.min(250, paced.retryAfterMs);
    if (waitMs > 0) {
      await sleep(waitMs);
      paceNow = options.nowMs !== undefined ? paceNow + waitMs : Date.now();
      paced = consumeUpstreamToken(paceNow, upstreamRps, upstreamBucket);
    }
  }
  if (!paced.allowed) {
    return rateLimitResponse(
      "proxy",
      Math.max(1, Math.ceil(paced.retryAfterMs / 1000)),
      sameOriginCorsHeaders(request),
      "upstream-pace",
    );
  }

  const upstreamUrl = buildUpstreamUrl(
    upstreamConfig.baseUrl,
    path,
    incoming.search,
  );
  const upstreamHeaders = buildUpstreamHeaders(
    request.headers,
    upstreamConfig.headers,
  );

  const init: RequestInit = {
    method,
    headers: upstreamHeaders,
    redirect: "manual",
  };
  if (method === "POST") {
    init.body = await request.arrayBuffer();
  }

  const upstream = await fetchImpl(upstreamUrl, init);
  const clientHeaders = buildClientResponseHeaders(
    upstream.headers,
    upstreamConfig.secret,
  );
  sameOriginCorsHeaders(request).forEach((value, key) => {
    clientHeaders.set(key, value);
  });

  if (upstream.status === 429) {
    clientHeaders.set(KOLATRA_LIMIT_HEADER, "upstream");
    if (!clientHeaders.has("Retry-After")) {
      clientHeaders.set("Retry-After", "1");
    }
  }

  if (cacheableGet && upstream.status >= 200 && upstream.status < 300) {
    clientHeaders.set("Cache-Control", cacheControlForGetPath(path));
    clientHeaders.set("X-Kolatra-Cache", "MISS");
  }

  const raw = await upstream.arrayBuffer();
  const contentType = upstream.headers.get("content-type") ?? "";
  let response: Response;
  if (contentType.includes("application/json") || contentType.includes("text/")) {
    const text = new TextDecoder().decode(raw);
    const scrubbed = sanitizeErrorBody(text, upstreamConfig.secret);
    const body =
      upstream.status === 429 && !/\(upstream\)/i.test(scrubbed)
        ? `Too Many Requests (upstream)\n${scrubbed}`
        : scrubbed;
    response = new Response(body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: clientHeaders,
    });
  } else {
    response = new Response(raw, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: clientHeaders,
    });
  }

  if (
    cache &&
    cacheKey &&
    cacheableGet &&
    upstream.status >= 200 &&
    upstream.status < 300
  ) {
    const putPromise = cache.put(cacheKey, response.clone());
    if (waitUntil) {
      waitUntil(putPromise);
    } else {
      await putPromise;
    }
  }

  return response;
}
