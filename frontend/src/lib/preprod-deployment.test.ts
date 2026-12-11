import { describe, expect, it } from "vitest";

import deployment from "../../../deployments/preprod.json";
import {
  PREPROD_DEPLOYMENT,
  PREPROD_LEGACY_LOAN_DEFAULTS,
  PREPROD_LOAN_DEFAULTS,
} from "./preprod-deployment";

describe("preprod deployment single source", () => {
  it("matches deployments/preprod.json loan + legacyLoan addresses", () => {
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

    expect(deployment.legacyLoan?.address).toBeTruthy();
    expect(PREPROD_LEGACY_LOAN_DEFAULTS.address).toBe(
      deployment.legacyLoan.address,
    );
    expect(PREPROD_LEGACY_LOAN_DEFAULTS.scriptHash).toBe(
      deployment.legacyLoan.scriptHash,
    );
  });
});
