import { describe, expect, it, vi } from "vitest";
import type { UTxO } from "@meshsdk/core";

import {
  ERR_LOAN_UTXO_LOOKUP,
  ERR_LOAN_UTXO_SPENT,
  LoanUtxoLookupError,
  LoanUtxoSpentError,
  normalizeFetchUtxosArgs,
  parseMalformedTxsOutRefPath,
  resolveLiveLoanUtxo,
  rewriteMalformedTxsOutRefGet,
} from "./resolve-loan-utxo";

const HASH = "a".repeat(64);
const LOAN_ADDR = "addr_test1_loan";

function meshUtxo(txHash: string, outputIndex: number): UTxO {
  return {
    input: { txHash, outputIndex },
    output: {
      address: LOAN_ADDR,
      amount: [{ unit: "lovelace", quantity: "2000000" }],
      plutusData: "d87980",
    },
  };
}

describe("malformed txs/<hash>:<index> URL shape", () => {
  it("parses and rewrites to txs/{hash}/utxos", () => {
    expect(parseMalformedTxsOutRefPath(`txs/${HASH}:0`)).toEqual({
      txHash: HASH,
      outputIndex: 0,
    });
    expect(rewriteMalformedTxsOutRefGet(`txs/${HASH}:0`)).toBe(
      `txs/${HASH}/utxos`,
    );
    expect(rewriteMalformedTxsOutRefGet(`/api/blockfrost/txs/${HASH}:1`)).toBe(
      null,
    );
    expect(rewriteMalformedTxsOutRefGet(`txs/${HASH}:2/extra`)).toBe(
      `txs/${HASH}/utxos`,
    );
    expect(rewriteMalformedTxsOutRefGet(`txs/${HASH}/utxos`)).toBeNull();
    expect(rewriteMalformedTxsOutRefGet(`txs/${HASH}`)).toBeNull();
  });

  it("normalizes fetchUTxOs hash:index into hash + index", () => {
    expect(normalizeFetchUtxosArgs(`${HASH}:0`)).toEqual({
      hash: HASH,
      index: 0,
    });
    expect(normalizeFetchUtxosArgs(HASH, 3)).toEqual({
      hash: HASH,
      index: 3,
    });
    expect(normalizeFetchUtxosArgs(`${HASH}:1`, 9)).toEqual({
      hash: HASH,
      index: 9,
    });
  });
});

describe("resolveLiveLoanUtxo", () => {
  it("returns the script-address UTxO when present", async () => {
    const live = meshUtxo(HASH, 0);
    const utxo = await resolveLiveLoanUtxo(
      {
        fetchAddressUTxOs: vi.fn().mockResolvedValue([live, meshUtxo("b".repeat(64), 1)]),
      },
      { txHash: HASH, outputIndex: 0, loanAddress: LOAN_ADDR },
    );
    expect(utxo).toBe(live);
  });

  it("treats absence + consumed_by_tx as spent", async () => {
    await expect(
      resolveLiveLoanUtxo(
        {
          fetchAddressUTxOs: vi.fn().mockResolvedValue([]),
          get: vi.fn().mockResolvedValue({
            outputs: [{ output_index: 0, consumed_by_tx: "c".repeat(64) }],
          }),
        },
        { txHash: HASH, outputIndex: 0, loanAddress: LOAN_ADDR },
      ),
    ).rejects.toBeInstanceOf(LoanUtxoSpentError);
  });

  it("does not treat txs/.../utxos 404 as spent", async () => {
    const err = await resolveLiveLoanUtxo(
      {
        fetchAddressUTxOs: vi.fn().mockResolvedValue([]),
        get: vi.fn().mockRejectedValue(
          Object.assign(new Error("Not Found"), { status: 404 }),
        ),
      },
      { txHash: HASH, outputIndex: 0, loanAddress: LOAN_ADDR },
    ).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(LoanUtxoLookupError);
    expect((err as Error).message).toBe(ERR_LOAN_UTXO_LOOKUP);
    expect((err as Error).message).not.toMatch(/already spent/i);
  });

  it("does not treat address-fetch failure as spent", async () => {
    await expect(
      resolveLiveLoanUtxo(
        {
          fetchAddressUTxOs: vi.fn().mockRejectedValue(new Error("upstream 503")),
        },
        { txHash: HASH, outputIndex: 0, loanAddress: LOAN_ADDR },
      ),
    ).rejects.toMatchObject({
      code: "LOAN_UTXO_LOOKUP_FAILED",
      message: ERR_LOAN_UTXO_LOOKUP,
    });
  });

  it("rejects invalid out refs as lookup errors", async () => {
    await expect(
      resolveLiveLoanUtxo(
        { fetchAddressUTxOs: vi.fn() },
        { txHash: "not-a-hash", outputIndex: 0, loanAddress: LOAN_ADDR },
      ),
    ).rejects.toBeInstanceOf(LoanUtxoLookupError);
  });

  it("spent message matches wallet copy", () => {
    expect(new LoanUtxoSpentError().message).toBe(ERR_LOAN_UTXO_SPENT);
  });
});
