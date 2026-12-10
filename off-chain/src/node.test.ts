import { describe, expect, it } from "vitest";

import { resolveYaciSlotLengthMs } from "./node.js";

describe("resolveYaciSlotLengthMs", () => {
  it("prefers an explicit harness pin over genesis and tip measurement", () => {
    expect(
      resolveYaciSlotLengthMs({
        envMs: 200,
        genesisSlotLengthSec: 1,
        systemStartSec: 1_700_000_000,
        tipTimeSec: 1_700_000_010,
        tipSlot: 50,
      }),
    ).toBe(200);
  });

  it("snaps noisy tip/genesis quotients to 100 ms so sub-second Yaci stays stable", () => {
    // Whole-second tip times on a 200 ms node often measure ~185–215 ms.
    expect(
      resolveYaciSlotLengthMs({
        genesisSlotLengthSec: 1,
        systemStartSec: 1_700_000_000,
        tipTimeSec: 1_700_000_010,
        tipSlot: 54, // 10 / 54 ≈ 0.185 → snap to 200
      }),
    ).toBe(200);
  });

  it("keeps a true 1 s measurement when genesis was honest", () => {
    expect(
      resolveYaciSlotLengthMs({
        genesisSlotLengthSec: 1,
        systemStartSec: 1_700_000_000,
        tipTimeSec: 1_700_000_010,
        tipSlot: 10,
      }),
    ).toBe(1000);
  });

  it("falls back to genesis seconds when the tip cannot be measured", () => {
    expect(resolveYaciSlotLengthMs({ genesisSlotLengthSec: 0.2 })).toBe(200);
    expect(resolveYaciSlotLengthMs({})).toBe(1000);
  });
});
