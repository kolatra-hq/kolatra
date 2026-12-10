import { describe, expect, it } from "vitest";

import { estimateOwed } from "./loans";

describe("estimateOwed", () => {
  it("accrues interest to the prospective upper bound", () => {
    const start = 1_700_000_000_000;
    const quote = estimateOwed(
      {
        kind: "Active",
        lender: "aa",
        borrower: "bb",
        principal: 10_000_000n,
        rateBps: 1_000n,
        startTime: start,
        deadline: start + 86_400_000,
        collateral: 15_000_000n,
      },
      start + 60_000,
      3_600_000,
    );
    expect(quote.total).toBeGreaterThan(10_000_000n);
    expect(quote.interest).toBe(quote.total - 10_000_000n);
  });
});
