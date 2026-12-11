import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GetTestCollateral } from "./GetTestCollateral";

const useAppMock = vi.fn();

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => useAppMock(),
}));

describe("GetTestCollateral", () => {
  beforeEach(() => {
    useAppMock.mockReset();
  });

  it("renders Get test collateral on preprod", () => {
    useAppMock.mockReturnValue({
      config: { network: "preprod" },
      wallet: {},
      provider: {},
      canTransact: true,
    });
    render(<GetTestCollateral />);
    expect(screen.getByTestId("get-test-collateral")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /get test collateral/i }),
    ).toBeEnabled();
    expect(screen.getByText(/Lace recommended/i)).toBeInTheDocument();
    expect(screen.queryByText(/Mesh/i)).toBeNull();
  });

  it("hides on mainnet", () => {
    useAppMock.mockReturnValue({
      config: { network: "mainnet" },
      wallet: {},
      provider: {},
      canTransact: true,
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
    });
    const { container } = render(<GetTestCollateral />);
    expect(container).toBeEmptyDOMElement();
  });
});
