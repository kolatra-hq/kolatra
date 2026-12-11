import type { IFetcher } from "@meshsdk/core";
import { describe, expect, it, vi } from "vitest";

import { assertBorrowNotPaused } from "./settings-pause";
import { ERR_BORROW_PAUSED } from "./wallet-errors";

vi.mock("kolatra-off-chain", () => ({
  findSettingsUtxo: vi.fn(),
  decodeSettings: vi.fn(),
}));

import { decodeSettings, findSettingsUtxo } from "kolatra-off-chain";

const settings = {
  policyId: "a".repeat(56),
  tokenName: "73657474696e6773",
  address: "addr_test1_settings",
};

const stubFetcher = { fetchAddressUTxOs: vi.fn() } as unknown as IFetcher;

describe("assertBorrowNotPaused", () => {
  it("throws when Settings pause_protocol is true", async () => {
    vi.mocked(findSettingsUtxo).mockResolvedValue({
      input: { txHash: "aa".repeat(32), outputIndex: 0 },
      output: {
        address: settings.address,
        amount: [],
        plutusData: "cbor",
      },
    } as never);
    vi.mocked(decodeSettings).mockReturnValue({
      state: { paused: true, pending: null },
      datum: {} as never,
    });

    await expect(assertBorrowNotPaused(stubFetcher, settings)).rejects.toThrow(
      ERR_BORROW_PAUSED,
    );
  });

  it("resolves when Borrow is not paused", async () => {
    vi.mocked(findSettingsUtxo).mockResolvedValue({
      input: { txHash: "aa".repeat(32), outputIndex: 0 },
      output: {
        address: settings.address,
        amount: [],
        plutusData: "cbor",
      },
    } as never);
    vi.mocked(decodeSettings).mockReturnValue({
      state: { paused: false, pending: null },
      datum: {} as never,
    });

    await expect(
      assertBorrowNotPaused(stubFetcher, settings),
    ).resolves.toBeUndefined();
  });
});
