import { describe, expect, it } from "vitest";

import {
  getBundledValidators,
  hasBundledBlueprint,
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
