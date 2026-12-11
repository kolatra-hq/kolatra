import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GetTestCollateral } from "./GetTestCollateral";

const useAppMock = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => useAppMock(),
}));

describe("GetTestCollateral", () => {
  beforeEach(() => {
    useAppMock.mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders Get test collateral on preprod", () => {
    useAppMock.mockReturnValue({
      config: { network: "preprod" },
      wallet: {},
      provider: {},
      canTransact: true,
      address: "addr_test1…",
      afterSubmit: vi.fn(),
    });
    render(<GetTestCollateral />);
    expect(screen.getByTestId("get-test-collateral")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /get test collateral/i }),
    ).toBeEnabled();
    expect(screen.getByText(/KolatraTestCollateral/i)).toBeInTheDocument();
    expect(screen.queryByText(/Mesh/i)).toBeNull();
  });

  it("hints to connect when disconnected on preprod", () => {
    useAppMock.mockReturnValue({
      config: { network: "preprod" },
      wallet: null,
      provider: {},
      canTransact: false,
      address: null,
      afterSubmit: vi.fn(),
    });
    render(<GetTestCollateral />);
    expect(screen.getByTestId("mint-connect-hint")).toBeInTheDocument();
    expect(screen.getByTestId("mint-test-collateral")).toBeDisabled();
  });

  it("hides on mainnet", () => {
    useAppMock.mockReturnValue({
      config: { network: "mainnet" },
      wallet: {},
      provider: {},
      canTransact: true,
      address: "addr1…",
    });
    const { container } = render(<GetTestCollateral />);
    expect(container).toBeEmptyDOMElement();
  });

  it("hides on preview", () => {
    useAppMock.mockReturnValue({
      config: { network: "preview" },
      wallet: {},
      provider: {},
      canTransact: true,
      address: "addr_test1…",
    });
    const { container } = render(<GetTestCollateral />);
    expect(container).toBeEmptyDOMElement();
  });
});
