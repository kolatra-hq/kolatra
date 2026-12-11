import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";

import { NETWORK_OPTIONS, NetworkSelector } from "./NetworkSelector";

describe("NetworkSelector", () => {
  afterEach(() => cleanup());

  it("shows Cardano Preprod on the trigger and only that option is selectable", async () => {
    const user = userEvent.setup();
    render(<NetworkSelector />);

    const trigger = screen.getByTestId("network-pill");
    expect(trigger).toHaveTextContent(/^Preprod/);
    expect(
      trigger.querySelector('img[src="/brand/networks/cardano-mark.svg"]'),
    ).not.toBeNull();

    await user.click(trigger);
    expect(screen.getByTestId("network-selector-menu")).toBeInTheDocument();

    const selectable = NETWORK_OPTIONS.filter((o) => o.selectable);
    expect(selectable).toHaveLength(1);
    expect(selectable[0]?.id).toBe("cardano-preprod");

    const preprod = screen.getByTestId("network-option-cardano-preprod");
    expect(preprod).toBeEnabled();
    expect(preprod).toHaveAttribute("aria-selected", "true");
    expect(preprod).toHaveTextContent(/Cardano Preprod/);

    for (const id of [
      "cardano-mainnet",
      "midnight-preprod",
      "midnight-mainnet",
    ] as const) {
      const row = screen.getByTestId(`network-option-${id}`);
      expect(row).toBeDisabled();
      expect(row).toHaveAttribute("aria-disabled", "true");
      expect(row).toHaveTextContent(/Coming soon/);
    }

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
