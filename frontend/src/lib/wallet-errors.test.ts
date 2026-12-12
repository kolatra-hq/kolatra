import { describe, expect, it } from "vitest";

import {
  ERR_BORROW_PAUSED,
  ERR_INSUFFICIENT_BALANCE,
  ERR_INSUFFICIENT_COLLATERAL,
  ERR_PROVIDER_RATE_LIMITED,
  ERR_TX_SETTLING,
  ERR_WALLET_REJECTED,
  ERR_WRONG_NETWORK,
  formatWalletError,
  isBorrowPausedError,
  isTxSettlingError,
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

  it("maps known faucet asset shortfalls to KOL / demo NFT names", () => {
    const kolUnit =
      "b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd914b4f4c";
    expect(
      formatWalletError(
        new Error(`5000 of ${kolUnit} are missing: coin selection failed`),
      ),
    ).toBe(
      "Not enough KOL: this needs 5000 KOL and your wallet has 0.",
    );
    expect(
      formatWalletError("5000 of b91c4c...914b4f4c are missing: insufficient"),
    ).toBe(
      "Not enough KOL: this needs 5000 KOL and your wallet has 0.",
    );
    const nft1NameHex = Array.from(
      new TextEncoder().encode("KolatraDemoNft1"),
      (b) => b.toString(16).padStart(2, "0"),
    ).join("");
    const nft1 =
      "b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd91" + nft1NameHex;
    expect(formatWalletError(`1 of ${nft1} are missing`)).toBe(
      "Not enough KolatraDemoNft1: this needs 1 KolatraDemoNft1 and your wallet has 0.",
    );
  });

  it("never surfaces raw lovelace / unknown asset-id missing errors", () => {
    expect(isTxSettlingError("2000000 of lovelace are missing")).toBe(true);
    expect(
      formatWalletError(
        new Error("2000000 of lovelace are missing: Incomplete"),
      ),
    ).toBe(ERR_TX_SETTLING);
    expect(
      formatWalletError("1500000 of lovelace are missing"),
    ).toBe(ERR_TX_SETTLING);
    expect(formatWalletError(ERR_TX_SETTLING)).toBe(ERR_TX_SETTLING);
    expect(
      formatWalletError(
        "3 of deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefabcdef are missing",
      ),
    ).toBe(
      "Not enough collateral asset: this needs 3 units and your wallet has 0.",
    );
    const raw = formatWalletError(
      "5000 of b91c4c695bb153c64f89faee2d6f4eed160f2790afb773fd3f96bd914b4f4c are missing",
    );
    expect(raw).toContain("KOL");
    expect(raw).not.toMatch(/b91c4c695bb153c64f89faee2d6f4eed/);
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

  it("maps spent UTxO only on positive spent signals", () => {
    expect(formatWalletError("UTxO already spent")).toMatch(/no longer available/i);
    expect(formatWalletError("LOAN_UTXO_SPENT")).toMatch(/no longer available/i);
    expect(
      formatWalletError("output aa#0 does not exist or is already spent"),
    ).toMatch(/no longer available/i);
  });

  it("does not treat 404 / UTxO not found lookup errors as spent", () => {
    const lookup = formatWalletError("UTxO not found for input: abc:0");
    expect(lookup).toMatch(/could not verify/i);
    expect(lookup).not.toMatch(/already spent/i);
    expect(formatWalletError("LOAN_UTXO_LOOKUP_FAILED")).toMatch(
      /could not verify/i,
    );
    expect(
      formatWalletError(
        Object.assign(new Error("The requested component has not been found."), {
          status: 404,
        }),
      ),
    ).not.toMatch(/already spent/i);
  });
});
