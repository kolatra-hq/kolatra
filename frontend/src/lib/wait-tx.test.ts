import { afterEach, describe, expect, it, vi } from "vitest";

import { waitUntilTxOnChain } from "./wait-tx";

describe("waitUntilTxOnChain", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns confirmed when provider.get succeeds", async () => {
    const provider = {
      get: vi.fn().mockResolvedValue({ hash: "abc" }),
    };
    await expect(waitUntilTxOnChain(provider, "abc", { maxMs: 1_000 })).resolves.toBe(
      "confirmed",
    );
    expect(provider.get).toHaveBeenCalledWith("txs/abc");
  });

  it("polls through 404 then confirms", async () => {
    vi.useFakeTimers();
    const provider = {
      get: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error("Not Found"), { status: 404 }))
        .mockResolvedValueOnce({ hash: "abc" }),
    };
    const onPoll = vi.fn();
    const pending = waitUntilTxOnChain(provider, "abc", {
      maxMs: 20_000,
      intervalMs: 1_000,
      onPoll,
    });
    await vi.advanceTimersByTimeAsync(1_100);
    await expect(pending).resolves.toBe("confirmed");
    expect(onPoll).toHaveBeenCalled();
  });

  it("returns timeout when never found", async () => {
    vi.useFakeTimers();
    const provider = {
      get: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("Not Found"), { status: 404 })),
    };
    const pending = waitUntilTxOnChain(provider, "abc", {
      maxMs: 3_000,
      intervalMs: 1_000,
    });
    await vi.advanceTimersByTimeAsync(3_500);
    await expect(pending).resolves.toBe("timeout");
  });
});
