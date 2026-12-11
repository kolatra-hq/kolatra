import { describe, expect, it } from "vitest";

import {
  assertPreprodOnly,
  ERR_MINT_MAINNET,
  isTestCollateralAvailable,
  TEST_COLLATERAL_ASSET_NAME,
} from "./mint-test-collateral";

describe("mint-test-collateral guards", () => {
  it("is available only on preprod", () => {
    expect(isTestCollateralAvailable("preprod")).toBe(true);
    expect(isTestCollateralAvailable("preview")).toBe(false);
    expect(isTestCollateralAvailable("mainnet")).toBe(false);
  });

  it("refuses mainnet and preview", () => {
    expect(() => assertPreprodOnly("preprod")).not.toThrow();
    expect(() => assertPreprodOnly("mainnet")).toThrow(ERR_MINT_MAINNET);
    expect(() => assertPreprodOnly("preview")).toThrow(ERR_MINT_MAINNET);
  });

  it("uses a Kolatra asset name (no Mesh branding)", () => {
    expect(TEST_COLLATERAL_ASSET_NAME).toBe("KolatraTestCollateral");
    expect(TEST_COLLATERAL_ASSET_NAME.toLowerCase()).not.toContain("mesh");
  });
});
