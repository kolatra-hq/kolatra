/** CIP-25 (transaction metadata label 721) max bytes per string. */
export const CIP25_MAX_BYTES = 64;

const utf8 = new TextEncoder();
const utf8Decode = new TextDecoder();

/**
 * Encode a CIP-25 text field: keep as string when ≤64 bytes, otherwise split
 * into an array of ≤64-byte UTF-8 chunks (CIP-25 allows both forms).
 */
export function cip25Text(value: string): string | string[] {
  const bytes = utf8.encode(value);
  if (bytes.length <= CIP25_MAX_BYTES) return value;

  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; ) {
    let end = Math.min(i + CIP25_MAX_BYTES, bytes.length);
    // Do not split a multi-byte UTF-8 sequence.
    while (end > i && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) {
      end -= 1;
    }
    if (end === i) {
      end = Math.min(i + CIP25_MAX_BYTES, bytes.length);
    }
    chunks.push(utf8Decode.decode(bytes.subarray(i, end)));
    i = end;
  }
  return chunks;
}

/** Collect every string leaf and object key under CIP-25 metadata. */
export function collectCip25Strings(
  value: unknown,
  out: string[] = [],
): string[] {
  if (typeof value === "string") {
    out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectCip25Strings(item, out);
    return out;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(
      value as Record<string, unknown>,
    )) {
      out.push(key);
      collectCip25Strings(child, out);
    }
  }
  return out;
}

/** Throw when any CIP-25 string (keys or values) exceeds 64 bytes. */
export function assertCip25MetadataStrings(metadata: unknown): void {
  for (const s of collectCip25Strings(metadata)) {
    const n = utf8.encode(s).length;
    if (n > CIP25_MAX_BYTES) {
      throw new Error(
        `CIP-25 metadata string exceeds ${CIP25_MAX_BYTES} bytes (${n})`,
      );
    }
  }
}
