import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const tip = 1_700_050_000_000;
const fetchLoanUtxos = vi.fn();
const appState = {
  keyHash: "lenderpkh",
};

vi.mock("../hooks/useAppContext", () => ({
  useApp: () => ({
    config: { network: "preprod" },
    contract: {
      getScripts: () => ({ address: "addr_test1_script" }),
      repay: vi.fn(),
      claim: vi.fn(),
      cancel: vi.fn(),
    },
    provider: {
      fetchAddressUTxOs: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue({ time: tip / 1000 }),
    },
    wallet: {},
    get keyHash() {
      return appState.keyHash;
    },
    canTransact: true,
  }),
}));

vi.mock("../lib/loans", async () => {
  const actual = await vi.importActual<typeof import("../lib/loans")>(
    "../lib/loans",
  );
  return {
    ...actual,
    fetchLoanUtxos: (...args: unknown[]) => fetchLoanUtxos(...args),
  };
});

import { MyLoans } from "./MyLoans";

const activeLoan = {
  utxo: {
    input: { txHash: "bb".repeat(32), outputIndex: 1 },
    output: {
      address: "addr_test1_script",
      amount: [{ unit: "lovelace", quantity: "13000000" }],
      plutusData: "d",
    },
  },
  lovelace: 13_000_000n,
  datum: {
    kind: "Active" as const,
    lender: "lenderpkh",
    borrower: "borrowerpkh",
    principal: 5_000_000n,
    rateBps: 1_000n,
    startTime: tip - 3_600_000,
    deadline: tip + 86_400_000,
    collateral: 8_000_000n,
  },
};

const openOffer = {
  utxo: {
    input: { txHash: "aa".repeat(32), outputIndex: 0 },
    output: {
      address: "addr_test1_script",
      amount: [{ unit: "lovelace", quantity: "5000000" }],
      plutusData: "d",
    },
  },
  lovelace: 5_000_000n,
  datum: {
    kind: "Offer" as const,
    lender: "lenderpkh",
    principal: 5_000_000n,
    rateBps: 1_000n,
    durationMs: 86_400_000n,
    minCollateral: 8_000_000n,
  },
};

describe("MyLoans", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    appState.keyHash = "lenderpkh";
    fetchLoanUtxos.mockResolvedValue([openOffer, activeLoan]);
  });

  it("shows open and active state badges for the connected lender", async () => {
    render(<MyLoans />);
    await waitFor(() => {
      expect(screen.getByTestId("loan-state-open")).toBeInTheDocument();
      expect(screen.getByTestId("loan-state-active")).toBeInTheDocument();
    });
  });

  it("reviews before cancel sign", async () => {
    const user = userEvent.setup();
    render(<MyLoans />);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /cancel/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    expect(screen.getByTestId("loan-confirm")).toBeInTheDocument();
    expect(screen.getByText(/review before signing/i)).toBeInTheDocument();
  });

  it("shows interest and deadline before repay sign", async () => {
    const user = userEvent.setup();
    appState.keyHash = "borrowerpkh";
    fetchLoanUtxos.mockResolvedValue([activeLoan]);
    render(<MyLoans />);
    const panel = await screen.findByTestId("my-loans");
    const loan = await within(panel).findByTestId("borrower-loan");
    await user.click(within(loan).getByRole("button", { name: /^repay$/i }));
    const confirm = within(panel).getByTestId("loan-confirm");
    expect(confirm).toHaveTextContent(/interest/i);
    expect(confirm).toHaveTextContent(/deadline/i);
    expect(confirm).toHaveTextContent(/sign in wallet/i);
  });
});

