import { MS_PER_YEAR } from "kolatra-off-chain";

const ADA = 1_000_000n;

/**
 * Format lovelace as ADA with `digits` fraction digits.
 * Truncates (floor toward zero) — never rounds up (e.g. 984.999 → 984.99).
 */
export function formatAda(lovelace: bigint, digits = 2): string {
  const neg = lovelace < 0n;
  const abs = neg ? -lovelace : lovelace;
  const whole = abs / ADA;
  const frac = abs % ADA;
  if (digits <= 0) return `${neg ? "-" : ""}${whole.toString()} ₳`;
  const fracStr = frac.toString().padStart(6, "0").slice(0, digits);
  return `${neg ? "-" : ""}${whole.toString()}.${fracStr} ₳`;
}

/**
 * Format lovelace as ADA for accrued owed/interest: up to 6 decimals,
 * trim trailing zeros, always at least 2 fraction digits.
 */
export function formatAdaPrecise(lovelace: bigint): string {
  const neg = lovelace < 0n;
  const abs = neg ? -lovelace : lovelace;
  const whole = abs / ADA;
  const frac6 = (abs % ADA).toString().padStart(6, "0");
  let frac = frac6.replace(/0+$/, "");
  if (frac.length < 2) frac = frac6.slice(0, 2);
  return `${neg ? "-" : ""}${whole.toString()}.${frac} ₳`;
}

/** Parse an ADA decimal string into lovelace. */
export function parseAda(input: string): bigint {
  const trimmed = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d{1,6})?$/.test(trimmed)) {
    throw new Error("Enter a valid ADA amount (up to 6 decimals)");
  }
  const [whole, frac = ""] = trimmed.split(".");
  return BigInt(whole) * ADA + BigInt(frac.padEnd(6, "0"));
}

/** Annual rate in basis points → percent string (e.g. 1000 → "10.00%"). */
export function formatApr(rateBps: bigint): string {
  const whole = rateBps / 100n;
  const frac = (rateBps % 100n).toString().padStart(2, "0");
  return `${whole.toString()}.${frac}%`;
}

/** Human duration from milliseconds. */
export function formatDuration(ms: bigint | number): string {
  const value = typeof ms === "bigint" ? Number(ms) : ms;
  if (!Number.isFinite(value) || value < 0) return "—";
  const seconds = Math.round(value / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h`;
  const days = Math.round(hours / 24);
  return `${days}d`;
}

/** Shorten a bech32 or hex key for display. */
export function shorten(value: string, left = 8, right = 6): string {
  if (value.length <= left + right + 1) return value;
  return `${value.slice(0, left)}…${value.slice(-right)}`;
}

/**
 * Decode a hex asset name to UTF-8 when printable; otherwise a short hex label.
 */
export function formatAssetName(hexOrEmpty: string | null | undefined): string {
  if (!hexOrEmpty) return "asset";
  const hex = hexOrEmpty.trim().toLowerCase();
  if (!hex || !/^[0-9a-f]+$/i.test(hex) || hex.length % 2 !== 0) {
    return hexOrEmpty.slice(0, 12);
  }
  try {
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    if (text && /^[\x20-\x7E]+$/.test(text)) return text;
  } catch {
    // fall through
  }
  return hex.length <= 12 ? hex : `${hex.slice(0, 8)}…`;
}

/** POSIX ms → locale string. */
export function formatDeadline(ms: number): string {
  return new Date(ms).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

/**
 * ADA borrowable per 1000 collateral units at `price_num`/`price_den`
 * (`floor(1000 * price_den / price_num)` lovelace).
 */
export function formatPricePerThousand(
  priceNum: bigint,
  priceDen: bigint,
  assetLabel = "KOL",
): string {
  if (priceNum <= 0n || priceDen <= 0n) return "—";
  const lovelace = (1000n * priceDen) / priceNum;
  return `${formatAda(lovelace)} / 1000 ${assetLabel}`;
}

/** Year base used by on-chain interest (exported for tests). */
export const YEAR_MS = MS_PER_YEAR;
