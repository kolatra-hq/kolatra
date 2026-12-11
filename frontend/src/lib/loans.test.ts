import { interest, MS_PER_YEAR } from "kolatra-off-chain";
import { describe, expect, it } from "vitest";

import { estimateOwed, interestAtDeadline } from "./loans";

/** Vectors mirrored from off-chain / on-chain interest tests. */
describe("interest calc (matches on-chain)", () => {
  it("returns 0 when any input is non-positive", () => {
    expect(interest(0n, 1_000n, 1n)).toBe(0n);
    expect(interest(1n, 0n, 1n)).toBe(0n);
    expect(interest(1n, 1n, 0n)).toBe(0n);
  });

  it("ceils a half-year accrual at 10% on 10 ADA", () => {
    expect(interest(10_000_000n, 1_000n, MS_PER_YEAR / 2n)).toBe(500_000n);
  });

  it("ceils a tiny fraction up to 1 lovelace", () => {
    expect(interest(1n, 1n, 1n)).toBe(1n);
  });
});

describe("estimateOwed", () => {
  it("accrues interest to the prospective upper bound with on-chain ceil", () => {
    const start = 1_700_000_000_000;
    const tip = start + 60_000;
    const widthMs = 3_600_000;
    const quote = estimateOwed(
      {
        kind: "Active",
        lender: "aa",
        borrower: "bb",
        principal: 10_000_000n,
        rateBps: 1_000n,
        startTime: start,
        deadline: start + 86_400_000,
        collateral: {
          policyId: "dd".repeat(28),
          assetName: "4b4f4c",
        },
        collateralQty: 20n,
      },
      tip,
      widthMs,
    );
    const from = tip - 2_000;
    const until = from + widthMs;
    const expected = interest(
      10_000_000n,
      1_000n,
      BigInt(until - start),
    );
    expect(quote.interest).toBe(expected);
    expect(quote.total).toBe(10_000_000n + expected);
  });
});

describe("interestAtDeadline", () => {
  it("accrues full-term interest from start to deadline", () => {
    const start = 1_700_000_000_000;
    const deadline = start + 3_600_000;
    const active = {
      kind: "Active" as const,
      lender: "aa",
      borrower: "bb",
      principal: 10_000_000n,
      rateBps: 1_000n,
      startTime: start,
      deadline,
      collateral: {
        policyId: "dd".repeat(28),
        assetName: "4b4f4c",
      },
      collateralQty: 20n,
    };
    expect(interestAtDeadline(active)).toBe(
      interest(10_000_000n, 1_000n, 3_600_000n),
    );
  });
});
