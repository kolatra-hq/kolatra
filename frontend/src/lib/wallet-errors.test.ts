import { describe, expect, it } from "vitest";

import {
  ERR_BORROW_PAUSED,
  ERR_INSUFFICIENT_BALANCE,
  ERR_INSUFFICIENT_COLLATERAL,
  ERR_PROVIDER_RATE_LIMITED,
  ERR_WALLET_REJECTED,
  ERR_WRONG_NETWORK,
  formatWalletError,
  isBorrowPausedError,
} from "./wallet-errors";

describe("formatWalletError", () => {
  it("maps wallet reject / cancel", () => {
    expect(formatWalletError(new Error("User declined signing"))).toBe(
      ERR_WALLET_REJECTED,
    );
    expect(formatWalletError("User rejected the transaction")).toBe(
      ERR_WALLET_REJECTED,
    );
    expect(formatWalletError("signing canceled by user")).toBe(ERR_WALLET_REJECTED);
  });

  it("maps wrong network", () => {
    expect(
      formatWalletError(new Error("Network mismatch: expected preprod")),
    ).toBe(ERR_WRONG_NETWORK);
    expect(formatWalletError("Wrong network-id for this dApp")).toBe(
      ERR_WRONG_NETWORK,
    );
  });

  it("maps insufficient collateral separately from balance", () => {
    expect(
      formatWalletError(new Error("Collateral must be at least 8.00 ₳")),
    ).toBe("Collateral must be at least 8.00 ₳");
    expect(
      formatWalletError(new Error("collateral below minimum required")),
    ).toBe(ERR_INSUFFICIENT_COLLATERAL);
  });

  it("maps insufficient wallet balance", () => {
    expect(
      formatWalletError(new Error("InsufficientFunds: not enough lovelace")),
    ).toBe(ERR_INSUFFICIENT_BALANCE);
    expect(formatWalletError("not enough ADA to cover fees")).toBe(
      ERR_INSUFFICIENT_BALANCE,
    );
  });

  it("maps Borrow paused / pause_protocol", () => {
    expect(isBorrowPausedError("pause_protocol is true")).toBe(true);
    expect(formatWalletError(new Error("Borrow is paused by Settings"))).toBe(
      ERR_BORROW_PAUSED,
    );
    expect(formatWalletError("protocol is paused; cannot borrow")).toBe(
      ERR_BORROW_PAUSED,
    );
  });

  it("maps provider HTTP 429 / rate limit", () => {
    expect(formatWalletError(new Error("HTTP 429 Too Many Requests"))).toBe(
      ERR_PROVIDER_RATE_LIMITED,
    );
    expect(formatWalletError("upstream rate limit exceeded")).toBe(
      ERR_PROVIDER_RATE_LIMITED,
    );
  });

  it("maps spent UTxO", () => {
    expect(formatWalletError("UTxO already spent")).toMatch(/no longer available/i);
  });
});
