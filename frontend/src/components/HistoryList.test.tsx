import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearClientAggregateMemoForTests } from "../lib/aggregate-api";
import { clearHistoryCacheForTests, saveHistoryCache } from "../lib/history-cache";
import { HistoryList } from "./HistoryList";

const fetchMock = vi.fn();
const useAppMock = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => useAppMock(),
}));

describe("HistoryList", () => {
  beforeEach(() => {
    clearHistoryCacheForTests();
    clearClientAggregateMemoForTests();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    useAppMock.mockReturnValue({
      config: { network: "preprod" },
      contract: {
        getScripts: () => ({
          address: "addr_test1wz_loan",
          scriptHash: "b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936",
        }),
      },
      provider: { get: vi.fn() },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows empty state", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          events: [],
          exhausted: true,
          fetchedAt: Date.now(),
          stale: false,
          loanAddress: "addr_test1wz_loan",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    render(<HistoryList />);
    await waitFor(() => {
      expect(screen.getByTestId("history-empty")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/api\/history/);
  });

  it("shows error banner for hard failures", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "proxy down" }), { status: 502 }),
    );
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
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "busy" }), { status: 429 }),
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
