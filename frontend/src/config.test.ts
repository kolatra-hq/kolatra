import { describe, expect, it } from "vitest";

import { configIssues, loadConfig } from "./config";

const valid = {
  VITE_CARDANO_NETWORK: "preprod",
  VITE_BLOCKFROST_PROJECT_ID: "preprodTestProjectId",
  VITE_SETTINGS_POLICY_ID: "a".repeat(56),
  VITE_SETTINGS_TOKEN_NAME: "73657474696e6773",
  VITE_SETTINGS_ADDRESS: "addr_test1qzsettings",
};

describe("loadConfig", () => {
  it("defaults network to preprod and reads settings", () => {
    const cfg = loadConfig({ ...valid, VITE_CARDANO_NETWORK: undefined });
    expect(cfg.network).toBe("preprod");
    expect(cfg.networkId).toBe(0);
    expect(cfg.settings.policyId).toHaveLength(56);
  });

  it("accepts a Blockfrost-compatible API URL instead of project id", () => {
    const cfg = loadConfig({
      ...valid,
      VITE_BLOCKFROST_PROJECT_ID: "",
      VITE_BLOCKFROST_API_URL: "https://example.test/api/v0",
    });
    expect(cfg.blockfrostApiUrl).toContain("example.test");
  });

  it("reports missing Blockfrost credentials", () => {
    const issues = configIssues({
      ...valid,
      VITE_BLOCKFROST_PROJECT_ID: "",
      VITE_BLOCKFROST_API_URL: "",
    });
    expect(issues[0]).toMatch(/BLOCKFROST/);
  });
});
