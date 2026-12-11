import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { NETWORK_OPTIONS, NetworkSelector } from "./NetworkSelector";

describe("NetworkSelector", () => {
  afterEach(() => cleanup());

  it("shows Cardano Preprod selectable and Mainnet Coming soon (no Midnight)", async () => {
    const user = userEvent.setup();
    render(<NetworkSelector />);

    const trigger = screen.getByTestId("network-pill");
    expect(trigger).toHaveTextContent(/^Preprod/);
    expect(
      trigger.querySelector('img[src="/brand/networks/cardano-mark.svg"]'),
    ).not.toBeNull();

    await user.click(trigger);
    expect(screen.getByTestId("network-selector-menu")).toBeInTheDocument();

    expect(NETWORK_OPTIONS.map((o) => o.id)).toEqual([
      "cardano-preprod",
      "cardano-mainnet",
    ]);
    expect(NETWORK_OPTIONS.filter((o) => o.selectable)).toHaveLength(1);

    const preprod = screen.getByTestId("network-option-cardano-preprod");
    expect(preprod).toBeEnabled();
    expect(preprod).toHaveAttribute("aria-selected", "true");
    expect(preprod).toHaveTextContent(/Cardano Preprod/);

    const mainnet = screen.getByTestId("network-option-cardano-mainnet");
    expect(mainnet).toBeDisabled();
    expect(mainnet).toHaveTextContent(/Coming soon/);

    expect(screen.queryByTestId("network-option-midnight-preprod")).toBeNull();
    expect(screen.queryByTestId("network-option-midnight-mainnet")).toBeNull();

    await user.click(preprod);
    expect(screen.queryByTestId("network-selector-menu")).toBeNull();
  });

  it("closes the menu on Escape", async () => {
    const user = userEvent.setup();
    render(<NetworkSelector />);
    await user.click(screen.getByTestId("network-pill"));
    expect(screen.getByTestId("network-selector-menu")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(screen.queryByTestId("network-selector-menu")).toBeNull();
  });
});
