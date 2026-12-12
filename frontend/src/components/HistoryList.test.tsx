import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearClientAggregateMemoForTests } from "../lib/aggregate-api";
import {
  HISTORY_CACHE_SCRIPT_HASH,
  clearHistoryCacheForTests,
  saveHistoryCache,
} from "../lib/history-cache";
import { formatHistoryCollateral, HistoryList } from "./HistoryList";

const fetchMock = vi.fn();
const useAppMock = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => useAppMock(),
}));

describe("formatHistoryCollateral", () => {
  it("labels Offer min fill in ADA", () => {
    expect(
      formatHistoryCollateral({
        type: "Offer",
        txHash: "aa",
        blockTime: 1,
        principal: 5_000_000n,
        rateBps: 1_000n,
        durationMs: 3_600_000n,
        collateral: 1_000_000n,
        collateralName: "4b4f4c",
        collateralPolicy: "dd".repeat(28),
      }),
    ).toBe("Min fill 1.00 ₳");
  });

  it("labels Cancelled Offer min_fill in ADA (not native units)", () => {
    expect(
      formatHistoryCollateral({
        type: "Cancelled",
        txHash: "zz",
        blockTime: 1,
        principal: 5_000_000n,
        rateBps: 1_000n,
        durationMs: 3_600_000n,
        collateral: 1_000_000n,
        collateralName: "4b4f4c",
        collateralPolicy: "dd".repeat(28),
      }),
    ).toBe("Min fill 1.00 ₳");
  });

  it("shows native units + asset name for Borrowed/Claimed/Repaid", () => {
    expect(
      formatHistoryCollateral({
        type: "Borrowed",
        txHash: "bb",
        blockTime: 1,
        principal: 5_000_000n,
        rateBps: 1_000n,
        durationMs: 3_600_000n,
        collateral: 667n,
        collateralName: "4b4f4c",
        collateralPolicy: "dd".repeat(28),
      }),
    ).toBe("667 KOL");
    expect(
      formatHistoryCollateral({
        type: "Claimed",
        txHash: "cc",
        blockTime: 1,
        principal: 5_000_000n,
        rateBps: 1_000n,
        durationMs: 3_600_000n,
        collateral: 10n,
        collateralName: "4b4f4c",
        collateralPolicy: null,
      }),
    ).toBe("10 KOL");
  });
});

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
          scriptHash: HISTORY_CACHE_SCRIPT_HASH,
        }),
      },
      provider: { get: vi.fn() },
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows empty state only after empty 200 retries exhaust", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            events: [],
            exhausted: true,
            fetchedAt: Date.now(),
            stale: true,
            loanAddress: "addr_test1wz_loan",
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        ),
      ),
    );
    render(<HistoryList />);
    expect(screen.getByTestId("history-loading")).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.getByTestId("history-empty")).toBeInTheDocument();
      },
      { timeout: 8_000 },
    );
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/api\/history/);
  });

  it("silent-retries on 503 then settles without error/notice banners", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        new Response(JSON.stringify({ error: "proxy down", retry: true }), {
          status: 503,
        }),
      ),
    );
    render(<HistoryList />);
    expect(screen.getByTestId("history-loading")).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.queryByTestId("history-loading")).toBeNull();
      },
      { timeout: 8_000 },
    );
    expect(screen.queryByTestId("history-error")).toBeNull();
    expect(screen.queryByTestId("history-notice")).toBeNull();
    expect(screen.getByTestId("history-empty")).toBeInTheDocument();
    expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
  });

  it("renders KOL units for Borrowed rows", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          events: [
            {
              type: "Borrowed",
              txHash: "aa".repeat(32),
              blockTime: 1_700_000_000,
              principal: "5000000",
              rateBps: "1000",
              durationMs: "3600000",
              collateral: "667",
              collateralName: "4b4f4c",
              collateralPolicy: "dd".repeat(28),
            },
          ],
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
      expect(screen.getByTestId("history-table")).toBeInTheDocument();
    });
    expect(screen.getByTestId("history-collateral").textContent).toBe(
      "667 KOL",
    );
  });

  it("renders Min fill ADA for Cancelled rows (not lovelace as KOL)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          events: [
            {
              type: "Cancelled",
              txHash: "bb".repeat(32),
              blockTime: 1_700_000_100,
              principal: "5000000",
              rateBps: "1000",
              durationMs: "3600000",
              collateral: "1000000",
              collateralName: "4b4f4c",
              collateralPolicy: "dd".repeat(28),
            },
          ],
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
      expect(screen.getByTestId("history-table")).toBeInTheDocument();
    });
    expect(screen.getByTestId("history-type-Cancelled")).toBeInTheDocument();
    expect(screen.getByTestId("history-collateral").textContent).toBe(
      "Min fill 1.00 ₳",
    );
  });

  it("keeps cached rows silently when rate-limited (no error banner)", async () => {
    saveHistoryCache(HISTORY_CACHE_SCRIPT_HASH, {
      events: [
        {
          type: "Offer",
          txHash: "aa".repeat(32),
          blockTime: 1_700_000_000,
          principal: 5_000_000n,
          rateBps: 1_000n,
          durationMs: 3_600_000n,
          collateral: 8_000_000n,
          collateralName: "4b4f4c",
          collateralPolicy: "dd".repeat(28),
        },
      ],
      fetchedAt: Date.now(),
      exhausted: true,
    });
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "busy" }), { status: 429 }),
    );
    render(<HistoryList />);
    expect(screen.getByTestId("history-table")).toBeInTheDocument();
    await waitFor(
      () => {
        expect(screen.queryByTestId("history-loading")).toBeNull();
      },
      { timeout: 8_000 },
    );
    expect(screen.queryByTestId("history-error")).toBeNull();
    expect(screen.queryByTestId("history-notice")).toBeNull();
    expect(screen.getByTestId("history-table")).toBeInTheDocument();
    expect(screen.getByTestId("history-collateral").textContent).toMatch(
      /Min fill/,
    );
  });

  it(
    "does not finalize on empty 200 when cache already has rows (stale-empty)",
    async () => {
      saveHistoryCache(HISTORY_CACHE_SCRIPT_HASH, {
        events: [
          {
            type: "Claimed",
            txHash: "cc".repeat(32),
            blockTime: 1_700_000_200,
            principal: 5_000_000n,
            rateBps: 1_000n,
            durationMs: 3_600_000n,
            collateral: 1n,
            collateralName: "4b4f4c",
            collateralPolicy: "dd".repeat(28),
          },
        ],
        fetchedAt: Date.now(),
        exhausted: true,
      });
      // Every fresh fetch returns empty 200 (degraded EMPTY / poisoned HIT).
      // New Response each call — body streams are single-use.
      fetchMock.mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              events: [],
              exhausted: true,
              fetchedAt: Date.now(),
              stale: true,
              loanAddress: "addr_test1wz_loan",
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        ),
      );
      render(<HistoryList active />);
      expect(screen.getByTestId("history-table")).toBeInTheDocument();
      await waitFor(
        () => {
          expect(screen.getByTestId("history-notice")).toBeInTheDocument();
          expect(
            screen.getByRole("button", { name: "Refresh" }),
          ).not.toBeDisabled();
        },
        { timeout: 8_000 },
      );
      // Must keep cached rows — never show empty as final over good cache.
      expect(screen.queryByTestId("history-empty")).toBeNull();
      expect(screen.getByTestId("history-table")).toBeInTheDocument();
      expect(screen.getByTestId("history-type-Claimed")).toBeInTheDocument();
      expect(fetchMock.mock.calls.length).toBeGreaterThan(1);
    },
    12_000,
  );

  it(
    "Refresh shows rows after a prior empty response (no stale empty cache)",
    async () => {
      const emptyBody = {
        events: [],
        exhausted: true,
        fetchedAt: Date.now(),
        stale: true,
        loanAddress: "addr_test1wz_loan",
      };
      const claimedBody = {
        events: [
          {
            type: "Claimed",
            txHash: "cc".repeat(32),
            blockTime: 1_700_000_200,
            principal: "5000000",
            rateBps: "1000",
            durationMs: "3600000",
            collateral: "1",
            collateralName: "4b4f4c",
            collateralPolicy: "dd".repeat(28),
          },
        ],
        exhausted: true,
        fetchedAt: Date.now(),
        stale: false,
        loanAddress: "addr_test1wz_loan",
      };
      let fetchCount = 0;
      // First three fresh fetches empty; fourth returns Claimed within the same load.
      fetchMock.mockImplementation(() => {
        fetchCount += 1;
        const body = fetchCount <= 3 ? emptyBody : claimedBody;
        return Promise.resolve(
          new Response(JSON.stringify(body), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        );
      });

      render(<HistoryList active />);
      await waitFor(
        () => {
          expect(screen.getByTestId("history-table")).toBeInTheDocument();
        },
        { timeout: 8_000 },
      );
      expect(screen.getByTestId("history-type-Claimed")).toBeInTheDocument();

      // Empty must not poison sessionStorage / memory cache.
      saveHistoryCache(HISTORY_CACHE_SCRIPT_HASH, {
        events: [],
        fetchedAt: Date.now(),
        exhausted: true,
      });

      screen.getByRole("button", { name: "Refresh" }).click();
      await waitFor(() => {
        expect(screen.getByTestId("history-table")).toBeInTheDocument();
      });
      expect(screen.getByTestId("history-type-Claimed")).toBeInTheDocument();
      expect(String(fetchMock.mock.calls.at(-1)?.[0])).toMatch(/fresh=1/);
      const lastInit = fetchMock.mock.calls.at(-1)?.[1] as
        | RequestInit
        | undefined;
      expect(lastInit?.cache).toBe("no-store");
    },
    12_000,
  );

  it("refetches with fresh=1 when becoming active (History tab entry)", async () => {
    fetchMock.mockResolvedValue(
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
    const { rerender } = render(<HistoryList active={false} />);
    expect(fetchMock).not.toHaveBeenCalled();
    rerender(<HistoryList active />);
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalled();
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/fresh=1/);
  });
});
