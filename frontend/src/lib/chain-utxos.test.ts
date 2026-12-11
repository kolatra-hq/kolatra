import { describe, expect, it, vi } from "vitest";

import {
  blockfrostToChainUtxo,
  chainUtxoKeys,
  filterUtxosAgainstChain,
  lovelaceFromChainUtxos,
  readChainLovelace,
  utxoKey,
  wrapWalletChainUtxos,
} from "./chain-utxos";

/** Joel's verified case: Lace/CIP-30 still holds spent 998.604161 ADA UTxO. */
const SPENT = {
  txHash: "237f64d4" + "ab".repeat(28),
  outputIndex: 1,
  lovelace: 998_604_161n,
};
const LIVE_A = {
  txHash: "aaaa".repeat(16),
  outputIndex: 0,
  lovelace: 1_211_110n,
};
const LIVE_B = {
  txHash: "bbbb".repeat(16),
  outputIndex: 0,
  lovelace: 25_000_000n,
};
const LIVE_C = {
  txHash: "cccc".repeat(16),
  outputIndex: 0,
  lovelace: 958_253_617n,
};

function meshUtxo(txHash: string, outputIndex: number, lovelace: bigint) {
  return {
    input: { txHash, outputIndex },
    output: {
      address: "addr_test1qq",
      amount: [{ unit: "lovelace", quantity: lovelace.toString() }],
    },
  };
}

describe("stale CIP-30 UTxO vs chain (Joel verified)", () => {
  it("filter drops spent wallet UTxO that chain no longer lists", () => {
    const walletUtxos = [
      meshUtxo(SPENT.txHash, SPENT.outputIndex, SPENT.lovelace),
      meshUtxo(LIVE_A.txHash, LIVE_A.outputIndex, LIVE_A.lovelace),
      meshUtxo(LIVE_B.txHash, LIVE_B.outputIndex, LIVE_B.lovelace),
      meshUtxo(LIVE_C.txHash, LIVE_C.outputIndex, LIVE_C.lovelace),
    ];
    const chain = [
      meshUtxo(LIVE_A.txHash, LIVE_A.outputIndex, LIVE_A.lovelace),
      meshUtxo(LIVE_B.txHash, LIVE_B.outputIndex, LIVE_B.lovelace),
      meshUtxo(LIVE_C.txHash, LIVE_C.outputIndex, LIVE_C.lovelace),
    ];
    const keys = chainUtxoKeys(chain);
    const filtered = filterUtxosAgainstChain(walletUtxos, keys);

    expect(filtered).toHaveLength(3);
    expect(
      filtered.some(
        (u) =>
          utxoKey(u.input.txHash, u.input.outputIndex) ===
          utxoKey(SPENT.txHash, SPENT.outputIndex),
      ),
    ).toBe(false);

    const walletSum = lovelaceFromChainUtxos(walletUtxos);
    const chainSum = lovelaceFromChainUtxos(filtered);
    // Lace-style stale total ≈ 1983.068888 ADA
    expect(walletSum).toBe(1_983_068_888n);
    // On-chain stake total = 984.464727 ADA
    expect(chainSum).toBe(984_464_727n);
  });

  it("wrapWalletChainUtxos uses chain filter for coin selection getUtxos", async () => {
    const walletUtxos = [
      meshUtxo(SPENT.txHash, SPENT.outputIndex, SPENT.lovelace),
      meshUtxo(LIVE_A.txHash, LIVE_A.outputIndex, LIVE_A.lovelace),
      meshUtxo(LIVE_B.txHash, LIVE_B.outputIndex, LIVE_B.lovelace),
      meshUtxo(LIVE_C.txHash, LIVE_C.outputIndex, LIVE_C.lovelace),
    ];
    const stake = "stake_test1uz62ccxd38ev2qlgwp5w5yr0wfpn04erjrrkrug9jwjxr7qml4swj";
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toContain("/api/blockfrost/accounts/");
      expect(url).toContain("fresh=1");
      return new Response(
        JSON.stringify([
          {
            tx_hash: LIVE_A.txHash,
            output_index: LIVE_A.outputIndex,
            address: "addr_test1qq",
            amount: [{ unit: "lovelace", quantity: LIVE_A.lovelace.toString() }],
          },
          {
            tx_hash: LIVE_B.txHash,
            output_index: LIVE_B.outputIndex,
            address: "addr_test1qq",
            amount: [{ unit: "lovelace", quantity: LIVE_B.lovelace.toString() }],
          },
          {
            tx_hash: LIVE_C.txHash,
            output_index: LIVE_C.outputIndex,
            address: "addr_test1qq",
            amount: [{ unit: "lovelace", quantity: LIVE_C.lovelace.toString() }],
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    });

    const wallet = {
      getChangeAddress: async () => "addr_test1qq",
      getRewardAddresses: async () => [stake],
      getUtxos: async () => walletUtxos,
    };
    const wrapped = wrapWalletChainUtxos(wallet, { fetchImpl });
    const selected = await wrapped.getUtxos();
    expect(selected).toHaveLength(3);
    expect(lovelaceFromChainUtxos(selected)).toBe(984_464_727n);
  });

  it("readChainLovelace sums chain UTxOs (never CIP-30 stale total)", async () => {
    const fetchImpl = vi.fn(async () => {
      return new Response(
        JSON.stringify([
          {
            tx_hash: LIVE_A.txHash,
            output_index: LIVE_A.outputIndex,
            address: "addr_test1qq",
            amount: [{ unit: "lovelace", quantity: LIVE_A.lovelace.toString() }],
          },
          {
            tx_hash: LIVE_B.txHash,
            output_index: LIVE_B.outputIndex,
            address: "addr_test1qq",
            amount: [{ unit: "lovelace", quantity: LIVE_B.lovelace.toString() }],
          },
          {
            tx_hash: LIVE_C.txHash,
            output_index: LIVE_C.outputIndex,
            address: "addr_test1qq",
            amount: [{ unit: "lovelace", quantity: LIVE_C.lovelace.toString() }],
          },
        ]),
        { status: 200 },
      );
    });
    const lovelace = await readChainLovelace(
      {
        getChangeAddress: async () => "addr_test1qq",
        getRewardAddresses: async () => [
          "stake_test1uz62ccxd38ev2qlgwp5w5yr0wfpn04erjrrkrug9jwjxr7qml4swj",
        ],
      },
      { fetchImpl },
    );
    expect(lovelace).toBe(984_464_727n);
  });

  it("blockfrostToChainUtxo maps rows", () => {
    const u = blockfrostToChainUtxo({
      tx_hash: LIVE_A.txHash,
      output_index: 0,
      address: "addr_test1qq",
      amount: [{ unit: "lovelace", quantity: "1211110" }],
    });
    expect(u.input.txHash).toBe(LIVE_A.txHash);
    expect(lovelaceFromChainUtxos([u])).toBe(1_211_110n);
  });
});
