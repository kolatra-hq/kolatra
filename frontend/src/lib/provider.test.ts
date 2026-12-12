import { describe, expect, it, vi } from "vitest";

import { hardenBlockfrostProvider } from "./provider";

const HASH = "d".repeat(64);

describe("hardenBlockfrostProvider", () => {
  it("rewrites get(txs/hash:index) to txs/hash/utxos", async () => {
    const get = vi.fn().mockResolvedValue({ outputs: [] });
    const fetchUTxOs = vi.fn().mockResolvedValue([]);
    const provider = hardenBlockfrostProvider({
      get,
      fetchUTxOs,
    } as never);

    await provider.get(`txs/${HASH}:0`);
    expect(get).toHaveBeenCalledWith(`txs/${HASH}/utxos`);
    expect(get).not.toHaveBeenCalledWith(`txs/${HASH}:0`);
  });

  it("splits fetchUTxOs(hash:index) before the upstream call", async () => {
    const get = vi.fn();
    const fetchUTxOs = vi.fn().mockResolvedValue([]);
    const provider = hardenBlockfrostProvider({
      get,
      fetchUTxOs,
    } as never);

    await provider.fetchUTxOs(`${HASH}:0`);
    expect(fetchUTxOs).toHaveBeenCalledWith(HASH, 0);
  });
});
