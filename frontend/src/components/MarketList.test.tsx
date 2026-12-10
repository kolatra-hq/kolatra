import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { MarketList } from "./MarketList";

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => ({
    contract: {
      getScripts: () => ({ address: "addr_test1_script" }),
    },
    provider: {
      fetchAddressUTxOs: vi.fn().mockResolvedValue([]),
    },
    wallet: null,
    address: null,
    canTransact: false,
  }),
}));

describe("MarketList", () => {
  it("shows empty market state", async () => {
    render(<MarketList />);
    expect(screen.getByTestId("market-list")).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByText(/no open offers/i)).toBeInTheDocument();
    });
  });
});
