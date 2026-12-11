import { describe, expect, it } from "vitest";

import { formatWalletError } from "./wallet-errors";

describe("formatWalletError", () => {
  it("maps user rejection", () => {
    expect(formatWalletError(new Error("User declined signing"))).toMatch(
      /cancelled in the wallet/i,
    );
  });

  it("maps insufficient funds", () => {
    expect(
      formatWalletError(new Error("InsufficientFunds: not enough lovelace")),
    ).toMatch(/insufficient ada/i);
  });

  it("maps spent UTxO", () => {
    expect(formatWalletError("UTxO already spent")).toMatch(/no longer available/i);
  });

  it("keeps short custom validation messages", () => {
    expect(
      formatWalletError(new Error("Collateral must be at least 8.00 ₳")),
    ).toBe("Collateral must be at least 8.00 ₳");
  });
});
