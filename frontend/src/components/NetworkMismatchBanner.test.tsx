import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NetworkMismatchBanner } from "./NetworkMismatchBanner";
import {
  ERR_WALLET_ON_MAINNET_FOR_PREPROD,
  walletNetworkMismatchMessage,
} from "../lib/wallet";

describe("network-mismatch state", () => {
  it("shows mainnet→preprod copy and blocks guidance", () => {
    const message = walletNetworkMismatchMessage("preprod");
    expect(message).toBe(ERR_WALLET_ON_MAINNET_FOR_PREPROD);
    render(<NetworkMismatchBanner message={message} />);
    expect(screen.getByTestId("network-mismatch")).toHaveTextContent(
      ERR_WALLET_ON_MAINNET_FOR_PREPROD,
    );
    expect(
      screen.getByText(/transaction actions are blocked/i),
    ).toBeInTheDocument();
  });
});
