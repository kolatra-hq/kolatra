import { describe, expect, it, vi } from "vitest";

import {
  buildUpstreamHeaders,
  buildClientResponseHeaders,
  buildUpstreamUrl,
  demeterBaseUrl,
  isPathAllowed,
  isSameOriginRequest,
  normalizeProxyPath,
  proxyBlockfrostRequest,
  resolveBlockfrostNetwork,
  resolveUpstream,
  sanitizeErrorBody,
} from "./proxy-logic";

describe("blockfrost proxy allowlist", () => {
  it("allows Mesh GET prefixes and rejects others", () => {
    expect(isPathAllowed("GET", "addresses/addr1/utxos")).toBe(true);
    expect(isPathAllowed("GET", "blocks/latest")).toBe(true);
    expect(isPathAllowed("GET", "epochs/latest/parameters")).toBe(true);
    expect(isPathAllowed("GET", "scripts/abc")).toBe(true);
    expect(isPathAllowed("GET", "admin/keys")).toBe(false);
    expect(isPathAllowed("GET", "../secrets")).toBe(false);
  });

  it("allows Mesh POST evaluate/submit only", () => {
    expect(isPathAllowed("POST", "tx/submit")).toBe(true);
    expect(isPathAllowed("POST", "utils/txs/evaluate")).toBe(true);
    expect(isPathAllowed("POST", "utils/txs/evaluate/utxos")).toBe(true);
    expect(isPathAllowed("POST", "addresses/addr1/utxos")).toBe(false);
  });

  it("rejects POST paths that only share a prefix string", () => {
    expect(isPathAllowed("POST", "tx/submitfoo")).toBe(false);
    expect(isPathAllowed("POST", "utils/txs/evaluatex")).toBe(false);
  });
});

describe("blockfrost proxy headers", () => {
  it("injects project_id and strips client project_id", () => {
    const incoming = new Headers({
      "content-type": "application/json",
      project_id: "client-forged-key",
      authorization: "Bearer evil",
    });
    const out = buildUpstreamHeaders(incoming, {
      project_id: "preprodSecretKey",
    });
    expect(out.get("project_id")).toBe("preprodSecretKey");
    expect(out.get("authorization")).toBeNull();
    expect(out.get("content-type")).toBe("application/json");
  });

  it("never forwards project_id or secret-bearing headers to the browser", () => {
    const upstream = new Headers({
      "content-type": "application/json",
      project_id: "preprodSecretKey",
      "x-debug": "demeter-secret-key-xyz",
      "x-ratelimit-remaining": "10",
    });
    const out = buildClientResponseHeaders(upstream, "demeter-secret-key-xyz");
    expect(out.get("project_id")).toBeNull();
    expect(out.get("x-debug")).toBeNull();
    expect(out.get("x-ratelimit-remaining")).toBe("10");
  });
});

describe("upstream resolution", () => {
  it("prefers Demeter over Blockfrost project id", () => {
    const upstream = resolveUpstream({
      DEMETER_API_KEY: "demeter-secret-key",
      BLOCKFROST_PROJECT_ID: "preprodFallbackKey",
      BLOCKFROST_NETWORK: "preprod",
    });
    expect(upstream?.kind).toBe("demeter");
    expect(upstream?.baseUrl).toBe(
      demeterBaseUrl("preprod", "demeter-secret-key"),
    );
    expect(upstream?.headers).toEqual({});
    expect(upstream?.secret).toBe("demeter-secret-key");
  });

  it("falls back to Blockfrost project id", () => {
    const upstream = resolveUpstream({
      BLOCKFROST_PROJECT_ID: "preprodSecretKey",
    });
    expect(upstream?.kind).toBe("blockfrost");
    expect(upstream?.baseUrl).toBe(
      "https://cardano-preprod.blockfrost.io/api/v0",
    );
    expect(upstream?.headers).toEqual({ project_id: "preprodSecretKey" });
  });

  it("returns null when neither secret is set", () => {
    expect(resolveUpstream({})).toBeNull();
  });
});

describe("blockfrost proxy networking helpers", () => {
  it("builds upstream URLs and resolves network from project id", () => {
    expect(resolveBlockfrostNetwork("preprodABC")).toBe("preprod");
    expect(
      buildUpstreamUrl(
        "https://cardano-preprod.blockfrost.io/api/v0",
        "blocks/latest",
        "",
      ),
    ).toBe("https://cardano-preprod.blockfrost.io/api/v0/blocks/latest");
    expect(normalizeProxyPath(["addresses", "addr1", "utxos"])).toBe(
      "addresses/addr1/utxos",
    );
  });

  it("enforces same-origin", () => {
    const ok = new Request("https://app.example/api/blockfrost/blocks/latest", {
      headers: { Origin: "https://app.example" },
    });
    const bad = new Request("https://app.example/api/blockfrost/blocks/latest", {
      headers: { Origin: "https://evil.example" },
    });
    expect(isSameOriginRequest(ok)).toBe(true);
    expect(isSameOriginRequest(bad)).toBe(false);
  });

  it("redacts secrets from error bodies", () => {
    expect(
      sanitizeErrorBody('{"error":"bad preprodSecretKey"}', "preprodSecretKey"),
    ).toBe('{"error":"bad [redacted]"}');
    expect(
      sanitizeErrorBody('{"error":"host demeter-secret-key"}', "demeter-secret-key"),
    ).toBe('{"error":"host [redacted]"}');
  });
});

describe("proxyBlockfrostRequest", () => {
  it("uses Blockfrost project id upstream and never returns it", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      expect(headers.get("project_id")).toBe("preprodSecretKey");
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          "content-type": "application/json",
          project_id: "preprodSecretKey",
        },
      });
    });

    const request = new Request(
      "https://app.example/api/blockfrost/blocks/latest",
      { method: "GET", headers: { Origin: "https://app.example" } },
    );
    const response = await proxyBlockfrostRequest(
      request,
      ["blocks", "latest"],
      { BLOCKFROST_PROJECT_ID: "preprodSecretKey" },
      fetchImpl as unknown as typeof fetch,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("project_id")).toBeNull();
    const text = await response.text();
    expect(text).toContain('"ok":true');
    expect(text).not.toContain("preprodSecretKey");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://cardano-preprod.blockfrost.io/api/v0/blocks/latest",
      expect.any(Object),
    );
  });

  it("prefers Demeter host key, skips project_id header, and scrubs the key", async () => {
    const demeterKey = "demeter-secret-key-xyz";
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe(
        `https://${demeterKey}.cardano-preprod.blockfrost-m1.demeter.run/api/v0/blocks/latest`,
      );
      const headers = new Headers(init?.headers);
      expect(headers.get("project_id")).toBeNull();
      return new Response(
        JSON.stringify({ ok: true, hint: `bad ${demeterKey}` }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        },
      );
    });

    const response = await proxyBlockfrostRequest(
      new Request("https://app.example/api/blockfrost/blocks/latest", {
        method: "GET",
        headers: { Origin: "https://app.example" },
      }),
      ["blocks", "latest"],
      {
        DEMETER_API_KEY: demeterKey,
        BLOCKFROST_PROJECT_ID: "preprodShouldNotWin",
        BLOCKFROST_NETWORK: "preprod",
      },
      fetchImpl as unknown as typeof fetch,
    );

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toContain('"ok":true');
    expect(text).not.toContain(demeterKey);
    expect(text).toContain("[redacted]");
  });

  it("rejects disallowed paths without calling upstream", async () => {
    const fetchImpl = vi.fn();
    const response = await proxyBlockfrostRequest(
      new Request("https://app.example/api/blockfrost/admin/keys", {
        method: "GET",
      }),
      ["admin", "keys"],
      { BLOCKFROST_PROJECT_ID: "preprodSecretKey" },
      fetchImpl as unknown as typeof fetch,
    );
    expect(response.status).toBe(403);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
