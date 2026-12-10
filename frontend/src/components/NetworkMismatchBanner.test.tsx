import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { NetworkMismatchBanner } from "./NetworkMismatchBanner";
import { walletNetworkMismatchMessage } from "../lib/wallet";

describe("network-mismatch state", () => {
  it("shows Switch your wallet to Preprod and blocks guidance", () => {
    const message = walletNetworkMismatchMessage("preprod");
    render(<NetworkMismatchBanner message={message} />);
    expect(screen.getByTestId("network-mismatch")).toHaveTextContent(
      "Switch your wallet to Preprod",
    );
    expect(
      screen.getByText(/transaction actions are blocked/i),
    ).toBeInTheDocument();
  });
});
