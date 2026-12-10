import { describe, expect, it } from "vitest";

import { configIssues, loadConfig } from "./config";

const settings = {
  VITE_SETTINGS_POLICY_ID: "a".repeat(56),
  VITE_SETTINGS_TOKEN_NAME: "73657474696e6773",
  VITE_SETTINGS_ADDRESS: "addr_test1qzsettings",
};

describe("loadConfig", () => {
  it("defaults network to preprod and Blockfrost URL to the proxy", () => {
    const cfg = loadConfig({
      ...settings,
      VITE_CARDANO_NETWORK: undefined,
      VITE_BLOCKFROST_API_URL: undefined,
      VITE_BLOCKFROST_PROJECT_ID: undefined,
    });
    expect(cfg.network).toBe("preprod");
    expect(cfg.networkId).toBe(0);
    expect(cfg.blockfrostApiUrl).toBe("/api/blockfrost");
    expect(cfg.blockfrostProjectId).toBe("");
  });

  it("accepts an explicit Blockfrost-compatible API URL", () => {
    const cfg = loadConfig({
      ...settings,
      VITE_BLOCKFROST_PROJECT_ID: "",
      VITE_BLOCKFROST_API_URL: "https://example.test/api/v0",
    });
    expect(cfg.blockfrostApiUrl).toContain("example.test");
  });

  it("allows local-dev project id when API URL is explicitly empty", () => {
    const cfg = loadConfig({
      ...settings,
      VITE_BLOCKFROST_API_URL: "",
      VITE_BLOCKFROST_PROJECT_ID: "preprodTestProjectId",
    });
    expect(cfg.blockfrostApiUrl).toBeNull();
    expect(cfg.blockfrostProjectId).toBe("preprodTestProjectId");
  });

  it("reports missing Blockfrost access when proxy disabled and no project id", () => {
    const issues = configIssues({
      ...settings,
      VITE_BLOCKFROST_PROJECT_ID: "",
      VITE_BLOCKFROST_API_URL: "",
    });
    expect(issues[0]).toMatch(/BLOCKFROST/);
  });
});
