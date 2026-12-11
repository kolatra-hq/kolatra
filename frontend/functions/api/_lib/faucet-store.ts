/**
 * Persist last faucet mint timestamps (payment + stake keys).
 * Prefers KV binding `FAUCET_STORE`; falls back to Cache API (24h TTL).
 */

import { FAUCET_COOLDOWN_MS } from "./faucet-eligibility";

export type FaucetKv = {
  get: (key: string) => Promise<string | null>;
  put: (
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ) => Promise<void>;
};

export type FaucetStoreEnv = {
  FAUCET_STORE?: FaucetKv;
};

/** Process-local fallback when KV and Cache API are unavailable (Vite dev). */
const memoryStore = new Map<string, number>();

type CacheLike = {
  match: (request: Request) => Promise<Response | undefined>;
  put: (request: Request, response: Response) => Promise<void>;
};

/** Cloudflare `caches.default` when present (Pages); undefined in Node/Vite. */
export function getCfDefaultCache(): CacheLike | null {
  const g = globalThis as {
    caches?: { default?: CacheLike };
  };
  const cache = g.caches?.default;
  return cache ?? null;
}

function cacheKey(kind: "payment" | "stake", hash: string): string {
  return `https://faucet-store.kolatra.internal/${kind}/${hash}`;
}

function kvKey(kind: "payment" | "stake", hash: string): string {
  return `faucet:mint:${kind}:${hash}`;
}

async function readCache(
  cache: CacheLike | null,
  kind: "payment" | "stake",
  hash: string,
): Promise<number | null> {
  if (!cache) return null;
  const res = await cache.match(new Request(cacheKey(kind, hash)));
  if (!res) return null;
  try {
    const body = (await res.json()) as { mintedAt?: number };
    return typeof body.mintedAt === "number" ? body.mintedAt : null;
  } catch {
    return null;
  }
}

async function writeCache(
  cache: CacheLike | null,
  kind: "payment" | "stake",
  hash: string,
  mintedAt: number,
): Promise<void> {
  if (!cache) return;
  const ttlSec = Math.ceil(FAUCET_COOLDOWN_MS / 1000);
  const res = new Response(JSON.stringify({ mintedAt }), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": `public, max-age=${ttlSec}`,
    },
  });
  await cache.put(new Request(cacheKey(kind, hash)), res);
}

export async function readLastMintMs(
  env: FaucetStoreEnv,
  paymentKeyHash: string,
  stakeKeyHash: string | null,
  cache: CacheLike | null,
): Promise<{ payment: number | null; stake: number | null }> {
  const kv = env.FAUCET_STORE;
  let payment: number | null = null;
  let stake: number | null = null;

  if (kv) {
    const p = await kv.get(kvKey("payment", paymentKeyHash));
    if (p) {
      const n = Number(p);
      if (Number.isFinite(n)) payment = n;
    }
    if (stakeKeyHash) {
      const s = await kv.get(kvKey("stake", stakeKeyHash));
      if (s) {
        const n = Number(s);
        if (Number.isFinite(n)) stake = n;
      }
    }
  } else if (cache) {
    payment = await readCache(cache, "payment", paymentKeyHash);
    if (stakeKeyHash) {
      stake = await readCache(cache, "stake", stakeKeyHash);
    }
  } else {
    payment = memoryStore.get(kvKey("payment", paymentKeyHash)) ?? null;
    if (stakeKeyHash) {
      stake = memoryStore.get(kvKey("stake", stakeKeyHash)) ?? null;
    }
  }

  return { payment, stake };
}

export async function writeLastMintMs(
  env: FaucetStoreEnv,
  paymentKeyHash: string,
  stakeKeyHash: string | null,
  mintedAt: number,
  cache: CacheLike | null,
): Promise<void> {
  const kv = env.FAUCET_STORE;
  const ttlSec = Math.ceil(FAUCET_COOLDOWN_MS / 1000) + 60;

  if (kv) {
    await kv.put(kvKey("payment", paymentKeyHash), String(mintedAt), {
      expirationTtl: ttlSec,
    });
    if (stakeKeyHash) {
      await kv.put(kvKey("stake", stakeKeyHash), String(mintedAt), {
        expirationTtl: ttlSec,
      });
    }
    return;
  }

  if (cache) {
    await writeCache(cache, "payment", paymentKeyHash, mintedAt);
    if (stakeKeyHash) {
      await writeCache(cache, "stake", stakeKeyHash, mintedAt);
    }
    return;
  }

  memoryStore.set(kvKey("payment", paymentKeyHash), mintedAt);
  if (stakeKeyHash) {
    memoryStore.set(kvKey("stake", stakeKeyHash), mintedAt);
  }
}
