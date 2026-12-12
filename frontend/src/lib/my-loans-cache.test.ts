import { afterEach, describe, expect, it, vi } from "vitest";

import {
  clearMyLoansCacheForTests,
  loadMyLoansCache,
  MY_LOANS_REFRESH_MIN_MS,
  myLoansCacheKey,
  runMyLoansReload,
  saveMyLoansCache,
} from "./my-loans-cache";

describe("my-loans-cache", () => {
  afterEach(() => {
    clearMyLoansCacheForTests();
    vi.useRealTimers();
  });

  it("keys by script address and payment key hash", () => {
    expect(myLoansCacheKey("Addr_A", "PKH")).toBe("addr_a::pkh");
  });

  const emptySnap = {
    myOffers: [],
    asBorrower: [],
    asLender: [],
    tipMs: 1,
  };

  it("dedupes in-flight reloads", async () => {
    const key = "k1";
    let starts = 0;
    const loader = vi.fn(async () => {
      starts += 1;
      await new Promise<void>((r) => setTimeout(r, 30));
      return emptySnap;
    });
    const a = runMyLoansReload(key, false, loader);
    const b = runMyLoansReload(key, false, loader);
    const [ra, rb] = await Promise.all([a, b]);
    expect(starts).toBe(1);
    expect(loader).toHaveBeenCalledTimes(1);
    expect(ra).toBe(rb);
    expect(loadMyLoansCache(key)?.tipMs).toBe(1);
  });

  it("throttles bust refreshes", async () => {
    vi.useFakeTimers();
    const key = "k2";
    const loader = vi.fn(async () => emptySnap);
    const first = runMyLoansReload(key, true, loader);
    await vi.advanceTimersByTimeAsync(0);
    await first;
    const secondPromise = runMyLoansReload(key, true, loader);
    expect(loader).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(MY_LOANS_REFRESH_MIN_MS);
    await secondPromise;
    expect(loader).toHaveBeenCalledTimes(2);
  });

  it("keeps last-good snapshot in memory", () => {
    const key = "k3";
    saveMyLoansCache(key, { ...emptySnap, tipMs: 99, fetchedAt: 1 });
    expect(loadMyLoansCache(key)?.tipMs).toBe(99);
  });
});
