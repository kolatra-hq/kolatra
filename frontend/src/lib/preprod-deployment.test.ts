import { describe, expect, it } from "vitest";

import deployment from "../../../deployments/preprod.json";
import {
  PREPROD_DEPLOYMENT,
  PREPROD_LOAN_DEFAULTS,
} from "./preprod-deployment";

describe("preprod deployment single source", () => {
  it("matches deployments/preprod.json v2 loan address (fails on drift)", () => {
    expect(PREPROD_LOAN_DEFAULTS.address).toBe(deployment.loan.address);
    expect(PREPROD_LOAN_DEFAULTS.scriptHash).toBe(deployment.loan.scriptHash);
    expect(PREPROD_DEPLOYMENT.loan.address).toBe(deployment.loan.address);
    expect(PREPROD_DEPLOYMENT.loan.scriptHash).toBe(deployment.loan.scriptHash);
    expect(PREPROD_DEPLOYMENT.settings.policyId).toBe(
      deployment.settings.policyId,
    );
    expect(PREPROD_DEPLOYMENT.settings.tokenName).toBe(
      deployment.settings.tokenName,
    );
    expect(PREPROD_DEPLOYMENT.settings.address).toBe(
      deployment.settings.address,
    );
    // App must never point at the retired v1 script.
    expect(PREPROD_LOAN_DEFAULTS.address).not.toBe(
      deployment.legacyLoan?.address,
    );
    expect(PREPROD_DEPLOYMENT.testAssets.policyId).toMatch(/^[0-9a-f]{56}$/);
    if (deployment.testAssets?.policyId) {
      expect(PREPROD_DEPLOYMENT.testAssets.policyId).toBe(
        deployment.testAssets.policyId,
      );
    }
  });
});
