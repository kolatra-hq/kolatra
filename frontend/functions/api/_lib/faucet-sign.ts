/**
 * Pure-JS partial faucet vkey witness for Cardano txs (Workers-safe, no WASM).
 */

import { blake2b } from "@noble/hashes/blake2.js";

import {
  bytesToHex,
  encodeArray,
  encodeBytes,
  encodeMap,
  encodeUint,
  hexToBytes,
  readMapEntries,
  readWitnessListItems,
  splitTxBodyAndWitness,
} from "./faucet-cbor";
import type { FaucetPaymentKey } from "./faucet-keys";

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

function witnessValueUsesTaggedSet(value: Uint8Array): boolean {
  return (
    value.length >= 3 &&
    value[0] === 0xd9 &&
    value[1] === 0x01 &&
    value[2] === 0x02
  );
}

/**
 * Add a faucet payment vkey witness to an unsigned (or partially signed) tx.
 * Preserves the original transaction body bytes for the correct tx hash.
 */
export function partialSignTx(
  unsignedTxHex: string,
  key: FaucetPaymentKey,
): string {
  const tx = hexToBytes(unsignedTxHex);
  const { prefix, body, witness, suffix } = splitTxBodyAndWitness(tx);
  const txHash = blake2b(body, { dkLen: 32 });
  const signature = key.privateKey.sign(txHash);
  if (!key.privateKey.toPublicKey().verify(signature, txHash)) {
    throw new Error("Faucet signature verification failed");
  }

  const vkeyWitness = encodeArray([
    encodeBytes(key.publicKey),
    encodeBytes(signature),
  ]);

  let newWitness: Uint8Array;
  const ib = witness[0]!;
  if ((ib >> 5) !== 5) {
    // Empty / unexpected — replace with a single vkey map (Mesh-compatible array).
    newWitness = encodeMap([
      [encodeUint(0), encodeArray([vkeyWitness])],
    ]);
  } else {
    const { entries } = readMapEntries(witness, 0);
    const rebuilt: Array<[Uint8Array, Uint8Array]> = [];
    let foundVkeys = false;

    for (const e of entries) {
      const keyBytes = witness.subarray(e.keyStart, e.keyEnd);
      const valueBytes = witness.subarray(e.valueStart, e.valueEnd);
      if (e.keyUint === 0) {
        foundVkeys = true;
        const tagged = witnessValueUsesTaggedSet(valueBytes);
        const { items } = readWitnessListItems(valueBytes, 0);
        const itemBytes = items.map((it) =>
          witness.subarray(it.start, it.end),
        );
        // Avoid duplicate faucet pubkey.
        const pubHex = bytesToHex(key.publicKey);
        const already = itemBytes.some((it) =>
          bytesToHex(it).includes(pubHex),
        );
        const nextItems = already ? itemBytes : [...itemBytes, vkeyWitness];
        const nextValue = tagged
          ? concatBytes([
              Uint8Array.of(0xd9, 0x01, 0x02),
              encodeArray(nextItems),
            ])
          : encodeArray(nextItems);
        rebuilt.push([keyBytes, nextValue]);
      } else {
        rebuilt.push([keyBytes, valueBytes]);
      }
    }

    if (!foundVkeys) {
      rebuilt.unshift([encodeUint(0), encodeArray([vkeyWitness])]);
      // Keep ascending key order when possible (0 first already).
      rebuilt.sort((a, b) => {
        const ka = a[0][0] === 0 && a[0].length === 1 ? a[0][0]! : 999;
        const kb = b[0][0] === 0 && b[0].length === 1 ? b[0][0]! : 999;
        // Prefer numeric uint keys encoded as single-byte.
        const au =
          a[0].length === 1 && a[0][0]! < 24
            ? a[0][0]!
            : a[0].length === 2 && a[0][0] === 24
              ? a[0][1]!
              : 1000;
        const bu =
          b[0].length === 1 && b[0][0]! < 24
            ? b[0][0]!
            : b[0].length === 2 && b[0][0] === 24
              ? b[0][1]!
              : 1000;
        void ka;
        void kb;
        return au - bu;
      });
    }

    newWitness = encodeMap(rebuilt);
  }

  // Rebuild outer array with same arity as input (prefix encodes length).
  return bytesToHex(concatBytes([prefix, body, newWitness, suffix]));
}
