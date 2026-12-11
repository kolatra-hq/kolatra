/**
 * CIP-30 wallet lovelace balance: decode getBalance Value CBOR
 * (`coin` or `[coin, multiasset]`) or sum getUtxos lovelace.
 */

export type MeshAsset = { unit: string; quantity: string };

export type MeshUtxoLike = {
  output?: { amount?: MeshAsset[] };
  amount?: MeshAsset[];
};

type Cip30BalanceApi = {
  getBalance: () => Promise<string>;
  getUtxos?: () => Promise<string[] | undefined>;
};

type MeshWalletLike = {
  getBalance: () => Promise<MeshAsset[]>;
  getUtxos: () => Promise<MeshUtxoLike[]>;
  /** Mesh BrowserWallet private CIP-30 handle (when present). */
  _walletInstance?: Cip30BalanceApi;
};

function hexToBytes(hex: string): Uint8Array {
  const cleaned = hex.trim().replace(/^0x/i, "");
  if (cleaned.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(cleaned)) {
    throw new Error("Invalid CBOR hex");
  }
  const out = new Uint8Array(cleaned.length / 2);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/**
 * Read a CBOR unsigned/negative integer at `offset` (major types 0/1).
 * Returns value and next offset.
 */
function readCborInt(
  bytes: Uint8Array,
  offset: number,
): { value: bigint; next: number } {
  if (offset >= bytes.length) throw new Error("CBOR truncated");
  const ib = bytes[offset]!;
  const major = ib >> 5;
  if (major !== 0 && major !== 1) {
    throw new Error(`Expected CBOR int, got major ${major}`);
  }
  const additional = ib & 0x1f;
  let value: bigint;
  let next = offset + 1;
  if (additional < 24) {
    value = BigInt(additional);
  } else if (additional === 24) {
    value = BigInt(bytes[next]!);
    next += 1;
  } else if (additional === 25) {
    value = (BigInt(bytes[next]!) << 8n) | BigInt(bytes[next + 1]!);
    next += 2;
  } else if (additional === 26) {
    value =
      (BigInt(bytes[next]!) << 24n) |
      (BigInt(bytes[next + 1]!) << 16n) |
      (BigInt(bytes[next + 2]!) << 8n) |
      BigInt(bytes[next + 3]!);
    next += 4;
  } else if (additional === 27) {
    value = 0n;
    for (let i = 0; i < 8; i += 1) {
      value = (value << 8n) | BigInt(bytes[next + i]!);
    }
    next += 8;
  } else {
    throw new Error("Indefinite CBOR int not supported");
  }
  if (major === 1) value = -1n - value;
  return { value, next };
}

/**
 * Extract lovelace coin from a CIP-30 `getBalance` Value CBOR hex.
 * Accepts `coin` or `[coin, multiasset]` (multiasset body ignored).
 */
export function lovelaceFromValueCbor(hex: string): bigint {
  const bytes = hexToBytes(hex);
  if (bytes.length === 0) throw new Error("Empty Value CBOR");
  const ib = bytes[0]!;
  const major = ib >> 5;
  // Major 0/1: bare coin integer.
  if (major === 0 || major === 1) {
    return readCborInt(bytes, 0).value;
  }
  // Major 4: array — first element is coin.
  if (major === 4) {
    const additional = ib & 0x1f;
    if (additional === 31) {
      throw new Error("Indefinite Value array not supported");
    }
    let offset = 1;
    if (additional === 24) offset = 2;
    else if (additional === 25) offset = 3;
    else if (additional === 26) offset = 5;
    else if (additional === 27) offset = 9;
    else if (additional >= 24) {
      throw new Error("Unsupported Value array header");
    }
    // additional < 24 → length in additional; offset stays 1
    return readCborInt(bytes, offset).value;
  }
  throw new Error(`Unsupported Value CBOR major type ${major}`);
}

/** Sum lovelace from Mesh-style asset lists. */
export function lovelaceFromAssets(assets: MeshAsset[]): bigint {
  let total = 0n;
  for (const a of assets) {
    if (a.unit === "lovelace" || a.unit === "") {
      try {
        total += BigInt(a.quantity);
      } catch {
        // ignore bad quantity
      }
    }
  }
  return total;
}

/** Sum lovelace across Mesh UTxOs. */
export function lovelaceFromUtxos(utxos: MeshUtxoLike[]): bigint {
  let total = 0n;
  for (const u of utxos) {
    const amount = u.output?.amount ?? u.amount ?? [];
    total += lovelaceFromAssets(amount);
  }
  return total;
}

/**
 * Preferred wallet lovelace: decode CIP-30 getBalance CBOR when possible,
 * else sum getUtxos. Never uses Number() (avoids precision loss).
 */
export async function readWalletLovelace(
  wallet: MeshWalletLike,
): Promise<bigint> {
  const raw = wallet._walletInstance;
  if (raw && typeof raw.getBalance === "function") {
    try {
      const hex = await raw.getBalance();
      if (typeof hex === "string" && hex.length > 0) {
        return lovelaceFromValueCbor(hex);
      }
    } catch {
      // fall through
    }
  }

  try {
    const utxos = await wallet.getUtxos();
    if (Array.isArray(utxos) && utxos.length > 0) {
      return lovelaceFromUtxos(utxos);
    }
  } catch {
    // fall through
  }

  try {
    const assets = await wallet.getBalance();
    if (Array.isArray(assets)) return lovelaceFromAssets(assets);
  } catch {
    // fall through
  }

  return 0n;
}
