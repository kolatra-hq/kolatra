import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PREPROD_DEPLOYMENT } from "../lib/preprod-deployment";
import { GetTestAssets } from "./GetTestAssets";

vi.mock("../hooks/useAppContext", () => ({
  useApp: vi.fn(),
}));

import { useApp } from "../hooks/useAppContext";

const mockedUseApp = vi.mocked(useApp);
const LAST_POLICY_KEY = "kolatra.preprodTestAssetsPolicy";

describe("GetTestAssets", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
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

  it("shows the canonical faucet policy, never a stale localStorage id", () => {
    localStorage.setItem(LAST_POLICY_KEY, "def68337867c" + "aa".repeat(22));
    mockedUseApp.mockReturnValue({
      config: { network: "preprod" },
      wallet: null,
      provider: null,
      canTransact: false,
      address: null,
      afterSubmit: vi.fn(),
    } as never);
    render(<GetTestAssets />);
    const hint = screen.getByTestId("mint-policy-hint");
    expect(hint.textContent).toMatch(/Test assets policy:/);
    expect(hint.textContent).toContain(
      PREPROD_DEPLOYMENT.testAssets.policyId.slice(0, 12),
    );
    expect(hint.textContent).not.toMatch(/def68337867c/);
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
