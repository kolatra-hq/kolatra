import { afterEach, describe, expect, it } from "vitest";

import { loadProviderEnv, resolveYaciSlotLengthMs } from "./node.js";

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

describe("loadProviderEnv", () => {
  const saved = { ...process.env };

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in saved)) delete process.env[key];
    }
    Object.assign(process.env, saved);
  });

  it("accepts DEMETER_API_KEY without MNEMONIC for read-only use", () => {
    delete process.env.INDEXER_URL;
    delete process.env.BLOCKFROST_PROJECT_ID;
    delete process.env.MNEMONIC;
    process.env.DEMETER_API_KEY = "test-demeter-key";
    process.env.CARDANO_NETWORK = "preprod";
    const result = loadProviderEnv([]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.env.keySource).toBe("demeter");
    expect(result.env.provider.kind).toBe("blockfrost");
    // Status tooling must print keySource only — never dump provider.url
    // (Demeter embeds the key in the hostname by design).
    expect(result.env.keySource).not.toEqual(result.env.provider);
  });

  it("reports missing provider key when none is set", () => {
    delete process.env.INDEXER_URL;
    delete process.env.DEMETER_API_KEY;
    delete process.env.BLOCKFROST_PROJECT_ID;
    const result = loadProviderEnv([]);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missing.join(" ")).toMatch(/DEMETER_API_KEY|BLOCKFROST/);
  });
});
