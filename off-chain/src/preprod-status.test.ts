import { serializeData, type UTxO } from "@meshsdk/core";
import { describe, expect, it } from "vitest";

import {
  activeDatumToData,
  decodeLoanDatum,
  offerDatumToData,
} from "./contract.js";
import {
  decodeLoanStatusRow,
  loanUiState,
  pickSettingsUtxo,
} from "./preprod-status.js";

const KOL = {
  policyId: "dd".repeat(28),
  assetName: "4b4f4c",
};

function utxoWithDatum(plutusData: string, lovelace = "5000000"): UTxO {
  return {
    input: {
      txHash: "aa".repeat(32),
      outputIndex: 0,
    },
    output: {
      address: "addr_test1_script",
      amount: [{ unit: "lovelace", quantity: lovelace }],
      plutusData,
    },
  };
}

describe("decode loan status", () => {
  it("round-trips Offer datum via serializeData + decodeLoanDatum", () => {
    const cbor = serializeData(
      offerDatumToData({
        lender: "aa".repeat(28),
        principalTotal: 5_000_000n,
        rateBps: 1_000n,
        durationMs: 86_400_000n,
        collateral: KOL,
        priceNum: 2n,
        priceDen: 1_000_000n,
        minFill: 5_000_000n,
      }),
    );
    const datum = decodeLoanDatum(utxoWithDatum(cbor));
    expect(datum).toEqual({
      kind: "Offer",
      lender: "aa".repeat(28),
      principalTotal: 5_000_000n,
      rateBps: 1_000n,
      durationMs: 86_400_000n,
      collateral: KOL,
      priceNum: 2n,
      priceDen: 1_000_000n,
      minFill: 5_000_000n,
    });
    expect(loanUiState(datum, Date.now())).toBe("open");
  });

  it("decodes Active and marks claimable after deadline", () => {
    const start = 1_700_000_000_000;
    const deadline = start + 86_400_000;
    const cbor = serializeData(
      activeDatumToData({
        lender: "aa".repeat(28),
        borrower: "bb".repeat(28),
        principal: 5_000_000n,
        rateBps: 1_000n,
        startTime: start,
        deadline,
        collateral: KOL,
        collateralQty: 10n,
      }),
    );
    const row = decodeLoanStatusRow(utxoWithDatum(cbor, "2000000"), deadline + 1);
    expect(row.kind).toBe("Active");
    expect(row.state).toBe("claimable");
    expect(row.principal).toBe("5000000");
    expect(row.collateralQty).toBe("10");
    expect(row.collateralAsset).toBe(`${KOL.policyId}${KOL.assetName}`);
  });

  it("marks Active as active before deadline", () => {
    const start = 1_700_000_000_000;
    const deadline = start + 86_400_000;
    const cbor = serializeData(
      activeDatumToData({
        lender: "aa".repeat(28),
        borrower: "bb".repeat(28),
        principal: 5_000_000n,
        rateBps: 1_000n,
        startTime: start,
        deadline,
        collateral: KOL,
        collateralQty: 10n,
      }),
    );
    const row = decodeLoanStatusRow(utxoWithDatum(cbor, "2000000"), deadline - 1);
    expect(row.state).toBe("active");
  });

  it("pickSettingsUtxo prefers inline datum", () => {
    const withDatum = utxoWithDatum("a0");
    const without: UTxO = {
      input: { txHash: "bb".repeat(32), outputIndex: 1 },
      output: {
        address: "addr_test1",
        amount: [{ unit: "lovelace", quantity: "2000000" }],
      },
    };
    expect(pickSettingsUtxo([without, withDatum])).toBe(withDatum);
  });
});
