import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { GetTestAssets } from "./GetTestAssets";

vi.mock("../hooks/useAppContext", () => ({
  useApp: vi.fn(),
}));

import { useApp } from "../hooks/useAppContext";

const mockedUseApp = vi.mocked(useApp);

describe("GetTestAssets", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders Get test assets on preprod", () => {
    mockedUseApp.mockReturnValue({
      config: { network: "preprod" },
      wallet: null,
      provider: null,
      canTransact: false,
      address: null,
      afterSubmit: vi.fn(),
    } as never);
    render(<GetTestAssets />);
    expect(screen.getByTestId("get-test-assets")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /get test assets/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Connect Lace on Preprod to enable Get test assets/i),
    ).toBeInTheDocument();
  });

  it("disables mint when wallet cannot transact", () => {
    mockedUseApp.mockReturnValue({
      config: { network: "preprod" },
      wallet: {},
      provider: {},
      canTransact: false,
      address: "addr_test1…",
      afterSubmit: vi.fn(),
    } as never);
    render(<GetTestAssets />);
    expect(screen.getByTestId("mint-test-assets")).toBeDisabled();
    expect(screen.getByText(/faucet mints 1000/i)).toBeInTheDocument();
  });

  it("hides on mainnet", () => {
    mockedUseApp.mockReturnValue({
      config: { network: "mainnet" },
      wallet: null,
      provider: null,
      canTransact: false,
      address: null,
      afterSubmit: vi.fn(),
    } as never);
    const { container } = render(<GetTestAssets />);
    expect(container).toBeEmptyDOMElement();
  });

  it("hides on preview", () => {
    mockedUseApp.mockReturnValue({
      config: { network: "preview" },
      wallet: null,
      provider: null,
      canTransact: false,
      address: null,
      afterSubmit: vi.fn(),
    } as never);
    const { container } = render(<GetTestAssets />);
    expect(container).toBeEmptyDOMElement();
  });
});
