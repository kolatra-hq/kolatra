/**
 * Pure-JS Cardano faucet key helpers (CIP-3 Icarus + CIP-1852). No WASM.
 */

import { bech32 } from "@scure/base";
import { mnemonicToEntropy, validateMnemonic } from "@scure/bip39";
import { wordlist } from "@scure/bip39/wordlists/english.js";
import { Bip32PrivateKey, type PrivateKey } from "@stricahq/bip32ed25519";

import { InvalidFaucetAddressError } from "./faucet-chain-errors";

const PAYMENT_PATH = "m/1852'/1815'/0'/0/0";

export type FaucetPaymentKey = {
  privateKey: PrivateKey;
  publicKey: Uint8Array;
  keyHashHex: string;
};

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Derive the CIP-1852 payment signing key from a BIP-39 mnemonic. */
export async function paymentKeyFromMnemonic(
  mnemonic: string,
): Promise<FaucetPaymentKey> {
  const phrase = mnemonic.trim().replace(/\s+/g, " ");
  const words = phrase.split(" ").filter(Boolean);
  if (words.length < 12 || !validateMnemonic(phrase, wordlist)) {
    throw new Error("Invalid faucet mnemonic");
  }
  const entropy = mnemonicToEntropy(phrase, wordlist);
  const root = await Bip32PrivateKey.fromEntropy(entropy);
  const payment = root.derivePath(PAYMENT_PATH).toPrivateKey();
  const publicKey = payment.toPublicKey().toBytes();
  const keyHashHex = bytesToHex(payment.toPublicKey().hash());
  return { privateKey: payment, publicKey, keyHashHex };
}

/**
 * Decode Shelley payment (+ optional stake) key hashes from a bech32 address.
 * Rejects script-payment address types.
 */
export function addressKeyHashes(address: string): {
  paymentKeyHash: string;
  stakeKeyHash: string | null;
} {
  const trimmed = address.trim();
  let prefix: string;
  let words: number[];
  try {
    const decoded = bech32.decode(trimmed, 120);
    prefix = decoded.prefix;
    words = decoded.words;
  } catch {
    throw new InvalidFaucetAddressError("Missing or invalid address");
  }
  if (prefix !== "addr" && prefix !== "addr_test") {
    throw new InvalidFaucetAddressError("Missing or invalid address");
  }
  const bytes = Uint8Array.from(bech32.fromWords(words));
  if (bytes.length < 29) {
    throw new InvalidFaucetAddressError("Missing or invalid address");
  }
  const header = bytes[0]!;
  const addrType = header >> 4;
  // Script payment credential types (Shelley).
  if (
    addrType === 1 ||
    addrType === 3 ||
    addrType === 5 ||
    addrType === 7
  ) {
    throw new InvalidFaucetAddressError(
      "Script address is not eligible for test assets",
    );
  }
  // Key payment: 0 base key/key, 2 base key/script, 4 pointer key, 6 enterprise key.
  if (addrType !== 0 && addrType !== 2 && addrType !== 4 && addrType !== 6) {
    throw new InvalidFaucetAddressError(
      "Address has no payment key hash (use a wallet address)",
    );
  }
  const paymentKeyHash = bytesToHex(bytes.subarray(1, 29));
  let stakeKeyHash: string | null = null;
  // Base addresses carry a 28-byte stake credential after payment.
  if ((addrType === 0 || addrType === 2) && bytes.length >= 57) {
    // Only expose stake key hash when stake credential is a key hash (types 0).
    if (addrType === 0) {
      stakeKeyHash = bytesToHex(bytes.subarray(29, 57));
    }
  }
  return { paymentKeyHash, stakeKeyHash };
}
