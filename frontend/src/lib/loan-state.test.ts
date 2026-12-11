import { describe, expect, it } from "vitest";

import {
  classifyLoanState,
  loanStateClass,
  LOAN_STATE_LABEL,
  type LoanState,
} from "./loan-state";

const offer = {
  kind: "Offer" as const,
  lender: "aa",
  principal: 5_000_000n,
  rateBps: 1_000n,
  durationMs: 86_400_000n,
  minCollateral: 8_000_000n,
};

const active = {
  kind: "Active" as const,
  lender: "aa",
  borrower: "bb",
  principal: 5_000_000n,
  rateBps: 1_000n,
  startTime: 1_700_000_000_000,
  deadline: 1_700_086_400_000,
  collateral: 8_000_000n,
};

describe("loan states", () => {
  it("exposes all brand token states", () => {
    const states: LoanState[] = [
      "open",
      "active",
      "repaid",
      "overdue",
      "claimable",
      "cancelled",
    ];
    for (const state of states) {
      expect(LOAN_STATE_LABEL[state]).toBeTruthy();
      expect(loanStateClass(state)).toBe(`k-state k-state--${state}`);
    }
  });

  it("classifies Offer as open", () => {
    expect(classifyLoanState(offer, active.deadline)).toBe("open");
  });

  it("classifies Active before deadline as active", () => {
    expect(classifyLoanState(active, active.deadline)).toBe("active");
    expect(classifyLoanState(active, active.deadline - 1, "borrower")).toBe(
      "active",
    );
  });

  it("classifies past-deadline Active as overdue for borrower and claimable for lender", () => {
    const tip = active.deadline + 1;
    expect(classifyLoanState(active, tip, "borrower")).toBe("overdue");
    expect(classifyLoanState(active, tip, "lender")).toBe("claimable");
    expect(classifyLoanState(active, tip, "viewer")).toBe("claimable");
  });
});
