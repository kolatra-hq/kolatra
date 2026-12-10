import { describe, expect, it } from "vitest";

import { mergeEnvRecords, resolveProxy } from "./lib/dev-proxy-env";

describe("frontend env / proxy resolution", () => {
  it("merges root then frontend with frontend winning", () => {
    expect(
      mergeEnvRecords(
        { DEMETER_API_KEY: "root", VITE_CARDANO_NETWORK: "preprod" },
        { DEMETER_API_KEY: "frontend" },
      ),
    ).toEqual({
      DEMETER_API_KEY: "frontend",
      VITE_CARDANO_NETWORK: "preprod",
    });
  });

  it("prefers Demeter over Blockfrost project id", () => {
    const proxy = resolveProxy({
      DEMETER_API_KEY: "demeter-key",
      BLOCKFROST_PROJECT_ID: "preprodFallback",
      VITE_CARDANO_NETWORK: "preprod",
    });
    expect(proxy?.kind).toBe("demeter");
    expect(proxy?.target).toContain("demeter-key");
    expect(proxy?.target).toContain("cardano-preprod.blockfrost-m1.demeter.run");
    expect(proxy?.headers).toEqual({});
  });

  it("falls back to Blockfrost project id", () => {
    const proxy = resolveProxy({
      BLOCKFROST_PROJECT_ID: "preprodProject",
      BLOCKFROST_NETWORK: "preprod",
    });
    expect(proxy?.kind).toBe("blockfrost");
    expect(proxy?.target).toBe("https://cardano-preprod.blockfrost.io/api/v0");
    expect(proxy?.headers).toEqual({ project_id: "preprodProject" });
  });

  it("returns null when neither secret is set", () => {
    expect(resolveProxy({ VITE_CARDANO_NETWORK: "preprod" })).toBeNull();
  });
});
