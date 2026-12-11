/**
 * Poll Blockfrost-compatible provider until a tx is on-chain (or timeout).
 */

export type WaitTxProvider = {
  get: (path: string) => Promise<unknown>;
};

export type WaitTxResult = "confirmed" | "timeout" | "aborted";

const DEFAULT_MAX_MS = 120_000;
const DEFAULT_INTERVAL_MS = 4_000;

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const id = window.setTimeout(resolve, ms);
    const onAbort = () => {
      window.clearTimeout(id);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Poll `txs/{hash}` until HTTP success or maxMs (~2 min).
 * Missing tx (404) continues; other errors soft-retry.
 */
export async function waitUntilTxOnChain(
  provider: WaitTxProvider,
  txHash: string,
  opts?: {
    maxMs?: number;
    intervalMs?: number;
    signal?: AbortSignal;
    onPoll?: () => void | Promise<void>;
  },
): Promise<WaitTxResult> {
  const maxMs = opts?.maxMs ?? DEFAULT_MAX_MS;
  const intervalMs = opts?.intervalMs ?? DEFAULT_INTERVAL_MS;
  const started = Date.now();
  const path = `txs/${txHash}`;

  while (Date.now() - started < maxMs) {
    if (opts?.signal?.aborted) return "aborted";
    try {
      await provider.get(path);
      return "confirmed";
    } catch (err) {
      const status =
        err && typeof err === "object" && "status" in err
          ? Number((err as { status?: number }).status)
          : NaN;
      const msg = err instanceof Error ? err.message : String(err);
      const missing =
        status === 404 ||
        /not\s*found/i.test(msg) ||
        /\b404\b/.test(msg);
      if (!missing && status >= 500) {
        // soft retry
      }
    }
    if (opts?.onPoll) {
      try {
        await opts.onPoll();
      } catch {
        // ignore refresh errors during poll
      }
    }
    try {
      await sleep(intervalMs, opts?.signal);
    } catch {
      return "aborted";
    }
  }
  return "timeout";
}
