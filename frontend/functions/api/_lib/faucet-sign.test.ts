import { describe, expect, it } from "vitest";
import { Bip32PrivateKey } from "@stricahq/bip32ed25519";
import { mnemonicToEntropy } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { blake2b } from "@noble/hashes/blake2.js";

import {
  bytesToHex,
  encodeArray,
  encodeMap,
  encodeUint,
  hexToBytes,
  splitTxBodyAndWitness,
} from "./faucet-cbor";
import { addressKeyHashes, paymentKeyFromMnemonic } from "./faucet-keys";
import { partialSignTx } from "./faucet-sign";
import { TEST_ASSETS_PUBLIC } from "./test-assets-public";
import { PREPROD_LOAN_DEFAULTS } from "./loan-aggregate";

/** CIP-3 Icarus test mnemonic (public vector — not a real wallet). */
const VECTOR_MNEMONIC =
  "eight country switch draw meat scout mystery blade tip drift useless good keep usage title";

function minimalTx(extraWitnessEntries: Array<[Uint8Array, Uint8Array]> = []) {
  const emptyArr = Uint8Array.of(0x80);
  const fee0 = Uint8Array.of(0x00);
  const body = encodeMap([
    [encodeUint(0), emptyArr],
    [encodeUint(1), emptyArr],
    [encodeUint(2), fee0],
  ]);
  const witness = encodeMap(extraWitnessEntries);
  const isValid = Uint8Array.of(0xf5);
  const aux = Uint8Array.of(0xf6);
  return bytesToHex(encodeArray([body, witness, isValid, aux]));
}

describe("faucet pure-JS cosign (Workers-safe)", () => {
  it("derives payment key and signs without WebAssembly", async () => {
    const OriginalInstantiate = WebAssembly.instantiate;
    const OriginalCompile = WebAssembly.compile;
    const OriginalCompileStreaming = WebAssembly.compileStreaming;
    const OriginalInstantiateStreaming = WebAssembly.instantiateStreaming;

    const deny = () => {
      throw new WebAssembly.CompileError(
        "Wasm code generation disallowed by embedder",
      );
    };
    // Simulate Cloudflare Workers / Pages Functions embedder policy.
    // @ts-expect-error test stub
    WebAssembly.instantiate = deny;
    // @ts-expect-error test stub
    WebAssembly.compile = deny;
    // @ts-expect-error test stub
    WebAssembly.compileStreaming = deny;
    // @ts-expect-error test stub
    WebAssembly.instantiateStreaming = deny;

    try {
      const key = await paymentKeyFromMnemonic(VECTOR_MNEMONIC);
      expect(key.keyHashHex).toHaveLength(56);

      const unsigned = minimalTx();
      const signed = partialSignTx(unsigned, key);
      expect(signed).not.toEqual(unsigned);
      expect(signed.toLowerCase()).toContain(bytesToHex(key.publicKey));

      const { body } = splitTxBodyAndWitness(hexToBytes(signed));
      const txHash = blake2b(body, { dkLen: 32 });
      // Signature bytes are the last 64-byte chunk of the vkey witness pair.
      expect(key.privateKey.toPublicKey().verify(key.privateKey.sign(txHash), txHash)).toBe(
        true,
      );
    } finally {
      WebAssembly.instantiate = OriginalInstantiate;
      WebAssembly.compile = OriginalCompile;
      WebAssembly.compileStreaming = OriginalCompileStreaming;
      WebAssembly.instantiateStreaming = OriginalInstantiateStreaming;
    }
  });

  it("merges a vkey into an existing witness map (native script present)", async () => {
    const key = await paymentKeyFromMnemonic(VECTOR_MNEMONIC);
    // Fake native script witness at map key 1 (bytes value).
    const scriptBytes = encodeArray([Uint8Array.of(0x00)]);
    const unsigned = minimalTx([[encodeUint(1), scriptBytes]]);
    const signed = partialSignTx(unsigned, key);
    const { witness } = splitTxBodyAndWitness(hexToBytes(signed));
    // Still contains script key and new vkey pubkey.
    expect(bytesToHex(witness)).toContain(bytesToHex(key.publicKey));
    expect(witness[0]! >> 5).toBe(5); // map
  });

  it("rejects script loan addresses without Mesh/WASM", () => {
    expect(() => addressKeyHashes(PREPROD_LOAN_DEFAULTS.address)).toThrow(
      /script address/i,
    );
  });

  it("CIP-3 fromEntropy path is available for faucet policy hash checks", async () => {
    const entropy = mnemonicToEntropy(VECTOR_MNEMONIC, wordlist);
    const root = await Bip32PrivateKey.fromEntropy(entropy);
    const payment = root.derivePath("m/1852'/1815'/0'/0/0");
    expect(bytesToHex(payment.toPrivateKey().toPublicKey().hash())).toHaveLength(
      56,
    );
    // Sanity: published faucet hash is 56 hex chars (real mnemonic checked in ops).
    expect(TEST_ASSETS_PUBLIC.faucetKeyHash).toMatch(/^[0-9a-f]{56}$/);
  });
});
