import type { ActiveDatum, OfferDatum } from "kolatra-off-chain";

/** Shared test collateral asset (policy + hex asset name `KOL`). */
export const TEST_KOL = {
  policyId: "dd".repeat(28),
  assetName: "4b4f4c",
} as const;

export function sampleOffer(
  overrides: Partial<OfferDatum> = {},
): OfferDatum {
  return {
    kind: "Offer",
    lender: "aa",
    principalTotal: 5_000_000n,
    rateBps: 1_000n,
    durationMs: 86_400_000n,
    collateral: { ...TEST_KOL },
    priceNum: 2n,
    priceDen: 1_000_000n,
    minFill: 5_000_000n,
    ...overrides,
  };
}

export function sampleActive(
  overrides: Partial<ActiveDatum> = {},
): ActiveDatum {
  return {
    kind: "Active",
    lender: "aa",
    borrower: "bb",
    principal: 5_000_000n,
    rateBps: 1_000n,
    startTime: 1_700_000_000_000,
    deadline: 1_700_086_400_000,
    collateral: { ...TEST_KOL },
    collateralQty: 10n,
    ...overrides,
  };
}
