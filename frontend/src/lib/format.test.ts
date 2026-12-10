import { describe, expect, it } from "vitest";

import {
  formatAda,
  formatApr,
  formatDuration,
  parseAda,
  shorten,
} from "./format";

describe("format helpers", () => {
  it("formats and parses ADA", () => {
    expect(formatAda(5_000_000n)).toBe("5.00 ₳");
    expect(parseAda("5.5")).toBe(5_500_000n);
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
});
