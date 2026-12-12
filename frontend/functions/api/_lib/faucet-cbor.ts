/**
 * Minimal span-preserving CBOR helpers for faucet cosign (no WASM).
 * Transaction body bytes are hashed exactly as encoded — never re-encoded.
 */

export function hexToBytes(hex: string): Uint8Array {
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

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function readLength(
  bytes: Uint8Array,
  offset: number,
  additional: number,
): { len: number; next: number } {
  if (additional < 24) return { len: additional, next: offset + 1 };
  if (additional === 24) {
    return { len: bytes[offset + 1]!, next: offset + 2 };
  }
  if (additional === 25) {
    return {
      len: (bytes[offset + 1]! << 8) | bytes[offset + 2]!,
      next: offset + 3,
    };
  }
  if (additional === 26) {
    return {
      len:
        ((bytes[offset + 1]! << 24) |
          (bytes[offset + 2]! << 16) |
          (bytes[offset + 3]! << 8) |
          bytes[offset + 4]!) >>>
        0,
      next: offset + 5,
    };
  }
  if (additional === 27) {
    let n = 0n;
    for (let i = 0; i < 8; i += 1) {
      n = (n << 8n) | BigInt(bytes[offset + 1 + i]!);
    }
    if (n > BigInt(Number.MAX_SAFE_INTEGER)) {
      throw new Error("CBOR length too large");
    }
    return { len: Number(n), next: offset + 9 };
  }
  if (additional === 31) return { len: -1, next: offset + 1 };
  throw new Error(`Unsupported CBOR additional info ${additional}`);
}

/** Skip one CBOR data item; return the offset after it. */
export function skipCbor(bytes: Uint8Array, offset: number): number {
  if (offset >= bytes.length) throw new Error("CBOR truncated");
  const ib = bytes[offset]!;
  const major = ib >> 5;
  const additional = ib & 0x1f;

  if (major === 0 || major === 1) {
    return readLength(bytes, offset, additional).next;
  }
  if (major === 2 || major === 3) {
    const { len, next } = readLength(bytes, offset, additional);
    if (len < 0) throw new Error("Indefinite CBOR byte/text string unsupported");
    return next + len;
  }
  if (major === 4) {
    const { len, next } = readLength(bytes, offset, additional);
    let o = next;
    if (len < 0) {
      while (bytes[o] !== 0xff) o = skipCbor(bytes, o);
      return o + 1;
    }
    for (let i = 0; i < len; i += 1) o = skipCbor(bytes, o);
    return o;
  }
  if (major === 5) {
    const { len, next } = readLength(bytes, offset, additional);
    let o = next;
    if (len < 0) {
      while (bytes[o] !== 0xff) {
        o = skipCbor(bytes, o);
        o = skipCbor(bytes, o);
      }
      return o + 1;
    }
    for (let i = 0; i < len; i += 1) {
      o = skipCbor(bytes, o);
      o = skipCbor(bytes, o);
    }
    return o;
  }
  if (major === 6) {
    const { next } = readLength(bytes, offset, additional);
    return skipCbor(bytes, next);
  }
  if (major === 7) {
    if (additional < 24) return offset + 1;
    if (additional === 24) return offset + 2;
    if (additional === 25) return offset + 3;
    if (additional === 26) return offset + 5;
    if (additional === 27) return offset + 9;
    if (additional === 31) return offset + 1;
    throw new Error(`Unsupported CBOR simple ${additional}`);
  }
  throw new Error(`Unknown CBOR major type ${major}`);
}

export function encodeUint(n: number): Uint8Array {
  if (!Number.isInteger(n) || n < 0) throw new Error("Invalid CBOR uint");
  if (n < 24) return Uint8Array.of(n);
  if (n < 256) return Uint8Array.of(24, n);
  if (n < 65536) return Uint8Array.of(25, (n >> 8) & 0xff, n & 0xff);
  if (n <= 0xffff_ffff) {
    return Uint8Array.of(
      26,
      (n >>> 24) & 0xff,
      (n >>> 16) & 0xff,
      (n >>> 8) & 0xff,
      n & 0xff,
    );
  }
  throw new Error("CBOR uint too large");
}

export function encodeBytes(b: Uint8Array): Uint8Array {
  let header: Uint8Array;
  if (b.length < 24) header = Uint8Array.of(0x40 | b.length);
  else if (b.length < 256) header = Uint8Array.of(0x40 | 24, b.length);
  else if (b.length < 65536) {
    header = Uint8Array.of(
      0x40 | 25,
      (b.length >> 8) & 0xff,
      b.length & 0xff,
    );
  } else {
    throw new Error("CBOR bytes too large");
  }
  const out = new Uint8Array(header.length + b.length);
  out.set(header, 0);
  out.set(b, header.length);
  return out;
}

export function encodeArray(items: Uint8Array[]): Uint8Array {
  const header =
    items.length < 24
      ? Uint8Array.of(0x80 | items.length)
      : Uint8Array.of(0x80 | 24, items.length);
  let total = header.length;
  for (const it of items) total += it.length;
  const out = new Uint8Array(total);
  out.set(header, 0);
  let o = header.length;
  for (const it of items) {
    out.set(it, o);
    o += it.length;
  }
  return out;
}

export function encodeMap(entries: Array<[Uint8Array, Uint8Array]>): Uint8Array {
  const header =
    entries.length < 24
      ? Uint8Array.of(0xa0 | entries.length)
      : Uint8Array.of(0xa0 | 24, entries.length);
  let total = header.length;
  for (const [k, v] of entries) total += k.length + v.length;
  const out = new Uint8Array(total);
  out.set(header, 0);
  let o = header.length;
  for (const [k, v] of entries) {
    out.set(k, o);
    o += k.length;
    out.set(v, o);
    o += v.length;
  }
  return out;
}

/** Tag 258 (set) wrapping an array — Conway-era witness containers. */
export function encodeTaggedSet(items: Uint8Array[]): Uint8Array {
  // major 6 + 25 (2-byte) + 0x0102 = tag(258)
  const tag = Uint8Array.of(0xd9, 0x01, 0x02);
  const arr = encodeArray(items);
  const out = new Uint8Array(tag.length + arr.length);
  out.set(tag, 0);
  out.set(arr, tag.length);
  return out;
}

export type CborMapEntry = {
  keyStart: number;
  keyEnd: number;
  valueStart: number;
  valueEnd: number;
  /** Decoded unsigned key when major type 0 and small enough. */
  keyUint: number | null;
};

/** Parse a definite CBOR map at `offset`; return entries with byte spans. */
export function readMapEntries(
  bytes: Uint8Array,
  offset: number,
): { entries: CborMapEntry[]; end: number; mapStart: number } {
  const ib = bytes[offset]!;
  if (ib >> 5 !== 5) throw new Error("Expected CBOR map");
  const additional = ib & 0x1f;
  const { len, next } = readLength(bytes, offset, additional);
  if (len < 0) throw new Error("Indefinite CBOR map unsupported");
  const entries: CborMapEntry[] = [];
  let o = next;
  for (let i = 0; i < len; i += 1) {
    const keyStart = o;
    const keyEnd = skipCbor(bytes, keyStart);
    const valueStart = keyEnd;
    const valueEnd = skipCbor(bytes, valueStart);
    let keyUint: number | null = null;
    const keyIb = bytes[keyStart]!;
    if (keyIb >> 5 === 0) {
      const { len: kn } = readLength(bytes, keyStart, keyIb & 0x1f);
      if (kn >= 0) keyUint = kn;
    }
    entries.push({ keyStart, keyEnd, valueStart, valueEnd, keyUint });
    o = valueEnd;
  }
  return { entries, end: o, mapStart: offset };
}

/**
 * Split a Cardano tx CBOR `[body, witness_set, isValid?, aux?]` into body span
 * and the remainder after the witness set (isValid + aux, if present).
 */
export function splitTxBodyAndWitness(tx: Uint8Array): {
  prefix: Uint8Array;
  body: Uint8Array;
  witness: Uint8Array;
  suffix: Uint8Array;
} {
  if (tx.length < 2) throw new Error("Transaction CBOR too short");
  const ib = tx[0]!;
  if (ib >> 5 !== 4) throw new Error("Transaction CBOR must be an array");
  const additional = ib & 0x1f;
  const { len, next } = readLength(tx, 0, additional);
  if (len < 2) throw new Error("Transaction CBOR array too short");
  const bodyStart = next;
  const bodyEnd = skipCbor(tx, bodyStart);
  const witnessStart = bodyEnd;
  const witnessEnd = skipCbor(tx, witnessStart);
  return {
    prefix: tx.subarray(0, bodyStart),
    body: tx.subarray(bodyStart, bodyEnd),
    witness: tx.subarray(witnessStart, witnessEnd),
    suffix: tx.subarray(witnessEnd),
  };
}

/** Read array/set item byte spans inside a witness field value. */
export function readWitnessListItems(
  bytes: Uint8Array,
  offset: number,
): { items: Array<{ start: number; end: number }>; end: number } {
  let o = offset;
  // Unwrap Conway tag 258 (set): 0xd9 0x01 0x02
  if (bytes[o] === 0xd9 && bytes[o + 1] === 0x01 && bytes[o + 2] === 0x02) {
    o += 3;
  }
  const ib = bytes[o]!;
  if (ib >> 5 !== 4) throw new Error("Expected CBOR array for vkey witnesses");
  const additional = ib & 0x1f;
  const { len, next } = readLength(bytes, o, additional);
  if (len < 0) throw new Error("Indefinite witness array unsupported");
  const items: Array<{ start: number; end: number }> = [];
  let cur = next;
  for (let i = 0; i < len; i += 1) {
    const start = cur;
    const end = skipCbor(bytes, start);
    items.push({ start, end });
    cur = end;
  }
  return { items, end: cur };
}
