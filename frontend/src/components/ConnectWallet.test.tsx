import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { ConnectWallet } from "./ConnectWallet";

const connect = vi.fn();
const disconnect = vi.fn();
const refreshWallets = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => mockState,
}));

let mockState: Record<string, unknown>;

describe("ConnectWallet", () => {
  it("lists Lace first with Recommended, then connects", async () => {
    const user = userEvent.setup();
    mockState = {
      wallets: [
        { id: "lace", name: "Lace", icon: "", recommended: true },
        { id: "eternl", name: "Eternl", icon: "", recommended: true },
        { id: "nami", name: "Nami", icon: "", recommended: false },
      ],
      wallet: null,
      address: null,
      balanceLovelace: null,
      connecting: false,
      connectError: null,
      connect,
      disconnect,
      refreshWallets,
      clearConnectError: vi.fn(),
    };
    render(<ConnectWallet />);
    expect(screen.getByText("Connect wallet")).toBeInTheDocument();
    const items = screen.getAllByRole("button");
    expect(items[0]).toHaveTextContent(/lace/i);
    expect(items[0]).toHaveTextContent(/recommended/i);
    expect(items[1]).toHaveTextContent(/eternl/i);
    await user.click(screen.getByRole("button", { name: /lace/i }));
    expect(connect).toHaveBeenCalledWith("lace");
  });

  it("shows connected address and disconnect", async () => {
    const user = userEvent.setup();
    mockState = {
      wallets: [],
      wallet: {},
      address: "addr_test1qqabcdefghijklmnopqrstuvwxyz0123456789",
      balanceLovelace: "5000000",
      connecting: false,
      connectError: null,
      connect,
      disconnect,
      refreshWallets,
      clearConnectError: vi.fn(),
    };
    render(<ConnectWallet />);
    expect(screen.getByTestId("wallet-connected")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /disconnect/i }));
    expect(disconnect).toHaveBeenCalled();
  });
});
