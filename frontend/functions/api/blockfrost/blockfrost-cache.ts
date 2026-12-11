/**
 * Shared Blockfrost GET cache policy for Cloudflare Cache API and local Vite
 * in-memory LRU. Keep TTL rules identical across environments.
 */

/** Long TTL for content-addressed / immutable Blockfrost GETs (seconds). */
export const CACHE_TTL_IMMUTABLE_SEC = 86_400;

/** Short TTL for address/utxo/list-style GETs (seconds). */
export const CACHE_TTL_LIST_SEC = 20;

/**
 * Classify GET path for Cache API / Cache-Control / local LRU.
 */
export function cacheTtlSecondsForGetPath(path: string): number {
  const cleaned = path.replace(/^\/+/, "").toLowerCase();
  // Content-addressed tx / datum / script blobs — immutable once confirmed.
  if (/^txs\/[0-9a-f]{64}(\/|$)/.test(cleaned)) return CACHE_TTL_IMMUTABLE_SEC;
  if (/^scripts\/datum\/[0-9a-f]+/.test(cleaned)) return CACHE_TTL_IMMUTABLE_SEC;
  if (/^scripts\/[0-9a-f]{56,64}$/.test(cleaned)) return CACHE_TTL_IMMUTABLE_SEC;
  if (/^blocks\/[0-9a-f]{64}/.test(cleaned)) return CACHE_TTL_IMMUTABLE_SEC;
  // Address / account / asset listings change frequently (~15–20s).
  if (
    cleaned.startsWith("addresses/") ||
    cleaned.startsWith("accounts/") ||
    cleaned.startsWith("assets/") ||
    cleaned.startsWith("epochs/") ||
    cleaned === "blocks/latest" ||
    cleaned.startsWith("blocks/latest/") ||
    cleaned.startsWith("network/") ||
    cleaned.startsWith("pools/") ||
    cleaned.startsWith("metadata/") ||
    cleaned.startsWith("genesis/")
  ) {
    return CACHE_TTL_LIST_SEC;
  }
  return CACHE_TTL_LIST_SEC;
}

/** Cache-Control value matching CF Pages Function responses. */
export function cacheControlForGetPath(path: string): string {
  const ttl = cacheTtlSecondsForGetPath(path);
  return `public, max-age=${ttl}${ttl >= CACHE_TTL_IMMUTABLE_SEC ? ", immutable" : ""}`;
}

export type CacheLike = {
  match: (request: Request) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
};

type LruEntry = {
  status: number;
  statusText: string;
  headers: Array<[string, string]>;
  body: ArrayBuffer;
  expiresAt: number;
};

export type InMemoryLruTtlCacheOptions = {
  /** Max stored entries (default 500). */
  maxEntries?: number;
  /** Clock for tests. */
  nowMs?: () => number;
};

/**
 * In-memory LRU + TTL cache with a Cache API–compatible surface.
 * Used by local Vite `/api/blockfrost` to mirror CF Cache API TTLs.
 */
export class InMemoryLruTtlCache implements CacheLike {
  private readonly store = new Map<string, LruEntry>();
  private readonly maxEntries: number;
  private readonly nowMs: () => number;

  constructor(opts: InMemoryLruTtlCacheOptions = {}) {
    this.maxEntries = Math.max(1, opts.maxEntries ?? 500);
    this.nowMs = opts.nowMs ?? (() => Date.now());
  }

  static cacheKey(request: Request): string {
    const url = new URL(request.url);
    return `${url.pathname}${url.search}`;
  }

  get size(): number {
    return this.store.size;
  }

  clear(): void {
    this.store.clear();
  }

  async match(request: Request): Promise<Response | undefined> {
    const key = InMemoryLruTtlCache.cacheKey(request);
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (this.nowMs() >= entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }
    // Refresh LRU order.
    this.store.delete(key);
    this.store.set(key, entry);
    return new Response(entry.body.slice(0), {
      status: entry.status,
      statusText: entry.statusText,
      headers: new Headers(entry.headers),
    });
  }

  async put(request: Request, response: Response): Promise<void> {
    if (response.status < 200 || response.status >= 300) return;
    const key = InMemoryLruTtlCache.cacheKey(request);
    const path = new URL(request.url).pathname.replace(
      /^\/api\/blockfrost\/?/i,
      "",
    );
    const ttlSec = cacheTtlSecondsForGetPath(path);
    const body = await response.arrayBuffer();
    const headers: Array<[string, string]> = [];
    response.headers.forEach((value, name) => {
      headers.push([name, value]);
    });
    // Ensure Cache-Control is present even if caller forgot.
    if (!response.headers.has("Cache-Control")) {
      headers.push(["Cache-Control", cacheControlForGetPath(path)]);
    }
    this.store.delete(key);
    this.store.set(key, {
      status: response.status,
      statusText: response.statusText,
      headers,
      body,
      expiresAt: this.nowMs() + ttlSec * 1000,
    });
    while (this.store.size > this.maxEntries) {
      const oldest = this.store.keys().next().value;
      if (oldest === undefined) break;
      this.store.delete(oldest);
    }
  }
}
