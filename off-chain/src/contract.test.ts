import { describe, expect, it } from "vitest";

import {
  allowedFill,
  boundedValidityWindow,
  getBundledValidators,
  hasBundledBlueprint,
  interest,
  maxBorrowableFromCollateral,
  MAX_VALIDITY_WIDTH_MS,
  MS_PER_YEAR,
  requiredCollateral,
} from "./contract.js";
import { settingsRefFor } from "./settings.js";

// The blueprint is bundled before tests run (the npm "pretest" hook calls
// scripts/bundle-blueprint.mjs), so these run only once the on-chain component
// has been built.
const bundled = hasBundledBlueprint();

describe("Loan blueprint off-chain", () => {
  it.runIf(bundled)("bundles the loan spend validator from the blueprint", () => {
    const { loan } = getBundledValidators();
    expect(loan.length).toBeGreaterThan(0);
  });

  it("derives a Settings ref from a deployment seed", () => {
    const ref = settingsRefFor(
      {
        seedUtxo: {
          txHash: "0000000000000000000000000000000000000000000000000000000000000000",
          outputIndex: 0,
        },
        authKeyHash: "00000000000000000000000000000000000000000000000000000000",
        applyDelay: 0,
      },
      0,
    );
    expect(ref.policyId).toMatch(/^[0-9a-f]{56}$/);
    expect(ref.address.startsWith("addr_test")).toBe(true);
  });
});

describe("loan interest (off-chain mirror)", () => {
  it("returns 0 when any input is non-positive", () => {
    expect(interest(0n, 1_000n, 1n)).toBe(0n);
    expect(interest(1n, 0n, 1n)).toBe(0n);
    expect(interest(1n, 1n, 0n)).toBe(0n);
    expect(interest(-1n, 1_000n, 1n)).toBe(0n);
  });

  it("ceils a half-year accrual at 10% on 10 ADA", () => {
    expect(interest(10_000_000n, 1_000n, MS_PER_YEAR / 2n)).toBe(500_000n);
  });

  it("ceils a tiny fraction up to 1 lovelace", () => {
    expect(interest(1n, 1n, 1n)).toBe(1n);
  });

  it("accrues to the upper bound over a 1h window", () => {
    const principal = 10_000_000n;
    const rate = 1_000n;
    const elapsed = BigInt(MAX_VALIDITY_WIDTH_MS);
    const owedInterest = interest(principal, rate, elapsed);
    expect(owedInterest).toBeGreaterThan(0n);
  });
});

describe("requiredCollateral / allowedFill", () => {
  it("ceils amount * num / den", () => {
    expect(requiredCollateral(5_000_000n, 2n, 1_000_000n)).toBe(10n);
    expect(requiredCollateral(1_000_001n, 1n, 1_000_000n)).toBe(2n);
  });

  it("allows full remainder below minFill", () => {
    expect(allowedFill(3_000_000n, 3_000_000n, 5_000_000n)).toBe(true);
    expect(allowedFill(4_000_000n, 10_000_000n, 5_000_000n)).toBe(false);
    expect(allowedFill(5_000_000n, 10_000_000n, 5_000_000n)).toBe(true);
  });

  it("maxBorrowableFromCollateral mirrors 7.5 ADA / 1000 KOL for 523 KOL", () => {
    // 7.5 ₳ / 1000 KOL → price_num=1, price_den=7500
    const amount = maxBorrowableFromCollateral(
      523n,
      1n,
      7500n,
      500_000_000n,
      1_000_000n,
    );
    expect(amount).toBe(3_922_500n);
    expect(requiredCollateral(amount, 1n, 7500n)).toBe(523n);
  });
});

describe("boundedValidityWindow", () => {
  it("builds a Finite window within the 1h cap", () => {
    const tip = 1_700_000_000_000;
    const w = boundedValidityWindow(tip, { widthMs: 10_000 });
    expect(w.until - w.from).toBe(10_000);
    expect(w.until - w.from).toBeLessThanOrEqual(MAX_VALIDITY_WIDTH_MS);
  });

  it("rejects a width above the on-chain max", () => {
    expect(() =>
      boundedValidityWindow(1_700_000_000_000, {
        widthMs: MAX_VALIDITY_WIDTH_MS + 1,
      }),
    ).toThrow(/Validity width/);
  });
});
