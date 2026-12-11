import { describe, expect, it, vi } from "vitest";

import {
  lovelaceFromAssets,
  lovelaceFromUtxos,
  lovelaceFromValueCbor,
  readWalletLovelace,
} from "./wallet-balance";

describe("lovelaceFromValueCbor (real CIP-30 Value samples)", () => {
  it("decodes bare coin 1000 ADA", () => {
    // 1_000_000_000 lovelace → CBOR uint32 1a3b9aca00
    expect(lovelaceFromValueCbor("1a3b9aca00")).toBe(1_000_000_000n);
  });

  it("decodes bare coin ~984 ADA", () => {
    // 984_000_000 = 0x3aa6a600
    expect(lovelaceFromValueCbor("1a3aa6a600")).toBe(984_000_000n);
  });

  it("decodes [coin, empty multiasset] array form", () => {
    // 82           array(2)
    //   1a3aa6a600  984_000_000
    //   a0          empty map
    expect(lovelaceFromValueCbor("821a3aa6a600a0")).toBe(984_000_000n);
  });

  it("decodes [coin, multiasset] with a native asset (Lace-style)", () => {
    // 82
    //   1a3aa6a600                 coin = 984 ADA
    //   a1                         multiasset map(1)
    //     581c <28-byte policy>
    //     a1                       assets map(1)
    //       41ff                   asset name 0xff
    //       01                     qty 1
    const policy = "00".repeat(28);
    const cbor =
      "82" +
      "1a3aa6a600" +
      "a1" +
      "581c" +
      policy +
      "a1" +
      "41ff" +
      "01";
    expect(lovelaceFromValueCbor(cbor)).toBe(984_000_000n);
  });

  it("decodes small coin with one-byte header", () => {
    // 18 64 = 100 lovelace
    expect(lovelaceFromValueCbor("1864")).toBe(100n);
  });
});

describe("lovelaceFromUtxos / assets", () => {
  it("sums lovelace across utxos", () => {
    expect(
      lovelaceFromUtxos([
        {
          output: {
            amount: [
              { unit: "lovelace", quantity: "500000000" },
              { unit: "abc", quantity: "1" },
            ],
          },
        },
        { output: { amount: [{ unit: "lovelace", quantity: "484000000" }] } },
      ]),
    ).toBe(984_000_000n);
  });

  it("reads lovelace from Mesh asset list", () => {
    expect(
      lovelaceFromAssets([
        { unit: "lovelace", quantity: "984000000" },
        { unit: "token", quantity: "2" },
      ]),
    ).toBe(984_000_000n);
  });
});

describe("readWalletLovelace", () => {
  it("prefers CIP-30 CBOR getBalance over Mesh asset parse", async () => {
    const wallet = {
      _walletInstance: {
        getBalance: vi.fn().mockResolvedValue("1a3aa6a600"),
      },
      getBalance: vi.fn().mockResolvedValue([
        { unit: "lovelace", quantity: "1000000000" }, // wrong / stale Mesh path
      ]),
      getUtxos: vi.fn().mockResolvedValue([]),
    };
    expect(await readWalletLovelace(wallet)).toBe(984_000_000n);
    expect(wallet.getBalance).not.toHaveBeenCalled();
  });

  it("falls back to summing getUtxos when CBOR unavailable", async () => {
    const wallet = {
      getBalance: vi.fn().mockRejectedValue(new Error("nope")),
      getUtxos: vi.fn().mockResolvedValue([
        { output: { amount: [{ unit: "lovelace", quantity: "984000000" }] } },
      ]),
    };
    expect(await readWalletLovelace(wallet)).toBe(984_000_000n);
  });
});
