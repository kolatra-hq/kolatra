import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearClientAggregateMemoForTests } from "../lib/aggregate-api";
import { MarketList } from "./MarketList";

const fetchMock = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => ({
    config: { network: "preprod" },
    contract: {
      getScripts: () => ({ address: "addr_test1_script" }),
    },
    provider: {
      fetchAddressUTxOs: vi.fn().mockResolvedValue([]),
    },
    wallet: null,
    address: null,
    canTransact: false,
    refreshBalance: vi.fn(),
    listRefreshKey: 0,
    optimistic: {
      removedOfferKeys: [],
      pendingLoanKeys: [],
      pending: [],
    },
    afterSubmit: vi.fn(),
  }),
}));

describe("MarketList", () => {
  beforeEach(() => {
    clearClientAggregateMemoForTests();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          offers: [],
          fetchedAt: Date.now(),
          stale: false,
          loanAddress: "addr_test1_script",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows empty market state via one /api/market request", async () => {
    render(<MarketList />);
    expect(screen.getByTestId("market-list")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/no open offers/i)).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toMatch(/\/api\/market/);
  });

  it("shows price per 1000 units and lock-for-full collateral", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          offers: [
            {
              txHash: "aa".repeat(32),
              outputIndex: 0,
              principal: "7500000",
              rateBps: "1000",
              durationMs: "3600000",
              minFill: "1000000",
              priceNum: "1",
              priceDen: "7500",
              collateralPolicy: "dd".repeat(28),
              collateralName: "4b4f4c",
              lovelace: "7500000",
              inlineDatum: null,
            },
          ],
          fetchedAt: Date.now(),
          stale: false,
          loanAddress: "addr_test1_script",
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    render(<MarketList />);
    await waitFor(() => {
      expect(screen.getByTestId("offer-row")).toBeInTheDocument();
    });
    expect(screen.getByTestId("market-price").textContent).toBe(
      "7.50 ₳ / 1000 KOL",
    );
    expect(screen.getByTestId("market-lock-full").textContent).toMatch(
      /1000 KOL/,
    );
  });
});
