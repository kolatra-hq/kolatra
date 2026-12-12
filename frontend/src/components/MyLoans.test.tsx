import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { clearMyLoansCacheForTests } from "../lib/my-loans-cache";

const tip = 1_700_050_000_000;
const fetchLoanUtxos = vi.fn();
const appState: {
  keyHash: string;
  optimistic: {
    removedOfferKeys: string[];
    pendingLoanKeys: string[];
    pending: Array<{ txHash: string; kind: string; startedAt: number }>;
  };
} = {
  keyHash: "lenderpkh",
  optimistic: {
    removedOfferKeys: [],
    pendingLoanKeys: [],
    pending: [],
  },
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
    refreshBalance: vi.fn(),
    listRefreshKey: 0,
    get optimistic() {
      return appState.optimistic;
    },
    afterSubmit: vi.fn(),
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
    collateral: {
      policyId: "dd".repeat(28),
      assetName: "4b4f4c",
    },
    collateralQty: 10n,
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
    principalTotal: 5_000_000n,
    rateBps: 1_000n,
    durationMs: 86_400_000n,
    collateral: {
      policyId: "dd".repeat(28),
      assetName: "4b4f4c",
    },
    priceNum: 2n,
    priceDen: 1_000_000n,
    minFill: 5_000_000n,
  },
};

describe("MyLoans", () => {
  afterEach(() => {
    cleanup();
    clearMyLoansCacheForTests();
  });

  beforeEach(() => {
    clearMyLoansCacheForTests();
    appState.keyHash = "lenderpkh";
    appState.optimistic = {
      removedOfferKeys: [],
      pendingLoanKeys: [],
      pending: [],
    };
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

  it("shows owed now + interest at deadline for borrower loans", async () => {
    appState.keyHash = "borrowerpkh";
    fetchLoanUtxos.mockResolvedValue([activeLoan]);
    render(<MyLoans />);
    const loan = await screen.findByTestId("borrower-loan");
    expect(within(loan).getByTestId("borrower-owed-now")).toHaveTextContent(
      /Owed now ≈/,
    );
    expect(
      within(loan).getByTestId("borrower-interest-deadline"),
    ).toHaveTextContent(/Interest at deadline ≈.*full term/i);
  });

  it("shows decoded collateral name on borrower and lender rows", async () => {
    const nftNameHex = Array.from(
      new TextEncoder().encode("KolatraDemoNft1"),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const nftLoan = {
      ...activeLoan,
      datum: {
        ...activeLoan.datum,
        collateral: {
          policyId: "dd".repeat(28),
          assetName: nftNameHex,
        },
        collateralQty: 1n,
      },
    };
    appState.keyHash = "borrowerpkh";
    fetchLoanUtxos.mockResolvedValue([nftLoan]);
    const { unmount } = render(<MyLoans />);
    const borrower = await screen.findByTestId("borrower-loan");
    expect(within(borrower).getByTestId("borrower-collateral")).toHaveTextContent(
      /1\s+KolatraDemoNft1/,
    );
    unmount();

    appState.keyHash = "lenderpkh";
    fetchLoanUtxos.mockResolvedValue([nftLoan]);
    render(<MyLoans />);
    const lender = await screen.findByTestId("lender-active");
    expect(within(lender).getByTestId("lender-collateral")).toHaveTextContent(
      /1\s+KolatraDemoNft1/,
    );
  });

  it("disables Repay while a borrow tx is still settling", async () => {
    appState.keyHash = "borrowerpkh";
    appState.optimistic = {
      removedOfferKeys: [],
      pendingLoanKeys: [],
      pending: [
        {
          txHash: "cc".repeat(32),
          kind: "borrow",
          startedAt: Date.now(),
        },
      ],
    };
    fetchLoanUtxos.mockResolvedValue([activeLoan]);
    render(<MyLoans />);
    const loan = await screen.findByTestId("borrower-loan");
    const repay = within(loan).getByRole("button", { name: /^repay$/i });
    expect(repay).toBeDisabled();
    expect(repay).toHaveAttribute(
      "title",
      expect.stringMatching(/still settling/i),
    );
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

  it("keeps Claim disabled for the lender before the deadline", async () => {
    fetchLoanUtxos.mockResolvedValue([activeLoan]);
    render(<MyLoans />);
    const row = await screen.findByTestId("lender-active");
    expect(screen.getByTestId("lender-claim-tip")).toHaveTextContent(
      /claim unlocks here/i,
    );
    const claim = within(row).getByRole("button", { name: /^claim$/i });
    expect(claim).toBeDisabled();
    expect(claim).toHaveAttribute("title", "Available after deadline");
    expect(within(row).getByTestId("loan-state-active")).toBeInTheDocument();
  });

  it("enables Claim for the lender only after the deadline", async () => {
    const user = userEvent.setup();
    const overdue = {
      ...activeLoan,
      datum: {
        ...activeLoan.datum,
        startTime: tip - 7_200_000,
        deadline: tip - 60_000,
      },
    };
    fetchLoanUtxos.mockResolvedValue([overdue]);
    render(<MyLoans />);
    const row = await screen.findByTestId("lender-active");
    expect(within(row).getByTestId("loan-state-claimable")).toBeInTheDocument();
    const claim = within(row).getByRole("button", { name: /^claim$/i });
    expect(claim).toBeEnabled();
    await user.click(claim);
    const confirm = screen.getByTestId("loan-confirm");
    expect(confirm).toHaveTextContent(/claim collateral/i);
    expect(confirm).toHaveTextContent(/after deadline/i);
  });

  it("does not show a Claim button to the borrower", async () => {
    appState.keyHash = "borrowerpkh";
    const overdue = {
      ...activeLoan,
      datum: {
        ...activeLoan.datum,
        startTime: tip - 7_200_000,
        deadline: tip - 60_000,
      },
    };
    fetchLoanUtxos.mockResolvedValue([overdue]);
    render(<MyLoans />);
    const panel = await screen.findByTestId("my-loans");
    expect(within(panel).queryByTestId("lender-active")).toBeNull();
    const loan = await within(panel).findByTestId("borrower-loan");
    expect(within(loan).getByTestId("loan-state-overdue")).toBeInTheDocument();
    expect(within(loan).queryByRole("button", { name: /^claim$/i })).toBeNull();
  });
});

