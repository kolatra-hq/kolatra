import { describe, expect, it, vi } from "vitest";

import {
  createLimitedGetter,
  isRateLimitError,
  mapWithConcurrency,
  retryDelayMs,
} from "./limited-get";

describe("isRateLimitError", () => {
  it("detects 429 shapes", () => {
    expect(isRateLimitError({ status: 429 })).toBe(true);
    expect(isRateLimitError({ statusCode: 429 })).toBe(true);
    expect(isRateLimitError(new Error("429 Too Many Requests"))).toBe(true);
    expect(isRateLimitError("rate limit exceeded")).toBe(true);
    expect(isRateLimitError(new Error("proxy down"))).toBe(false);
  });
});

describe("retryDelayMs", () => {
  it("grows with attempt and stays capped", () => {
    const fixed = () => 0.5;
    const d1 = retryDelayMs(1, 400, 8_000, fixed);
    const d2 = retryDelayMs(2, 400, 8_000, fixed);
    const d8 = retryDelayMs(8, 400, 8_000, fixed);
    expect(d2).toBeGreaterThan(d1);
    expect(d8).toBeLessThanOrEqual(8_000);
  });
});

describe("mapWithConcurrency", () => {
  it("limits in-flight work and preserves order", async () => {
    let active = 0;
    let peak = 0;
    const items = [1, 2, 3, 4, 5, 6];
    const out = await mapWithConcurrency(items, 3, async (n) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 20));
      active -= 1;
      return n * 10;
    });
    expect(out).toEqual([10, 20, 30, 40, 50, 60]);
    expect(peak).toBeLessThanOrEqual(3);
  });
});

describe("createLimitedGetter", () => {
  it("retries 429 with backoff then succeeds", async () => {
    const sleeps: number[] = [];
    const get = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error("429"), { status: 429 }))
      .mockRejectedValueOnce(Object.assign(new Error("429"), { status: 429 }))
      .mockResolvedValueOnce({ ok: true });

    const limited = createLimitedGetter(get, {
      concurrency: 2,
      maxAttempts: 5,
      baseDelayMs: 100,
      maxDelayMs: 1_000,
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      random: () => 0.5,
    });

    await expect(limited("txs/abc/utxos")).resolves.toEqual({ ok: true });
    expect(get).toHaveBeenCalledTimes(3);
    expect(sleeps.length).toBe(2);
    expect(sleeps[0]).toBeGreaterThan(0);
  });

  it("caps concurrency across parallel callers", async () => {
    let active = 0;
    let peak = 0;
    const get = vi.fn(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 30));
      active -= 1;
      return 1;
    });
    const limited = createLimitedGetter(get, { concurrency: 3 });
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => limited(`path/${i}`)),
    );
    expect(peak).toBeLessThanOrEqual(3);
    expect(get).toHaveBeenCalledTimes(8);
  });

  it("does not retry non-429 errors", async () => {
    const get = vi.fn().mockRejectedValue(new Error("proxy down"));
    const limited = createLimitedGetter(get, {
      maxAttempts: 5,
      sleep: async () => undefined,
    });
    await expect(limited("x")).rejects.toThrow(/proxy down/);
    expect(get).toHaveBeenCalledTimes(1);
  });
});
