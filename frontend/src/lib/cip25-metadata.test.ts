import { describe, expect, it } from "vitest";

import {
  assertCip25MetadataStrings,
  CIP25_MAX_BYTES,
  cip25Text,
  collectCip25Strings,
} from "./cip25-metadata";
import {
  buildTestAssetsMetadata,
  TEST_KOL_ASSET_NAME,
  TEST_KOL_DESCRIPTION,
  TEST_NFT_DESCRIPTION,
  TEST_NFT_PREFIX,
} from "./mint-test-assets";

describe("cip25Text", () => {
  it("returns a string when ≤64 bytes", () => {
    const s = "a".repeat(CIP25_MAX_BYTES);
    expect(cip25Text(s)).toBe(s);
  });

  it("splits into ≤64-byte chunks when longer", () => {
    const s = "b".repeat(CIP25_MAX_BYTES + 10);
    const out = cip25Text(s);
    expect(Array.isArray(out)).toBe(true);
    const chunks = out as string[];
    expect(chunks.join("")).toBe(s);
    for (const c of chunks) {
      expect(new TextEncoder().encode(c).length).toBeLessThanOrEqual(
        CIP25_MAX_BYTES,
      );
    }
  });

  it("does not split multi-byte UTF-8 mid-codepoint", () => {
    // "é" is 2 bytes; fill so a naive 64-byte slice would land mid-char.
    const prefix = "x".repeat(63);
    const s = `${prefix}éyyy`;
    const out = cip25Text(s);
    expect(Array.isArray(out)).toBe(true);
    const chunks = out as string[];
    expect(chunks.join("")).toBe(s);
    for (const c of chunks) {
      expect(new TextEncoder().encode(c).length).toBeLessThanOrEqual(
        CIP25_MAX_BYTES,
      );
    }
  });
});

describe("Get test assets CIP-25 metadata", () => {
  it("emits no metadata string longer than 64 bytes", () => {
    const policyId = "a".repeat(56);
    const nftName = `${TEST_NFT_PREFIX}12345678`;
    const metadata = buildTestAssetsMetadata(
      policyId,
      TEST_KOL_ASSET_NAME,
      nftName,
    );
    const strings = collectCip25Strings(metadata);
    expect(strings.length).toBeGreaterThan(0);
    for (const s of strings) {
      expect(new TextEncoder().encode(s).length).toBeLessThanOrEqual(
        CIP25_MAX_BYTES,
      );
    }
    expect(() => assertCip25MetadataStrings(metadata)).not.toThrow();
  });

  it("rejects a crafted oversize description", () => {
    expect(() =>
      assertCip25MetadataStrings({
        pol: {
          asset: {
            name: "ok",
            description: "y".repeat(CIP25_MAX_BYTES + 1),
          },
        },
      }),
    ).toThrow(/exceeds 64 bytes/);
  });

  it("keeps stock descriptions under the limit before chunking", () => {
    expect(
      new TextEncoder().encode(TEST_KOL_DESCRIPTION).length,
    ).toBeLessThanOrEqual(CIP25_MAX_BYTES);
    expect(
      new TextEncoder().encode(TEST_NFT_DESCRIPTION).length,
    ).toBeLessThanOrEqual(CIP25_MAX_BYTES);
  });
});
