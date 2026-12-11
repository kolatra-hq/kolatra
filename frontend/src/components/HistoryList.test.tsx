import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearHistoryCacheForTests, saveHistoryCache } from "../lib/history-cache";
import { HistoryList } from "./HistoryList";

const getMock = vi.fn();
const useAppMock = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => useAppMock(),
}));

/** Pass-through getter so suite does not wait on real 429 backoff. */
vi.mock("../lib/limited-get", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/limited-get")>();
  return {
    ...actual,
    createLimitedGetter: (get: (path: string) => Promise<unknown>) => get,
  };
});

describe("HistoryList", () => {
  beforeEach(() => {
    clearHistoryCacheForTests();
    getMock.mockReset();
    useAppMock.mockReturnValue({
      config: { network: "preprod" },
      contract: {
        getScripts: () => ({
          address: "addr_test1wz_loan",
          scriptHash: "b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936",
        }),
      },
      provider: { get: getMock },
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows empty state", async () => {
    getMock.mockResolvedValueOnce([]);
    render(<HistoryList />);
    await waitFor(() => {
      expect(screen.getByTestId("history-empty")).toBeInTheDocument();
    });
  });

  it("shows error banner for hard failures", async () => {
    getMock.mockRejectedValueOnce(new Error("proxy down"));
    render(<HistoryList />);
    await waitFor(() => {
      expect(screen.getByTestId("history-error")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("history-error")?.textContent).not.toMatch(
      /429/,
    );
  });

  it("shows subtle notice (not red 429) when rate-limited with cache", async () => {
    saveHistoryCache("b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936", {
      events: [
        {
          type: "Offer",
          txHash: "aa".repeat(32),
          blockTime: 1_700_000_000,
          principal: 5_000_000n,
          rateBps: 1_000n,
          durationMs: 3_600_000n,
          collateral: 8_000_000n,
        },
      ],
      fetchedAt: Date.now(),
      exhausted: true,
    });
    getMock.mockRejectedValue(
      Object.assign(new Error("429 Too Many Requests"), { status: 429 }),
    );
    render(<HistoryList />);
    await waitFor(() => {
      expect(screen.getByTestId("history-notice")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("history-error")).toBeNull();
    expect(screen.getByTestId("history-notice").textContent).not.toMatch(/429/);
    expect(screen.getByTestId("history-table")).toBeInTheDocument();
  });
});
