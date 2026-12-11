import { describe, expect, it } from "vitest";

import {
  formatAda,
  formatAdaPrecise,
  formatAssetName,
  formatApr,
  formatDuration,
  formatPricePerThousand,
  parseAda,
  shorten,
} from "./format";

describe("format helpers", () => {
  it("formats and parses ADA", () => {
    expect(formatAda(5_000_000n)).toBe("5.00 ₳");
    expect(parseAda("5.5")).toBe(5_500_000n);
  });

  it("truncates ADA to 2 decimals (does not round)", () => {
    // 984.999999 ADA → 984.99 (not 985.00)
    expect(formatAda(984_999_999n)).toBe("984.99 ₳");
    // 0.005 ADA → 0.00
    expect(formatAda(5_000n)).toBe("0.00 ₳");
    // 1000.001 ADA → 1000.00
    expect(formatAda(1_000_001_000n)).toBe("1000.00 ₳");
  });

  it("formats owed/interest ADA up to 6 decimals (trim zeros, min 2)", () => {
    expect(formatAdaPrecise(5_000_000n)).toBe("5.00 ₳");
    expect(formatAdaPrecise(5_100_000n)).toBe("5.10 ₳");
    expect(formatAdaPrecise(5_123_000n)).toBe("5.123 ₳");
    expect(formatAdaPrecise(5_123_450n)).toBe("5.12345 ₳");
    expect(formatAdaPrecise(5_123_456n)).toBe("5.123456 ₳");
    expect(formatAdaPrecise(1n)).toBe("0.000001 ₳");
    expect(formatAdaPrecise(-5_100_000n)).toBe("-5.10 ₳");
  });

  it("formats APR from basis points", () => {
    expect(formatApr(1_000n)).toBe("10.00%");
    expect(formatApr(125n)).toBe("1.25%");
  });

  it("formats durations", () => {
    expect(formatDuration(5_000)).toBe("5s");
    expect(formatDuration(3_600_000n)).toBe("1h");
    expect(formatDuration(86_400_000n)).toBe("24h");
  });

  it("shortens long identifiers", () => {
    expect(shorten("addr_test1qqabcdefghijklmnopqrstuvwxyz", 8, 4)).toMatch(
      /addr_tes…wxyz/,
    );
  });

  it("decodes hex asset names", () => {
    expect(formatAssetName("4b4f4c")).toBe("KOL");
    expect(formatAssetName("4b6f6c6174726144656d6f4e667431")).toBe(
      "KolatraDemoNft1",
    );
    expect(formatAssetName(null)).toBe("asset");
  });

  it("formats ADA per 1000 collateral units", () => {
    // price 1/7500 → 7.5 ₳ per 1000 KOL
    expect(formatPricePerThousand(1n, 7500n, "KOL")).toBe("7.50 ₳ / 1000 KOL");
    expect(formatPricePerThousand(0n, 7500n)).toBe("—");
  });
});
