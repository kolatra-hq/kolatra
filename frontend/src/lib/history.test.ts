import { describe, expect, it } from "vitest";

import {
  classifyLoanTx,
  historyTypeFromRedeemerIndex,
  redeemerIndexFromDatum,
  termsFromLoanDatum,
  type BlockfrostTxUtxos,
} from "./history";

const LOAN = "addr_test1wz_loan_script";
const SCRIPT = "b5d14d10c14377fdf4badf2df71da5dedeb3cef3cd799467c7a10936";

// Typed as unknown so Object.prototype.constructor does not poison inference.
const OFFER_JSON: unknown = {
  constructor: 0,
  fields: [
    { bytes: "aa".repeat(28) },
    { int: 5_000_000 },
    { int: 1_000 },
    { int: 3_600_000 },
    {
      constructor: 0,
      fields: [{ bytes: "dd".repeat(28) }, { bytes: "4b4f4c" }],
    },
    { int: 2 },
    { int: 1_000_000 },
    { int: 5_000_000 },
  ],
};

const ACTIVE_JSON: unknown = {
  constructor: 1,
  fields: [
    { bytes: "aa".repeat(28) },
    { bytes: "bb".repeat(28) },
    { int: 5_000_000 },
    { int: 1_000 },
    { int: 1_700_000_000_000 },
    { int: 1_700_003_600_000 },
    {
      constructor: 0,
      fields: [{ bytes: "dd".repeat(28) }, { bytes: "4b4f4c" }],
    },
    { int: 10 },
  ],
};

describe("historyTypeFromRedeemerIndex", () => {
  it("maps Borrow/Repay/Claim/Cancel constr indices", () => {
    expect(historyTypeFromRedeemerIndex(0)).toBe("Borrowed");
    expect(historyTypeFromRedeemerIndex(1)).toBe("Repaid");
    expect(historyTypeFromRedeemerIndex(2)).toBe("Claimed");
    expect(historyTypeFromRedeemerIndex(3)).toBe("Cancelled");
    expect(historyTypeFromRedeemerIndex(9)).toBeNull();
  });
});

describe("termsFromLoanDatum", () => {
  it("reads Blockfrost json_value Offer (v2)", () => {
    const t = termsFromLoanDatum({ json_value: OFFER_JSON });
    expect(t.kind).toBe("Offer");
    expect(t.principal).toBe(5_000_000n);
    expect(t.rateBps).toBe(1_000n);
    expect(t.durationMs).toBe(3_600_000n);
    expect(t.collateral).toBe(5_000_000n);
    expect(t.priceNum).toBe(2n);
    expect(t.collateralPolicy).toBe("dd".repeat(28));
  });

  it("reads Blockfrost json_value Active (v2)", () => {
    const t = termsFromLoanDatum({ json_value: ACTIVE_JSON });
    expect(t.kind).toBe("Active");
    expect(t.principal).toBe(5_000_000n);
    expect(t.rateBps).toBe(1_000n);
    expect(t.collateral).toBe(10n);
    expect(t.durationMs).toBeGreaterThan(0n);
  });

  it("reads nested Offer fields for larger principal", () => {
    const t = termsFromLoanDatum({
      json_value: {
        constructor: 0,
        fields: [
          { bytes: "aa" },
          { int: 10_000_000 },
          { int: 800 },
          { int: 86_400_000 },
          {
            constructor: 0,
            fields: [{ bytes: "ee".repeat(28) }, { bytes: "4e4654" }],
          },
          { int: 1 },
          { int: 1_000_000 },
          { int: 5_000_000 },
        ],
      },
    });
    expect(t.kind).toBe("Offer");
    expect(t.principal).toBe(10_000_000n);
    expect(t.rateBps).toBe(800n);
    expect(t.durationMs).toBe(86_400_000n);
    expect(t.collateral).toBe(5_000_000n);
  });
});

describe("redeemerIndexFromDatum", () => {
  it("reads Blockfrost redeemer json_value constructors", () => {
    expect(
      redeemerIndexFromDatum({ json_value: { constructor: 0, fields: [] } }),
    ).toBe(0);
    expect(
      redeemerIndexFromDatum({ json_value: { constructor: 1, fields: [] } }),
    ).toBe(1);
    expect(
      redeemerIndexFromDatum({ json_value: { constructor: 2, fields: [] } }),
    ).toBe(2);
    expect(
      redeemerIndexFromDatum({ json_value: { constructor: 3, fields: [] } }),
    ).toBe(3);
  });
});

describe("classifyLoanTx", () => {
  it("classifies Offer when script output has Offer datum and no redeemer", () => {
    const event = classifyLoanTx({
      txHash: "b2ab794d488ed6817563d03604023c52b9d420adf69243e6af1b7aa443884e61",
      blockTime: 1796988491,
      loanAddress: LOAN,
      loanScriptHash: SCRIPT,
      utxos: {
        inputs: [],
        outputs: [
          {
            address: LOAN,
            data_hash: "offerhash",
          },
        ],
      },
      redeemers: [],
      datumByHash: {
        offerhash: { json_value: OFFER_JSON },
      },
    });
    expect(event?.type).toBe("Offer");
    expect(event?.txHash.startsWith("b2ab794d")).toBe(true);
    expect(event?.principal).toBe(5_000_000n);
    expect(event?.rateBps).toBe(1_000n);
  });

  it("classifies Borrowed from Constr 0 redeemer + Active output", () => {
    const event = classifyLoanTx({
      txHash: "83825e2243e8f3ea7ed5114699b1d3e4bdb3890ffd294365a45dd90e1bc31b8c",
      blockTime: 1796988509,
      loanAddress: LOAN,
      loanScriptHash: SCRIPT,
      utxos: {
        inputs: [{ address: LOAN, data_hash: "offerhash" }],
        outputs: [{ address: LOAN, data_hash: "activehash" }],
      },
      redeemers: [
        {
          tx_index: 0,
          purpose: "spend",
          script_hash: SCRIPT,
          redeemer_data_hash: "rh",
        },
      ],
      datumByHash: {
        rh: { json_value: { constructor: 0, fields: [{ int: 5_000_000 }] } },
        activehash: { json_value: ACTIVE_JSON },
      },
    });
    expect(event?.type).toBe("Borrowed");
    expect(event?.txHash.startsWith("83825e22")).toBe(true);
    expect(event?.principal).toBe(5_000_000n);
  });

  it("classifies Repaid / Claimed / Cancelled from redeemer index", () => {
    for (const [index, type, hash] of [
      [1, "Repaid", "2bcc21f1fd9fb91f8b47ae630d99e4bc2768204f18884e742a0d8ca4daa98285"],
      [2, "Claimed", "11e15d6e4498aa6227151e0719a2ff63bb942f590d1e61ea28639d16c4d97729"],
      [3, "Cancelled", "f78b11d4a0ca5575c13f3748555f843f1854651e342f0c319528b98ce19830de"],
    ] as const) {
      const event = classifyLoanTx({
        txHash: hash,
        blockTime: 1,
        loanAddress: LOAN,
        loanScriptHash: SCRIPT,
        utxos: {
          inputs: [
            {
              address: LOAN,
              data_hash: "spent",
            },
          ],
          outputs: [],
        },
        redeemers: [
          {
            tx_index: 0,
            purpose: "spend",
            script_hash: SCRIPT,
            redeemer_data_hash: "r",
          },
        ],
        datumByHash: {
          r: { json_value: { constructor: index, fields: [] } },
          spent: {
            json_value: index === 3 ? OFFER_JSON : ACTIVE_JSON,
          },
        },
      });
      expect(event?.type).toBe(type);
      expect(event?.txHash).toBe(hash);
    }
  });

  it("returns null for unrelated txs", () => {
    expect(
      classifyLoanTx({
        txHash: "00",
        blockTime: 0,
        loanAddress: LOAN,
        loanScriptHash: SCRIPT,
        utxos: { inputs: [], outputs: [] } satisfies BlockfrostTxUtxos,
        redeemers: [],
      }),
    ).toBeNull();
  });
});
