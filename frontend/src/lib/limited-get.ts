/**
 * Concurrency-limited getter with 429 exponential backoff + jitter.
 * Used by History (and any Mesh BlockfrostProvider.get wrapper).
 */

export type LimitedGetOptions = {
  /** Max in-flight gets (default 3). */
  concurrency?: number;
  /** Max attempts including the first (default 5). */
  maxAttempts?: number;
  /** Base delay before first retry (ms, default 400). */
  baseDelayMs?: number;
  /** Cap delay (ms, default 8_000). */
  maxDelayMs?: number;
  /** Injected sleep for tests. */
  sleep?: (ms: number) => Promise<void>;
  /** Injected RNG in [0, 1) for jitter. */
  random?: () => number;
};

export function isRateLimitError(err: unknown): boolean {
  if (err == null) return false;
  if (typeof err === "object") {
    const o = err as Record<string, unknown>;
    const status = o.status ?? o.statusCode ?? o.code;
    if (status === 429 || status === "429") return true;
    const msg = String(o.message ?? o.info ?? o);
    if (/\b429\b|too many requests|rate.?limit/i.test(msg)) return true;
  }
  if (typeof err === "string") {
    return /\b429\b|too many requests|rate.?limit/i.test(err);
  }
  return false;
}

export function retryDelayMs(
  attempt: number,
  baseDelayMs: number,
  maxDelayMs: number,
  random: () => number,
): number {
  const exp = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.max(0, attempt - 1));
  const jitter = exp * (0.25 + random() * 0.5);
  return Math.min(maxDelayMs, Math.round(exp * 0.75 + jitter));
}

/**
 * Run `items` through `worker` with at most `concurrency` in flight.
 * Preserves order of results.
 */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const limit = Math.max(1, Math.floor(concurrency));
  const results = new Array<R>(items.length);
  let next = 0;

  async function runOne(): Promise<void> {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await worker(items[i]!, i);
    }
  }

  const runners = Array.from({ length: Math.min(limit, items.length) }, () =>
    runOne(),
  );
  await Promise.all(runners);
  return results;
}

/**
 * Wrap an async getter with a shared concurrency pool and 429 retries.
 */
export function createLimitedGetter(
  get: (path: string) => Promise<unknown>,
  opts: LimitedGetOptions = {},
): (path: string) => Promise<unknown> {
  const concurrency = opts.concurrency ?? 3;
  const maxAttempts = opts.maxAttempts ?? 5;
  const baseDelayMs = opts.baseDelayMs ?? 400;
  const maxDelayMs = opts.maxDelayMs ?? 8_000;
  const sleep =
    opts.sleep ??
    ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = opts.random ?? Math.random;

  let active = 0;
  const queue: Array<() => void> = [];

  const acquire = (): Promise<void> =>
    new Promise((resolve) => {
      const tryStart = () => {
        if (active < concurrency) {
          active += 1;
          resolve();
          return;
        }
        queue.push(tryStart);
      };
      tryStart();
    });

  const release = () => {
    active = Math.max(0, active - 1);
    const next = queue.shift();
    if (next) next();
  };

  return async (path: string): Promise<unknown> => {
    await acquire();
    try {
      let attempt = 1;
      for (;;) {
        try {
          return await get(path);
        } catch (err) {
          if (!isRateLimitError(err) || attempt >= maxAttempts) throw err;
          const delay = retryDelayMs(attempt, baseDelayMs, maxDelayMs, random);
          attempt += 1;
          await sleep(delay);
        }
      }
    } finally {
      release();
    }
  };
}
