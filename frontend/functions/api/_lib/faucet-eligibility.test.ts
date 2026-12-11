import { describe, expect, it } from "vitest";

import {
  FAUCET_COOLDOWN_MS,
  FAUCET_KOL_CAP,
  evaluateFaucetEligibility,
  latestMintMs,
} from "./faucet-eligibility";

describe("evaluateFaucetEligibility", () => {
  const now = 1_700_000_000_000;

  it("allows a fresh wallet under the KOL cap", () => {
    const r = evaluateFaucetEligibility({
      nowMs: now,
      lastMintMs: null,
      kolBalance: 0n,
    });
    expect(r.eligible).toBe(true);
    expect(r.kolBalance).toBe("0");
  });

  it("refuses when KOL balance is at or above cap", () => {
    const r = evaluateFaucetEligibility({
      nowMs: now,
      lastMintMs: null,
      kolBalance: FAUCET_KOL_CAP,
    });
    expect(r.eligible).toBe(false);
    if (!r.eligible) {
      expect(r.reason).toBe("kol_cap");
      expect(r.message).toMatch(/1000/);
    }
  });

  it("refuses inside the 24h cooldown and reports retryAfterMs", () => {
    const last = now - 60 * 60 * 1000;
    const r = evaluateFaucetEligibility({
      nowMs: now,
      lastMintMs: last,
      kolBalance: 100n,
    });
    expect(r.eligible).toBe(false);
    if (!r.eligible) {
      expect(r.reason).toBe("cooldown");
      expect(r.retryAfterMs).toBe(FAUCET_COOLDOWN_MS - 60 * 60 * 1000);
      expect(r.message).toMatch(/cooldown/i);
    }
  });

  it("allows after cooldown expires", () => {
    const r = evaluateFaucetEligibility({
      nowMs: now,
      lastMintMs: now - FAUCET_COOLDOWN_MS,
      kolBalance: 0n,
    });
    expect(r.eligible).toBe(true);
  });
});

describe("latestMintMs", () => {
  it("picks the most recent timestamp", () => {
    expect(latestMintMs(null, 10, undefined, 50, 20)).toBe(50);
    expect(latestMintMs(null, undefined)).toBe(null);
  });
});
