import { describe, expect, it } from "vitest";

import {
  InvalidFaucetAddressError,
  addressKeys,
  isScriptPaymentAddress,
} from "./faucet-chain";
import { PREPROD_LOAN_DEFAULTS } from "./loan-aggregate";

describe("isScriptPaymentAddress", () => {
  it("detects preprod script payment addresses", () => {
    expect(isScriptPaymentAddress(PREPROD_LOAN_DEFAULTS.address)).toBe(true);
    expect(
      isScriptPaymentAddress(
        "addr_test1qpxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
      ),
    ).toBe(false);
  });
});

describe("addressKeys", () => {
  it("rejects loan script addresses with 400-shaped error", async () => {
    await expect(addressKeys(PREPROD_LOAN_DEFAULTS.address)).rejects.toBeInstanceOf(
      InvalidFaucetAddressError,
    );
    try {
      await addressKeys(PREPROD_LOAN_DEFAULTS.address);
    } catch (err) {
      expect(err).toBeInstanceOf(InvalidFaucetAddressError);
      expect((err as InvalidFaucetAddressError).status).toBe(400);
      expect((err as Error).message).toMatch(/script address/i);
    }
  });
});
